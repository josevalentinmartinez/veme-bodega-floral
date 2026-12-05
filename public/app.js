// VeMe Bodega Floral — frontend (vanilla JS, no build step).
const api = async (path, opts = {}) => {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const t = localStorage.getItem('veme_client_token');
  if (t && !opts.noAuth) headers.Authorization = 'Bearer ' + t;
  const res = await fetch(path, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
};
const apiStaff = async (path, opts = {}) => {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const t = localStorage.getItem('veme_staff_token');
  if (t) headers.Authorization = 'Bearer ' + t;
  const res = await fetch(path, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
};
const apiOwner = async (path, opts = {}) => {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const t = localStorage.getItem('veme_owner_token');
  if (t) headers.Authorization = 'Bearer ' + t;
  const res = await fetch(path, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
};
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (n == null ? 'Por confirmar' : '$' + Number(n).toFixed(2));

// ---------- tabs ----------
document.querySelectorAll('#tabs button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('#tabs button').forEach((x) => x.classList.remove('active'));
    document.querySelectorAll('section.tab').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    document.getElementById('tab-' + b.dataset.tab).classList.add('active');
    if (b.dataset.tab === 'pedidos') loadMyOrders();
    if (b.dataset.tab === 'bodega') renderOwnerAuth();
    if (b.dataset.tab === 'personal') renderWorkerAuth();
    if (b.dataset.tab === 'floreria') renderFloreriaGate();
  };
});

// ---------- client auth ----------
let me = null;
async function refreshMe() {
  try { me = (await api('/api/clients/session')).client; } catch { me = null; }
}
function authFormHTML() {
  return `<div class="row">
    <input id="auth-name" placeholder="Nombre completo" style="max-width:220px">
    <input id="auth-phone" placeholder="Teléfono (WhatsApp)" style="max-width:180px">
    <input id="auth-pass" type="password" placeholder="Contraseña" style="max-width:160px">
    <input id="auth-shop" placeholder="Nombre de la florería (solo mayoreo)" style="max-width:220px">
  </div>
  <div class="row">
    <button class="primary" id="btn-register">Crear cuenta</button>
    <button class="ghost" id="btn-login">Entrar</button>
  </div><div id="auth-msg" class="muted"></div>`;
}
function bindAuth() {
  $('#btn-register').onclick = async () => {
    try {
      const r = await api('/api/clients/register', { body: {
        name: $('#auth-name').value, phone: $('#auth-phone').value,
        password: $('#auth-pass').value, shopName: $('#auth-shop').value }, noAuth: true });
      localStorage.setItem('veme_client_token', r.token); me = r.client;
      location.reload();
    } catch (e) { $('#auth-msg').textContent = e.message; }
  };
  $('#btn-login').onclick = async () => {
    try {
      const r = await api('/api/clients/login', { body: { phone: $('#auth-phone').value, password: $('#auth-pass').value }, noAuth: true });
      localStorage.setItem('veme_client_token', r.token); me = r.client;
      location.reload();
    } catch (e) { $('#auth-msg').textContent = e.message; }
  };
}

// ---------- catalog + menudeo order ----------
let flowers = [];
async function loadCatalog() {
  flowers = (await api('/api/flowers', { noAuth: true })).flowers;
  $('#catalog').innerHTML = flowers.map((f) => `<div class="flower">
    <b>${esc(f.name)}</b> <span class="badge pink">${esc(f.unit_label)}</span>
    <div class="muted">${esc(f.presentation || '')}</div>
    <div>Mayoreo: <span class="price">${money(f.mayoreo_price)}</span> · Menudeo: <span class="price">${money(f.menudeo_price)}</span></div>
  </div>`).join('') || '<p class="muted">Catálogo vacío por ahora.</p>';
  renderOrderForm();
}
function renderOrderForm() {
  const box = $('#order-form');
  if (!me) { box.innerHTML = '<p>Inicia sesión para pedir.</p>' + authFormHTML(); bindAuth(); return; }
  if ((me.shop_name || '').trim()) { box.innerHTML = '<p class="muted">Tu cuenta es Tengo Florería: pide mayoreo en esa pestaña.</p>'; return; }
  box.innerHTML = `
    <p>Sesión: <b>${esc(me.name)}</b> · <button class="ghost" id="btn-logout">Salir</button></p>
    <div class="row">
      <select id="ord-kind" style="max-width:220px">
        <option value="menudeo">Menudeo</option><option value="arreglo">Ramo / arreglo</option>
      </select>
      <input id="ord-date" type="datetime-local" style="max-width:230px">
    </div>
    <input id="ord-recipient" placeholder="Nombre de quien recibe">
    <input id="ord-address" placeholder="Dirección completa de entrega">
    <textarea id="ord-desc" rows="2" placeholder="Describe tu ramo o arreglo (flores, colores, ocasión)"></textarea>
    <div id="ord-items"></div>
    <div class="row"><button class="ghost" id="btn-add-item">+ Agregar flor del catálogo</button></div>
    <p class="muted">Pago anticipado: mínimo unas horas antes de la entrega.</p>
    <button class="primary" id="btn-send-order">Enviar pedido</button>
    <div id="ord-msg"></div>`;
  $('#btn-logout').onclick = async () => { await api('/api/clients/logout'); localStorage.removeItem('veme_client_token'); location.reload(); };
  $('#btn-add-item').onclick = () => {
    const div = document.createElement('div');
    div.className = 'row';
    div.innerHTML = `<select class="ord-flower">${flowers.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select>
      <input class="ord-qty" type="number" min="1" value="1" style="max-width:90px">`;
    $('#ord-items').appendChild(div);
  };
  $('#btn-send-order').onclick = async () => {
    try {
      const items = [...document.querySelectorAll('#ord-items .row')].map((r) => ({
        flowerId: Number(r.querySelector('.ord-flower').value), qty: Number(r.querySelector('.ord-qty').value) || 1 }));
      const r = await api('/api/orders', { body: {
        kind: $('#ord-kind').value, items, deliveryDatetime: $('#ord-date').value || undefined,
        recipientName: $('#ord-recipient').value, deliveryAddress: $('#ord-address').value,
        description: $('#ord-desc').value, requesterName: me.name } });
      $('#ord-msg').innerHTML = `<p><b>¡Pedido enviado!</b> Pedido #${r.order.id}. El dueño te mandará la nota con los precios.</p>`;
    } catch (e) { $('#ord-msg').textContent = e.message; }
  };
}

// ---------- gallery ----------
async function loadGallery() {
  const g = await api('/api/gallery', { noAuth: true });
  $('#gallery-sections').innerHTML = g.sections.map((s) => `<button class="ghost" data-sec="${esc(s)}">${esc(s)}</button>`).join('');
  document.querySelectorAll('#gallery-sections button').forEach((b) => {
    b.onclick = () => {
      const items = g.items.filter((i) => i.section === b.dataset.sec);
      $('#gallery-items').innerHTML = items.length ? items.map((i) => `<div class="flower">
        ${i.photo_url ? `<img src="${esc(i.photo_url)}" style="width:100%;border-radius:10px">` : '<div class="muted">Sin foto aún</div>'}
        <b>${esc(i.title)}</b><br><button class="ghost" onclick="quoteRamo('${esc(i.title)}')">Enviar mensaje para cotizar</button>
      </div>`).join('') : '<p class="muted">Aún no hay fotos en esta sección.</p>';
    };
  });
}
window.quoteRamo = async (title) => {
  if (!me) { alert('Primero crea tu cuenta o entra en Menudeo.'); return; }
  try {
    await api('/api/orders', { body: { kind: 'arreglo', description: 'Cotización de ramo: ' + title, requesterName: me.name } });
    alert('Mensaje enviado para cotizar: ' + title);
  } catch (e) { alert(e.message); }
};

// ---------- mayoreo ----------
function renderFloreriaGate() {
  const gate = $('#floreria-gate');
  const form = $('#floreria-form');
  if (!me) { gate.innerHTML = '<p>Inicia sesión con tu cuenta Tengo Florería para ver la lista de mayoreo.</p>' + authFormHTML(); bindAuth(); form.style.display = 'none'; return; }
  if (!(me.shop_name || '').trim()) {
    gate.innerHTML = `<p>Esta cuenta es de ramos. Para mayoreo, crea una cuenta Tengo Florería con el nombre de tu florería.</p>` + authFormHTML(); bindAuth(); form.style.display = 'none'; return;
  }
  gate.innerHTML = `<p>Florería: <b>${esc(me.shop_name)}</b> (${esc(me.name)})</p>`;
  form.style.display = 'block';
  if (!document.querySelector('.mayoreo-row')) addMayoreoRow();
}
function addMayoreoRow() {
  const div = document.createElement('div');
  div.className = 'row mayoreo-row';
  div.innerHTML = `<input class="m-name" placeholder="Flor" style="max-width:200px">
    <input class="m-qty" type="number" min="1" value="1" style="max-width:90px">
    <select class="m-unit" style="max-width:130px"><option>paquete</option><option>manojo</option><option>docena</option><option>caja</option><option>ramo</option><option>tallo</option></select>`;
  $('#mayoreo-rows').appendChild(div);
}
$('#btn-add-row').onclick = addMayoreoRow;
$('#btn-send-mayoreo').onclick = async () => {
  try {
    const manualItems = [...document.querySelectorAll('.mayoreo-row')].map((r) => ({
      name: r.querySelector('.m-name').value.trim(), qty: Number(r.querySelector('.m-qty').value) || 1,
      unitLabel: r.querySelector('.m-unit').value })).filter((i) => i.name);
    if (!manualItems.length) throw new Error('Agrega al menos una flor');
    const r = await api('/api/orders', { body: { kind: 'mayoreo', manualItems, deliveryDate: $('#mayoreo-date').value || undefined, notes: $('#mayoreo-notes').value } });
    $('#mayoreo-result').innerHTML = `<p><b>¡Lista enviada!</b> Pedido mayoreo #${r.order.id}. Precios por confirmar.</p>`;
  } catch (e) { $('#mayoreo-result').textContent = e.message; }
};

// ---------- chat (entrega inmediata) ----------
$('#btn-chat').onclick = () => { $('#chat-box').style.display = 'block'; loadMyConversations(); };
$('#btn-chat-send').onclick = async () => {
  try {
    if (!me) { alert('Primero crea tu cuenta o entra en Menudeo.'); return; }
    await api('/api/conversations', { body: { message: $('#chat-first').value } });
    loadMyConversations();
  } catch (e) { alert(e.message); }
};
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

// ---------- mis pedidos + nota ----------
async function loadMyOrders() {
  const box = $('#my-orders');
  if (!me) { box.innerHTML = '<p>Inicia sesión para ver tus pedidos.</p>' + authFormHTML(); bindAuth(); return; }
  const { orders } = await api('/api/orders/mine');
  box.innerHTML = orders.length ? orders.map((o) => {
    const total = o.noteLines.reduce((s, l) => s + l.qty * l.unit_price, 0);
    return `<div class="card"><b>Pedido #${o.id}</b> · ${esc(o.kind)} · ${esc(o.status)}
    <div class="muted">${o.items.map((i) => `${i.qty} ${esc(i.label)}`).join(' · ')}</div>
    ${o.note_sent && o.noteLines.length ? `<div class="nota" id="nota-${o.id}">
      <b>🌸 VeMe Bodega Floral</b><br>Pedido #${o.id} · ${esc(o.client?.name || '')}<br>
      ${o.noteLines.map((l) => `<div>${l.qty} × ${esc(l.label)} — $${Number(l.unit_price).toFixed(2)} = $${(l.qty * l.unit_price).toFixed(2)}</div>`).join('')}
      <b>Total a pagar: $${total.toFixed(2)}</b><br><span class="muted">WhatsApp 229 646 3787</span></div>
      <div class="row no-print"><button class="ghost" onclick="window.print()">Imprimir nota</button></div>` : '<p class="muted">Nota con precios: por confirmar.</p>'}
    </div>`;
  }).join('') : '<p class="muted">Aún no tienes pedidos.</p>';
}

// ---------- owner (Bodega) ----------
async function renderOwnerAuth() {
  const box = $('#owner-auth');
  const st = await apiOwner('/api/owner/status', { headers: {} }).catch(() => ({ pinCreated: false }));
  const has = localStorage.getItem('veme_owner_token');
  if (has) { box.innerHTML = ''; $('#owner-panel').style.display = 'block'; renderOwnerView('pedidos'); return; }
  box.innerHTML = st.pinCreated
    ? `<input id="owner-pin" type="password" placeholder="PIN de Bodega" style="max-width:200px"><button class="primary" id="btn-owner-login">Entrar a Bodega</button><div id="owner-msg"></div>`
    : `<p>Crea tu PIN de Bodega la primera vez:</p><input id="owner-pin" type="password" placeholder="Crea tu PIN (4+ dígitos)" style="max-width:220px"><button class="primary" id="btn-owner-setup">Crear PIN y entrar</button><div id="owner-msg"></div>`;
  const go = async (path) => {
    try {
      const r = await apiOwner(path, { body: { pin: $('#owner-pin').value } });
      localStorage.setItem('veme_owner_token', r.token);
      $('#owner-panel').style.display = 'block'; box.innerHTML = ''; renderOwnerView('pedidos');
    } catch (e) { $('#owner-msg').textContent = e.message; }
  };
  const setup = $('#btn-owner-setup'); if (setup) setup.onclick = () => go('/api/owner/setup-pin');
  const login = $('#btn-owner-login'); if (login) login.onclick = () => go('/api/owner/login');
}
document.querySelectorAll('[data-owner-view]').forEach((b) => { b.onclick = () => renderOwnerView(b.dataset.ownerView); });
async function renderOwnerView(view) {
  const box = $('#owner-view');
  box.innerHTML = '<p class="muted">Cargando…</p>';
  try {
    if (view === 'pedidos') {
      const { orders } = await apiOwner('/api/orders');
      const may = orders.filter((o) => o.kind === 'mayoreo');
      const men = orders.filter((o) => o.kind !== 'mayoreo');
      const renderList = (list) => list.map((o) => `<div class="card"><b>#${o.id}</b> · ${esc(o.kind)} · ${esc(o.status)} · ${esc(o.client?.shop_name || o.client?.name || '')} · ${esc(o.client?.phone || '')}
        <div class="muted">${o.items.map((i) => `${i.qty} ${esc(i.label)}`).join(' · ')}</div>
        <div class="muted">Entrega: ${esc(o.delivery_datetime || o.delivery_date || 'por definir')} · ${esc(o.delivery_address || '')}</div>
        <div class="row"><select id="st-${o.id}">${['nuevo', 'confirmado', 'en_preparacion', 'listo', 'entregado', 'cancelado'].map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <button class="ghost" onclick="setStatus(${o.id})">Cambiar estatus</button>
        <button class="ghost" onclick="editNota(${o.id})">Nota / precios</button></div>
        <div id="nota-edit-${o.id}"></div></div>`).join('') || '<p class="muted">Sin pedidos.</p>';
      box.innerHTML = `<h3>Mayoreo · Tengo Florería</h3>${renderList(may)}<h3>Menudeo y arreglos</h3>${renderList(men)}`;
    } else if (view === 'lista') {
      const l = await apiOwner('/api/purchase-list');
      box.innerHTML = `<h3>Lista de compra</h3><table><tr><th>Flor</th><th>Cantidad</th><th>Pedidos</th></tr>
        ${l.items.map((i) => `<tr><td>${esc(i.label)}</td><td>${i.qty} ${esc(i.unit_label)}</td><td>${i.orders}</td></tr>`).join('')}</table>
        <h3>Flores de VeMe</h3>${l.vemeItems.map((i) => `<div>${i.qty} ${esc(i.flower_name)} (${esc(i.unit_label)}) <button class="ghost" onclick="delVemeItem(${i.id})">Quitar</button></div>`).join('')}
        <div class="row"><input id="veme-name" placeholder="Flor" style="max-width:180px"><input id="veme-qty" type="number" value="1" style="max-width:90px"><button class="ghost" id="btn-add-veme">Agregar flor de VeMe</button></div>`;
      $('#btn-add-veme').onclick = async () => {
        await apiOwner('/api/purchase-list/owner-item', { body: { flowerName: $('#veme-name').value, qty: Number($('#veme-qty').value) } });
        renderOwnerView('lista');
      };
    } else if (view === 'reparto') {
      const d = await apiOwner('/api/distribution');
      const byFlower = {};
      d.portions.forEach((p) => { (byFlower[p.label] = byFlower[p.label] || { total: 0, parts: [] }); byFlower[p.label].total += Number(p.qty); byFlower[p.label].parts.push(p); });
      box.innerHTML = `<h3>Repartición</h3>` + Object.entries(byFlower).map(([label, g]) => `<div class="card"><b>${esc(label)}</b> — total: ${g.total}
        ${g.parts.map((p) => `<label><input type="checkbox" ${p.handed_out ? 'checked' : ''} onchange="markHanded(${p.order_id},'${esc(p.label)}',this.checked)"> Pedido #${p.order_id} · ${esc(p.client_name)} · ${p.qty} ${esc(p.unit_label)}</label><br>`).join('')}</div>`).join('')
        + `<h3>VeMe</h3>` + d.vemePortions.map((p) => `<label><input type="checkbox" ${p.handed_out ? 'checked' : ''} onchange="markVemeHanded(${p.id},this.checked)"> ${p.qty} ${esc(p.flower_name)}</label><br>`).join('');
    } else if (view === 'catalogo') {
      const { flowers: fl } = await apiOwner('/api/flowers/admin');
      box.innerHTML = `<h3>Catálogo</h3>` + fl.map((f) => `<div class="card"><b>${esc(f.name)}</b> — mayoreo $${f.mayoreo_price ?? '—'} · menudeo $${f.menudeo_price ?? '—'}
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
    } else if (view === 'historial') {
      const { orders } = await apiOwner('/api/orders/delivered');
      box.innerHTML = `<h3>Historial — entregados</h3>` + orders.map((o) => `<div class="card"><b>#${o.id}</b> · ${esc(o.kind)} · entregado ${esc(o.delivered_at || '')} por ${esc(o.delivered_by || '')} · ${esc(o.client?.shop_name || o.client?.name || '')}</div>`).join('') || '<p class="muted">Sin entregas aún.</p>';
    } else if (view === 'solicitudes') {
      const { requests } = await apiOwner('/api/authorization-requests');
      box.innerHTML = `<h3>Solicitudes</h3>` + requests.map((r) => `<div class="card"><b>#${r.id}</b> · ${esc(r.type)} · pedido #${r.order_id} · ${esc(r.worker_name)} · ${esc(r.status)}
        <div class="muted">${esc(r.reason || '')}</div>
        ${r.status === 'pendiente' ? `<div class="row"><button class="ghost" onclick="decideReq(${r.id},true)">Aprobar</button><button class="ghost" onclick="decideReq(${r.id},false)">Rechazar</button></div>` : ''}</div>`).join('') || '<p class="muted">Sin solicitudes.</p>';
    }
  } catch (e) { box.innerHTML = '<p>' + esc(e.message) + '</p>'; }
}
window.setStatus = async (id) => {
  await apiOwner(`/api/orders/${id}/status`, { body: { status: document.getElementById('st-' + id).value } });
  renderOwnerView('pedidos');
};
window.editNota = async (id) => {
  const box = document.getElementById('nota-edit-' + id);
  box.innerHTML = `<textarea id="nota-lines-${id}" rows="3" placeholder="Una línea por renglón: cantidad, flor, precio — ej. 50, Rosas, 9"></textarea>
    <div class="row"><button class="ghost" onclick="saveNota(${id},false)">Guardar nota</button>
    <button class="primary" onclick="saveNota(${id},true)">Guardar y enviar al cliente</button>
    <button class="ghost" onclick="window.print()">Imprimir nota</button></div>`;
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
window.delVemeItem = async (id) => { await apiOwner(`/api/purchase-list/owner-item/${id}`, { method: 'DELETE' }); renderOwnerView('lista'); };
window.markHanded = async (orderId, key, v) => { await apiOwner('/api/distribution/handed-out', { body: { orderId, flowerKey: key, handedOut: v } }); };
window.markVemeHanded = async (id, v) => { await apiOwner('/api/distribution/owner-handed-out', { body: { id, handedOut: v } }); };
window.saveFlower = async (id, name) => {
  await apiOwner('/api/flowers', { body: { id, name, mayoreoPrice: Number(document.getElementById('pmay-' + id).value) || null, menudeoPrice: Number(document.getElementById('pmen-' + id).value) || null } });
  alert('Precios guardados.');
};
window.toggleWorker = async (id, active) => { await apiOwner(`/api/workers/${id}/active`, { body: { active } }); renderOwnerView('equipo'); };
window.delWorker = async (id, name) => {
  if (!confirm(`¿Eliminar definitivamente a ${name}? Ya no podrá entrar a Personal, pero su nombre queda en el historial.`)) return;
  await apiOwner(`/api/workers/${id}`, { method: 'DELETE' }); renderOwnerView('equipo');
};
window.decideReq = async (id, approve) => { await apiOwner(`/api/authorization-requests/${id}/decide`, { body: { approve } }); renderOwnerView('solicitudes'); };

// ---------- worker (Personal) ----------
async function renderWorkerAuth() {
  const box = $('#worker-auth');
  const has = localStorage.getItem('veme_staff_token');
  if (has) { box.innerHTML = ''; $('#worker-panel').style.display = 'block'; loadWorkerPanel(); return; }
  box.innerHTML = `<input id="worker-user" placeholder="Usuario" style="max-width:180px"><input id="worker-pass" type="password" placeholder="Contraseña" style="max-width:180px">
    <button class="primary" id="btn-worker-login">Entrar a Personal</button><div id="worker-msg"></div>`;
  $('#btn-worker-login').onclick = async () => {
    try {
      const r = await apiStaff('/api/workers/login', { body: { username: $('#worker-user').value, password: $('#worker-pass').value } });
      localStorage.setItem('veme_staff_token', r.token);
      $('#worker-panel').style.display = 'block'; box.innerHTML = ''; loadWorkerPanel();
    } catch (e) { $('#worker-msg').textContent = e.message; }
  };
}
async function loadWorkerPanel() {
  try {
    const { notifications } = await apiStaff('/api/notifications/worker');
    $('#worker-alerts').innerHTML = notifications.filter((n) => !n.read).map((n) => `<div class="warn"><b>${esc(n.title)}</b><br>${esc(n.body)}</div>`).join('');
    const { orders, delayedBlocked } = await apiStaff('/api/workers/schedule');
    $('#worker-schedule').innerHTML = `<h3>Pedidos del día</h3>` + (delayedBlocked ? '<div class="warn">Tienes un pedido atrasado: no puedes seleccionar otro hasta entregarlo o cancelarlo con autorización.</div>' : '') +
      orders.map((o) => `<div class="card"><b>#${o.id}</b> · ${esc(o.kind)} · ${esc(o.status)} · ${esc(o.clientName)} · ${esc(o.clientPhone || '')}
      <div class="muted">${o.items.map((i) => `${i.qty} ${esc(i.label)}`).join(' · ')}</div>
      <div class="muted">Entrega: ${esc(o.delivery_datetime || o.delivery_date || 'por definir')} · ${esc(o.delivery_address || '')} · Recibe: ${esc(o.recipient_name || '')}</div>
      <div class="muted">Tomado por: ${esc(o.taken_by || 'nadie')}</div>
      <div class="row"><button class="ghost" onclick="claimOrder(${o.id})">Seleccionar</button>
      <button class="ghost" onclick="workerStatus(${o.id},'listo')">Listo</button>
      <button class="ghost" onclick="workerStatus(${o.id},'entregado')">Entregado</button>
      <button class="ghost" onclick="askAuth(${o.id})">Pedir autorización</button></div></div>`).join('');
    const { conversations } = await apiStaff('/api/conversations/staff');
    $('#worker-conversations').innerHTML = `<h3>Conversaciones</h3>` + conversations.filter((c) => c.open).map((c) => `<div class="card"><b>${esc(c.client_name)}</b> · ${esc(c.client_phone)} · ${c.attendant_name ? 'Atiende: ' + esc(c.attendant_name) : 'Sin atender'}
      ${c.messages.map((m) => `<div><b>${esc(m.sender_name)}:</b> ${esc(m.body)}</div>`).join('')}
      <div class="row"><input id="staff-reply-${c.id}" placeholder="Responder…"><button class="ghost" onclick="staffReply(${c.id})">Enviar</button></div></div>`).join('');
    const { requests } = await apiStaff('/api/authorization-requests');
    $('#worker-requests').innerHTML = `<h3>Mis solicitudes</h3>` + requests.map((r) => `<div>${esc(r.type)} · pedido #${r.order_id} · ${esc(r.status)}</div>`).join('');
  } catch (e) { $('#worker-schedule').innerHTML = '<p>' + esc(e.message) + '</p>'; }
}
window.claimOrder = async (id) => { try { await apiStaff(`/api/orders/${id}/claim`); loadWorkerPanel(); } catch (e) { alert(e.message); } };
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
  await loadCatalog();
  await loadGallery();
  renderFloreriaGate();
})();
