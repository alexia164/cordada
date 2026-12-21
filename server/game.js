const Matter = require('matter-js');
const { randomUUID } = require('crypto');
const { generateLevel, loadLevel, LEVEL_DEFINITIONS } = require('./levels');
const { savePartida } = require('./partidas');
const {
  PLAYER_SPEED,
  KEY_CARRIER_SPEED,
  ROPE_LENGTH,
  BUTTON_HOLD_SECONDS,
  BUTTON_HOLD_MS,
} = require('./constants');

const { Engine, Bodies, Body, Composite, Constraint, Query } = Matter;

const TICK_MS = 1000 / 30;
const PLAYER_WIDTH = 40;
const PLAYER_HEIGHT = 50;
const BOX_SIZE = 36;
const BOX_MAX_SPEED = 12;
const PHYSICS_SUBSTEPS = 3;
const DEFAULT_LEVEL_TIME_SECONDS = 120;
const ROPE_STIFFNESS = 0.02;
const ROPE_RELEASE_DISTANCE = 145;
// Colores diferenciables inspirados en la paleta Okabe-Ito.
const COLORS = ['#0072B2', '#E69F00', '#009E73', '#CC79A7'];
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function createRoom(io, code, seed) {
  const room = {
    levelIndex: 0,
    totalLevels: LEVEL_DEFINITIONS.length,
    levelBodies: [],
  };
  const engine = Engine.create();
  engine.gravity.y = 1;
  engine.positionIterations = 10;
  engine.velocityIterations = 8;

  let level = null;
  let platforms = [];

  // La puerta cerrada también es un obstáculo físico para los jugadores.
  let doorBody = null;
  const key = { x: 0, y: 0, carrierId: null };
  let boxBodies = [];
  let solidBodies = [];
  let levelAdvanceTimer = null;
  let doorIsOpen = false;
  let gameStarted = false;
  let levelStartedAt = null;
  let levelFinished = false;
  let levelResult = null;
  let elapsedAtFinish = null;
  let lastDoorZoneLogAt = null;
  let matchId = null;
  let matchStartedAt = null;
  let matchLevelTimes = [];
  let matchPlayers = new Map();
  let matchSaved = false;

  const players = new Map();
  const ropes = [];

  // Mantiene el punto P, pero sube el cuerpo si alguna plataforma lo atraviesa.
  function getPlayerStart(index) {
    const x = level.playerStart.x + index * 55;
    let y = level.playerStart.y + level.cellSize / 2 - PLAYER_HEIGHT / 2 - 2;

    for (let attempt = 0; attempt < level.grid.length * 2; attempt += 1) {
      const bounds = {
        min: { x: x - PLAYER_WIDTH / 2, y: y - PLAYER_HEIGHT / 2 },
        max: { x: x + PLAYER_WIDTH / 2, y: y + PLAYER_HEIGHT / 2 },
      };
      const overlapsBody = solidBodies.some((body) =>
        bounds.max.x > body.bounds.min.x &&
        bounds.min.x < body.bounds.max.x &&
        bounds.max.y > body.bounds.min.y &&
        bounds.min.y < body.bounds.max.y,
      );
      if (!overlapsBody) return { x, y };
      y -= level.cellSize;
    }

    throw new Error('No hay espacio libre para colocar a un jugador en P.');
  }

  // Reconstruye las cuerdas para que siempre unan jugadores vecinos.
  function updateRopes() {
    for (const rope of ropes) {
      if (rope.constraint) Composite.remove(engine.world, rope.constraint);
    }
    ropes.length = 0;

    const orderedPlayers = [...players.values()];
    for (let i = 0; i < orderedPlayers.length - 1; i += 1) {
      const playerA = orderedPlayers[i];
      const playerB = orderedPlayers[i + 1];
      ropes.push({ playerA, playerB, constraint: null });
    }
  }

  // La cuerda tiene holgura: solo ejerce fuerza cuando los jugadores se separan.
  function updateRopeConstraints() {
    for (const rope of ropes) {
      const dx = rope.playerB.body.position.x - rope.playerA.body.position.x;
      const dy = rope.playerB.body.position.y - rope.playerA.body.position.y;
      const distance = Math.hypot(dx, dy);

      if (!rope.constraint && distance > ROPE_LENGTH) {
        rope.constraint = Constraint.create({
          bodyA: rope.playerA.body,
          bodyB: rope.playerB.body,
          length: ROPE_LENGTH,
          stiffness: ROPE_STIFFNESS,
        });
        Composite.add(engine.world, rope.constraint);
      }

      if (rope.constraint) {
        // Al acortarse, deja de empujar a los jugadores para llegar a 150 px.
        rope.constraint.stiffness = distance > ROPE_LENGTH ? ROPE_STIFFNESS : 0;

        // Un pequeño margen evita crear y quitar la restricción en cada tick.
        if (distance < ROPE_RELEASE_DISTANCE) {
          Composite.remove(engine.world, rope.constraint);
          rope.constraint = null;
        }
      }
    }
  }

  function makeState() {
    const orderedPlayers = [...players.values()];
    return {
      roomCode: code,
      hostId: orderedPlayers[0]?.id ?? null,
      started: gameStarted,
      level: {
        seed: level.seed,
        rooms: level.rooms,
        text: level.text,
        grid: level.grid,
        cellSize: level.cellSize,
        key: {
          x: key.x,
          y: key.y,
          carried: key.carrierId !== null,
        },
        buttons: level.buttons.map((button) => ({
          id: button.id,
          x: button.x,
          y: button.y,
          width: button.width,
          height: button.height,
          triggerZone: { ...button.triggerZone },
          pressed: button.pressed,
          remainingSeconds: button.pressed
            ? (button.boxWasPressed ? 0 : BUTTON_HOLD_SECONDS)
            : Math.max(0, button.remainingMs / 1000),
        })),
        barriers: level.barriers.map(({ id, x, y, width, height, open }) => ({
          id,
          x,
          y,
          width,
          height,
          open,
        })),
        door: { ...level.door, open: doorIsOpen },
        doorZone: { ...level.doorZone },
        boxes: boxBodies.map((body, index) => ({ ...level.boxes[index], x: body.position.x, y: body.position.y })),
        box: boxBodies[0]
          ? { ...level.boxes[0], x: boxBodies[0].position.x, y: boxBodies[0].position.y }
          : null,
        timeLimit: level.timeLimit,
      },
      players: orderedPlayers.map(({ id, name, body, color }, index) => ({
        id,
        name,
        number: index + 1,
        x: body.position.x,
        y: body.position.y,
        width: PLAYER_WIDTH,
        height: PLAYER_HEIGHT,
        color,
      })),
      // Estima la tensión según cuánto se estira la cuerda sobre su longitud de reposo.
      ropes: ropes.map(({ playerA, playerB }) => {
        const dx = playerB.body.position.x - playerA.body.position.x;
        const dy = playerB.body.position.y - playerA.body.position.y;
        const distance = Math.hypot(dx, dy);
        return {
          x1: playerA.body.position.x,
          y1: playerA.body.position.y,
          x2: playerB.body.position.x,
          y2: playerB.body.position.y,
          tension: Math.max(0, Math.min(1, (distance / ROPE_LENGTH - 1) * 4)),
        };
      }),
      timeRemaining: Math.max(
        0,
        Math.ceil(
          level.timeLimit - (elapsedAtFinish ?? (
            levelStartedAt === null ? 0 : (Date.now() - levelStartedAt) / 1000
          )),
        ),
      ),
      levelFinished,
      levelResult,
      timeElapsed: elapsedAtFinish,
    };
  }

  function sendState() {
    // Los estados se envían solo a los sockets que están dentro de esta sala.
    io.to(code).emit('state', makeState());
  }

  function resetLevel(startGameWhenReady = true) {
    if (doorIsOpen) Composite.add(engine.world, doorBody);
    doorIsOpen = false;
    level.barriers.forEach((barrier) => {
      if (barrier.open) Composite.add(engine.world, barrier.bodies);
      barrier.open = false;
    });
    level.buttons.forEach((button) => {
      button.pressed = false;
      button.wasPressed = false;
      button.boxWasPressed = false;
      button.activatedUntil = null;
      button.remainingMs = 0;
    });
    key.x = level.key.x;
    key.y = level.key.y;
    key.carrierId = null;
    resetBoxes();

    [...players.values()].forEach((player, index) => {
      Body.setPosition(player.body, getPlayerStart(index));
      Body.setVelocity(player.body, { x: 0, y: 0 });
      player.keys = { left: false, right: false, jump: false };
      player.jumpWasPressed = false;
      player.resetHoldStartedAt = null;
      player.resetTriggered = false;
    });

    levelStartedAt = Date.now();
    gameStarted = startGameWhenReady;
    levelFinished = false;
    levelResult = null;
    elapsedAtFinish = null;
  }

  // Devuelve todas las cajas a sus posiciones iniciales y detiene su movimiento.
  function resetBoxes() {
    boxBodies.forEach((body, index) => {
      const start = level.boxes[index];
      Body.setPosition(body, { x: start.x, y: start.y });
      Body.setVelocity(body, { x: 0, y: 0 });
      Body.setAngle(body, 0);
      Body.setAngularVelocity(body, 0);
    });
  }

  function loadLevelByIndex(index, startGameWhenReady = true) {
    if (!Number.isInteger(index) || index < 0 || index >= room.totalLevels) {
      console.log(`[Sala ${code}] Índice ${index} fuera del rango de niveles.`);
      return false;
    }

    if (levelAdvanceTimer) {
      clearTimeout(levelAdvanceTimer);
      levelAdvanceTimer = null;
    }

    const oldBodies = room.levelBodies;
    if (oldBodies.length > 0) {
      console.log(`[Sala ${code}] Quitando ${oldBodies.length} cuerpos del nivel ${room.levelIndex + 1}.`);
      Composite.remove(engine.world, oldBodies);
    }
    for (const rope of ropes) {
      if (rope.constraint) Composite.remove(engine.world, rope.constraint);
      rope.constraint = null;
    }
    console.log(`[Sala ${code}] Constraints de cuerda anteriores retiradas.`);

    const generatedLevel = generateLevel(seed, index);
    const loadedLevel = loadLevel(generatedLevel.text);
    level = {
      ...loadedLevel,
      seed: generatedLevel.seed,
      rooms: generatedLevel.rooms,
      timeLimit: generatedLevel.timeLimit ?? DEFAULT_LEVEL_TIME_SECONDS,
      boxes: loadedLevel.boxes.map((cell) => ({
        x: cell.x,
        y: cell.y + loadedLevel.cellSize / 2 - BOX_SIZE / 2 - 1,
        width: BOX_SIZE,
        height: BOX_SIZE,
        density: generatedLevel.box?.density ?? 0.02,
      })),
    };
    room.levelIndex = index;
    platforms = level.terrainBodies;
    doorBody = level.doorBody;
    boxBodies = level.boxes.map((box) => Bodies.rectangle(box.x, box.y, box.width, box.height, {
        density: box.density,
        friction: 0.8,
        frictionAir: 0.01,
      }));
    solidBodies = [
      ...level.terrainBodies,
      ...level.barriers.flatMap(({ bodies }) => bodies),
      doorBody,
      ...boxBodies,
    ];
    room.levelBodies = [
      ...level.bodies,
      ...boxBodies,
    ];
    Composite.add(engine.world, room.levelBodies);
    console.log(`[Sala ${code}] Añadidos ${room.levelBodies.length} cuerpos del nivel ${index + 1}.`);

    doorIsOpen = false;
    key.x = level.key.x;
    key.y = level.key.y;
    key.carrierId = null;
    level.buttons.forEach((button) => {
      button.pressed = false;
      button.wasPressed = false;
      button.activatedUntil = null;
      button.remainingMs = 0;
    });

    resetLevel(startGameWhenReady);
    updateRopes();
    console.log(`[Sala ${code}] Jugadores recolocados: ${players.size}; cuerda reconstruida.`);

    sendState();
    io.to(code).emit('levelLoaded', {
      levelNumber: index + 1,
      totalLevels: room.totalLevels,
      map: makeState().level,
    });
    console.log(`[Sala ${code}] Nivel ${index + 1}/${room.totalLevels} enviado como levelLoaded.`);
    return true;
  }

  async function finishLevel(result) {
    if (levelFinished || levelStartedAt === null) return;
    levelFinished = true;
    levelResult = result;
    elapsedAtFinish = Math.min(
      level.timeLimit,
      (Date.now() - levelStartedAt) / 1000,
    );
    const levelNumber = room.levelIndex + 1;
    const hasNext = room.levelIndex < room.totalLevels - 1;
    matchLevelTimes.push({ levelNumber, timeSeconds: Number(elapsedAtFinish.toFixed(2)) });
    const isMatchFinished = result === 'timeout' || (result === 'win' && !hasNext);
    let match = null;
    if (isMatchFinished) {
      match = {
        id: matchId || randomUUID(),
        roomCode: code,
        players: [...matchPlayers.values()],
        levelReached: levelNumber,
        levelTimes: [...matchLevelTimes],
        totalTime: Number(((Date.now() - (matchStartedAt ?? Date.now())) / 1000).toFixed(2)),
        result: result === 'win' ? 'ganada' : 'perdida',
        date: new Date().toISOString(),
      };
      if (!matchSaved) {
        matchSaved = true;
        try {
          await savePartida(match);
          console.log(`[Sala ${code}] Partida ${match.id} guardada (${match.result}).`);
        } catch (error) {
          console.error(`[Sala ${code}] No se pudo guardar la partida: ${error.message}`);
        }
      }
    }

    io.to(code).emit('levelComplete', {
      result,
      timeElapsed: elapsedAtFinish,
      levelNumber,
      totalLevels: room.totalLevels,
      hasNext,
      match,
    });
    console.log(`[Sala ${code}] Nivel ${levelNumber} terminado: ${result}. Siguiente: ${hasNext}.`);

    if (result === 'win' && hasNext && !levelAdvanceTimer) {
      levelAdvanceTimer = setTimeout(() => {
        levelAdvanceTimer = null;
        if (levelFinished && levelResult === 'win') {
          loadLevelByIndex(room.levelIndex + 1);
        }
      }, 3000);
      console.log(`[Sala ${code}] Avance programado en 3000 ms.`);
    }
  }

  function allPlayersInDoorZone() {
    const now = Date.now();
    const doorZone = level.doorZone;
    const playerStates = [...players.values()].map((player) => {
      const { x, y } = player.body.position;
      const inside = x >= doorZone.left &&
        x <= doorZone.right &&
        y >= doorZone.top &&
        y <= doorZone.bottom;
      return {
        id: player.id,
        x,
        y,
        inside: inside ? 'dentro' : 'fuera',
        disconnected: player.disconnected === true,
      };
    });

    if (lastDoorZoneLogAt === null || now - lastDoorZoneLogAt >= 1000) {
      lastDoorZoneLogAt = now;
      const anyDisconnected = playerStates.some(({ disconnected }) => disconnected);
      console.log(`[Sala ${code}] Zona puerta: ${JSON.stringify({
        playersCounted: players.size,
        doorZone,
        players: playerStates,
        anyDisconnected,
      })}`);
    }

    return players.size > 0 && [...players.values()].every(({ body }) =>
      body.position.x >= level.doorZone.left &&
      body.position.x <= level.doorZone.right &&
      body.position.y >= level.doorZone.top &&
      body.position.y <= level.doorZone.bottom,
    );
  }

  // Al soltar un botón, su barrera permanece abierta unos segundos.
  function updatePressureButtons() {
    const now = Date.now();
    for (const button of level.buttons) {
      const zone = button.triggerZone;
      const centerIsOverButton = ({ x, y }) =>
        x >= zone.x - zone.width / 2 &&
        x <= zone.x + zone.width / 2 &&
        y >= zone.y - zone.height / 2 &&
        y <= zone.y + zone.height / 2;
      const playerPressed = [...players.values()].some(({ body }) => centerIsOverButton(body.position));
      const boxPressed = boxBodies.some((body) => centerIsOverButton(body.position));
      const isPressed = playerPressed || boxPressed;

      if (isPressed) button.activatedUntil = null;
      else if (button.wasPressed && !button.boxWasPressed) button.activatedUntil = now + BUTTON_HOLD_MS;
      button.pressed = isPressed;
      button.wasPressed = isPressed;
      button.boxWasPressed = boxPressed;
      button.remainingMs = isPressed
        ? BUTTON_HOLD_MS
        : Math.max(0, (button.activatedUntil ?? 0) - now);

      const barrier = level.barriers.find((candidate) => candidate.id === `G${button.id.slice(1)}`);
      const playerInsideBarrier = barrier && [...players.values()].some(({ body }) =>
        barrier.bodies.some((gateBody) =>
          body.bounds.max.x > gateBody.bounds.min.x &&
          body.bounds.min.x < gateBody.bounds.max.x &&
          body.bounds.max.y > gateBody.bounds.min.y &&
          body.bounds.min.y < gateBody.bounds.max.y,
        ),
      );
      const buttonIsActive = isPressed || button.remainingMs > 0;
      const shouldBeOpen = buttonIsActive || Boolean(barrier?.open && playerInsideBarrier);
      if (barrier && shouldBeOpen !== barrier.open) {
        barrier.open = shouldBeOpen;
        if (shouldBeOpen) Composite.remove(engine.world, barrier.bodies);
        else Composite.add(engine.world, barrier.bodies);
      }
    }
  }

  function addPlayer(socket, name) {
    const color = COLORS.find((candidate) =>
      ![...players.values()].some((player) => player.color === candidate),
    );
    const spawn = getPlayerStart(players.size);
    const body = Bodies.rectangle(
      spawn.x,
      spawn.y,
      PLAYER_WIDTH,
      PLAYER_HEIGHT,
      {
        friction: 0,
        frictionAir: 0.02,
        restitution: 0,
      },
    );
    Composite.add(engine.world, body);
    socket.join(code);
    socket.data.roomCode = code;

    players.set(socket.id, {
      id: socket.id,
      name,
      body,
      color,
      keys: { left: false, right: false, jump: false },
      jumpWasPressed: false,
      resetHoldStartedAt: null,
      resetTriggered: false,
    });
    if (matchId && gameStarted && !matchSaved) {
      matchPlayers.set(socket.id, { name, color });
    }
    updateRopes();
    sendState();
  }

  function handleInput(socket, input = {}) {
    const player = players.get(socket.id);
    if (!player || !gameStarted || levelFinished) return;
    player.keys = {
      left: input.left === true,
      right: input.right === true,
      jump: input.jump === true,
      reset: input.reset === true,
    };
  }

  function restartLevel() {
    if (!levelFinished) return;
    if (levelAdvanceTimer) {
      clearTimeout(levelAdvanceTimer);
      levelAdvanceTimer = null;
    }
    loadLevelByIndex(room.levelIndex);
  }

  function startGame(socket) {
    const hostId = players.keys().next().value;
    if (gameStarted || socket.id !== hostId) return;
    matchId = randomUUID();
    matchStartedAt = Date.now();
    matchLevelTimes = [];
    matchPlayers = new Map([...players.values()].map(({ id, name, color }) => [id, { name, color }]));
    matchSaved = false;
    resetLevel();
    sendState();
  }

  function playAgain() {
    if (!levelFinished) return;
    matchId = randomUUID();
    matchStartedAt = Date.now();
    matchLevelTimes = [];
    matchPlayers = new Map([...players.values()].map(({ id, name, color }) => [id, { name, color }]));
    matchSaved = false;
    loadLevelByIndex(0);
  }

  function removePlayer(socket) {
    const player = players.get(socket.id);
    if (!player) return;
    if (key.carrierId === socket.id) {
      key.carrierId = null;
      key.x = player.body.position.x;
      key.y = player.body.position.y;
    }
    Composite.remove(engine.world, player.body);
    players.delete(socket.id);
    delete socket.data.roomCode;
    updateRopes();
    sendState();
  }

  loadLevelByIndex(0, false);

  const tickInterval = setInterval(() => {
    if (!gameStarted) return;
    if (levelFinished) {
      sendState();
      return;
    }

    for (const player of players.values()) {
      const { body, keys } = player;
      if (keys.reset) {
        if (player.resetHoldStartedAt === null) player.resetHoldStartedAt = Date.now();
        if (!player.resetTriggered && Date.now() - player.resetHoldStartedAt >= 1500) {
          resetBoxes();
          player.resetTriggered = true;
        }
      } else {
        player.resetHoldStartedAt = null;
        player.resetTriggered = false;
      }
      let horizontalSpeed = 0;
      const speed = player.id === key.carrierId ? KEY_CARRIER_SPEED : PLAYER_SPEED;
      if (keys.left) horizontalSpeed -= speed;
      if (keys.right) horizontalSpeed += speed;
      Body.setVelocity(body, { x: horizontalSpeed, y: body.velocity.y });

      // Saltar solo al empezar a pulsar espacio y si está tocando una plataforma.
      const onGround = Query.collides(body, platforms).some(({ bodyA, bodyB }) => {
        const platform = bodyA === body ? bodyB : bodyA;
        return body.velocity.y >= 0 && body.bounds.max.y <= platform.bounds.min.y + 2;
      });
      if (keys.jump && !player.jumpWasPressed && onGround) {
        Body.setVelocity(body, { x: body.velocity.x, y: -11 });
      }
      player.jumpWasPressed = keys.jump;
    }

    updateRopeConstraints();
    for (let step = 0; step < PHYSICS_SUBSTEPS; step += 1) {
      Engine.update(engine, TICK_MS / PHYSICS_SUBSTEPS);

      for (const boxBody of boxBodies) {
        const speed = Math.hypot(boxBody.velocity.x, boxBody.velocity.y);
        if (speed > BOX_MAX_SPEED) {
          const scale = BOX_MAX_SPEED / speed;
          Body.setVelocity(boxBody, {
            x: boxBody.velocity.x * scale,
            y: boxBody.velocity.y * scale,
          });
        }
      }
    }

    // Recupera jugadores que hayan cruzado el límite inferior sin tocar sus cuerdas.
    [...players.values()].forEach((player, index) => {
      if (player.body.position.y <= level.height) return;
      console.warn(`[Sala ${code}] ${player.id} cayó bajo el nivel; vuelve a P.`);
      Body.setPosition(player.body, getPlayerStart(index));
      Body.setVelocity(player.body, { x: 0, y: 0 });
      Body.setAngularVelocity(player.body, 0);
      player.keys = { left: false, right: false, jump: false };
      player.jumpWasPressed = false;
    });

    boxBodies.forEach((body, index) => {
      if (
        body.position.y <= level.height &&
        body.position.x >= 0 &&
        body.position.x <= level.width
      ) return;
      const start = level.boxes[index];
      Body.setPosition(body, { x: start.x, y: start.y });
      Body.setVelocity(body, { x: 0, y: 0 });
      Body.setAngle(body, 0);
      Body.setAngularVelocity(body, 0);
    });

    updatePressureButtons();

    // Recoger la llave al tocarla y hacer que acompañe a quien la lleva.
    if (key.carrierId === null) {
      for (const player of players.values()) {
        const bounds = player.body.bounds;
        if (
          bounds.max.x >= key.x - level.key.radius &&
          bounds.min.x <= key.x + level.key.radius &&
          bounds.max.y >= key.y - level.key.radius &&
          bounds.min.y <= key.y + level.key.radius
        ) {
          key.carrierId = player.id;
          break;
        }
      }
    }

    const keyCarrier = players.get(key.carrierId);
    if (keyCarrier) {
      key.x = keyCarrier.body.position.x + 22;
      key.y = keyCarrier.body.position.y - 35;

      // La llave abre la puerta al tocarla; al abrirse, deja de bloquear el paso.
      const bounds = keyCarrier.body.bounds;
      if (
        !doorIsOpen &&
        bounds.max.x >= doorBody.bounds.min.x - 2 &&
        bounds.min.x <= doorBody.bounds.max.x + 2 &&
        bounds.max.y >= doorBody.bounds.min.y &&
        bounds.min.y <= doorBody.bounds.max.y
      ) {
        doorIsOpen = true;
        Composite.remove(engine.world, doorBody);
      }
    }

    if (levelStartedAt !== null) {
      const timeElapsed = (Date.now() - levelStartedAt) / 1000;
      if (timeElapsed >= level.timeLimit) finishLevel('timeout');
      else if (doorIsOpen && allPlayersInDoorZone()) finishLevel('win');
    }

    sendState();
  }, TICK_MS);

  return Object.assign(room, {
    players,
    addPlayer,
    handleInput,
    startGame,
    restartLevel,
    playAgain,
    removePlayer,
    stop: () => {
      clearInterval(tickInterval);
      if (levelAdvanceTimer) {
        clearTimeout(levelAdvanceTimer);
        levelAdvanceTimer = null;
        console.log(`[Sala ${code}] Avance cancelado al detener la sala.`);
      }
    },
  });
}

function createGame(io) {
  const rooms = new Map();
  let nextLevelSeed = Math.floor(Math.random() * 0x100000000) >>> 0;

  function makeRoomSeed() {
    const seed = nextLevelSeed;
    nextLevelSeed = (nextLevelSeed + 0x9e3779b9) >>> 0;
    return seed;
  }

  function validateName(value) {
    if (typeof value !== 'string') return null;
    const name = value.trim();
    if (!name || name.length > 16) return null;
    return name;
  }

  function generateRoomCode() {
    let code;
    do {
      code = Array.from({ length: 4 }, () =>
        ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)],
      ).join('');
    } while (rooms.has(code));
    return code;
  }

  io.on('connection', (socket) => {
    socket.data.roomCode = null;

    socket.on('createRoom', (request = {}, respond = () => {}) => {
      if (socket.data.roomCode) {
        respond({ ok: false, error: 'Ya estás dentro de una sala.' });
        return;
      }
      const name = validateName(request.name);
      if (!name) {
        respond({ ok: false, error: 'Escribe un nombre de hasta 16 caracteres.' });
        return;
      }

      const code = generateRoomCode();
      const room = createRoom(io, code, makeRoomSeed());
      rooms.set(code, room);
      room.addPlayer(socket, name);
      respond({ ok: true, code, name });
    });

    socket.on('joinRoom', (request = {}, respond = () => {}) => {
      if (socket.data.roomCode) {
        respond({ ok: false, error: 'Ya estás dentro de una sala.' });
        return;
      }
      const name = validateName(request.name);
      if (!name) {
        respond({ ok: false, error: 'Escribe un nombre de hasta 16 caracteres.' });
        return;
      }
      const code = typeof request.code === 'string' ? request.code.trim().toUpperCase() : '';
      const room = rooms.get(code);
      if (!/^[A-Z]{4}$/.test(code) || !room) {
        respond({ ok: false, error: 'No existe una sala con ese código.' });
        return;
      }
      if (room.players.size >= COLORS.length) {
        respond({ ok: false, error: 'La sala está llena.' });
        return;
      }

      room.addPlayer(socket, name);
      respond({ ok: true, code, name });
    });

    socket.on('input', (input) => {
      const room = rooms.get(socket.data.roomCode);
      if (room) room.handleInput(socket, input);
    });

    socket.on('restartLevel', () => {
      const room = rooms.get(socket.data.roomCode);
      if (room) room.restartLevel();
    });

    socket.on('playAgain', () => {
      const room = rooms.get(socket.data.roomCode);
      if (room) room.playAgain();
    });

    socket.on('startGame', () => {
      const room = rooms.get(socket.data.roomCode);
      if (room) room.startGame(socket);
    });

    socket.on('disconnect', () => {
      const code = socket.data.roomCode;
      const room = rooms.get(code);
      if (!room) return;
      room.removePlayer(socket);
      if (room.players.size === 0) {
        room.stop();
        rooms.delete(code);
      }
    });
  });
}

module.exports = createGame;
