// VeMe Bodega Floral — frontend (vanilla JS, no build step).
// Port of the original Muse artifact (veme-bodega-floral v19) look and behavior:
// Menudeo hero + garden + gallery menu + arreglo form + entrega inmediata +
// care tips + moto banner + contact; Tengo Florería with truck banner;
// Mis pedidos (solo con sesión de cliente); Personal y Bodega solo por URL
// directa #personal / #bodega, sin botón ni enlace visible. No public price
// catalog: prices are quoted by message and the nota carries the final prices.
const api = async (path, opts = {}) => {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const t = localStorage.getItem('veme_client_token');
  if (t && !opts.noAuth) headers.Authorization = 'Bearer ' + t;
  const res = await fetch(path, { method: opts.method || (opts.body ? 'POST' : 'GET'), ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
};
const apiStaff = async (path, opts = {}) => {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const t = localStorage.getItem('veme_staff_token');
  if (t) headers.Authorization = 'Bearer ' + t;
  const res = await fetch(path, { method: opts.method || (opts.body ? 'POST' : 'GET'), ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
};
const apiOwner = async (path, opts = {}) => {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const t = localStorage.getItem('veme_owner_token');
  if (t) headers.Authorization = 'Bearer ' + t;
  const res = await fetch(path, { method: opts.method || (opts.body ? 'POST' : 'GET'), ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
};
const $ = (s) => document.querySelector(s);
// Pedidos ya cargados por su id, para abrir el formulario de edición sin
// volver a pedirlos al servidor.
const orderById = {};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (n == null ? 'Por confirmar' : '$' + Number(n).toFixed(2));
const fmtQty = (v) => { const n = Number(v); if (!Number.isFinite(n)) return String(v ?? ''); return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100); };
const KIND_LABEL = { mayoreo: 'Mayoreo', menudeo: 'Menudeo', arreglo: 'Arreglo' };
const kindLabel = (k) => KIND_LABEL[k] || k;
// Una fecha DATE ('YYYY-MM-DD') es un día de calendario, no un instante:
// se interpreta al mediodía local para que la zona horaria nunca la mueva
// de día (antes, '2026-12-10' llegaba como medianoche UTC y en Querétaro se
// mostraba como 9 dic a las 6 pm).
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const parseDateValue = (v) => {
  if (typeof v === 'string') { const m = v.match(DATE_ONLY_RE); if (m) return new Date(+m[1], +m[2] - 1, +m[3], 12); }
  return new Date(v);
};
const fmtDateTime = (v) => {
  if (!v) return 'por definir';
  // Fecha de calendario (sin hora): solo el día, sin hora inventada.
  if (typeof v === 'string' && DATE_ONLY_RE.test(v)) {
    const d = parseDateValue(v);
    return isNaN(d) ? String(v) : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  const d = new Date(v);
  return isNaN(d) ? String(v) : d.toLocaleString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const fmtDate = (v) => {
  if (!v) return 'por definir';
  const d = parseDateValue(v);
  return isNaN(d) ? String(v) : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
};
// "jueves, 10 de diciembre de 2026" — para el aviso de entrega de mayoreo.
const fmtDateLong = (v) => {
  if (!v) return 'por definir';
  const d = parseDateValue(v);
  return isNaN(d) ? String(v) : d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};
// Solo la hora ("10:00") de una fecha/hora; '' cuando no hay hora.
const fmtTime = (v) => {
  if (!v) return '';
  const d = new Date(v);
  return isNaN(d) ? '' : d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
};
// Etiqueta de hora de un pedido para agrupar por hora ("10:00" o "Sin hora").
const hourLabel = (o) => fmtTime(o.delivery_datetime) || 'Sin hora';
// Orden para trabajar los pedidos: por fecha y hora de entrega (los que no
// tienen fecha quedan al final), y a igual hora por fecha de creación.
const deliverySortKey = (o) => {
  const v = o.delivery_datetime || o.delivery_date;
  if (!v) return Infinity;
  const t = parseDateValue(v).getTime();
  return isNaN(t) ? Infinity : t;
};
const sortByDelivery = (list) => [...(list || [])].filter((o) => o && typeof o === 'object').sort((a, b) => {
  const d = deliverySortKey(a) - deliverySortKey(b);
  return d || (new Date(a.created_at) - new Date(b.created_at));
});

// ---------- tabs ----------
// Navegación visible: solo Menudeo, Tengo Florería y (con sesión) Mis pedidos.
// Personal y Bodega no tienen botón ni enlace visible en la página: solo se
// abren con la URL directa #personal o #bodega (ver hash routing abajo).
const VALID_TABS = ['menudeo', 'floreria', 'membresias', 'pedidos', 'personal', 'bodega'];
function switchTab(tab) {
  if (!VALID_TABS.includes(tab)) tab = 'menudeo';
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
  document.querySelectorAll('section.tab').forEach((x) => x.classList.remove('active'));
  const sec = document.getElementById('tab-' + tab);
  if (sec) sec.classList.add('active');
  if (tab === 'pedidos') loadMyOrders();
  if (tab === 'bodega') renderOwnerAuth();
  if (tab === 'personal') renderWorkerAuth();
  if (tab === 'floreria') renderFloreriaGate();
  if (('#' + tab) !== location.hash) history.replaceState(null, '', '#' + tab);
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('#tabs button').forEach((b) => { b.onclick = () => switchTab(b.dataset.tab); });
function goTab(tab) { switchTab(tab); }

// ---------- hash routing (acceso directo a Personal / Bodega) ----------
// Los paneles de Personal y Bodega se abren solo con su URL directa (enlace
// privado para el dueño y el personal). No hay ningún enlace, botón ni menú
// en la página que apunte a ellos.
function tabFromHash() {
  const t = (location.hash || '').replace('#', '');
  return VALID_TABS.includes(t) ? t : 'menudeo';
}
window.addEventListener('hashchange', () => { switchTab(tabFromHash()); });

// "Mis pedidos" solo existe en el menú cuando hay un cliente con sesión.
function updateNavForAuth() {
  const b = document.getElementById('tab-btn-pedidos');
  if (b) b.style.display = me ? '' : 'none';
}

// ---------- garden bloom on scroll ----------
if ('IntersectionObserver' in window) {
  const g = $('#garden');
  if (g) new IntersectionObserver((entries, obs) => {
    if (entries[0].isIntersecting) { g.classList.add('bloomed'); obs.disconnect(); }
  }, { threshold: 0.3 }).observe(g);
} else { const g = $('#garden'); if (g) g.classList.add('bloomed'); }

// ---------- contact section (Menudeo, Florería, Mis pedidos) ----------
document.querySelectorAll('.contact-slot').forEach((el) => {
  el.innerHTML = `<h2>Contacto</h2>
    <p class="lead">¿Tienes dudas o quieres cotizar? Escríbenos, estamos para atenderte.</p>
    <div class="contact-grid">
      <a class="contact-card fb" href="#" onclick="return false">
        <span class="ico">f</span><span><b>VeMe Bodega Floral</b><span>Búscanos en Facebook como VeMe Bodega Floral</span></span>
      </a>
      <a class="contact-card wa" href="https://wa.me/522296463787" target="_blank" rel="noopener">
        <span class="ico">✆</span><span><b>2296463787</b><span>WhatsApp · Lun–Sáb 8:00–20:00 · Dom 8:00–12:00</span></span>
      </a>
    </div>
    <p class="muted" style="margin-top:10px">Teléfono / WhatsApp: 2296463787 · Facebook: VeMe Bodega Floral · Mega Plaza Corregidora Norte</p>`;
});

// ---------- client auth (modal) ----------
let me = null;
let flowers = [];
async function refreshMe() {
  try { me = (await api('/api/clients/session')).client; } catch { me = null; }
  renderAuthArea();
}
function renderAuthArea() {
  updateNavForAuth();
  const area = $('#auth-area');
  if (me) {
    const badge = (me.shop_name || '').trim() ? 'Florería' : 'Cliente';
    area.innerHTML = `<span class="auth-chip"><b>${esc(me.name)}</b><span class="badge pink">${badge}</span>
      <button class="ghost" id="btn-logout-top">Salir</button></span>`;
    $('#btn-logout-top').onclick = async () => {
      try { await api('/api/clients/logout', { method: 'POST' }); } catch { /* ignore */ }
      localStorage.removeItem('veme_client_token'); me = null; location.reload();
    };
  } else {
    area.innerHTML = `<button class="auth-btn" id="btn-login-top">Iniciar sesión</button>`;
    $('#btn-login-top').onclick = () => openAuthModal('cliente', 'login');
  }
}
let authType = 'cliente';
let authMode = 'login';
function openAuthModal(type, mode) {
  authType = type || 'cliente';
  authMode = mode || 'login';
  $('#auth-title').textContent = authType === 'floreria' ? 'Tengo Florería · Inicia sesión' : 'Inicia sesión';
  renderAuthFields();
  $('#auth-modal').classList.add('open');
}
function closeAuthModal() { $('#auth-modal').classList.remove('open'); }
$('#auth-close').onclick = closeAuthModal;
$('#auth-modal').addEventListener('click', (e) => { if (e.target.id === 'auth-modal') closeAuthModal(); });
document.querySelectorAll('#auth-type-seg button').forEach((b) => {
  b.onclick = () => {
    authType = b.dataset.type;
    document.querySelectorAll('#auth-type-seg button').forEach((x) => x.classList.toggle('active', x === b));
    $('#auth-title').textContent = authType === 'floreria' ? 'Tengo Florería · Inicia sesión' : 'Inicia sesión';
    renderAuthFields();
  };
});
document.querySelectorAll('#auth-mode-seg button').forEach((b) => {
  b.onclick = () => {
    authMode = b.dataset.mode;
    document.querySelectorAll('#auth-mode-seg button').forEach((x) => x.classList.toggle('active', x === b));
    renderAuthFields();
  };
});
function renderAuthFields() {
  const isReg = authMode === 'register';
  const isFlor = authType === 'floreria';
  $('#auth-title').textContent = (isFlor ? 'Tengo Florería · ' : '') + (isReg ? 'Crea tu cuenta' : 'Inicia sesión');
  $('#auth-explain').textContent = isFlor
    ? 'Cuenta para florerías: solo puedes pedir mayoreo. Dinos el nombre de tu florería y quién hace los pedidos.'
    : 'Cuenta de cliente: pide ramos y arreglos. Cada tipo de cuenta solo puede hacer su tipo de pedido.';
  $('#auth-fields').innerHTML = `
    ${isFlor && isReg ? `<input id="auth-shop" placeholder="Nombre de la florería">` : ''}
    ${isReg ? `<input id="auth-name" placeholder="${isFlor ? 'Nombre de quien realiza el pedido' : 'Tu nombre completo'}">` : ''}
    <input id="auth-phone" placeholder="Número telefónico (WhatsApp)">
    <input id="auth-pass" type="password" placeholder="Contraseña">
    <button class="primary" id="btn-auth-go" style="width:100%;margin-top:6px">${isReg ? 'Crear cuenta y entrar' : 'Entrar'}</button>`;
  $('#btn-auth-go').onclick = async () => {
    try {
      const body = {
        phone: $('#auth-phone').value,
        password: $('#auth-pass').value,
        name: document.getElementById('auth-name') ? $('#auth-name').value : undefined,
        shopName: isFlor ? (document.getElementById('auth-shop') ? $('#auth-shop').value : 'Mi florería') : '',
      };
      const r = await api(isReg ? '/api/clients/register' : '/api/clients/login', { body, noAuth: true });
      localStorage.setItem('veme_client_token', r.token);
      me = r.client;
      closeAuthModal();
      location.reload();
    } catch (e) { $('#auth-msg').textContent = e.message; }
  };
}

// ---------- catalog data ----------
// El datalist (#flower-suggestions) sigue para los pedidos manuales de
// Bodega/Personal (todas las flores). El catálogo de Tengo Florería y las
// sugerencias al escribir solo usan las flores con show_in_catalog.
let catalogFlowers = [];
let catalogQty = {}; // flower id -> cantidad elegida en el catálogo
async function loadCatalog() {
  try { flowers = (await api('/api/flowers', { noAuth: true })).flowers; } catch { flowers = []; }
  const dl = $('#flower-suggestions');
  if (dl) dl.innerHTML = flowers.map((f) => `<option value="${esc(f.name)}">`).join('');
  catalogFlowers = flowers.filter((f) => f.show_in_catalog !== false)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  renderMayoreoCatalog();
}
function normText(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function flowerAliases(f) { return String(f.aliases || '').split(',').map((a) => a.trim()).filter(Boolean); }
// Sugerencias al escribir: coinciden por nombre o por alias, sin acentos.
// ("margarita morada" → Anat, "manzanilla" → Santamaría, "leticia" → Estatice)
function suggestFlowers(q) {
  const nq = normText(q);
  if (!nq) return [];
  return catalogFlowers.filter((f) => normText(f.name).includes(nq) || flowerAliases(f).some((a) => normText(a).includes(nq)));
}
// El catálogo se pinta en tres lugares con su propio estado: el formulario
// de Tengo Florería (#mayoreo-catalog) y los pedidos manuales de mayoreo de
// Bodega (#mmo-catalog) y Personal (#smmo-catalog).
const mmoCatalogQty = {}; // Bodega (dueño)
const smmoCatalogQty = {}; // Personal (staff)
const listaCatalogQty = {}; // Lista de compra → Flores de VeMe
let listaCatalogOpen = false;
function renderCatalogGrid(box, qty, onAdd) {
  if (!box) return;
  if (!catalogFlowers.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="mayoreo-catalog">` + catalogFlowers.map((f) => {
    const q = qty[f.id] || 0;
    const photo = f.photo_url ? `<img src="${esc(f.photo_url)}" alt="${esc(f.name)}" loading="lazy">` : `<div class="no-photo">🌸<span>Foto pendiente</span></div>`;
    return `<div class="cat-card">${photo}
      <div class="cat-name">${esc(f.name)}</div>
      <div class="cat-unit">${esc(f.unit_label || 'paquete')}</div>
      <div class="stepper">
        <button type="button" data-id="${f.id}" data-d="-1" aria-label="Quitar uno">−</button>
        <b>${q}</b>
        <button type="button" data-id="${f.id}" data-d="1" aria-label="Agregar uno">+</button>
      </div>${onAdd ? `<button type="button" class="ghost cat-add" data-id="${f.id}">Agregar a lista de compra</button>` : ''}</div>`;
  }).join('') + `</div>`;
  box.querySelectorAll('.stepper button').forEach((b) => {
    b.onclick = () => {
      const id = Number(b.dataset.id);
      qty[id] = Math.max(0, (qty[id] || 0) + Number(b.dataset.d));
      renderCatalogGrid(box, qty, onAdd);
      if (box.id === 'mayoreo-catalog') updateMayoreoCount();
    };
  });
  if (onAdd) box.querySelectorAll('.cat-add').forEach((b) => { b.onclick = () => onAdd(Number(b.dataset.id)); });
}
function renderMayoreoCatalog() { renderCatalogGrid($('#mayoreo-catalog'), catalogQty); }
function manualCatalogQty(prefix) {
  if (prefix === 'mmo') return mmoCatalogQty;
  if (prefix === 'smmo') return smmoCatalogQty;
  return null; // formularios de edición: sin catálogo
}
function renderManualCatalog(prefix) {
  renderCatalogGrid(document.getElementById(prefix + '-catalog'), manualCatalogQty(prefix));
}
window.toggleManualCatalog = (prefix) => {
  const box = document.getElementById(prefix + '-catalog');
  const btn = document.getElementById(prefix + '-catalog-btn');
  if (!box) return;
  const open = box.style.display === 'none';
  box.style.display = open ? '' : 'none';
  if (btn) btn.textContent = open ? '🌸 Ocultar catálogo' : '🌸 Ver catálogo';
  if (open) renderManualCatalog(prefix);
};
// Catálogo dentro de Lista de compra → Flores de VeMe: cada flor tiene su
// botón "Agregar a lista de compra" y aparece abajo, en Flores de VeMe.
function renderListaCatalog() {
  renderCatalogGrid($('#lista-catalog'), listaCatalogQty, async (id) => {
    const f = catalogFlowers.find((x) => x.id === id);
    if (!f) return;
    const q = listaCatalogQty[id] || 0;
    await apiOwner('/api/purchase-list/owner-item', { body: { flowerName: f.name, qty: q > 0 ? q : 1, unitLabel: f.unit_label || 'paquete' } });
    listaCatalogQty[id] = 0;
    renderOwnerView('lista');
  });
}
window.toggleListaCatalog = () => {
  listaCatalogOpen = !listaCatalogOpen;
  const box = document.getElementById('lista-catalog');
  const btn = document.getElementById('lista-catalog-btn');
  if (!box) return;
  box.style.display = listaCatalogOpen ? '' : 'none';
  if (btn) btn.textContent = listaCatalogOpen ? '🌸 Ocultar catálogo' : '🌸 Ver catálogo';
  if (listaCatalogOpen) renderListaCatalog();
};
// Junta lo elegido en el catálogo con las filas escritas a mano; si una flor
// se repite con la misma unidad, se suma la cantidad.
function collectMayoreoItems() {
  const items = [];
  catalogFlowers.forEach((f) => {
    const q = catalogQty[f.id] || 0;
    if (q > 0) items.push({ name: f.name, qty: q, unitLabel: f.unit_label || 'paquete' });
  });
  document.querySelectorAll('.mayoreo-row').forEach((r) => {
    const name = r.querySelector('.m-name').value.trim();
    const qty = Number(r.querySelector('.m-qty').value) || 1;
    const unitLabel = r.querySelector('.m-unit').value;
    if (!name) return;
    const same = items.find((i) => normText(i.name) === normText(name) && i.unitLabel === unitLabel);
    if (same) same.qty += qty; else items.push({ name, qty, unitLabel });
  });
  return items;
}
function showFlowerSuggest(rowDiv, input) {
  const box = rowDiv.querySelector('.flower-suggest');
  const hits = suggestFlowers(input.value.trim()).slice(0, 6);
  if (!hits.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  box.innerHTML = hits.map((f) => `<button type="button" data-name="${esc(f.name)}" data-unit="${esc(f.unit_label || 'paquete')}">${esc(f.name)}</button>`).join('');
  box.style.display = 'block';
  box.querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      input.value = b.dataset.name;
      rowDiv.querySelector('.m-unit').value = b.dataset.unit;
      box.style.display = 'none';
      input.focus();
      updateMayoreoCount();
    };
  });
}

// ---------- gallery ----------
let galleryData = { sections: [], items: [] };
async function loadGallery() {
  try { galleryData = await api('/api/gallery', { noAuth: true }); } catch { galleryData = { sections: [], items: [] }; }
  renderGalleryMenu();
}
function sectionCount(sec) { return galleryData.items.filter((i) => i.section === sec).length; }
function renderGalleryMenu() {
  const box = $('#gallery-sections');
  $('#gallery-view').style.display = 'none';
  box.innerHTML = galleryData.sections.map((s) => {
    const items = galleryData.items.filter((i) => i.section === s);
    const cover = items.find((i) => i.photo_url);
    const n = items.length;
    return `<button class="sec-card" data-sec="${esc(s)}">
      <span class="sec-cover">${cover ? `<img src="${esc(cover.photo_url)}" alt="${esc(s)}">` : `<span class="soon">Fotos muy pronto</span>`}</span>
      <h3>${esc(s)}</h3>
      <p>${esc(sectionBlurb(s))}</p>
      <span class="go">${n ? `Ver ${n} foto${n === 1 ? '' : 's'} →` : 'Ver sección →'}</span>
    </button>`;
  }).join('');
  box.querySelectorAll('.sec-card').forEach((b) => { b.onclick = () => showGallerySection(b.dataset.sec); });
}
function sectionBlurb(s) {
  return {
    'Ramos de rosas': 'Rosas frescas en ramos para toda ocasión.',
    'Ramos de gerberas': 'Gerberas de colores, alegres y frescas.',
    'Ramos mixtos': 'Mezcla de flores para regalar.',
    'Arreglos': 'Arreglos florales para tu evento o tu casa.',
    'Centros de mesa': 'Centros de mesa para eventos y reuniones.',
    'Ramos XV años': 'Ramos para XV años.',
    'Ramos p/ boda': 'Ramos para boda.',
    'Arreglos de templo': 'Arreglos para el templo.',
  }[s] || '';
}
function showGallerySection(sec) {
  const view = $('#gallery-view');
  const items = galleryData.items.filter((i) => i.section === sec);
  const isFlor = me && (me.shop_name || '').trim();
  view.style.display = 'block';
  view.innerHTML = `
    <div class="row"><button class="ghost" id="btn-gallery-back">← Todas las secciones</button><h3 style="margin:0">${esc(sec)}</h3></div>
    <div class="pill-row">${galleryData.sections.map((s) => `<button class="pill ${s === sec ? 'active' : ''}" data-sec="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    ${items.length ? `<div class="photo-grid">${items.map((i) => `<div class="photo-card">
      <span class="spin-badge"><svg width="18" height="18" viewBox="0 0 100 100"><g fill="#e86a92"><ellipse rx="12" ry="26" cy="-24" transform="translate(50 50)"/><ellipse rx="12" ry="26" cy="-24" transform="translate(50 50) rotate(60)"/><ellipse rx="12" ry="26" cy="-24" transform="translate(50 50) rotate(120)"/></g><circle cx="50" cy="50" r="13" fill="#ffe066"/></svg></span>
      ${i.photo_url ? `<img src="${esc(i.photo_url)}" alt="${esc(i.title)}">` : '<div class="no-photo">Sin foto aún</div>'}
      <h4>${esc(i.title)}</h4>
      <button class="primary" style="width:100%" ${isFlor ? 'disabled' : ''} onclick="quoteRamo(${i.id})">${isFlor ? 'No disponible para Florería' : 'Enviar mensaje para cotizar'}</button>
    </div>`).join('')}</div>` : '<p class="muted">Todavía no hay fotos en esta sección.</p>'}`;
  $('#btn-gallery-back').onclick = renderGalleryMenu;
  view.querySelectorAll('.pill-row .pill').forEach((b) => { b.onclick = () => showGallerySection(b.dataset.sec); });
  view.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
let pendingRamo = null;
window.quoteRamo = (id) => {
  const item = galleryData.items.find((i) => i.id === id);
  if (!item) return;
  if (me && (me.shop_name || '').trim()) { alert('Las cuentas Tengo Florería no pueden cotizar ramos.'); return; }
  if (!me) { openAuthModal('cliente', 'login'); return; }
  pendingRamo = item;
  const d = $('#arr-desc');
  if (d) d.value = `Hola, me interesa cotizar este ramo: ${item.title}.`;
  const chip = $('#ramo-chip');
  if (chip) {
    chip.style.display = 'block';
    chip.innerHTML = `${item.photo_url ? `<img src="${esc(item.photo_url)}" class="order-photo" alt="${esc(item.title)}">` : ''}
      <b>Ramo a cotizar:</b> ${esc(item.title)} <button class="ghost" id="btn-unquote">Quitar</button>`;
    $('#btn-unquote').onclick = () => { pendingRamo = null; chip.style.display = 'none'; };
  }
  document.getElementById('arreglo-section').scrollIntoView({ behavior: 'smooth' });
};

// ---------- arreglo form ----------
let refPhotos = [];
function renderArregloForm() {
  const box = $('#arreglo-form');
  if (!me) {
    box.innerHTML = `<p class="muted">Inicia sesión para pedir tu ramo o arreglo.</p><button class="primary" id="btn-arr-login">Inicia sesión para pedir</button>`;
    $('#btn-arr-login').onclick = () => openAuthModal('cliente', 'login');
    return;
  }
  if ((me.shop_name || '').trim()) {
    box.innerHTML = `<div class="amber">Tu cuenta es Tengo Florería: pide mayoreo en esa pestaña. Esta forma es solo para clientes de ramos.</div>`;
    return;
  }
  box.innerHTML = `
    <div id="ramo-chip" style="display:none"></div>
    <input id="arr-occasion" placeholder="Ocasión (Cumpleaños, aniversario, boda…)">
    <input id="arr-budget" type="number" min="0" placeholder="Presupuesto aproximado (MXN, opcional) — Ej. 800">
    <textarea id="arr-desc" rows="3" placeholder="¿Cómo quieres tu arreglo? (flores, colores, ocasión)"></textarea>
    <label class="muted"><b>Fotos de tu pedido</b> — hasta 3 fotos de referencia, cada una menor a 6 MB</label>
    <div class="row"><button class="ghost" id="btn-add-photo">📷 Agregar fotos de referencia</button><input type="file" id="arr-photos" accept="image/*" multiple style="display:none"></div>
    <div id="arr-photo-list" class="order-photos"></div>
    <input id="arr-name" placeholder="Tu nombre completo" value="${esc(me.name)}">
    <input id="arr-datetime" type="datetime-local">
    <div id="arr-time-warn" class="warn" style="display:none">⏰ La fecha que elegiste es en menos de 3 horas. Pide con mínimo 3 horas de anticipación o comunícate con un socio para entrega inmediata.</div>
    <input id="arr-address" placeholder="Dirección completa de entrega">
    <input id="arr-recipient" placeholder="Nombre de quien recibe">
    <button class="primary" id="btn-send-arr" style="width:100%">Enviar pedido de arreglo</button>
    <div id="arr-msg"></div>`;
  $('#btn-add-photo').onclick = () => $('#arr-photos').click();
  $('#arr-photos').onchange = async (e) => {
    for (const f of [...e.target.files]) {
      if (refPhotos.length >= 3) { alert('Máximo 3 fotos de referencia.'); break; }
      if (f.size > 6 * 1024 * 1024) { alert(`La foto ${f.name} pesa más de 6 MB.`); continue; }
      refPhotos.push({ name: f.name, dataUrl: await fileToDataUrl(f), mimeType: f.type || 'image/jpeg' });
    }
    renderRefPhotoList();
    e.target.value = '';
  };
  $('#arr-datetime').onchange = (e) => {
    const dt = new Date(e.target.value);
    $('#arr-time-warn').style.display = (!isNaN(dt) && dt.getTime() - Date.now() < 3 * 60 * 60 * 1000) ? 'block' : 'none';
  };
  $('#btn-send-arr').onclick = async () => {
    try {
      const r = await api('/api/orders', { body: {
        kind: 'arreglo', ramoId: pendingRamo ? String(pendingRamo.id) : undefined,
        occasion: $('#arr-occasion').value, budget: $('#arr-budget').value ? Number($('#arr-budget').value) : undefined,
        description: $('#arr-desc').value, deliveryDatetime: $('#arr-datetime').value || undefined,
        deliveryAddress: $('#arr-address').value, recipientName: $('#arr-recipient').value,
        requesterName: $('#arr-name').value || me.name,
        referencePhotos: refPhotos.map((p) => ({ mimeType: p.mimeType, dataBase64: p.dataUrl.split(',')[1] || '' })),
      } });
      pendingRamo = null; refPhotos = [];
      $('#arr-msg').innerHTML = `<div class="amber"><b>¡Pedido de arreglo enviado!</b> Pedido #${r.order.id}. El dueño te mandará la nota con los precios.</div>
        <button class="primary" id="btn-goto-orders">Ver mis pedidos</button>`;
      $('#btn-goto-orders').onclick = () => goTab('pedidos');
      renderArregloForm();
    } catch (e) { $('#arr-msg').textContent = e.message; }
  };
}
function fileToDataUrl(f) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(f);
  });
}
function renderRefPhotoList() {
  const box = $('#arr-photo-list');
  if (!box) return;
  box.innerHTML = refPhotos.map((p, i) => `<span style="position:relative"><img src="${esc(p.dataUrl)}" alt="${esc(p.name)}">
    <button class="ghost" style="position:absolute;top:2px;right:2px;padding:2px 8px" onclick="removeRefPhoto(${i})">✕</button></span>`).join('');
}
window.removeRefPhoto = (i) => { refPhotos.splice(i, 1); renderRefPhotoList(); };

// ---------- chat / entrega inmediata ----------
function renderChatBox() {
  const box = $('#chat-box');
  if (!me) {
    box.innerHTML = `<p class="muted">Inicia sesión con tu cuenta de cliente para checar ramos de entrega inmediata.</p>
      <button class="primary" id="btn-chat-login">Iniciar sesión</button>`;
    $('#btn-chat-login').onclick = () => openAuthModal('cliente', 'login');
    return;
  }
  if ((me.shop_name || '').trim()) {
    box.innerHTML = `<div class="amber">Las cuentas Tengo Florería no usan el chat de entrega inmediata.</div>`;
    return;
  }
  box.innerHTML = `<textarea id="chat-first" rows="2" placeholder="Hola, ¿tienen ramos de entrega inmediata?"></textarea>
    <button class="primary" id="btn-chat-send">Enviar mensaje</button>`;
  $('#btn-chat-send').onclick = async () => {
    try {
      await api('/api/conversations', { body: { message: $('#chat-first').value } });
      loadMyConversations();
    } catch (e) { alert(e.message); }
  };
  loadMyConversations();
}
async function loadMyConversations() {
  try {
    const { conversations } = await api('/api/conversations/mine');
    $('#chat-list').innerHTML = conversations.map((c) => `<div class="card"><b>${c.attendant_name ? 'Te atiende: ' + esc(c.attendant_name) : 'Esperando a un socio…'}</b>
      ${c.messages.map((m) => `<div><b>${esc(m.sender_name)}:</b> ${esc(m.body)}</div>`).join('')}
      <div class="row"><input id="chat-reply-${c.id}" placeholder="Escribe…"><button class="ghost" onclick="replyChat(${c.id})">Enviar</button></div></div>`).join('');
  } catch { /* sin sesión */ }
}
window.replyChat = async (id) => {
  const v = document.getElementById('chat-reply-' + id).value;
  await api(`/api/conversations/${id}/message`, { body: { message: v } });
  loadMyConversations();
};

// ---------- mayoreo (Tengo Florería) ----------
function renderFloreriaGate() {
  const gate = $('#floreria-gate');
  const form = $('#floreria-form');
  if (!me) {
    gate.innerHTML = `<div class="gate"><h2>Acceso para florerías</h2>
      <p class="muted">La lista de mayoreo no se muestra sin entrar. Inicia sesión con tu cuenta Tengo Florería para verla y pedir.</p>
      <button class="primary" id="btn-flor-login">Iniciar sesión</button></div>`;
    $('#btn-flor-login').onclick = () => openAuthModal('floreria', 'login');
    form.style.display = 'none';
    return;
  }
  if (!(me.shop_name || '').trim()) {
    gate.innerHTML = `<div class="amber">Tu cuenta es de cliente para ramos. Para mayoreo, crea una cuenta Tengo Florería con el nombre de tu florería.</div>
      <button class="primary" id="btn-flor-login2">Crear cuenta Tengo Florería</button>`;
    $('#btn-flor-login2').onclick = () => openAuthModal('floreria', 'register');
    form.style.display = 'none';
    return;
  }
  gate.innerHTML = `<p>Florería: <b>${esc(me.shop_name)}</b> (${esc(me.name)})</p>`;
  form.style.display = 'block';
  if (!document.querySelector('.mayoreo-row')) {
    for (let i = 0; i < 4; i++) addMayoreoRow();
  }
  updateMayoreoCount();
  loadMayoreoRule();
}
function addMayoreoRow() {
  const div = document.createElement('div');
  div.className = 'row mayoreo-row';
  div.innerHTML = `<span class="suggest-wrap"><input class="m-name" placeholder="Flor" style="max-width:200px" autocomplete="off">
    <span class="flower-suggest" style="display:none"></span></span>
    <input class="m-qty" type="number" min="1" value="1" style="max-width:90px">
    <select class="m-unit" style="max-width:130px"><option value="paquete">paquete(s)</option><option value="manojo">manojo(s)</option><option value="docena">docena(s)</option><option value="caja">caja(s)</option><option value="ramo">ramo(s)</option><option value="tallo">tallo(s)</option></select>
    <button class="ghost" onclick="this.parentElement.remove();updateMayoreoCount()">✕</button>`;
  const input = div.querySelector('.m-name');
  input.addEventListener('input', () => { showFlowerSuggest(div, input); updateMayoreoCount(); });
  input.addEventListener('blur', () => setTimeout(() => { div.querySelector('.flower-suggest').style.display = 'none'; }, 150));
  input.addEventListener('focus', () => { if (input.value.trim()) showFlowerSuggest(div, input); });
  $('#mayoreo-rows').appendChild(div);
  updateMayoreoCount();
}
function updateMayoreoCount() {
  const btn = $('#btn-send-mayoreo');
  if (!btn) return;
  const n = collectMayoreoItems().length;
  btn.textContent = n ? `Enviar mi lista (${n} flor${n === 1 ? '' : 'es'})` : 'Enviar mi lista';
}
// ---------- reglas de mayoreo por día de semana ----------
// Miércoles: no se reciben pedidos de mayoreo (estamos surtiendo).
// Lunes/martes: el pedido se entrega el próximo jueves.
// Jueves a domingo: el cliente elige para qué día necesita su flor.
// La regla vigente la decide el servidor (GET /api/mayoreo-info, hora de la
// Ciudad de México) para que no dependa de la zona horaria del navegador;
// el servidor vuelve a aplicarla al crear el pedido, así que tampoco se
// puede saltar desde el cliente.
let mayoreoRule = null; // { today, weekday, weekdayName, isWednesday, isMonTue, thursdayDate }
async function loadMayoreoRule() {
  try { mayoreoRule = await api('/api/mayoreo-info', { noAuth: true }); } catch { mayoreoRule = null; }
  applyMayoreoRule();
}
function applyMayoreoRule() {
  const box = $('#mayoreo-rule');
  if (!box) return;
  const show = (s) => { const el = document.querySelector(s); if (el) el.style.display = ''; };
  const hide = (s) => { const el = document.querySelector(s); if (el) el.style.display = 'none'; };
  if (!mayoreoRule) { box.innerHTML = ''; return; }
  if (mayoreoRule.isWednesday) {
    box.innerHTML = `<div class="amber"><b>Estamos surtiendo. Hoy no es posible realizar pedido</b><br><span class="muted">Puedes volver a pedir mañana, jueves. ¡Gracias por tu comprensión!</span></div>`;
    ['#mayoreo-rows', '#btn-add-row', '#catalog-toggle-row', '#mayoreo-catalog', '#mayoreo-date', '#mayoreo-date-label', '#mayoreo-notes', '#btn-send-mayoreo'].forEach(hide);
    return;
  }
  ['#mayoreo-rows', '#btn-add-row', '#catalog-toggle-row', '#mayoreo-date', '#mayoreo-date-label', '#mayoreo-notes', '#btn-send-mayoreo'].forEach(show);
  const dateInput = $('#mayoreo-date');
  if (mayoreoRule.isMonTue) {
    // Lunes/martes: la entrega es el próximo jueves; la fecha se prellena
    // con ese jueves (si la clienta ya eligió otra fecha, se respeta la suya).
    if (dateInput && !dateInput.value) dateInput.value = mayoreoRule.thursdayDate;
    box.innerHTML = `<div class="amber"><b>Su flor estará disponible a partir del jueves</b> (${esc(fmtDateLong(mayoreoRule.thursdayDate))}).<br><span class="muted">Si necesita su flor otro día, elija la fecha abajo.</span></div>`;
  } else {
    // Jueves a domingo: preguntar para qué día necesitan su flor.
    box.innerHTML = `<div class="amber"><b>¿Para qué día necesitas tu flor?</b> Elige la fecha abajo.<br><span class="muted">Para cualquier aclaración, llámanos al <a href="tel:+522296463787">229 646 3787</a>.</span></div>`;
  }
}
$('#btn-add-row').onclick = addMayoreoRow;
const btnToggleCatalog = $('#btn-toggle-catalog');
if (btnToggleCatalog) btnToggleCatalog.onclick = () => {
  const box = $('#mayoreo-catalog');
  const open = box.style.display === 'none';
  box.style.display = open ? '' : 'none';
  btnToggleCatalog.textContent = open ? '🌸 Ocultar catálogo' : '🌸 Ver catálogo';
  if (open) renderMayoreoCatalog();
};
$('#btn-send-mayoreo').onclick = async () => {
  try {
    // Miércoles: no se reciben pedidos de mayoreo (el servidor también lo
    // rechaza, esto solo evita el intento).
    if (mayoreoRule && mayoreoRule.isWednesday) throw new Error('Estamos surtiendo. Hoy no es posible realizar pedido');
    const manualItems = collectMayoreoItems();
    if (!manualItems.length) throw new Error('Agrega al menos una flor');
    const dateVal = $('#mayoreo-date').value || undefined;
    // Jueves a domingo: hay que preguntar para qué día necesitan su flor.
    if (mayoreoRule && !mayoreoRule.isWednesday && !mayoreoRule.isMonTue && !dateVal) {
      throw new Error('¿Para qué día necesitas tu flor? Elige la fecha para enviar tu lista. Para cualquier aclaración, llámanos al 229 646 3787.');
    }
    const r = await api('/api/orders', { body: { kind: 'mayoreo', manualItems, deliveryDate: dateVal, notes: $('#mayoreo-notes').value } });
    const info = r.mayoreoInfo || mayoreoRule;
    let msg = `<p><b>¡Gracias! Hemos recibido su pedido. Pedido mayoreo #${r.order.id}. Precios por confirmar.</b></p>`;
    if (info && info.isMonTue) {
      // Lunes/martes: la flor está disponible a partir del jueves.
      msg += `<p><b>Su flor estará disponible a partir del jueves</b> (${esc(fmtDateLong(info.thursdayDate))}).</p>`;
    } else if (dateVal) {
      msg += `<p>Su flor estará disponible el ${esc(fmtDateLong(dateVal))}. Para cualquier aclaración, llámanos al 229 646 3787.</p>`;
    }
    $('#mayoreo-result').innerHTML = msg;
  } catch (e) { $('#mayoreo-result').textContent = e.message; }
};

// ---------- mis pedidos + nota ----------
async function loadMyOrders() {
  const box = $('#my-orders');
  if (!me) {
    box.innerHTML = `<div class="dashed">Inicia sesión para ver tus pedidos y las notas con precios que te envía la bodega.<br><br>
      <button class="primary" id="btn-orders-login">Iniciar sesión</button></div>`;
    $('#btn-orders-login').onclick = () => openAuthModal('cliente', 'login');
    return;
  }
  const { orders } = await api('/api/orders/mine');
  if (!orders.length) { box.innerHTML = '<p class="muted">Aún no tienes pedidos.</p>'; return; }
  box.innerHTML = orders.map((o) => orderCardHTML(o, true)).join('');
  orders.forEach((o) => loadOrderPhotos(o, 'my'));
}
function orderCardHTML(o, mine) {
  const total = (o.noteLines || []).reduce((s, l) => s + l.qty * l.unit_price, 0);
  const statusChip = o.status === 'entregado' ? 'chip green' : (o.status === 'cancelado' || o.status === 'devuelto' ? 'chip red' : 'chip');
  return `<div class="card" id="order-${o.id}">
    <b>Pedido #${o.id} · ${kindLabel(o.kind)}</b> <span class="${statusChip}">${esc(o.status)}</span>
    <div class="muted">Creado: ${fmtDateTime(o.created_at)} · Entrega: ${fmtDateTime(o.delivery_datetime || o.delivery_date)}</div>
    <div class="muted">${(o.items || []).map((i) => `${fmtQty(i.qty)} ${esc(i.label)}`).join(' · ') || esc(o.description || '')}</div>
    ${o.ramoPhoto ? `<img src="${esc(o.ramoPhoto)}" class="order-photo" alt="Ramo del pedido">` : ''}
    <div class="order-photos" id="photos-${mine ? 'my' : 'own'}-${o.id}"></div>
    ${o.note_sent && o.noteLines && o.noteLines.length ? `<div class="nota-box" id="nota-${o.id}">
      <b>Tu nota de la bodega</b><br>
      <b>🌸 VeMe Bodega Floral</b> · Pedido #${o.id} · ${esc(o.client?.name || '')}<br>
      ${o.noteLines.map((l) => `<div>${fmtQty(l.qty)} × ${esc(l.label)} — $${Number(l.unit_price).toFixed(2)} = $${(l.qty * l.unit_price).toFixed(2)}</div>`).join('')}
      <b>Total a pagar: $${total.toFixed(2)}</b><br><span class="muted">WhatsApp 229 646 3787 · Envíos con costo adicional</span></div>
      <div class="row no-print"><button class="ghost" onclick="copyNota(${o.id})">Copiar nota</button>
      <button class="ghost" onclick="printNota(${o.id})">🖨️ Imprimir nota</button></div>` : '<p class="muted">Nota con precios: por confirmar.</p>'}
  </div>`;
}
async function loadOrderPhotos(o, scope) {
  const box = document.getElementById(`photos-${scope}-${o.id}`);
  if (!box || !(o.photos || []).length) return;
  for (const p of o.photos) {
    try {
      const d = await api(`/api/order-photos/${p.id}`);
      const img = document.createElement('img');
      img.src = d.dataUrl; img.alt = 'Foto de referencia';
      box.appendChild(img);
    } catch { /* foto no disponible */ }
  }
}
function notaText(o) {
  const total = (o.noteLines || []).reduce((s, l) => s + l.qty * l.unit_price, 0);
  return `🌸 VeMe Bodega Floral\nPedido #${o.id} · ${o.client?.name || ''}\n` +
    ((o.delivery_datetime || o.delivery_date) ? `Entrega: ${fmtDateTime(o.delivery_datetime || o.delivery_date)}\n` : '') +
    (o.noteLines || []).map((l) => `${fmtQty(l.qty)} x ${l.label} — $${Number(l.unit_price).toFixed(2)} = $${(l.qty * l.unit_price).toFixed(2)}`).join('\n') +
    `\nTotal a pagar: $${total.toFixed(2)}\nWhatsApp 229 646 3787`;
}
window.copyNota = async (id) => {
  const { orders } = await api('/api/orders/mine');
  const o = orders.find((x) => x.id === id);
  if (!o) return;
  try { await navigator.clipboard.writeText(notaText(o)); alert('Nota copiada.'); }
  catch { alert(notaText(o)); }
};
window.printNota = async (id) => {
  const { orders } = await api('/api/orders/mine');
  const o = orders.find((x) => x.id === id);
  if (!o) return;
  if (window.jspdf) { downloadNotaPdf(o); return; }
  const w = window.open('', '_blank');
  if (!w) { alert('Permite las ventanas emergentes para imprimir la nota.'); return; }
  w.document.write(`<html><head><title>Nota VeMe #${o.id}</title><style>body{font-family:system-ui,sans-serif;padding:24px}h1{color:#bc3a72}</style></head>
    <body><h1>🌸 VeMe Bodega Floral</h1><pre>${esc(notaText(o))}</pre><script>window.print()<\/script></body></html>`);
  w.document.close();
};

// ---------- owner (Bodega) ----------
async function renderOwnerAuth() {
  const box = $('#owner-auth');
  const st = await apiOwner('/api/owner/status', { headers: {} }).catch(() => ({ pinCreated: false }));
  const has = localStorage.getItem('veme_owner_token');
  if (has) { box.innerHTML = ''; $('#owner-panel').style.display = 'block'; renderOwnerBadges(); renderOwnerView('pedidos'); return; }
  box.innerHTML = st.pinCreated
    ? `<div class="gate"><h2>Panel de la bodega</h2><p class="muted">Escribe tu PIN de dueño para entrar.</p>
      <input id="owner-pin" type="password" inputmode="numeric" placeholder="PIN de dueño" style="max-width:220px">
      <button class="primary" id="btn-owner-login">Entrar a la bodega</button><div id="owner-msg"></div></div>`
    : `<div class="gate"><h2>Panel de la bodega</h2><p class="muted">Primera vez aquí: crea un PIN de dueño (4 a 8 dígitos). Guárdalo bien, es la llave de la bodega.</p>
      <input id="owner-pin" type="password" inputmode="numeric" placeholder="Crea tu PIN (4 a 8 dígitos)" style="max-width:240px">
      <input id="owner-pin2" type="password" inputmode="numeric" placeholder="Repite el PIN" style="max-width:240px">
      <button class="primary" id="btn-owner-setup">Crear PIN y entrar</button><div id="owner-msg"></div></div>`;
  const go = async (path) => {
    try {
      const pin = $('#owner-pin').value;
      const pin2 = document.getElementById('owner-pin2');
      if (pin2 && pin !== pin2.value) { $('#owner-msg').textContent = 'Los PIN no coinciden.'; return; }
      if (pin.length < 4 || pin.length > 8) { $('#owner-msg').textContent = 'El PIN debe tener de 4 a 8 dígitos.'; return; }
      const r = await apiOwner(path, { body: { pin } });
      localStorage.setItem('veme_owner_token', r.token);
      $('#owner-panel').style.display = 'block'; box.innerHTML = ''; renderOwnerBadges(); renderOwnerView('pedidos');
    } catch (e) { $('#owner-msg').textContent = e.message; }
  };
  const setup = $('#btn-owner-setup'); if (setup) setup.onclick = () => go('/api/owner/setup-pin');
  const login = $('#btn-owner-login'); if (login) login.onclick = () => go('/api/owner/login');
}
$('#btn-owner-logout').onclick = () => { localStorage.removeItem('veme_owner_token'); location.reload(); };

// ---------- notificaciones (iPhone / navegador) ----------
// En iPhone, Safari solo permite avisos cuando VeMe está agregada a la
// pantalla de inicio y se permitieron las notificaciones. Por eso el botón
// abre una guía en español en lugar de pedir el permiso a ciegas.
// Los avisos llegan mientras VeMe está abierta; no se promete que lleguen
// con la app cerrada porque eso necesita otra configuración.
const seenNotifyIds = new Set();
function notifySupported() { try { return 'Notification' in window; } catch { return false; } }
function notifyPermission() { return notifySupported() ? Notification.permission : 'unsupported'; }
function isIOS() { try { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); } catch { return false; } }
function isStandalone() { try { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; } catch { return false; } }
function refreshNotifyButtons() {
  const label = notifyPermission() === 'granted' ? '🔔 Avisos activados ✓' : '🔔 Activar notificaciones';
  ['btn-owner-notify', 'btn-worker-notify'].forEach((id) => { const b = document.getElementById(id); if (b) b.textContent = label; });
}
function closeNotifyModal() { $('#notify-modal').classList.remove('open'); }
function maybeBrowserNotify(n) {
  try {
    // Solo avisa por el navegador cuando VeMe no está al frente: si la
    // página está visible, los avisos ya se ven dentro del panel.
    if (!n || !n.id || !document.hidden || seenNotifyIds.has(n.id) || notifyPermission() !== 'granted') return;
    seenNotifyIds.add(n.id);
    new Notification('VeMe Bodega Floral', { body: `${n.title || 'Nuevo aviso'} — ${n.body || ''}`.slice(0, 120) });
  } catch { /* los avisos del navegador son opcionales */ }
}
function openNotifyGuide() {
  const body = $('#notify-body');
  const perm = notifyPermission();
  if (perm === 'unsupported') {
    body.innerHTML = `<p>Este navegador no permite avisos.</p>
      <p class="muted">En iPhone, abre VeMe en <b>Safari</b>, agrégala a tu pantalla de inicio y permite las notificaciones desde la app instalada.</p>
      <div class="row"><button class="primary" id="notify-done">Entendido</button></div>`;
  } else if (perm === 'granted') {
    body.innerHTML = `<p class="notify-ok">✓ Avisos activados en este dispositivo.</p>
      <p class="muted">Te avisaremos de pedidos nuevos y de ramos por salir mientras tengas VeMe abierta. Si algún día dejan de llegar, revisa en Ajustes del iPhone → VeMe → Notificaciones que sigan permitidas.</p>
      <div class="row"><button class="primary" id="notify-test">Enviar aviso de prueba</button><button class="ghost" id="notify-done">Cerrar</button></div>
      <div id="notify-msg" class="muted"></div>`;
    $('#notify-test').onclick = () => { try { new Notification('VeMe Bodega Floral', { body: 'Prueba: los avisos están funcionando. 🌸' }); $('#notify-msg').textContent = 'Aviso de prueba enviado.'; } catch { $('#notify-msg').textContent = 'No se pudo enviar el aviso de prueba.'; } };
  } else if (perm === 'denied') {
    body.innerHTML = `<p>Los avisos están bloqueados en este dispositivo.</p>
      <p class="muted">Para volver a activarlos: abre <b>Ajustes del iPhone → VeMe → Notificaciones</b> y actívalas. Si abriste VeMe en Safari sin instalarla, primero agrégala a tu pantalla de inicio (pídele a alguien del equipo que te ayude con los pasos) y permite las notificaciones desde la app instalada.</p>
      <div class="row"><button class="primary" id="notify-done">Entendido</button></div>`;
  } else if (isIOS() && !isStandalone()) {
    body.innerHTML = `<p>En iPhone, los avisos solo se pueden activar si VeMe está instalada en tu pantalla de inicio. En Safari sin instalar no se pueden activar.</p>
      <ol class="notify-steps">
        <li>Abre <b>VeMe en Safari</b> (vemebodegafloral.com).</li>
        <li>Toca el botón <b>Compartir</b> (el cuadro con la flecha hacia arriba).</li>
        <li>Elige <b>“Agregar a pantalla de inicio”</b> y toca <b>Agregar</b>.</li>
        <li>Abre VeMe desde el ícono nuevo en tu pantalla de inicio.</li>
        <li>Aquí mismo, toca <b>“Activar notificaciones”</b> y luego <b>Permitir</b>.</li>
      </ol>
      <p class="muted">Después de eso te avisaremos de pedidos nuevos y de ramos por salir mientras tengas la app abierta.</p>
      <div class="row"><button class="primary" id="notify-done">Entendido</button></div>`;
  } else {
    body.innerHTML = `<p>Activa los avisos para enterarte de pedidos nuevos y de ramos por salir.</p>
      <p class="muted">En iPhone funcionan cuando VeMe está instalada en tu pantalla de inicio. Si la abriste en Safari sin instalarla, primero agrégala a tu pantalla de inicio y vuelve a entrar desde el ícono.</p>
      <div class="row"><button class="primary" id="notify-allow">Activar notificaciones</button><button class="ghost" id="notify-done">Ahora no</button></div>
      <div id="notify-msg" class="muted"></div>`;
    $('#notify-allow').onclick = async () => {
      try {
        const p = await Notification.requestPermission();
        if (p === 'granted') { refreshNotifyButtons(); $('#notify-msg').innerHTML = '<span class="notify-ok">✓ Avisos activados.</span>'; try { new Notification('VeMe Bodega Floral', { body: 'Prueba: los avisos están funcionando. 🌸' }); } catch { /* aviso de prueba opcional */ } }
        else { $('#notify-msg').textContent = 'No se activaron los avisos. Puedes intentarlo de nuevo cuando quieras.'; }
      } catch { $('#notify-msg').textContent = 'Este navegador no permite avisos.'; }
    };
  }
  const done = document.getElementById('notify-done'); if (done) done.onclick = closeNotifyModal;
  $('#notify-modal').classList.add('open');
}
$('#notify-close').onclick = closeNotifyModal;
$('#notify-modal').addEventListener('click', (e) => { if (e.target.id === 'notify-modal') closeNotifyModal(); });
$('#btn-owner-notify').onclick = openNotifyGuide;
$('#btn-worker-notify').onclick = openNotifyGuide;
refreshNotifyButtons();

// ---------- WhatsApp al cliente ----------
// Botón en las tarjetas de pedido (Bodega y Personal) y en las
// conversaciones: abre WhatsApp con el número del cliente y un mensaje
// formal ya escrito. Solo aparece cuando el pedido tiene un teléfono real:
// los pedidos manuales cuelgan del cliente compartido "Cliente externo"
// (teléfono 0000000000) y no muestran el botón.
function waNumber(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (!d || /^0+$/.test(d)) return '';
  if (d.length === 10) return '52' + d; // México, sin lada internacional
  if (d.length === 12 && d.startsWith('52')) return d;
  if (d.length === 11 && d.startsWith('1')) return '52' + d.slice(1);
  return d;
}
function waOrderText(o, name) {
  const who = (name || '').trim() || 'usted';
  const base = `Hola ${who}, le escribimos de VeMe Bodega Floral 🌸 sobre su pedido #${o.id}`;
  const dt = o.delivery_datetime || o.delivery_date;
  if (o.kind === 'mayoreo') {
    if (dt) {
      const d = parseDateValue(dt);
      if (d && d.getDay() === 4) return `${base}. Hemos recibido su pedido; su flor estará disponible a partir del jueves.`;
      return `${base}. Hemos recibido su pedido; su flor estará disponible el ${fmtDateLong(dt)}.`;
    }
    return `${base}. Hemos recibido su pedido; su flor estará disponible a partir del jueves.`;
  }
  if (dt) return `${base}. Entrega: ${fmtDateTime(dt)}. Quedamos a sus órdenes.`;
  return `${base}. Quedamos a sus órdenes.`;
}
function waButton(phone, text) {
  const num = waNumber(phone);
  if (!num) return '';
  return ` <a class="ghost" style="display:inline-block;text-decoration:none;background:#25d366;color:#fff;border-color:#25d366" href="https://wa.me/${num}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">💬 WhatsApp</a>`;
}
async function renderOwnerBadges() {
  try {
    const { requests } = await apiOwner('/api/authorization-requests');
    const pend = requests.filter((r) => r.status === 'pendiente').length;
    const b = $('#badge-solicitudes');
    b.style.display = pend ? '' : 'none'; b.textContent = pend;
    const { conversations } = await apiOwner('/api/conversations/staff');
    const unatt = conversations.filter((c) => c.open && !c.attendant_name).length;
    const bc = $('#badge-conversaciones');
    bc.style.display = unatt ? '' : 'none'; bc.textContent = unatt;
    const { notifications } = await apiOwner('/api/notifications/owner');
    const unread = notifications.filter((n) => !n.read);
    unread.forEach(maybeBrowserNotify);
    $('#owner-alerts').innerHTML = unread.length ? unread.slice(0, 5).map((n) => `<div class="amber"><b>${esc(n.title)}</b><br>${esc(n.body)}</div>`).join('') : '';
    $('#owner-badge').innerHTML = unread.length ? `<span class="count-badge">${unread.length} aviso${unread.length === 1 ? '' : 's'}</span>` : '';
  } catch { /* sin sesión de dueño */ }
}
document.querySelectorAll('[data-owner-view]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-owner-view]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    renderOwnerView(b.dataset.ownerView);
  };
});
async function renderOwnerView(view) {
  const box = $('#owner-view');
  box.innerHTML = '<p class="muted">Cargando…</p>';
  try {
    if (view === 'pedidos') {
      // Defensa: si la API devolviera un pedido nulo o roto, se descarta aquí
      // para que no rompa el filtrado ni el agrupado de abajo.
      const { orders: rawOrders } = await apiOwner('/api/orders');
      const orders = (rawOrders || []).filter((o) => o && typeof o === 'object');
      orders.forEach((o) => { orderById[o.id] = o; });
      const may = orders.filter((o) => o.kind === 'mayoreo');
      const men = orders.filter((o) => o.kind !== 'mayoreo');
      // Una tarjeta por pedido, con red de seguridad: si UN pedido trae datos
      // raros y su tarjeta falla, se muestra una tarjeta de error en su lugar
      // y el resto del panel (incluido el formulario manual) sigue apareciendo.
      const renderCard = (o) => { try {
        const who = o.channel ? (o.requester_name || o.client?.name || '') : (o.client?.shop_name || o.client?.name || '');
        const chip = o.channel ? ` · <span class="chip">${o.kind === 'mayoreo' ? 'Manual mayoreo' : 'Manual'} · ${esc(o.channel)}</span>` : '';
        return `<div class="card"><b>#${o.id}</b> · ${kindLabel(o.kind)} · ${esc(o.status)}${chip}${fmtTime(o.delivery_datetime) ? ` · <span class="chip">⏰ ${esc(fmtTime(o.delivery_datetime))}</span>` : ''} · ${esc(who)} · ${esc(o.clientPhone || o.client?.phone || '')}
        <div class="muted">${o.items.map((i) => `${fmtQty(i.qty)} ${esc(i.label)}`).join(' · ') || esc(o.description || '')}</div>
        ${o.noteLines && o.noteLines.length ? `<div class="muted">Nota: ${o.noteLines.map((l) => `${fmtQty(l.qty)} × ${esc(l.label)} $${Number(l.unit_price).toFixed(2)}`).join(' · ')} · <b>Total: $${o.noteLines.reduce((s, l) => s + l.qty * l.unit_price, 0).toFixed(2)}</b></div>` : '<div class="muted">Nota con precios: por confirmar.</div>'}
        <div class="muted">Entrega: ${fmtDateTime(o.delivery_datetime || o.delivery_date)} · ${esc(o.delivery_address || '')} · Recibe: ${esc(o.recipient_name || '')}</div>
        ${o.ramoPhoto ? `<img src="${esc(o.ramoPhoto)}" class="order-photo" alt="Ramo del pedido">` : ''}
        <div class="order-photos" id="photos-own-${o.id}"></div>
        <div class="muted">Tomado por: ${esc(o.taken_by || 'nadie')} · Entregado por: ${esc(o.delivered_by || '—')}</div>
        ${o.channel && o.registered_by ? `<div class="muted">Registrado por: ${esc(o.registered_by)}</div>` : ''}
        <div class="row"><select id="st-${o.id}">${['nuevo', 'confirmado', 'en_preparacion', 'listo', 'entregado', 'cancelado'].map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <button class="ghost" onclick="setStatus(${o.id})">Cambiar estatus</button>
        <button class="ghost" onclick="editNota(${o.id})">Nota / precios</button>${o.noteLines && o.noteLines.length ? ` <button class="ghost" onclick="printNotaOwner(${o.id})">🖨️ Imprimir nota</button>` : ''}${waButton(o.clientPhone || o.client?.phone, waOrderText(o, who))}${o.editable ? ` <button class="ghost" onclick="editManualOrder(${o.id},'own')">Editar</button>` : ''}</div>
        <div id="nota-edit-${o.id}"></div>
        <div id="edit-own-${o.id}"></div></div>`;
      } catch (e) { console.error('No se pudo mostrar el pedido #' + (o && o.id), e); return `<div class="card"><b>#${o && o.id}</b> · No se pudo mostrar este pedido.</div>`; } };
      const renderList = (list) => list.map(renderCard).join('') || '<p class="muted">Sin pedidos.</p>';
      // Menudeo y arreglos, organizados por día y dentro de cada día por hora
      // de entrega (la hora se ve como encabezado "⏰ 10:00"; los pedidos sin
      // hora quedan bajo "Sin hora"). Mayoreo sigue con su lista simple.
      const renderMenudeo = (list) => {
        if (!list.length) return '<p class="muted">Sin pedidos.</p>';
        const days = {};
        sortByDelivery(list).forEach((o) => { const k = dayLabel(o); (days[k] = days[k] || []).push(o); });
        return Object.entries(days).map(([day, dayList]) => { try {
          const hours = {};
          dayList.forEach((o) => { const h = hourLabel(o); (hours[h] = hours[h] || []).push(o); });
          const hourKeys = Object.keys(hours).sort((a, b) => {
            if (a === 'Sin hora') return 1;
            if (b === 'Sin hora') return -1;
            return a.localeCompare(b);
          });
          return `<div class="day-group"><h3>${esc(day)}</h3>` +
            hourKeys.map((h) => `<h4 class="hour-group">⏰ ${esc(h)}</h4>` + renderList(hours[h])).join('') +
            '</div>';
        } catch (e) { console.error('No se pudieron agrupar los pedidos de ' + day, e); return `<div class="day-group"><h3>${esc(day)}</h3>` + renderList(dayList) + '</div>'; } }).join('');
      };
      // Las listas se arman antes de pintar: si algo fallara al agrupar, el
      // formulario manual se muestra de todos modos (nunca se queda la
      // pantalla en "Cargando…" por un pedido con datos raros).
      let mayHtml = '<p class="muted">Sin pedidos.</p>';
      let menHtml = '<p class="muted">Sin pedidos.</p>';
      try { mayHtml = renderList(may); menHtml = renderMenudeo(men); } catch (e) { console.error('No se pudieron mostrar los pedidos', e); }
      box.innerHTML = `<div class="card"><h3>Registrar pedido manual</h3>
        <p class="muted">Para pedidos que llegan fuera de la página (Messenger, WhatsApp, tienda). Quedan guardados como un pedido más: aparecen aquí en Pedidos, y en Historial cuando se marcan entregados. No aparecen en la Lista de compra ni en Repartición (los de mayoreo sí); si hace falta flor, se agrega con el botón de flor de VeMe en la Lista de compra.</p>
        <div class="row"><input id="mo-client" placeholder="Cliente (ej. Lorena Elías)" style="max-width:220px">
        <input id="mo-phone" type="tel" placeholder="Teléfono / WhatsApp (opcional)" style="max-width:190px">
        <select id="mo-channel" style="max-width:160px"><option>Messenger</option><option>WhatsApp</option><option>Tienda</option><option>Otro</option></select></div>
        <div class="row"><input id="mo-product" placeholder="Producto / descripción (ej. Ramo de 50 rosas)" style="flex:1;min-width:220px"></div>
        <div class="row"><input id="mo-qty" type="number" min="1" step="1" value="1" placeholder="Cantidad de arreglos" title="Cantidad de arreglos o ramos" style="max-width:150px">
        <input id="mo-ramo" type="number" min="0" step="0.01" placeholder="Precio unitario ($)" style="max-width:170px">
        <input id="mo-subtotal" type="number" placeholder="Total arreglos ($)" title="Total de los arreglos (cantidad × precio unitario)" readonly style="max-width:170px"></div>
        <div class="row"><input id="mo-delivery" type="number" min="0" step="0.01" placeholder="Costo de envío ($)" value="0" style="max-width:170px">
        <input id="mo-total" type="number" placeholder="Total ($)" readonly style="max-width:170px"></div>
        <div class="row"><input id="mo-date" type="date" style="max-width:180px">
        <input id="mo-time" type="time" placeholder="Hora de entrega" style="max-width:140px" title="Hora de entrega (opcional)">
        <select id="mo-status" style="max-width:160px"><option value="nuevo">Pendiente</option><option value="entregado">Entregado</option></select></div>
        <div class="row"><input id="mo-notes" placeholder="Notas (opcional)" style="flex:1;min-width:220px"></div>
        <div class="row"><button class="primary" onclick="submitManualOrder()">Registrar pedido</button></div>
        <div class="row"><button class="ghost" onclick="toggleManualMayoreo()">Agregar pedido para mayoreo</button></div>
        <div id="mo-mayoreo-form" style="display:none">
        <h4>Pedido manual de mayoreo</h4>
        <p class="muted">Para pedidos de mayoreo que llegan fuera de la página (Messenger, WhatsApp, tienda). Las flores quedan con precio por confirmar: el dueño pone los precios en la nota, como con los pedidos de mayoreo de la página.</p>
        <div class="row"><input id="mmo-client" placeholder="Cliente / florería (ej. Florería Rosas)" style="max-width:220px">
        <input id="mmo-phone" type="tel" placeholder="Teléfono / WhatsApp (opcional)" style="max-width:190px">
        <select id="mmo-channel" style="max-width:160px"><option>Messenger</option><option>WhatsApp</option><option>Tienda</option><option>Otro</option></select></div>
        <div class="row"><button class="ghost" id="mmo-catalog-btn" type="button" onclick="toggleManualCatalog('mmo')">🌸 Ver catálogo</button></div>
        <div id="mmo-catalog" style="display:none"></div>
        <div class="row"><textarea id="mmo-list" rows="6" placeholder="Escribe el pedido como lista, una flor por línea:&#10;1 Roxana&#10;2 Astromelias&#10;5 gipso" style="flex:1;min-width:240px"></textarea></div>
        <div id="mmo-rows"></div>
        <div class="row"><button class="ghost" onclick="addManualMayoreoRow('mmo')">+ Agregar flor</button></div>
        <div class="row"><input id="mmo-date" type="date" style="max-width:180px" title="Fecha de entrega (opcional)">
        <select id="mmo-status" style="max-width:160px"><option value="nuevo">Pendiente</option><option value="entregado">Entregado</option></select></div>
        <div class="row"><input id="mmo-notes" placeholder="Notas (opcional)" style="flex:1;min-width:220px"></div>
        <div class="row"><button class="primary" onclick="submitManualMayoreoOrder()">Registrar pedido de mayoreo</button></div>
        <div id="mmo-msg" class="muted"></div></div>
        <div id="mo-msg" class="muted"></div></div>
        <h3>Mayoreo · Tengo Florería</h3>${mayHtml}<h3>Menudeo y arreglos</h3>${menHtml}`;
      const calcMoTotal = () => { const sub = (Math.max(1, Math.floor(Number($('#mo-qty').value)) || 1)) * (Number($('#mo-ramo').value) || 0); const st = document.getElementById('mo-subtotal'); if (st) st.value = sub.toFixed(2); const t = document.getElementById('mo-total'); if (t) t.value = (sub + (Number($('#mo-delivery').value) || 0)).toFixed(2); };
      $('#mo-qty').oninput = calcMoTotal; $('#mo-ramo').oninput = calcMoTotal; $('#mo-delivery').oninput = calcMoTotal; calcMoTotal();
      orders.forEach((o) => loadOwnerOrderPhotos(o));
    } else if (view === 'historial') {
      const { orders: rawDelivered } = await apiOwner('/api/orders/delivered');
      const orders = (rawDelivered || []).filter((o) => o && typeof o === 'object');
      box.innerHTML = `<h3>Historial — entregados y cancelados</h3><p class="muted">Si un pedido se marcó entregado o cancelado por error, cambia su estatus aquí y vuelve a Pedidos.</p>` + (orders.map((o) => {
        // Entregados muestran quién/cuándo los entregó; cancelados y
        // devueltos solo su estatus (no tienen datos de entrega).
        const stateText = o.status === 'entregado'
          ? `entregado ${fmtDateTime(o.delivered_at)} por ${esc(o.delivered_by || '')}`
          : esc(o.status);
        return `<div class="card"><b>#${o.id}</b> · ${kindLabel(o.kind)} · ${stateText} · ${esc(o.client?.shop_name || o.client?.name || '')}${o.channel && o.registered_by ? ` · Registrado por: ${esc(o.registered_by)}` : ''}${fmtTime(o.delivery_datetime) ? ` · <span class="chip">⏰ ${esc(fmtTime(o.delivery_datetime))}</span>` : ''}
        <div class="muted">Entrega: ${fmtDateTime(o.delivery_datetime || o.delivery_date)}</div>
        ${o.noteLines && o.noteLines.length ? `<div class="muted">Nota: ${o.noteLines.map((l) => `${fmtQty(l.qty)} × ${esc(l.label)} $${Number(l.unit_price).toFixed(2)}`).join(' · ')} · <b>Total: $${o.noteLines.reduce((s, l) => s + l.qty * l.unit_price, 0).toFixed(2)}</b></div>` : ''}
        <div class="row"><select id="st-${o.id}">${['nuevo', 'confirmado', 'en_preparacion', 'listo', 'entregado', 'cancelado'].map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <button class="ghost" onclick="setStatus(${o.id},'historial')">Cambiar estatus</button>${o.noteLines && o.noteLines.length ? `<button class="ghost" onclick="printNotaOwner(${o.id})">🖨️ Imprimir nota</button>` : ''}</div></div>`;
      }).join('') || '<p class="muted">Sin entregas aún.</p>');
    } else if (view === 'solicitudes') {
      const { requests } = await apiOwner('/api/authorization-requests');
      box.innerHTML = `<h3>Solicitudes</h3>` + (requests.map((r) => `<div class="card"><b>#${r.id}</b> · ${esc(r.type)} · pedido #${r.order_id} · ${esc(r.worker_name)} · ${esc(r.status)}
        <div class="muted">${esc(r.reason || '')}</div>
        ${r.status === 'pendiente' ? `<div class="row"><button class="ghost" onclick="decideReq(${r.id},true)">Aprobar</button><button class="ghost" onclick="decideReq(${r.id},false)">Rechazar</button></div>` : ''}</div>`).join('') || '<p class="muted">Sin solicitudes.</p>');
    } else if (view === 'conversaciones') {
      const { conversations } = await apiOwner('/api/conversations/staff');
      box.innerHTML = `<h3>Conversaciones con clientes</h3>` + (conversations.map((c) => `<div class="card"><b>${esc(c.client_name)}</b> · ${esc(c.client_phone)} · ${c.attendant_name ? 'Atiende: ' + esc(c.attendant_name) : 'Sin atender'} · ${c.open ? 'Abierta' : 'Cerrada'}
        ${c.messages.map((m) => `<div><b>${esc(m.sender_name)}:</b> ${esc(m.body)}</div>`).join('')}
        ${c.open ? `<div class="row"><input id="owner-reply-${c.id}" placeholder="Responder…"><button class="ghost" onclick="ownerReply(${c.id})">Enviar</button>
        <button class="ghost" onclick="ownerCloseConv(${c.id})">Cerrar conversación</button>${waButton(c.client_phone, `Hola ${c.client_name}, le escribimos de VeMe Bodega Floral 🌸.`)}</div>` : ''}</div>`).join('') || '<p class="muted">Sin conversaciones.</p>');
    } else if (view === 'membresias') {
      const { memberships } = await apiOwner('/api/memberships');
      const planName = { plus: '🌸 Plus $500', premium: '💐 Premium $1,000', exclusivo: '👑 Exclusivo $1,500' };
      const cat = await apiOwner('/api/memberships/catalog').catch(() => ({ items: [] }));
      const gal = await api('/api/gallery', { noAuth: true }).catch(() => ({ items: [] }));
      const inCatalog = new Set((cat.items || []).map((i) => i.photo_url));
      box.innerHTML = `<h3>Ramos disponibles esta semana</h3>
        ${(cat.items || []).length ? `<div class="photo-grid">${(cat.items || []).map((i) => `<div class="photo-card">
          ${i.photo_url ? `<img src="${esc(i.photo_url)}" alt="${esc(i.title)}">` : '<div class="no-photo">💐</div>'}
          <h4>${esc(i.title)}</h4>
          <button class="ghost" style="width:100%" onclick="delCatalogItem(${i.id})">🗑️ Eliminar</button>
        </div>`).join('')}</div>` : '<p class="muted">Sin ramos esta semana. Agrégalos desde la galería 👇</p>'}
        <h3>Agregar desde la galería</h3>
        <p class="muted">Toca “Agregar” en la foto y queda disponible para los miembros.</p>
        <div class="photo-grid">${(gal.items || []).filter((g) => g.photo_url).map((g) => `<div class="photo-card">
          <img src="${esc(g.photo_url)}" alt="${esc(g.title)}">
          <h4>${esc(g.title)}</h4><div class="muted">${esc(g.section)}</div>
          <button class="primary" style="width:100%" ${inCatalog.has(g.photo_url) ? 'disabled' : ''} onclick="addFromGallery(this)" data-title="${esc(g.title)}" data-photo="${esc(g.photo_url)}">${inCatalog.has(g.photo_url) ? 'Ya está agregado' : '➕ Agregar'}</button>
        </div>`).join('') || '<p class="muted">La galería aún no tiene fotos.</p>'}</div>
        <h3>Membresías registradas en la app</h3>` + (memberships.map((m) => `<div class="card"><b>${esc(m.name)}</b> · ${planName[m.plan] || esc(m.plan)} · ${esc(m.status)}
        <div class="muted">${esc(m.phone)}${m.address ? ' · ' + esc(m.address) : ''} · registrado ${fmtDateTime(m.created_at)}</div>
        <div class="row">${['activa','pausada','cancelada'].map((st) => `<button class="ghost" onclick="setMembershipStatus(${m.id},'${st}')">${st}</button>`).join('')}</div></div>`).join('') || '<p class="muted">Aún no hay miembros registrados.</p>');
    } else if (view === 'reparto') {
      const d = await apiOwner('/api/distribution');
      // Tabla como la muestra de la libreta de Valentin: cada PEDIDO es
      // una hilera, cada FLOR es una columna, y en la casilla va cuántas
      // lleva ese pedido de esa flor. Así sucesivamente con todos los
      // pedidos y todas las flores, sin revolver ni buscar. VeMe es una
      // hilera más y abajo va el Total por flor.
      const m = repartoMatrix(d);
      const cellHtml = (parts) => parts.map((p) => `<label style="white-space:nowrap"><input type="checkbox" ${p.handed_out ? 'checked' : ''} onchange="${p.veme ? `markVemeHanded(${p.id},this)` : `markHanded(${p.order_id},'${esc(p.label)}',this)`}"> <span class="reparto-item${p.handed_out ? ' entregado' : ''}"><b>${fmtQty(p.qty)}</b>${p.unit_label && p.unit_label !== 'paquete' ? ` <span class="muted">${esc(p.unit_label)}</span>` : ''}</span></label>`).join('<br>');
      box.innerHTML = `<div class="row"><h3 style="margin:0">Repartición</h3><button class="ghost" onclick="printReparto()">🖨️ Imprimir</button></div>
        <div style="overflow-x:auto"><table>
        <tr><th>Pedido</th>${m.flowers.map((f) => `<th>${esc(f)}</th>`).join('')}</tr>
        ${m.rows.map((r) => `<tr><td style="white-space:nowrap"><b>${esc(r.name)}</b></td>${m.flowers.map((f) => `<td>${r.cells[f] ? cellHtml(r.cells[f]) : ''}</td>`).join('')}</tr>`).join('')}
        <tr><td><b>Total</b></td>${m.flowers.map((f) => `<td><b>${fmtQty(m.totals[f] || 0)}</b></td>`).join('')}</tr>
        </table></div>
        <p class="muted">Marca la casilla cuando entregues esa flor; se tacha en rojo.</p>`;
    } else if (view === 'lista') {
      const l = await apiOwner('/api/purchase-list');
      box.innerHTML = `<div class="row"><h3 style="margin:0">Lista de compra</h3><button class="ghost" onclick="printLista()">🖨️ Imprimir</button><button class="ghost" onclick="clearVemeList()">🗑️ Borrar lista anterior</button></div><table><tr><th>Flor</th><th>Cantidad</th><th>Pedidos</th></tr>
        ${l.items.map((i) => `<tr><td>${esc(i.label)}</td><td>${i.units.map((u) => `${fmtQty(u.qty)} ${esc(u.unit)}`).join(' · ')}</td><td>${i.orders === 0 ? 'VeMe' : i.orders}</td></tr>`).join('')}</table>
        <p class="muted">Las cantidades ya incluyen las flores de VeMe.</p>
        <h3>Flores de VeMe</h3>${l.vemeItems.map((i) => `<div>${fmtQty(i.qty)} ${esc(i.flower_name)} (${esc(i.unit_label)}) <button class="ghost" onclick="delVemeItem(${i.id})">Quitar</button></div>`).join('')}
        <div><textarea id="veme-list" rows="3" placeholder="6 mini gerberas&#10;10 rosas" style="width:100%;box-sizing:border-box"></textarea></div>
        <div class="row"><button class="ghost" id="btn-add-veme">Agregar flor de VeMe</button></div>
        <div class="row"><button class="ghost" id="lista-catalog-btn" type="button" onclick="toggleListaCatalog()">🌸 Ver catálogo</button></div>
        <div id="lista-catalog" style="display:none"></div>`;
      $('#btn-add-veme').onclick = async () => {
        // La lista se escribe renglón por renglón: "6 mini gerberas",
        // "10 rosas". Cada renglón se agrega a Flores de VeMe y se suma
        // con lo que ya hay (el servidor suma si la flor ya existe).
        const lines = $('#veme-list').value.split('\n').map((s) => s.trim()).filter(Boolean);
        for (const line of lines) {
          if (/^\d+$/.test(line)) continue;
          const m = line.match(/^(\d+)\s*[x×\-–•]?\s*(.+)$/);
          const item = m ? { flowerName: m[2].trim(), qty: Number(m[1]) } : { flowerName: line, qty: 1 };
          if (!item.flowerName) continue;
          await apiOwner('/api/purchase-list/owner-item', { body: item });
        }
        renderOwnerView('lista');
      };
      if (listaCatalogOpen) { const lb = $('#lista-catalog'); if (lb) { lb.style.display = ''; const lbtn = $('#lista-catalog-btn'); if (lbtn) lbtn.textContent = '🌸 Ocultar catálogo'; renderListaCatalog(); } }
    } else if (view === 'catalogo') {
      const { flowers: fl } = await apiOwner('/api/flowers/admin');
      box.innerHTML = `<h3>Catálogo y precios</h3><p class="muted">Los precios solo se ven aquí, en la bodega. En la página no se muestra ningún catálogo: todo se cotiza por mensaje y la nota lleva los precios finales.</p>` + fl.map((f) => `<div class="card"><b>${esc(f.name)}</b> — mayoreo $${f.mayoreo_price ?? '—'} · menudeo $${f.menudeo_price ?? '—'}
        <div class="row"><input id="pmay-${f.id}" type="number" placeholder="Precio mayoreo" value="${f.mayoreo_price ?? ''}" style="max-width:140px">
        <input id="pmen-${f.id}" type="number" placeholder="Precio menudeo" value="${f.menudeo_price ?? ''}" style="max-width:140px">
        <button class="ghost" onclick="saveFlower(${f.id},'${esc(f.name)}')">Guardar precios</button></div></div>`).join('')
        + `<div class="row"><input id="new-flower" placeholder="Nueva flor" style="max-width:180px"><button class="ghost" id="btn-new-flower">Agregar flor</button></div>`;
      $('#btn-new-flower').onclick = async () => {
        await apiOwner('/api/flowers', { body: { name: $('#new-flower').value } });
        renderOwnerView('catalogo');
      };
    } else if (view === 'equipo') {
      const { workers } = await apiOwner('/api/workers');
      box.innerHTML = `<h3>Panel de equipo</h3>` + workers.map((w) => `<div class="card"><b>${esc(w.name)}</b> · @${esc(w.username)} · ${w.active ? 'Activo' : 'Inactivo'}
        <div class="row"><button class="ghost" onclick="toggleWorker(${w.id},${!w.active})">${w.active ? 'Desactivar' : 'Activar'}</button>
        <button class="ghost" onclick="delWorker(${w.id},'${esc(w.name)}')">Eliminar</button></div></div>`).join('')
        + `<h3>Agregar usuario</h3><input id="w-name" placeholder="Nombre"><input id="w-user" placeholder="Usuario"><input id="w-pass" type="password" placeholder="Contraseña"><button class="primary" id="btn-add-worker">Agregar</button>`;
      $('#btn-add-worker').onclick = async () => {
        await apiOwner('/api/workers', { body: { name: $('#w-name').value, username: $('#w-user').value, password: $('#w-pass').value } });
        renderOwnerView('equipo');
      };
    }
  } catch (e) { box.innerHTML = '<p>' + esc(e.message) + '</p>'; }
}
async function loadOwnerOrderPhotos(o) {
  const box = document.getElementById(`photos-own-${o.id}`);
  if (!box || !(o.photos || []).length) return;
  for (const p of o.photos) {
    try {
      const d = await apiOwner(`/api/order-photos/${p.id}`);
      const img = document.createElement('img');
      img.src = d.dataUrl; img.alt = 'Foto de referencia';
      box.appendChild(img);
    } catch { /* foto no disponible */ }
  }
}
window.ownerReply = async (id) => {
  try {
    await apiOwner(`/api/conversations/${id}/reply`, { body: { message: document.getElementById('owner-reply-' + id).value } });
    renderOwnerView('conversaciones');
  } catch (e) { alert(e.message); }
};
window.ownerCloseConv = async (id) => {
  await apiOwner(`/api/conversations/${id}/close`, { method: 'POST' });
  renderOwnerView('conversaciones');
};
window.setStatus = async (id, view) => {
  // Antes fallaba en silencio: si el cambio no se guardaba (sesión vencida,
  // red, error del servidor) el botón parecía no hacer nada. Ahora avisa.
  try {
    const sel = document.getElementById('st-' + id);
    if (!sel) { alert('No se encontró el selector de estatus de este pedido.'); return; }
    await apiOwner(`/api/orders/${id}/status`, { method: 'PATCH', body: { status: sel.value } });
    renderOwnerView(view || 'pedidos');
  } catch (e) { alert(e.message); }
};
window.submitManualOrder = async () => {
  const msg = document.getElementById('mo-msg');
  try {
    const moDate = $('#mo-date').value || null;
    const moTime = $('#mo-time').value || null;
    const body = {
      clientName: $('#mo-client').value.trim(),
      clientPhone: ($('#mo-phone').value || '').trim(),
      channel: $('#mo-channel').value,
      product: $('#mo-product').value.trim(),
      quantity: Math.max(1, Math.floor(Number($('#mo-qty').value)) || 1),
      ramoAmount: Number($('#mo-ramo').value) || 0,
      deliveryAmount: Number($('#mo-delivery').value) || 0,
      deliveryDate: moDate,
      deliveryTime: moTime,
      // La hora solo se guarda si también hay fecha (mismo formato que el
      // formulario de ramos del cliente: "YYYY-MM-DDTHH:MM").
      deliveryDatetime: (moDate && moTime) ? `${moDate}T${moTime}` : null,
      status: $('#mo-status').value,
      notes: $('#mo-notes').value.trim(),
    };
    if (!body.clientName || !body.product) { if (msg) msg.textContent = 'Escribe el cliente y el producto.'; return; }
    const r = await apiOwner('/api/orders/manual', { body });
    alert(`Pedido manual #${r.order.id} registrado.`);
    renderOwnerView('pedidos');
  } catch (e) { if (msg) msg.textContent = e.message; else alert(e.message); }
};
window.submitStaffManualOrder = async () => {
  const msg = document.getElementById('smo-msg');
  try {
    const smoDate = $('#smo-date').value || null;
    const smoTime = $('#smo-time').value || null;
    const body = {
      clientName: $('#smo-client').value.trim(),
      clientPhone: ($('#smo-phone').value || '').trim(),
      channel: $('#smo-channel').value,
      product: $('#smo-product').value.trim(),
      quantity: Math.max(1, Math.floor(Number($('#smo-qty').value)) || 1),
      ramoAmount: Number($('#smo-ramo').value) || 0,
      deliveryAmount: Number($('#smo-delivery').value) || 0,
      deliveryDate: smoDate,
      deliveryTime: smoTime,
      // La hora solo se guarda si también hay fecha (mismo formato que el
      // formulario de ramos del cliente: "YYYY-MM-DDTHH:MM").
      deliveryDatetime: (smoDate && smoTime) ? `${smoDate}T${smoTime}` : null,
      status: $('#smo-status').value,
      notes: $('#smo-notes').value.trim(),
    };
    if (!body.clientName || !body.product) { if (msg) msg.textContent = 'Escribe el cliente y el producto.'; return; }
    const r = await apiStaff('/api/orders/manual-staff', { body });
    alert(`Pedido manual #${r.order.id} registrado.`);
    loadWorkerPanel();
  } catch (e) { if (msg) msg.textContent = e.message; else alert(e.message); }
};
// ---------- pedidos manuales de mayoreo ----------
// El formulario no está siempre visible: en la zona de pedidos manuales
// (dueño y personal) solo hay un botón "Agregar pedido para mayoreo" que
// lo muestra. Los renglones son iguales que los del formulario de mayoreo
// de los clientes (flor, cantidad, unidad, con sugerencias del catálogo).
const MM_UNITS = ['paquete', 'manojo', 'docena', 'caja', 'ramo', 'tallo'];
function manualMayoreoRowHtml(it) {
  // Sin `it` es un renglón vacío nuevo; con `it` viene ya lleno (al editar
  // un pedido manual de mayoreo, `it` es un renglón de order_items).
  const name = it ? (it.name || it.label || '') : '';
  const qty = it ? (it.qty ?? 1) : 1;
  const unit = it ? (it.unitLabel || it.unit_label || 'paquete') : 'paquete';
  return `<input class="mm-name" list="flower-suggestions" placeholder="Flor" style="max-width:200px" value="${esc(name)}">
    <input class="mm-qty" type="number" min="1" value="${esc(qty)}" style="max-width:90px">
    <select class="mm-unit" style="max-width:130px">${MM_UNITS.map((u) => `<option value="${u}"${u === unit ? ' selected' : ''}>${u}(s)</option>`).join('')}</select>
    <button class="ghost" onclick="this.parentElement.remove()">✕</button>`;
}
window.addManualMayoreoRow = (prefix) => {
  const div = document.createElement('div');
  div.className = 'row mm-row';
  div.innerHTML = manualMayoreoRowHtml();
  document.getElementById(prefix + '-rows').appendChild(div);
};
function toggleManualMayoreoForm(formId, prefix) {
  const f = document.getElementById(formId);
  if (!f) return;
  const show = f.style.display === 'none';
  f.style.display = show ? '' : 'none';
  if (show && !f.querySelector('.mm-row')) { for (let i = 0; i < 3; i++) addManualMayoreoRow(prefix); }
}
window.toggleManualMayoreo = () => toggleManualMayoreoForm('mo-mayoreo-form', 'mmo');
window.toggleStaffManualMayoreo = () => toggleManualMayoreoForm('smo-mayoreo-form', 'smmo');
function collectManualMayoreoItems(prefix) {
  const items = [];
  // Lo elegido en el catálogo de este formulario (Bodega/Personal); en los
  // formularios de edición no hay catálogo.
  const qty = manualCatalogQty(prefix);
  if (qty) {
    catalogFlowers.forEach((f) => {
      const q = qty[f.id] || 0;
      if (q > 0) items.push({ name: f.name, qty: q, unitLabel: f.unit_label || 'paquete' });
    });
  }
  const listEl = document.getElementById(prefix + '-list');
  if (listEl) {
    listEl.value.split('\n').forEach((line) => {
      const t = line.trim();
      if (!t) return;
      const m = t.match(/^(\d+)\s+(.+)$/);
      const q = m ? Number(m[1]) : 1;
      const name = (m ? m[2] : t).trim();
      if (!name || !q) return;
      const same = items.find((i) => normText(i.name) === normText(name) && i.unitLabel === 'paquete');
      if (same) same.qty += q; else items.push({ name, qty: q, unitLabel: 'paquete' });
    });
  }
  [...document.querySelectorAll('#' + prefix + '-rows .mm-row')].forEach((r) => {
    const name = r.querySelector('.mm-name').value.trim();
    const q = Number(r.querySelector('.mm-qty').value) || 0;
    const unitLabel = r.querySelector('.mm-unit').value;
    if (!name) return;
    const same = items.find((i) => normText(i.name) === normText(name) && i.unitLabel === unitLabel);
    if (same) same.qty += q; else items.push({ name, qty: q, unitLabel });
  });
  return items.filter((i) => i.name);
}
window.submitManualMayoreoOrder = async () => {
  const msg = document.getElementById('mmo-msg');
  try {
    const items = collectManualMayoreoItems('mmo');
    const body = {
      clientName: $('#mmo-client').value.trim(),
      clientPhone: ($('#mmo-phone').value || '').trim(),
      channel: $('#mmo-channel').value,
      items,
      deliveryDate: $('#mmo-date').value || null,
      status: $('#mmo-status').value,
      notes: $('#mmo-notes').value.trim(),
    };
    if (!body.clientName) { if (msg) msg.textContent = 'Escribe el cliente o florería.'; return; }
    if (!items.length) { if (msg) msg.textContent = 'Agrega al menos una flor.'; return; }
    const r = await apiOwner('/api/orders/manual-mayoreo', { body });
    alert(`Pedido manual de mayoreo #${r.order.id} registrado.`);
    for (const k in mmoCatalogQty) delete mmoCatalogQty[k];
    renderOwnerView('pedidos');
  } catch (e) { if (msg) msg.textContent = e.message; else alert(e.message); }
};
window.submitStaffManualMayoreoOrder = async () => {
  const msg = document.getElementById('smmo-msg');
  try {
    const items = collectManualMayoreoItems('smmo');
    const body = {
      clientName: $('#smmo-client').value.trim(),
      clientPhone: ($('#smmo-phone').value || '').trim(),
      channel: $('#smmo-channel').value,
      items,
      deliveryDate: $('#smmo-date').value || null,
      status: $('#smmo-status').value,
      notes: $('#smmo-notes').value.trim(),
    };
    if (!body.clientName) { if (msg) msg.textContent = 'Escribe el cliente o florería.'; return; }
    if (!items.length) { if (msg) msg.textContent = 'Agrega al menos una flor.'; return; }
    const r = await apiStaff('/api/orders/manual-mayoreo-staff', { body });
    alert(`Pedido manual de mayoreo #${r.order.id} registrado.`);
    for (const k in smmoCatalogQty) delete smmoCatalogQty[k];
    loadWorkerPanel();
  } catch (e) { if (msg) msg.textContent = e.message; else alert(e.message); }
};
// ---------- edición de pedidos manuales (solo 3 horas) ----------
// El botón "Editar" solo aparece en pedidos manuales dentro de las 3 horas
// desde su registro (o.editable, que calcula el servidor). El formulario es
// el mismo del registro manual, ya lleno con los datos del pedido; al
// guardar se actualiza el pedido y se vuelve a pintar el panel.
const EDIT_STATUSES = ['nuevo', 'confirmado', 'en_preparacion', 'listo', 'entregado', 'cancelado'];
function manualEditStatusOptions(current) {
  return EDIT_STATUSES.map((s) => `<option value="${s}"${s === current ? ' selected' : ''}>${s}</option>`).join('');
}
function manualEditFormHtml(o, prefix, where) {
  const channelOpts = ['Messenger', 'WhatsApp', 'Tienda', 'Otro'].map((c) => `<option${c === o.channel ? ' selected' : ''}>${c}</option>`).join('');
  const who = o.requester_name || o.clientName || o.client?.name || '';
  const head = `<h4>Editar pedido manual #${o.id}</h4>
    <p class="muted">Solo se puede editar dentro de las 3 horas después de registrarlo.</p>
    <div class="row"><input id="${prefix}-client" value="${esc(who)}" placeholder="Cliente" style="max-width:220px">
    <input id="${prefix}-phone" type="tel" value="${esc(o.client_phone || '')}" placeholder="Teléfono / WhatsApp (opcional)" style="max-width:190px">
    <select id="${prefix}-channel" style="max-width:160px">${channelOpts}</select></div>`;
  const foot = `<div class="row"><button class="primary" onclick="saveManualEdit(${o.id},'${o.kind === 'mayoreo' ? 'mayoreo' : 'menudeo'}','${prefix}')">Guardar cambios</button>
    <button class="ghost" onclick="document.getElementById('edit-${where}-${o.id}').innerHTML=''">Cancelar</button></div>
    <div id="${prefix}-msg" class="muted"></div>`;
  if (o.kind !== 'mayoreo') {
    const ramo = (o.noteLines || []).find((l) => l.label !== 'Envío a domicilio');
    const envio = (o.noteLines || []).find((l) => l.label === 'Envío a domicilio');
    return head + `
    <div class="row"><input id="${prefix}-product" value="${esc(o.description || '')}" placeholder="Producto / descripción" style="flex:1;min-width:220px"></div>
    <div class="row"><input id="${prefix}-qty" type="number" min="1" step="1" value="${ramo ? ramo.qty : 1}" placeholder="Cantidad de arreglos" title="Cantidad de arreglos o ramos" style="max-width:150px">
    <input id="${prefix}-ramo" type="number" min="0" step="0.01" placeholder="Precio unitario ($)" value="${ramo ? ramo.unit_price : ''}" style="max-width:170px">
    <input id="${prefix}-subtotal" type="number" placeholder="Total arreglos ($)" title="Total de los arreglos (cantidad × precio unitario)" readonly style="max-width:170px"></div>
    <div class="row"><input id="${prefix}-delivery" type="number" min="0" step="0.01" placeholder="Costo de envío ($)" value="${envio ? envio.unit_price : 0}" style="max-width:170px">
    <input id="${prefix}-total" type="number" placeholder="Total ($)" readonly style="max-width:170px"></div>
    <div class="row"><input id="${prefix}-date" type="date" value="${esc(o.delivery_date || '')}" style="max-width:180px">
    <input id="${prefix}-time" type="time" value="${esc(fmtTime(o.delivery_datetime))}" style="max-width:140px" title="Hora de entrega (opcional)">
    <select id="${prefix}-status" style="max-width:160px">${manualEditStatusOptions(o.status)}</select></div>
    <div class="row"><input id="${prefix}-notes" value="${esc(o.notes || '')}" placeholder="Notas (opcional)" style="flex:1;min-width:220px"></div>
    ${foot}`;
  }
  const rows = (o.items || []).map((it) => `<div class="row mm-row">${manualMayoreoRowHtml(it)}</div>`).join('');
  return head + `
    <div id="${prefix}-rows">${rows}</div>
    <div class="row"><button class="ghost" onclick="addManualMayoreoRow('${prefix}')">+ Agregar flor</button></div>
    <div class="row"><input id="${prefix}-date" type="date" value="${esc(o.delivery_date || '')}" style="max-width:180px" title="Fecha de entrega (opcional)">
    <select id="${prefix}-status" style="max-width:160px">${manualEditStatusOptions(o.status)}</select></div>
    <div class="row"><input id="${prefix}-notes" value="${esc(o.notes || '')}" placeholder="Notas (opcional)" style="flex:1;min-width:220px"></div>
    ${foot}`;
}
window.editManualOrder = (id, where) => {
  const o = orderById[id];
  const box = document.getElementById(`edit-${where}-${id}`);
  if (!o || !box) return;
  const prefix = `e-${where}-${id}`;
  box.innerHTML = manualEditFormHtml(o, prefix, where);
  // Total de arreglos (cantidad × precio unitario) y total con envío,
  // igual que en el formulario de registro.
  const qtyEl = document.getElementById(prefix + '-qty');
  if (qtyEl) {
    const calc = () => {
      const sub = (Math.max(1, Math.floor(Number(qtyEl.value)) || 1)) * (Number(document.getElementById(prefix + '-ramo').value) || 0);
      document.getElementById(prefix + '-subtotal').value = sub.toFixed(2);
      document.getElementById(prefix + '-total').value = (sub + (Number(document.getElementById(prefix + '-delivery').value) || 0)).toFixed(2);
    };
    ['-qty', '-ramo', '-delivery'].forEach((sfx) => { document.getElementById(prefix + sfx).oninput = calc; });
    calc();
  }
};
window.saveManualEdit = async (id, kind, prefix) => {
  const msg = document.getElementById(prefix + '-msg');
  const isStaff = prefix.startsWith('e-staff-');
  try {
    let body;
    if (kind === 'mayoreo') {
      const items = collectManualMayoreoItems(prefix);
      body = {
        clientName: $(`#${prefix}-client`).value.trim(),
        clientPhone: ($(`#${prefix}-phone`).value || '').trim(),
        channel: $(`#${prefix}-channel`).value,
        items,
        deliveryDate: $(`#${prefix}-date`).value || null,
        status: $(`#${prefix}-status`).value,
        notes: $(`#${prefix}-notes`).value.trim(),
      };
      if (!body.clientName) { if (msg) msg.textContent = 'Escribe el cliente o florería.'; return; }
      if (!items.length) { if (msg) msg.textContent = 'Agrega al menos una flor.'; return; }
    } else {
      const eDate = $(`#${prefix}-date`).value || null;
      const eTime = $(`#${prefix}-time`).value || null;
      body = {
        clientName: $(`#${prefix}-client`).value.trim(),
        clientPhone: ($(`#${prefix}-phone`).value || '').trim(),
        channel: $(`#${prefix}-channel`).value,
        product: $(`#${prefix}-product`).value.trim(),
        quantity: Math.max(1, Math.floor(Number($(`#${prefix}-qty`).value)) || 1),
        ramoAmount: Number($(`#${prefix}-ramo`).value) || 0,
        deliveryAmount: Number($(`#${prefix}-delivery`).value) || 0,
        deliveryDate: eDate,
        deliveryTime: eTime,
        // La hora solo se guarda si también hay fecha (igual que al registrar).
        deliveryDatetime: (eDate && eTime) ? `${eDate}T${eTime}` : null,
        status: $(`#${prefix}-status`).value,
        notes: $(`#${prefix}-notes`).value.trim(),
      };
      if (!body.clientName || !body.product) { if (msg) msg.textContent = 'Escribe el cliente y el producto.'; return; }
    }
    const url = `/api/orders/${id}/edit-manual${isStaff ? '-staff' : ''}`;
    await (isStaff ? apiStaff(url, { body }) : apiOwner(url, { body }));
    alert('Pedido actualizado.');
    if (isStaff) loadWorkerPanel(); else renderOwnerView('pedidos');
  } catch (e) { if (msg) msg.textContent = e.message; else alert(e.message); }
};
window.editNota = async (id) => {
  const box = document.getElementById('nota-edit-' + id);
  // La nota guardada se carga en el cuadro para verla y corregirla: antes
  // siempre abría vacío y no se veía lo ya guardado.
  const o = orderById[id];
  const saved = (o && o.noteLines && o.noteLines.length)
    ? o.noteLines.map((l) => `${l.qty}, ${l.label}, ${l.unit_price}`).join('\n')
    : '';
  box.innerHTML = `<textarea id="nota-lines-${id}" rows="3" placeholder="Una línea por renglón: cantidad, flor, precio — ej. 50, Rosas, 9">${esc(saved)}</textarea>
    <div class="row"><button class="ghost" onclick="saveNota(${id},false)">Guardar nota</button>
    <button class="primary" onclick="saveNota(${id},true)">Guardar y enviar al cliente</button>
    <button class="ghost" onclick="printNotaOwner(${id})">Imprimir nota</button></div>`;
};
window.saveNota = async (id, send) => {
  const lines = document.getElementById('nota-lines-' + id).value.split('\n').filter(Boolean).map((ln) => {
    const [qty, label, price] = ln.split(',').map((s) => s.trim());
    return { qty: Number(qty), label, unitPricePesos: Number(price) };
  });
  await apiOwner(`/api/orders/${id}/nota`, { body: { lines, send } });
  alert(send ? 'Nota enviada al cliente.' : 'Nota guardada.');
  renderOwnerView('pedidos');
};
window.printNotaOwner = async (id) => {
  // Look in active orders and in Historial (delivered orders leave Pedidos).
  const { orders } = await apiOwner('/api/orders');
  const { orders: delivered } = await apiOwner('/api/orders/delivered');
  const o = orders.concat(delivered).find((x) => x.id === id);
  if (!o || !o.noteLines.length) { alert('Primero guarda la nota con precios.'); return; }
  if (window.jspdf) { downloadNotaPdf(o); return; }
  const w = window.open('', '_blank');
  if (!w) { alert('Permite las ventanas emergentes para imprimir la nota.'); return; }
  w.document.write(`<html><head><title>Nota VeMe #${o.id}</title><style>body{font-family:system-ui,sans-serif;padding:24px}h1{color:#bc3a72}</style></head>
    <body><h1>🌸 VeMe Bodega Floral</h1><pre>${esc(notaText(o))}</pre><script>window.print()<\/script></body></html>`);
  w.document.close();
};
window.delVemeItem = async (id) => { await apiOwner(`/api/purchase-list/owner-item/${id}`, { method: 'DELETE' }); renderOwnerView('lista'); };
// Borra TODO de la Lista de compra (la lista anterior): Flores de VeMe
// y flores de pedidos de clientes en la lista, para empezar de cero.
// Pide confirmación porque no se puede deshacer; los pedidos en sí
// siguen en Pedidos y en Repartición.
window.clearVemeList = async () => {
  if (!confirm('¿Borrar TODO de la Lista de compra? Se quitan las Flores de VeMe y también las flores de los pedidos de clientes que salen en la lista, para empezar de cero. Los pedidos siguen guardados en Pedidos; solo la lista queda limpia.')) return;
  await apiOwner('/api/purchase-list/owner-items', { method: 'DELETE' });
  renderOwnerView('lista');
};
// Imprimir descarga el archivo en PDF con la fecha en el nombre, por
// ejemplo lista-de-compra-2026-12-07.pdf, para mandarlo a imprimir.
// Si la librería PDF no cargó (sin internet), se abre la ventana de
// imprimir de antes como respaldo.
function pdfStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function pdfFechaLarga() {
  return new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function newPdfDoc(title, opts = {}) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF(opts);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(188, 58, 114);
  doc.text('VeMe Bodega Floral', 14, 16);
  doc.setTextColor(40, 40, 40); doc.setFontSize(13);
  doc.text(title, 14, 25);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(100, 100, 100);
  doc.text(pdfFechaLarga(), 14, 32);
  doc.setTextColor(40, 40, 40);
  return doc;
}
function pdfLines(doc, text, y) {
  const lines = String(text).split('\n').flatMap((ln) => doc.splitTextToSize(ln, 180));
  lines.forEach((ln) => { if (y > 275) { doc.addPage(); y = 16; } doc.text(ln, 14, y); y += 6; });
  return y;
}
function downloadNotaPdf(o) {
  const doc = newPdfDoc(`Nota VeMe #${o.id}`);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11);
  pdfLines(doc, notaText(o).replace('🌸 ', ''), 40);
  doc.save(`nota-veme-${o.id}-${pdfStamp()}.pdf`);
}
function printDoc(title, bodyHtml, pageCss = '') {
  const w = window.open('', '_blank');
  if (!w) { alert('Permite las ventanas emergentes para imprimir.'); return; }
  w.document.write(`<html><head><title>${esc(title)} · VeMe</title><style>@page{${pageCss}}body{font-family:system-ui,sans-serif;padding:24px;color:#222}h1{color:#bc3a72}h2{margin:4px 0 2px}table{border-collapse:collapse;width:100%;margin-top:12px}td,th{border:1px solid #ccc;padding:6px 8px;text-align:left}ul{margin:4px 0 12px}</style></head><body><h1>🌸 VeMe Bodega Floral</h1><h2>${esc(title)}</h2><p>${esc(pdfFechaLarga())}</p>${bodyHtml}<script>window.print()<\/script></body></html>`);
  w.document.close();
}
window.printLista = async () => {
  const l = await apiOwner('/api/purchase-list');
  // La tabla ya trae todo sumado (pedidos + VeMe), así que se imprime
  // solo la tabla: si se agregara la sección de VeMe aparte, se contaría doble.
  const ord = (i) => (i.orders === 0 ? 'VeMe' : String(i.orders));
  const qtyText = (i) => i.units.map((u) => `${fmtQty(u.qty)} ${u.unit}`).join(' · ');
  if (!window.jspdf) {
    const rows = l.items.map((i) => `<tr><td>${esc(i.label)}</td><td>${esc(qtyText(i))}</td><td>${ord(i)}</td></tr>`).join('');
    printDoc('Lista de compra', `<table><tr><th>Flor</th><th>Cantidad</th><th>Pedidos</th></tr>${rows}</table>`);
    return;
  }
  const doc = newPdfDoc('Lista de compra');
  doc.autoTable({ startY: 38, head: [['Flor', 'Cantidad', 'Pedidos']], body: l.items.map((i) => [i.label, qtyText(i), ord(i)]) });
  doc.save(`lista-de-compra-${pdfStamp()}.pdf`);
};
// Arma la tabla de Repartición: hileras = pedidos (y VeMe), columnas =
// flores, casilla = cuántas lleva ese pedido de esa flor.
function repartoMatrix(d) {
  const flowers = [];
  const addFlower = (f) => { if (!flowers.includes(f)) flowers.push(f); };
  d.portions.forEach((p) => addFlower(p.label));
  d.vemePortions.forEach((p) => addFlower(p.flower_name));
  flowers.sort((a, b) => a.localeCompare(b, 'es'));
  const rows = [];
  const byOrder = {};
  d.portions.forEach((p) => {
    if (!byOrder[p.order_id]) { byOrder[p.order_id] = { name: `Pedido #${p.order_id} · ${p.client_name}`, cells: {} }; rows.push(byOrder[p.order_id]); }
    (byOrder[p.order_id].cells[p.label] = byOrder[p.order_id].cells[p.label] || []).push(p);
  });
  rows.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
  if (d.vemePortions.length) {
    const vemeRow = { name: 'VeMe', cells: {} };
    d.vemePortions.forEach((p) => { (vemeRow.cells[p.flower_name] = vemeRow.cells[p.flower_name] || []).push({ ...p, veme: true, label: p.flower_name }); });
    rows.push(vemeRow);
  }
  const totals = {};
  rows.forEach((r) => Object.entries(r.cells).forEach(([f, parts]) => { totals[f] = (totals[f] || 0) + parts.reduce((sum, p) => sum + Number(p.qty), 0); }));
  return { flowers, rows, totals };
}
window.printReparto = async () => {
  const d = await apiOwner('/api/distribution');
  const m = repartoMatrix(d);
  const cellText = (parts) => parts.map((p) => `${fmtQty(p.qty)}${p.unit_label && p.unit_label !== 'paquete' ? ' ' + p.unit_label : ''}${p.handed_out ? ' (entregado)' : ''}`).join(' + ');
  const head = ['Pedido', ...m.flowers];
  const body = m.rows.map((r) => [r.name, ...m.flowers.map((f) => (r.cells[f] ? cellText(r.cells[f]) : ''))]);
  body.push(['Total', ...m.flowers.map((f) => fmtQty(m.totals[f] || 0))]);
  if (!window.jspdf) {
    const html = `<table style="font-size:10px;page-break-inside:avoid"><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${body.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;
    printDoc('Repartición', html, 'size:legal landscape;margin:8mm');
    return;
  }
  // Toda la Repartición en UNA sola hoja: oficio horizontal, letra y
  // columnas ajustadas según cuántas flores y pedidos haya.
  const doc = newPdfDoc('Repartición', { orientation: 'landscape', format: 'legal' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const cols = head.length;
  const firstColW = Math.min(48, Math.max(30, (pageW - 16) * 0.16));
  const colW = (pageW - 16 - firstColW) / Math.max(1, cols - 1);
  const fontByCols = cols <= 12 ? 10 : cols <= 18 ? 8.5 : cols <= 26 ? 7 : cols <= 36 ? 6 : 5;
  const fontByRows = body.length <= 14 ? 10 : body.length <= 22 ? 8.5 : body.length <= 32 ? 7 : 6;
  const fontSize = Math.min(fontByCols, fontByRows);
  doc.autoTable({
    startY: 38,
    head: [head],
    body,
    tableWidth: pageW - 16,
    margin: { left: 8, right: 8, top: 38, bottom: 8 },
    pageBreak: 'avoid',
    styles: { fontSize, cellPadding: 1.2, overflow: 'linebreak', valign: 'middle' },
    headStyles: { fontSize, cellPadding: 1.2 },
    columnStyles: { 0: { cellWidth: firstColW, fontStyle: 'bold' } },
    didParseCell: (data) => { if (data.column.index > 0) data.cell.styles.cellWidth = colW; },
  });
  doc.save(`reparticion-${pdfStamp()}.pdf`);
};
window.markHanded = async (orderId, key, el) => { await apiOwner('/api/distribution/handed-out', { body: { orderId, flowerKey: key, handedOut: el.checked } }); el.closest('label').querySelector('.reparto-item').classList.toggle('entregado', el.checked); };
window.markVemeHanded = async (id, el) => { await apiOwner('/api/distribution/owner-handed-out', { body: { id, handedOut: el.checked } }); el.closest('label').querySelector('.reparto-item').classList.toggle('entregado', el.checked); };
window.saveFlower = async (id, name) => {
  await apiOwner('/api/flowers', { body: { id, name, mayoreoPrice: Number(document.getElementById('pmay-' + id).value) || null, menudeoPrice: Number(document.getElementById('pmen-' + id).value) || null } });
  alert('Precios guardados.');
};
window.toggleWorker = async (id, active) => { await apiOwner(`/api/workers/${id}/active`, { method: 'PATCH', body: { active } }); renderOwnerView('equipo'); };
window.delWorker = async (id, name) => {
  if (!confirm(`¿Eliminar definitivamente a ${name}? Ya no podrá entrar a Personal, pero su nombre queda en el historial.`)) return;
  await apiOwner(`/api/workers/${id}`, { method: 'DELETE' }); renderOwnerView('equipo');
};
window.decideReq = async (id, approve) => { await apiOwner(`/api/authorization-requests/${id}/decide`, { body: { approve } }); renderOwnerView('solicitudes'); renderOwnerBadges(); };


// ---------- membresías: registro y pago dentro de la app ----------
window.choosePlan = (plan) => {
  const sel = document.getElementById('mb-plan');
  if (sel) sel.value = plan;
  document.getElementById('membership-form-card')?.scrollIntoView({ behavior: 'smooth' });
};
document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('btn-membership');
  if (!btn) return;
  btn.onclick = async () => {
    const out = document.getElementById('mb-result');
    const name = document.getElementById('mb-name').value.trim();
    const phone = document.getElementById('mb-phone').value.trim();
    const address = document.getElementById('mb-address').value.trim();
    const plan = document.getElementById('mb-plan').value;
    const pass = document.getElementById('mb-pass').value;
    if (!me && (!name || phone.replace(/\D/g, '').length < 10 || !pass)) { out.innerHTML = '<p class="muted">Escribe tu nombre, tu teléfono de 10 dígitos y una contraseña para tu cuenta.</p>'; return; }
    btn.disabled = true; out.innerHTML = '<p class="muted">Registrando…</p>';
    try {
      if (!me) {
        // Primero su cuenta queda guardada: si ya existe, inicia sesión; si no, se crea.
        try {
          const lr = await api('/api/clients/login', { body: { phone, password: pass }, noAuth: true });
          localStorage.setItem('veme_client_token', lr.token); me = lr.client;
        } catch {
          const rr = await api('/api/clients/register', { body: { name, phone, password: pass, shopName: '' }, noAuth: true });
          localStorage.setItem('veme_client_token', rr.token); me = rr.client;
        }
        renderAuthArea();
      }
      const r = await api('/api/memberships', { body: { address, plan } });
      if (r.paymentUrl) {
        out.innerHTML = `<p>✅ Registro listo. Tu primer mes queda en <b>$${r.firstMonth}</b> con el 10% de descuento.</p>
          <a class="plan-btn" href="${r.paymentUrl}">Pagar ahora en la app</a>`;
      } else {
        out.innerHTML = `<p>✅ ¡Ya quedaste registrado como miembro <b>${esc(plan)}</b>! Tu primer mes queda en <b>$${r.firstMonth}</b> con el 10% de descuento. En cuanto el pago en línea quede activo te llega el enlace de pago aquí mismo; mientras, tu lugar ya está apartado.</p>`;
      }
    } catch (e) { out.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
    btn.disabled = false;
  };
});
window.setMembershipStatus = async (id, status) => { await apiOwner(`/api/memberships/${id}`, { method: 'PATCH', body: { status } }); renderOwnerView('membresias'); };


async function loadMembershipCatalog() {
  const box = document.getElementById('membership-catalog');
  if (!box) return;
  try {
    const { items } = await api('/api/memberships/catalog', { noAuth: true });
    box.innerHTML = items.length ? items.map((i) => `<div class="cat-card">
      ${i.photo_url ? `<img src="${esc(i.photo_url)}" alt="${esc(i.title)}">` : '<div class="no-photo">💐</div>'}
      <div class="cat-name">${esc(i.title)}</div>
      <button class="primary cat-add" type="button" onclick="chooseBouquet(${i.id})">Quiero este</button>
    </div>`).join('') : '<p class="muted">Esta semana estamos preparando los ramos. Vuelve pronto 🌸</p>';
  } catch { box.innerHTML = '<p class="muted">No se pudo cargar el catálogo.</p>'; }
}
window.chooseBouquet = async (id) => {
  const out = document.getElementById('mb-choice-result');
  if (!me) { out.innerHTML = '<p class="muted">Primero inicia sesión o regístrate abajo, y luego escoge tu ramo.</p>'; document.getElementById('membership-form-card')?.scrollIntoView({ behavior: 'smooth' }); return; }
  try { await api('/api/memberships/choose', { body: { catalogId: id } }); out.innerHTML = '<p>✅ ¡Listo! Tu ramo quedó apartado. Te lo preparamos fresco 🌸</p>'; }
  catch (e) { out.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
};
window.addFromGallery = async (btn) => {
  btn.disabled = true; btn.textContent = 'Agregando…';
  await apiOwner('/api/memberships/catalog', { body: { title: btn.dataset.title, photoUrl: btn.dataset.photo } });
  renderOwnerView('membresias');
};
window.addCatalogItem = async () => {
  const title = document.getElementById('mb-cat-title').value.trim();
  const photoUrl = document.getElementById('mb-cat-photo').value;
  if (!title) return alert('Escribe el nombre del ramo');
  await apiOwner('/api/memberships/catalog', { body: { title, photoUrl } });
  renderOwnerView('membresias');
};
window.delCatalogItem = async (id) => { await apiOwner(`/api/memberships/catalog/${id}`, { method: 'DELETE' }); renderOwnerView('membresias'); };
document.addEventListener('DOMContentLoaded', loadMembershipCatalog);

// ---------- worker (Personal) ----------
async function renderWorkerAuth() {
  const box = $('#worker-auth');
  const has = localStorage.getItem('veme_staff_token');
  if (has) { box.innerHTML = ''; $('#worker-panel').style.display = 'block'; loadWorkerPanel(); return; }
  box.innerHTML = `<div class="gate"><h2>Panel de Personal</h2>
    <p class="muted">Entra con tu usuario y tu contraseña. Si aún no tienes cuenta, el dueño te la crea desde Bodega, en la pestaña Equipo.</p>
    <input id="worker-user" placeholder="Usuario (Ej. maria.p)" style="max-width:220px">
    <input id="worker-pass" type="password" placeholder="Contraseña" style="max-width:220px">
    <button class="primary" id="btn-worker-login">Entrar al panel</button><div id="worker-msg"></div></div>`;
  $('#btn-worker-login').onclick = async () => {
    try {
      const r = await apiStaff('/api/workers/login', { body: { username: $('#worker-user').value, password: $('#worker-pass').value } });
      localStorage.setItem('veme_staff_token', r.token);
      $('#worker-panel').style.display = 'block'; box.innerHTML = ''; loadWorkerPanel();
    } catch (e) { $('#worker-msg').textContent = e.message; }
  };
}
$('#btn-worker-logout').onclick = () => { localStorage.removeItem('veme_staff_token'); location.reload(); };
function countdownText(o) {
  if (!o.delivery_datetime) return '';
  const ms = new Date(o.delivery_datetime) - Date.now();
  if (ms <= 0) return '¡Ya es hora de enviarlo!';
  const min = Math.round(ms / 60000);
  if (min < 60) return `Sale en ${min} min`;
  return `Sale en ${Math.floor(min / 60)} h ${min % 60} min`;
}
function dayLabel(o) {
  if (!o.delivery_datetime && !o.delivery_date) return 'Sin fecha acordada';
  const d = parseDateValue(o.delivery_datetime || o.delivery_date);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const dd = new Date(d); dd.setHours(0, 0, 0, 0);
  const label = dd.getTime() === today.getTime() ? 'Hoy' : dd.getTime() === tomorrow.getTime() ? 'Mañana'
    : d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' });
  return `${label} · ${d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}
async function loadWorkerPanel() {
  try {
    const { notifications } = await apiStaff('/api/notifications/worker');
    notifications.filter((n) => !n.read).forEach(maybeBrowserNotify);
    $('#worker-alerts').innerHTML = notifications.filter((n) => !n.read).map((n) => `<div class="warn"><b>${esc(n.title)}</b><br>${esc(n.body)}</div>`).join('');
    const { orders: rawSchedule, delayedBlocked } = await apiStaff('/api/workers/schedule');
    const orders = (rawSchedule || []).filter((o) => o && typeof o === 'object');
    orders.forEach((o) => { orderById[o.id] = o; });
    const { conversations } = await apiStaff('/api/conversations/staff');
    const unattended = conversations.filter((c) => c.open && !c.attendant_name).length;
    const dueSoon = orders.filter((o) => o.delivery_datetime && new Date(o.delivery_datetime) - Date.now() <= 60 * 60 * 1000 && new Date(o.delivery_datetime) > Date.now()).length;
    const untaken = orders.filter((o) => !o.taken_by).length;
    $('#worker-tiles').innerHTML = `
      <div class="tile"><b>${orders.length}</b>Pedidos activos</div>
      <div class="tile"><b>${dueSoon}</b>Por salir (1 h o menos)</div>
      <div class="tile"><b>${untaken}</b>Sin tomar</div>
      <div class="tile"><b>${unattended}</b>Conversaciones sin atender</div>`;
    const me = await apiStaff('/api/workers/session').catch(() => ({}));
    $('#worker-chip').innerHTML = me.worker ? `<span class="auth-chip">👤 <b>${esc(me.worker.name)}</b> · @${esc(me.worker.username)}</span>` : '';
    const groups = {};
    // Ya vienen ordenados por hora de entrega desde el servidor; se reordenan
    // aquí para que el agrupado por día y hora sea seguro.
    sortByDelivery(orders).forEach((o) => { const k = dayLabel(o); (groups[k] = groups[k] || []).push(o); });
    $('#worker-schedule').innerHTML = `<div class="card"><h3>Registrar pedido manual</h3>
      <p class="muted">Para pedidos que llegan fuera de la página (Messenger, WhatsApp, tienda). Quedan guardados como un pedido más: aparecen en tus pedidos activos, y en Historial cuando se marcan entregados. No aparecen en la Lista de compra ni en Repartición (los de mayoreo sí). El dueño ve que lo registraste tú.</p>
      <div class="row"><input id="smo-client" placeholder="Cliente (ej. Lorena Elías)" style="max-width:220px">
      <input id="smo-phone" type="tel" placeholder="Teléfono / WhatsApp (opcional)" style="max-width:190px">
      <select id="smo-channel" style="max-width:160px"><option>Messenger</option><option>WhatsApp</option><option>Tienda</option><option>Otro</option></select></div>
      <div class="row"><input id="smo-product" placeholder="Producto / descripción (ej. Ramo de 50 rosas)" style="flex:1;min-width:220px"></div>
      <div class="row"><input id="smo-qty" type="number" min="1" step="1" value="1" placeholder="Cantidad de arreglos" title="Cantidad de arreglos o ramos" style="max-width:150px">
      <input id="smo-ramo" type="number" min="0" step="0.01" placeholder="Precio unitario ($)" style="max-width:170px">
      <input id="smo-subtotal" type="number" placeholder="Total arreglos ($)" title="Total de los arreglos (cantidad × precio unitario)" readonly style="max-width:170px"></div>
      <div class="row"><input id="smo-delivery" type="number" min="0" step="0.01" placeholder="Costo de envío ($)" value="0" style="max-width:170px">
      <input id="smo-total" type="number" placeholder="Total ($)" readonly style="max-width:170px"></div>
      <div class="row"><input id="smo-date" type="date" style="max-width:180px">
      <input id="smo-time" type="time" placeholder="Hora de entrega" style="max-width:140px" title="Hora de entrega (opcional)">
      <select id="smo-status" style="max-width:160px"><option value="nuevo">Pendiente</option><option value="entregado">Entregado</option></select></div>
      <div class="row"><input id="smo-notes" placeholder="Notas (opcional)" style="flex:1;min-width:220px"></div>
      <div class="row"><button class="primary" onclick="submitStaffManualOrder()">Registrar pedido</button></div>
      <div class="row"><button class="ghost" onclick="toggleStaffManualMayoreo()">Agregar pedido para mayoreo</button></div>
      <div id="smo-mayoreo-form" style="display:none">
      <h4>Pedido manual de mayoreo</h4>
      <p class="muted">Para pedidos de mayoreo que llegan fuera de la página (Messenger, WhatsApp, tienda). Las flores quedan con precio por confirmar: el dueño pone los precios en la nota, como con los pedidos de mayoreo de la página.</p>
      <div class="row"><input id="smmo-client" placeholder="Cliente / florería (ej. Florería Rosas)" style="max-width:220px">
      <input id="smmo-phone" type="tel" placeholder="Teléfono / WhatsApp (opcional)" style="max-width:190px">
      <select id="smmo-channel" style="max-width:160px"><option>Messenger</option><option>WhatsApp</option><option>Tienda</option><option>Otro</option></select></div>
      <div class="row"><button class="ghost" id="smmo-catalog-btn" type="button" onclick="toggleManualCatalog('smmo')">🌸 Ver catálogo</button></div>
      <div id="smmo-catalog" style="display:none"></div>
      <div class="row"><textarea id="smmo-list" rows="6" placeholder="Escribe el pedido como lista, una flor por línea:&#10;1 Roxana&#10;2 Astromelias&#10;5 gipso" style="flex:1;min-width:240px"></textarea></div>
        <div id="smmo-rows"></div>
      <div class="row"><button class="ghost" onclick="addManualMayoreoRow('smmo')">+ Agregar flor</button></div>
      <div class="row"><input id="smmo-date" type="date" style="max-width:180px" title="Fecha de entrega (opcional)">
      <select id="smmo-status" style="max-width:160px"><option value="nuevo">Pendiente</option><option value="entregado">Entregado</option></select></div>
      <div class="row"><input id="smmo-notes" placeholder="Notas (opcional)" style="flex:1;min-width:220px"></div>
      <div class="row"><button class="primary" onclick="submitStaffManualMayoreoOrder()">Registrar pedido de mayoreo</button></div>
      <div id="smmo-msg" class="muted"></div></div>
      <div id="smo-msg" class="muted"></div></div>
      <h3>Pedidos del día</h3>` + (delayedBlocked ? '<div class="warn">Tienes un pedido atrasado: no puedes seleccionar otro hasta entregarlo o cancelarlo con autorización.</div>' : '') +
      Object.entries(groups).map(([day, list]) => {
        // Dentro de cada día, los pedidos se agrupan por hora de entrega
        // (encabezado "⏰ 10:00"); los pedidos sin hora quedan bajo "Sin hora".
        const hours = {};
        list.forEach((o) => { const h = hourLabel(o); (hours[h] = hours[h] || []).push(o); });
        const hourKeys = Object.keys(hours).sort((a, b) => {
          if (a === 'Sin hora') return 1;
          if (b === 'Sin hora') return -1;
          return a.localeCompare(b);
        });
        return `<div class="day-group"><h3>${esc(day)}</h3>` + hourKeys.map((h) => `<h4 class="hour-group">⏰ ${esc(h)}</h4>` + hours[h].map((o) => `<div class="card"><b>#${o.id}</b> · ${kindLabel(o.kind)} · ${esc(o.status)}${o.channel ? ` · <span class="chip">${o.kind === 'mayoreo' ? 'Manual mayoreo' : 'Manual'} · ${esc(o.channel)}</span>` : ''}${fmtTime(o.delivery_datetime) ? ` · <span class="chip">⏰ ${esc(fmtTime(o.delivery_datetime))}</span>` : ''} · ${esc(o.clientName)} · ${esc(o.clientPhone || '')}
      <span class="countdown">${esc(countdownText(o))}</span>
      <div class="muted">${o.items.map((i) => `${fmtQty(i.qty)} ${esc(i.label)}`).join(' · ') || esc(o.description || '')}</div>
      <div class="muted">Entrega: ${fmtDateTime(o.delivery_datetime || o.delivery_date)} · ${esc(o.delivery_address || '')} · Recibe: ${esc(o.recipient_name || '')}</div>
      ${o.channel && o.registered_by ? `<div class="muted">Registrado por: ${esc(o.registered_by)}</div>` : ''}
      ${o.ramoPhoto ? `<img src="${esc(o.ramoPhoto)}" class="order-photo" alt="Ramo del pedido">` : ''}
      <div class="order-photos" id="photos-staff-${o.id}"></div>
      <div class="muted">Tomado por: ${esc(o.taken_by || 'nadie')}</div>
      <div class="row"><button class="ghost" onclick="claimOrder(${o.id})">Seleccionar</button>
      <button class="ghost" onclick="workerStatus(${o.id},'confirmado')">Confirmado</button>
      <button class="ghost" onclick="workerStatus(${o.id},'en_preparacion')">En preparación</button>
      <button class="ghost" onclick="workerStatus(${o.id},'listo')">Listo</button>
      <button class="ghost" onclick="workerStatus(${o.id},'entregado')">Entregado</button>
      <button class="ghost" onclick="askAuth(${o.id})">Pedir autorización</button>${waButton(o.clientPhone, waOrderText(o, o.clientName))}${o.editable ? ` <button class="ghost" onclick="editManualOrder(${o.id},'staff')">Editar</button>` : ''}</div>
      <div id="edit-staff-${o.id}"></div></div>`).join('')).join('') + '</div>';
      }).join('');
    const calcSmoTotal = () => { const q = document.getElementById('smo-qty'); const r = document.getElementById('smo-ramo'); const d = document.getElementById('smo-delivery'); const sub = (Math.max(1, Math.floor(Number(q && q.value)) || 1)) * (Number(r && r.value) || 0); const st = document.getElementById('smo-subtotal'); if (st) st.value = sub.toFixed(2); const t = document.getElementById('smo-total'); if (t) t.value = (sub + (Number(d && d.value) || 0)).toFixed(2); };
    const smoQty = document.getElementById('smo-qty'); if (smoQty) smoQty.oninput = calcSmoTotal;
    const smoRamo = document.getElementById('smo-ramo'); if (smoRamo) smoRamo.oninput = calcSmoTotal;
    const smoDel = document.getElementById('smo-delivery'); if (smoDel) smoDel.oninput = calcSmoTotal; calcSmoTotal();
    orders.forEach((o) => loadStaffOrderPhotos(o));
    $('#worker-conversations').innerHTML = `<h3>Conversaciones</h3>` + conversations.filter((c) => c.open).map((c) => `<div class="card"><b>${esc(c.client_name)}</b> · ${esc(c.client_phone)} · ${c.attendant_name ? 'Atiende: ' + esc(c.attendant_name) : 'Sin atender'}
      ${c.messages.map((m) => `<div><b>${esc(m.sender_name)}:</b> ${esc(m.body)}</div>`).join('')}
      <div class="row"><input id="staff-reply-${c.id}" placeholder="Responder…"><button class="ghost" onclick="staffReply(${c.id})">Enviar</button>${waButton(c.client_phone, `Hola ${c.client_name}, le escribimos de VeMe Bodega Floral 🌸.`)}</div></div>`).join('');
    const { requests } = await apiStaff('/api/authorization-requests');
    $('#worker-requests').innerHTML = `<h3>Mis solicitudes</h3>` + requests.map((r) => `<div>${esc(r.type)} · pedido #${r.order_id} · ${esc(r.status)}</div>`).join('');
  } catch (e) { $('#worker-schedule').innerHTML = '<p>' + esc(e.message) + '</p>'; }
}
async function loadStaffOrderPhotos(o) {
  const box = document.getElementById(`photos-staff-${o.id}`);
  if (!box || !(o.photos || []).length) return;
  for (const p of o.photos) {
    try {
      const d = await apiStaff(`/api/order-photos/${p.id}`);
      const img = document.createElement('img');
      img.src = d.dataUrl; img.alt = 'Foto de referencia';
      box.appendChild(img);
    } catch { /* foto no disponible */ }
  }
}
window.claimOrder = async (id) => { try { await apiStaff(`/api/orders/${id}/claim`, { method: 'POST' }); loadWorkerPanel(); } catch (e) { alert(e.message); } };
window.workerStatus = async (id, st) => { try { await apiStaff(`/api/orders/${id}/worker-status`, { body: { status: st } }); loadWorkerPanel(); } catch (e) { alert(e.message); } };
window.askAuth = async (id) => {
  const reason = prompt('¿Por qué pides autorización? (cancelación o devolución)');
  if (reason == null) return;
  const type = confirm('¿Es una cancelación? Aceptar = cancelación, Cancelar = devolución') ? 'cancelacion' : 'devolucion';
  await apiStaff(`/api/orders/${id}/request-authorization`, { body: { type, reason } });
  alert('Solicitud enviada al dueño.');
};
window.staffReply = async (id) => {
  try {
    await apiStaff(`/api/conversations/${id}/reply`, { body: { message: document.getElementById('staff-reply-' + id).value } });
    loadWorkerPanel();
  } catch (e) { alert(e.message); }
};

// ---------- init ----------
(async () => {
  await refreshMe();
  // Respetar la URL directa con la que se abrió la página (#personal, #bodega, #pedidos, #floreria).
  switchTab(tabFromHash());
  await loadCatalog();
  await loadGallery();
  renderArregloForm();
  renderChatBox();
  renderFloreriaGate();
})();
