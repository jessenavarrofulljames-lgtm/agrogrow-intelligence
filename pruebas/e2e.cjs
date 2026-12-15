// Pruebas funcionales y de seguridad básicas de AgroGrow Intelligence.
// Uso: AGI_USER=agrogrow AGI_PASS=... node pruebas/e2e.cjs http://localhost:8787 [capturas_dir]
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.argv[2] || 'http://localhost:8787';
const CAPS = process.argv[3];
const USER = process.env.AGI_USER || 'agrogrow';
const PASS = process.env.AGI_PASS;
const res = [];
const ok = (n, c, d = '') => (res.push({ prueba: n, ok: !!c, detalle: d }), console.log((c ? 'OK  ' : 'FALLO ') + n + (d ? ' · ' + d : '')));

(async () => {
  const browser = await chromium.launch();
  // --- Seguridad sin sesión ---
  const anon = await browser.newContext();
  const ra = await anon.request.get(BASE + '/api/establecimientos');
  ok('API sin sesión devuelve 401', ra.status() === 401);
  const rx = await anon.request.get(BASE + '/api/exportar?tabla=todo');
  ok('Exportación sin sesión bloqueada', rx.status() === 401);
  const rj = await anon.request.get(BASE + '/js/app.js', { maxRedirects: 0 });
  ok('Código de la app sin sesión no se sirve', rj.status() === 302);
  const rh = await anon.request.get(BASE + '/login');
  ok('Cabeceras: noindex y CSP', /noindex/.test(rh.headers()['x-robots-tag'] || '') && /default-src 'self'/.test(rh.headers()['content-security-policy'] || ''));
  const bad = await anon.request.post(BASE + '/api/login', { data: { usuario: USER, password: 'incorrecta' } });
  ok('Contraseña incorrecta rechazada', bad.status() === 401);
  const forged = await anon.request.get(BASE + '/api/me', { headers: { Cookie: 'agi_s=eyJ1IjoiYWdyb2dyb3ciLCJleHAiOjk5OTk5OTk5OTl9.firmafalsa' } });
  ok('Cookie falsificada rechazada', forged.status() === 401);

  // --- Acceso ---
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource: the server responded with a status of 4(00|03|09)/.test(m.text()) && errores.push(m.text()));
  await page.goto(BASE + '/');
  ok('Redirige a acceso', page.url().includes('/login'));
  await page.fill('input[name=usuario]', USER);
  await page.fill('input[name=password]', PASS);
  await page.click('button[type=submit]');
  await page.waitForSelector('h1:has-text("Dashboard")');
  ok('Acceso correcto muestra el dashboard', true);
  const cookies = await ctx.cookies();
  const c = cookies.find((x) => x.name === 'agi_s');
  ok('Cookie HttpOnly, Secure, SameSite=Strict', c && c.httpOnly && c.secure && c.sameSite === 'Strict');
  const csrf = await page.evaluate(async () => (await fetch('/api/establecimientos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"nombre_comercial":"x"}' })).status);
  ok('Escritura sin cabecera anti-CSRF bloqueada', csrf === 403);

  const api = (path, method = 'GET', body) =>
    page.evaluate(async ([path, method, body]) => {
      const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json', 'X-AGI': '1' }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, data: await r.json().catch(() => null) };
    }, [path, method, body]);

  // --- Importación (CSV ficticio por la interfaz) ---
  const csv = 'Nombre;Razón social;Tipo;Localidad;Provincia;Web;Teléfono;Segmento interno\n' +
    'AGROTIENDA PRUEBA UNO;Prueba Uno S.L.;Retail - Farm Shop;villaejemplo;lugo;;600000001;A\n' +
    'Mascotas Prueba Dos;Prueba Dos SL;Retail - Pet Shop;Otro Pueblo;La Coruña;https://agrocentro-demo.agrogrow.workers.dev;;B\n' +
    'Agrotienda Prueba Uno;Prueba Uno S.L.;Retail - Farm Shop;Villaejemplo;Lugo;;;C\n' +
    'Distribuciones Prueba Tres;Prueba Uno S.L.;Distributor - Distributor-to-Farm;Tercer Lugar;Vizcaya;;;D\n';
  fs.writeFileSync('/tmp/agi-prueba.csv', csv);
  await page.goto(BASE + '/#/config?tab=importar');
  await page.setInputFiles('#arch', '/tmp/agi-prueba.csv');
  await page.waitForSelector('#mapeo:not([hidden])');
  const mapeoSegmento = await page.$eval('[data-col="7"]', (s) => s.value);
  ok('Columna interna no se asigna por defecto', mapeoSegmento === '');
  await page.fill('#flote textarea[name=autorizacion]', 'Datos ficticios de prueba');
  await page.selectOption('#flote select[name=origen]', 'bbdd_autorizada');
  await page.click('#imp');
  await page.waitForFunction(() => /nuevos/.test(document.querySelector('#impres')?.textContent || ''));
  const txt = await page.textContent('#impres');
  ok('Importa 3 y descarta 1 duplicado', /3 nuevos · 1 duplicados/.test(txt), txt);
  const lista = (await api('/establecimientos?q=Prueba')).data;
  const uno = lista.filas.find((e) => e.nombre_comercial === 'Agrotienda Prueba Uno');
  ok('Normaliza nombre, localidad y provincia', uno && uno.localidad === 'Villaejemplo' && uno.provincia === 'Lugo', JSON.stringify(uno && [uno.nombre_comercial, uno.localidad, uno.provincia]));
  const dos = lista.filas.find((e) => e.nombre_comercial.startsWith('Mascotas'));
  ok('Provincia La Coruña → A Coruña y tipo mascotas', dos && dos.provincia === 'A Coruña' && dos.tipo === 'mascotas');
  ok('Base de terceros entra sin autorización de contacto', lista.filas.every((e) => e.autorizacion_contacto === 'no_autorizado'));
  const tres = lista.filas.find((e) => e.nombre_comercial.startsWith('Distribuciones'));
  ok('Misma razón social → sucursal', tres && tres.entidad === 'sucursal' && tres.tipo === 'distribuidor');
  const exp = await page.evaluate(async () => await (await fetch('/api/exportar?tabla=establecimientos')).text());
  ok('El campo interno no se guardó', !/Segmento interno|;A;|;B;/.test(exp));

  // Filtro previo (piloto 15/12/2026)
  const pf = await api('/establecimientos', 'POST', { nombre_comercial: 'Pérez García Juan', localidad: 'Villaprueba', provincia: 'Lugo', tipo: 'agrotienda' });
  const pr1 = await api('/establecimientos', 'POST', { nombre_comercial: 'Protectora Amigos', localidad: 'Villaprueba', provincia: 'Lugo', tipo: 'mascotas' });
  const ag1 = await api('/establecimientos', 'POST', { nombre_comercial: 'Agrocentro Prueba SL', localidad: 'Villaprueba', provincia: 'Lugo', tipo: 'agrotienda' });
  const fp = async (id) => (await api(`/establecimientos/${id}`)).data.establecimiento.filtro_previo;
  ok('Filtro previo: persona física, no comercio y apto', (await fp(pf.data.id)) === 'persona_fisica' && (await fp(pr1.data.id)) === 'no_comercio' && (await fp(ag1.data.id)) === null);
  await api(`/establecimientos/${pf.data.id}`, 'PATCH', { nombre_comercial: 'Piensos Juan' });
  const aptos = await api('/establecimientos?filtro=apto&q=Villaprueba');
  ok('Con nombre comercial vuelve a ser auditable y el filtro de la lista funciona', (await fp(pf.data.id)) === null && aptos.data.total === 2, String(aptos.data.total));
  for (const x of [pf, pr1, ag1]) await api(`/establecimientos/${x.data.id}`, 'DELETE');

  // --- Auditoría ---
  await page.goto(BASE + `/#/e/${uno.id}?tab=auditoria`);
  await page.waitForSelector('#fa');
  const marcar = async (id, v) => page.check(`input[name=${id}][value=${v}]`, { force: true });
  await marcar('G1', 'no');
  await marcar('W1', 'no');
  await marcar('C1', 'no');
  await marcar('K1', 'no');
  await marcar('K2', 'si');
  await marcar('K4', 'parcial');
  await marcar('R1', 'parcial');
  await marcar('R2', 'no');
  await marcar('R3', 'parcial');
  await marcar('R4', 'no');
  await page.click('#cerrar');
  await page.waitForFunction(() => /Definitivo/.test(document.querySelector('#resumen')?.textContent || ''));
  const score = await page.textContent('#resumen .score-big');
  // K2 3 + K4 1.5 + R1 1.5 + R3 1 = 7 → redondeo 7
  ok('Score definitivo correcto (7)', score.trim() === '7', score);
  const e1 = (await api('/establecimientos/' + uno.id)).data.establecimiento;
  ok('Segmentos A y C', JSON.parse(e1.segmentos).join() === 'A,C', e1.segmentos);
  const serv = JSON.parse(e1.servicio_recomendado);
  ok('Recomienda Local + Web con catálogo a una agrotienda', serv.altas.join() === 'local,catalogo' && serv.cuotas.join() === 'visible,mant_catalogo');
  ok('Ticket 940 € y recurrente 78 €/mes', e1.ticket_inicial === 940 && e1.mrr_potencial === 78, `${e1.ticket_inicial} / ${e1.mrr_potencial}`);
  ok('Estado pasa a «Oportunidad identificada»', e1.estado === 'oportunidad');
  ok('Oportunidad muy alta y prioridad alta', e1.oportunidad === 'muy_alta' && e1.prioridad === 'alta');
  if (CAPS) await page.screenshot({ path: CAPS + '/03-auditoria.png', fullPage: false });

  // Provisional
  const prov = await api(`/establecimientos/${dos.id}/auditoria`, 'POST', { respuestas: { W1: { v: 'si' }, W6: { v: 'si' } } });
  ok('Faltan esenciales → score provisional en rango', prov.data.resultado.score === null && prov.data.resultado.min === 10 && prov.data.resultado.max === 100 && prov.data.resultado.confianza === 'baja');
  ok('Cobertura < 40 % → oportunidad «sin datos», no «alta» (piloto)', prov.data.resultado.oportunidad === 'sin_datos' && prov.data.recomendacion.prioridad === 'datos');

  // Revisión automática de una web real (la demo)
  const aw = await api(`/establecimientos/${dos.id}/autoweb`, 'POST', {});
  ok('Revisión automática de la web responde', aw.status === 200 && aw.data && (aw.data.ok || aw.data.error), aw.data && (aw.data.error || `W1=${aw.data.propuestas?.W1?.v} W3=${aw.data.propuestas?.W3?.v} W6=${aw.data.propuestas?.W6?.v}`));

  await api('/establecimientos/' + dos.id, 'PATCH', { web_url: 'https://nodejs.org/en' });
  const aw2 = await api(`/establecimientos/${dos.id}/autoweb`, 'POST', {});
  const pr = aw2.data?.propuestas || {};
  ok('Revisión automática de una web que lo permite: W1, W3 y W6 propuestos', pr.W1?.v === 'si' && pr.W3?.v === 'si' && ['si', 'parcial'].includes(pr.W6?.v) && pr.W1.auto, aw2.data?.error || Object.entries(pr).map(([k, v]) => k + '=' + v.v).join(' '));

  // --- Reglas de contacto ---
  const bloq = await api('/establecimientos/' + uno.id, 'PATCH', { estado: 'contactado' });
  ok('No deja pasar a Contactado sin autorización', bloq.status === 409);
  const act = await api('/actividades', 'POST', { establecimiento_id: uno.id, tipo: 'llamada', descripcion: 'x' });
  ok('No deja registrar una llamada sin autorización', act.status === 409);
  await api('/establecimientos/' + uno.id, 'PATCH', { autorizacion_contacto: 'solicitud_entrante' });
  const pasa = await api('/establecimientos/' + uno.id, 'PATCH', { estado: 'contactado' });
  ok('Con solicitud entrante sí deja pasar a Contactado', pasa.status === 200);
  await api('/actividades', 'POST', { establecimiento_id: uno.id, tipo: 'whatsapp', descripcion: 'Respuesta a su consulta' });
  await api('/actividades', 'POST', { establecimiento_id: uno.id, tipo: 'tarea', descripcion: 'Enseñar demo', vence: new Date().toISOString().slice(0, 10) });
  const textos = await api(`/establecimientos/${uno.id}/textos`);
  ok('Genera diagnóstico y borradores con precios reales', /190 €/.test(textos.data.diagnostico) && /750 €/.test(textos.data.diagnostico) && /baja/.test(textos.data.borradores.email.cuerpo));
  const precios = await api('/config/precios', 'PUT', { valor: {} });
  ok('Los precios no se pueden cambiar desde la app', precios.status === 403);
  const campAct = await api('/campanas', 'POST', { nombre: 'x', canal: 'google_ads', estado: 'activa' });
  ok('Una campaña nueva no puede nacer activa', campAct.status === 409);

  // --- Contrato y finanzas ---
  await api('/establecimientos/' + uno.id, 'PATCH', { estado: 'propuesta' });
  const camp = await api('/campanas', 'POST', { nombre: 'Prueba directa', canal: 'directa', presupuesto: 0 });
  await api('/gastos', 'POST', { fecha: new Date().toISOString().slice(0, 10), concepto: 'Prueba publicidad', categoria: 'publicidad', importe: 50, campana_id: camp.data.id });
  await api('/contratos', 'POST', { establecimiento_id: uno.id, alta: 'catalogo', plan: 'visible', inicio: new Date().toISOString().slice(0, 10) });
  const dash = (await api('/dashboard')).data;
  ok('Dashboard: 1 cliente, 750 € de alta, MRR 78 €', dash.comercial.clientes === 1 && dash.comercial.facturacion_inicial === 750 && dash.comercial.mrr === 78, JSON.stringify([dash.comercial.clientes, dash.comercial.facturacion_inicial, dash.comercial.mrr]));
  ok('Dashboard: CAC 50 € y 1 contactado', dash.comercial.cac === 50 && dash.comercial.contactados === 1);
  const fin = (await api('/finanzas')).data;
  ok('Finanzas: ARR = MRR × 12', fin.real.arr === 78 * 12);
  ok('Finanzas: punto de equilibrio calculado', fin.hipotesis.punto_equilibrio_clientes > 0, String(fin.hipotesis.punto_equilibrio_clientes));

  // --- Vistas en pantalla ---
  for (const [ruta, h1, cap] of [['#/', 'Dashboard', '01-dashboard'], ['#/establecimientos', 'Establecimientos', '02-establecimientos'], ['#/pipeline', 'Pipeline', '04-pipeline'], ['#/auditoria', 'Auditoría', '05-auditoria-cola'], ['#/campanas', 'Campañas', '06-campanas'], ['#/agenda', 'Agenda', '07-agenda'], ['#/clientes', 'Clientes', '08-clientes'], ['#/ingresos', 'Ingresos', '09-finanzas'], ['#/config?tab=automatizaciones', 'Configuración', '10-config'], [`#/e/${uno.id}`, 'Agrotienda Prueba Uno', '11-ficha'], [`#/e/${uno.id}?tab=textos`, 'Agrotienda Prueba Uno', '12-diagnostico']]) {
    await page.goto(BASE + '/' + ruta);
    await page.waitForSelector(`h1:has-text("${h1}")`, { timeout: 8000 }).catch(() => null);
    const t = await page.textContent('h1').catch(() => '');
    ok('Vista ' + ruta, t.includes(h1), t);
    if (CAPS) await page.screenshot({ path: `${CAPS}/${cap}-escritorio.png`, fullPage: false });
  }
  // Móvil: sin desbordes
  for (const w of [320, 390]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const ruta of ['#/', '#/establecimientos', `#/e/${uno.id}?tab=auditoria`, '#/ingresos']) {
      await page.goto(BASE + '/' + ruta);
      await page.waitForTimeout(600);
      const des = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(`${w}px sin desborde horizontal ${ruta}`, des <= 1, `exceso ${des}px`);
    }
    if (CAPS && w === 390) {
      await page.goto(BASE + '/#/');
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${CAPS}/13-dashboard-movil.png`, fullPage: false });
    }
  }
  const cambio = await api('/password', 'POST', { actual: PASS, nueva: PASS + '-nueva' });
  const corta = await api('/password', 'POST', { actual: PASS + '-nueva', nueva: 'corta' });
  const nuevoLogin = await anon.request.post(BASE + '/api/login', { data: { usuario: USER, password: PASS + '-nueva' } });
  const viejoLogin = await anon.request.post(BASE + '/api/login', { data: { usuario: USER, password: PASS } });
  ok('Cambio de contraseña: la nueva entra y la anterior no', cambio.status === 200 && corta.status === 400 && nuevoLogin.status() === 200 && viejoLogin.status() === 401);
  const cfgExp = await page.evaluate(async () => await (await fetch('/api/exportar?tabla=todo')).text());
  ok('El hash de la contraseña no sale en la exportación', !/auth_hash|pbkdf2/.test(cfgExp));
  ok('Sin errores de JavaScript en consola', errores.length === 0, errores.slice(0, 3).join(' | '));
  await browser.close();
  const fallos = res.filter((r) => !r.ok).length;
  fs.writeFileSync('/tmp/agi-resultados.json', JSON.stringify({ fecha: new Date().toISOString(), base: BASE, total: res.length, fallos, res }, null, 2));
  console.log(`\n${res.length - fallos}/${res.length} correctas`);
  process.exit(fallos ? 1 : 0);
})();
