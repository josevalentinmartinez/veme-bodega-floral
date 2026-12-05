// VeMe Bodega Floral — entry point.
// Serves the API (server/app.js) and the static frontend (public/).
// On Render: build = npm install, start = npm start, PORT is injected by Render.
const path = require('path');
const express = require('express');
const { initSchema } = require('./db');
const app = require('./app');

app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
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
