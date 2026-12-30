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

-- Catálogo de mayoreo (Tengo Florería): aliases para sugerencias
-- ("margarita morada" → Anat, "manzanilla" → Santamaría, "leticia" → Estatice)
-- y show_in_catalog para ocultar flores del catálogo (Margarita, Girasol genérico).
ALTER TABLE flowers ADD COLUMN IF NOT EXISTS aliases TEXT NOT NULL DEFAULT '';
ALTER TABLE flowers ADD COLUMN IF NOT EXISTS show_in_catalog BOOLEAN NOT NULL DEFAULT TRUE;

-- Gallery ramos, grouped by section (Ramos de rosas, Ramos de gerberas,
-- Ramos mixtos, Arreglos, Centros de mesa, Ramos XV años, Ramos p/ boda,
-- Arreglos de templo). Photos are the owner's real photos, bundled in
-- public/gallery/ (copied from the original Muse app).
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
-- channel: '' = pedido de la página web; 'Messenger' | 'WhatsApp' | 'Tienda' | 'Otro'
--   = pedido manual registrado por el dueño en Bodega (llega fuera de la página).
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

-- Canal de origen del pedido (solo pedidos manuales lo llevan).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT '';

-- Teléfono del cliente para pedidos manuales (los pedidos de la página usan
-- el teléfono de la cuenta del cliente). Sirve para el botón de WhatsApp.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_phone TEXT NOT NULL DEFAULT '';

-- Quién registró el pedido manual: 'VeMe (dueño)' o el nombre del personal.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS registered_by TEXT NOT NULL DEFAULT '';

-- ¿La hora de entrega de este pedido ya está en hora de la Ciudad de México?
-- Las filas nuevas se insertan con TRUE (ver server/app.js).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_tz_fixed BOOLEAN NOT NULL DEFAULT FALSE;

-- Migración de zona horaria (2026-12-05): delivery_datetime se guardaba
-- interpretando la hora que escribe el usuario (hora de la Ciudad de México)
-- como si fuera UTC, porque el servidor de Render corre en UTC. Todas las
-- horas quedaron guardadas 6 horas antes de lo que el usuario puso
-- (las 18:00 se veían como las 12:00). Se suman 6 horas solo a las filas
-- aún no corregidas; la bandera evita que se aplique dos veces. Es seguro
-- ejecutarla en cada arranque: después de la primera vez ya no cambia nada.
-- Solo toca delivery_datetime: delivered_at / created_at son instantes
-- reales y están correctos.
-- (México abolió el horario de verano en 2022: la Ciudad de México es
-- UTC-6 todo el año, así que +6 horas es exacto para todas las filas.)
UPDATE orders SET delivery_datetime = delivery_datetime + interval '6 hours', delivery_tz_fixed = TRUE
WHERE delivery_datetime IS NOT NULL AND NOT delivery_tz_fixed;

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

-- Catálogo de mayoreo (Tengo Florería): fotos que mandó el dueño, en orden
-- alfabético. Sin precios: la bodega los pone en la nota. Anat se sugiere
-- cuando escriben "margarita morada"; Santamaría cuando escriben
-- "manzanilla"; Estatice cuando escriben "leticia".
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Anat', '', 'paquete', NULL, NULL, 1, '/gallery/anat.jpg', 'margarita morada'
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Anat');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Astromelia', '', 'paquete', NULL, NULL, 2, '/gallery/astromelia.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Astromelia');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Chena', '', 'paquete', NULL, NULL, 3, '/gallery/chena.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Chena');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Clavel rosa', '', 'paquete', NULL, NULL, 4, '/gallery/clavel-rosa.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Clavel rosa');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Codorniz', '', 'paquete', NULL, NULL, 5, '/gallery/codorniz.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Codorniz');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Estatice', '', 'paquete', NULL, NULL, 6, '/gallery/estatice.jpg', 'leticia'
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Estatice');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Gerbera surtida', '', 'paquete', NULL, NULL, 7, '/gallery/gerbera-surtida.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Gerbera surtida');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Girasol full sun', '', 'paquete', NULL, NULL, 8, '/gallery/girasol-full-sun.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Girasol full sun');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Girasol Vicent', '', 'paquete', NULL, NULL, 9, '/gallery/girasol-vicent.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Girasol Vicent');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Gypsophila', '', 'paquete', NULL, NULL, 10, '/gallery/gypsophila.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Gypsophila');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Licianthus lila', '', 'paquete', NULL, NULL, 11, '/gallery/licianthus-lila.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Licianthus lila');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Licianthus picote morado', '', 'paquete', NULL, NULL, 12, '/gallery/licianthus-picote-morado.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Licianthus picote morado');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Licianthus picote rosa', '', 'paquete', NULL, NULL, 13, '/gallery/licianthus-picote-rosa.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Licianthus picote rosa');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Licianthus verde', '', 'paquete', NULL, NULL, 14, '/gallery/licianthus-verde.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Licianthus verde');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Maximoto', '', 'paquete', NULL, NULL, 15, '/gallery/maximoto.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Maximoto');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Mini gerbera rosita', '', 'docena', NULL, NULL, 16, '/gallery/mini-gerbera-rosita.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Mini gerbera rosita');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Mini rosa rosita', '', 'paquete', NULL, NULL, 17, '/gallery/mini-rosa-rosita.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Mini rosa rosita');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Moneda', '', 'paquete', NULL, NULL, 18, '/gallery/moneda.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Moneda');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Perritos blancos', '', 'paquete', NULL, NULL, 19, '/gallery/perritos-blancos.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Perritos blancos');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Rado', '', 'paquete', NULL, NULL, 20, '/gallery/rado.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Rado');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Rosa inglesa rosa', '', 'paquete', NULL, NULL, 21, '/gallery/rosa-inglesa-rosa.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Rosa inglesa rosa');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Rosa roja grande', '', 'paquete', NULL, NULL, 22, '/gallery/rosa-roja-grande.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Rosa roja grande');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Rosas blancas grandes', '', 'paquete', NULL, NULL, 23, '/gallery/rosas-blancas-grandes.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Rosas blancas grandes');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Rosas rojas chicas', '', 'paquete', NULL, NULL, 24, '/gallery/rosas-rojas-chicas.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Rosas rojas chicas');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Santamaría', '', 'paquete', NULL, NULL, 25, '/gallery/santa-maria.jpg', 'manzanilla'
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Santamaría');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Solidago', '', 'paquete', NULL, NULL, 26, '/gallery/solidago.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Solidago');

-- Flores agregadas al catálogo el 2026-12-12 (fotos de Valentin).
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Clavel blanco', '', 'paquete', NULL, NULL, 27, '/gallery/clavel-blanco.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Clavel blanco');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Clavel rojo', '', 'paquete', NULL, NULL, 28, '/gallery/clavel-rojo.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Clavel rojo');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Cristal', '', 'paquete', NULL, NULL, 29, '/gallery/cristal.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Cristal');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Maicera', '', 'paquete', NULL, NULL, 30, '/gallery/maicera.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Maicera');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Mini rosa inglesa rosita', '', 'paquete', NULL, NULL, 31, '/gallery/mini-rosa-inglesa-rosita.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Mini rosa inglesa rosita');
INSERT INTO flowers (name, presentation, unit_label, mayoreo_price, menudeo_price, sort_order, photo_url, aliases)
SELECT 'Watsap', '', 'paquete', NULL, NULL, 32, '/gallery/watsap.jpg', ''
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE name = 'Watsap');

-- Seed gallery with the real photos from the original Muse app
-- (ramo-01..13, centro-01..05, in public/gallery/). Titles match the
-- original gallery exactly. UPDATEs run FIRST so the live database's
-- placeholder rows (photo_url = '') are fixed in place; the INSERT then
-- only adds rows on a fresh database (WHERE NOT EXISTS on section+title).
UPDATE gallery_items SET title = 'Ramo de rosas rosas', photo_url = '/gallery/ramo-04.jpg'
  WHERE section = 'Ramos de rosas' AND sort_order = 1 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de rosas y lirio', photo_url = '/gallery/ramo-05.jpg'
  WHERE section = 'Ramos de rosas' AND sort_order = 2 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de rosas azules y blancas', photo_url = '/gallery/ramo-06.jpg'
  WHERE section = 'Ramos de rosas' AND sort_order = 3 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de rosas rojas', photo_url = '/gallery/ramo-09.jpg'
  WHERE section = 'Ramos de rosas' AND sort_order = 4 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de rosas rojas y lirio blanco', photo_url = '/gallery/ramo-10.jpg'
  WHERE section = 'Ramos de rosas' AND sort_order = 5 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de gerberas rosas', photo_url = '/gallery/ramo-03.jpg'
  WHERE section = 'Ramos de gerberas' AND sort_order = 1 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de gerberas multicolor en papel rosa', photo_url = '/gallery/ramo-11.jpg'
  WHERE section = 'Ramos de gerberas' AND sort_order = 2 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de gerberas multicolor en papel lila', photo_url = '/gallery/ramo-12.jpg'
  WHERE section = 'Ramos de gerberas' AND sort_order = 3 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de gerberas en papel rosa', photo_url = '/gallery/ramo-13.jpg'
  WHERE section = 'Ramos de gerberas' AND sort_order = 4 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de girasoles', photo_url = '/gallery/ramo-01.jpg'
  WHERE section = 'Ramos mixtos' AND sort_order = 1 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de girasoles y rosas rojas', photo_url = '/gallery/ramo-02.jpg'
  WHERE section = 'Ramos mixtos' AND sort_order = 2 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo mixto en tonos rosas', photo_url = '/gallery/ramo-07.jpg'
  WHERE section = 'Ramos mixtos' AND sort_order = 3 AND photo_url = '';
UPDATE gallery_items SET title = 'Ramo de felicitación multicolor', photo_url = '/gallery/ramo-08.jpg'
  WHERE section = 'Ramos mixtos' AND sort_order = 4 AND photo_url = '';
UPDATE gallery_items SET title = 'Centro de mesa alto blanco', photo_url = '/gallery/centro-01.jpg'
  WHERE section = 'Centros de mesa' AND sort_order = 1 AND photo_url = '';
UPDATE gallery_items SET title = 'Centro de mesa alargado blanco', photo_url = '/gallery/centro-02.jpg'
  WHERE section = 'Centros de mesa' AND sort_order = 2 AND photo_url = '';
UPDATE gallery_items SET title = 'Centro de mesa en florero plateado', photo_url = '/gallery/centro-03.jpg'
  WHERE section = 'Centros de mesa' AND sort_order = 3 AND photo_url = '';
UPDATE gallery_items SET title = 'Centro de mesa en canasta de mimbre', photo_url = '/gallery/centro-04.jpg'
  WHERE section = 'Centros de mesa' AND sort_order = 4 AND photo_url = '';
UPDATE gallery_items SET title = 'Centro de mesa blanco con gerbera', photo_url = '/gallery/centro-05.jpg'
  WHERE section = 'Centros de mesa' AND sort_order = 5 AND photo_url = '';
INSERT INTO gallery_items (section, title, photo_url, sort_order)
SELECT v.section, v.title, v.photo, v.ord
FROM (VALUES
  ('Ramos de rosas','Ramo de rosas rosas','/gallery/ramo-04.jpg',1),
  ('Ramos de rosas','Ramo de rosas y lirio','/gallery/ramo-05.jpg',2),
  ('Ramos de rosas','Ramo de rosas azules y blancas','/gallery/ramo-06.jpg',3),
  ('Ramos de rosas','Ramo de rosas rojas','/gallery/ramo-09.jpg',4),
  ('Ramos de rosas','Ramo de rosas rojas y lirio blanco','/gallery/ramo-10.jpg',5),
  ('Ramos de rosas','Ramo de rosas rojas y rosas','/gallery/rosa-01.jpg',6),
  ('Ramos de rosas','Ramo de rosas rojas en papel rojo','/gallery/rosa-02.jpg',7),
  ('Ramos de girasoles','Ramo de girasoles en papel blanco','/gallery/girasol-01.jpg',1),
  ('Ramos de girasoles','Ramo de girasoles en papel negro','/gallery/girasol-02.jpg',2),
  ('Ramos de gerberas','Ramo de gerberas rosas','/gallery/ramo-03.jpg',1),
  ('Ramos de gerberas','Ramo de gerberas multicolor en papel rosa','/gallery/ramo-11.jpg',2),
  ('Ramos de gerberas','Ramo de gerberas multicolor en papel lila','/gallery/ramo-12.jpg',3),
  ('Ramos de gerberas','Ramo de gerberas en papel rosa','/gallery/ramo-13.jpg',4),
  ('Ramos de gerberas','Ramo de gerberas multicolor en papel verde','/gallery/gerbera-01.jpg',5),
  ('Ramos mixtos','Ramo de girasoles','/gallery/ramo-01.jpg',1),
  ('Ramos mixtos','Ramo de girasoles y rosas rojas','/gallery/ramo-02.jpg',2),
  ('Ramos mixtos','Ramo mixto en tonos rosas','/gallery/ramo-07.jpg',3),
  ('Ramos mixtos','Ramo de felicitación multicolor','/gallery/ramo-08.jpg',4),
  ('Centros de mesa','Centro de mesa alto blanco','/gallery/centro-01.jpg',1),
  ('Centros de mesa','Centro de mesa alargado blanco','/gallery/centro-02.jpg',2),
  ('Centros de mesa','Centro de mesa en florero plateado','/gallery/centro-03.jpg',3),
  ('Centros de mesa','Centro de mesa en canasta de mimbre','/gallery/centro-04.jpg',4),
  ('Centros de mesa','Centro de mesa blanco con gerbera','/gallery/centro-05.jpg',5)
) AS v(section, title, photo, ord)
WHERE NOT EXISTS (SELECT 1 FROM gallery_items WHERE section = v.section AND title = v.title);

-- Catalog flowers use the owner's own photos, as in the original app.
-- La foto margaritas.jpg ES Santamaría, no Margarita: quitarle esa foto a Margarita.
UPDATE flowers SET photo_url = '' WHERE name = 'Margarita' AND photo_url = '/gallery/margaritas.jpg';
-- Margarita y el Girasol genérico no salen en el catálogo de mayoreo
-- (quedan Girasol full sun y Girasol Vicent, las que mandó el dueño).
UPDATE flowers SET show_in_catalog = FALSE WHERE name IN ('Margarita', 'Girasol');
UPDATE flowers SET photo_url = '/gallery/girasoles.jpg' WHERE name = 'Girasol' AND (photo_url IS NULL OR photo_url = '');

-- Membresías VeMe: registro dentro de la app, pago por la app.
CREATE TABLE IF NOT EXISTS memberships (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL CHECK (plan IN ('plus','premium','exclusivo')),
  price NUMERIC(12,2) NOT NULL,
  discount_pct INTEGER NOT NULL DEFAULT 10,
  status TEXT NOT NULL DEFAULT 'pendiente_pago'
    CHECK (status IN ('pendiente_pago','activa','pausada','cancelada')),
  payment_ref TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS client_id INTEGER REFERENCES clients(id);

-- Catálogo semanal de membresías: ramos disponibles que el miembro escoge.
CREATE TABLE IF NOT EXISTS membership_catalog (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  photo_url TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS membership_choices (
  id SERIAL PRIMARY KEY,
  membership_id INTEGER REFERENCES memberships(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  catalog_id INTEGER NOT NULL REFERENCES membership_catalog(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
