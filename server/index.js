// VeMe Bodega Floral — entry point.
// Serves the API (server/app.js) and the static frontend (public/).
// On Render: build = npm install, start = npm start, PORT is injected by Render.
const path = require('path');
const express = require('express');
const { initSchema } = require('./db');
const app = require('./app');

// La app cambia seguido y el dueño la abre desde el acceso directo en su
// iPhone: JS/CSS/HTML se sirven con "no-cache" para que el navegador
// revalide en cada carga y no se quede con una versión vieja en caché
// (eso explicaba que no apareciera el campo de hora tras un despliegue).
// Las fotos de la galería sí se pueden cachear normal.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders(res, filePath) {
    if (/\.(js|css|html)$/.test(filePath)) res.set('Cache-Control', 'no-cache');
  },
}));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;

initSchema()
  .then(() => {
    app.listen(PORT, () => console.log(`[veme] listening on ${PORT}`));
  })
  .catch((err) => {
    console.error('[veme] failed to init schema:', err.message);
    if (process.env.NODE_ENV === 'production') {
      // Keep the process up so Render health checks report the real problem
      // instead of a crash loop; API calls will fail until DATABASE_URL is fixed.
      app.listen(PORT, () => console.log(`[veme] listening on ${PORT} (DB NOT READY)`));
    } else {
      process.exit(1);
    }
  });
