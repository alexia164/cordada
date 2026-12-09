const express = require('express');
const path = require('path');

const app = express();
const publicFolder = path.join(__dirname, '..', 'public');

// Sirve los archivos del cliente web desde la carpeta public/.
app.use(express.static(publicFolder));

// Expone Matter.js instalado en node_modules para que el navegador lo cargue.
app.get('/matter.js', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'node_modules', 'matter-js', 'build', 'matter.min.js'));
});

app.listen(3000, () => {
  console.log('Servidor disponible en http://localhost:3000');
});
