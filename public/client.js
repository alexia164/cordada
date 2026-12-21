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
const PLAYER_MARKS = ['●', '▲', '■', '◆'];
const VISUAL_PALETTE = {
  ink: '#203b36',
  sky: '#d9ece9',
  sage: '#a9c5b8',
  teal: '#648b7e',
  gold: '#e3b34c',
};
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
const keys = { left: false, right: false, jump: false, reset: false };
let debugMode = false;
let currentLevelNumber = null;
let totalLevels = null;
let currentCanvasDescription = '';
const playerMotion = new Map();

function updatePlayerMotion(players) {
  const activeIds = new Set();
  const now = performance.now();
  for (const player of players) {
    activeIds.add(player.id);
    const previous = playerMotion.get(player.id);
    const dy = previous ? player.y - previous.y : 0;
    const landedAt = previous && previous.dy > 0.7 && Math.abs(dy) < 0.35
      ? now
      : previous?.landedAt ?? 0;
    playerMotion.set(player.id, { y: player.y, dy, landedAt });
  }
  for (const id of playerMotion.keys()) {
    if (!activeIds.has(id)) playerMotion.delete(id);
  }
}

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
  else if (key === 'r') keys.reset = pressed;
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
  keys.reset = false;
  sendKeys();
});

socket.on('connect', () => {
  lobbyMessage.textContent = '';
});

socket.on('state', (state) => {
  gameState = state;
  updatePlayerMotion(state.players);
  const playerDescription = state.players
    .map((player) => `Jugador ${player.number}: ${player.name}`)
    .join('; ');
  const canvasDescription = `Partida de Cordada. ${playerDescription}. Controles: flechas o A y D para moverte, espacio para saltar, mantén R durante 1,5 segundos para devolver las cajas.`;
  if (canvasDescription !== currentCanvasDescription) {
    currentCanvasDescription = canvasDescription;
    canvas.setAttribute('aria-label', canvasDescription);
  }
  const cellSize = state.level.cellSize || 40;
  const gridWidth = Math.max(0, ...(state.level.grid || []).map((row) => row.length)) * cellSize;
  const canvasWidth = Math.max(800, gridWidth);
  const canvasHeight = Math.max(600, (state.level.grid || []).length * cellSize);
  if (canvas.width !== canvasWidth) canvas.width = canvasWidth;
  if (canvas.height !== canvasHeight) canvas.height = canvasHeight;
  const statusText = `Conectado. Jugadores: ${state.players.length}/4`;
  if (status.textContent !== statusText) status.textContent = statusText;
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
  const roomInfoText = `Sala ${state.roomCode} · ${levelLabel} · Seed ${state.level.seed}`;
  if (roomInfo.textContent !== roomInfoText) roomInfo.textContent = roomInfoText;
  waitingRoom.hidden = state.started;
  playArea.hidden = !state.started;
  startGameButton.hidden = state.started || state.hostId !== socket.id;

  const rosterSignature = state.players
    .map((player) => `${player.id}:${player.name}:${player.color}:${player.number}:${player.id === state.hostId}`)
    .join('|');
  if (playerList.dataset.roster !== rosterSignature) {
    playerList.dataset.roster = rosterSignature;
    playerList.replaceChildren();
    for (const player of state.players) {
      const item = document.createElement('li');
      const marker = document.createElement('span');
      marker.className = 'player-marker';
      marker.textContent = PLAYER_MARKS[(player.number - 1) % PLAYER_MARKS.length];
      marker.style.borderColor = player.color;
      marker.setAttribute('aria-hidden', 'true');
      item.append(marker, document.createTextNode(`Jugador ${player.number}: ${player.name}`));
      if (player.id === state.hostId) item.append(' (host)');
      playerList.append(item);
    }
  }

  if (state.hostId === socket.id) {
    const message = state.started ? '' : 'Eres el host. Empieza cuando todos estén listos.';
    if (hostMessage.textContent !== message) hostMessage.textContent = message;
  } else {
    const host = state.players.find((player) => player.id === state.hostId);
    const message = state.started ? '' : `Esperando a ${host?.name ?? 'el host'}...`;
    if (hostMessage.textContent !== message) hostMessage.textContent = message;
  }

  if (state.started) {
    const timerText = `Tiempo restante: ${state.timeRemaining}s`;
    if (timer.textContent !== timerText) timer.textContent = timerText;
  }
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

function drawParallaxLayer(baseY, amplitude, period, color, offset) {
  context.beginPath();
  context.moveTo(0, canvas.height);
  for (let x = 0; x <= canvas.width; x += 8) {
    const wave = ((x + offset) / period) * Math.PI * 2;
    const y = baseY + Math.sin(wave) * amplitude;
    context.lineTo(x, y);
  }
  context.lineTo(canvas.width, canvas.height);
  context.closePath();
  context.fillStyle = color;
  context.fill();
}

function drawParallaxBackground() {
  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, '#eef5f1');
  gradient.addColorStop(1, VISUAL_PALETTE.sky);
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const averageX = gameState.players.length > 0
    ? gameState.players.reduce((sum, player) => sum + player.x, 0) / gameState.players.length
    : 0;
  const farOffset = prefersReducedMotion ? 0 : averageX * 0.06;
  const nearOffset = prefersReducedMotion ? 0 : averageX * 0.13;
  context.globalAlpha = 0.68;
  drawParallaxLayer(canvas.height * 0.61, 28, 380, VISUAL_PALETTE.sage, farOffset);
  context.globalAlpha = 0.4;
  drawParallaxLayer(canvas.height * 0.72, 20, 280, VISUAL_PALETTE.teal, nearOffset);
  context.globalAlpha = 1;
}

function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);
  drawParallaxBackground();

  const cellSize = gameState.level.cellSize || 40;
  const barriers = new Map((gameState.level.barriers || []).map((barrier) => [barrier.id, barrier]));
  const buttons = new Map((gameState.level.buttons || []).map((button) => [button.id, button]));
  for (let row = 0; row < (gameState.level.grid || []).length; row += 1) {
    for (let column = 0; column < gameState.level.grid[row].length; column += 1) {
      const tile = gameState.level.grid[row][column];
      const x = column * cellSize;
      const y = row * cellSize;

      if (tile === '#') {
        context.fillStyle = VISUAL_PALETTE.sage;
        context.fillRect(x, y, cellSize, cellSize);
        context.strokeStyle = VISUAL_PALETTE.teal;
        context.lineWidth = 1;
        context.strokeRect(x, y, cellSize, cellSize);
      } else if (tile[0] === 'G') {
        const barrier = barriers.get(tile);
        if (barrier?.open) {
          context.strokeStyle = VISUAL_PALETTE.teal;
          context.lineWidth = 3;
          context.setLineDash([6, 5]);
          context.strokeRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
          context.setLineDash([]);
        } else {
          context.fillStyle = VISUAL_PALETTE.ink;
          context.fillRect(x, y, cellSize, cellSize);
          context.strokeStyle = VISUAL_PALETTE.gold;
          context.lineWidth = 2;
          context.strokeRect(x, y, cellSize, cellSize);
        }
      } else if (tile[0] === 'B') {
        const button = buttons.get(tile);
        context.fillStyle = button?.pressed ? VISUAL_PALETTE.gold : VISUAL_PALETTE.teal;
        context.fillRect(x, y + cellSize - 12, cellSize, 12);
        context.fillStyle = VISUAL_PALETTE.ink;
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

    context.fillStyle = door.open ? VISUAL_PALETTE.teal : VISUAL_PALETTE.ink;
    context.fillRect(left, top, door.width, door.height);
    context.strokeStyle = VISUAL_PALETTE.gold;
    context.lineWidth = 3;
    context.strokeRect(left, top, door.width, door.height);

    if (door.open) {
      context.fillStyle = VISUAL_PALETTE.sky;
      context.fillRect(left + 5, top + 5, door.width - 10, door.height - 5);
      context.fillStyle = VISUAL_PALETTE.gold;
      context.fillRect(left + 5, top + 5, 6, door.height - 5);
    } else {
      context.fillStyle = VISUAL_PALETTE.gold;
      context.beginPath();
      context.arc(left + door.width - 8, door.y, 3, 0, Math.PI * 2);
      context.fill();
    }
  }

  if (gameState.level.key) {
    const key = gameState.level.key;
    context.strokeStyle = VISUAL_PALETTE.gold;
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

  const boxes = gameState.level.boxes || (gameState.level.box ? [gameState.level.box] : []);
  for (const box of boxes) {
    context.fillStyle = VISUAL_PALETTE.teal;
    context.fillRect(
      box.x - box.width / 2,
      box.y - box.height / 2,
      box.width,
      box.height,
    );
    context.strokeStyle = VISUAL_PALETTE.ink;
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
    context.fillStyle = 'rgba(227, 179, 76, 0.16)';
    context.fillRect(zone.left, zone.top, zone.right - zone.left, zone.bottom - zone.top);
    context.strokeStyle = VISUAL_PALETTE.gold;
    context.lineWidth = 2;
    context.setLineDash([8, 5]);
    context.strokeRect(zone.left, zone.top, zone.right - zone.left, zone.bottom - zone.top);
    context.setLineDash([]);
    context.fillStyle = VISUAL_PALETTE.ink;
    context.font = '12px system-ui';
    context.textAlign = 'left';
    context.fillText('Zona de puerta', zone.left + 4, zone.top + 13);
    context.restore();
  }

  if (debugMode) {
    for (const button of gameState.level.buttons || []) {
      const zone = button.triggerZone;
      const barrierId = `G${button.id.slice(1)}`;
      const barrier = barriers.get(barrierId);
      if (!zone) continue;

      context.save();
      context.fillStyle = 'rgba(227, 179, 76, 0.22)';
      context.fillRect(
        zone.x - zone.width / 2,
        zone.y - zone.height / 2,
        zone.width,
        zone.height,
      );
      context.strokeStyle = VISUAL_PALETTE.gold;
      context.lineWidth = 2;
      context.setLineDash([5, 4]);
      context.strokeRect(
        zone.x - zone.width / 2,
        zone.y - zone.height / 2,
        zone.width,
        zone.height,
      );
      if (barrier) {
        context.beginPath();
        context.moveTo(zone.x, zone.y);
        context.lineTo(barrier.x, barrier.y);
        context.strokeStyle = VISUAL_PALETTE.teal;
        context.stroke();
        context.fillStyle = VISUAL_PALETTE.ink;
        context.font = 'bold 12px system-ui';
        context.textAlign = 'center';
        context.fillText(`${button.id} → ${barrierId}`, (zone.x + barrier.x) / 2, (zone.y + barrier.y) / 2 - 5);
      }
      context.restore();
    }
  }

  for (const [index, rope] of (gameState.ropes || []).entries()) {
    const dx = rope.x2 - rope.x1;
    const dy = rope.y2 - rope.y1;
    const sway = prefersReducedMotion ? 0 : Math.sin(performance.now() / 430 + index) * 1.4;
    const sag = Math.max(0, 1 - rope.tension) * 22 + sway;
    const color = rope.tension < 0.25 ? VISUAL_PALETTE.teal
      : rope.tension < 0.65 ? VISUAL_PALETTE.gold
        : VISUAL_PALETTE.ink;

    context.beginPath();
    context.moveTo(rope.x1, rope.y1);
    context.bezierCurveTo(
      rope.x1 + dx * 0.32,
      rope.y1 + dy * 0.32 + sag,
      rope.x1 + dx * 0.68,
      rope.y1 + dy * 0.68 + sag,
      rope.x2,
      rope.y2,
    );
    context.lineCap = 'round';
    context.strokeStyle = VISUAL_PALETTE.ink;
    context.lineWidth = 7;
    context.stroke();
    context.strokeStyle = color;
    context.lineWidth = 3.5;
    context.stroke();
  }

  for (const player of gameState.players) {
    const motion = playerMotion.get(player.id);
    let scaleX = 1;
    let scaleY = 1;
    if (!prefersReducedMotion && motion) {
      const landingAge = performance.now() - motion.landedAt;
      if (motion.landedAt > 0 && landingAge >= 0 && landingAge < 180) {
        const pulse = Math.sin((landingAge / 180) * Math.PI);
        scaleX += pulse * 0.12;
        scaleY -= pulse * 0.16;
      } else if (motion.dy < -0.5) {
        scaleX = 0.94;
        scaleY = 1.08;
      } else if (motion.dy > 0.7) {
        scaleX = 1.04;
        scaleY = 0.96;
      }
    }

    context.save();
    context.translate(player.x, player.y);
    context.scale(scaleX, scaleY);
    context.fillStyle = player.color;
    context.fillRect(-player.width / 2, -player.height / 2, player.width, player.height);
    context.strokeStyle = VISUAL_PALETTE.ink;
    context.lineWidth = 2;
    context.strokeRect(-player.width / 2, -player.height / 2, player.width, player.height);
    context.restore();
    drawPlayerMarker(player);
    context.fillStyle = VISUAL_PALETTE.ink;
    context.font = '12px system-ui';
    context.textAlign = 'center';
    context.fillText(player.name, player.x, player.y - player.height / 2 - 6);
  }
}

function drawPlayerMarker(player) {
  const x = player.x;
  const y = player.y;
  const size = 7;
  context.beginPath();
  if ((player.number - 1) % 4 === 0) {
    context.arc(x, y, size, 0, Math.PI * 2);
  } else if ((player.number - 1) % 4 === 1) {
    context.moveTo(x, y - size);
    context.lineTo(x + size, y + size);
    context.lineTo(x - size, y + size);
    context.closePath();
  } else if ((player.number - 1) % 4 === 2) {
    context.rect(x - size, y - size, size * 2, size * 2);
  } else {
    context.moveTo(x, y - size);
    context.lineTo(x + size, y);
    context.lineTo(x, y + size);
    context.lineTo(x - size, y);
    context.closePath();
  }
  context.fillStyle = '#fff';
  context.strokeStyle = VISUAL_PALETTE.ink;
  context.lineWidth = 2;
  context.fill();
  context.stroke();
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
  for (const [index, player] of (match.players || []).entries()) {
    const item = document.createElement('li');
    const marker = document.createElement('span');
    marker.className = 'player-marker';
    marker.textContent = PLAYER_MARKS[index % PLAYER_MARKS.length];
    marker.style.borderColor = player.color;
    marker.setAttribute('aria-hidden', 'true');
    item.append(marker, document.createTextNode(`Jugador ${index + 1}: ${player.name} (${player.color})`));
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
    restartButton.setAttribute('aria-label', 'Jugar otra vez desde el primer nivel');
  } else {
    endTitle.textContent = 'Tiempo agotado';
    nextLevelMessage.textContent = '';
    restartButton.hidden = false;
    restartButton.textContent = 'Jugar otra vez';
    restartButton.setAttribute('aria-label', 'Jugar otra vez desde el primer nivel');
  }
  endTime.textContent = `Tiempo empleado: ${Number(timeElapsed).toFixed(1)} s`;
  showMatchSummary(match);
  endScreen.hidden = false;
}

draw();
