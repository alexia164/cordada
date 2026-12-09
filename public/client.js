// Matter.js aporta el motor de física que se ejecuta en este navegador.
const { Engine, Bodies, Body, Composite, Query } = Matter;

const canvas = document.getElementById('game');
const context = canvas.getContext('2d');
const engine = Engine.create();
const world = engine.world;
const platforms = [];

// El jugador es un rectángulo dinámico; las plataformas no se mueven.
const player = Bodies.rectangle(100, 500, 40, 50, {
  friction: 0,
  frictionAir: 0.02,
  restitution: 0,
});
Composite.add(world, player);

// Cinco plataformas: incluyen el suelo y cuatro plataformas elevadas.
const platformData = [
  [400, 590, 800, 20],
  [170, 480, 180, 20],
  [430, 390, 180, 20],
  [680, 300, 180, 20],
  [300, 220, 180, 20],
];

for (const [x, y, width, height] of platformData) {
  const platform = Bodies.rectangle(x, y, width, height, { isStatic: true });
  platforms.push(platform);
  Composite.add(world, platform);
}

const keys = new Set();
const speed = 5;
const jumpSpeed = 11;

window.addEventListener('keydown', (event) => {
  if (['ArrowLeft', 'ArrowRight', ' ', 'a', 'd', 'A', 'D'].includes(event.key)) {
    event.preventDefault();
  }
  keys.add(event.key.toLowerCase());
});

window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));

function isOnGround() {
  // Solo cuenta como suelo una plataforma justo debajo de los pies.
  return Query.collides(player, platforms).some(({ bodyA, bodyB }) => {
    const platform = bodyA === player ? bodyB : bodyA;
    return player.velocity.y >= 0 && player.bounds.max.y <= platform.bounds.min.y + 2;
  });
}

function update() {
  let horizontal = 0;
  if (keys.has('arrowleft') || keys.has('a')) horizontal -= speed;
  if (keys.has('arrowright') || keys.has('d')) horizontal += speed;
  Body.setVelocity(player, { x: horizontal, y: player.velocity.y });

  if ((keys.has(' ') || keys.has('space')) && isOnGround()) {
    Body.setVelocity(player, { x: player.velocity.x, y: -jumpSpeed });
  }

  Engine.update(engine, 1000 / 60);
  draw();
  requestAnimationFrame(update);
}

function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);

  context.fillStyle = '#86c5a5';
  for (const platform of platforms) {
    const { min, max } = platform.bounds;
    context.fillRect(min.x, min.y, max.x - min.x, max.y - min.y);
  }

  context.fillStyle = '#e56b55';
  context.fillRect(
    player.position.x - 20,
    player.position.y - 25,
    40,
    50,
  );
}

update();
