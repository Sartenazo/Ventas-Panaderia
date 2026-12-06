// =====================================================================
//  VENTAS PANADERÍA · app del móvil (sin nube)
//  · Las listas (clientes, productos, personas) llegan de Access en un archivo.
//  · Las ventas se mandan por correo a la panadería; Access las importa solas.
//  · Si el jefe anula un móvil en Access, sus ventas ya no entran y, al cargar
//    listas nuevas, la app se bloquea.
// =====================================================================
const VERSION_APP = '1.5';
const FORMATO_LISTAS = 'ventas-panaderia-listas';
const FORMATO_VENTAS = 'ventas-panaderia-ventas';
const CORREO_POR_DEFECTO = '';   // el correo de la panadería llega en el archivo de listas
// Buzón de internet (Google) entre el móvil y Access: si hay buzón, no hace falta el correo.
// Las listas pueden traer otra dirección (campo "buzon") para cambiar de buzón sin tocar la app.
const BUZON_URL = 'https://script.google.com/macros/s/AKfycbxQEmj8p68ng2BLTUEPyDYVk0WKmJwC0ka47I86hyCauk_LTpXDeMm-Y2zTZ4UPeTcS/exec';
function urlBuzon() { return (listas && listas.buzon) || BUZON_URL; }
async function buzonGet(params) {
  const q = Object.entries(params).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  const r = await fetch(urlBuzon() + '?' + q, { cache: 'no-store' });
  return r.json();
}
async function buzonPost(obj) {
  const r = await fetch(urlBuzon(), { method: 'POST', body: JSON.stringify(obj), headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
  return r.json();
}

const $ = id => document.getElementById(id);
let listas = null, sesion = null, ventaEditada = null;

// ---------- utilidades ----------
function toast(t, ms = 2600) {
  const e = $('toast'); e.textContent = t; e.classList.remove('oculto');
  clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.add('oculto'), ms);
}
function hoy() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
function fechaBonita(f) { if (!f) return ''; const [a, m, d] = f.slice(0, 10).split('-'); return `${d}/${m}/${a}`; }
function fechaHora(iso) { const d = new Date(iso); return d.toLocaleDateString('es-ES') + ' ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); }
function uid() { return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)); }
function esc(t) { return String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function norm(t) { return String(t || '').trim().toLocaleUpperCase('es-ES'); }
function numero(t) { const n = parseFloat(String(t).replace(',', '.')); return isNaN(n) ? 0 : n; }
// La misma cuenta que hace Access (modVentasMovil.HuellaMovil): así se comprueba el código sin internet
function huella(nombre, codigo) {
  const s = norm(nombre) + '|' + norm(codigo);
  let h = 7;
  for (let i = 0; i < s.length; i++) { h = h * 131 + s.charCodeAt(i); h = h - Math.floor(h / 2147483647) * 2147483647; }
  return String(h);
}
function base64Utf8(t) {
  const b = new TextEncoder().encode(t); let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------- pantallas ----------
const VISTAS = ['vEmpezar', 'vAnulado', 'vInicio', 'vVenta'];
function mostrar(v, titulo, sub) {
  VISTAS.forEach(x => $(x).classList.toggle('oculto', x !== v));
  $('tituloPantalla').textContent = titulo || 'VENTAS PANADERÍA';
  $('subtitulo').textContent = sub || '';
  $('btnAtras').classList.toggle('oculto', v !== 'vVenta');
  $('btnMenu').classList.toggle('oculto', v !== 'vInicio');
  window.scrollTo(0, 0);
}
function abrirDlg(id) { const d = $(id); if (!d.open) d.showModal(); }
function cerrarDlg(id) { const d = $(id); if (d.open) d.close(); }

// ---------- listas de la panadería ----------
function leerArchivo(input) {
  const f = input.files && input.files[0];
  input.value = '';
  if (!f) return;
  const r = new FileReader();
  r.onload = () => procesarListas(String(r.result || ''));
  r.onerror = () => toast('No se ha podido leer el archivo');
  r.readAsText(f, 'utf-8');
}
function listasDe(d) {
  return {
    fecha: d.generado || new Date().toISOString(),
    correo: d.correo_empresa || CORREO_POR_DEFECTO,
    buzon: d.buzon || (listas && listas.buzon) || '',
    clientes: d.clientes || [], productos: d.productos || [], moviles: d.moviles || []
  };
}
async function procesarListas(texto) {
  let d;
  try { d = JSON.parse(texto.replace(/^\uFEFF/, '')); } catch (e) { return toast('Ese archivo no es el de las listas de la panadería', 4000); }
  if (!d || d.formato !== FORMATO_LISTAS) return toast('Ese archivo no es el de las listas de la panadería', 4000);
  listas = listasDe(d);
  await BD.guardar('listas', listas);
  cerrarDlg('dlgMenu');
  if (sesion) {
    if (!movilValido(sesion.nombre, sesion.codigo)) return anular();
    toast('✔ Listas nuevas cargadas', 3000);
    return pintarInicio();
  }
  $('listasCargadas').textContent = `✔ Listas cargadas: ${listas.clientes.length} clientes y ${listas.productos.length} productos.`;
  $('listasCargadas').classList.remove('oculto');
  $('loginNombre').innerHTML = '<option value="">— Elige tu nombre —</option>' +
    listas.moviles.map(m => `<option>${esc(m.nombre)}</option>`).join('');
  $('pasoQuien').classList.remove('oculto');
  if (!listas.moviles.length) {
    $('loginError').textContent = 'En la panadería todavía no han dado de alta ningún móvil.';
    $('loginError').classList.remove('oculto');
  }
}
function movilValido(nombre, codigo) {
  return !!(listas && listas.moviles.some(m => norm(m.nombre) === norm(nombre) && String(m.h) === huella(nombre, codigo)));
}
$('archivoListas').addEventListener('change', e => leerArchivo(e.target));
$('archivoListas2').addEventListener('change', e => leerArchivo(e.target));

$('btnEntrar').addEventListener('click', async () => {
  const nombre = $('loginNombre').value, codigo = norm($('loginCodigo').value);
  const err = $('loginError');
  err.classList.add('oculto');
  if (!nombre) { err.textContent = 'Elige tu nombre.'; err.classList.remove('oculto'); return; }
  if (!codigo) { err.textContent = 'Escribe el código que te ha dado el jefe.'; err.classList.remove('oculto'); return; }
  if (!movilValido(nombre, codigo)) { err.textContent = 'Ese código no es el de ' + nombre + '. Pregunta al jefe.'; err.classList.remove('oculto'); return; }
  sesion = { nombre, codigo };
  await BD.guardar('sesion', sesion);
  pintarInicio();
  toast('Hola, ' + nombre);
});

async function anular() {
  await BD.vaciarTodo();
  sesion = null; listas = null;
  mostrar('vAnulado', 'VENTAS PANADERÍA');
}
$('btnVolverEmpezar').addEventListener('click', () => empezar());

$('btnEntrarBuzon').addEventListener('click', async () => {
  const nombre = $('buzNombre').value.trim(), codigo = norm($('buzCodigo').value);
  const err = $('buzError'), b = $('btnEntrarBuzon');
  err.classList.add('oculto');
  if (!nombre || !codigo) { err.textContent = 'Escribe tu nombre y tu código.'; err.classList.remove('oculto'); return; }
  b.disabled = true; b.textContent = 'Comprobando…';
  try {
    const r = await buzonGet({ accion: 'listas', nombre, codigo });
    if (!r.ok) {
      err.textContent = r.error === 'anulado' ? 'Ese nombre o ese código no valen. Pregunta al jefe (tiene que estar dado de alta y Activo).'
        : r.error === 'sinlistas' ? 'La panadería todavía no ha mandado las listas. Dile al jefe que pulse ENVIAR LISTAS.'
        : 'No se ha podido entrar: ' + (r.error || 'error');
      err.classList.remove('oculto'); return;
    }
    listas = listasDe(r.listas);
    const sa = t => norm(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
    const m = listas.moviles.find(x => sa(x.nombre) === sa(nombre) && String(x.h) === huella(x.nombre, codigo));
    sesion = { nombre: m ? m.nombre : nombre, codigo };
    await BD.guardar('listas', listas);
    await BD.guardar('sesion', sesion);
    pintarInicio();
    toast('Hola, ' + sesion.nombre);
  } catch (e) {
    err.textContent = 'Sin conexión a internet. Vuelve a probar cuando tengas cobertura.'; err.classList.remove('oculto');
  } finally { b.disabled = false; b.textContent = 'Entrar'; }
});

// Al abrir la app: listas nuevas y ventas pendientes, solas
async function sincronizarBuzon() {
  if (!urlBuzon() || !sesion) return;
  try {
    const r = await buzonGet({ accion: 'listas', nombre: sesion.nombre, codigo: sesion.codigo });
    if (!r.ok && r.error === 'anulado') return anular();
    if (r.ok && r.listas && r.listas.generado !== listas.fecha) {
      listas = listasDe(r.listas);
      await BD.guardar('listas', listas);
      if (!$('vInicio').classList.contains('oculto')) pintarInicio();
    }
  } catch (e) { return; }
  if (await BD.leer('envioPendiente')) enviarPorBuzon(true);
}
window.addEventListener('online', () => sincronizarBuzon());
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizarBuzon(); });

function empezar() {
  $('pasoBuzon').classList.toggle('oculto', !urlBuzon());
  $('pasoArchivo').open = !urlBuzon();
  $('buzError').classList.add('oculto');
  $('listasCargadas').classList.add('oculto');
  $('pasoQuien').classList.add('oculto');
  $('loginError').classList.add('oculto');
  $('loginCodigo').value = '';
  mostrar('vEmpezar', 'VENTAS PANADERÍA', 'Primera vez');
}

// ---------- inicio ----------
async function pintarInicio() {
  mostrar('vInicio', 'VENTAS PANADERÍA', sesion.nombre);
  const todas = await BD.ventas();
  const pend = todas.filter(v => v.estado !== 'enviada');
  const limite = Date.now() - 7 * 864e5;
  const env = todas.filter(v => v.estado === 'enviada' && new Date(v.enviado).getTime() > limite);
  // las enviadas de hace más de 30 días se borran del móvil (ya están en la panadería)
  todas.filter(v => v.estado === 'enviada' && new Date(v.enviado).getTime() < Date.now() - 30 * 864e5)
    .forEach(v => BD.borrarVenta(v.id));
  $('tPendientes').textContent = `Pendientes de enviar (${pend.length})`;
  $('listaPendientes').innerHTML = pend.length ? pend.map(v => itemVenta(v, true)).join('') :
    '<li class="vacia">No hay ventas pendientes 👍</li>';
  $('listaEnviadas').innerHTML = env.length ? env.map(v => itemVenta(v, false)).join('') : '<li class="vacia">—</li>';
  const b = $('btnEnviar');
  b.classList.toggle('oculto', !pend.length);
  b.textContent = `📤 ENVIAR ${pend.length} VENTA${pend.length === 1 ? '' : 'S'} A LA PANADERÍA`;
  document.querySelectorAll('#listaPendientes li[data-id]').forEach(li =>
    li.addEventListener('click', () => abrirVenta(li.dataset.id)));
  document.querySelectorAll('#listaEnviadas li[data-id]').forEach(li =>
    li.addEventListener('click', () => verEnviada(li.dataset.id)));
}
function itemVenta(v, editable) {
  const prods = (v.lineas || []).map(l => `${l.cantidad} ${l.producto}`).join(', ');
  return `<li data-id="${esc(v.id)}"><b>${esc(v.cliente)}</b>` +
    `<small>${fechaBonita(v.fecha)} · ${esc(prods)}${v.observaciones ? ' · 💬' : ''}</small></li>`;
}
$('btnNueva').addEventListener('click', () => abrirVenta(null));

// ---------- ver una venta ya enviada (solo para revisar, no se puede cambiar) ----------
async function verEnviada(id) {
  const v = await BD.venta(id);
  if (!v) return;
  const env = v.enviado ? new Date(v.enviado) : null;
  const hora = env ? `${String(env.getDate()).padStart(2, '0')}/${String(env.getMonth() + 1).padStart(2, '0')}/${env.getFullYear()} a las ${String(env.getHours()).padStart(2, '0')}:${String(env.getMinutes()).padStart(2, '0')}` : '';
  $('verTitulo').textContent = v.cliente || '';
  $('verDatos').innerHTML =
    `<p><b>Fecha de la venta:</b> ${fechaBonita(v.fecha)}</p>` +
    (hora ? `<p><b>Enviada:</b> ${hora}</p>` : '') +
    `<table class="detalle"><thead><tr><th>Producto</th><th>Cant.</th></tr></thead><tbody>` +
    (v.lineas || []).map(l => `<tr><td>${esc(l.producto)}</td><td>${esc(l.cantidad)}</td></tr>`).join('') +
    `</tbody></table>` +
    `<p><b>Observaciones:</b> ${v.observaciones ? esc(v.observaciones).replace(/\n/g, '<br>') : '—'}</p>`;
  abrirDlg('dlgVer');
}
$('verCerrar').addEventListener('click', () => cerrarDlg('dlgVer'));

// ---------- venta ----------
function rellenarListas() {}   // las listas se muestran con autocompletar() (desplegable vertical)

// ---------- desplegable vertical (en vez del de Android, que sale en horizontal) ----------
function sinAcentos(t) { return norm(t).normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function autocompletar(input, dameLista) {
  const caja = input.parentElement.querySelector('.sugerencias');
  if (!caja) return;
  const pintar = () => {
    const t = sinAcentos(input.value);
    const todos = (dameLista() || []).map(x => x.nombre);
    const emp = todos.filter(n => sinAcentos(n).startsWith(t));
    const con = todos.filter(n => !sinAcentos(n).startsWith(t) && sinAcentos(n).includes(t));
    const res = emp.concat(con).slice(0, 60);
    if (!res.length || (res.length === 1 && sinAcentos(res[0]) === t)) { caja.classList.add('oculto'); return; }
    caja.innerHTML = res.map(n => `<div>${esc(n)}</div>`).join('');
    caja.classList.remove('oculto');
    caja.scrollTop = 0;
  };
  const ajustar = () => {
    if (caja.classList.contains('oculto')) return;
    const alto = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    caja.style.maxHeight = Math.max(140, alto - input.getBoundingClientRect().bottom - 10) + 'px';
  };
  const subir = () => setTimeout(() => {      // cuando sale el teclado, el campo sube arriba de la pantalla
    input.closest('.campo').scrollIntoView({ block: 'start', behavior: 'smooth' });
    setTimeout(ajustar, 350);
  }, 300);
  input.addEventListener('focus', () => { pintar(); ajustar(); subir(); });
  input.addEventListener('input', () => { pintar(); ajustar(); });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', ajustar);
  input.addEventListener('blur', () => setTimeout(() => caja.classList.add('oculto'), 150));
  caja.addEventListener('pointerdown', e => e.preventDefault());   // que no se cierre el teclado antes de elegir
  caja.addEventListener('click', e => {
    const d = e.target.closest('div'); if (!d || d === caja) return;
    input.value = d.textContent;
    caja.classList.add('oculto');
    input.dispatchEvent(new Event('change'));
    input.blur();
  });
}
function buscar(lista, texto) { const t = norm(texto); return lista.find(x => norm(x.nombre) === t); }

function filaLinea(l = {}) {
  const div = document.createElement('div');
  div.className = 'linea';
  const idp = 'prod-' + uid();
  div.innerHTML = `<div class="campo"><input class="producto" id="${idp}" placeholder="Producto" autocomplete="off" value="${esc(l.producto || '')}">
    <button type="button" class="mic" data-destino="${idp}" aria-label="Dictar producto"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><line x1="12" y1="18" x2="12" y2="21.5"/></svg></button>
    <div class="sugerencias oculto"></div></div>
    <div class="cantidad"><button type="button" class="menos" aria-label="Menos">−</button>
    <input class="cant" type="text" inputmode="decimal" value="${esc(l.cantidad ?? 1)}" aria-label="Cantidad">
    <button type="button" class="mas" aria-label="Más">+</button></div>
    <button type="button" class="quitar" aria-label="Quitar producto">✕</button>`;
  const cant = div.querySelector('.cant');
  autocompletar(div.querySelector('.producto'), () => listas && listas.productos);
  activarMic(div.querySelector('.mic'));
  div.querySelector('.menos').addEventListener('click', () => { cant.value = Math.max(0, numero(cant.value) - 1); });
  div.querySelector('.mas').addEventListener('click', () => { cant.value = numero(cant.value) + 1; });
  div.querySelector('.quitar').addEventListener('click', () => {
    if (document.querySelectorAll('#lineas .linea').length > 1) div.remove();
    else { div.querySelector('.producto').value = ''; cant.value = 1; }
  });
  $('lineas').appendChild(div);
  return div;
}
async function abrirVenta(id) {
  rellenarListas();
  ventaEditada = id ? await BD.venta(id) : null;
  const v = ventaEditada || { fecha: hoy(), cliente: '', lineas: [{}], observaciones: '' };
  $('vFecha').value = v.fecha;
  $('vCliente').value = v.cliente;
  $('vObs').value = v.observaciones || '';
  $('lineas').innerHTML = '';
  (v.lineas.length ? v.lineas : [{}]).forEach(l => filaLinea(l));
  $('avisoCliente').classList.add('oculto');
  $('btnBorrarVenta').classList.toggle('oculto', !ventaEditada);
  mostrar('vVenta', ventaEditada ? 'MODIFICAR VENTA' : 'NUEVA VENTA', sesion.nombre);
}
$('btnLinea').addEventListener('click', () => filaLinea().querySelector('.producto').focus());
autocompletar($('vCliente'), () => listas && listas.clientes);
$('vCliente').addEventListener('change', () => {
  const v = $('vCliente').value.trim();
  $('avisoCliente').classList.toggle('oculto', !v || !!buscar(listas.clientes, v));
});
$('frmVenta').addEventListener('submit', async e => {
  e.preventDefault();
  pararMic();
  const cliente = $('vCliente').value.trim();
  if (!cliente) return toast('Falta el cliente');
  const lineas = [...document.querySelectorAll('#lineas .linea')].map(div => {
    const nombre = div.querySelector('.producto').value.trim();
    const p = buscar(listas.productos, nombre);
    return { producto: p ? p.nombre : nombre, producto_id: p ? p.id : null, cantidad: numero(div.querySelector('.cant').value) };
  }).filter(l => l.producto && l.cantidad > 0);
  if (!lineas.length) return toast('Pon al menos un producto con su cantidad');
  const c = buscar(listas.clientes, cliente);
  const v = ventaEditada || { id: uid(), creado: new Date().toISOString() };
  Object.assign(v, {
    fecha: $('vFecha').value || hoy(), cliente: c ? c.nombre : cliente, cliente_id: c ? c.id : null,
    lineas, observaciones: $('vObs').value.trim(), estado: 'pendiente', vendedor: sesion.nombre
  });
  await BD.guardarVenta(v);
  toast('✔ Venta guardada');
  pintarInicio();
});
$('btnBorrarVenta').addEventListener('click', async () => {
  if (!ventaEditada || !confirm('¿Borrar esta venta? No se mandará a la panadería.')) return;
  await BD.borrarVenta(ventaEditada.id);
  toast('Venta borrada'); pintarInicio();
});
$('btnAtras').addEventListener('click', () => { pararMic(); pintarInicio(); });

// ---------- micrófono (mantener pulsado, como en WhatsApp) ----------
const Reconocedor = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, micBoton = null, micInicio = 0, micFijo = false, textoBase = '';
function pararMic() { try { rec && rec.stop(); } catch (e) {} }
function empezarMic(boton) {
  if (!Reconocedor) { toast('Este móvil no deja dictar aquí: usa el micrófono 🎤 del teclado', 4500); return false; }
  const destino = $(boton.dataset.destino);
  pararMic();
  rec = new Reconocedor();
  rec.lang = 'es-ES'; rec.interimResults = true; rec.continuous = true;
  textoBase = destino.value ? destino.value.replace(/\s+$/, '') + ' ' : '';
  rec.onresult = ev => {
    let fin = '', prov = '';
    for (let i = 0; i < ev.results.length; i++) {
      const t = ev.results[i][0].transcript;
      if (ev.results[i].isFinal) fin += t; else prov += t;
    }
    let txt = (fin + prov).trim();
    if (destino.tagName === 'TEXTAREA' && txt && !textoBase) txt = txt.charAt(0).toUpperCase() + txt.slice(1);
    destino.value = destino.tagName === 'TEXTAREA' ? textoBase + txt : txt || destino.value;
    if (destino.tagName === 'INPUT') destino.dispatchEvent(new Event('input'));
    if (destino.id === 'vCliente') destino.dispatchEvent(new Event('change'));
  };
  rec.onerror = ev => { if (ev.error === 'not-allowed') toast('Hay que dar permiso al micrófono', 4000); };
  rec.onend = () => { if (micBoton) micBoton.classList.remove('escuchando'); micBoton = null; micFijo = false; $('estadoMic').classList.add('oculto'); rec = null; };
  try { rec.start(); } catch (e) { return false; }
  micBoton = boton; boton.classList.add('escuchando');
  $('estadoMic').textContent = '🔴 Escuchando… suelta el botón para terminar';
  $('estadoMic').classList.remove('oculto');
  return true;
}
function activarMic(b) {
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (micBoton === b && micFijo) { pararMic(); return; }      // segundo toque: termina
    if (empezarMic(b)) { micInicio = Date.now(); micFijo = false; }
  });
  const soltar = () => {
    if (micBoton !== b) return;
    if (Date.now() - micInicio < 400) {                         // toque corto: sigue escuchando hasta otro toque
      micFijo = true; $('estadoMic').textContent = '🔴 Escuchando… toca otra vez el micrófono para terminar';
    } else pararMic();
  };
  b.addEventListener('pointerup', soltar);
  b.addEventListener('pointercancel', soltar);
  b.addEventListener('contextmenu', e => e.preventDefault());
}
document.querySelectorAll('.mic').forEach(activarMic);

// ---------- envío a la panadería ----------
let envioActual = null;
function textoEnvio(ventas) {
  return JSON.stringify({
    formato: FORMATO_VENTAS, version: 1, app: VERSION_APP, enviado: new Date().toISOString(),
    movil: { nombre: sesion.nombre, codigo: sesion.codigo },
    ventas: ventas.map(v => ({ id: v.id, fecha: v.fecha, cliente: v.cliente, cliente_id: v.cliente_id,
      observaciones: v.observaciones, creado: v.creado, lineas: v.lineas }))
  });
}
async function enviarPorBuzon(silencioso, reenviar) {
  let texto, ids = [], n;
  if (reenviar) {
    const u = await BD.leer('ultimoEnvio');
    if (!u) return toast('Todavía no se ha mandado nada');
    texto = u.texto; n = u.n;
  } else {
    const pend = (await BD.ventas()).filter(v => v.estado !== 'enviada');
    if (!pend.length) { await BD.guardar('envioPendiente', false); if (!silencioso) toast('No hay ventas pendientes 👍'); return; }
    texto = textoEnvio(pend); ids = pend.map(v => v.id); n = pend.length;
  }
  cerrarDlg('dlgMenu');
  const b = $('btnEnviar'); b.disabled = true;
  if (!silencioso) toast('Enviando…', 8000);
  try {
    const r = await buzonPost({ accion: 'ventas', datos: JSON.parse(texto) });
    if (!r.ok) {
      if (r.error === 'anulado') return anular();
      throw new Error(r.error || 'error');
    }
    const ahora = new Date().toISOString();
    for (const id of ids) {
      const v = await BD.venta(id);
      if (v) { v.estado = 'enviada'; v.enviado = ahora; await BD.guardarVenta(v); }
    }
    if (!reenviar) await BD.guardar('ultimoEnvio', { texto, fecha: ahora, n });
    await BD.guardar('envioPendiente', false);
    pintarInicio();
    toast(`✔ ${n} venta(s) enviada(s) a la panadería`, 3500);
  } catch (e) {
    await BD.guardar('envioPendiente', true);
    if (!silencioso) toast('Sin conexión: las ventas se quedan guardadas y se enviarán solas cuando haya internet', 5000);
  } finally { b.disabled = false; }
}
async function abrirEnvio(reenviar) {
  if (urlBuzon()) return enviarPorBuzon(false, reenviar);
  if (reenviar) {
    const u = await BD.leer('ultimoEnvio');
    if (!u) return toast('Todavía no se ha mandado nada');
    envioActual = { texto: u.texto, ids: [], n: u.n, reenvio: true };
    $('envioTexto').textContent = `Se vuelve a mandar lo del ${fechaHora(u.fecha)} (${u.n} venta/s). En la panadería no se duplica nada.`;
  } else {
    const pend = (await BD.ventas()).filter(v => v.estado !== 'enviada');
    if (!pend.length) return toast('No hay ventas pendientes 👍');
    envioActual = { texto: textoEnvio(pend), ids: pend.map(v => v.id), n: pend.length };
    $('envioTexto').textContent = `Hay ${pend.length} venta(s) para mandar a la panadería.`;
  }
  $('envioConfirmar').classList.add('oculto');
  cerrarDlg('dlgMenu');
  abrirDlg('dlgEnvio');
  mandarPorCorreo();   // se abre el correo ya escrito para la panadería
}
function mandarPorCorreo() {
  const correo = (listas && listas.correo) || CORREO_POR_DEFECTO;
  const b64 = base64Utf8(envioActual.texto).replace(/(.{76})/g, '$1\n');
  const asunto = 'Ventas VP - ' + sesion.nombre + ' - ' + fechaHora(new Date().toISOString());
  const cuerpo = `Ventas de ${sesion.nombre} para la panadería (${envioActual.n}).\n` +
    'No hay que tocar nada: Access lo lee solo al pulsar IMPORTAR VENTAS.\n\n' +
    'VP-DATOS-INICIO\n' + b64 + '\nVP-DATOS-FIN\n';
  const url = 'mailto:' + correo + '?subject=' + encodeURIComponent(asunto) + '&body=' + encodeURIComponent(cuerpo);
  if (url.length > 180000) return toast('Hay demasiadas ventas juntas para un correo: usa «Otra forma»', 5000);
  const a = document.createElement('a');
  a.href = url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  $('envioTexto').textContent = `Se ha abierto el correo para ${correo} con todo escrito (${envioActual.n} venta/s). Pulsa ENVIAR (➤) y vuelve aquí.`;
  $('envioConfirmar').classList.remove('oculto');
}
function archivoEnvio() {
  const nombre = 'Ventas ' + sesion.nombre.replace(/[^\p{L}\p{N} ]/gu, '') + ' ' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '.txt';
  return new File([envioActual.texto], nombre, { type: 'text/plain' });
}
$('envioGmail').addEventListener('click', mandarPorCorreo);
$('envioCompartir').addEventListener('click', async () => {
  const f = archivoEnvio();
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f], title: f.name, text: 'Ventas para la panadería (' + sesion.nombre + ')' }); $('envioConfirmar').classList.remove('oculto'); }
    catch (e) { if (e.name !== 'AbortError') toast('No se pudo compartir: ' + e.message, 4000); }
  } else {
    const url = URL.createObjectURL(f), a = document.createElement('a');
    a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast('Archivo guardado en Descargas: mándalo tú por WhatsApp o correo', 5000);
    $('envioConfirmar').classList.remove('oculto');
  }
});
$('envioSi').addEventListener('click', async () => {
  if (!envioActual.reenvio) {
    const ahora = new Date().toISOString();
    for (const id of envioActual.ids) {
      const v = await BD.venta(id);
      if (v) { v.estado = 'enviada'; v.enviado = ahora; await BD.guardarVenta(v); }
    }
    await BD.guardar('ultimoEnvio', { texto: envioActual.texto, fecha: ahora, n: envioActual.n });
  }
  cerrarDlg('dlgEnvio'); pintarInicio();
  toast('✔ Enviado a la panadería');
});
$('envioNo').addEventListener('click', () => { cerrarDlg('dlgEnvio'); toast('Siguen pendientes. Vuelve a pulsar ENVIAR cuando puedas.', 3500); });
$('envioCerrar').addEventListener('click', () => cerrarDlg('dlgEnvio'));
$('btnEnviar').addEventListener('click', () => abrirEnvio(false));
$('btnReenviar').addEventListener('click', () => abrirEnvio(true));

// ---------- menú ----------
$('btnMenu').addEventListener('click', () => {
  $('menuUsuario').textContent = sesion.nombre;
  $('menuListas').textContent = `Listas de la panadería del ${fechaHora(listas.fecha)} (${listas.clientes.length} clientes, ${listas.productos.length} productos).`;
  abrirDlg('dlgMenu');
});
$('menuCerrar').addEventListener('click', () => cerrarDlg('dlgMenu'));
$('btnSalir').addEventListener('click', async () => {
  const pend = (await BD.ventas()).filter(v => v.estado !== 'enviada').length;
  if (!confirm((pend ? `⚠️ Hay ${pend} venta(s) SIN ENVIAR que se perderán.\n\n` : '') + '¿Salir y borrar todos los datos de este móvil?')) return;
  await BD.vaciarTodo(); sesion = null; listas = null;
  cerrarDlg('dlgMenu'); empezar();
});

// ---------- instalar ----------
let avisoInstalar = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); avisoInstalar = e; $('btnInstalar').classList.remove('oculto'); });
$('btnInstalar').addEventListener('click', async () => {
  if (!avisoInstalar) return; avisoInstalar.prompt(); await avisoInstalar.userChoice; avisoInstalar = null;
  $('btnInstalar').classList.add('oculto');
});
const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const instalada = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
$('btnOcultarIOS').addEventListener('click', async () => { $('ayudaIOS').classList.add('oculto'); await BD.guardar('iosVisto', true); });

// ---------- arranque ----------
(async function arrancar() {
  $('version').textContent = VERSION_APP;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  listas = await BD.leer('listas');
  sesion = await BD.leer('sesion');
  // archivo compartido con la app (Gmail/WhatsApp > Compartir > Ventas)
  const comp = await BD.leer('archivoCompartido');
  if (comp) { await BD.borrar('archivoCompartido'); history.replaceState(null, '', './'); }
  if (sesion && listas) {
    if (!movilValido(sesion.nombre, sesion.codigo)) return anular();
    await pintarInicio();
    if (esIOS && !instalada && !(await BD.leer('iosVisto'))) $('ayudaIOS').classList.remove('oculto');
    if (comp) procesarListas(comp.texto);
    sincronizarBuzon();
  } else {
    empezar();
    if (comp) procesarListas(comp.texto);
  }
})();
