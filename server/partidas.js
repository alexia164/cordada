const fs = require('fs');
const path = require('path');

const partidasFile = path.join(__dirname, '..', 'partidas.json');
let writeQueue = Promise.resolve();

function readPartidas() {
  try {
    const data = fs.readFileSync(partidasFile, 'utf8');
    const partidas = JSON.parse(data);
    if (!Array.isArray(partidas)) throw new Error('El archivo no contiene una lista.');
    return partidas;
  } catch (error) {
    console.warn(`[Partidas] ${error.message}; se inicia un archivo vacío.`);
    try {
      fs.writeFileSync(partidasFile, '[]\n', 'utf8');
    } catch (writeError) {
      console.error(`[Partidas] No se pudo crear partidas.json: ${writeError.message}`);
    }
    return [];
  }
}

let partidas = readPartidas();

function savePartida(partida) {
  partidas.push(partida);
  const contents = `${JSON.stringify(partidas, null, 2)}\n`;
  const pendingWrite = writeQueue.catch(() => {}).then(async () => {
    const temporaryFile = `${partidasFile}.tmp`;
    await fs.promises.writeFile(temporaryFile, contents, 'utf8');
    await fs.promises.rename(temporaryFile, partidasFile);
  });
  writeQueue = pendingWrite;
  return pendingWrite;
}

function getPartida(id) {
  return partidas.find((partida) => partida.id === id) || null;
}

function getUltimasPartidas(limit = 10) {
  return partidas.slice(-limit).reverse();
}

module.exports = { savePartida, getPartida, getUltimasPartidas };
