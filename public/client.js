const canvas = document.getElementById('game');
const context = canvas.getContext('2d');
const status = document.getElementById('status');
const timer = document.getElementById('timer');
const endScreen = document.getElementById('end-screen');
const endTitle = document.getElementById('end-title');
const endTime = document.getElementById('end-time');
const restartButton = document.getElementById('restart-button');
const socket = io();

let gameState = {
  players: [],
  ropes: [],
  platforms: [],
  key: null,
  door: null,
  pressureButton: null,
  barrier: null,
};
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
  timer.textContent = `Tiempo restante: ${state.timeRemaining}s`;
  if (state.levelFinished) showLevelEnd(state.levelResult, state.timeElapsed);
  else endScreen.hidden = true;
  draw();
});

socket.on('levelComplete', ({ result, timeElapsed }) => {
  showLevelEnd(result, timeElapsed);
});

restartButton.addEventListener('click', () => {
  socket.emit('restartLevel');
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

  // El servidor decide los estados; aquí solo se dibujan la puerta y la llave.
  if (gameState.door) {
    const door = gameState.door;
    const left = door.x - door.width / 2;
    const top = door.y - door.height / 2;

    context.fillStyle = door.open ? '#344a40' : '#80563f';
    context.fillRect(left, top, door.width, door.height);
    context.strokeStyle = '#49382e';
    context.lineWidth = 3;
    context.strokeRect(left, top, door.width, door.height);

    if (door.open) {
      context.fillStyle = '#d9edf0';
      context.fillRect(left + 5, top + 5, door.width - 10, door.height - 5);
      context.fillStyle = '#80563f';
      context.fillRect(left + 5, top + 5, 6, door.height - 5);
    } else {
      context.fillStyle = '#e3b341';
      context.beginPath();
      context.arc(left + door.width - 8, door.y, 3, 0, Math.PI * 2);
      context.fill();
    }
  }

  if (gameState.key) {
    const key = gameState.key;
    context.strokeStyle = '#e3b341';
    context.lineWidth = 4;
    context.lineCap = 'round';
    context.beginPath();
    context.arc(key.x - 3, key.y - 3, 6, 0, Math.PI * 2);
    context.moveTo(key.x + 3, key.y);
    context.lineTo(key.x + 17, key.y);
    context.lineTo(key.x + 17, key.y + 4);
    context.moveTo(key.x + 11, key.y);
    context.lineTo(key.x + 11, key.y + 4);
    context.stroke();
  }

  if (gameState.barrier) {
    const barrier = gameState.barrier;
    const left = barrier.x - barrier.width / 2;
    const top = barrier.y - barrier.height / 2;

    if (barrier.open) {
      context.strokeStyle = '#86c5a5';
      context.lineWidth = 3;
      context.setLineDash([6, 5]);
      context.strokeRect(left, top, barrier.width, barrier.height);
      context.setLineDash([]);
    } else {
      context.fillStyle = '#6b5144';
      context.fillRect(left, top, barrier.width, barrier.height);
      context.strokeStyle = '#49382e';
      context.lineWidth = 2;
      context.strokeRect(left, top, barrier.width, barrier.height);
    }
  }

  if (gameState.pressureButton) {
    const button = gameState.pressureButton;
    context.fillStyle = button.pressed ? '#d94b4b' : '#a67954';
    context.fillRect(
      button.x - button.width / 2,
      button.y - button.height / 2,
      button.width,
      button.height,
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

function showLevelEnd(result, timeElapsed) {
  endTitle.textContent = result === 'win' ? '¡Nivel completado!' : 'Tiempo agotado';
  endTime.textContent = `Tiempo empleado: ${Number(timeElapsed).toFixed(1)} s`;
  endScreen.hidden = false;
}

draw();
