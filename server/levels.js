const { Bodies } = require('matter-js');
const {
  MAX_JUMP_HEIGHT,
  MAX_JUMP_DISTANCE,
  ROPE_LENGTH,
  PLAYER_SPEED,
  BUTTON_HOLD_SECONDS,
} = require('./constants');

const CELL_SIZE = 40;
const GRID_COLUMNS = 23;
const GRID_ROWS = 15;
const PLAYER_WIDTH = 40;
const SERVER_TICKS_PER_SECOND = 30;
const BOX_HEIGHT = 36;

// Junta primero las celdas por fila y luego las apila si tienen el mismo ancho.
function createTerrainBodies(grid) {
  const rectangles = [];
  let previousRow = new Map();

  grid.forEach((row, rowIndex) => {
    const currentRow = new Map();
    let column = 0;
    while (column < row.length) {
      if (row[column] !== '#') {
        column += 1;
        continue;
      }

      const start = column;
      while (column < row.length && row[column] === '#') column += 1;
      const end = column;
      const key = `${start}:${end}`;
      const rectangle = previousRow.get(key) || {
        left: start,
        right: end,
        top: rowIndex,
        bottom: rowIndex + 1,
      };
      rectangle.bottom = rowIndex + 1;
      currentRow.set(key, rectangle);
      if (!rectangles.includes(rectangle)) rectangles.push(rectangle);
    }
    previousRow = currentRow;
  });

  return rectangles.map(({ left, right, top, bottom }) => {
    const width = (right - left) * CELL_SIZE;
    const height = (bottom - top) * CELL_SIZE;
    const x = left * CELL_SIZE + width / 2;
    const y = top * CELL_SIZE + height / 2;
    return Bodies.rectangle(x, y, width, height, { isStatic: true });
  });
}

// Convierte un mapa de texto en posiciones y cuerpos físicos de Matter.js.
function loadLevel(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new TypeError('El nivel debe ser un mapa de texto no vacío.');
  }

  // Primera pasada: separa las celdas, marca solo # como sólido y guarda las entidades.
  const grid = text.trim().split(/\r?\n/).map((line) => {
    const row = line.trim();
    return row.includes(' ') ? row.split(/\s+/) : [...row];
  });
  const width = grid[0].length;
  const normalizeTile = (tile) => {
    if (tile === 'B') return 'B1';
    if (tile === 'G') return 'G1';
    return tile;
  };
  const allowedTile = (tile) =>
    ['#', '.', 'P', 'K', 'D', 'C'].includes(tile) || /^[BG]\d+$/.test(tile);
  if (width === 0 || grid.some((row) => row.length !== width)) {
    throw new Error('Todas las filas del nivel deben tener la misma anchura.');
  }

  const solidMatrix = grid.map((row) => row.map((tile) => normalizeTile(tile) === '#'));
  const entities = [];
  grid.forEach((row, rowIndex) => {
    row.forEach((rawTile, columnIndex) => {
      const tile = normalizeTile(rawTile);
      if (!allowedTile(tile)) {
        throw new Error(`Celda no válida en el nivel: ${rawTile}`);
      }
      row[columnIndex] = tile;
      if (tile !== '#' && tile !== '.') entities.push({ type: tile, row: rowIndex, column: columnIndex });
    });
  });

  // Esta función se devuelve para poder inspeccionar qué celdas forman el terreno.
  function debugPrintSolidMatrix() {
    console.log(solidMatrix
      .map((row) => row.map((solid) => (solid ? '#' : '.')).join(' '))
      .join('\n'));
  }

  // Segunda pasada: fusiona solo las celdas marcadas en la matriz de sólidos.
  const terrainBodies = createTerrainBodies(
    solidMatrix.map((row) => row.map((solid) => (solid ? '#' : '.'))),
  );
  const barrierGroups = new Map();
  const buttonGroups = new Map();
  const positions = { P: [], K: [], D: [], C: [] };
  entities.forEach((entity) => {
    const position = {
      x: entity.column * CELL_SIZE + CELL_SIZE / 2,
      y: entity.row * CELL_SIZE + CELL_SIZE / 2,
      row: entity.row,
      column: entity.column,
    };
    if (positions[entity.type]) positions[entity.type].push(position);
    else if (entity.type[0] === 'B') {
      if (!buttonGroups.has(entity.type)) buttonGroups.set(entity.type, []);
      buttonGroups.get(entity.type).push(position);
    } else if (entity.type[0] === 'G') {
      if (!barrierGroups.has(entity.type)) barrierGroups.set(entity.type, []);
      barrierGroups.get(entity.type).push(position);
    }
  });

  for (const tile of ['P', 'K', 'D']) {
    if (positions[tile].length !== 1) {
      throw new Error(`El nivel debe tener exactamente una celda ${tile}.`);
    }
  }
  for (const id of buttonGroups.keys()) {
    if (!barrierGroups.has(`G${id.slice(1)}`)) {
      throw new Error(`El botón ${id} no tiene una barrera correspondiente.`);
    }
  }
  for (const id of barrierGroups.keys()) {
    if (!buttonGroups.has(`B${id.slice(1)}`)) {
      throw new Error(`La barrera ${id} no tiene un botón correspondiente.`);
    }
  }

  const boxes = positions.C.map((cell) => {
    const problems = [];
    if (cell.row + 1 >= grid.length || !solidMatrix[cell.row + 1][cell.column]) {
      problems.push('debe tener suelo # debajo');
    }
    if (cell.column === 0 || grid[cell.row][cell.column - 1] !== '.') {
      problems.push('debe tener aire a la izquierda');
    }
    if (cell.column === width - 1 || grid[cell.row][cell.column + 1] !== '.') {
      problems.push('debe tener aire a la derecha');
    }
    if (problems.length > 0) {
      console.warn(
        `[loadLevel] Caja C mal colocada en fila ${cell.row + 1}, columna ${cell.column + 1}: ${problems.join('; ')}.`,
      );
    }
    return cell;
  });
  if (boxes.length > 2) throw new Error('Un nivel puede tener como máximo dos cajas C.');

  const doorPosition = positions.D[0];
  const doorHeight = 50;
  const doorY = (doorPosition.row + 1) * CELL_SIZE - doorHeight / 2;
  const doorBody = Bodies.rectangle(doorPosition.x, doorY, CELL_SIZE, doorHeight, {
    isStatic: true,
  });
  const buttons = [...buttonGroups.entries()].map(([id, buttonCells]) => {
    if (buttonCells.length !== 1) throw new Error(`Debe haber una sola celda ${id}.`);
    const position = buttonCells[0];
    const buttonHeight = 12;
    const triggerZone = {
      x: position.x,
      y: position.y,
      width: CELL_SIZE,
      height: 14,
    };
    const buttonY = (position.row + 1) * CELL_SIZE - buttonHeight / 2;
    const body = Bodies.rectangle(
      position.x,
      buttonY,
      CELL_SIZE,
      buttonHeight,
      { isStatic: true, isSensor: true },
    );
    return {
      id,
      x: position.x,
      y: buttonY,
      width: CELL_SIZE,
      height: buttonHeight,
      triggerZone,
      body,
      pressed: false,
      wasPressed: false,
      boxWasPressed: false,
      activatedUntil: null,
      remainingMs: 0,
    };
  });
  const barriers = [...barrierGroups.entries()].map(([id, cells]) => {
    const xs = cells.map(({ x }) => x);
    const ys = cells.map(({ y }) => y);
    const left = Math.min(...xs) - CELL_SIZE / 2;
    const right = Math.max(...xs) + CELL_SIZE / 2;
    const top = Math.min(...ys) - CELL_SIZE / 2;
    const bottom = Math.max(...ys) + CELL_SIZE / 2;
    const bodies = cells.map(({ x, y }) =>
      Bodies.rectangle(x, y, CELL_SIZE, CELL_SIZE, { isStatic: true }),
    );
    return {
      id,
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      width: right - left,
      height: bottom - top,
      bodies,
      open: false,
    };
  });
  const buttonBodies = buttons.map(({ body }) => body);

  // Comprueba las cajas físicas de cada entidad contra los rectángulos de terreno.
  const entityBounds = (entity) => {
    const x = entity.column * CELL_SIZE + CELL_SIZE / 2;
    const baseY = (entity.row + 1) * CELL_SIZE;
    let objectWidth = CELL_SIZE;
    let objectHeight = CELL_SIZE;
    let y = baseY - objectHeight / 2;
    if (entity.type === 'P') {
      objectHeight = 50;
      y = baseY - objectHeight / 2;
    } else if (entity.type === 'K') {
      objectWidth = 24;
      objectHeight = 24;
      y = baseY - objectHeight / 2;
    } else if (entity.type === 'D') {
      objectHeight = doorHeight;
      y = doorY;
    } else if (entity.type[0] === 'B') {
      objectHeight = 12;
      y = baseY - objectHeight / 2;
    } else if (entity.type === 'C') {
      objectWidth = 36;
      objectHeight = 36;
      y = baseY - objectHeight / 2;
    }
    return {
      minX: x - objectWidth / 2,
      maxX: x + objectWidth / 2,
      minY: y - objectHeight / 2,
      maxY: y + objectHeight / 2,
    };
  };
  entities.forEach((entity) => {
    const bounds = entityBounds(entity);
    const overlapsTerrain = terrainBodies.some((body) =>
      bounds.maxX > body.bounds.min.x &&
      bounds.minX < body.bounds.max.x &&
      bounds.maxY > body.bounds.min.y &&
      bounds.minY < body.bounds.max.y,
    );
    if (overlapsTerrain) {
      console.warn(
        `[loadLevel] La entidad ${entity.type} solapa un bloque # en fila ${entity.row + 1}, columna ${entity.column + 1}.`,
      );
    }
  });

  return {
    grid,
    entities,
    solidMatrix,
    debugPrintSolidMatrix,
    text: grid.map((row) => row.join(' ')).join('\n'),
    cellSize: CELL_SIZE,
    width: width * CELL_SIZE,
    height: grid.length * CELL_SIZE,
    bodies: [
      ...terrainBodies,
      ...barriers.flatMap(({ bodies }) => bodies),
      doorBody,
      ...buttonBodies,
    ],
    terrainBodies,
    barriers,
    buttons,
    boxes,
    // game.js aplica -1 px al crear C; este ajuste deja su base exacta en el borde.
    boxCell: boxes[0] ? { ...boxes[0], y: boxes[0].y + 1 } : null,
    doorBody,
    // Compensa el margen que getPlayerStart aplica al marcador para apoyar los pies en el borde.
    playerStart: { ...positions.P[0], y: positions.P[0].y + 2 },
    key: {
      ...positions.K[0],
      y: (positions.K[0].row + 1) * CELL_SIZE - 12,
      radius: 12,
    },
    door: { ...doorPosition, y: doorY, width: CELL_SIZE, height: doorHeight, open: false },
    doorZone: {
      left: doorPosition.x - 120,
      right: doorPosition.x + 120,
      top: doorY - doorHeight / 2,
      bottom: doorY + doorHeight / 2,
    },
  };
}

function buildDesignedMap(definition) {
  const grid = Array.from({ length: GRID_ROWS }, () => Array(GRID_COLUMNS).fill('.'));
  grid[GRID_ROWS - 1].fill('#');
  // Tres celdas de suelo quedan tras la puerta y la última columna forma un muro.
  for (let row = 8; row < GRID_ROWS; row += 1) {
    grid[row][GRID_COLUMNS - 1] = '#';
  }

  const put = (column, row, tile) => {
    if (column < 0 || column >= GRID_COLUMNS || row < 0 || row >= GRID_ROWS) {
      throw new Error(`Celda fuera del mapa en ${definition.name}: fila ${row + 1}, columna ${column + 1}.`);
    }
    if (grid[row][column] !== '.' && grid[row][column] !== tile) {
      throw new Error(`Dos elementos ocupan fila ${row + 1}, columna ${column + 1} en ${definition.name}.`);
    }
    grid[row][column] = tile;
  };

  definition.platforms.forEach(([column, row]) => put(column, row, '#'));
  definition.barriers.forEach(({ id, column, firstRow, lastRow }) => {
    for (let row = firstRow; row <= lastRow; row += 1) put(column, row, `G${id}`);
  });
  definition.buttons.forEach(({ id, column, row }) => put(column, row, `B${id}`));
  Object.entries(definition.entities).forEach(([type, [column, row]]) => put(column, row, type));

  return grid.map((row) => row.join(' ')).join('\n');
}

function platformSpan(column, row, width = 1) {
  return { left: column, right: column + width, row };
}

function boxesCanAssist(definition, boxIndex) {
  return boxIndex === 0 && Boolean(definition.entities.C);
}

const fullFloor = platformSpan(0, GRID_ROWS - 1, GRID_COLUMNS);

const LEVEL_DEFINITIONS = [
  {
    number: 1,
    name: 'Primeros saltos',
    roomTypes: ['longJump'],
    platforms: [[3, 13], [5, 12], [7, 11], [8, 11]],
    buttons: [],
    barriers: [],
    entities: { P: [1, 13], K: [8, 10], D: [18, 13] },
    jumpRoute: [
      fullFloor,
      platformSpan(3, 13),
      platformSpan(5, 12),
      platformSpan(7, 11, 2),
      fullFloor,
    ],
  },
  {
    number: 2,
    name: 'Puerta con temporizador',
    roomTypes: ['buttonDoor'],
    platforms: [[5, 13], [7, 12], [8, 12]],
    buttons: [{ id: 1, column: 15, row: 13 }],
    barriers: [{ id: 1, column: 17, firstRow: 10, lastRow: 13 }],
    entities: { P: [1, 13], K: [12, 13], D: [18, 13] },
    jumpRoute: [
      fullFloor,
      platformSpan(5, 13),
      platformSpan(7, 12, 2),
      fullFloor,
    ],
  },
  {
    number: 3,
    name: 'Relevo de placas',
    roomTypes: ['buttonDoor', 'buttonDoor'],
    platforms: [[8, 13], [9, 12]],
    buttons: [
      { id: 1, column: 4, row: 13 },
      { id: 2, column: 10, row: 13 },
    ],
    barriers: [
      { id: 1, column: 6, firstRow: 11, lastRow: 13 },
      { id: 2, column: 12, firstRow: 11, lastRow: 13 },
    ],
    entities: { P: [1, 13], K: [17, 13], D: [18, 13] },
    jumpRoute: [
      fullFloor,
      platformSpan(8, 13),
      platformSpan(9, 12),
      fullFloor,
    ],
    relays: [[1, 2]],
  },
  {
    number: 4,
    name: 'Tirón de cuerda',
    roomTypes: ['stairs'],
    platforms: [[10, 11], [12, 10], [14, 9], [15, 9]],
    buttons: [],
    barriers: [],
    entities: { P: [1, 13], K: [12, 8], D: [18, 13] },
    jumpRoute: [
      fullFloor,
      platformSpan(8, 14),
      platformSpan(10, 11),
      platformSpan(12, 10),
      platformSpan(14, 9, 2),
      fullFloor,
    ],
    ropeAssist: {
      lower: platformSpan(8, 14),
      upper: platformSpan(10, 11),
    },
  },
  {
    number: 5,
    name: 'Todo en equipo',
    roomTypes: ['longJump', 'buttonDoor', 'stairs', 'heavyBox'],
    platforms: [
      [7, 13], [8, 12],
      [15, 11], [16, 11],
    ],
    buttons: [
      { id: 1, column: 3, row: 13 },
      { id: 2, column: 9, row: 13 },
    ],
    barriers: [
      { id: 1, column: 5, firstRow: 11, lastRow: 13 },
      { id: 2, column: 11, firstRow: 10, lastRow: 13 },
    ],
    entities: { P: [1, 13], C: [14, 13], K: [16, 10], D: [18, 13] },
    // Esta caja está destinada a mantener pulsado B2; el validador comprueba que pueda llegar.
    boxButtons: [{ box: 0, button: 2 }],
    jumpRoute: [
      fullFloor,
      platformSpan(7, 13),
      platformSpan(8, 12),
      fullFloor,
      platformSpan(13, 14),
      platformSpan(15, 11, 2),
      fullFloor,
    ],
    relays: [[1, 2]],
    ropeAssist: {
      lower: platformSpan(13, 14),
      upper: platformSpan(15, 11, 2),
    },
  },
  {
    number: 6,
    name: 'Caja sobre botón',
    roomTypes: ['heavyBox', 'buttonDoor'],
    platforms: [],
    buttons: [{ id: 1, column: 10, row: 13 }],
    barriers: [{ id: 1, column: 12, firstRow: 11, lastRow: 13 }],
    entities: { P: [1, 13], C: [6, 13], K: [16, 13], D: [18, 13] },
    boxButtons: [{ box: 0, button: 1 }],
    jumpRoute: [fullFloor, fullFloor],
  },
  {
    number: 7,
    name: 'Caja que cae',
    roomTypes: ['heavyBox', 'buttonDoor'],
    platforms: [[4, 13], [5, 13], [6, 13], [7, 13]],
    buttons: [{ id: 1, column: 8, row: 13 }],
    barriers: [{ id: 1, column: 10, firstRow: 11, lastRow: 13 }],
    entities: { P: [1, 13], C: [6, 12], K: [15, 13], D: [18, 13] },
    boxButtons: [{ box: 0, button: 1 }],
    jumpRoute: [fullFloor, platformSpan(4, 13, 4), fullFloor],
  },
  {
    number: 8,
    name: 'Dos botones, una caja',
    roomTypes: ['heavyBox', 'buttonDoor', 'buttonDoor'],
    platforms: [],
    buttons: [
      { id: 1, column: 8, row: 13 },
      { id: 2, column: 11, row: 13 },
    ],
    barriers: [
      { id: 1, column: 10, firstRow: 11, lastRow: 13 },
      { id: 2, column: 13, firstRow: 11, lastRow: 13 },
    ],
    entities: { P: [1, 13], C: [5, 13], K: [16, 13], D: [18, 13] },
    boxButtons: [{ box: 0, button: 1 }],
    jumpRoute: [fullFloor, fullFloor],
  },
  {
    number: 9,
    name: 'Caja bloqueada',
    roomTypes: ['buttonDoor', 'heavyBox', 'buttonDoor'],
    platforms: [],
    buttons: [
      { id: 1, column: 3, row: 13 },
      { id: 2, column: 13, row: 13 },
    ],
    barriers: [
      { id: 1, column: 5, firstRow: 11, lastRow: 13 },
      { id: 2, column: 16, firstRow: 11, lastRow: 13 },
    ],
    // B1 abre el acceso al área donde está la caja; luego la caja mantiene B2.
    entities: { P: [1, 13], C: [9, 13], K: [18, 13], D: [20, 13] },
    boxButtons: [{ box: 0, button: 2 }],
    relays: [[1, 2]],
    jumpRoute: [fullFloor, fullFloor],
  },
  {
    number: 10,
    name: 'Caja como escalón',
    roomTypes: ['heavyBox', 'stairs'],
    platforms: [
      [10, 12], [11, 12], [12, 12], [13, 12], [14, 12],
      [10, 13],
    ],
    buttons: [],
    barriers: [],
    entities: { P: [1, 13], C: [5, 13], K: [13, 11], D: [20, 13] },
    boxAssist: { box: 0, upper: platformSpan(10, 12, 5) },
    jumpRoute: [fullFloor, platformSpan(10, 12, 5), fullFloor],
  },
  {
    number: 11,
    name: 'Relevo con cuerda',
    roomTypes: ['buttonDoor', 'heavyBox', 'buttonDoor'],
    platforms: [],
    buttons: [
      { id: 1, column: 3, row: 13 },
      { id: 2, column: 12, row: 13 },
    ],
    barriers: [
      { id: 1, column: 5, firstRow: 11, lastRow: 13 },
      { id: 2, column: 16, firstRow: 11, lastRow: 13 },
    ],
    entities: { P: [1, 13], C: [9, 13], K: [18, 13], D: [20, 13] },
    boxButtons: [{ box: 0, button: 2 }],
    relays: [[1, 2]],
    jumpRoute: [fullFloor, fullFloor],
  },
];

function validateDesignedLevel(definition) {
  definition.text = buildDesignedMap(definition);
  const loaded = loadLevel(definition.text);
  let maxJumpHeight = 0;
  let maxJumpGap = 0;

  // Comprueba que cada apoyo de la ruta existe y que cada salto cabe en las constantes.
  const sameSpan = (first, second) => first.left === second.left &&
    first.right === second.right && first.row === second.row;
  for (const support of definition.jumpRoute) {
    for (let column = support.left; column < support.right; column += 1) {
      if (!loaded.solidMatrix[support.row]?.[column]) {
        throw new Error(
          `Ruta incompleta en ${definition.name}: falta suelo en fila ${support.row + 1}, columna ${column + 1}.`,
        );
      }
    }
  }

  for (let i = 1; i < definition.jumpRoute.length; i += 1) {
    const from = definition.jumpRoute[i - 1];
    const to = definition.jumpRoute[i];
    const ropeTransition = definition.ropeAssist && (
      (sameSpan(from, definition.ropeAssist.lower) && sameSpan(to, definition.ropeAssist.upper)) ||
      (sameSpan(from, definition.ropeAssist.upper) && sameSpan(to, definition.ropeAssist.lower))
    );
    if (ropeTransition) continue;
    const rise = Math.max(0, (from.row - to.row) * CELL_SIZE);
    const horizontalGap = Math.max(0, to.left - from.right, from.left - to.right) * CELL_SIZE;
    maxJumpHeight = Math.max(maxJumpHeight, rise);
    maxJumpGap = Math.max(maxJumpGap, horizontalGap);
      const boxAssistedRise = definition.boxAssist &&
        sameSpan(to, definition.boxAssist.upper) &&
        boxesCanAssist(definition, definition.boxAssist.box)
        ? Math.max(0, rise - BOX_HEIGHT)
        : rise;
      if (boxAssistedRise > MAX_JUMP_HEIGHT || horizontalGap > MAX_JUMP_DISTANCE) {
      throw new Error(
          `Salto imposible en ${definition.name}: altura efectiva ${boxAssistedRise}px, hueco ${horizontalGap}px.`,
      );
    }
  }

  let maxButtonBarrierDistance = 0;
  let maxButtonCrossDistance = 0;
  const maxTravelDuringTimer = PLAYER_SPEED * SERVER_TICKS_PER_SECOND * BUTTON_HOLD_SECONDS;
  for (const button of definition.buttons) {
    const barrier = definition.barriers.find((candidate) => candidate.id === button.id);
    const gateCells = loaded.entities.filter((entity) => entity.type === `G${button.id}`);
    const buttonX = (button.column + 0.5) * CELL_SIZE;
    const buttonY = (button.row + 0.5) * CELL_SIZE;
    for (const gate of gateCells) {
      const distance = Math.hypot(
        buttonX - (gate.column + 0.5) * CELL_SIZE,
        buttonY - (gate.row + 0.5) * CELL_SIZE,
      );
      maxButtonBarrierDistance = Math.max(maxButtonBarrierDistance, distance);
      const hasCounterweight = (definition.boxButtons || []).some(({ button: buttonId }) => buttonId === button.id);
      if (distance > ROPE_LENGTH && !hasCounterweight) {
        throw new Error(`${button.id} queda a ${distance.toFixed(1)}px de ${gate.type}, más que la cuerda.`);
      }
    }

    const gateRightEdge = (barrier.column + 1) * CELL_SIZE;
    const farSideDistance = gateRightEdge + PLAYER_WIDTH / 2 - buttonX;
    maxButtonCrossDistance = Math.max(maxButtonCrossDistance, farSideDistance);
    const hasCounterweight = (definition.boxButtons || []).some(({ button: buttonId }) => buttonId === button.id);
    if (farSideDistance > ROPE_LENGTH && !hasCounterweight) {
      throw new Error(`${button.id} deja el otro lado de ${barrier.id} fuera del alcance de la cuerda.`);
    }
    if (farSideDistance > maxTravelDuringTimer) {
      throw new Error(`${button.id} no deja tiempo suficiente para cruzar ${barrier.id}.`);
    }
  }

  let maxRelayDistance = 0;
  for (const [firstId, secondId] of definition.relays || []) {
    const first = definition.buttons.find((button) => button.id === firstId);
    const second = definition.buttons.find((button) => button.id === secondId);
    const distance = Math.hypot(
      (first.column - second.column) * CELL_SIZE,
      (first.row - second.row) * CELL_SIZE,
    );
    maxRelayDistance = Math.max(maxRelayDistance, distance);
    if (distance > maxTravelDuringTimer) {
      throw new Error(`El relevo B${firstId}→B${secondId} supera el temporizador.`);
    }
  }

  let ropeAssistDistance = null;
  if (definition.ropeAssist) {
    const centerOf = (platform, standAtLeft = false) => ({
      x: standAtLeft
        ? (platform.left + 0.5) * CELL_SIZE
        : (platform.left + platform.right) * CELL_SIZE / 2,
      y: platform.row * CELL_SIZE - 25,
    });
    const lower = centerOf(definition.ropeAssist.lower);
    const upper = centerOf(definition.ropeAssist.upper, true);
    ropeAssistDistance = Math.hypot(upper.x - lower.x, upper.y - lower.y);
    if (ropeAssistDistance > ROPE_LENGTH) {
      throw new Error(`${definition.name} separa los apoyos mÃ¡s que la longitud de la cuerda.`);
    }
    if (ropeAssistDistance <= MAX_JUMP_HEIGHT) {
      throw new Error(`${definition.name} no necesita la cuerda para superar el desnivel.`);
    }
  }

  return {
    number: definition.number,
    name: definition.name,
    maxJumpHeight,
    maxJumpGap,
    maxButtonBarrierDistance,
    maxButtonCrossDistance,
    maxRelayDistance,
    ropeAssistDistance,
  };
}

LEVEL_DEFINITIONS.forEach((definition) => {
  definition.validation = validateDesignedLevel(definition);
});

function generateLevel(seed, requestedIndex) {
  if (!Number.isFinite(seed)) {
    throw new TypeError('La seed del nivel debe ser numérica.');
  }
  const levelSeed = Math.trunc(seed) >>> 0;
  const index = requestedIndex ?? (levelSeed % LEVEL_DEFINITIONS.length);
  if (!Number.isInteger(index) || index < 0 || index >= LEVEL_DEFINITIONS.length) {
    throw new RangeError(`El índice del nivel debe estar entre 0 y ${LEVEL_DEFINITIONS.length - 1}.`);
  }

  const definition = LEVEL_DEFINITIONS[index];
  return {
    seed: levelSeed,
    index,
    number: index + 1,
    name: definition.name,
    rooms: definition.roomTypes.map((type, index) => ({
      type,
      seed: (levelSeed + index) >>> 0,
      x: index * 200,
      width: 200,
    })),
    text: definition.text,
    timeLimit: definition.timeLimit ?? 120,
    box: definition.entities.C ? { density: 0.02 } : null,
    validation: definition.validation,
  };
}

module.exports = { generateLevel, loadLevel, LEVEL_DEFINITIONS };
