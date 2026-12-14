const canvas = document.getElementById('game');
const context = canvas.getContext('2d');
const status = document.getElementById('status');
const socket = io();

let gameState = { players: [], ropes: [], platforms: [] };
let serverIsFull = false;
const keys = { left: false, right: false, jump: false };

function sendKeys() {
  // El cliente comunica teclas, pero no calcula posiciones ni física.
  socket.emit('input', { ...keys });
}

function setKey(event, pressed) {
  const key = event.key.toLowerCase();
  let changed = true;

  if (key === 'arrowleft' || key === 'a') keys.left = pressed;
  else if (key === 'arrowright' || key === 'd') keys.right = pressed;
  else if (key === ' ') keys.jump = pressed;
  else changed = false;

  if (changed) {
    event.preventDefault();
    sendKeys();
  }
}

window.addEventListener('keydown', (event) => setKey(event, true));
window.addEventListener('keyup', (event) => setKey(event, false));

// Si se cambia de pestaña, suelta todas las teclas para evitar movimiento atascado.
window.addEventListener('blur', () => {
  keys.left = false;
  keys.right = false;
  keys.jump = false;
  sendKeys();
});

socket.on('connect', () => {
  serverIsFull = false;
  status.textContent = 'Conectado. Jugadores: 0/4';
  sendKeys();
});

socket.on('state', (state) => {
  gameState = state;
  status.textContent = `Conectado. Jugadores: ${state.players.length}/4`;
  draw();
});

socket.on('serverFull', () => {
  serverIsFull = true;
  status.textContent = 'La partida ya tiene 4 jugadores.';
});

socket.on('disconnect', () => {
  if (!serverIsFull) status.textContent = 'Conexión perdida. Intentando reconectar...';
});

function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);

  context.fillStyle = '#86c5a5';
  for (const platform of gameState.platforms) {
    context.fillRect(
      platform.x - platform.width / 2,
      platform.y - platform.height / 2,
      platform.width,
      platform.height,
    );
  }

  // Dibuja cada cuerda con una curva y un poco de caída en el centro.
  for (const rope of gameState.ropes || []) {
    const middleX = (rope.x1 + rope.x2) / 2;
    const middleY = (rope.y1 + rope.y2) / 2;
    const color = rope.tension < 0.25 ? '#43a66b'
      : rope.tension < 0.65 ? '#e5b83f'
        : '#d94b4b';

    context.beginPath();
    context.moveTo(rope.x1, rope.y1);
    context.quadraticCurveTo(middleX, middleY + 16, rope.x2, rope.y2);
    context.strokeStyle = color;
    context.lineWidth = 4;
    context.lineCap = 'round';
    context.stroke();
  }

  for (const player of gameState.players) {
    context.fillStyle = player.color;
    context.fillRect(
      player.x - player.width / 2,
      player.y - player.height / 2,
      player.width,
      player.height,
    );
  }
}

draw();
