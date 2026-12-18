const Matter = require('matter-js');
const { generateLevel, loadLevel, LEVEL_DEFINITIONS } = require('./levels');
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
const LEVEL_TIME_SECONDS = 120;
const LEVEL_COMPLETE_MESSAGE_MS = 2000;
const ROPE_STIFFNESS = 0.02;
const ROPE_RELEASE_DISTANCE = 145;
const COLORS = ['#e56b55', '#4b83c3', '#e3b341', '#8a62b5'];
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function createRoom(io, code, seed) {
  const generatedLevel = generateLevel(seed);
  const loadedLevel = loadLevel(generatedLevel.text);
  let currentLevelIndex = generatedLevel.number - 1;
  let level = {
    ...loadedLevel,
    seed: generatedLevel.seed,
    rooms: generatedLevel.rooms,
    box: loadedLevel.boxCell
      ? {
        x: loadedLevel.boxCell.x,
        y: loadedLevel.boxCell.y + loadedLevel.cellSize / 2 - BOX_SIZE / 2 - 1,
        width: BOX_SIZE,
        height: BOX_SIZE,
        density: generatedLevel.box?.density ?? 0.02,
      }
      : null,
  };
  const engine = Engine.create();
  engine.gravity.y = 1;

  let platforms = level.terrainBodies;
  Composite.add(engine.world, level.bodies);

  // La puerta cerrada también es un obstáculo físico para los jugadores.
  let doorBody = level.doorBody;
  const key = { x: level.key.x, y: level.key.y, carrierId: null };
  let boxBody = level.box
    ? Bodies.rectangle(level.box.x, level.box.y, level.box.width, level.box.height, {
      density: level.box.density,
      friction: 0.8,
      frictionAir: 0.01,
    })
    : null;
  if (boxBody) Composite.add(engine.world, boxBody);
  let doorIsOpen = false;
  let gameStarted = false;
  let levelStartedAt = null;
  let levelFinished = false;
  let levelResult = null;
  let elapsedAtFinish = null;
  let nextLevelTimeout = null;

  const players = new Map();
  const ropes = [];
  let solidBodies = [
    ...level.terrainBodies,
    ...level.barriers.flatMap(({ bodies }) => bodies),
    doorBody,
    ...(boxBody ? [boxBody] : []),
  ];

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
          pressed: button.pressed,
          remainingSeconds: button.pressed
            ? BUTTON_HOLD_SECONDS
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
        box: boxBody
          ? { ...level.box, x: boxBody.position.x, y: boxBody.position.y }
          : null,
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
          LEVEL_TIME_SECONDS - (elapsedAtFinish ?? (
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

  function resetLevel() {
    if (doorIsOpen) Composite.add(engine.world, doorBody);
    doorIsOpen = false;
    level.barriers.forEach((barrier) => {
      if (barrier.open) Composite.add(engine.world, barrier.bodies);
      barrier.open = false;
    });
    level.buttons.forEach((button) => {
      button.pressed = false;
      button.wasPressed = false;
      button.activatedUntil = null;
      button.remainingMs = 0;
    });
    key.x = level.key.x;
    key.y = level.key.y;
    key.carrierId = null;
    if (boxBody) {
      Body.setPosition(boxBody, { x: level.box.x, y: level.box.y });
      Body.setVelocity(boxBody, { x: 0, y: 0 });
      Body.setAngle(boxBody, 0);
      Body.setAngularVelocity(boxBody, 0);
    }

    [...players.values()].forEach((player, index) => {
      Body.setPosition(player.body, getPlayerStart(index));
      Body.setVelocity(player.body, { x: 0, y: 0 });
      player.keys = { left: false, right: false, jump: false };
      player.jumpWasPressed = false;
    });

    levelStartedAt = Date.now();
    gameStarted = true;
    levelFinished = false;
    levelResult = null;
    elapsedAtFinish = null;
  }

  function loadNextLevel() {
    const nextLevelIndex = currentLevelIndex + 1;
    if (nextLevelIndex >= LEVEL_DEFINITIONS.length) return;

    // Quita del mundo el mapa, sus objetos móviles y cualquier cuerda activa.
    for (const rope of ropes) {
      if (rope.constraint) Composite.remove(engine.world, rope.constraint);
      rope.constraint = null;
    }
    Composite.remove(engine.world, level.bodies);
    if (boxBody) Composite.remove(engine.world, boxBody);

    const nextGeneratedLevel = generateLevel(seed, nextLevelIndex + 1);
    const loadedLevel = loadLevel(nextGeneratedLevel.text);
    level = {
      ...loadedLevel,
      seed: nextGeneratedLevel.seed,
      rooms: nextGeneratedLevel.rooms,
      box: loadedLevel.boxCell
        ? {
          x: loadedLevel.boxCell.x,
          y: loadedLevel.boxCell.y + loadedLevel.cellSize / 2 - BOX_SIZE / 2 - 1,
          width: BOX_SIZE,
          height: BOX_SIZE,
          density: nextGeneratedLevel.box?.density ?? 0.02,
        }
        : null,
    };
    currentLevelIndex = nextLevelIndex;
    platforms = level.terrainBodies;
    doorBody = level.doorBody;
    key.x = level.key.x;
    key.y = level.key.y;
    key.carrierId = null;
    boxBody = level.box
      ? Bodies.rectangle(level.box.x, level.box.y, level.box.width, level.box.height, {
        density: level.box.density,
        friction: 0.8,
        frictionAir: 0.01,
      })
      : null;
    Composite.add(engine.world, level.bodies);
    if (boxBody) Composite.add(engine.world, boxBody);
    solidBodies = [
      ...level.terrainBodies,
      ...level.barriers.flatMap(({ bodies }) => bodies),
      doorBody,
      ...(boxBody ? [boxBody] : []),
    ];
    doorIsOpen = false;
    level.buttons.forEach((button) => {
      button.pressed = false;
      button.wasPressed = false;
      button.activatedUntil = null;
      button.remainingMs = 0;
    });

    [...players.values()].forEach((player, index) => {
      Body.setPosition(player.body, getPlayerStart(index));
      Body.setVelocity(player.body, { x: 0, y: 0 });
      player.keys = { left: false, right: false, jump: false };
      player.jumpWasPressed = false;
    });
    updateRopes();
    levelStartedAt = Date.now();
    gameStarted = true;
    levelFinished = false;
    levelResult = null;
    elapsedAtFinish = null;
    sendState();
  }

  function finishLevel(result) {
    if (levelFinished || levelStartedAt === null) return;
    levelFinished = true;
    levelResult = result;
    elapsedAtFinish = Math.min(
      LEVEL_TIME_SECONDS,
      (Date.now() - levelStartedAt) / 1000,
    );
    io.to(code).emit('levelComplete', { result, timeElapsed: elapsedAtFinish });
    if (result === 'win' && currentLevelIndex < LEVEL_DEFINITIONS.length - 1) {
      nextLevelTimeout = setTimeout(() => {
        nextLevelTimeout = null;
        if (levelFinished && levelResult === 'win') loadNextLevel();
      }, LEVEL_COMPLETE_MESSAGE_MS);
    }
  }

  function allPlayersInDoorZone() {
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
      const bounds = button.body.bounds;
      const isPressed = [...players.values()].some(({ body }) =>
        body.bounds.max.x >= bounds.min.x &&
        body.bounds.min.x <= bounds.max.x &&
        body.bounds.max.y >= bounds.min.y &&
        body.bounds.min.y <= bounds.max.y,
      );

      if (isPressed) button.activatedUntil = null;
      else if (button.wasPressed) button.activatedUntil = now + BUTTON_HOLD_MS;
      button.pressed = isPressed;
      button.wasPressed = isPressed;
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
      const shouldBeOpen = isPressed || button.remainingMs > 0 || playerInsideBarrier;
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
    });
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
    };
  }

  function restartLevel() {
    if (!levelFinished) return;
    if (nextLevelTimeout) {
      clearTimeout(nextLevelTimeout);
      nextLevelTimeout = null;
    }
    resetLevel();
    sendState();
  }

  function startGame(socket) {
    const hostId = players.keys().next().value;
    if (gameStarted || socket.id !== hostId) return;
    resetLevel();
    sendState();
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

  const tickInterval = setInterval(() => {
    if (!gameStarted) return;
    if (levelFinished) {
      sendState();
      return;
    }

    for (const player of players.values()) {
      const { body, keys } = player;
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
    Engine.update(engine, TICK_MS);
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
      if (timeElapsed >= LEVEL_TIME_SECONDS) finishLevel('timeout');
      else if (doorIsOpen && allPlayersInDoorZone()) finishLevel('win');
    }

    sendState();
  }, TICK_MS);

  return {
    players,
    addPlayer,
    handleInput,
    startGame,
    restartLevel,
    removePlayer,
    stop: () => {
      clearInterval(tickInterval);
      if (nextLevelTimeout) clearTimeout(nextLevelTimeout);
    },
  };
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
