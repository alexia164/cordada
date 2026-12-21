// Comprueba que los mapas y las rutas declaradas encajan con las reglas del juego.
const { LEVEL_DEFINITIONS, loadLevel } = require('./levels');
const {
  MAX_JUMP_HEIGHT,
  MAX_JUMP_DISTANCE,
  ROPE_LENGTH,
  PLAYER_SPEED,
  BUTTON_HOLD_SECONDS,
} = require('./constants');

const TILE_SIZE = 40;
const BOX_HEIGHT = 36;

function parseTiles(text) {
  return text.trim().split(/\r?\n/).map((line) => line.trim().split(/\s+/));
}

function findCells(tiles, symbol) {
  const found = [];
  tiles.forEach((row, r) => row.forEach((tile, c) => {
    if (tile === symbol || (symbol === 'B' && /^B\d+$/.test(tile)) ||
      (symbol === 'G' && /^G\d+$/.test(tile))) found.push({ r, c, tile });
  }));
  return found;
}

function cellLabel({ r, c }) {
  return `fila ${r + 1}, columna ${c + 1}`;
}

function validateLevels() {
  let totalProblems = 0;
  const report = (definition, cell, message) => {
    totalProblems += 1;
    console.warn(`[Aviso] Nivel ${definition.number} (${definition.name}), ${cellLabel(cell)}: ${message}`);
  };

  for (const definition of LEVEL_DEFINITIONS) {
    const problemsBeforeLevel = totalProblems;
    const tiles = parseTiles(definition.text);
    const at = (r, c) => tiles[r]?.[c];
    let loaded = null;
    try {
      loaded = loadLevel(definition.text);
    } catch (error) {
      report(definition, { r: 0, c: 0 }, `no se pudo cargar el mapa: ${error.message}`);
    }

    // Las posiciones P y D necesitan suelo y dos celdas despejadas para el cuerpo.
    for (const symbol of ['P', 'D']) {
      const cells = findCells(tiles, symbol);
      if (cells.length !== 1) {
        report(definition, cells[0] || { r: 0, c: 0 },
          `debe haber exactamente una celda ${symbol}; hay ${cells.length}.`);
        continue;
      }
      const cell = cells[0];
      if (at(cell.r + 1, cell.c) !== '#') {
        report(definition, cell, `${symbol} necesita una celda # debajo.`);
      }
      for (let above = 1; above <= 2; above += 1) {
        if (at(cell.r - above, cell.c) !== '.') {
          report(definition, cell, `${symbol} necesita aire encima (falta en fila ${cell.r - above + 1}, columna ${cell.c + 1}).`);
        }
      }
    }
    const keys = findCells(tiles, 'K');
    if (keys.length !== 1) {
      report(definition, keys[0] || { r: 0, c: 0 }, `debe haber exactamente una celda K; hay ${keys.length}.`);
    }

    // Cada caja debe tener suelo, altura libre y espacio para que los jugadores la empujen.
    const boxes = findCells(tiles, 'C');
    for (let index = 0; index < boxes.length; index += 1) {
      const pressesButton = (definition.boxButtons || []).some((target) => target.box === index);
      const helpsClimb = definition.boxAssist?.box === index;
      if (!pressesButton && !helpsClimb) {
        report(definition, boxes[index], `no se indica qué botón debe pulsar la caja ${index + 1}.`);
      }
    }
    for (const box of boxes) {
      if (at(box.r + 1, box.c) !== '#') {
        report(definition, box, 'la caja necesita una celda # debajo.');
      }
      for (let above = 1; above <= 3; above += 1) {
        if (at(box.r - above, box.c) !== '.') {
          report(definition, box, `necesita aire en las tres celdas superiores; falta en fila ${box.r - above + 1}, columna ${box.c + 1}.`);
        }
      }
      for (const direction of [-1, 1]) {
        for (let distance = 1; distance <= 2; distance += 1) {
          const sideColumn = box.c + direction * distance;
          if (at(box.r, sideColumn) !== '.') {
            report(definition, box, `necesita dos celdas libres a ${direction < 0 ? 'la izquierda' : 'la derecha'}; obstáculo o borde en fila ${box.r + 1}, columna ${sideColumn + 1}.`);
          }
        }
      }
    }

    // Una caja solo puede avanzar por apoyos contiguos: los huecos, incluso de una celda, cortan la ruta.
    const isBoxSupport = (r, c, openBarrierIds) => c >= 0 && c < (tiles[r]?.length ?? 0) &&
      at(r, c) !== '#' && (!/^G\d+$/.test(at(r, c) || '') || openBarrierIds.has(at(r, c))) &&
      at(r + 1, c) === '#';
    const boxPath = (start, target, openBarrierIds) => {
      const queue = [{ ...start, distance: 0 }];
      const visited = new Set([`${start.r},${start.c}`]);
      while (queue.length) {
        const current = queue.shift();
        if (current.r === target.r && current.c === target.c) return current.distance;
        for (const [dr, dc] of [[0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
          const r = current.r + dr;
          const c = current.c + dc;
          const key = `${r},${c}`;
          if (!visited.has(key) && isBoxSupport(r, c, openBarrierIds)) {
            visited.add(key);
            queue.push({ r, c, distance: current.distance + 1 });
          }
        }
      }
      return Infinity;
    };

    const buttons = findCells(tiles, 'B');
    const buttonById = new Map(buttons.map((cell) => [cell.tile, cell]));
    const boxTargets = definition.boxButtons || [];
    for (const target of boxTargets) {
      const box = boxes[target.box];
      const button = buttonById.get(`B${target.button}`);
      if (!box || !button) {
        report(definition, box || button || { r: 0, c: 0 }, `la caja ${target.box + 1} o el botón B${target.button} indicado para ella no existe.`);
        continue;
      }
      const openGates = new Set([
        `G${target.button}`,
        ...(definition.boxOpenGates || [])
          .filter((entry) => entry.box === target.box && entry.button === target.button)
          .flatMap((entry) => entry.gates.map((gateId) => `G${gateId}`)),
      ]);
      if (!Number.isFinite(boxPath(box, button, openGates))) {
        report(definition, box, `no hay una ruta apoyada hasta B${target.button}; revisa el hueco o la barrera entre ambos.`);
      }
    }

    // BFS de celdas libres para estimar si se puede llegar desde un control hasta la puerta.
    const playerDistance = (start, target) => {
      const queue = [{ ...start, distance: 0 }];
      const visited = new Set([`${start.r},${start.c}`]);
      while (queue.length) {
        const current = queue.shift();
        if (current.r === target.r && current.c === target.c) return current.distance * TILE_SIZE;
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const r = current.r + dr;
          const c = current.c + dc;
          const tile = at(r, c);
          const key = `${r},${c}`;
          if (tile !== undefined && tile !== '#' && !visited.has(key)) {
            visited.add(key);
            queue.push({ r, c, distance: current.distance + 1 });
          }
        }
      }
      return Infinity;
    };

    const doors = findCells(tiles, 'D');
    const door = doors[0];
    const maxTimedTravel = PLAYER_SPEED * 30 * BUTTON_HOLD_SECONDS;
    const relays = definition.relays || [];
    const boxButtonIds = new Set(boxTargets.map(({ button }) => `B${button}`));
    for (const button of buttons) {
      const buttonId = Number(button.tile.slice(1));
      const barrierId = `G${buttonId}`;
      const barrierCells = findCells(tiles, barrierId);
      const pairedBarrier = definition.barriers?.find(({ id }) => id === buttonId);
      if (!pairedBarrier || barrierCells.length === 0) {
        report(definition, button, `${button.tile} no tiene su barrera ${barrierId}.`);
        continue;
      }

      const solvedByBox = boxButtonIds.has(button.tile) && boxes.some((box, index) =>
        boxTargets.some((target) => target.box === index && target.button === buttonId) &&
        Number.isFinite(boxPath(box, button, new Set([barrierId]))));
      for (const gate of barrierCells) {
        const distance = Math.hypot((button.c - gate.c) * TILE_SIZE, (button.r - gate.r) * TILE_SIZE);
        if (distance >= ROPE_LENGTH && !solvedByBox) {
          report(definition, button, `${button.tile} queda a ${distance.toFixed(1)} px de ${barrierId} (${cellLabel(gate)}); supera el alcance de cuerda de ${ROPE_LENGTH} px.`);
        }
      }

      if (!door) continue;
      const toDoor = playerDistance(button, door);
      let solvedByRelay = false;
      for (const [firstId, secondId] of relays) {
        if (firstId !== buttonId) continue;
        const second = buttonById.get(`B${secondId}`);
        if (second && playerDistance(button, second) <= maxTimedTravel &&
          playerDistance(second, door) <= maxTimedTravel) solvedByRelay = true;
      }
      if (toDoor > maxTimedTravel && !solvedByRelay && !solvedByBox) {
        report(definition, button, `desde ${button.tile} la puerta queda a ${Number.isFinite(toDoor) ? `${toDoor}px` : 'una ruta bloqueada'}; no se llega en ${BUTTON_HOLD_SECONDS}s y no hay contrapeso ni relevo que lo resuelva.`);
      }
    }

    // Conserva la comprobación declarada de saltos y sus límites físicos.
    const sameSpan = (a, b) => a && b && a.left === b.left && a.right === b.right && a.row === b.row;
    if (!definition.jumpRoute || definition.jumpRoute.length < 2) {
      report(definition, { r: 0, c: 0 }, 'no hay una ruta de plataformas para comprobar saltos.');
    } else {
      for (const support of definition.jumpRoute) {
        for (let c = support.left; c < support.right; c += 1) {
          if (at(support.row, c) !== '#') report(definition, { r: support.row, c }, 'falta una plataforma # en la ruta declarada.');
        }
      }
      for (let index = 1; index < definition.jumpRoute.length; index += 1) {
        const from = definition.jumpRoute[index - 1];
        const to = definition.jumpRoute[index];
        const assisted = definition.ropeAssist && (
          (sameSpan(from, definition.ropeAssist.lower) && sameSpan(to, definition.ropeAssist.upper)) ||
          (sameSpan(from, definition.ropeAssist.upper) && sameSpan(to, definition.ropeAssist.lower))
        );
        if (assisted) continue;
        const height = Math.max(0, (from.row - to.row) * TILE_SIZE);
        const gap = Math.max(0, to.left - from.right, from.left - to.right) * TILE_SIZE;
        const boxAssistedRise = definition.boxAssist && sameSpan(to, definition.boxAssist.upper)
          ? Math.max(0, height - BOX_HEIGHT)
          : height;
        if (boxAssistedRise > MAX_JUMP_HEIGHT || gap > MAX_JUMP_DISTANCE) {
          report(definition, { r: to.row, c: to.left }, `salto de ${height}px de alto y ${gap}px de hueco; límites ${MAX_JUMP_HEIGHT}px y ${MAX_JUMP_DISTANCE}px.`);
        }
      }
    }

    if (loaded && totalProblems === problemsBeforeLevel) {
      console.log(`[OK] Nivel ${definition.number} (${definition.name}): espacios, rutas, saltos, cuerda y temporizadores correctos.`);
    }
  }

  if (totalProblems > 0) console.warn(`Validación terminada: ${totalProblems} problema(s).`);
  else console.log(`Validación terminada: ${LEVEL_DEFINITIONS.length} niveles correctos.`);
  return totalProblems;
}

if (require.main === module) {
  if (validateLevels() > 0) process.exitCode = 1;
}

module.exports = { validateLevels };
