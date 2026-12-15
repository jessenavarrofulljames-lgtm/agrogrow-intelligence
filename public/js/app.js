// AgroGrow Intelligence · interfaz (SPA sin dependencias)
import { hojasXlsx, leerCsv } from './xlsx.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const main = $('#main');
let META = null;

// ---------- utilidades ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const eur = (n, dec = 0) => (n == null || isNaN(n) ? '—' : Number(n).toLocaleString('es-ES', { maximumFractionDigits: dec, minimumFractionDigits: 0 }) + ' €');
const nf = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES'));
const pct = (n) => (n == null ? '—' : n.toLocaleString('es-ES') + ' %');
const fecha = (s) => (s ? new Date(s.length <= 10 ? s + 'T12:00:00' : s.replace(' ', 'T') + 'Z').toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const hoyISO = () => new Date().toISOString().slice(0, 10);
const urlSegura = (u) => (/^https?:\/\//i.test(u || '') ? u : u ? 'https://' + u : '');
const nombreEstado = (k) => META.estados.find((e) => e[0] === k)?.[1] || k;
const nombreAut = (k) => META.autorizaciones.find((e) => e[0] === k)?.[1] || k;
/** Enlaces de búsqueda para completar a mano lo que no se ve desde el servidor (ficha de Google, Facebook, Instagram). */
function buscadores(e) {
  const q = (e.nombre_comercial || '') + ' ' + (e.localidad || '');
  const u = (base, t) => `<a href="${base}${encodeURIComponent(t)}" target="_blank" rel="noopener noreferrer">`;
  return [
    u('https://www.google.com/maps/search/', q) + 'Google Maps</a>',
    u('https://www.google.com/search?q=', q) + 'Google</a>',
    u('https://www.facebook.com/search/pages/?q=', q) + 'Facebook</a>',
    u('https://www.google.com/search?q=site%3Ainstagram.com+', q) + 'Instagram</a>',
  ].join(' · ');
}

const FILTRO = { persona_fisica: 'Sin nombre comercial', no_comercio: 'No es comercio' };
const OPORT = { muy_alta: 'Muy alta', alta: 'Alta', media: 'Media', baja: 'Baja', sin_datos: 'Sin datos suficientes' };
const PRIOR = { alta: 'Alta', media: 'Media', baja: 'Baja', datos: 'Faltan datos' };
const SERV = { local: 'Arranque Local', web: 'Web', catalogo: 'Web con catálogo', visible: 'Visible', activo: 'Activo', impulso: 'Impulso', mant_web: 'Mant. web', mant_catalogo: 'Mant. catálogo' };
const AUT_OK = new Set(['solicitud_entrante', 'consentimiento', 'relacion_previa']);

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (err ? ' err' : '');
  t.hidden = false;
  clearTimeout(t._t);
  t._t = setTimeout(() => (t.hidden = true), err ? 6000 : 3000);
}

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: {} };
  if (init.method !== 'GET') init.headers['X-AGI'] = '1';
  if (opts.body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body);
  }
  const r = await fetch('/api' + path, init);
  if (r.status === 401) {
    location.href = '/login.html';
    throw new Error('Sesión caducada');
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || 'Error ' + r.status);
    e.status = r.status;
    e.data = data;
    throw e;
  }
  return data;
}

const opciones = (lista, sel, vacio) =>
  (vacio !== undefined ? `<option value="">${esc(vacio)}</option>` : '') +
  lista.map(([v, t]) => `<option value="${esc(v)}" ${String(sel ?? '') === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('');

function barras(items, { max, valor = (x) => x.v, etiqueta = (x) => x.t, sec, fmt = nf } = {}) {
  if (!items.length) return '<p class="muted">Sin datos todavía.</p>';
  const m = max ?? Math.max(1, ...items.map((x) => Math.max(valor(x), sec ? sec(x) : 0)));
  return `<div class="barras">${items
    .map((x) => {
      const v = valor(x);
      const s = sec ? sec(x) : null;
      return `<div class="barra" title="${esc(etiqueta(x))}: ${fmt(v)}${s != null ? ' · ' + fmt(s) : ''}"><span class="t">${esc(etiqueta(x))}</span><span class="b">${s != null ? `<i class="sec" style="width:${(s / m) * 100}%"></i>` : ''}<i style="width:${(v / m) * 100}%"></i></span><span class="v">${fmt(v)}${s != null ? ' / ' + fmt(s) : ''}</span></div>`;
    })
    .join('')}</div>`;
}

function etqScore(e) {
  if (!e.fecha_auditoria && e.score_min == null) return '<span class="muted">Sin auditar</span>';
  if (e.score_definitivo) return `<strong>${e.score}</strong>`;
  return `<span title="Provisional: faltan datos esenciales">${e.score_min}–${e.score_max} <span class="etq hip">prov.</span></span>`;
}

function segs(e) {
  try {
    return JSON.parse(e.segmentos || '[]').map((s) => `<span class="etq" title="${esc(META.segmentos[s])}">${s}</span>`).join(' ');
  } catch {
    return '';
  }
}

function servicios(e) {
  try {
    const s = JSON.parse(e.servicio_recomendado || '{}');
    return [...(s.altas || []), ...(s.cuotas || [])].map((x) => SERV[x] || x).join(' + ');
  } catch {
    return '';
  }
}

function qs(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== '' && v != null) p.set(k, v);
  return p.toString();
}

function leerFiltros(form) {
  return Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== ''));
}

function filtrosHtml(f = {}, { fechas = false } = {}) {
  const provs = (window.__provincias || []).map((p) => [p, p]);
  return `<form class="filtros" id="filtros">
    ${fechas ? `<label>Desde <input type="date" name="desde" value="${esc(f.desde || '')}"></label><label>Hasta <input type="date" name="hasta" value="${esc(f.hasta || '')}"></label>` : `<label>Buscar <input name="q" value="${esc(f.q || '')}" placeholder="Nombre, localidad, código"></label>`}
    <label>Provincia <select name="provincia">${opciones(provs, f.provincia, 'Todas')}</select></label>
    <label>País <select name="pais">${opciones((window.__paises || []).map((p) => [p, p]), f.pais, 'Todos')}</select></label>
    <label>Segmento <select name="segmento">${opciones(Object.entries(META.segmentos).map(([k, v]) => [k, k + ' · ' + v]), f.segmento, 'Todos')}</select></label>
    <label>Score mín. <input type="number" name="score_min" min="0" max="100" value="${esc(f.score_min || '')}" style="width:80px"></label>
    <label>Score máx. <input type="number" name="score_max" min="0" max="100" value="${esc(f.score_max || '')}" style="width:80px"></label>
    <label>Servicio <select name="servicio">${opciones(Object.entries(SERV), f.servicio, 'Todos')}</select></label>
    <label>Estado <select name="estado">${opciones(META.estados, f.estado, 'Todos')}</select></label>
    ${fechas ? '' : `<label>Prioridad <select name="prioridad">${opciones(Object.entries(PRIOR), f.prioridad, 'Todas')}</select></label>
    <label>Tipo <select name="tipo">${opciones(META.tipos.map((t) => [t, t]), f.tipo, 'Todos')}</select></label>
    <label>Auditado <select name="auditado">${opciones([['1', 'Sí'], ['0', 'No']], f.auditado, 'Todos')}</select></label>
    <label>Filtro previo <select name="filtro">${opciones([['apto', 'Auditables'], ['excluido', 'Excluidos']], f.filtro, 'Todos')}</select></label>`}
    <button class="sec peq" type="submit">Aplicar</button> <button class="sec peq" type="button" id="limpiar">Limpiar</button>
  </form>`;
}

function bindFiltros(base) {
  const f = $('#filtros');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = base + (qs(leerFiltros(f)) ? '?' + qs(leerFiltros(f)) : '');
  });
  $('#limpiar').onclick = () => (location.hash = base);
}

async function cargarListas() {
  // Provincias y países presentes en la base, para los filtros.
  const r = await api('/dashboard');
  window.__provincias = r.porProvincia.map((p) => p.provincia).filter((p) => p !== 'Sin provincia').sort((a, b) => a.localeCompare(b, 'es'));
  window.__paises = r.paises?.length ? r.paises : ['España'];
  const pend = await api('/actividades?pendientes=1');
  const venc = pend.filter((a) => (a.vence || '').slice(0, 10) <= hoyISO()).length;
  $('#n-agenda').hidden = !venc;
  $('#n-agenda').textContent = venc;
}

// ---------- vistas ----------
const RUTAS = {
  '': dashboard,
  establecimientos: tablaEst,
  e: fichaEst,
  auditoria: colaAuditoria,
  pipeline: pipeline,
  campanas: campanas,
  agenda: agenda,
  clientes: clientes,
  ingresos: ingresos,
  config: config,
};

async function router() {
  const [ruta, query] = location.hash.replace(/^#\/?/, '').split('?');
  const [vista, id] = ruta.split('/');
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  $$('.side nav a').forEach((a) => a.removeAttribute('aria-current'));
  const link = $$('.side nav a').find((a) => a.getAttribute('href') === '#/' + (vista === 'e' ? 'establecimientos' : vista));
  link?.setAttribute('aria-current', 'page');
  $('#side').classList.remove('abierto');
  main.innerHTML = '<p class="cargando">Cargando…</p>';
  try {
    await (RUTAS[vista] || dashboard)(params, id);
    main.focus({ preventScroll: true });
  } catch (e) {
    main.innerHTML = `<p class="aviso err">${esc(e.message)}</p>`;
  }
}

// ---------- Dashboard ----------
async function dashboard(f) {
  const d = await api('/dashboard?' + qs(f));
  const b = d.base, c = d.comercial;
  const k = (v, l, s = '', cls = '') => `<div class="kpi ${cls}"><div class="v">${v}</div><div class="l">${l}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
  const orden = ['0-30', '31-50', '51-75', '76-100', 'provisional'];
  const etiquetas = { '0-30': '0-30 · muy alta', '31-50': '31-50 · alta', '51-75': '51-75 · media', '76-100': '76-100 · baja', provisional: 'Provisional (faltan datos)' };
  const dist = orden.map((r) => ({ t: etiquetas[r], v: d.distribucion.find((x) => x.rango === r)?.n || 0 }));
  main.innerHTML = `
  <div class="top"><div><h1>Dashboard ejecutivo</h1><p>Todo se calcula en el momento con los datos de la base. <span class="etq real">real</span> = dato registrado; <span class="etq hip">potencial</span> = estimación con precios publicados.</p></div>
  <a class="btn sec" href="/api/exportar?tabla=establecimientos&${qs(f)}">Exportar CSV</a></div>
  ${filtrosHtml(f, { fechas: true })}
  <h2>Base y auditoría</h2>
  <div class="kpis">
    ${k(nf(b.identificados), 'Establecimientos identificados', `${nf(b.sin_verificar)} sin verificar · ${nf(b.dudosos)} dudosos`)}
    ${k(nf(b.auditados), 'Auditados', pct(b.pct_auditados) + ' completado')}
    ${k(nf(b.oportunidades), 'Oportunidades muy altas o altas')}
    ${k(nf(b.sin_web), 'Sin web localizada', 'Segmento C')}
    ${k(nf(b.web_obsoleta), 'Webs obsoletas', 'Segmento D')}
    ${k(nf(b.sin_catalogo), 'Webs sin catálogo', 'Segmento E')}
    ${k(nf(b.sin_google), 'Sin Google', 'Segmento A')}
    ${k(eur(b.ticket_pot), 'Altas potenciales', 'confianza media/alta', 'hip')}
    ${k(eur(b.mrr_pot) + '/mes', 'Recurrente potencial', 'confianza media/alta', 'hip')}
  </div>
  <h2>Comercial ${f.desde || f.hasta ? `<span class="muted">(${esc(f.desde || 'inicio')} → ${esc(f.hasta || 'hoy')})</span>` : ''}</h2>
  <div class="kpis">
    ${k(nf(c.contactos), 'Contactos realizados', nf(c.contactados) + ' establecimientos')}
    ${k(nf(c.leads), 'Leads cualificados', 'interesado o más')}
    ${k(pct(c.conversion), 'Conversión', 'clientes / contactados')}
    ${k(nf(c.clientes), 'Clientes contratados')}
    ${k(eur(c.facturacion_inicial), 'Facturación inicial')}
    ${k(eur(c.mrr) + '/mes', 'Ingresos recurrentes (MRR)', nf(c.clientes_activos) + ' clientes activos')}
    ${k(eur(c.inversion_publicitaria), 'Inversión publicitaria')}
    ${k(c.cac == null ? '—' : eur(c.cac), 'CAC', 'publicidad + captación / clientes')}
    ${k(c.cpl == null ? '—' : eur(c.cpl, 2), 'CPL', 'publicidad / leads')}
    ${k(eur(c.rentabilidad), 'Rentabilidad comercial', `ingresos ${eur(c.ingresos_periodo)} − gastos ${eur(c.gasto_total)}`)}
  </div>
  <div class="grid g2">
    <section class="card"><h2>Distribución del Digital Score</h2>${barras(dist)}</section>
    <section class="card"><h2>Oportunidades por servicio</h2>${barras(Object.entries(d.porServicio).map(([s, v]) => ({ t: SERV[s] || s, v })).sort((a, b) => b.v - a.v))}</section>
    <section class="card"><h2>Por región</h2><div class="leyenda"><span>Oportunidades</span><span class="sec">Total</span></div>${barras(d.porRegion.slice(0, 12).map((r) => ({ t: r.region, v: r.oportunidades, s: r.total })), { sec: (x) => x.s })}</section>
    <section class="card"><h2>Por provincia</h2><div class="leyenda"><span>Oportunidades</span><span class="sec">Total</span></div>${barras(d.porProvincia.slice(0, 12).map((r) => ({ t: r.provincia, v: r.oportunidades || 0, s: r.total })), { sec: (x) => x.s })}</section>
    <section class="card"><h2>Pipeline</h2>${barras(META.estados.map(([k2, n]) => ({ t: n, v: d.porEstado.find((x) => x.estado === k2)?.n || 0 })).filter((x) => x.v))}</section>
    <section class="card"><h2>Próximas acciones</h2>${
      d.proximas.length
        ? `<table><tbody>${d.proximas.map((p) => `<tr><td>${fecha(p.proxima_accion_fecha)}</td><td><a href="#/e/${p.id}">${esc(p.nombre_comercial)}</a><br><span class="muted">${esc(p.proxima_accion)}</span></td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">No hay acciones programadas.</p>'
    }</section>
  </div>
  <p class="muted">${d.notas.map(esc).join(' · ')}</p>`;
  bindFiltros('#/');
}

// ---------- Tabla de establecimientos ----------
async function tablaEst(f) {
  const limit = 100;
  const offset = Number(f.offset || 0);
  const d = await api('/establecimientos?' + qs({ ...f, limit, offset }));
  main.innerHTML = `
  <div class="top"><div><h1>Establecimientos</h1><p>${nf(d.total)} resultados</p></div>
  <div class="acciones"><button id="nuevo">Nuevo establecimiento</button><a class="btn sec" href="#/config?tab=importar">Importar Excel o CSV</a><a class="btn sec" href="/api/exportar?tabla=establecimientos&${qs(f)}">Exportar CSV</a></div></div>
  ${filtrosHtml(f)}
  <div class="tabla-wrap"><table>
    <thead><tr><th>Código</th><th>Nombre comercial</th><th>Localidad</th><th>Tipo</th><th class="n">Score</th><th>Oport.</th><th>Segm.</th><th>Servicio recomendado</th><th class="n">Alta / mes</th><th>Prioridad</th><th>Estado</th><th>Contacto</th></tr></thead>
    <tbody>${d.filas
      .map(
        (e) => `<tr>
        <td class="muted">${esc(e.codigo)}</td>
        <td><a href="#/e/${e.id}">${esc(e.nombre_comercial)}</a>${e.verificacion === 'dudoso' ? ' <span class="etq hip">dudoso</span>' : ''}${e.filtro_previo ? ` <span class="etq op-sin_datos">${FILTRO[e.filtro_previo]}</span>` : ''}${e.razon_social && e.razon_social !== e.nombre_comercial ? `<br><span class="muted">${esc(e.razon_social)}</span>` : ''}</td>
        <td>${esc(e.localidad || '')}<br><span class="muted">${esc(e.provincia || '')}</span></td>
        <td>${esc(e.tipo)}</td>
        <td class="n">${etqScore(e)}</td>
        <td>${e.oportunidad && e.fecha_auditoria ? `<span class="etq op-${e.oportunidad}">${OPORT[e.oportunidad]}</span>` : ''}</td>
        <td>${segs(e)}</td>
        <td>${esc(servicios(e))}</td>
        <td class="n">${e.ticket_inicial != null ? eur(e.ticket_inicial) + '<br>' + eur(e.mrr_potencial) : ''}</td>
        <td>${e.prioridad ? `<span class="etq pr-${e.prioridad}">${PRIOR[e.prioridad]}</span>` : ''}</td>
        <td>${esc(nombreEstado(e.estado))}</td>
        <td>${AUT_OK.has(e.autorizacion_contacto) ? '<span class="etq real">autorizado</span>' : `<span class="etq" title="${esc(nombreAut(e.autorizacion_contacto))}">no</span>`}</td></tr>`,
      )
      .join('')}</tbody></table></div>
  <div class="acciones" style="margin-top:10px">
    ${offset > 0 ? `<a class="btn sec" href="#/establecimientos?${qs({ ...f, offset: Math.max(0, offset - limit) })}">← Anteriores</a>` : ''}
    <span class="muted">${nf(offset + 1)}–${nf(Math.min(offset + limit, d.total))} de ${nf(d.total)}</span>
    ${offset + limit < d.total ? `<a class="btn sec" href="#/establecimientos?${qs({ ...f, offset: offset + limit })}">Siguientes →</a>` : ''}
  </div>`;
  bindFiltros('#/establecimientos');
  $('#nuevo').onclick = dialogoNuevo;
}

function dialogoNuevo() {
  const d = document.createElement('dialog');
  d.innerHTML = `<form method="dialog" class="grid" id="fn"><h2>Nuevo establecimiento</h2>
    <p class="muted">Solo datos comerciales públicos. Indica de dónde salen.</p>
    <div class="form">
      <label class="full">Nombre comercial * <input name="nombre_comercial" required></label>
      <label>Razón social <input name="razon_social"></label>
      <label>Tipo <select name="tipo">${opciones(META.tipos.map((t) => [t, t]), 'agrotienda')}</select></label>
      <label>Localidad <input name="localidad"></label>
      <label>Provincia <input name="provincia"></label>
      <label>Web <input name="web_url" placeholder="https://"></label>
      <label>Teléfono comercial <input name="telefono"></label>
      <label class="full">Fuente de los datos * <input name="fuente" required placeholder="p. ej. Google Maps, búsqueda «agrotienda Lugo», 14/12/2026"></label>
      <label class="full">Autorización de contacto <select name="autorizacion_contacto">${opciones(META.autorizaciones, 'sin_evaluar')}</select></label>
    </div>
    <div class="acciones"><button value="ok">Guardar</button><button class="sec" value="cancel" formnovalidate>Cancelar</button></div></form>`;
  document.body.append(d);
  d.showModal();
  d.addEventListener('close', async () => {
    if (d.returnValue !== 'ok') return d.remove();
    const datos = Object.fromEntries(new FormData($('#fn', d)));
    d.remove();
    try {
      const r = await api('/establecimientos', { method: 'POST', body: datos });
      location.hash = '#/e/' + r.id;
    } catch (e) {
      if (e.status === 409 && e.data?.duplicado) {
        if (confirm(`Ya existe «${e.data.duplicado.nombre_comercial}» (${e.data.duplicado.codigo}) en esa localidad. ¿Crear igualmente?`)) {
          const r = await api('/establecimientos', { method: 'POST', body: { ...datos, forzar: true } });
          location.hash = '#/e/' + r.id;
        } else location.hash = '#/e/' + e.data.duplicado.id;
      } else toast(e.message, true);
    }
  });
}

// ---------- Ficha ----------
async function fichaEst(f, id) {
  const d = await api('/establecimientos/' + id);
  const e = d.establecimiento;
  const tab = f.tab || 'resumen';
  const tabs = [['resumen', 'Ficha'], ['auditoria', 'Auditoría'], ['textos', 'Diagnóstico y mensajes'], ['actividad', 'Actividad'], ['contrato', 'Contrato']];
  main.innerHTML = `
  <div class="top"><div><p class="muted">${esc(e.codigo)} · ${esc(e.entidad)} · ${esc(e.tipo)}</p><h1>${esc(e.nombre_comercial)}</h1>
  <p>${esc([e.localidad, e.provincia, e.pais].filter(Boolean).join(', '))}</p></div>
  <div class="acciones"><span class="etq">${esc(nombreEstado(e.estado))}</span>${AUT_OK.has(e.autorizacion_contacto) ? '<span class="etq real">Contacto autorizado</span>' : `<span class="etq hip">${esc(nombreAut(e.autorizacion_contacto))}</span>`}</div></div>
  ${e.duplicado_de ? `<p class="aviso">Marcado como duplicado de <a href="#/e/${e.duplicado_de}">otro registro</a>. No cuenta en el dashboard.</p>` : ''}
  <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" aria-selected="${k === tab}" data-tab="${k}">${t}</button>`).join('')}</div>
  <div id="tab"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => (location.hash = `#/e/${id}?tab=${b.dataset.tab}`)));
  const cont = $('#tab');
  if (tab === 'resumen') return tabResumen(cont, d);
  if (tab === 'auditoria') return tabAuditoria(cont, d);
  if (tab === 'textos') return tabTextos(cont, d);
  if (tab === 'actividad') return tabActividad(cont, d);
  if (tab === 'contrato') return tabContrato(cont, d);
}

function tabResumen(cont, d) {
  const e = d.establecimiento;
  const campo = (n, l, tipo = 'text', extra = '') => `<label>${l} <input name="${n}" type="${tipo}" value="${esc(e[n] ?? '')}" ${extra}></label>`;
  let defs = [];
  try { defs = JSON.parse(e.deficiencias || '[]'); } catch {}
  cont.innerHTML = `<div class="cols-ficha">
  <form class="card" id="fe"><h2>Datos</h2><div class="form">
    ${campo('nombre_comercial', 'Nombre comercial', 'text', 'required')}${campo('razon_social', 'Razón social')}
    <label>Entidad <select name="entidad">${opciones([['empresa', 'Empresa'], ['establecimiento', 'Establecimiento'], ['sucursal', 'Sucursal']], e.entidad)}</select></label>
    <label>Tipo <select name="tipo">${opciones(META.tipos.map((t) => [t, t]), e.tipo)}</select></label>
    ${campo('localidad', 'Localidad')}${campo('provincia', 'Provincia')}${campo('pais', 'País')}${campo('cp', 'CP')}
    ${campo('direccion', 'Dirección')}${campo('web_url', 'Página web', 'url')}${campo('maps_url', 'URL de Google Maps', 'url')}
    ${campo('telefono', 'Teléfono comercial público')}${campo('email', 'Email comercial público', 'email')}
    ${campo('facebook_url', 'Facebook', 'url')}${campo('instagram_url', 'Instagram', 'url')}${campo('otras_redes', 'Otras redes')}
    <label>Estado comercial <select name="estado">${opciones(META.estados, e.estado)}</select></label>
    <label>Autorización de contacto <select name="autorizacion_contacto">${opciones(META.autorizaciones, e.autorizacion_contacto)}</select></label>
    ${campo('proxima_accion', 'Próxima acción')}${campo('proxima_accion_fecha', 'Fecha próxima acción', 'date')}
    <label>Verificación <select name="verificacion">${opciones([['pendiente', 'Pendiente'], ['verificado', 'Verificado'], ['dudoso', 'Coincidencia dudosa']], e.verificacion)}</select></label>
    ${campo('verificacion_nota', 'Nota de verificación')}
    ${campo('fuente', 'Fuente de los datos')}
    <label class="full">Observaciones <textarea name="observaciones">${esc(e.observaciones || '')}</textarea></label>
  </div><div class="acciones" style="margin-top:12px"><button>Guardar cambios</button><button type="button" class="sec" id="archivar">Archivar</button></div></form>
  <div class="grid">
    <section class="card"><h2>Digital Score</h2>
      ${e.fecha_auditoria || e.score_min != null ? `<div class="score-box"><div class="score-big">${e.score_definitivo ? e.score : e.score_min + '–' + e.score_max}</div>
      <div>${e.score_definitivo ? '' : '<span class="etq hip">Provisional</span><br>'}Cobertura ${e.cobertura} % · confianza ${esc(e.confianza)}<br>Oportunidad <span class="etq op-${e.oportunidad}">${OPORT[e.oportunidad] || ''}</span><br><span class="muted">Auditoría: ${fecha(e.fecha_auditoria)}</span></div></div>
      <dl class="datos" style="margin-top:10px"><dt>Segmentos</dt><dd>${segs(e) || '—'}</dd><dt>Necesidad</dt><dd>${esc(e.necesidad_principal || '—')}</dd>
      <dt>Recomendado</dt><dd>${esc(servicios(e) || '—')}</dd><dt>Alta potencial</dt><dd>${eur(e.ticket_inicial)}</dd><dt>Recurrente pot.</dt><dd>${eur(e.mrr_potencial)}/mes</dd>
      <dt>Prioridad</dt><dd>${e.prioridad ? `<span class="etq pr-${e.prioridad}">${PRIOR[e.prioridad]}</span>` : '—'}</dd></dl>
      ${defs.length ? `<h3 style="margin-top:12px">Principales deficiencias</h3><ul>${defs.slice(0, 6).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${e.argumento ? `<h3>Argumento</h3><p>${esc(e.argumento)}</p>` : ''}` : '<p class="muted">Sin auditar todavía.</p>'}
      <p class="buscar"><span class="muted">Comprobar a mano:</span> ${buscadores(e)}</p>
      <a class="btn sec" href="#/e/${e.id}?tab=auditoria">${e.fecha_auditoria ? 'Revisar auditoría' : 'Auditar ahora'}</a>
    </section>
    <section class="card"><h2>Procedencia</h2><dl class="datos">
      <dt>Fuente</dt><dd>${esc(e.fuente || '—')}</dd>
      <dt>Lote</dt><dd>${d.lote ? esc(d.lote.nombre) + ' · ' + esc(d.lote.origen) : '—'}</dd>
      ${d.lote ? `<dt>Uso autorizado</dt><dd>${esc(d.lote.autorizacion)}</dd>` : ''}
      <dt>Alta</dt><dd>${fecha(e.created_at)}</dd><dt>Actualizado</dt><dd>${fecha(e.updated_at)}</dd>
      <dt>Último contacto</dt><dd>${fecha(e.ultimo_contacto)}</dd></dl>
      ${d.sucursales.length ? `<h3 style="margin-top:12px">Misma razón social</h3><ul>${d.sucursales.map((s) => `<li><a href="#/e/${s.id}">${esc(s.nombre_comercial)}</a> · ${esc(s.localidad || '')}</li>`).join('')}</ul>` : ''}
      ${[e.web_url, e.maps_url, e.facebook_url, e.instagram_url].filter(Boolean).length ? `<h3 style="margin-top:12px">Enlaces</h3><ul>${[['Web', e.web_url], ['Google Maps', e.maps_url], ['Facebook', e.facebook_url], ['Instagram', e.instagram_url]].filter((x) => x[1]).map(([t, u]) => `<li><a href="${esc(urlSegura(u))}" target="_blank" rel="noopener noreferrer">${t}</a></li>`).join('')}</ul>` : ''}
    </section>
  </div></div>`;
  $('#fe').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const r = await api('/establecimientos/' + e.id, { method: 'PATCH', body: Object.fromEntries(new FormData(ev.target)) });
      toast(r.cambios ? 'Guardado' : 'Sin cambios');
      router();
    } catch (err) {
      toast(err.message, true);
    }
  });
  $('#archivar').onclick = async () => {
    if (!confirm('¿Archivar este establecimiento? Se puede recuperar desde la exportación completa.')) return;
    await api('/establecimientos/' + e.id, { method: 'DELETE' });
    location.hash = '#/establecimientos';
  };
}

function tabAuditoria(cont, d) {
  const e = d.establecimiento;
  let resp = d.auditoria ? JSON.parse(d.auditoria.respuestas) : {};
  const R = META.rubrica;
  cont.innerHTML = `<div class="cols-ficha">
  <form id="fa">
    <p class="aviso">Marca «No» solo cuando lo has comprobado. Si no has podido comprobarlo, deja «Sin dato»: no penaliza, pero baja la cobertura. Anota la evidencia y la fuente.</p>
    <div class="acciones" style="margin-bottom:12px">
      <button type="button" class="sec" id="auto" ${e.web_url ? '' : 'disabled title="Añade la web en la ficha"'}>Revisión automática de la web</button>
      <label style="display:inline-grid">Valoración Google <input name="valoracion" type="number" step="0.1" min="0" max="5" value="${esc(e.valoracion ?? '')}" style="width:90px"></label>
      <label style="display:inline-grid">Nº reseñas <input name="num_resenas" type="number" min="0" value="${esc(e.num_resenas ?? '')}" style="width:90px"></label>
    </div>
    <div id="autoRes"></div>
    ${R.bloques
      .map(
        (b) => `<section class="card bloque"><h2>${esc(b.nombre)} <span class="muted">· ${b.max} puntos</span></h2>
      ${R.indicadores
        .filter((i) => i.bloque === b.id)
        .map((i) => {
          const r = resp[i.id] || { v: 'nd' };
          return `<div class="ind" data-id="${i.id}">
          <div class="q">${i.id} · ${esc(i.nombre)} <span class="muted">(${i.puntos} p.)</span>${i.esencial ? ' <span class="etq">esencial</span>' : ''}${r.auto ? '<span class="auto">automático: revisar</span>' : ''}</div>
          <fieldset class="seg" style="border:1px solid #c9d1c4;padding:0;margin:0"><legend class="sr">${esc(i.nombre)}</legend>${[['si', 'Sí'], ['parcial', 'Parcial'], ['no', 'No'], ['nd', 'Sin dato']].map(([v, t]) => `<label><input type="radio" name="${i.id}" value="${v}" ${r.v === v ? 'checked' : ''}><span>${t}</span></label>`).join('')}</fieldset>
          <div class="ayuda"><strong>Sí:</strong> ${esc(i.si)} <strong>Parcial:</strong> ${esc(i.parcial)} <strong>No:</strong> ${esc(i.no)} ${i.depende ? `<em>Depende de ${i.depende}.</em>` : ''} · Fuente: ${esc(i.fuente)}</div>
          <div class="ev"><input name="${i.id}_ev" placeholder="Evidencia" value="${esc(r.ev || '')}" aria-label="Evidencia ${i.id}"><input name="${i.id}_url" placeholder="URL de la fuente" value="${esc(r.url || '')}" aria-label="Fuente ${i.id}"><input name="${i.id}_f" type="date" value="${esc(r.f || '')}" aria-label="Fecha de comprobación ${i.id}"></div>
          <input type="hidden" name="${i.id}_auto" value="${r.auto ? '1' : ''}">
        </div>`;
        })
        .join('')}</section>`,
      )
      .join('')}
  </form>
  <aside class="card sticky" id="resumen"></aside></div>`;

  const leer = () => {
    const fd = new FormData($('#fa'));
    const out = {};
    for (const i of R.indicadores) {
      const v = fd.get(i.id) || 'nd';
      out[i.id] = { v, ev: fd.get(i.id + '_ev') || undefined, url: fd.get(i.id + '_url') || undefined, f: fd.get(i.id + '_f') || (v !== 'nd' ? hoyISO() : undefined), auto: fd.get(i.id + '_auto') === '1' || undefined };
    }
    return out;
  };
  const resumen = (res, rec) => {
    $('#resumen').innerHTML = `<h2>Resultado</h2>
    <div class="score-box"><div class="score-big">${res.definitivo ? res.score : res.min + '–' + res.max}</div><div>${res.definitivo ? 'Definitivo' : '<span class="etq hip">Provisional</span>'}<br>Cobertura ${res.cobertura} % · confianza ${res.confianza}<br>Oportunidad <span class="etq op-${res.oportunidad}">${OPORT[res.oportunidad]}</span></div></div>
    ${res.faltanEsenciales.length ? `<p class="aviso">Faltan esenciales: ${res.faltanEsenciales.join(', ')}</p>` : ''}
    ${barras(res.bloques.map((b) => ({ t: b.nombre, v: Math.round((b.obtenidos / (b.max || 1)) * 100), o: Math.round(b.obtenidos), m: b.max })), { max: 100, fmt: (v) => v + ' %' })}
    ${rec ? `<dl class="datos" style="margin-top:10px"><dt>Segmentos</dt><dd>${rec.segmentos.join(', ') || '—'}</dd><dt>Necesidad</dt><dd>${esc(rec.necesidad)}</dd>
    <dt>Servicio</dt><dd>${esc([...rec.altas, ...rec.cuotas].map((x) => x.nombre).join(' + ') || '—')}</dd><dt>Alta</dt><dd>${eur(rec.ticket)}</dd><dt>Recurrente</dt><dd>${eur(rec.mrr)}/mes</dd><dt>Prioridad</dt><dd>${PRIOR[rec.prioridad]}</dd></dl>` : ''}
    <div class="acciones" style="margin-top:12px"><button type="button" class="sec" id="guardar">Guardar borrador</button><button type="button" id="cerrar">Cerrar auditoría</button></div>`;
    $('#guardar').onclick = () => guardar(false);
    $('#cerrar').onclick = () => guardar(true);
  };
  const guardar = async (cerrar) => {
    try {
      const fd = new FormData($('#fa'));
      const r = await api(`/establecimientos/${e.id}/auditoria`, { method: 'POST', body: { respuestas: leer(), cerrar, valoracion: fd.get('valoracion'), num_resenas: fd.get('num_resenas'), auto_web: window.__autoweb } });
      if (cerrar) return toast('Auditoría cerrada · estado: ' + nombreEstado(r.estado)), router();
      resumen(r.resultado, r.recomendacion);
      toast(cerrar ? 'Auditoría cerrada · estado: ' + nombreEstado(r.estado) : 'Borrador guardado');
    } catch (err) {
      toast(err.message, true);
    }
  };
  if (d.auditoria?.resultado) {
    const r = JSON.parse(d.auditoria.resultado);
    resumen(r, r.recomendacion);
  } else resumen({ definitivo: false, min: 0, max: 100, cobertura: 0, confianza: 'baja', oportunidad: 'media', faltanEsenciales: R.indicadores.filter((i) => i.esencial).map((i) => i.id), bloques: R.bloques.map((b) => ({ nombre: b.nombre, obtenidos: 0, max: b.max })) });
  window.__autoweb = null;
  $('#auto').onclick = async () => {
    $('#autoRes').innerHTML = '<p class="muted">Revisando la web…</p>';
    try {
      const a = await api(`/establecimientos/${e.id}/autoweb`, { method: 'POST', body: {} });
      if (a.error && !a.propuestas) throw new Error(a.error);
      window.__autoweb = a;
      let n = 0;
      for (const [id, r] of Object.entries(a.propuestas || {})) {
        const fila = $(`.ind[data-id="${id}"]`);
        const actual = $(`input[name="${id}"]:checked`)?.value;
        if (actual && actual !== 'nd' && $(`input[name="${id}_auto"]`).value !== '1') continue; // no pisar lo manual
        $(`input[name="${id}"][value="${r.v}"]`).checked = true;
        $(`input[name="${id}_ev"]`).value = r.ev || '';
        $(`input[name="${id}_url"]`).value = r.url || '';
        $(`input[name="${id}_f"]`).value = r.f || '';
        $(`input[name="${id}_auto"]`).value = '1';
        if (!$('.auto', fila)) $('.q', fila).insertAdjacentHTML('beforeend', '<span class="auto">automático: revisar</span>');
        n++;
      }
      const det = a.detectado || {};
      $('#autoRes').innerHTML = `<p class="aviso ok">Revisión automática (${esc(a.fecha)}): ${n} indicadores propuestos. ${a.error ? esc(a.error) + '. ' : ''}Respuesta ${esc(det.estado ?? '—')} en ${esc(det.ms ?? '—')} ms${det.generador ? ' · ' + esc(det.generador) : ''}${det.anioCopyright ? ' · © ' + esc(det.anioCopyright) : ''}${det.pagespeedMovil != null ? ' · PageSpeed móvil ' + esc(det.pagespeedMovil) : ' · PageSpeed no consultado'}. Revisa cada propuesta antes de cerrar.</p>`;
      if (a.sugerencias && Object.keys(a.sugerencias).length) $('#autoRes').insertAdjacentHTML('beforeend', `<p class="muted">Encontrado en la web: ${Object.entries(a.sugerencias).map(([k, v]) => esc(k) + ': ' + esc(v)).join(' · ')} (se guarda en la ficha al usar el lote automático; aquí cópialo si procede).</p>`);
    } catch (err) {
      $('#autoRes').innerHTML = `<p class="aviso err">${esc(err.message)}</p>`;
    }
  };
}

async function tabTextos(cont, d) {
  try {
    const t = await api(`/establecimientos/${d.establecimiento.id}/textos`);
    const copiar = (id) => `<button type="button" class="sec peq" data-copiar="${id}">Copiar</button>`;
    cont.innerHTML = `${t.autorizado ? '<p class="aviso ok">Contacto autorizado. Los textos son borradores: revísalos y envíalos tú. La aplicación no envía nada.</p>' : '<p class="aviso err">Este establecimiento NO tiene autorización de contacto registrada. Puedes preparar el diagnóstico, pero no lo envíes hasta tenerla.</p>'}
    <div class="grid g2">
      <section class="card"><div class="acciones" style="justify-content:space-between"><h2>Diagnóstico</h2>${copiar('t-diag')}</div><pre class="texto" id="t-diag">${esc(t.diagnostico)}</pre></section>
      <div class="grid">
        <section class="card"><div class="acciones" style="justify-content:space-between"><h2>WhatsApp</h2>${copiar('t-wa')}</div><pre class="texto" id="t-wa">${esc(t.borradores.whatsapp)}</pre></section>
        <section class="card"><div class="acciones" style="justify-content:space-between"><h2>Email</h2>${copiar('t-em')}</div><p class="muted">Asuntos (variantes A/B/C):</p><ul>${t.borradores.email.asunto.map((a) => `<li>${esc(a)}</li>`).join('')}</ul><pre class="texto" id="t-em">${esc(t.borradores.email.cuerpo)}</pre></section>
        <section class="card"><div class="acciones" style="justify-content:space-between"><h2>Seguimiento sin presión</h2>${copiar('t-seg')}</div><pre class="texto" id="t-seg">${esc(t.borradores.seguimiento)}</pre></section>
      </div></div>`;
    $$('[data-copiar]').forEach((b) => (b.onclick = async () => {
      await navigator.clipboard.writeText($('#' + b.dataset.copiar).textContent);
      toast('Copiado. Recuerda registrar el contacto en Actividad si lo envías.');
    }));
  } catch (e) {
    cont.innerHTML = `<p class="aviso">${esc(e.message)}</p>`;
  }
}

function tabActividad(cont, d) {
  const e = d.establecimiento;
  cont.innerHTML = `<div class="cols-ficha"><section class="card"><h2>Historial</h2>${
    d.actividades.length
      ? `<table><tbody>${d.actividades.map((a) => `<tr><td class="muted" style="white-space:nowrap">${fecha(a.fecha)}</td><td><span class="etq">${esc(a.tipo)}</span>${a.tipo === 'tarea' ? (a.hecha ? ' ✓' : ` · vence ${fecha(a.vence)}`) : ''}<br>${esc(a.descripcion || '')}${a.resultado ? `<br><span class="muted">${esc(a.resultado)}</span>` : ''}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Sin actividad.</p>'
  }</section>
  <form class="card" id="fact"><h2>Registrar</h2>
    ${AUT_OK.has(e.autorizacion_contacto) ? '' : '<p class="aviso">Sin autorización de contacto: solo puedes registrar notas y tareas internas.</p>'}
    <div class="form">
      <label>Tipo <select name="tipo">${opciones([['nota', 'Nota'], ['tarea', 'Tarea / recordatorio'], ['llamada', 'Llamada'], ['whatsapp', 'WhatsApp'], ['email', 'Email'], ['visita', 'Visita'], ['demo', 'Demo']], 'nota')}</select></label>
      <label>Vence (tareas) <input type="date" name="vence"></label>
      <label class="full">Descripción <textarea name="descripcion" required></textarea></label>
      <label class="full">Resultado <input name="resultado"></label>
    </div><div class="acciones" style="margin-top:10px"><button>Guardar</button></div></form></div>`;
  $('#fact').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('/actividades', { method: 'POST', body: { ...Object.fromEntries(new FormData(ev.target)), establecimiento_id: e.id } });
      toast('Registrado');
      router();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

function tabContrato(cont, d) {
  const e = d.establecimiento;
  const p = META.precios;
  cont.innerHTML = `<div class="cols-ficha"><section class="card"><h2>Contratos</h2>${
    d.contratos.length
      ? `<table><thead><tr><th>Inicio</th><th>Alta</th><th>Plan</th><th class="n">Mensual</th><th>Estado</th></tr></thead><tbody>${d.contratos.map((k) => `<tr><td>${fecha(k.inicio)}</td><td>${esc(SERV[k.alta] || '—')} ${eur(k.importe_alta)}</td><td>${esc(SERV[k.plan] || '—')}</td><td class="n">${eur(k.cuota + k.mantenimiento)}</td><td>${esc(k.estado)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Sin contratos.</p>'
  }</section>
  <form class="card" id="fk"><h2>Registrar contrato firmado</h2><p class="muted">Los importes por defecto son los precios publicados (sin IVA). Solo registra contratos reales.</p>
  <div class="form">
    <label>Alta <select name="alta">${opciones([['local', `Arranque Local · ${p.altas.local} €`], ['web', `Web · ${p.altas.web} €`], ['catalogo', `Web con catálogo · ${p.altas.catalogo} €`]], '', 'Sin alta')}</select></label>
    <label>Plan mensual <select name="plan">${opciones([['visible', `Visible · ${p.planes.visible} €`], ['activo', `Activo · ${p.planes.activo} €`], ['impulso', `Impulso · ${p.planes.impulso} €`]], '', 'Sin plan')}</select></label>
    <label>Forma de pago <select name="forma_pago">${opciones([['mensual', 'Mensual'], ['trimestral', 'Trimestral'], ['anual', 'Anual (1 mes gratis)']], 'mensual')}</select></label>
    <label>Inicio <input type="date" name="inicio" value="${hoyISO()}" required></label>
    <label>Importe alta (si difiere) <input type="number" step="0.01" name="importe_alta"></label>
    <label>Cuota (si difiere) <input type="number" step="0.01" name="cuota"></label>
    <label class="full">Notas <input name="notas"></label>
  </div><div class="acciones" style="margin-top:10px"><button>Registrar contrato</button></div></form></div>`;
  $('#fk').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const b = Object.fromEntries([...new FormData(ev.target)].filter(([, v]) => v !== ''));
    if (!b.alta && !b.plan) return toast('Elige un alta o un plan', true);
    try {
      await api('/contratos', { method: 'POST', body: { ...b, establecimiento_id: e.id } });
      toast('Contrato registrado');
      router();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

// ---------- Cola de auditoría y lotes automáticos ----------
async function colaAuditoria(f) {
  const [pend, prov, trabajos] = await Promise.all([
    api('/establecimientos?' + qs({ auditado: '0', orden: 'provincia', limit: 50, filtro: 'apto', ...f })),
    api('/establecimientos?' + qs({ confianza: 'baja', limit: 50, orden: 'reciente' })),
    api('/trabajos'),
  ]);
  $('#n-aud').hidden = !pend.total;
  $('#n-aud').textContent = pend.total > 999 ? '999+' : pend.total;
  main.innerHTML = `<div class="top"><div><h1>Auditoría digital</h1><p>Rúbrica ${esc(META.rubrica.version)} · 28 indicadores · 100 puntos.</p></div></div>
  <div class="grid g2">
    <section class="card"><h2>Revisión automática por lotes</h2>
      <p>Analiza la web de los establecimientos que la tengan registrada y aún no estén auditados: HTTPS, móvil, año de actualización, WhatsApp, teléfono, formulario, redes y catálogo. Respeta robots.txt, guarda caché de 7 días, reintenta una vez y se puede reanudar si se corta. No da nada por cerrado: deja borradores para revisar.</p>
      <p class="muted">Google Business Profile, reseñas y redes no se consultan automáticamente: requieren la API de Google Places (de pago por uso) o revisión manual. Ver Configuración.</p>
      <div class="acciones"><button id="lote">Crear lote con las webs pendientes</button> <button class="sec" id="filtro-previo">Recalcular filtro previo</button></div>
      <p class="muted">Filtro previo: quedan fuera de la cola los registros con nombre de persona sin nombre comercial y los que no son comercio (protectoras, asociaciones…). Si pones el nombre comercial en la ficha, vuelven a la cola.</p>
      <div id="prog" style="margin-top:10px"></div>
      ${trabajos.length ? `<h3 style="margin-top:12px">Lotes</h3><table><tbody>${trabajos.map((t) => `<tr><td>#${t.id}</td><td>${esc(t.estado)}</td><td>${t.cursor}/${t.total} · ${t.ok} ok · ${t.fallos} fallos</td><td>${t.estado !== 'terminado' ? `<button class="sec peq" data-reanudar="${t.id}">Reanudar</button>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
    </section>
    <section class="card"><h2>Con datos insuficientes</h2><p class="muted">Auditorías con confianza baja: el score es un rango.</p>
      ${prov.filas.length ? `<ul>${prov.filas.map((e) => `<li><a href="#/e/${e.id}?tab=auditoria">${esc(e.nombre_comercial)}</a> · ${esc(e.localidad || '')} · ${etqScore(e)}</li>`).join('')}</ul>` : '<p class="muted">Ninguna.</p>'}
    </section>
  </div>
  <h2 style="margin-top:18px">Pendientes de auditar (${nf(pend.total)})</h2>
  ${filtrosHtml(f)}
  <div class="tabla-wrap"><table><thead><tr><th>Nombre</th><th>Localidad</th><th>Tipo</th><th>Web</th><th></th></tr></thead><tbody>
  ${pend.filas.map((e) => `<tr><td>${esc(e.nombre_comercial)}</td><td>${esc(e.localidad || '')} · ${esc(e.provincia || '')}</td><td>${esc(e.tipo)}</td><td>${e.web_url ? esc(e.web_url) : '<span class="muted">sin web registrada</span>'}</td><td><a class="btn sec peq" href="#/e/${e.id}?tab=auditoria">Auditar</a></td></tr>`).join('')}
  </tbody></table></div>`;
  bindFiltros('#/auditoria');
  $('#filtro-previo').onclick = async () => {
    const r = await api('/filtro-previo', 'POST');
    toast(`Filtro recalculado: ${r.resumen.map((x) => `${x.f === 'apto' ? 'auditables' : FILTRO[x.f]} ${nf(x.n)}`).join(' · ')}`);
    router();
  };
  const correr = async (id) => {
    const prog = $('#prog');
    let parar = false;
    prog.innerHTML = '<p class="muted">Procesando…</p> <button class="sec peq" id="parar">Pausar</button>';
    $('#parar').onclick = () => (parar = true);
    while (!parar) {
      try {
        const r = await api(`/trabajos/${id}/avanzar`, { method: 'POST', body: {} });
        prog.firstChild.textContent = `Lote #${id}: ${r.cursor}/${r.total ?? '?'} · ${r.ok ?? ''} ok · ${r.fallos ?? ''} fallos`;
        if (r.estado === 'terminado') break;
      } catch (e) {
        prog.insertAdjacentHTML('beforeend', `<p class="aviso err">${esc(e.message)} · Puedes reanudarlo.</p>`);
        break;
      }
    }
    if (parar) await api(`/trabajos/${id}/pausar`, { method: 'POST', body: {} });
    toast(parar ? 'Lote pausado' : 'Lote terminado');
    router();
  };
  $('#lote').onclick = async () => {
    try {
      const t = await api('/trabajos', { method: 'POST', body: {} });
      correr(t.id);
    } catch (e) {
      toast(e.message, true);
    }
  };
  $$('[data-reanudar]').forEach((b) => (b.onclick = () => correr(b.dataset.reanudar)));
}

// ---------- Pipeline ----------
async function pipeline(f) {
  if (f.vista === 'tabla') return tablaEst(f);
  const d = await api('/establecimientos?' + qs({ ...f, limit: 2000, orden: 'prioridad' }));
  const por = Object.fromEntries(META.estados.map(([k]) => [k, []]));
  for (const e of d.filas) por[e.estado]?.push(e);
  const ocultarInicial = f.todo !== '1';
  main.innerHTML = `<div class="top"><div><h1>Pipeline comercial</h1><p>Arrastra una tarjeta para cambiar su estado, o usa el selector de la tarjeta. Pasar a «Contactado» o siguientes exige autorización de contacto.</p></div>
  <div class="acciones"><a class="btn sec" href="#/establecimientos?orden=prioridad">Vista de tabla</a>${ocultarInicial ? '<a class="btn sec" href="#/pipeline?todo=1">Mostrar «Pendiente de investigar»</a>' : '<a class="btn sec" href="#/pipeline">Ocultar «Pendiente de investigar»</a>'}</div></div>
  <div class="kanban">${META.estados
    .filter(([k]) => !(ocultarInicial && k === 'pendiente_investigar'))
    .map(([k, n]) => `<section class="col" data-estado="${k}" aria-label="${esc(n)}"><h3><span>${esc(n)}</span><span class="muted">${por[k].length}</span></h3>
      ${por[k].slice(0, 60).map((e) => `<article class="tarj" draggable="true" data-id="${e.id}"><a href="#/e/${e.id}">${esc(e.nombre_comercial)}</a><div class="m">${esc(e.localidad || '')} · ${e.score_definitivo ? 'Score ' + e.score : e.score_min != null ? 'Score ' + e.score_min + '–' + e.score_max : 'sin auditar'}${e.mrr_potencial ? ' · ' + eur(e.mrr_potencial) + '/mes' : ''}</div>
      <label class="sr" for="s${e.id}">Estado de ${esc(e.nombre_comercial)}</label><select id="s${e.id}" class="peq" data-mover="${e.id}" style="min-height:28px;font-size:.75rem;padding:2px 4px;margin-top:4px;width:100%">${opciones(META.estados, k)}</select></article>`).join('')}
      ${por[k].length > 60 ? `<a class="muted" href="#/establecimientos?estado=${k}">Ver los ${por[k].length}</a>` : ''}</section>`)
    .join('')}</div>`;
  const mover = async (id, estado) => {
    try {
      await api('/establecimientos/' + id, { method: 'PATCH', body: { estado } });
      toast('Estado: ' + nombreEstado(estado));
    } catch (e) {
      toast(e.message, true);
    }
    router();
  };
  $$('.tarj').forEach((t) => t.addEventListener('dragstart', (ev) => ev.dataTransfer.setData('text/plain', t.dataset.id)));
  $$('.col').forEach((c) => {
    c.addEventListener('dragover', (ev) => (ev.preventDefault(), c.classList.add('drop')));
    c.addEventListener('dragleave', () => c.classList.remove('drop'));
    c.addEventListener('drop', (ev) => (ev.preventDefault(), c.classList.remove('drop'), mover(ev.dataTransfer.getData('text/plain'), c.dataset.estado)));
  });
  $$('[data-mover]').forEach((s) => (s.onchange = () => mover(s.dataset.mover, s.value)));
}

// ---------- Campañas ----------
async function campanas() {
  const [cs, gs] = await Promise.all([api('/campanas'), api('/gastos')]);
  const canales = [['directa', 'Captación directa'], ['newsletter', 'Newsletter'], ['google_ads', 'Google Ads'], ['meta_ads', 'Meta Ads'], ['organico', 'Orgánico / web'], ['referido', 'Referido']];
  main.innerHTML = `<div class="top"><div><h1>Campañas</h1><p>Registro y medición. Nada se publica ni se envía desde aquí: cada campaña empieza en borrador y se activa solo con tu aprobación.</p></div></div>
  <div class="tabla-wrap"><table><thead><tr><th>Campaña</th><th>Canal</th><th>Estado</th><th class="n">Presupuesto</th><th class="n">Gasto</th><th class="n">Impr.</th><th class="n">Clics</th><th class="n">Envíos / aperturas / bajas</th><th class="n">Leads</th><th class="n">Clientes</th><th class="n">CPL</th><th class="n">CAC</th></tr></thead><tbody>
  ${cs.map((c) => `<tr><td><strong>${esc(c.nombre)}</strong><br><span class="muted">${fecha(c.inicio)} → ${fecha(c.fin)}</span></td><td>${esc(canales.find((x) => x[0] === c.canal)?.[1] || c.canal)}</td>
    <td><select data-c="${c.id}" data-k="estado">${opciones([['borrador', 'Borrador'], ['aprobada', 'Aprobada'], ['activa', 'Activa'], ['pausada', 'Pausada'], ['terminada', 'Terminada']], c.estado)}</select></td>
    <td class="n">${eur(c.presupuesto)}</td><td class="n">${eur(c.gasto, 2)}</td>
    ${['impresiones', 'clics'].map((k) => `<td class="n"><input type="number" min="0" data-c="${c.id}" data-k="${k}" value="${c[k] ?? ''}" style="width:80px"></td>`).join('')}
    <td class="n">${['envios', 'aperturas', 'bajas'].map((k) => `<input type="number" min="0" data-c="${c.id}" data-k="${k}" value="${c[k] ?? ''}" style="width:64px" aria-label="${k}">`).join(' ')}</td>
    <td class="n">${c.leads}</td><td class="n">${c.clientes}</td><td class="n">${c.leads ? eur(c.gasto / c.leads, 2) : '—'}</td><td class="n">${c.clientes ? eur(c.gasto / c.clientes, 2) : '—'}</td></tr>`).join('') || '<tr><td colspan="12" class="muted">Sin campañas.</td></tr>'}
  </tbody></table></div>
  <div class="grid g2" style="margin-top:14px">
    <form class="card" id="fc"><h2>Nueva campaña</h2><div class="form">
      <label class="full">Nombre <input name="nombre" required></label>
      <label>Canal <select name="canal">${opciones(canales, 'directa')}</select></label>
      <label>Presupuesto (€) <input type="number" step="0.01" name="presupuesto"></label>
      <label>Inicio <input type="date" name="inicio"></label><label>Fin <input type="date" name="fin"></label>
      <label class="full">Notas <textarea name="notas"></textarea></label></div>
      <div class="acciones" style="margin-top:10px"><button>Crear en borrador</button></div></form>
    <section class="card"><h2>Gastos</h2>
      <form id="fg" class="form"><label>Fecha <input type="date" name="fecha" value="${hoyISO()}" required></label><label>Concepto <input name="concepto" required></label>
      <label>Categoría <select name="categoria">${opciones([['publicidad', 'Publicidad'], ['captacion', 'Otra captación'], ['infraestructura', 'Infraestructura'], ['herramientas', 'Herramientas'], ['otros', 'Otros']], 'publicidad')}</select></label>
      <label>Importe (€) <input type="number" step="0.01" name="importe" required></label>
      <label>Campaña <select name="campana_id">${opciones(cs.map((c) => [c.id, c.nombre]), '', '—')}</select></label>
      <div><button>Añadir gasto</button></div></form>
      <table style="margin-top:10px"><tbody>${gs.map((g) => `<tr><td>${fecha(g.fecha)}</td><td>${esc(g.concepto)}<br><span class="muted">${esc(g.categoria)}${g.campana ? ' · ' + esc(g.campana) : ''}</span></td><td class="n">${eur(g.importe, 2)}</td><td><button class="peligro peq" data-borrar="${g.id}">Borrar</button></td></tr>`).join('') || '<tr><td class="muted">Sin gastos registrados.</td></tr>'}</tbody></table>
    </section></div>`;
  $$('[data-c]').forEach((el) => (el.onchange = async () => {
    if (el.dataset.k === 'estado' && el.value === 'activa' && !confirm('¿Confirmas que Jesse ha aprobado activar esta campaña?')) return router();
    try {
      await api('/campanas/' + el.dataset.c, { method: 'PATCH', body: { [el.dataset.k]: el.value } });
      toast('Guardado');
    } catch (e) {
      toast(e.message, true);
    }
  }));
  $('#fc').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await api('/campanas', { method: 'POST', body: Object.fromEntries(new FormData(ev.target)) }).then(() => router(), (e) => toast(e.message, true));
  });
  $('#fg').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await api('/gastos', { method: 'POST', body: Object.fromEntries(new FormData(ev.target)) }).then(() => router(), (e) => toast(e.message, true));
  });
  $$('[data-borrar]').forEach((b) => (b.onclick = async () => confirm('¿Borrar este gasto?') && (await api('/gastos/' + b.dataset.borrar, { method: 'DELETE' }), router())));
}

// ---------- Agenda ----------
async function agenda() {
  const [tareas, prox] = await Promise.all([api('/actividades?pendientes=1'), api('/establecimientos?' + qs({ orden: 'accion', limit: 100 }))]);
  const h = hoyISO();
  const conAccion = prox.filas.filter((e) => e.proxima_accion);
  const fila = (t) => `<tr><td style="white-space:nowrap">${(t.vence || '').slice(0, 10) < h ? '<span class="etq hip">vencida</span> ' : ''}${fecha(t.vence)}</td><td>${t.establecimiento_id ? `<a href="#/e/${t.establecimiento_id}?tab=actividad">${esc(t.nombre_comercial)}</a> · ` : ''}${esc(t.descripcion || '')}</td><td><button class="sec peq" data-hecha="${t.id}">Hecha</button></td></tr>`;
  main.innerHTML = `<div class="top"><div><h1>Agenda y seguimiento</h1><p>Recordatorios pendientes y próximas acciones de cada establecimiento.</p></div></div>
  <div class="grid g2"><section class="card"><h2>Tareas pendientes (${tareas.length})</h2>${tareas.length ? `<table><tbody>${tareas.map(fila).join('')}</tbody></table>` : '<p class="muted">Nada pendiente.</p>'}
  <form id="ft" class="form" style="margin-top:12px"><label class="full">Nueva tarea general <input name="descripcion" required></label><label>Vence <input type="date" name="vence" value="${h}"></label><div><button>Añadir</button></div></form></section>
  <section class="card"><h2>Próximas acciones</h2>${conAccion.length ? `<table><tbody>${conAccion.map((e) => `<tr><td style="white-space:nowrap">${fecha(e.proxima_accion_fecha)}</td><td><a href="#/e/${e.id}">${esc(e.nombre_comercial)}</a><br><span class="muted">${esc(e.proxima_accion)} · ${esc(nombreEstado(e.estado))}</span></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Ninguna.</p>'}</section></div>`;
  $$('[data-hecha]').forEach((b) => (b.onclick = async () => (await api('/actividades/' + b.dataset.hecha, { method: 'PATCH', body: { hecha: 1 } }), router())));
  $('#ft').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await api('/actividades', { method: 'POST', body: { ...Object.fromEntries(new FormData(ev.target)), tipo: 'tarea' } });
    router();
  });
}

// ---------- Clientes ----------
async function clientes() {
  const ks = await api('/contratos');
  const activos = ks.filter((k) => k.estado !== 'baja');
  main.innerHTML = `<div class="top"><div><h1>Clientes activos</h1><p>${activos.length} contratos vigentes · MRR ${eur(activos.reduce((s, k) => s + k.cuota + k.mantenimiento, 0))}/mes</p></div></div>
  <div class="tabla-wrap"><table><thead><tr><th>Cliente</th><th>Inicio</th><th>Alta</th><th>Plan</th><th class="n">Mensual</th><th>Pago</th><th>Estado</th><th class="n">Horas est. / reales</th><th>Fin de permanencia</th></tr></thead><tbody>
  ${ks.map((k) => {
    const finPerm = new Date(k.inicio + 'T12:00:00');
    finPerm.setMonth(finPerm.getMonth() + (META.precios.permanencia_meses || 3));
    return `<tr><td><a href="#/e/${k.establecimiento_id}?tab=contrato">${esc(k.nombre_comercial)}</a><br><span class="muted">${esc(k.localidad || '')}</span></td><td>${fecha(k.inicio)}</td><td>${esc(SERV[k.alta] || '—')}<br>${eur(k.importe_alta)}</td><td>${esc(SERV[k.plan] || '—')}</td><td class="n">${eur(k.cuota + k.mantenimiento)}</td><td>${esc(k.forma_pago)}</td>
    <td><select data-k="${k.id}" data-campo="estado">${opciones([['en_desarrollo', 'En desarrollo'], ['activo', 'Activo'], ['baja', 'Baja']], k.estado)}</select></td>
    <td class="n">${k.horas_estimadas ?? '—'} / <input type="number" step="0.5" min="0" data-k="${k.id}" data-campo="horas_reales" value="${k.horas_reales ?? ''}" style="width:70px" aria-label="Horas reales"></td><td>${finPerm.toLocaleDateString('es-ES')}</td></tr>`;
  }).join('') || '<tr><td colspan="9" class="muted">Aún no hay clientes. Se registran desde la ficha, pestaña Contrato.</td></tr>'}</tbody></table></div>`;
  $$('[data-k]').forEach((el) => (el.onchange = async () => {
    const body = { [el.dataset.campo]: el.value };
    if (el.dataset.campo === 'estado' && el.value === 'baja') body.fin = hoyISO();
    await api('/contratos/' + el.dataset.k, { method: 'PATCH', body }).then(() => toast('Guardado'), (e) => toast(e.message, true));
  }));
}

// ---------- Ingresos y finanzas ----------
async function ingresos() {
  const f = await api('/finanzas');
  const r = f.real, h = f.hipotesis;
  const k = (v, l, s = '', cls = '') => `<div class="kpi ${cls}"><div class="v">${v}</div><div class="l">${l}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
  main.innerHTML = `<div class="top"><div><h1>Ingresos y finanzas</h1><p><span class="etq real">real</span> sale de contratos y gastos registrados. <span class="etq hip">hipótesis</span> sale de Configuración y se sustituye en cuanto haya datos.</p></div></div>
  <h2>Datos reales</h2><div class="kpis">
    ${k(eur(r.facturacion_inicial), 'Facturación inicial (altas)')}${k(eur(r.mrr), 'MRR')}${k(eur(r.arr), 'ARR (MRR × 12)')}
    ${k(r.ticket_medio == null ? '—' : eur(r.ticket_medio), 'Ticket medio de alta')}${k(nf(r.clientes), 'Clientes', r.bajas + ' bajas')}
    ${k(r.cac == null ? '—' : eur(r.cac, 2), 'CAC', 'captación / clientes')}${k(r.cpl == null ? '—' : eur(r.cpl, 2), 'CPL', 'publicidad / leads')}
    ${k(eur(r.gasto_publicidad, 2), 'Inversión publicitaria')}${k(`${nf(r.horas.reales)} h`, 'Horas reales registradas', `${nf(r.horas.estimadas)} h estimadas en ${r.horas.contratos_con_horas} contratos`)}
  </div>
  <h2>Modelo con hipótesis</h2><div class="kpis">
    ${k(eur(h.mrr_medio, 2), 'MRR medio por cliente', esc(h.mrr_medio_origen), 'hip')}${k(eur(h.margen_mes_cliente, 2), 'Margen mensual por cliente', `coste/hora ${eur(h.coste_hora_aplicado)}`, 'hip')}
    ${k(h.ltv == null ? '—' : eur(h.ltv), 'LTV estimado', `churn ${(h.churn_mensual * 100).toLocaleString('es-ES')} %/mes`, 'hip')}
    ${k(eur(h.costes_fijos_mes), 'Costes fijos/mes', 'autónomo + infraestructura + herramientas', 'hip')}
    ${k(h.punto_equilibrio_clientes ?? '—', 'Punto de equilibrio (clientes)', 'sin contar publicidad', 'hip')}
  </div>
  <div class="grid g2">
    <section class="card"><h2>Margen por servicio</h2><table><thead><tr><th>Servicio</th><th class="n">Precio</th><th class="n">Horas</th><th class="n">€/hora</th><th class="n">Margen</th></tr></thead><tbody>
    ${f.servicios.map((s) => `<tr><td>${esc(SERV[s.id] || s.id)} <span class="muted">${s.tipo === 'alta' ? 'alta' : '/mes'}</span></td><td class="n">${eur(s.precio)}</td><td class="n">${s.horas ?? '—'}</td><td class="n">${s.euros_hora ?? '—'}</td><td class="n">${eur(s.margen, 2)}</td></tr>`).join('')}</tbody></table>
    <p class="muted">Horas: hipótesis de la Fase 2. Se ajustan con las horas reales de los contratos.</p></section>
    <section class="card"><h2>Escenarios de crecimiento</h2><table><thead><tr><th>Escenario</th><th class="n">Mes</th><th class="n">Clientes</th><th class="n">MRR</th><th class="n">Resultado/mes</th></tr></thead><tbody>
    ${f.escenarios.map((e) => e.filas.map((x, i) => `<tr><td>${i === 0 ? `<strong>${esc(e.nombre)}</strong><br><span class="muted">${e.nuevos_mes} cliente(s)/mes · altas 12 m ≈ ${eur(e.altas_12m)}</span>` : ''}</td><td class="n">${x.mes}</td><td class="n">${x.clientes.toLocaleString('es-ES')}</td><td class="n">${eur(x.mrr)}</td><td class="n">${eur(x.beneficio_mes)}</td></tr>`).join('')).join('')}
    </tbody></table><p class="muted">Resultado/mes = margen recurrente − costes fijos − presupuesto de publicidad (${eur(h.presupuesto_ads_mes)}). Las altas se suman aparte.</p></section>
  </div>
  <p class="muted">${f.notas.map(esc).join(' · ')}</p>`;
}

// ---------- Configuración ----------
async function config(f) {
  const tab = f.tab || 'hipotesis';
  const tabs = [['hipotesis', 'Hipótesis'], ['importar', 'Importar'], ['duplicados', 'Duplicados'], ['exportar', 'Exportar y copias'], ['registro', 'Registro de cambios'], ['automatizaciones', 'Automatizaciones'], ['acceso', 'Acceso']];
  main.innerHTML = `<div class="top"><div><h1>Configuración y automatizaciones</h1></div></div>
  <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" aria-selected="${k === tab}" data-tab="${k}">${t}</button>`).join('')}</div><div id="tab"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => (location.hash = '#/config?tab=' + b.dataset.tab)));
  const c = $('#tab');
  if (tab === 'hipotesis') {
    const cfg = await api('/config');
    const h = cfg.find((x) => x.clave === 'hipotesis');
    const p = cfg.find((x) => x.clave === 'precios');
    const campos = [
      ['horas_alta.local', 'Horas alta Local'], ['horas_alta.web', 'Horas alta Web'], ['horas_alta.catalogo', 'Horas alta Catálogo'],
      ['horas_mes.visible', 'Horas/mes Visible'], ['horas_mes.activo', 'Horas/mes Activo'], ['horas_mes.impulso', 'Horas/mes Impulso'], ['horas_mes.mantenimiento_web', 'Horas/mes mant. web'], ['horas_mes.mantenimiento_catalogo', 'Horas/mes mant. catálogo'],
      ['coste_hora_propio', 'Coste/hora propio (€)'], ['coste_hora_cm', 'Coste/hora CM externa (€)'], ['churn_mensual', 'Churn mensual (0-1)'], ['cuota_autonomo', 'Cuota autónomo (€/mes)'],
      ['infra_mes', 'Infraestructura (€/mes)'], ['herramientas_mes', 'Herramientas (€/mes)'], ['presupuesto_ads_mes', 'Publicidad máx. (€/mes)'],
    ];
    const get = (o, k) => k.split('.').reduce((a, x) => a?.[x], o);
    c.innerHTML = `<div class="grid g2"><form class="card" id="fh"><h2>Hipótesis del modelo</h2><p class="muted">${esc(h.nota)}</p><div class="form">
      ${campos.map(([k, l]) => `<label>${l} <input type="number" step="any" name="${k}" value="${esc(get(h.valor, k))}"></label>`).join('')}
      <label>¿Colaboradora CM externa? <select name="cm_externa">${opciones([['false', 'No'], ['true', 'Sí']], String(h.valor.cm_externa))}</select></label>
      </div><div class="acciones" style="margin-top:10px"><button>Guardar hipótesis</button></div></form>
      <section class="card"><h2>Precios publicados</h2><p class="muted">${esc(p.nota)} Solo lectura: se cambian en el código con tu aprobación.</p>
      <dl class="datos"><dt>Altas</dt><dd>Local ${p.valor.altas.local} € · Web ${p.valor.altas.web} € · Catálogo ${p.valor.altas.catalogo} €</dd>
      <dt>Planes</dt><dd>Visible ${p.valor.planes.visible} € · Activo ${p.valor.planes.activo} € · Impulso ${p.valor.planes.impulso} € al mes</dd>
      <dt>Mantenimiento</dt><dd>Web ${p.valor.mantenimiento.web} € · Catálogo ${p.valor.mantenimiento.catalogo} € al mes</dd>
      <dt>Permanencia</dt><dd>${p.valor.permanencia_meses} meses y luego mes a mes</dd></dl></section></div>`;
    $('#fh').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const v = structuredClone(h.valor);
      for (const [k] of campos) {
        const parts = k.split('.');
        let o = v;
        while (parts.length > 1) o = o[parts.shift()];
        o[parts[0]] = Number(ev.target.elements[k].value);
      }
      v.cm_externa = ev.target.elements.cm_externa.value === 'true';
      await api('/config/hipotesis', { method: 'PUT', body: { valor: v } });
      toast('Hipótesis guardadas');
    });
  }
  if (tab === 'importar') return vistaImportar(c);
  if (tab === 'acceso') {
    c.innerHTML = `<form class="card" id="fp" style="max-width:480px"><h2>Cambiar contraseña</h2><div class="grid">
      <label>Contraseña actual <input type="password" name="actual" autocomplete="current-password" required></label>
      <label>Nueva contraseña (12 caracteres o más) <input type="password" name="nueva" autocomplete="new-password" minlength="12" required></label>
      <button>Cambiar</button></div><p class="muted">La sesión dura 12 horas. Tras 5 intentos fallidos el acceso se bloquea 15 minutos.</p></form>`;
    $('#fp').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      await api('/password', { method: 'POST', body: Object.fromEntries(new FormData(ev.target)) }).then(() => (toast('Contraseña cambiada'), ev.target.reset()), (e) => toast(e.message, true));
    });
  }
  if (tab === 'duplicados') {
    const g = await api('/duplicados');
    c.innerHTML = `<p class="muted">Coincidencias dudosas por teléfono, web o nombre parecido en la misma localidad. Los duplicados exactos (nombre + localidad) ya se descartan al importar.</p>
    ${g.length ? g.map((x) => `<section class="card" style="margin-bottom:10px"><h3>${esc(x.motivo)}</h3><table><tbody>${x.ids.map((e, i) => `<tr><td><a href="#/e/${e.id}">${esc(e.nombre_comercial)}</a> <span class="muted">${esc(e.codigo)}</span></td><td>${esc(e.localidad || '')}</td><td>${esc(e.telefono || '')}</td><td>${esc(e.web_url || '')}</td><td>${i > 0 ? `<button class="sec peq" data-dup="${e.id}" data-de="${x.ids[0].id}">Es duplicado del primero</button>` : '<span class="etq">principal</span>'}</td></tr>`).join('')}</tbody></table></section>`).join('') : '<p class="aviso ok">No hay coincidencias dudosas.</p>'}`;
    $$('[data-dup]').forEach((b) => (b.onclick = async () => (await api(`/establecimientos/${b.dataset.dup}/duplicado`, { method: 'POST', body: { de: Number(b.dataset.de) } }), toast('Marcado como duplicado'), router())));
  }
  if (tab === 'exportar') {
    c.innerHTML = `<div class="grid g2"><section class="card"><h2>Exportar</h2><ul>
      ${['establecimientos', 'auditorias', 'actividades', 'campanas', 'gastos', 'contratos', 'lotes', 'registro'].map((t) => `<li>${t}: <a href="/api/exportar?tabla=${t}">CSV</a> · <a href="/api/exportar?tabla=${t}&formato=json">JSON</a></li>`).join('')}
      </ul><a class="btn" href="/api/exportar?tabla=todo">Copia completa (JSON)</a></section>
      <section class="card"><h2>Copias de seguridad</h2><p>La base D1 guarda un historial automático (Time Travel) que permite volver a cualquier minuto de los últimos 7 días en el plan gratuito (30 en el de pago) con <code>wrangler d1 time-travel restore</code>. Además, conviene descargar la copia completa una vez por semana y guardarla fuera de Cloudflare.</p><p class="muted">Los CSV usan punto y coma y protegen contra fórmulas al abrirlos en Excel.</p></section></div>`;
  }
  if (tab === 'registro') {
    const r = await api('/registro');
    c.innerHTML = `<div class="tabla-wrap"><table><thead><tr><th>Fecha</th><th>Usuario</th><th>Entidad</th><th>Acción</th><th>Cambios</th></tr></thead><tbody>${r.map((x) => `<tr><td style="white-space:nowrap">${esc(x.fecha)}</td><td>${esc(x.usuario)}</td><td>${esc(x.entidad)} ${x.entidad_id ? (x.entidad === 'establecimiento' || x.entidad === 'auditoria' ? `<a href="#/e/${x.entidad_id}">#${x.entidad_id}</a>` : '#' + x.entidad_id) : ''}</td><td>${esc(x.accion)}</td><td class="muted" style="max-width:420px;overflow-wrap:anywhere">${esc((x.cambios || '').slice(0, 300))}</td></tr>`).join('')}</tbody></table></div>`;
  }
  if (tab === 'automatizaciones') {
    c.innerHTML = `<div class="tabla-wrap"><table><thead><tr><th>Automatización</th><th>Estado</th><th>Cómo funciona</th></tr></thead><tbody>
    ${[
      ['Importación de Excel y CSV', 'Hecha', 'El archivo se lee en tu navegador; solo se envían las columnas que eliges. Lotes de 400 filas.'],
      ['Detección de duplicidades', 'Hecha', 'Nombre + localidad normalizados al importar; teléfono, web y nombre parecido en la pestaña Duplicados.'],
      ['Empresas y sucursales', 'Hecha', 'Misma razón social en varias localidades = sucursal.'],
      ['Auditoría semiautomática de la web', 'Hecha', 'Lotes de 5 reanudables, caché 7 días, 1 reintento, robots.txt respetado, registro de errores.'],
      ['PageSpeed Insights', 'Preparada', 'Se activa con una clave gratuita de Google (PSI_API_KEY como secreto).'],
      ['Google Business Profile, reseñas, redes', 'Manual', 'Google Places API es de pago por uso: necesita tu aprobación y una cuenta de facturación. Mientras tanto, revisión manual con la rúbrica.'],
      ['Cálculo del Digital Score', 'Hecha', 'Al guardar la auditoría: score o rango, cobertura y confianza.'],
      ['Segmentación y recomendación', 'Hecha', 'Segmentos A-F, servicio, necesidad, prioridad, argumento, ticket y recurrente con precios publicados.'],
      ['Diagnóstico y borradores', 'Hecha', 'Plantillas con hechos de la auditoría. Nunca se envían solos.'],
      ['Pipeline', 'Hecha', 'La auditoría mueve el estado en la fase de investigación; el contacto exige autorización.'],
      ['Recordatorios', 'Hecha', 'Tareas con fecha en Agenda; contador de vencidas en el menú.'],
      ['Dashboard y exportación', 'Hecha', 'Cálculo en vivo; exportación CSV/JSON.'],
      ['Envío de comunicaciones', 'Bloqueado a propósito', 'No se envía nada automáticamente. Copias el borrador y registras el contacto.'],
    ].map(([a, b, x]) => `<tr><td><strong>${a}</strong></td><td><span class="etq ${b === 'Hecha' ? 'real' : 'hip'}">${b}</span></td><td>${x}</td></tr>`).join('')}</tbody></table></div>`;
  }
}

const DESTINOS = [
  ['', '— no importar —'], ['nombre_comercial', 'Nombre comercial *'], ['razon_social', 'Razón social'], ['tipo_origen', 'Tipo (texto del origen)'],
  ['direccion', 'Dirección'], ['cp', 'Código postal'], ['localidad', 'Localidad'], ['provincia', 'Provincia'], ['pais', 'País'],
  ['web_url', 'Página web'], ['telefono', 'Teléfono comercial'], ['email', 'Email comercial'], ['ref_origen', 'Referencia de origen'],
];
function adivinar(cab) {
  const c = cab.toLowerCase();
  if (/nombre de cuenta|nombre comercial|^nombre$|establecimiento/.test(c)) return 'nombre_comercial';
  if (/raz[oó]n social/.test(c)) return 'razon_social';
  if (/sub ?group|subgrupo|^tipo$|tipo de (negocio|establecimiento)|categor/.test(c)) return 'tipo_origen';
  if (/calle|direcci[oó]n$|^direcci[oó]n/.test(c) && !/ciudad|cp|provincia|pais|condado/.test(c)) return 'direccion';
  if (/\bcp\b|c[oó]digo postal/.test(c)) return 'cp';
  if (/ciudad|localidad|municipio|poblaci[oó]n/.test(c)) return 'localidad';
  if (/provincia/.test(c)) return 'provincia';
  if (/pa[ií]s/.test(c)) return 'pais';
  if (/web|url/.test(c)) return 'web_url';
  if (/tel[eé]fono|phone/.test(c)) return 'telefono';
  if (/e-?mail|correo/.test(c)) return 'email';
  return '';
}

function vistaImportar(c) {
  c.innerHTML = `<div class="grid g2"><section class="card"><h2>1. Archivo</h2>
    <p>Excel (.xlsx) o CSV. Se lee en tu navegador y solo se envían las columnas que asignes.</p>
    <input type="file" id="arch" accept=".xlsx,.csv,text/csv"><div id="hojas" style="margin-top:10px"></div></section>
    <form class="card" id="flote"><h2>2. Procedencia y autorización</h2><div class="form">
      <label class="full">Nombre del lote <input name="nombre" required></label>
      <label class="full">Origen <select name="origen">${opciones([['publica', 'Fuentes públicas'], ['bbdd_autorizada', 'Base de terceros con autorización'], ['inbound', 'Solicitudes recibidas'], ['manual', 'Alta manual']], 'publica')}</select></label>
      <label class="full">Alcance de la autorización * <textarea name="autorizacion" required placeholder="p. ej. Análisis y carga en el CRM privado; sin contacto comercial. Confirmado por Jesse el 14/12/2026."></textarea></label>
    </div><p class="muted">Los registros de «Base de terceros» entran como «No autorizado para contacto». Los de «Solicitudes recibidas», como «Nos ha contactado él».</p></form></div>
    <section class="card" id="mapeo" hidden style="margin-top:14px"></section>`;
  let datos = null;
  $('#arch').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      if (/\.xlsx$/i.test(file.name)) {
        const wb = await hojasXlsx(file);
        $('#hojas').innerHTML = `<label>Hoja <select id="hoja">${opciones(wb.hojas.map((h) => [h, h]), wb.hojas[0])}</select></label>`;
        const cargar = async () => mostrarMapeo(await wb.leer($('#hoja').value));
        $('#hoja').onchange = cargar;
        await cargar();
      } else mostrarMapeo(leerCsv(await file.text()));
      $('#flote').elements.nombre.value ||= file.name;
    } catch (e) {
      toast('No se ha podido leer: ' + e.message, true);
    }
  };
  function mostrarMapeo(filas) {
    const cab = filas[0] || [];
    datos = filas.slice(1).filter((f) => f.some((x) => String(x).trim()));
    const m = $('#mapeo');
    m.hidden = false;
    m.innerHTML = `<h2>3. Columnas (${nf(datos.length)} filas)</h2><p class="muted">Lo que no asignes no sale de tu navegador. Evita importar datos internos (segmentaciones, números de cliente, empleados).</p>
      <div class="tabla-wrap"><table><thead><tr><th>Columna del archivo</th><th>Ejemplo</th><th>Campo en el CRM</th></tr></thead><tbody>
      ${cab.map((h, i) => `<tr><td>${esc(h)}</td><td class="muted">${esc(String(datos[0]?.[i] ?? '').slice(0, 40))}</td><td><select data-col="${i}">${opciones(DESTINOS, adivinar(String(h)))}</select></td></tr>`).join('')}
      </tbody></table></div><div class="acciones" style="margin-top:10px"><button id="imp">Importar</button><span id="impres" class="muted"></span></div>`;
    $('#imp').onclick = importarAhora;
  }
  async function importarAhora() {
    const lote = Object.fromEntries(new FormData($('#flote')));
    if (!lote.nombre || !lote.autorizacion) return toast('Completa el nombre del lote y el alcance de la autorización', true);
    const mapa = $$('[data-col]').filter((s) => s.value).map((s) => [Number(s.dataset.col), s.value]);
    if (!mapa.some(([, v]) => v === 'nombre_comercial')) return toast('Asigna la columna de nombre comercial', true);
    const filas = datos.map((f) => Object.fromEntries(mapa.map(([i, k]) => [k, String(f[i] ?? '').trim()])));
    $('#imp').disabled = true;
    let loteId = null, ins = 0, dup = 0, err = [];
    for (let i = 0; i < filas.length; i += 400) {
      const parte = filas.slice(i, i + 400);
      try {
        const r = await api('/importar', { method: 'POST', body: { lote_id: loteId, lote, filas: parte, ultimo: i + 400 >= filas.length } });
        loteId = r.lote_id;
        ins += r.insertadas;
        dup += r.duplicadas;
        err = err.concat(r.errores);
        $('#impres').textContent = `${nf(Math.min(i + 400, filas.length))}/${nf(filas.length)} · ${nf(ins)} nuevos · ${nf(dup)} duplicados`;
      } catch (e) {
        toast(`Error en el bloque ${i / 400 + 1}: ${e.message}. Lo ya importado se conserva.`, true);
        break;
      }
    }
    toast(`Importación terminada: ${ins} nuevos, ${dup} duplicados, ${err.length} filas con error`);
    if (err.length) $('#impres').insertAdjacentHTML('afterend', `<pre class="texto">${esc(err.slice(0, 50).join('\n'))}</pre>`);
  }
}

// ---------- arranque ----------
(async () => {
  try {
    const [me, meta] = await Promise.all([api('/me'), api('/meta')]);
    META = meta;
    $('#usuario').textContent = me.usuario;
    await cargarListas();
  } catch (e) {
    main.innerHTML = `<p class="aviso err">${esc(e.message)}</p>`;
    return;
  }
  $('#salir').onclick = async () => (await api('/logout', { method: 'POST', body: {} }), (location.href = '/login.html'));
  $('#menu').onclick = () => {
    const s = $('#side');
    s.classList.toggle('abierto');
    $('#menu').setAttribute('aria-expanded', s.classList.contains('abierto'));
  };
  window.addEventListener('hashchange', router);
  router();
})();
