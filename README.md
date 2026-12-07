# VeMe Bodega Floral — standalone app for Render

Rebuild of the VeMe Bodega Floral web app (originally a Muse fullstack artifact,
slug `veme-bodega-floral`, v19) as a standalone app that runs on Render with
its own PostgreSQL database and the domain **vemebodegafloral.com**.

## What already exists (do not redo)

- Domain: **vemebodegafloral.com** — bought 2026-12-04 on Namecheap
  (order 221377674, $6.68 USD first year, renewal $19.98/year).
- Database: **veme-bodega-floral-db** — Render PostgreSQL 18, Oregon,
  0.1 CPU / 256 MB RAM, 1 GB storage, $6.30/month. Empty (no tables yet —
  this app creates them on first start).
- Render account: josevalentinmartinezpadilla@gmail.com (verified, signed in).
- Web Service: **not created yet** — Render requires source code (Git repo or
  image). This repo is that source code.

## Architecture (kept simple and close to the original)

| Piece | Choice | Why |
|---|---|---|
| Language | Node.js 20+ | Same language as the original; Render's `node` environment, no build step |
| Server | Express 4 | Small, boring, well-known |
| Database | PostgreSQL via `pg` | The Render database already exists; no ORM to learn or debug |
| Passwords | `bcryptjs` | Client/worker passwords + owner PIN are hashed, never stored in plain text |
| Sessions | Opaque random tokens in DB tables | Same model as the original app; no JWT secrets to manage |
| Frontend | Vanilla JS + one CSS file, served by the same process | No build step, no bundler, nothing to break on deploy |
| Hosting | Render Web Service, Starter $7/month | + $6.30/month database = **$13.30/month total** |

No build command beyond `npm install`. Start command: `npm start`
(`node server/index.js`). Health check: `GET /api/health`.

## Repo layout

```
render.yaml          Render Blueprint (Web Service only — see below)
package.json         express, pg, bcryptjs
.env.example         env vars for local dev
server/
  index.js           entry: serves API + static frontend, boots schema
  app.js             all API routes (clients, owner, workers, orders, …)
  db.js              pg pool + schema bootstrap
  auth.js            password hashing, session tokens, role guards
  schema.sql         full data model (runs on every start, idempotent)
public/
  index.html         tabs: Menudeo, Ramos, Tengo Florería, Mis pedidos, Bodega, Personal
  styles.css         pastel pink + pastel yellow, headline "Flores frescas de la mejor calidad"
  app.js             frontend logic (no framework)
```

## Data model (server/schema.sql)

`settings` (owner PIN hash) · `clients` (`shop_name` set = Tengo Florería,
mayoreo only; empty = ramo/menudeo client) · `client_sessions` ·
`workers` + `worker_sessions` · `owner_sessions` · `flowers` (prices NULL =
owner hasn't set them) · `gallery_items` (8 sections) · `orders`
(mayoreo/menudeo/arreglo; nuevo → confirmado → en_preparacion → listo →
entregado / cancelado / devuelto) · `order_items` · `order_photos`
(reference photos, max 3) · `note_lines` (priced nota) ·
`owner_purchase_items` (VeMe's own flowers) · `distribution_marks` ·
`authorization_requests` · `notifications` (owner avisos + 1-hour delivery
alerts, computed on read) · `conversations` + `messages` (first responder
wins, only the attendant can reply).

## Features ported from the original app

- Catalog with mayoreo/menudeo prices (owner sets them in Bodega → Catálogo).
- Client register/login by phone + password; **account separation enforced
  server-side** (Florería accounts only mayoreo; ramo accounts only
  ramos/arreglos/menudeo).
- Menudeo orders with the **3-hour rule**; mayoreo manual list (flower,
  quantity, unit: paquete/manojo/docena/caja/ramo/tallo).
- Owner Bodega panel behind a **PIN created on first use**: Pedidos split
  Mayoreo / Menudeo, priced nota (save + send to client), Lista de compra
  (with the owner's own VeMe flowers), Repartición (check-off per portion),
  Catálogo, Equipo (add/deactivate/**delete** workers — deleted names stay
  in order history), Historial (delivered orders with date + who delivered),
  Solicitudes (approve/reject cancelación/devolución).
- Personal (staff) panel: worker login, day schedule ordered by delivery
  time, select a ramo before delivering (only the selector can deliver it),
  **delayed-order block** (a worker with an overdue order can't take another
  until it's delivered or cancelled with authorization), 1-hour delivery
  alerts, authorization requests, conversations.
- Conversations for immediate-delivery ramos: first responder becomes the
  attendant and is shown to the client; nobody else can reply.
- Gallery by section (Ramos de rosas, Ramos de gerberas, Ramos mixtos,
  Arreglos, Centros de mesa, Ramos XV años, Ramos p/ boda, Arreglos de
  templo) with "Enviar mensaje para cotizar" per ramo.
- Notes with final prices, visible in Mis pedidos, with **Imprimir nota**
  (print stylesheet prints only the note).
- Contact everywhere: Facebook "VeMe Bodega Floral", WhatsApp 2296463787,
  hours Lun–Sáb 8:00–20:00, Dom 8:00–12:00. "Envíos con costo adicional"
  in Menudeo. Truck + motorcycle animations.
- Recommendations text: care tips for menudeo; "revisa que tu pedido esté
  completo" + phone for mayoreo.

## Data migration

The current production data in the Muse artifact is tiny: **4 clients,
2 flowers (Margarita, Girasol — no prices), 4 orders, 10 order items**.
Starting empty is acceptable and is the default: the schema seeds only
Margarita and Girasol with no prices, exactly like the original seed.
If Valentin wants the 4 orders / 4 clients carried over, export them from
the Muse artifact first and re-enter them (or ask for a one-off import
script) — the clients' passwords cannot be exported, so they would need
to set a new password on first login.

## Exact next steps to deploy

1. **Create a GitHub repo** (e.g. `veme-bodega-floral`) and push this folder:
   `git init && git add . && git commit -m "VeMe Bodega Floral for Render"`,
   then add the GitHub remote and `git push -u origin main`.
   (Nothing has been pushed anywhere by this scaffold.)
2. **Render → New → Web Service → Build and deploy from a Git repository**,
   pick the repo. Or apply the Blueprint: Render dashboard → New → Blueprint
   Instance, point at the repo (uses `render.yaml`: Starter $7/month).
   > The Blueprint defines only the Web Service: a Blueprint cannot attach
   > the database that already exists.
3. **Set the environment variable** in the Web Service → Environment tab:
   `DATABASE_URL` = the **Internal Database URL** of
   `veme-bodega-floral-db` (Render dashboard → the database → Info).
   The app creates all tables on first start. `NODE_ENV=production` is set
   by the Blueprint.
4. Wait for the deploy to go green, open the `*.onrender.com` URL, check
   `/api/health` returns `{"ok":true}`, create the owner PIN, set catalog
   prices, and place a test order.
5. **Point the domain at Render**: Namecheap → Domain List →
   vemebodegafloral.com → Advanced DNS (or Render's Custom Domain flow,
   which gives the exact records): add the A/CNAME records Render shows,
   then in the Web Service → Settings → Custom Domains add
   `vemebodegafloral.com` (and `www.vemebodegafloral.com`). Render issues
   the HTTPS certificate automatically. DNS can take minutes to hours.
6. **Gallery photos — done**: the 18 ramo photos plus `girasoles.jpg`, `margaritas.jpg` and `logo.jpg` were copied from the original Muse app into `public/gallery/` (compressed to max 1200px, ~3.4 MB total) and `server/schema.sql` seeds them with their real titles. On deploy, the schema UPDATEs fix the live database's placeholder rows in place.

## Decisions Valentin still needs to make

- **Gallery photos**: restored from the original app (Dec 2026, see below) — no action needed unless he wants new photos added.
- **Prices**: set real mayoreo/menudeo prices in Bodega → Catálogo (the
  catalog starts price-less, as before).
- **Owner PIN**: he creates it on first login to Bodega (4+ digits).
- **Staff accounts**: he creates them in Bodega → Equipo.
- **Old orders/clients**: start empty (default) or import the 4 orders?

## Remaining work (not done in this pass)

- **Live-DB testing**: the server boots and `/api/health` answers, the SQL
  schema was validated with an in-memory Postgres emulator and the seed bug
  it caught was fixed — but no real PostgreSQL was available in this
  sandbox, so the full flow (register → order → nota → deliver) has NOT
  been run against the real Render database. First deploy must be tested
  end-to-end before telling clients to use it.
- **Gallery photo upload**: no upload endpoint yet — gallery items take a
  photo URL. Adding direct uploads needs file storage (Render disk or an
  external store).
- **Facebook page URL**: the contact still shows "VeMe Bodega Floral" as
  text, no link — same open question as in the original app.
- **Menudeo cart**: the original app had its cart removed at Valentin's
  request; this rebuild has no cart either (order form only).
- **Notifications while the page is closed**: the 1-hour alerts are computed
  when the Personal panel is open (as in the original); there is no push
  notification service.
- **Backups**: Render's basic Postgres has no automated backups on the $6
  plan — consider a manual export routine before the shop depends on it.
- **Muse artifact stays live** until the Render deploy is verified; do not
  delete it or tell clients to switch until the new URL works end to end.

## Port from the Muse artifact (Dec 2026)

The frontend (`public/index.html`, `public/styles.css`, `public/app.js`) was ported to match the original Muse fullstack artifact `veme-bodega-floral` (v19) in look and behavior: pastel pink / pastel yellow palette, Playfair Display headline "Flores frescas de la mejor calidad", sticky header with the 5 tabs (Menudeo, Tengo Florería, Mis pedidos, Personal, Bodega), garden flowers (bloom on scroll, spin, sway), gallery of 8 sections, arreglo form with the 3-hour rule and pago anticipado notice, entrega inmediata first-responder chat, 6 care-tip cards, animated truck banner with the motto strip, animated delivery motorcycle with "Envíos con costo adicional", owner PIN panel with 8 sub-tabs (Pedidos, Historial, Solicitudes, Conversaciones, Repartición, Lista de compra, Catálogo y precios, Equipo), Personal panel with claim-before-deliver and delayed-order block, print-nota, and contact cards (Facebook VeMe Bodega Floral, WhatsApp 2296463787).

Differences that remain, by design or because the source photos are not in this repo:

- **No public Menudeo catalog.** The original had no visible price catalog on Menudeo either; catalog data only appears as datalist suggestions in the Florería form and in Bodega → Catálogo y precios. Prices are never shown to clients.
- **Gallery photos restored (Dec 2026).** The original's 18 ramo photos (ramo-01–13, centro-01–05) plus the hero `girasoles.jpg`, `margaritas.jpg`, and `logo.jpg` were copied from the Muse artifact into `public/gallery/` (max 1200px, JPEG quality 82, 10.2 MB → 3.4 MB total) with their real section titles. `server/schema.sql` seeds them and UPDATEs the live database's placeholder rows in place on next deploy. The hero banner is the real girasoles photo with the real VeMe logo, as in the original. The truck and motorcycle banners stay drawn SVG, as ported.
- **Gallery photo upload is not built yet.** Gallery items take a `photo_url`; there is no upload endpoint for ramo photos yet.
- **Navegación para clientes (Dec 2026).** El menú superior solo muestra Menudeo y Tengo Florería; "Mis pedidos" aparece solo cuando un cliente inicia sesión y desaparece al cerrar sesión. Personal y Bodega no tienen botón, enlace ni rastro visible en la página: solo se abren con la URL directa `vemebodegafloral.com/#personal` y `vemebodegafloral.com/#bodega` (hash routing en `public/app.js`, con sus login/PIN de siempre). Los paneles siguen funcionando igual; solo cambió su punto de entrada.
- **Pedidos manuales (Dec 2026).** El dueño (Bodega → Pedidos) y el personal (panel Personal) pueden registrar pedidos que llegan fuera de la página (Messenger, WhatsApp, tienda): `POST /api/orders/manual` (dueño) y `POST /api/orders/manual-staff` (personal, con sesión de Personal). Ambos crean un pedido normal con su nota de precios, visible en Pedidos, Lista de compra y Repartición mientras está activo y en Historial al entregarse. La columna `orders.registered_by` guarda quién lo registró ('VeMe (dueño)' o el nombre del personal) y se muestra en Pedidos e Historial; cuando el personal registra uno, el dueño recibe una notificación en Bodega.
- **Pedidos manuales de mayoreo (Dec 2026, sin desplegar aún).** En la misma zona de pedidos manuales (dueño y personal) hay solo un botón **"Agregar pedido para mayoreo"** que muestra el formulario (el de menudeo queda como está y no hay un segundo formulario siempre visible). El formulario pide cliente/florería, canal, renglones de flores (nombre, cantidad, unidad — igual que el formulario de mayoreo de los clientes), fecha de entrega, estado y notas; sin hora (mayoreo es solo fecha). Endpoints nuevos: `POST /api/orders/manual-mayoreo` (dueño) y `POST /api/orders/manual-mayoreo-staff` (personal, con notificación al dueño), apoyados en `insertManualMayoreoOrder()` en `server/app.js` (la búsqueda de la fila "Cliente externo" se extrajo al helper compartido `getExternalClientId()`, que ahora usa también el manual de menudeo). Cada renglón crea una fila en `order_items` sin nota de precios ("Por confirmar"); el pedido aparece en la sección "Mayoreo · Tengo Florería" de Bodega → Pedidos y en el panel Personal con el chip "Manual mayoreo · <canal>" y "Registrado por: <nombre>", y al entregarse pasa a Historial. Las reglas de días de semana (bloqueo de miércoles, entrega jueves) NO se aplican a estos pedidos manuales: solo rigen para clientes que piden solos. Verificado con harness en `/tmp/veme-harness/test-manual-mayoreo.js` (pg-mem, fecha congelada en miércoles 2026-12-09): 38/38 — creación por dueño y staff, renglones con precio por confirmar, lista de mayoreo, Lista de compra, Historial, validación, y control de que el mayoreo de cliente en miércoles sí se rechaza. (Límite del harness: pg-mem no soporta la expresión preexistente `AT TIME ZONE` del manual de menudeo, así que ese camino se verificó hasta el INSERT; en el Postgres real de Render funciona y está verificado en vivo desde el 2026-12-05.)
- **Pedidos menudeo por hora y hora en pedidos manuales (Dec 2026).** En Bodega → Pedidos (sección Menudeo y arreglos) y en el panel Personal, los pedidos menudeo se ordenan por fecha y hora de entrega y se agrupan por día y dentro de cada día por hora (encabezado "⏰ 10:00"; sin hora → "Sin hora"), con la hora también como chip ⏰ en cada tarjeta. El formulario "Registrar pedido manual" (dueño y personal) tiene un campo opcional "Hora de entrega" (`mo-time` / `smo-time`); la hora se guarda en la columna existente `orders.delivery_datetime` (mismo mecanismo que el formulario de ramos del cliente, sin columna nueva) y se muestra en la tarjeta del pedido, en Historial y en la nota impresa (`notaText` incluye la línea "Entrega: …" cuando hay fecha/hora). Mayoreo no cambia; no se toca el flujo entregado → Historial, el bloqueo por pedido atrasado ni el claim-before-deliver.
- **Cambiar estatus de pedidos manuales y reabrir desde Historial (Dec 2026).** Los pedidos manuales cambian de estatus igual que cualquier pedido menudeo (Bodega: selector + "Cambiar estatus" → `PATCH /api/orders/:id/status`; Personal: botones Confirmado / En preparación / Listo / Entregado → `POST /api/orders/:id/worker-status`). `setStatus` ahora avisa con un mensaje si el cambio no se pudo guardar (antes fallaba en silencio). En Historial cada tarjeta entregada tiene su propio selector + "Cambiar estatus", así un pedido marcado entregado por error (manual o no) se puede devolver a un estatus activo y vuelve a Pedidos; al reabrir, `PATCH /api/orders/:id/status` limpia `delivered_at` / `delivered_by` para no dejar una entrega vieja pegada.
- **Cancelar sí saca el pedido de Pedidos; Historial incluye cancelados; caché (Dec 2026).** Causa real de "al cancelar no lo cancela": `GET /api/orders` solo excluía `status <> 'entregado'`, así que un pedido cancelado se quedaba en Pedidos para siempre (el PATCH sí guardaba `cancelado`). Ahora Pedidos excluye `entregado`, `cancelado` y `devuelto` (igual que el panel Personal) y `GET /api/orders/delivered` devuelve los tres estatus, así los cancelados se ven en Historial (con su estatus, no como entregados) y se pueden reabrir desde ahí. El render de Pedidos es defensivo: cada tarjeta se pinta dentro de un try/catch (un pedido con datos raros muestra una tarjeta de error y no rompe el panel) y las listas se arman antes de pintar, para que el formulario "Registrar pedido manual" aparezca siempre. Además `server/index.js` sirve JS/CSS/HTML con `Cache-Control: no-cache` para que el iPhone del dueño no se quede con una versión vieja de `app.js` en caché (eso explicaba que no le apareciera el campo "Hora de entrega" tras desplegar): hay que cerrar la pestaña y volver a abrir vemebodegafloral.com/#bodega para tomar la versión nueva.
- **Reglas de mayoreo por día de semana (Dec 2026).** Solo para pedidos mayoreo de clientes (menudeo no cambia; los pedidos manuales de dueño/personal tampoco se bloquean). Todo se calcula en hora de la Ciudad de México (`America/Mexico_City`, `mayoreoInfoFor()` en `server/app.js`; `GET /api/mayoreo-info` público para que el navegador muestre el aviso del día sin depender de su zona horaria). Miércoles: no se reciben pedidos — el formulario muestra "Estamos surtiendo. Hoy no es posible realizar pedido" (y que pueden volver a pedir mañana, jueves) con el formulario oculto, y `POST /api/orders` rechaza el pedido con ese mismo mensaje, así que no se puede saltar desde el cliente. Lunes/martes: se muestra "Tu pedido se entrega el próximo jueves" y la fecha se prellena/ajusta al jueves de esa semana (salvo que la clienta ya haya elegido otra fecha); el mensaje del jueves se muestra siempre en pedidos de lunes/martes. Jueves a domingo: el formulario pregunta "¿Para qué día necesitas tu flor?" (campo de fecha con su etiqueta, obligatorio antes de enviar) y muestra que para cualquier aclaración llamen al 229 646 3787. El día elegido se guarda en la columna existente `orders.delivery_date` (sin columna nueva) y se ve en Bodega → Pedidos y en Personal en la línea "Entrega: …". Para que el día se vea exacto, `orderWithDetails` devuelve `delivery_date` como 'YYYY-MM-DD' y el navegador la interpreta como día de calendario (`parseDateValue` en `public/app.js`; antes llegaba como medianoche UTC y en Querétaro se veía el día anterior).
- **Hora de entrega en hora de la Ciudad de México (Dec 2026).** Bug: poner las 18:00 se veía como las 12:00. Causa: `orders.delivery_datetime` es TIMESTAMPTZ y el frontend manda la hora local sin zona ("YYYY-MM-DDTHH:MM"); Postgres la interpretaba en la zona de la sesión y el servidor de Render corre en UTC, así que las 18:00 de México se guardaban como 18:00 UTC (6 horas antes) y el navegador en Querétaro las mostraba 6 horas antes. Arreglo: al guardar se interpreta con la zona nombrada (`($N::timestamp AT TIME ZONE 'America/Mexico_City')`) en los dos INSERTs de pedidos (`POST /api/orders` y `insertManualOrder`, dueño y personal) y en la regla de 3 horas (antes usaba `new Date()` en el servidor, con el mismo error); las filas nuevas llevan `delivery_tz_fixed = TRUE`. Migración en `schema.sql`: a las filas viejas se les suman 6 horas una sola vez (bandera `delivery_tz_fixed`, idempotente; no toca `delivered_at`/`created_at`, que son instantes reales). Al leer no cambió nada: pg devuelve el instante, el JSON lo serializa en UTC y el navegador lo muestra en su zona local, así que la hora escrita se ve igual que se puso (chip ⏰, línea "Entrega:", agrupación por hora, nota impresa). Las alertas de 1 hora y el bloqueo por pedido atrasado comparan contra `now()` en SQL, así que ahora disparan a la hora correcta; el texto de la alerta de 1 hora se formatea en hora de México. (México abolió el horario de verano en 2022, pero se usa la zona nombrada y no un -06:00 fijo.)
- **Auto-deploy on GitHub push is unverified** (the Render service was linked via the public repo URL because the GitHub OAuth Authorize button stayed disabled).

Publish step: upload the changed files to GitHub (`public/index.html`, `public/styles.css`, `public/app.js`, `server/app.js`, `server/schema.sql`, `README.md`) and let Render redeploy; then run the end-to-end test (owner PIN, catalog prices, test order) on the live site.
