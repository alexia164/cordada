const Matter = require('matter-js');

const { Engine, Bodies, Body, Composite, Constraint, Query } = Matter;

const TICK_MS = 1000 / 30;
const LEVEL_TIME_SECONDS = 120;
const ROPE_LENGTH = 150;
const ROPE_STIFFNESS = 0.02;
const ROPE_RELEASE_DISTANCE = 145;
const COLORS = ['#e56b55', '#4b83c3', '#e3b341', '#8a62b5'];
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const KEY_START = { x: 680, y: 265, radius: 12 };
const DOOR_DATA = { x: 760, y: 545, width: 40, height: 70 };
const DOOR_ZONE = { left: 710, right: 800, top: 490, bottom: 600 };
const PRESSURE_BUTTON = { x: 480, y: 574, width: 80, height: 12 };
const KEY_BARRIER = { x: 555, y: 335, width: 20, height: 120 };

// Estas plataformas se crean una vez por cada sala.
const PLATFORM_DATA = [
  [400, 590, 800, 20],
  [170, 480, 180, 20],
  [430, 390, 180, 20],
  [680, 300, 180, 20],
  [300, 220, 180, 20],
];

function createRoom(io, code) {
  const engine = Engine.create();
  engine.gravity.y = 1;

  const platforms = PLATFORM_DATA.map(([x, y, width, height]) =>
    Bodies.rectangle(x, y, width, height, { isStatic: true }),
  );
  Composite.add(engine.world, platforms);

  // La barrera física bloquea el salto hacia la plataforma de la llave.
  const barrierBody = Bodies.rectangle(
    KEY_BARRIER.x,
    KEY_BARRIER.y,
    KEY_BARRIER.width,
    KEY_BARRIER.height,
    { isStatic: true },
  );
  Composite.add(engine.world, barrierBody);
  let buttonIsPressed = false;
  let barrierIsOpen = false;

  // La puerta cerrada también es un obstáculo físico para los jugadores.
  const doorBody = Bodies.rectangle(
    DOOR_DATA.x,
    DOOR_DATA.y,
    DOOR_DATA.width,
    DOOR_DATA.height,
    { isStatic: true },
  );
  Composite.add(engine.world, doorBody);
  const key = { x: KEY_START.x, y: KEY_START.y, carrierId: null };
  let doorIsOpen = false;
  let gameStarted = false;
  let levelStartedAt = null;
  let levelFinished = false;
  let levelResult = null;
  let elapsedAtFinish = null;

  const players = new Map();
  const ropes = [];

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
      players: orderedPlayers.map(({ id, name, body, color }, index) => ({
        id,
        name,
        number: index + 1,
        x: body.position.x,
        y: body.position.y,
        width: 40,
        height: 50,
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
      key: {
        x: key.x,
        y: key.y,
        carried: key.carrierId !== null,
      },
      pressureButton: { ...PRESSURE_BUTTON, pressed: buttonIsPressed },
      barrier: { ...KEY_BARRIER, open: barrierIsOpen },
      door: { ...DOOR_DATA, open: doorIsOpen },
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
      platforms: PLATFORM_DATA.map(([x, y, width, height]) => ({
        x,
        y,
        width,
        height,
      })),
    };
  }

  function sendState() {
    // Los estados se envían solo a los sockets que están dentro de esta sala.
    io.to(code).emit('state', makeState());
  }

  function resetLevel() {
    if (doorIsOpen) Composite.add(engine.world, doorBody);
    doorIsOpen = false;
    if (barrierIsOpen) Composite.add(engine.world, barrierBody);
    barrierIsOpen = false;
    buttonIsPressed = false;
    key.x = KEY_START.x;
    key.y = KEY_START.y;
    key.carrierId = null;

    [...players.values()].forEach((player, index) => {
      Body.setPosition(player.body, { x: 100 + index * 55, y: 550 });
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

  function finishLevel(result) {
    if (levelFinished || levelStartedAt === null) return;
    levelFinished = true;
    levelResult = result;
    elapsedAtFinish = Math.min(
      LEVEL_TIME_SECONDS,
      (Date.now() - levelStartedAt) / 1000,
    );
    io.to(code).emit('levelComplete', { result, timeElapsed: elapsedAtFinish });
  }

  function allPlayersInDoorZone() {
    return players.size > 0 && [...players.values()].every(({ body }) =>
      body.position.x >= DOOR_ZONE.left &&
      body.position.x <= DOOR_ZONE.right &&
      body.position.y >= DOOR_ZONE.top &&
      body.position.y <= DOOR_ZONE.bottom,
    );
  }

  // Cualquier jugador que pise la placa mantiene abierta la barrera.
  function updatePressureButton() {
    const left = PRESSURE_BUTTON.x - PRESSURE_BUTTON.width / 2;
    const right = PRESSURE_BUTTON.x + PRESSURE_BUTTON.width / 2;
    const top = PRESSURE_BUTTON.y - PRESSURE_BUTTON.height / 2;
    const bottom = PRESSURE_BUTTON.y + PRESSURE_BUTTON.height / 2;
    const isPressed = [...players.values()].some(({ body }) =>
      body.bounds.max.x >= left &&
      body.bounds.min.x <= right &&
      body.bounds.max.y >= top &&
      body.bounds.min.y <= bottom,
    );

    if (isPressed === buttonIsPressed) return;
    buttonIsPressed = isPressed;
    barrierIsOpen = isPressed;

    if (barrierIsOpen) Composite.remove(engine.world, barrierBody);
    else Composite.add(engine.world, barrierBody);
  }

  function addPlayer(socket, name) {
    const color = COLORS.find((candidate) =>
      ![...players.values()].some((player) => player.color === candidate),
    );
    const body = Bodies.rectangle(100 + players.size * 55, 550, 40, 50, {
      friction: 0,
      frictionAir: 0.02,
      restitution: 0,
    });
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
      const speed = player.id === key.carrierId ? 3.5 : 5;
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
    updatePressureButton();

    // Recoger la llave al tocarla y hacer que acompañe a quien la lleva.
    if (key.carrierId === null) {
      for (const player of players.values()) {
        const bounds = player.body.bounds;
        if (
          bounds.max.x >= key.x - KEY_START.radius &&
          bounds.min.x <= key.x + KEY_START.radius &&
          bounds.max.y >= key.y - KEY_START.radius &&
          bounds.min.y <= key.y + KEY_START.radius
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
    stop: () => clearInterval(tickInterval),
  };
}

function createGame(io) {
  const rooms = new Map();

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
      const room = createRoom(io, code);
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
