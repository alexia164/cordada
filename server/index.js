const express = require('express');
const path = require('path');
const { Server } = require('socket.io');
const { getPartida, getUltimasPartidas } = require('./partidas');
const { validateLevels } = require('./validate');

// Revisa la configuración antes de aceptar conexiones y deja los problemas en consola.
validateLevels();

const app = express();
const publicFolder = path.join(__dirname, '..', 'public');

// Sirve los archivos del cliente web desde la carpeta public/.
app.use(express.static(publicFolder));

app.get('/api/partidas/:id', (request, response) => {
  const partida = getPartida(request.params.id);
  if (!partida) {
    response.status(404).json({ error: 'Partida no encontrada.' });
    return;
  }
  response.json(partida);
});

app.get('/api/partidas', (_request, response) => {
  response.json(getUltimasPartidas(10));
});

const port = process.env.PORT || 3000;
const server = app.listen(port, () => {
  console.log(`Servidor disponible en el puerto ${port}`);
});

// Socket.IO comparte el servidor HTTP y conecta los clientes con la partida.
const io = new Server(server);
require('./game')(io);
