const canvas = document.getElementById('game');
const context = canvas.getContext('2d');
const status = document.getElementById('status');
const timer = document.getElementById('timer');
const endScreen = document.getElementById('end-screen');
const endTitle = document.getElementById('end-title');
const endTime = document.getElementById('end-time');
const restartButton = document.getElementById('restart-button');
const nextLevelMessage = document.createElement('p');
nextLevelMessage.setAttribute('aria-live', 'polite');
const matchSummary = document.createElement('div');
matchSummary.className = 'match-summary';
matchSummary.hidden = true;
endScreen.setAttribute('aria-live', 'polite');
endScreen.insertBefore(nextLevelMessage, restartButton);
endScreen.insertBefore(matchSummary, nextLevelMessage);
const lobbyScreen = document.getElementById('lobby-screen');
const gameScreen = document.getElementById('game-screen');
const playerNameInput = document.getElementById('player-name');
const roomCodeInput = document.getElementById('room-code');
const lobbyMessage = document.getElementById('lobby-message');
const roomInfo = document.getElementById('room-info');
const createRoomButton = document.getElementById('create-room');
const joinRoomButton = document.getElementById('join-room');
const waitingRoom = document.getElementById('waiting-room');
const playerList = document.getElementById('player-list');
const hostMessage = document.getElementById('host-message');
const startGameButton = document.getElementById('start-game');
const playArea = document.getElementById('play-area');
const socket = io();

let gameState = {
  players: [],
  ropes: [],
  level: {
    seed: null,
    rooms: [],
    grid: [],
    cellSize: 40,
    key: null,
    door: null,
    doorZone: null,
    buttons: [],
    barriers: [],
    box: null,
  },
  roomCode: null,
  started: false,
};
const keys = { left: false, right: false, jump: false };
let debugMode = false;
let currentLevelNumber = null;
let totalLevels = null;

function sendKeys() {
  // El cliente comunica teclas, pero no calcula posiciones ni física.
  if (!gameState.roomCode || !gameState.started) return;
  socket.emit('input', { ...keys });
}

function setKey(event, pressed) {
  if (gameScreen.hidden || !gameState.started) return;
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

window.addEventListener('keydown', (event) => {
  if (event.key === 'F2') {
    event.preventDefault();
    if (!event.repeat) {
      debugMode = !debugMode;
      draw();
    }
    return;
  }
  setKey(event, true);
});
window.addEventListener('keyup', (event) => setKey(event, false));

// Si se cambia de pestaña, suelta todas las teclas para evitar movimiento atascado.
window.addEventListener('blur', () => {
  keys.left = false;
  keys.right = false;
  keys.jump = false;
  sendKeys();
});

socket.on('connect', () => {
  lobbyMessage.textContent = '';
});

socket.on('state', (state) => {
  gameState = state;
  const cellSize = state.level.cellSize || 40;
  const gridWidth = Math.max(0, ...(state.level.grid || []).map((row) => row.length)) * cellSize;
  const canvasWidth = Math.max(800, gridWidth);
  const canvasHeight = Math.max(600, (state.level.grid || []).length * cellSize);
  if (canvas.width !== canvasWidth) canvas.width = canvasWidth;
  if (canvas.height !== canvasHeight) canvas.height = canvasHeight;
  status.textContent = `Conectado. Jugadores: ${state.players.length}/4`;
  const roomNames = {
    longJump: 'salto largo',
    buttonDoor: 'botón con puerta',
    stairs: 'plataformas escalonadas',
    heavyBox: 'caja pesada',
  };
  const roomTypes = state.level.rooms.map((room) => roomNames[room.type]).join(' → ');
  const levelLabel = currentLevelNumber === null
    ? roomTypes
    : `Nivel ${currentLevelNumber} de ${totalLevels}`;
  roomInfo.textContent = `Sala ${state.roomCode} · ${levelLabel} · Seed ${state.level.seed}`;
  waitingRoom.hidden = state.started;
  playArea.hidden = !state.started;
  startGameButton.hidden = state.started || state.hostId !== socket.id;

  playerList.replaceChildren();
  for (const player of state.players) {
    const item = document.createElement('li');
    const color = document.createElement('span');
    color.className = 'player-color';
    color.style.backgroundColor = player.color;
    color.setAttribute('aria-hidden', 'true');
    item.append(color, document.createTextNode(`Jugador ${player.number}: ${player.name}`));
    if (player.id === state.hostId) item.append(' (host)');
    playerList.append(item);
  }

  if (state.hostId === socket.id) {
    hostMessage.textContent = state.started ? '' : 'Eres el host. Empieza cuando todos estén listos.';
  } else {
    const host = state.players.find((player) => player.id === state.hostId);
    hostMessage.textContent = state.started ? '' : `Esperando a ${host?.name ?? 'el host'}...`;
  }

  if (state.started) timer.textContent = `Tiempo restante: ${state.timeRemaining}s`;
  draw();
});

socket.on('levelComplete', ({ result, timeElapsed, levelNumber, totalLevels: count, hasNext, match }) => {
  showLevelEnd(result, timeElapsed, { levelNumber, totalLevels: count, hasNext, match });
});

socket.on('levelLoaded', ({ levelNumber, totalLevels: count, map }) => {
  currentLevelNumber = levelNumber;
  totalLevels = count;
  gameState.level = map;
  endScreen.hidden = true;
  nextLevelMessage.textContent = '';
  showMatchSummary(null);

  roomInfo.textContent = `Sala ${gameState.roomCode} · Nivel ${levelNumber} de ${count} · Seed ${gameState.level.seed}`;
  draw();
});

restartButton.addEventListener('click', () => {
  socket.emit('playAgain');
});

startGameButton.addEventListener('click', () => {
  socket.emit('startGame');
});

socket.on('serverFull', () => {
  lobbyMessage.textContent = 'La sala está llena.';
});

socket.on('disconnect', () => {
  if (!gameScreen.hidden) {
    gameScreen.hidden = true;
    lobbyScreen.hidden = false;
    lobbyMessage.textContent = 'Se perdió la conexión. Vuelve a crear o unirte a una sala.';
    gameState.roomCode = null;
    gameState.started = false;
    keys.left = false;
    keys.right = false;
    keys.jump = false;
  }
});

function showRoom(response) {
  if (!response.ok) {
    lobbyMessage.textContent = response.error;
    return;
  }
  gameState.roomCode = response.code;
  gameState.started = false;
  lobbyMessage.textContent = '';
  roomInfo.textContent = `Sala ${response.code} · comparte este código para invitar jugadores`;
  lobbyScreen.hidden = true;
  gameScreen.hidden = false;
  sendKeys();
}

function requestRoom(eventName, extra = {}) {
  const name = playerNameInput.value.trim();
  if (!name) {
    lobbyMessage.textContent = 'Escribe tu nombre para continuar.';
    return;
  }
  if (!socket.connected) {
    lobbyMessage.textContent = 'Conectando con el servidor...';
    return;
  }
  lobbyMessage.textContent = '';
  socket.emit(eventName, { ...extra, name }, showRoom);
}

createRoomButton.addEventListener('click', () => requestRoom('createRoom'));
joinRoomButton.addEventListener('click', () => {
  requestRoom('joinRoom', { code: roomCodeInput.value.trim().toUpperCase() });
});
roomCodeInput.addEventListener('input', () => {
  roomCodeInput.value = roomCodeInput.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
});

function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);

  const cellSize = gameState.level.cellSize || 40;
  const barriers = new Map((gameState.level.barriers || []).map((barrier) => [barrier.id, barrier]));
  const buttons = new Map((gameState.level.buttons || []).map((button) => [button.id, button]));
  for (let row = 0; row < (gameState.level.grid || []).length; row += 1) {
    for (let column = 0; column < gameState.level.grid[row].length; column += 1) {
      const tile = gameState.level.grid[row][column];
      const x = column * cellSize;
      const y = row * cellSize;

      if (tile === '#') {
        context.fillStyle = '#86c5a5';
        context.fillRect(x, y, cellSize, cellSize);
      } else if (tile[0] === 'G') {
        const barrier = barriers.get(tile);
        if (barrier?.open) {
          context.strokeStyle = '#86c5a5';
          context.lineWidth = 3;
          context.setLineDash([6, 5]);
          context.strokeRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
          context.setLineDash([]);
        } else {
          context.fillStyle = '#6b5144';
          context.fillRect(x, y, cellSize, cellSize);
          context.strokeStyle = '#49382e';
          context.lineWidth = 2;
          context.strokeRect(x, y, cellSize, cellSize);
        }
      } else if (tile[0] === 'B') {
        const button = buttons.get(tile);
        context.fillStyle = button?.pressed ? '#d94b4b' : '#a67954';
        context.fillRect(x, y + cellSize - 12, cellSize, 12);
        context.fillStyle = '#fff8e6';
        context.font = 'bold 12px system-ui';
        context.textAlign = 'center';
        context.fillText(
          `${button?.remainingSeconds?.toFixed(1) ?? '0.0'}s`,
          x + cellSize / 2,
          y + cellSize - 16,
        );
      }
    }
  }

  // El servidor decide los estados; aquí solo se dibujan la puerta y la llave.
  if (gameState.level.door) {
    const door = gameState.level.door;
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

  if (gameState.level.key) {
    const key = gameState.level.key;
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

  if (gameState.level.box) {
    const box = gameState.level.box;
    context.fillStyle = '#79563b';
    context.fillRect(
      box.x - box.width / 2,
      box.y - box.height / 2,
      box.width,
      box.height,
    );
    context.strokeStyle = '#49382e';
    context.lineWidth = 3;
    context.strokeRect(
      box.x - box.width / 2,
      box.y - box.height / 2,
      box.width,
      box.height,
    );
  }

  // Dibuja cada cuerda con una curva y un poco de caída en el centro.
  if (debugMode && gameState.level.doorZone) {
    const zone = gameState.level.doorZone;
    context.save();
    context.fillStyle = 'rgba(217, 75, 120, 0.14)';
    context.fillRect(zone.left, zone.top, zone.right - zone.left, zone.bottom - zone.top);
    context.strokeStyle = '#d94b78';
    context.lineWidth = 2;
    context.setLineDash([8, 5]);
    context.strokeRect(zone.left, zone.top, zone.right - zone.left, zone.bottom - zone.top);
    context.setLineDash([]);
    context.fillStyle = '#7d2440';
    context.font = '12px system-ui';
    context.textAlign = 'left';
    context.fillText('Zona de puerta', zone.left + 4, zone.top + 13);
    context.restore();
  }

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
    context.fillStyle = '#26332d';
    context.font = '12px system-ui';
    context.textAlign = 'center';
    context.fillText(player.name, player.x, player.y - player.height / 2 - 6);
  }
}

function showMatchSummary(match) {
  matchSummary.replaceChildren();
  matchSummary.hidden = !match;
  if (!match) return;

  const details = document.createElement('p');
  details.textContent = `Partida ${match.id} · Sala ${match.roomCode} · ${match.result} · Nivel alcanzado: ${match.levelReached} · Tiempo total: ${Number(match.totalTime).toFixed(1)} s`;
  matchSummary.append(details);

  const playersTitle = document.createElement('strong');
  playersTitle.textContent = 'Jugadores';
  matchSummary.append(playersTitle);
  const playersList = document.createElement('ul');
  for (const player of match.players || []) {
    const item = document.createElement('li');
    const color = document.createElement('span');
    color.className = 'match-player-color';
    color.style.backgroundColor = player.color;
    color.setAttribute('aria-hidden', 'true');
    item.append(color, document.createTextNode(`${player.name} (${player.color})`));
    playersList.append(item);
  }
  matchSummary.append(playersList);

  const timesTitle = document.createElement('strong');
  timesTitle.textContent = 'Tiempo por nivel';
  matchSummary.append(timesTitle);
  const timesList = document.createElement('ul');
  for (const item of match.levelTimes || []) {
    const row = document.createElement('li');
    row.textContent = `Nivel ${item.levelNumber}: ${Number(item.timeSeconds).toFixed(1)} s`;
    timesList.append(row);
  }
  matchSummary.append(timesList);

  const date = document.createElement('p');
  date.textContent = `Fecha: ${new Date(match.date).toLocaleString()}`;
  matchSummary.append(date);
}

function showLevelEnd(result, timeElapsed, { levelNumber, hasNext = false, match = null } = {}) {
  if (result === 'win' && hasNext) {
    endTitle.textContent = '¡Nivel completado!';
    nextLevelMessage.textContent = `Cargando nivel ${levelNumber + 1}...`;
    restartButton.hidden = true;
  } else if (result === 'win') {
    endTitle.textContent = '¡Has completado todos los niveles!';
    nextLevelMessage.textContent = '';
    restartButton.hidden = false;
    restartButton.textContent = 'Jugar otra vez';
  } else {
    endTitle.textContent = 'Tiempo agotado';
    nextLevelMessage.textContent = '';
    restartButton.hidden = false;
    restartButton.textContent = 'Jugar otra vez';
  }
  endTime.textContent = `Tiempo empleado: ${Number(timeElapsed).toFixed(1)} s`;
  showMatchSummary(match);
  endScreen.hidden = false;
}

draw();
