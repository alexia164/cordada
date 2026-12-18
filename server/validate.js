// Revisa los mapas diseñados usando las medidas configuradas para el juego.
const { LEVEL_DEFINITIONS, loadLevel } = require('./levels');
const {
  MAX_JUMP_HEIGHT,
  MAX_JUMP_DISTANCE,
  ROPE_LENGTH,
} = require('./constants');

const TILE_SIZE = 40;
let totalProblems = 0;

function sameSpan(first, second) {
  return first.left === second.left &&
    first.right === second.right &&
    first.row === second.row;
}

function reportProblem(level, message) {
  totalProblems += 1;
  console.warn(`[Aviso] Nivel ${level.number} (${level.name}): ${message}`);
}

for (const definition of LEVEL_DEFINITIONS) {
  const problemsBeforeLevel = totalProblems;
  const tiles = definition.text
    .trim()
    .split(/\r?\n/)
    .map((row) => row.trim().split(/\s+/));

  // Comprueba las entidades en el texto antes de cargar el nivel.
  for (const entity of ['P', 'K', 'D']) {
    const count = tiles.flat().filter((tile) => tile === entity).length;
    if (count === 0) reportProblem(definition, `falta la entidad ${entity}.`);
    else if (count > 1) reportProblem(definition, `hay ${count} celdas ${entity}; debe haber una.`);
  }

  let loaded;
  try {
    loaded = loadLevel(definition.text);
  } catch (error) {
    reportProblem(definition, `no se pudo cargar el mapa: ${error.message}`);
  }

  // Cada punto de apoyo de la ruta debe coincidir con una celda sólida.
  if (!definition.jumpRoute || definition.jumpRoute.length < 2) {
    reportProblem(definition, 'no hay una ruta de plataformas para comprobar.');
  } else {
    for (const support of definition.jumpRoute) {
      for (let column = support.left; column < support.right; column += 1) {
        if (tiles[support.row]?.[column] !== '#') {
          reportProblem(
            definition,
            `la ruta no tiene plataforma en fila ${support.row + 1}, columna ${column + 1}.`,
          );
        }
      }
    }

    for (let index = 1; index < definition.jumpRoute.length; index += 1) {
      const from = definition.jumpRoute[index - 1];
      const to = definition.jumpRoute[index];
      const ropeTransition = definition.ropeAssist && (
        (sameSpan(from, definition.ropeAssist.lower) && sameSpan(to, definition.ropeAssist.upper)) ||
        (sameSpan(from, definition.ropeAssist.upper) && sameSpan(to, definition.ropeAssist.lower))
      );
      if (ropeTransition) continue; // Este tramo se supera con la cuerda, no con un salto.

      const height = Math.max(0, (from.row - to.row) * TILE_SIZE);
      const gap = Math.max(0, to.left - from.right, from.left - to.right) * TILE_SIZE;
      if (height > MAX_JUMP_HEIGHT || gap > MAX_JUMP_DISTANCE) {
        reportProblem(
          definition,
          `salto de ${height}px de alto y ${gap}px de hueco; límites: ${MAX_JUMP_HEIGHT}px y ${MAX_JUMP_DISTANCE}px.`,
        );
      }
    }
  }

  // Cada botón debe estar enlazado a su barrera y a menos de una cuerda de ella.
  for (const button of definition.buttons || []) {
    const barrier = definition.barriers.find((candidate) => candidate.id === button.id);
    if (!barrier) {
      reportProblem(definition, `B${button.id} no tiene una barrera G${button.id}.`);
      continue;
    }

    if (!loaded) continue;
    const buttonX = (button.column + 0.5) * TILE_SIZE;
    const buttonY = (button.row + 0.5) * TILE_SIZE;
    const gateCells = loaded.entities.filter((entity) => entity.type === `G${button.id}`);
    if (gateCells.length === 0) {
      reportProblem(definition, `no se encontraron celdas de la barrera G${button.id}.`);
      continue;
    }

    const farthestDistance = Math.max(...gateCells.map((gate) => Math.hypot(
      buttonX - (gate.column + 0.5) * TILE_SIZE,
      buttonY - (gate.row + 0.5) * TILE_SIZE,
    )));
    if (farthestDistance >= ROPE_LENGTH) {
      reportProblem(
        definition,
        `B${button.id} está a ${farthestDistance.toFixed(1)}px de G${button.id}; debe ser menos de ${ROPE_LENGTH}px.`,
      );
    }
  }

  if (totalProblems === problemsBeforeLevel) {
    console.log(`[OK] Nivel ${definition.number} (${definition.name}): entidades, saltos y botones correctos.`);
  }
}

if (totalProblems > 0) {
  console.warn(`Validación terminada: ${totalProblems} problema(s).`);
  process.exitCode = 1;
} else {
  console.log(`Validación terminada: ${LEVEL_DEFINITIONS.length} niveles correctos.`);
}
