// VeMe Bodega Floral — API server (Express + PostgreSQL).
// Mirrors the Muse artifact veme-bodega-floral (v19): same account separation,
// same order flow, same Bodega / Personal panels. Frontend is served from /public.
const express = require('express');
const { pool } = require('./db');
const A = require('./auth');

const app = express();
app.use(express.json({ limit: '10mb' }));

const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- helpers ----------
const isFloreria = (c) => (c.shop_name || '').trim() !== '';
const ORDER_STATUSES = ['nuevo', 'confirmado', 'en_preparacion', 'listo', 'entregado', 'cancelado', 'devuelto'];

// ---------- reglas de mayoreo por día de semana ----------
// Toda la lógica de día de semana se calcula en America/Mexico_City (hora de
// la bodega), no en la zona del servidor (UTC en Render) ni en la del
// navegador del cliente: un miércoles a las 00:30 en Querétaro son las 06:30
// UTC del mismo miércoles, y un martes a las 20:00 en Querétaro son las 02:00
// UTC del miércoles — en ambos casos manda la hora de Querétaro.
const MX_TZ = 'America/Mexico_City';
const MX_WEEKDAYS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
// Fecha (año/mes/día) de un instante, en la Ciudad de México.
function mxDateParts(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: MX_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { y: +get('year'), m: +get('month'), d: +get('day') };
}
// Día de semana en la Ciudad de México: 0 = domingo … 6 = sábado.
function mxWeekday(d = new Date()) {
  const { y, m, d: day } = mxDateParts(d);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
}
// 'YYYY-MM-DD' de un instante, en la Ciudad de México.
function mxDateStr(d = new Date()) {
  const { y, m, d: day } = mxDateParts(d);
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
// Suma días de calendario a una fecha 'YYYY-MM-DD'.
function addDaysStr(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
// Próximo jueves después de una fecha 'YYYY-MM-DD' (si la fecha fuera jueves,
// el de la próxima semana; para lunes/martes es el jueves de esa misma semana).
function nextThursdayStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const delta = ((4 - dow) + 7) % 7 || 7;
  return addDaysStr(dateStr, delta);
}
// Regla de mayoreo vigente para un instante dado (hora de la Ciudad de México).
// Miércoles: no se reciben pedidos. Lunes/martes: entrega el próximo jueves.
// Jueves a domingo: el cliente elige para qué día necesita su flor.
function mayoreoInfoFor(d = new Date()) {
  const today = mxDateStr(d);
  const weekday = mxWeekday(d);
  const isWednesday = weekday === 3;
  const isMonTue = weekday === 1 || weekday === 2;
  const thursdayDate = isMonTue ? nextThursdayStr(today) : null;
  return { today, weekday, weekdayName: MX_WEEKDAYS_ES[weekday], isWednesday, isMonTue, thursdayDate };
}

// ---------- edición de pedidos manuales (solo 3 horas) ----------
// Un pedido manual se puede corregir solo dentro de las 3 horas siguientes
// a su registro: pasado ese plazo ya no se puede editar (el botón tampoco
// aparece, y el servidor lo vuelve a comprobar, así que no se puede saltar
// desde el cliente). Solo aplica a pedidos manuales (channel) y activos.
const MANUAL_EDIT_WINDOW_MS = 3 * 60 * 60 * 1000;
function manualEditError(o) {
  if (!o) return 'Pedido no encontrado';
  if (!o.channel) return 'Solo se pueden editar los pedidos manuales';
  if (['entregado', 'cancelado', 'devuelto'].includes(o.status)) return 'Este pedido ya no se puede editar';
  if (!o.created_at || Date.now() - new Date(o.created_at).getTime() > MANUAL_EDIT_WINDOW_MS) return 'Ya pasaron las 3 horas para editar este pedido';
  return null;
}

async function orderWithDetails(id) {
  const { rows } = await pool.query('SELECT * FROM orders WHERE id = $1', [id]);
  const o = rows[0];
  if (!o) return null;
  const items = await pool.query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [id]);
  const lines = await pool.query('SELECT * FROM note_lines WHERE order_id = $1 ORDER BY id', [id]);
  const photos = await pool.query('SELECT id, mime_type FROM order_photos WHERE order_id = $1 ORDER BY id', [id]);
  const client = await pool.query('SELECT id, name, phone, shop_name FROM clients WHERE id = $1', [o.client_id]);
  // Teléfono efectivo del pedido: el guardado a mano en el pedido manual,
  // y si no hay, el de la cuenta del cliente (los pedidos de la página).
  const clientPhone = (o.client_phone || '').trim() || (client.rows[0] ? client.rows[0].phone : '');
  // delivery_date es DATE (un día de calendario, no un instante): se devuelve
  // como 'YYYY-MM-DD' para que el navegador la muestre tal cual, sin moverla
  // de día por la zona horaria (antes llegaba como medianoche UTC y en
  // Querétaro se veía el día anterior).
  const ddRaw = o.delivery_date ? (o.delivery_date instanceof Date ? o.delivery_date : new Date(o.delivery_date)) : null;
  const deliveryDate = ddRaw && !Number.isNaN(ddRaw.getTime()) ? ddRaw.toISOString().slice(0, 10) : null;
  // Ramo photo: a quoted gallery ramo attaches its photo to the order.
  let ramoPhoto = null;
  let ramoTitle = null;
  if (o.ramo_id && /^\d+$/.test(String(o.ramo_id))) {
    const g = await pool.query('SELECT photo_url, title FROM gallery_items WHERE id = $1', [Number(o.ramo_id)]);
    if (g.rows[0]) { ramoPhoto = g.rows[0].photo_url || null; ramoTitle = g.rows[0].title; }
  }
  // ¿Se puede editar? Solo manual, activo y dentro de las 3 horas desde
  // que se registró. El botón de editar se muestra solo cuando esto es true.
  const editable = !!(o.channel) && !['entregado', 'cancelado', 'devuelto'].includes(o.status)
    && !!o.created_at && (Date.now() - new Date(o.created_at).getTime() <= MANUAL_EDIT_WINDOW_MS);
  return { ...o, delivery_date: deliveryDate, items: items.rows, noteLines: lines.rows, photos: photos.rows, client: client.rows[0] || null, clientPhone, editable, ramoPhoto, ramoTitle };
}

async function notifyOwner(type, title, body, orderId) {
  await pool.query(
    "INSERT INTO notifications (audience, type, title, body, order_id) VALUES ('owner', $1, $2, $3, $4)",
    [type, title, body, orderId || null]
  );
}

// ---------- health ----------
app.get('/api/health', (req, res) => res.json({ ok: true, app: 'veme-bodega-floral' }));

// Regla de mayoreo vigente (sin sesión: la pestaña Tengo Florería es pública).
// El navegador la consulta para mostrar el aviso correcto del día; el
// servidor vuelve a aplicar la misma regla al crear el pedido, así que no se
// puede saltar desde el cliente.
app.get('/api/mayoreo-info', (req, res) => { res.json(mayoreoInfoFor(new Date())); });

// ---------- owner (Bodega PIN) ----------
app.get('/api/owner/status', asyncH(async (req, res) => {
  res.json({ pinCreated: !!(await A.getOwnerPinHash()) });
}));

app.post('/api/owner/setup-pin', asyncH(async (req, res) => {
  const { pin } = req.body || {};
  if (!pin || String(pin).length < 4) return res.status(400).json({ error: 'El PIN debe tener al menos 4 dígitos' });
  if (await A.getOwnerPinHash()) return res.status(400).json({ error: 'El PIN ya fue creado' });
  await A.setOwnerPinHash(await A.hashPassword(String(pin)));
  const token = A.newToken();
  await pool.query('INSERT INTO owner_sessions (token, expires_at) VALUES ($1, $2)', [token, A.expiry()]);
  res.json({ token });
}));

app.post('/api/owner/login', asyncH(async (req, res) => {
  const { pin } = req.body || {};
  const hash = await A.getOwnerPinHash();
  if (!hash) return res.status(400).json({ error: 'Aún no hay PIN creado' });
  if (!(await A.checkPassword(String(pin || ''), hash))) return res.status(401).json({ error: 'PIN incorrecto' });
  const token = A.newToken();
  await pool.query('INSERT INTO owner_sessions (token, expires_at) VALUES ($1, $2)', [token, A.expiry()]);
  res.json({ token });
}));

// ---------- clients ----------
app.post('/api/clients/register', asyncH(async (req, res) => {
  const { name, phone, password, shopName } = req.body || {};
  if (!name || !phone || !password) return res.status(400).json({ error: 'Nombre, teléfono y contraseña son obligatorios' });
  const exists = await pool.query('SELECT id FROM clients WHERE phone = $1', [phone]);
  if (exists.rows[0]) return res.status(400).json({ error: 'Ya existe una cuenta con ese teléfono' });
  const { rows } = await pool.query(
    'INSERT INTO clients (name, phone, password_hash, shop_name) VALUES ($1, $2, $3, $4) RETURNING id, name, phone, shop_name',
    [name.trim(), phone.trim(), await A.hashPassword(password), (shopName || '').trim()]
  );
  const token = await A.createSession('client_sessions', 'client_id', rows[0].id);
  res.json({ token, client: rows[0] });
}));

app.post('/api/clients/login', asyncH(async (req, res) => {
  const { phone, password } = req.body || {};
  const { rows } = await pool.query('SELECT * FROM clients WHERE phone = $1', [phone]);
  if (!rows[0] || !(await A.checkPassword(password || '', rows[0].password_hash))) {
    return res.status(401).json({ error: 'Teléfono o contraseña incorrectos' });
  }
  const token = await A.createSession('client_sessions', 'client_id', rows[0].id);
  res.json({ token, client: { id: rows[0].id, name: rows[0].name, phone: rows[0].phone, shop_name: rows[0].shop_name } });
}));

app.get('/api/clients/session', A.requireClient, (req, res) => {
  const c = req.client;
  res.json({ client: { id: c.id, name: c.name, phone: c.phone, shop_name: c.shop_name } });
});

app.post('/api/clients/logout', A.requireClient, asyncH(async (req, res) => {
  await pool.query('DELETE FROM client_sessions WHERE token = $1', [req.session.token]);
  res.json({ ok: true });
}));

app.patch('/api/clients/floreria', A.requireClient, asyncH(async (req, res) => {
  const { shopName, name } = req.body || {};
  const { rows } = await pool.query(
    'UPDATE clients SET shop_name = $1, name = $2 WHERE id = $3 RETURNING id, name, phone, shop_name',
    [(shopName || '').trim(), (name || req.client.name).trim(), req.client.id]
  );
  res.json({ client: rows[0] });
}));


// ---------- membresías ----------
const MEMBERSHIP_PLANS = { plus: 500, premium: 1000, exclusivo: 1500 };
app.post('/api/memberships', A.requireClient, asyncH(async (req, res) => {
  const { address, plan } = req.body || {};
  const name = req.client.name; const phone = req.client.phone;
  if (!name || !phone || !MEMBERSHIP_PLANS[plan]) return res.status(400).json({ error: 'Nombre, teléfono y plan son obligatorios' });
  const price = MEMBERSHIP_PLANS[plan];
  const firstMonth = Math.round(price * 0.9); // 10% usuarios nuevos
  const { rows } = await pool.query(
    'INSERT INTO memberships (client_id, name, phone, address, plan, price) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, plan, price, status, created_at',
    [req.client.id, name, phone, String(address || '').trim(), plan, price]
  );
  const m = rows[0];
  await notifyOwner('membresia', 'Nueva membresía registrada', `${name} · ${plan} · ${phone}`, null).catch(() => {});
  // Pago dentro de la app con Mercado Pago Checkout Pro, si el token está configurado.
  let paymentUrl = null;
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (token) {
    try {
      const r = await fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          items: [{ title: `Membresía VeMe ${plan} (primer mes con 10% de descuento)`, quantity: 1, unit_price: firstMonth, currency_id: 'MXN' }],
          external_reference: `membresia-${m.id}`,
          back_urls: { success: 'https://vemebodegafloral.com/#membresias', failure: 'https://vemebodegafloral.com/#membresias', pending: 'https://vemebodegafloral.com/#membresias' },
          auto_return: 'approved',
        }),
      });
      const data = await r.json().catch(() => ({}));
      paymentUrl = data.init_point || null;
      if (data.id) await pool.query('UPDATE memberships SET payment_ref = $1 WHERE id = $2', [data.id, m.id]);
    } catch (e) { paymentUrl = null; }
  }
  res.json({ membership: m, firstMonth, paymentUrl });
}));
app.get('/api/memberships', A.requireOwner, asyncH(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM memberships ORDER BY created_at DESC');
  res.json({ memberships: rows });
}));
app.patch('/api/memberships/:id', A.requireOwner, asyncH(async (req, res) => {
  const { status } = req.body || {};
  if (!['pendiente_pago','activa','pausada','cancelada'].includes(status)) return res.status(400).json({ error: 'Estatus no válido' });
  const { rows } = await pool.query(
    "UPDATE memberships SET status = $1, paid_at = CASE WHEN $1 = 'activa' AND paid_at IS NULL THEN now() ELSE paid_at END WHERE id = $2 RETURNING *",
    [status, req.params.id]
  );
  res.json({ membership: rows[0] || null });
}));
app.post('/api/memberships/webhook', asyncH(async (req, res) => {
  // Mercado Pago avisa aquí cuando un pago se aprueba (external_reference membresia-<id>).
  res.json({ ok: true });
}));


app.get('/api/memberships/catalog', asyncH(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM membership_catalog WHERE active ORDER BY created_at DESC');
  res.json({ items: rows });
}));
app.post('/api/memberships/catalog', A.requireOwner, asyncH(async (req, res) => {
  const { title, photoUrl } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Nombre del ramo obligatorio' });
  const { rows } = await pool.query('INSERT INTO membership_catalog (title, photo_url) VALUES ($1,$2) RETURNING *', [String(title).trim(), String(photoUrl || '').trim()]);
  res.json({ item: rows[0] });
}));
app.delete('/api/memberships/catalog/:id', A.requireOwner, asyncH(async (req, res) => {
  await pool.query('UPDATE membership_catalog SET active = FALSE WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));
app.post('/api/memberships/choose', A.requireClient, asyncH(async (req, res) => {
  const { catalogId } = req.body || {};
  const m = await pool.query("SELECT id FROM memberships WHERE client_id = $1 AND status IN ('activa','pendiente_pago') ORDER BY created_at DESC LIMIT 1", [req.client.id]);
  const { rows } = await pool.query(
    'INSERT INTO membership_choices (membership_id, client_id, catalog_id) VALUES ($1,$2,$3) RETURNING id, created_at',
    [m.rows[0]?.id || null, req.client.id, catalogId]
  );
  await notifyOwner('membresia', 'Un miembro escogió su ramo', `${req.client.name} escogió un ramo del catálogo semanal`, null).catch(() => {});
  res.json({ choice: rows[0] });
}));

// ---------- catalog ----------
app.get('/api/flowers', asyncH(async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, name, presentation, unit_label, mayoreo_price, menudeo_price, min_mayoreo_qty, available_mayoreo, available_menudeo, photo_url, aliases, show_in_catalog FROM flowers WHERE active ORDER BY sort_order, id'
  );
  res.json({ flowers: rows });
}));

app.get('/api/flowers/admin', A.requireOwner, asyncH(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM flowers ORDER BY sort_order, id');
  res.json({ flowers: rows });
}));

app.post('/api/flowers', A.requireOwner, asyncH(async (req, res) => {
  const f = req.body || {};
  if (!f.name) return res.status(400).json({ error: 'Nombre obligatorio' });
  if (f.id) {
    const { rows } = await pool.query(
      `UPDATE flowers SET name=$1, presentation=$2, unit_label=$3, mayoreo_price=$4, menudeo_price=$5,
       min_mayoreo_qty=$6, available_mayoreo=$7, available_menudeo=$8, active=$9, sort_order=$10, photo_url=$11,
       aliases=$12, show_in_catalog=$13
       WHERE id=$14 RETURNING *`,
      [f.name, f.presentation || '', f.unitLabel || 'paquete', f.mayoreoPrice ?? null, f.menudeoPrice ?? null,
       f.minMayoreoQty || 10, f.availableMayoreo !== false, f.availableMenudeo !== false,
       f.active !== false, f.sortOrder || 0, f.photoUrl || '', f.aliases || '', f.showInCatalog !== false, f.id]
    );
    return res.json({ flower: rows[0] });
  }
  const { rows } = await pool.query(
    `INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, min_mayoreo_qty,
     available_mayoreo, available_menudeo, sort_order, photo_url, aliases, show_in_catalog)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [f.name, f.presentation || '', f.unitLabel || 'paquete', f.mayoreoPrice ?? null, f.menudeoPrice ?? null,
     f.minMayoreoQty || 10, f.availableMayoreo !== false, f.availableMenudeo !== false, f.sortOrder || 0, f.photoUrl || '', f.aliases || '', f.showInCatalog !== false]
  );
  res.json({ flower: rows[0] });
}));

// ---------- gallery ----------
const GALLERY_SECTIONS = ['Ramos de rosas', 'Ramos de gerberas', 'Ramos mixtos', 'Arreglos', 'Centros de mesa', 'Ramos XV años', 'Ramos p/ boda', 'Arreglos de templo'];
app.get('/api/gallery', asyncH(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM gallery_items WHERE active ORDER BY section, sort_order, id');
  res.json({ sections: GALLERY_SECTIONS, items: rows });
}));
app.post('/api/gallery', A.requireOwner, asyncH(async (req, res) => {
  const { section, title, photoUrl } = req.body || {};
  if (!section || !title) return res.status(400).json({ error: 'Sección y título obligatorios' });
  const { rows } = await pool.query(
    'INSERT INTO gallery_items (section, title, photo_url) VALUES ($1,$2,$3) RETURNING *',
    [section, title, photoUrl || '']
  );
  res.json({ item: rows[0] });
}));
app.delete('/api/gallery/:id', A.requireOwner, asyncH(async (req, res) => {
  await pool.query('DELETE FROM gallery_items WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ---------- orders ----------
// CONVENCIÓN DE HORAS: la hora de entrega que escribe el usuario (cliente,
// dueño o personal) es hora de la Ciudad de México, sin zona horaria
// ("YYYY-MM-DDTHH:MM"). El servidor de Render corre en UTC, así que al
// guardar hay que interpretarla con la zona nombrada:
//   ($N::timestamp AT TIME ZONE 'America/Mexico_City')
// (México abolió el horario de verano en 2022, pero se usa la zona
// nombrada y no un -06:00 fijo para que siga bien si eso cambia algún día).
// Al leer, pg devuelve el TIMESTAMPTZ como Date y el JSON lo serializa en
// UTC; el navegador lo muestra en su zona local, así que la hora escrita
// se ve igual que se puso. Las filas viejas se corrigieron una sola vez
// con la migración de schema.sql (delivery_tz_fixed).
app.post('/api/orders', A.requireClient, asyncH(async (req, res) => {
  const b = req.body || {};
  const floreria = isFloreria(req.client);
  if (floreria && b.kind !== 'mayoreo') return res.status(403).json({ error: 'Las cuentas Tengo Florería solo pueden pedir mayoreo' });
  if (!floreria && b.kind === 'mayoreo') return res.status(403).json({ error: 'Las cuentas de ramos no pueden pedir mayoreo' });
  if (!['mayoreo', 'menudeo', 'arreglo'].includes(b.kind)) return res.status(400).json({ error: 'Tipo de pedido inválido' });

  // 3-hour rule for menudeo/arreglo. La hora que escribe el cliente es
  // hora de la Ciudad de México (hora local, sin zona). Se resuelve a un
  // instante con la zona nombrada en SQL (no con new Date(), que en el
  // servidor de Render — UTC — la leería como hora UTC y la dejaría 6
  // horas antes, igual que le pasaba a delivery_datetime).
  if ((b.kind === 'menudeo' || b.kind === 'arreglo') && b.deliveryDatetime) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(b.deliveryDatetime)) {
      return res.status(400).json({ error: 'Fecha y hora de entrega no válidas' });
    }
    const dtRow = await pool.query(
      "SELECT ($1::timestamp AT TIME ZONE 'America/Mexico_City') AS dt", [b.deliveryDatetime]);
    const dt = dtRow.rows[0].dt;
    if (dt.getTime() - Date.now() < 3 * 60 * 60 * 1000) {
      return res.status(400).json({ error: 'Pide con mínimo 3 horas de anticipación, o comunícate con un socio para entrega inmediata' });
    }
  }

  // Reglas de mayoreo por día de semana (hora de la Ciudad de México).
  // Miércoles: no se reciben pedidos de mayoreo de clientes. Lunes/martes:
  // el pedido se entrega el próximo jueves, salvo que el cliente ya haya
  // elegido otra fecha. Los pedidos manuales (dueño/personal) no pasan por
  // aquí, así que el miércoles sí se pueden registrar a mano.
  let mayoreoInfo = null;
  if (b.kind === 'mayoreo') {
    mayoreoInfo = mayoreoInfoFor(new Date());
    if (mayoreoInfo.isWednesday) {
      return res.status(400).json({ error: 'Estamos surtiendo. Hoy no es posible realizar pedido' });
    }
    if (mayoreoInfo.isMonTue && !b.deliveryDate) b.deliveryDate = mayoreoInfo.thursdayDate;
  }
  const { rows } = await pool.query(
    `INSERT INTO orders (client_id, kind, ramo_id, occasion, description, budget, delivery_date,
     delivery_datetime, delivery_address, recipient_name, requester_name, notes, delivery_tz_fixed)
     VALUES ($1,$2,$3,$4,$5,$6,$7,($8::timestamp AT TIME ZONE 'America/Mexico_City'),$9,$10,$11,$12,TRUE) RETURNING *`,
    [req.client.id, b.kind, b.ramoId || null, b.occasion || '', b.description || '', b.budget ?? null,
     b.deliveryDate || null, b.deliveryDatetime || null, b.deliveryAddress || '', b.recipientName || '',
     b.requesterName || '', b.notes || '']
  );
  const order = rows[0];
  for (const it of (b.items || [])) {
    const fl = it.flowerId ? (await pool.query('SELECT name, unit_label FROM flowers WHERE id = $1', [it.flowerId])).rows[0] : null;
    await pool.query(
      'INSERT INTO order_items (order_id, flower_id, label, qty, unit_label) VALUES ($1,$2,$3,$4,$5)',
      [order.id, it.flowerId || null, fl ? fl.name : 'Flor', it.qty, fl ? fl.unit_label : 'paquete']
    );
  }
  for (const mi of (b.manualItems || [])) {
    await pool.query(
      'INSERT INTO order_items (order_id, flower_id, label, qty, unit_label) VALUES ($1,$2,$3,$4,$5)',
      [order.id, null, mi.name, mi.qty, mi.unitLabel || 'paquete']
    );
  }
  for (const ph of (b.referencePhotos || []).slice(0, 3)) {
    if (ph.dataBase64 && ph.mimeType) {
      await pool.query('INSERT INTO order_photos (order_id, mime_type, data_base64) VALUES ($1,$2,$3)',
        [order.id, ph.mimeType, ph.dataBase64]);
    }
  }
  if (b.kind === 'mayoreo') {
    await notifyOwner('mayoreo_nuevo', 'Nuevo pedido mayoreo', `Pedido #${order.id} de ${req.client.shop_name || req.client.name}`, order.id);
  }
  res.json({ order: await orderWithDetails(order.id), ...(mayoreoInfo ? { mayoreoInfo } : {}) });
}));

app.get('/api/orders/mine', A.requireClient, asyncH(async (req, res) => {
  const { rows } = await pool.query('SELECT id FROM orders WHERE client_id = $1 ORDER BY created_at DESC', [req.client.id]);
  const orders = [];
  for (const r of rows) orders.push(await orderWithDetails(r.id));
  res.json({ orders });
}));

// ---------- manual orders (orders that arrive outside the website,
// e.g. via Facebook Messenger / WhatsApp / in store) ----------
// Creates a normal order row + order item + the priced nota lines, so the
// manual order shows up in Bodega → Pedidos, in Lista de compra /
// Repartición while active, and in Historial once marked entregado — exactly
// like a website order. No client account is needed: manual orders hang off
// a shared "Cliente externo" row; the real client name travels in
// requester_name / recipient_name, the origin in orders.channel, and who
// registered it in orders.registered_by.
// Fila compartida "Cliente externo" para los pedidos manuales (no necesitan
// cuenta de cliente): se crea una sola vez y se reutiliza.
async function getExternalClientId() {
  let ext = await pool.query("SELECT id FROM clients WHERE phone = '0000000000'");
  if (!ext.rows[0]) {
    const ins = await pool.query(
      "INSERT INTO clients (name, phone, password_hash, shop_name) VALUES ('Cliente externo', '0000000000', $1, '') ON CONFLICT (phone) DO NOTHING RETURNING id",
      [await A.hashPassword(A.newToken())]
    );
    ext = ins.rows.length ? ins : await pool.query("SELECT id FROM clients WHERE phone = '0000000000'");
  }
  return ext.rows[0].id;
}

async function insertManualOrder(b, registeredBy) {
  const clientName = (b.clientName || '').trim();
  const description = (b.product || b.description || '').trim();
  const channel = (b.channel || '').trim();
  const ramoAmount = Number(b.ramoAmount) || 0;
  const deliveryAmount = Number(b.deliveryAmount) || 0;
  // Cantidad de arreglos/ramos: el precio es unitario y el total de los
  // arreglos es cantidad × precio unitario (la nota lo suma así).
  const quantity = Math.max(1, Math.floor(Number(b.quantity)) || 1);
  const status = b.status === 'entregado' ? 'entregado' : 'nuevo';
  // Hora de entrega (opcional): se guarda en delivery_datetime, el mismo
  // mecanismo que usa el formulario de ramos/arreglos del cliente
  // (fecha + hora, "YYYY-MM-DDTHH:MM"). Solo con fecha y hora juntas.
  const deliveryDatetime = b.deliveryDatetime
    || (b.deliveryDate && b.deliveryTime ? `${b.deliveryDate}T${b.deliveryTime}` : null);

  const externalClientId = await getExternalClientId();
  const { rows } = await pool.query(
    `INSERT INTO orders (client_id, kind, status, channel, description, delivery_date,
     delivery_datetime, recipient_name, requester_name, notes, delivered_at, delivered_by, registered_by, client_phone, delivery_tz_fixed)
     VALUES ($1,'menudeo',$2,$3,$4,$5,($6::timestamp AT TIME ZONE 'America/Mexico_City'),$7,$8,$9,$10,$11,$12,$13,TRUE) RETURNING *`,
    [externalClientId, status, channel, description, b.deliveryDate || null, deliveryDatetime,
     clientName, clientName,
     (b.notes || '').trim(), status === 'entregado' ? new Date() : null,
     status === 'entregado' ? registeredBy : null, registeredBy, (b.clientPhone || '').trim()]
  );
  const order = rows[0];
  await pool.query(
    'INSERT INTO order_items (order_id, flower_id, label, qty, unit_label) VALUES ($1,NULL,$2,$3,$4)',
    [order.id, description, quantity, 'ramo']
  );
  // The prices are already agreed with the client: store them as the priced
  // nota so Pedidos / Imprimir nota show the same totals as the register.
  // The total is the sum of the nota lines (ramo + envío).
  if (ramoAmount > 0) {
    await pool.query('INSERT INTO note_lines (order_id, label, qty, unit_price) VALUES ($1,$2,$3,$4)',
      [order.id, description, quantity, ramoAmount]);
  }
  if (deliveryAmount > 0) {
    await pool.query("INSERT INTO note_lines (order_id, label, qty, unit_price) VALUES ($1,'Envío a domicilio',1,$2)",
      [order.id, deliveryAmount]);
  }
  return orderWithDetails(order.id);
}

function manualOrderInputError(b) {
  if (!(b.clientName || '').trim() || !(b.product || b.description || '').trim()) return 'Cliente y producto son obligatorios';
  if ((Number(b.ramoAmount) || 0) < 0 || (Number(b.deliveryAmount) || 0) < 0) return 'Los montos no pueden ser negativos';
  if (b.quantity !== undefined && b.quantity !== null && b.quantity !== '' && !(Number(b.quantity) >= 1)) return 'La cantidad de arreglos debe ser 1 o más';
  if (b.deliveryTime && !/^\d{2}:\d{2}(:\d{2})?$/.test(b.deliveryTime)) return 'La hora de entrega no es válida';
  return null;
}

// ---------- pedidos manuales de mayoreo ----------
// Igual que el manual de menudeo pero con una LISTA de flores (nombre,
// cantidad, unidad), como el formulario de mayoreo de los clientes. Los
// renglones quedan con precio por confirmar: no se crean note_lines, el
// dueño pone los precios en la nota como con cualquier pedido mayoreo.
// NO se aplican las reglas de días de semana (el miércoles sí se puede
// registrar a mano): esas reglas son solo para clientes que piden solos.
const MAYOREO_UNITS = ['paquete', 'manojo', 'docena', 'caja', 'ramo', 'tallo'];

function parseManualMayoreoItems(b) {
  const raw = Array.isArray(b.items) ? b.items : [];
  const items = [];
  for (const it of raw) {
    const name = (it.name || '').trim();
    const qty = Number(it.qty);
    const unitLabel = (it.unitLabel || 'paquete').trim();
    if (!name) return { error: 'Cada renglón necesita el nombre de la flor' };
    if (!Number.isFinite(qty) || qty <= 0) return { error: `Cantidad no válida para ${name}` };
    if (!MAYOREO_UNITS.includes(unitLabel)) return { error: `Unidad no válida para ${name}` };
    items.push({ name, qty, unitLabel });
  }
  if (!items.length) return { error: 'Agrega al menos una flor' };
  return { items };
}

function manualMayoreoInputError(b) {
  if (!(b.clientName || '').trim()) return 'El nombre del cliente o florería es obligatorio';
  if (b.deliveryDate && !/^\d{4}-\d{2}-\d{2}$/.test(b.deliveryDate)) return 'La fecha de entrega no es válida';
  return parseManualMayoreoItems(b).error || null;
}

async function insertManualMayoreoOrder(b, registeredBy) {
  const clientName = (b.clientName || '').trim();
  const channel = (b.channel || '').trim();
  const { items } = parseManualMayoreoItems(b);
  const status = b.status === 'entregado' ? 'entregado' : 'nuevo';
  // Resumen de la lista, para que el pedido se entienda en Pedidos y en
  // las notificaciones aunque aún no tenga nota con precios.
  const description = items.map((i) => `${i.qty} ${i.name} (${i.unitLabel})`).join(' · ');
  const externalClientId = await getExternalClientId();
  const { rows } = await pool.query(
    `INSERT INTO orders (client_id, kind, status, channel, description, delivery_date,
     delivery_datetime, recipient_name, requester_name, notes, delivered_at, delivered_by, registered_by, client_phone, delivery_tz_fixed)
     VALUES ($1,'mayoreo',$2,$3,$4,$5,NULL,$6,$7,$8,$9,$10,$11,$12,TRUE) RETURNING *`,
    [externalClientId, status, channel, description, b.deliveryDate || null,
     clientName, clientName, (b.notes || '').trim(),
     status === 'entregado' ? new Date() : null,
     status === 'entregado' ? registeredBy : null, registeredBy, (b.clientPhone || '').trim()]
  );
  const order = rows[0];
  for (const it of items) {
    await pool.query(
      'INSERT INTO order_items (order_id, flower_id, label, qty, unit_label) VALUES ($1,NULL,$2,$3,$4)',
      [order.id, it.name, it.qty, it.unitLabel]
    );
  }
  return orderWithDetails(order.id);
}

// Edita un pedido manual de menudeo ya registrado (mismos campos que el
// formulario manual). Reemplaza el renglón de order_items y las líneas de
// la nota con los nuevos valores. La ventana de 3 horas se comprueba antes
// de llamar a esta función (manualEditError).
async function updateManualOrder(id, b, editedBy) {
  const clientName = (b.clientName || '').trim();
  const description = (b.product || b.description || '').trim();
  const channel = (b.channel || '').trim();
  const ramoAmount = Number(b.ramoAmount) || 0;
  const deliveryAmount = Number(b.deliveryAmount) || 0;
  const quantity = Math.max(1, Math.floor(Number(b.quantity)) || 1);
  // Al editar el estatus se respeta tal cual (nuevo, confirmado, en
  // preparación, listo, entregado o cancelado); al registrar solo podía ser
  // nuevo o entregado, por eso aquí la lista es completa.
  const status = ['nuevo', 'confirmado', 'en_preparacion', 'listo', 'entregado', 'cancelado'].includes(b.status) ? b.status : 'nuevo';
  const deliveryDatetime = b.deliveryDatetime
    || (b.deliveryDate && b.deliveryTime ? `${b.deliveryDate}T${b.deliveryTime}` : null);
  const { rows } = await pool.query(
    `UPDATE orders SET channel=$2, description=$3, delivery_date=$4,
     delivery_datetime=($5::timestamp AT TIME ZONE 'America/Mexico_City'),
     recipient_name=$6, requester_name=$6, notes=$7, status=$8, client_phone=$9,
     delivered_at = CASE WHEN $8='entregado' THEN COALESCE(delivered_at, now()) ELSE NULL END,
     delivered_by = CASE WHEN $8='entregado' THEN COALESCE(delivered_by, $10) ELSE NULL END
     WHERE id=$1 RETURNING *`,
    [id, channel, description, b.deliveryDate || null, deliveryDatetime, clientName,
     (b.notes || '').trim(), status, (b.clientPhone || '').trim(), editedBy]
  );
  const order = rows[0];
  await pool.query('DELETE FROM order_items WHERE order_id = $1', [id]);
  await pool.query(
    'INSERT INTO order_items (order_id, flower_id, label, qty, unit_label) VALUES ($1,NULL,$2,$3,$4)',
    [id, description, quantity, 'ramo']
  );
  await pool.query('DELETE FROM note_lines WHERE order_id = $1', [id]);
  if (ramoAmount > 0) {
    await pool.query('INSERT INTO note_lines (order_id, label, qty, unit_price) VALUES ($1,$2,$3,$4)',
      [id, description, quantity, ramoAmount]);
  }
  if (deliveryAmount > 0) {
    await pool.query("INSERT INTO note_lines (order_id, label, qty, unit_price) VALUES ($1,'Envío a domicilio',1,$2)",
      [id, deliveryAmount]);
  }
  return orderWithDetails(order.id);
}

// Edita un pedido manual de mayoreo ya registrado: mismos campos que el
// formulario (cliente, teléfono, canal, lista de flores, fecha, estatus,
// notas). Reemplaza los renglones de flores y el resumen de la descripción.
async function updateManualMayoreoOrder(id, b, editedBy) {
  const clientName = (b.clientName || '').trim();
  const channel = (b.channel || '').trim();
  const { items } = parseManualMayoreoItems(b);
  // Al editar el estatus se respeta tal cual (ver updateManualOrder).
  const status = ['nuevo', 'confirmado', 'en_preparacion', 'listo', 'entregado', 'cancelado'].includes(b.status) ? b.status : 'nuevo';
  const description = items.map((i) => `${i.qty} ${i.name} (${i.unitLabel})`).join(' · ');
  const { rows } = await pool.query(
    `UPDATE orders SET channel=$2, description=$3, delivery_date=$4,
     recipient_name=$5, requester_name=$5, notes=$6, status=$7, client_phone=$8,
     delivered_at = CASE WHEN $7='entregado' THEN COALESCE(delivered_at, now()) ELSE NULL END,
     delivered_by = CASE WHEN $7='entregado' THEN COALESCE(delivered_by, $9) ELSE NULL END
     WHERE id=$1 RETURNING *`,
    [id, channel, description, b.deliveryDate || null, clientName,
     (b.notes || '').trim(), status, (b.clientPhone || '').trim(), editedBy]
  );
  const order = rows[0];
  await pool.query('DELETE FROM order_items WHERE order_id = $1', [id]);
  for (const it of items) {
    await pool.query(
      'INSERT INTO order_items (order_id, flower_id, label, qty, unit_label) VALUES ($1,NULL,$2,$3,$4)',
      [id, it.name, it.qty, it.unitLabel]
    );
  }
  return orderWithDetails(order.id);
}

// ---------- edición de pedidos manuales (endpoints) ----------
// El pedido se busca primero y se comprueba la ventana de 3 horas en el
// servidor; después se validan los campos con las mismas reglas del
// formulario manual. El tipo (menudeo/mayoreo) decide qué función actualiza.
// Devuelve el pedido actualizado, o responde con el error y devuelve null.
async function editManualOrder(req, res, editedBy) {
  const { rows } = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
  const o = rows[0];
  const winErr = manualEditError(o);
  if (winErr) { res.status(403).json({ error: winErr }); return null; }
  const err = o.kind === 'mayoreo' ? manualMayoreoInputError(req.body || {}) : manualOrderInputError(req.body || {});
  if (err) { res.status(400).json({ error: err }); return null; }
  return o.kind === 'mayoreo'
    ? updateManualMayoreoOrder(o.id, req.body || {}, editedBy)
    : updateManualOrder(o.id, req.body || {}, editedBy);
}

// Dueño edita un pedido manual (Bodega → Pedidos).
app.post('/api/orders/:id/edit-manual', A.requireOwner, asyncH(async (req, res) => {
  const order = await editManualOrder(req, res, 'VeMe (dueño)');
  if (order) res.json({ order });
}));

// Personal edita un pedido manual (Personal). El dueño recibe una
// notificación, como cuando el personal registra un pedido manual.
app.post('/api/orders/:id/edit-manual-staff', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const order = await editManualOrder(req, res, req.staffName || 'Personal');
  if (!order) return;
  if (req.worker) {
    await notifyOwner('pedido_manual_editado', `Pedido manual editado por ${req.staffName}`,
      `#${order.id} · ${order.description} · ${order.requester_name || ''}`, order.id);
  }
  res.json({ order });
}));


// Owner registers a manual order (Bodega → Pedidos). Same behavior as before.
app.post('/api/orders/manual', A.requireOwner, asyncH(async (req, res) => {
  const err = manualOrderInputError(req.body || {});
  if (err) return res.status(400).json({ error: err });
  res.json({ order: await insertManualOrder(req.body || {}, 'VeMe (dueño)') });
}));

// Staff registers a manual order (Personal panel). Same order, same nota,
// same visibility; the staff member's name is recorded in registered_by
// (and in delivered_by when created directly as entregado) and the owner
// is notified so the new order doesn't pass unnoticed.
app.post('/api/orders/manual-staff', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const err = manualOrderInputError(req.body || {});
  if (err) return res.status(400).json({ error: err });
  const order = await insertManualOrder(req.body || {}, req.staffName || 'Personal');
  if (req.worker) {
    await notifyOwner('pedido_manual', `Pedido manual registrado por ${req.staffName}`,
      `#${order.id} · ${order.description} · ${order.requester_name || ''} · ${order.channel || ''}`, order.id);
  }
  res.json({ order });
}));

// Owner registers a manual mayoreo order (Bodega → Pedidos, botón
// "Agregar pedido para mayoreo"). Sin reglas de días de semana: el dueño
// puede registrar mayoreo cualquier día, incluido el miércoles.
app.post('/api/orders/manual-mayoreo', A.requireOwner, asyncH(async (req, res) => {
  const err = manualMayoreoInputError(req.body || {});
  if (err) return res.status(400).json({ error: err });
  res.json({ order: await insertManualMayoreoOrder(req.body || {}, 'VeMe (dueño)') });
}));

// Staff registers a manual mayoreo order (Personal panel). El dueño recibe
// una notificación, como con el manual de menudeo de staff.
app.post('/api/orders/manual-mayoreo-staff', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const err = manualMayoreoInputError(req.body || {});
  if (err) return res.status(400).json({ error: err });
  const order = await insertManualMayoreoOrder(req.body || {}, req.staffName || 'Personal');
  if (req.worker) {
    await notifyOwner('pedido_manual_mayoreo', `Pedido manual de mayoreo registrado por ${req.staffName}`,
      `#${order.id} · ${order.description} · ${order.requester_name || ''} · ${order.channel || ''}`, order.id);
  }
  res.json({ order });
}));

app.get('/api/orders', A.requireOwner, asyncH(async (req, res) => {
  // Pedidos activos: entregados, cancelados y devueltos ya no están aquí
  // (los entregados van a Historial; cancelados/devueltos también, para
  // poder reabrirlos). Antes solo se excluía 'entregado', así que un pedido
  // cancelado se quedaba en Pedidos para siempre y parecía no cancelarse.
  const { rows } = await pool.query("SELECT id FROM orders WHERE status NOT IN ('entregado','cancelado','devuelto') ORDER BY created_at DESC");
  const orders = [];
  for (const r of rows) orders.push(await orderWithDetails(r.id));
  res.json({ orders });
}));

app.get('/api/orders/delivered', A.requireOwner, asyncH(async (req, res) => {
  const { rows } = await pool.query("SELECT id FROM orders WHERE status IN ('entregado','cancelado','devuelto') ORDER BY delivered_at DESC NULLS LAST, created_at DESC");
  const orders = [];
  for (const r of rows) orders.push(await orderWithDetails(r.id));
  res.json({ orders });
}));

app.patch('/api/orders/:id/status', A.requireOwner, asyncH(async (req, res) => {
  const { status } = req.body || {};
  if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Estatus inválido' });
  const o = await orderWithDetails(req.params.id);
  if (!o) return res.status(404).json({ error: 'Pedido no encontrado' });
  if (status === 'entregado') {
    await pool.query("UPDATE orders SET status='entregado', delivered_at=now(), delivered_by='VeMe (dueño)' WHERE id=$1", [o.id]);
    // Delivered orders leave Pedidos; purchase list rebuilds from active orders only (computed live).
  } else {
    // Al reabrir un pedido entregado (o cambiar entre estatus activos) se
    // limpian los datos de entrega para no dejar una entrega vieja pegada.
    await pool.query('UPDATE orders SET status=$1, delivered_at=NULL, delivered_by=NULL WHERE id=$2', [status, o.id]);
  }
  res.json({ order: await orderWithDetails(o.id) });
}));

// Owner: priced nota
app.post('/api/orders/:id/nota', A.requireOwner, asyncH(async (req, res) => {
  const { lines, send } = req.body || {};
  if (!Array.isArray(lines) || !lines.length) return res.status(400).json({ error: 'La nota necesita al menos una línea' });
  const o = await orderWithDetails(req.params.id);
  if (!o) return res.status(404).json({ error: 'Pedido no encontrado' });
  await pool.query('DELETE FROM note_lines WHERE order_id = $1', [o.id]);
  for (const l of lines) {
    await pool.query('INSERT INTO note_lines (order_id, label, qty, unit_price) VALUES ($1,$2,$3,$4)',
      [o.id, l.label, l.qty, l.unitPricePesos]);
  }
  await pool.query('UPDATE orders SET note_sent = $1 WHERE id = $2', [!!send, o.id]);
  res.json({ order: await orderWithDetails(o.id) });
}));

// Reference photo of an order (data URL). The viewer must own the order
// (client) or be staff/owner.
app.get('/api/order-photos/:id', asyncH(async (req, res) => {
  const token = A.bearer(req);
  const { rows } = await pool.query('SELECT * FROM order_photos WHERE id = $1', [req.params.id]);
  const photo = rows[0];
  if (!photo) return res.status(404).json({ error: 'Foto no encontrada' });
  const order = await pool.query('SELECT client_id FROM orders WHERE id = $1', [photo.order_id]);
  let allowed = false;
  const cs = await A.lookupSession('client_sessions', 'client_id', token);
  if (cs && order.rows[0] && cs.client_id === order.rows[0].client_id) allowed = true;
  if (!allowed) {
    const ws = await A.lookupSession('worker_sessions', 'worker_id', token);
    const os = await A.lookupSession('owner_sessions', 'token', token);
    if (ws || os) allowed = true;
  }
  if (!allowed) return res.status(401).json({ error: 'Sesión requerida' });
  res.json({ dataUrl: `data:${photo.mime_type};base64,${photo.data_base64}`, mimeType: photo.mime_type });
}));

// ---------- purchase list + distribution ----------
// Mismo nombre = misma flor: sin importar mayúsculas/minúsculas, acentos
// ni singular/plural (girasol/Girasoles, rosa/rosas).
const normFlowerName = (s) => {
  const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const stem = (w) => {
    if (w.length > 3 && w.endsWith('es') && !/[aeiou]/.test(w[w.length - 3])) return w.slice(0, -2);
    if (w.length > 2 && w.endsWith('s')) return w.slice(0, -1);
    return w;
  };
  return norm(s).split(/\s+/).map(stem).join(' ');
};
// Paquete y manojo son lo mismo: se juntan. Docena y caja quedan aparte.
const canonUnit = (u) => {
  const n = String(u || 'paquete').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (n === 'paquete' || n === 'paquetes' || n === 'manojo' || n === 'manojos') return 'paquete';
  return u || 'paquete';
};
async function computePurchaseList() {
  // La Lista de compra es solo para mayoreo: los pedidos de ramos
  // (menudeo y arreglos) se hacen en la bodega con la flor que ya hay,
  // así que no salen aquí. Si hace falta flor para un ramo, el dueño la
  // agrega con el botón de flor de VeMe y sale en "Flores de VeMe".
  // Si el dueño borró la lista anterior ("Borrar lista anterior" borra
  // TODO), solo salen los pedidos creados después de ese borrado: la
  // lista empieza de cero. Los pedidos no se borran, siguen en Pedidos
  // y en Repartición; solo dejan de salir en la Lista de compra.
  const cleared = await pool.query("SELECT value FROM settings WHERE key = 'purchase_list_cleared_at'");
  const clearedAt = cleared.rows[0] ? cleared.rows[0].value : null;
  const { rows } = await pool.query(
    `SELECT oi.label, oi.unit_label, SUM(oi.qty) AS qty, COUNT(DISTINCT oi.order_id) AS orders
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status NOT IN ('entregado','cancelado','devuelto') AND o.kind = 'mayoreo'
       AND ($1::timestamptz IS NULL OR o.created_at > $1::timestamptz)
     GROUP BY oi.label, oi.unit_label ORDER BY oi.label`,
    [clearedAt]
  );
  const veme = await pool.query('SELECT * FROM owner_purchase_items ORDER BY id');
  // Una sola fila por flor, no importa de quién sea: se juntan lo de los
  // pedidos de clientes y lo de VeMe. Si una flor tiene varias unidades
  // (manojo, paquete), las cantidades salen juntas en la misma fila.
  const flowers = [];
  const add = (label, unit, qty, orders) => {
    const u = canonUnit(unit);
    const key = normFlowerName(label);
    let f = flowers.find((x) => x.key === key);
    if (!f) { f = { key, label, units: [], orders: 0 }; flowers.push(f); }
    const uu = f.units.find((x) => x.unit === u);
    if (uu) uu.qty += Number(qty);
    else f.units.push({ unit: u, qty: Number(qty) });
    f.orders += Number(orders);
  };
  rows.forEach((r) => add(r.label, r.unit_label, r.qty, r.orders));
  veme.rows.forEach((v) => add(v.flower_name, v.unit_label, v.qty, 0));
  flowers.sort((a, b) => a.label.localeCompare(b.label, 'es'));
  return { items: flowers, vemeItems: veme.rows };
}
app.get('/api/purchase-list', A.requireOwner, asyncH(async (req, res) => res.json(await computePurchaseList())));

app.post('/api/purchase-list/owner-item', A.requireOwner, asyncH(async (req, res) => {
  const { flowerName, qty, unitLabel } = req.body || {};
  if (!flowerName || !qty) return res.status(400).json({ error: 'Flor y cantidad obligatorias' });
  const unit = canonUnit(unitLabel);
  const name = String(flowerName).trim();
  // Si VeMe ya tiene esa flor en la lista, la cantidad se suma a la fila
  // que ya está (mismo nombre sin importar mayúsculas/acentos ni
  // singular/plural, y misma unidad), en vez de crear una fila duplicada.
  const all = await pool.query('SELECT * FROM owner_purchase_items ORDER BY id');
  const hit = all.rows.find((r) => normFlowerName(r.flower_name) === normFlowerName(name) && canonUnit(r.unit_label) === unit);
  let item;
  if (hit) {
    const upd = await pool.query('UPDATE owner_purchase_items SET qty = qty + $1 WHERE id = $2 RETURNING *', [qty, hit.id]);
    item = upd.rows[0];
  } else {
    const ins = await pool.query(
      'INSERT INTO owner_purchase_items (flower_name, qty, unit_label) VALUES ($1,$2,$3) RETURNING *',
      [name, qty, unit]
    );
    item = ins.rows[0];
  }
  res.json({ item });
}));
app.delete('/api/purchase-list/owner-item/:id', A.requireOwner, asyncH(async (req, res) => {
  await pool.query('DELETE FROM owner_purchase_items WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));
// Borra TODO de la Lista de compra, para empezar la lista nueva desde
// cero: se quitan las Flores de VeMe y también las flores de los
// pedidos de clientes que salían en la lista (se guarda la hora del
// borrado y solo salen pedidos creados después). Los pedidos en sí no
// se borran: siguen en Pedidos y en Repartición.
app.delete('/api/purchase-list/owner-items', A.requireOwner, asyncH(async (req, res) => {
  const r = await pool.query('DELETE FROM owner_purchase_items');
  await pool.query(
    "INSERT INTO settings (key, value) VALUES ('purchase_list_cleared_at', now()::text) ON CONFLICT (key) DO UPDATE SET value = now()::text"
  );
  res.json({ ok: true, deleted: r.rowCount });
}));

app.get('/api/distribution', A.requireOwner, asyncH(async (req, res) => {
  // Repartición es solo para mayoreo: los pedidos de ramos (menudeo y
  // arreglos) se hacen en la bodega y no se reparten, así que no salen aquí.
  // El nombre que se muestra es el que se registró en el pedido manual
  // (requester_name): los pedidos manuales cuelgan del cliente compartido
  // "Cliente externo" y si no, en Repartición saldría ese nombre genérico.
  const { rows } = await pool.query(
    `SELECT o.id AS order_id, o.kind, COALESCE(NULLIF(o.requester_name, ''), c.name) AS client_name, c.shop_name, oi.label, oi.unit_label,
            SUM(oi.qty) AS qty, COALESCE(dm.handed_out, false) AS handed_out
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     JOIN clients c ON c.id = o.client_id
     LEFT JOIN distribution_marks dm ON dm.order_id = oi.order_id AND dm.flower_key = oi.label
     WHERE o.status NOT IN ('entregado','cancelado','devuelto') AND o.kind = 'mayoreo'
     GROUP BY o.id, o.kind, c.name, c.shop_name, oi.label, oi.unit_label, dm.handed_out
     ORDER BY oi.label, o.id`
  );
  const veme = await pool.query('SELECT * FROM owner_purchase_items ORDER BY id');
  res.json({ portions: rows, vemePortions: veme.rows });
}));

app.post('/api/distribution/handed-out', A.requireOwner, asyncH(async (req, res) => {
  const { orderId, flowerKey, handedOut } = req.body || {};
  await pool.query(
    `INSERT INTO distribution_marks (order_id, flower_key, handed_out) VALUES ($1,$2,$3)
     ON CONFLICT (order_id, flower_key) DO UPDATE SET handed_out = $3`,
    [orderId, flowerKey, !!handedOut]
  );
  res.json({ ok: true });
}));
app.post('/api/distribution/owner-handed-out', A.requireOwner, asyncH(async (req, res) => {
  const { id, handedOut } = req.body || {};
  await pool.query('UPDATE owner_purchase_items SET handed_out = $1 WHERE id = $2', [!!handedOut, id]);
  res.json({ ok: true });
}));

module.exports = app;

// Helpers expuestos solo para pruebas locales (no son rutas públicas).
app._mayoreo = { mxWeekday, mxDateStr, nextThursdayStr, mayoreoInfoFor };

// ---------- workers (Personal) ----------
app.post('/api/workers/login', asyncH(async (req, res) => {
  const { username, password } = req.body || {};
  const { rows } = await pool.query('SELECT * FROM workers WHERE username = $1 AND active', [username]);
  if (!rows[0] || !(await A.checkPassword(password || '', rows[0].password_hash))) {
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }
  const token = await A.createSession('worker_sessions', 'worker_id', rows[0].id);
  res.json({ token, worker: { id: rows[0].id, name: rows[0].name, username: rows[0].username } });
}));

app.get('/api/workers/session', A.requireWorkerOrOwner, (req, res) => {
  if (req.owner) return res.json({ owner: true });
  res.json({ worker: { id: req.worker.id, name: req.worker.name, username: req.worker.username } });
});

app.post('/api/workers/logout', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  if (req.worker) await pool.query('DELETE FROM worker_sessions WHERE token = $1', [A.bearer(req)]);
  res.json({ ok: true });
}));

app.get('/api/workers', A.requireOwner, asyncH(async (req, res) => {
  const { rows } = await pool.query('SELECT id, name, username, active, created_at FROM workers ORDER BY name');
  res.json({ workers: rows });
}));

app.post('/api/workers', A.requireOwner, asyncH(async (req, res) => {
  const { name, username, password } = req.body || {};
  if (!name || !username || !password) return res.status(400).json({ error: 'Nombre, usuario y contraseña obligatorios' });
  const { rows } = await pool.query(
    'INSERT INTO workers (name, username, password_hash) VALUES ($1,$2,$3) RETURNING id, name, username, active',
    [name.trim(), username.trim(), await A.hashPassword(password)]
  );
  res.json({ worker: rows[0] });
}));

app.patch('/api/workers/:id/active', A.requireOwner, asyncH(async (req, res) => {
  const { active } = req.body || {};
  const { rows } = await pool.query('UPDATE workers SET active = $1 WHERE id = $2 RETURNING id, name, username, active', [!!active, req.params.id]);
  res.json({ worker: rows[0] });
}));

app.delete('/api/workers/:id', A.requireOwner, asyncH(async (req, res) => {
  // Name stays in order history (taken_by / delivered_by are plain text).
  await pool.query('DELETE FROM worker_sessions WHERE worker_id = $1', [req.params.id]);
  await pool.query('DELETE FROM workers WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// Worker day schedule: active orders, ramos/arreglos by delivery time first.
app.get('/api/workers/schedule', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT o.*, c.name AS client_name, COALESCE(NULLIF(o.client_phone, ''), c.phone) AS client_phone, c.shop_name
     FROM orders o JOIN clients c ON c.id = o.client_id
     WHERE o.status NOT IN ('entregado','cancelado','devuelto')
     ORDER BY (o.delivery_datetime IS NULL), o.delivery_datetime, o.created_at`
  );
  const orders = [];
  for (const r of rows) {
    const d = await orderWithDetails(r.id);
    orders.push({ ...d, clientName: r.client_name, clientPhone: r.client_phone, shopName: r.shop_name });
  }
  // Delayed-order block: a worker with an overdue order they took cannot take another.
  let blocked = false;
  if (req.worker) {
    const overdue = orders.some((o) => o.taken_by === req.worker.name && o.delivery_datetime && new Date(o.delivery_datetime) < new Date() && o.status !== 'entregado');
    blocked = overdue;
  }
  res.json({ orders, delayedBlocked: blocked });
}));

// Worker selects an order (only they can then deliver it).
app.post('/api/orders/:id/claim', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const o = await orderWithDetails(req.params.id);
  if (!o) return res.status(404).json({ error: 'Pedido no encontrado' });
  if (o.taken_by && o.taken_by !== req.staffName) return res.status(400).json({ error: `Este pedido ya lo tomó ${o.taken_by}` });
  if (req.worker) {
    const { rows } = await pool.query(
      `SELECT id FROM orders WHERE taken_by = $1 AND delivery_datetime < now()
       AND status NOT IN ('entregado','cancelado','devuelto') AND id <> $2`,
      [req.worker.name, o.id]
    );
    if (rows.length) return res.status(400).json({ error: 'Tienes un pedido atrasado; termínalo o cancélalo con autorización antes de tomar otro' });
  }
  await pool.query('UPDATE orders SET taken_by = $1, taken_at = now() WHERE id = $2', [req.staffName, o.id]);
  res.json({ order: await orderWithDetails(o.id) });
}));

// Worker advances an order (delivery only by the one who claimed it).
app.post('/api/orders/:id/worker-status', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const { status } = req.body || {};
  if (!['confirmado', 'en_preparacion', 'listo', 'entregado'].includes(status)) return res.status(400).json({ error: 'Estatus inválido' });
  const o = await orderWithDetails(req.params.id);
  if (!o) return res.status(404).json({ error: 'Pedido no encontrado' });
  if (status === 'entregado') {
    if (o.taken_by && o.taken_by !== req.staffName && !req.owner) {
      return res.status(403).json({ error: 'Solo quien seleccionó el pedido puede entregarlo' });
    }
    await pool.query("UPDATE orders SET status='entregado', delivered_at=now(), delivered_by=$1 WHERE id=$2", [req.staffName, o.id]);
  } else {
    await pool.query('UPDATE orders SET status=$1 WHERE id=$2', [status, o.id]);
  }
  res.json({ order: await orderWithDetails(o.id) });
}));

// ---------- authorization requests ----------
app.post('/api/orders/:id/request-authorization', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const { type, reason } = req.body || {};
  if (!['cancelacion', 'devolucion'].includes(type)) return res.status(400).json({ error: 'Tipo inválido' });
  const o = await orderWithDetails(req.params.id);
  if (!o) return res.status(404).json({ error: 'Pedido no encontrado' });
  const { rows } = await pool.query(
    `INSERT INTO authorization_requests (order_id, worker_id, worker_name, type, reason)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [o.id, req.worker ? req.worker.id : null, req.staffName, type, reason || '']
  );
  await notifyOwner('solicitud', `Solicitud de ${type}`, `${req.staffName} pide ${type} del pedido #${o.id}: ${reason || ''}`, o.id);
  res.json({ request: rows[0] });
}));

app.get('/api/authorization-requests', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const q = req.owner
    ? 'SELECT * FROM authorization_requests ORDER BY created_at DESC'
    : 'SELECT * FROM authorization_requests WHERE worker_id = $1 ORDER BY created_at DESC';
  const { rows } = await pool.query(q, req.owner ? [] : [req.worker.id]);
  res.json({ requests: rows });
}));

app.post('/api/authorization-requests/:id/decide', A.requireOwner, asyncH(async (req, res) => {
  const { approve } = req.body || {};
  const { rows } = await pool.query('SELECT * FROM authorization_requests WHERE id = $1', [req.params.id]);
  const r = rows[0];
  if (!r) return res.status(404).json({ error: 'Solicitud no encontrada' });
  await pool.query("UPDATE authorization_requests SET status = $1, decided_at = now() WHERE id = $2", [approve ? 'aprobada' : 'rechazada', r.id]);
  if (approve && r.type === 'cancelacion') {
    await pool.query("UPDATE orders SET status='cancelado' WHERE id=$1", [r.order_id]);
  }
  if (approve && r.type === 'devolucion') {
    await pool.query("UPDATE orders SET status='devuelto' WHERE id=$1", [r.order_id]);
  }
  await pool.query(
    "INSERT INTO notifications (audience, type, title, body, order_id) VALUES ('worker', 'solicitud', $1, $2, $3)",
    [`Solicitud ${approve ? 'aprobada' : 'rechazada'}`, `Tu solicitud de ${r.type} del pedido #${r.order_id} fue ${approve ? 'aprobada' : 'rechazada'}`, r.order_id]
  );
  res.json({ ok: true });
}));

// ---------- notifications & 1-hour alerts ----------
app.get('/api/notifications/owner', A.requireOwner, asyncH(async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM notifications WHERE audience='owner' ORDER BY created_at DESC LIMIT 50");
  res.json({ notifications: rows });
}));

app.get('/api/notifications/worker', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  // 1-hour alerts, computed on read (one per order, deduped by type+order).
  const { rows } = await pool.query(
    `SELECT * FROM orders WHERE kind IN ('menudeo','arreglo') AND status NOT IN ('entregado','cancelado','devuelto')
     AND delivery_datetime IS NOT NULL AND delivery_datetime <= now() + interval '1 hour'
     AND delivery_datetime >= now() - interval '30 minutes'`
  );
  for (const o of rows) {
    await pool.query(
      `INSERT INTO notifications (audience, type, title, body, order_id)
       SELECT 'worker','entrega_1h', $1, $2, $3
       WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE audience='worker' AND type='entrega_1h' AND order_id=$3 AND created_at > now() - interval '2 hours')`,
      [`Entrega en menos de 1 hora — pedido #${o.id}`, `Ramo/arreglo para ${o.recipient_name || 'cliente'} a las ${o.delivery_datetime ? new Date(o.delivery_datetime).toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }) : ''}`, o.id]
    );
  }
  const list = await pool.query("SELECT * FROM notifications WHERE audience='worker' ORDER BY created_at DESC LIMIT 50");
  res.json({ notifications: list.rows });
}));

app.post('/api/notifications/:id/read', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  await pool.query('UPDATE notifications SET read = true WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ---------- conversations (immediate-delivery ramos) ----------
app.post('/api/conversations', A.requireClient, asyncH(async (req, res) => {
  if (isFloreria(req.client)) return res.status(403).json({ error: 'Las cuentas Tengo Florería no usan conversaciones' });
  const { message } = req.body || {};
  let { rows } = await pool.query(
    'SELECT * FROM conversations WHERE client_id = $1 AND open ORDER BY id DESC LIMIT 1', [req.client.id]
  );
  let conv = rows[0];
  if (!conv) {
    const ins = await pool.query('INSERT INTO conversations (client_id) VALUES ($1) RETURNING *', [req.client.id]);
    conv = ins.rows[0];
  }
  if (message) {
    await pool.query(
      "INSERT INTO messages (conversation_id, sender_kind, sender_name, body) VALUES ($1,'client',$2,$3)",
      [conv.id, req.client.name, message]
    );
    await pool.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [conv.id]);
  }
  res.json({ conversation: conv });
}));

app.get('/api/conversations/mine', A.requireClient, asyncH(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM conversations WHERE client_id = $1 ORDER BY updated_at DESC', [req.client.id]);
  for (const c of rows) {
    const m = await pool.query('SELECT * FROM messages WHERE conversation_id = $1 ORDER BY id', [c.id]);
    c.messages = m.rows;
  }
  res.json({ conversations: rows });
}));

app.get('/api/conversations/staff', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT conv.*, c.name AS client_name, c.phone AS client_phone
     FROM conversations conv JOIN clients c ON c.id = conv.client_id
     ORDER BY conv.open DESC, conv.updated_at DESC`
  );
  for (const cv of rows) {
    const m = await pool.query('SELECT * FROM messages WHERE conversation_id = $1 ORDER BY id', [cv.id]);
    cv.messages = m.rows;
  }
  res.json({ conversations: rows, me: { kind: req.staffKind, name: req.staffName } });
}));

app.post('/api/conversations/:id/reply', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const { message } = req.body || {};
  const { rows } = await pool.query('SELECT * FROM conversations WHERE id = $1', [req.params.id]);
  const conv = rows[0];
  if (!conv) return res.status(404).json({ error: 'Conversación no encontrada' });
  if (!conv.open) return res.status(400).json({ error: 'Conversación cerrada' });
  if (conv.attendant_kind && conv.attendant_name !== req.staffName) {
    return res.status(403).json({ error: `Esta conversación ya la atiende ${conv.attendant_name}` });
  }
  if (!conv.attendant_kind) {
    await pool.query(
      'UPDATE conversations SET attendant_kind = $1, attendant_name = $2, attendant_worker_id = $3 WHERE id = $4',
      [req.staffKind, req.staffName, req.worker ? req.worker.id : null, conv.id]
    );
  }
  await pool.query(
    'INSERT INTO messages (conversation_id, sender_kind, sender_name, body) VALUES ($1,$2,$3,$4)',
    [conv.id, req.staffKind, req.staffName, message]
  );
  await pool.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [conv.id]);
  res.json({ ok: true });
}));

app.post('/api/conversations/:id/close', A.requireWorkerOrOwner, asyncH(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM conversations WHERE id = $1', [req.params.id]);
  const conv = rows[0];
  if (!conv) return res.status(404).json({ error: 'Conversación no encontrada' });
  if (conv.attendant_kind && conv.attendant_name !== req.staffName && !req.owner) {
    return res.status(403).json({ error: 'Solo quien atiende la conversación (o el dueño) puede cerrarla' });
  }
  await pool.query('UPDATE conversations SET open = false WHERE id = $1', [conv.id]);
  res.json({ ok: true });
}));

app.post('/api/conversations/:id/message', A.requireClient, asyncH(async (req, res) => {
  const { message } = req.body || {};
  const { rows } = await pool.query('SELECT * FROM conversations WHERE id = $1 AND client_id = $2', [req.params.id, req.client.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Conversación no encontrada' });
  if (!rows[0].open) return res.status(400).json({ error: 'Conversación cerrada' });
  await pool.query(
    "INSERT INTO messages (conversation_id, sender_kind, sender_name, body) VALUES ($1,'client',$2,$3)",
    [req.params.id, req.client.name, message]
  );
  await pool.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ---------- error handler ----------
app.use((err, req, res, _next) => {
  console.error('[api]', err);
  res.status(500).json({ error: 'Error del servidor' });
});
