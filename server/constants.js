// Medidas del juego expresadas en píxeles; la velocidad es por tick del servidor.
const MAX_JUMP_HEIGHT = 55;
const MAX_JUMP_DISTANCE = 70;
const PLAYER_SPEED = 5;
const KEY_CARRIER_SPEED = 3.5;
const ROPE_LENGTH = 150;
// Tiempo que la barrera sigue abierta tras soltar el botón.
const BUTTON_HOLD_SECONDS = 4;
const BUTTON_HOLD_MS = BUTTON_HOLD_SECONDS * 1000;

module.exports = {
  MAX_JUMP_HEIGHT,
  MAX_JUMP_DISTANCE,
  PLAYER_SPEED,
  KEY_CARRIER_SPEED,
  ROPE_LENGTH,
  BUTTON_HOLD_SECONDS,
  BUTTON_HOLD_MS,
};
