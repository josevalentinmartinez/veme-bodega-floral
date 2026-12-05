// Auth helpers: bcrypt passwords, random session tokens, role guards.
// Sessions mirror the original app: opaque tokens stored in the DB, 30-day expiry.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool } = require('./db');

const TOKEN_BYTES = 32;
const SESSION_DAYS = 30;

function newToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString('hex');
}
function expiry() {
  return new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
}
async function hashPassword(pw) {
  return bcrypt.hash(pw, 10);
}
async function checkPassword(pw, hash) {
  return bcrypt.compare(pw, hash || '');
}

async function createSession(table, idColumn, id) {
  const token = newToken();
  await pool.query(
    `INSERT INTO ${table} (token, ${idColumn}, expires_at) VALUES ($1, $2, $3)`,
    [token, id, expiry()]
  );
  return token;
}

async function lookupSession(table, idColumn, token) {
  if (!token) return null;
  const { rows } = await pool.query(
    `SELECT * FROM ${table} WHERE token = $1 AND expires_at > now()`,
    [token]
  );
  return rows[0] || null;
}

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

// Guards — attach req.client / req.worker / req.owner or 401.
async function requireClient(req, res, next) {
  const s = await lookupSession('client_sessions', 'client_id', bearer(req));
  if (!s) return res.status(401).json({ error: 'Sesión de cliente requerida' });
  const { rows } = await pool.query('SELECT * FROM clients WHERE id = $1', [s.client_id]);
  if (!rows[0]) return res.status(401).json({ error: 'Cliente no encontrado' });
  req.client = rows[0];
  req.session = s;
  next();
}

async function requireWorkerOrOwner(req, res, next) {
  const token = bearer(req);
  const ws = await lookupSession('worker_sessions', 'worker_id', token);
  if (ws) {
    const { rows } = await pool.query('SELECT * FROM workers WHERE id = $1 AND active', [ws.worker_id]);
    if (rows[0]) {
      req.worker = rows[0];
      req.staffKind = 'worker';
      req.staffName = rows[0].name;
      return next();
    }
  }
  const os = await lookupSession('owner_sessions', 'token', token); // token col is PK; idColumn unused
  if (os) {
    req.owner = true;
    req.staffKind = 'owner';
    req.staffName = 'VeMe';
    return next();
  }
  return res.status(401).json({ error: 'Sesión de Personal o Bodega requerida' });
}

async function requireOwner(req, res, next) {
  const os = await lookupSession('owner_sessions', 'token', bearer(req));
  if (!os) return res.status(401).json({ error: 'Sesión de dueño requerida' });
  req.owner = true;
  next();
}

async function getOwnerPinHash() {
  const { rows } = await pool.query("SELECT value FROM settings WHERE key = 'owner_pin_hash'");
  return rows[0] ? rows[0].value : null;
}
async function setOwnerPinHash(hash) {
  await pool.query(
    "INSERT INTO settings (key, value) VALUES ('owner_pin_hash', $1) ON CONFLICT (key) DO UPDATE SET value = $1",
    [hash]
  );
}

module.exports = {
  bearer, newToken, expiry, hashPassword, checkPassword, createSession, lookupSession,
  requireClient, requireWorkerOrOwner, requireOwner, getOwnerPinHash, setOwnerPinHash,
};
