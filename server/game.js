const Matter = require('matter-js');

const { Engine, Bodies, Body, Composite, Query } = Matter;

const TICK_MS = 1000 / 30;
const COLORS = ['#e56b55', '#4b83c3', '#e3b341', '#8a62b5'];

// Estas plataformas se crean una vez y son compartidas por toda la partida.
const PLATFORM_DATA = [
  [400, 590, 800, 20],
  [170, 480, 180, 20],
  [430, 390, 180, 20],
  [680, 300, 180, 20],
  [300, 220, 180, 20],
];

function createGame(io) {
  const engine = Engine.create();
  engine.gravity.y = 1;

  const platforms = PLATFORM_DATA.map(([x, y, width, height]) =>
    Bodies.rectangle(x, y, width, height, { isStatic: true }),
  );
  Composite.add(engine.world, platforms);

  // La clave de este mapa es el id único que Socket.IO da a cada conexión.
  const players = new Map();

  function makeState() {
    return {
      players: [...players.values()].map(({ id, body, color }) => ({
        id,
        x: body.position.x,
        y: body.position.y,
        width: 40,
        height: 50,
        color,
      })),
      platforms: PLATFORM_DATA.map(([x, y, width, height]) => ({
        x,
        y,
        width,
        height,
      })),
    };
  }

  function sendState() {
    io.emit('state', makeState());
  }

  io.on('connection', (socket) => {
    if (players.size >= COLORS.length) {
      socket.emit('serverFull');
      socket.disconnect(true);
      return;
    }

    const color = COLORS.find((candidate) =>
      ![...players.values()].some((player) => player.color === candidate),
    );
    const body = Bodies.rectangle(100 + players.size * 55, 550, 40, 50, {
      friction: 0,
      frictionAir: 0.02,
      restitution: 0,
    });
    Composite.add(engine.world, body);

    players.set(socket.id, {
      id: socket.id,
      body,
      color,
      keys: { left: false, right: false, jump: false },
      jumpWasPressed: false,
    });
    sendState();

    // input contiene solo las teclas activas del jugador que envió el evento.
    socket.on('input', (input = {}) => {
      const player = players.get(socket.id);
      if (!player) return;
      player.keys = {
        left: input.left === true,
        right: input.right === true,
        jump: input.jump === true,
      };
    });

    socket.on('disconnect', () => {
      const player = players.get(socket.id);
      if (!player) return;
      Composite.remove(engine.world, player.body);
      players.delete(socket.id);
      sendState();
    });
  });

  setInterval(() => {
    for (const player of players.values()) {
      const { body, keys } = player;
      let horizontalSpeed = 0;
      if (keys.left) horizontalSpeed -= 5;
      if (keys.right) horizontalSpeed += 5;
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

    Engine.update(engine, TICK_MS);
    sendState();
  }, TICK_MS);
}

module.exports = createGame;
