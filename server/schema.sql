-- VeMe Bodega Floral — PostgreSQL schema (PostgreSQL 18, Render)
-- Run automatically on server start (server/db.js). Safe to re-run: uses IF NOT EXISTS.
-- Data model mirrors the Muse artifact veme-bodega-floral (v19).

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Clients. shop_name set  => 'Tengo Florería' (mayoreo only).
-- shop_name empty         => ramo/menudeo client (ramos/arreglos only).
CREATE TABLE IF NOT EXISTS clients (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  shop_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS client_sessions (
  token TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

-- Staff (Personal panel). Created/deactivated/deleted by the owner.
CREATE TABLE IF NOT EXISTS workers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS worker_sessions (
  token TEXT PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

-- Owner session (Bodega panel, PIN-based). PIN hash lives in settings.owner_pin_hash.
CREATE TABLE IF NOT EXISTS owner_sessions (
  token TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

-- Catalog flowers. Prices NULL = owner has not set them yet.
CREATE TABLE IF NOT EXISTS flowers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  presentation TEXT NOT NULL DEFAULT '',
  unit_label TEXT NOT NULL DEFAULT 'paquete',
  mayoreo_price NUMERIC(12,2),
  menudeo_price NUMERIC(12,2),
  min_mayoreo_qty INTEGER NOT NULL DEFAULT 10,
  available_mayoreo BOOLEAN NOT NULL DEFAULT TRUE,
  available_menudeo BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  photo_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Gallery ramos, grouped by section (Ramos de rosas, Ramos de gerberas,
-- Ramos mixtos, Arreglos, Centros de mesa, Ramos XV años, Ramos p/ boda,
-- Arreglos de templo). Photos are re-uploaded by the owner in the new app;
-- the Muse artifact's photos do not carry over.
CREATE TABLE IF NOT EXISTS gallery_items (
  id SERIAL PRIMARY KEY,
  section TEXT NOT NULL,
  title TEXT NOT NULL,
  photo_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Orders. kind: mayoreo | menudeo | arreglo
-- status: nuevo | confirmado | en_preparacion | listo | entregado | cancelado | devuelto
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  kind TEXT NOT NULL CHECK (kind IN ('mayoreo','menudeo','arreglo')),
  status TEXT NOT NULL DEFAULT 'nuevo'
    CHECK (status IN ('nuevo','confirmado','en_preparacion','listo','entregado','cancelado','devuelto')),
  ramo_id TEXT,
  occasion TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  budget NUMERIC(12,2),
  delivery_date DATE,
  delivery_datetime TIMESTAMPTZ,
  delivery_address TEXT NOT NULL DEFAULT '',
  recipient_name TEXT NOT NULL DEFAULT '',
  requester_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  taken_by TEXT,
  taken_at TIMESTAMPTZ,
  delivered_by TEXT,
  delivered_at TIMESTAMPTZ,
  note_sent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  flower_id INTEGER REFERENCES flowers(id),
  label TEXT NOT NULL,
  qty NUMERIC(12,2) NOT NULL,
  unit_label TEXT NOT NULL DEFAULT 'paquete'
);

-- Reference photos attached by menudeo clients (data URLs, max 3 per order).
CREATE TABLE IF NOT EXISTS order_photos (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  mime_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Priced nota (owner builds it; send=true makes it visible to the client).
CREATE TABLE IF NOT EXISTS note_lines (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  qty NUMERIC(12,2) NOT NULL,
  unit_price NUMERIC(12,2) NOT NULL
);

-- Owner's own extra flowers on the purchase list (shown as 'VeMe' in Repartición).
CREATE TABLE IF NOT EXISTS owner_purchase_items (
  id SERIAL PRIMARY KEY,
  flower_name TEXT NOT NULL,
  qty NUMERIC(12,2) NOT NULL,
  unit_label TEXT NOT NULL DEFAULT 'paquete',
  handed_out BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Repartición check-off per order portion.
CREATE TABLE IF NOT EXISTS distribution_marks (
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  flower_key TEXT NOT NULL,
  handed_out BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (order_id, flower_key)
);

-- Worker authorization requests (cancelación / devolución).
CREATE TABLE IF NOT EXISTS authorization_requests (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  worker_id INTEGER REFERENCES workers(id),
  worker_name TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK (type IN ('cancelacion','devolucion')),
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','aprobada','rechazada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);

-- Notifications (owner avisos + worker 1-hour delivery alerts).
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  audience TEXT NOT NULL CHECK (audience IN ('owner','worker')),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Immediate-delivery conversations (menudeo clients <-> socios).
-- attendant_kind: 'worker' | 'owner'; first responder wins.
CREATE TABLE IF NOT EXISTS conversations (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  attendant_kind TEXT,
  attendant_name TEXT,
  attendant_worker_id INTEGER REFERENCES workers(id),
  open BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_kind TEXT NOT NULL CHECK (sender_kind IN ('client','worker','owner')),
  sender_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_client ON orders(client_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_note_lines_order ON note_lines(order_id);
CREATE INDEX IF NOT EXISTS idx_notifications_audience ON notifications(audience, read);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);

-- Seed catalog (matches the original app: Margarita and Girasol, no prices yet).
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order)
SELECT 'Margarita', 'Manojo fresco', 'manojo', NULL, NULL, 1
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Margarita');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order)
SELECT 'Girasol', 'Tallo grande, recién cortado', 'paquete', NULL, NULL, 2
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Girasol');
-- Keep the original presentations even if the first seed ran with empty ones.
UPDATE flowers SET presentation = 'Manojo fresco', unit_label = 'manojo' WHERE name = 'Margarita' AND presentation = '';
UPDATE flowers SET presentation = 'Tallo grande, recién cortado', unit_label = 'paquete' WHERE name = 'Girasol' AND presentation = '';

-- Seed gallery sections with the original counts (18 ramos total).
-- Photos are NOT bundled: the original ramo photos (ramo-01..13, centro-01..05)
-- live in the Muse artifact and must be re-uploaded by the owner; until then
-- the sections show the honest "Fotos muy pronto" / "Sin foto aún" state.
-- Titles are placeholders; the owner renames them when uploading the photos.
INSERT INTO gallery_items (section, title, photo_url, sort_order)
SELECT v.section, v.title, '', v.ord
FROM (VALUES
  ('Ramos de rosas','Ramo de rosas 1',1),('Ramos de rosas','Ramo de rosas 2',2),
  ('Ramos de rosas','Ramo de rosas 3',3),('Ramos de rosas','Ramo de rosas 4',4),
  ('Ramos de rosas','Ramo de rosas 5',5),
  ('Ramos de gerberas','Ramo de gerberas 1',1),('Ramos de gerberas','Ramo de gerberas 2',2),
  ('Ramos de gerberas','Ramo de gerberas 3',3),('Ramos de gerberas','Ramo de gerberas 4',4),
  ('Ramos mixtos','Ramo mixto 1',1),('Ramos mixtos','Ramo mixto 2',2),
  ('Ramos mixtos','Ramo mixto 3',3),('Ramos mixtos','Ramo mixto 4',4),
  ('Centros de mesa','Centro de mesa 1',1),('Centros de mesa','Centro de mesa 2',2),
  ('Centros de mesa','Centro de mesa 3',3),('Centros de mesa','Centro de mesa 4',4),
  ('Centros de mesa','Centro de mesa 5',5)
) AS v(section, title, ord)
WHERE NOT EXISTS (SELECT 1 FROM gallery_items WHERE section = v.section AND title = v.title);
