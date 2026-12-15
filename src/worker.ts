/**
 * AgroGrow Intelligence · Worker (API + control de acceso a los archivos estáticos).
 * Todo exige sesión salvo la pantalla de acceso y sus recursos.
 */
import { type Env, crearSesion, cerrarSesion, leerSesion, verificarPassword, hashIp, hashPassword } from './auth';
import { BLOQUES, INDICADORES, RUBRICA_VERSION, SEGMENTOS, calcularScore, recomendar, normalizarRespuestas, type Precios, type Respuestas } from './scoring';
import { claveDedup, claveTexto, nombrePropio, normalizarProvincia, normalizarPais, inferirTipo, soloDigitos, dominio, similitud, ccaaDe, filtroPrevio } from './normalizar';
import { revisarWeb, type AutoWeb } from './autoweb';
import { diagnostico, borradores } from './textos';

export const ESTADOS = [
  ['pendiente_investigar', 'Pendiente de investigar'],
  ['auditando', 'Auditando'],
  ['auditado', 'Auditado'],
  ['oportunidad', 'Oportunidad identificada'],
  ['pendiente_contacto', 'Pendiente de contacto autorizado'],
  ['contactado', 'Contactado'],
  ['interesado', 'Interesado'],
  ['demo', 'Demo presentada'],
  ['propuesta', 'Propuesta enviada'],
  ['contratado', 'Contratado'],
  ['en_desarrollo', 'En desarrollo'],
  ['cliente_activo', 'Cliente activo'],
  ['no_interesado', 'No interesado'],
  ['no_contactar', 'No contactar'],
] as const;
const CLAVES_ESTADO = new Set(ESTADOS.map((e) => e[0]));
/** Estados que implican haber contactado: exigen autorización de contacto válida. */
const ESTADOS_CONTACTO = new Set(['contactado', 'interesado', 'demo', 'propuesta', 'contratado', 'en_desarrollo', 'cliente_activo', 'no_interesado']);
export const AUTORIZACIONES = [
  ['sin_evaluar', 'Sin evaluar'],
  ['no_autorizado', 'No autorizado para contacto'],
  ['no_contactar', 'Ha pedido no ser contactado'],
  ['solicitud_entrante', 'Nos ha contactado él (diagnóstico, WhatsApp, anuncio)'],
  ['consentimiento', 'Consentimiento expreso registrado'],
  ['relacion_previa', 'Relación comercial propia previa'],
] as const;
const AUT_VALIDAS = new Set(['solicitud_entrante', 'consentimiento', 'relacion_previa']);
const LEADS = new Set(['interesado', 'demo', 'propuesta', 'contratado', 'en_desarrollo', 'cliente_activo']);
const TIPOS = ['agrotienda', 'distribuidor', 'mascotas', 'veterinaria', 'ganadero', 'otro'];

class HttpError extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}

const SEGURIDAD: Record<string, string> = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function conSeguridad(res: Response, privado = true) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SEGURIDAD)) r.headers.set(k, v);
  if (privado) r.headers.set('Cache-Control', 'no-store');
  return r;
}

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra } });

const PUBLICOS = /^\/(login(\.html)?|login\.js|app\.css|favicon\.svg|robots\.txt|fonts\/[\w.-]+)$/;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    try {
      if (path === '/api/login' && req.method === 'POST') return conSeguridad(await login(req, env));
      if (PUBLICOS.test(path)) return conSeguridad(await env.ASSETS.fetch(req), false);

      const usuario = await leerSesion(req, env);
      if (!usuario) {
        if (path.startsWith('/api/')) return conSeguridad(json({ error: 'Sesión caducada o no iniciada' }, 401));
        return conSeguridad(Response.redirect(new URL('/login', url).toString(), 302));
      }
      if (path.startsWith('/api/')) {
        if (req.method !== 'GET') {
          // Protección CSRF: cabecera propia + mismo origen.
          const origen = req.headers.get('Origin');
          if (req.headers.get('X-AGI') !== '1' || (origen && origen !== url.origin)) throw new HttpError(403, 'Petición no permitida');
        }
        return conSeguridad(await api(req, env, url, usuario));
      }
      return conSeguridad(await env.ASSETS.fetch(req));
    } catch (e) {
      if (e instanceof HttpError) return conSeguridad(json({ error: e.message }, e.status));
      console.error('Error', path, e);
      return conSeguridad(json({ error: 'Error interno. Queda registrado en los logs del Worker.' }, 500));
    }
  },
};

// ---------------------------------------------------------------------------
async function login(req: Request, env: Env) {
  if (!env.APP_PASSWORD_HASH || !env.SESSION_SECRET) return json({ error: 'Falta configurar APP_PASSWORD_HASH y SESSION_SECRET' }, 503);
  const ip = await hashIp(req, env);
  const fallos = await env.DB.prepare("SELECT COUNT(*) n FROM accesos WHERE ip_hash=? AND ok=0 AND fecha > datetime('now','-15 minutes')").bind(ip).first<{ n: number }>();
  const globales = await env.DB.prepare("SELECT COUNT(*) n FROM accesos WHERE ok=0 AND fecha > datetime('now','-15 minutes')").first<{ n: number }>();
  if ((fallos?.n ?? 0) >= 5 || (globales?.n ?? 0) >= 30) return json({ error: 'Demasiados intentos. Espera 15 minutos.' }, 429);
  let body: { usuario?: string; password?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* vacío */
  }
  const usuarioOk = (body.usuario || '').trim().toLowerCase() === (env.APP_USER || 'agrogrow').toLowerCase();
  // La contraseña cambiada desde la app (hash en D1) sustituye a la inicial del secreto.
  const propia = await env.DB.prepare("SELECT valor FROM config WHERE clave='auth_hash'").first<{ valor: string }>();
  const passOk = await verificarPassword(String(body.password || ''), propia ? JSON.parse(propia.valor) : env.APP_PASSWORD_HASH);
  const ok = usuarioOk && passOk;
  await env.DB.prepare('INSERT INTO accesos (ip_hash, ok) VALUES (?, ?)').bind(ip, ok ? 1 : 0).run();
  await env.DB.prepare("DELETE FROM accesos WHERE fecha < datetime('now','-30 days')").run();
  if (!ok) return json({ error: 'Usuario o contraseña incorrectos' }, 401);
  await log(env, body.usuario!, 'sesion', null, 'login', null);
  return json({ ok: true }, 200, { 'Set-Cookie': await crearSesion(env, (env.APP_USER || 'agrogrow').toLowerCase()) });
}

async function log(env: Env, usuario: string, entidad: string, id: number | null, accion: string, cambios: unknown) {
  await env.DB.prepare('INSERT INTO registro (usuario, entidad, entidad_id, accion, cambios) VALUES (?,?,?,?,?)')
    .bind(usuario, entidad, id, accion, cambios == null ? null : JSON.stringify(cambios))
    .run();
}

async function cuerpo<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Cuerpo JSON no válido');
  }
}

async function getConfig<T>(env: Env, clave: string): Promise<T> {
  const r = await env.DB.prepare('SELECT valor FROM config WHERE clave=?').bind(clave).first<{ valor: string }>();
  if (!r) throw new HttpError(500, 'Falta la configuración ' + clave);
  return JSON.parse(r.valor) as T;
}

const hoy = () => new Date().toISOString().slice(0, 10);
const txt = (v: unknown, max = 500) => (v == null || v === '' ? null : String(v).trim().slice(0, max) || null);
const num = (v: unknown) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));

// ---------------------------------------------------------------------------
async function api(req: Request, env: Env, url: URL, usuario: string): Promise<Response> {
  const p = url.pathname.replace(/^\/api/, '');
  const m = req.method;
  const seg = p.split('/').filter(Boolean);
  const id = seg[1] && /^\d+$/.test(seg[1]) ? Number(seg[1]) : null;

  if (p === '/me' && m === 'GET') return json({ usuario, entorno: env.ENTORNO || 'privado' });
  if (p === '/logout' && m === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': cerrarSesion() });
  if (p === '/meta' && m === 'GET')
    return json({ rubrica: { version: RUBRICA_VERSION, bloques: BLOQUES, indicadores: INDICADORES }, segmentos: SEGMENTOS, estados: ESTADOS, autorizaciones: AUTORIZACIONES, tipos: TIPOS, precios: await getConfig(env, 'precios') });

  if (p === '/password' && m === 'POST') {
    const b = await cuerpo<{ actual?: string; nueva?: string }>(req);
    const propia = await env.DB.prepare("SELECT valor FROM config WHERE clave='auth_hash'").first<{ valor: string }>();
    if (!(await verificarPassword(String(b.actual || ''), propia ? JSON.parse(propia.valor) : env.APP_PASSWORD_HASH || ''))) throw new HttpError(403, 'La contraseña actual no es correcta');
    const nueva = String(b.nueva || '');
    if (nueva.length < 12) throw new HttpError(400, 'La nueva contraseña debe tener al menos 12 caracteres');
    await env.DB.prepare("INSERT INTO config (clave, valor, nota) VALUES ('auth_hash', ?, 'Hash PBKDF2 de la contraseña (no legible)') ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor, updated_at=datetime('now')").bind(JSON.stringify(await hashPassword(nueva))).run();
    await log(env, usuario, 'sesion', null, 'cambio de contraseña', null);
    return json({ ok: true });
  }
  if (seg[0] === 'config') {
    if (m === 'GET') return json((await env.DB.prepare("SELECT clave, valor, nota, updated_at FROM config WHERE clave<>'auth_hash'").all()).results.map((r: any) => ({ ...r, valor: JSON.parse(r.valor) })));
    if (m === 'PUT' && seg[1] && !['precios', 'auth_hash'].includes(seg[1])) {
      const b = await cuerpo<{ valor: unknown }>(req);
      await env.DB.prepare("UPDATE config SET valor=?, updated_at=datetime('now') WHERE clave=?").bind(JSON.stringify(b.valor), seg[1]).run();
      await log(env, usuario, 'config', null, 'editar ' + seg[1], b.valor);
      return json({ ok: true });
    }
    if (seg[1] === 'precios') throw new HttpError(403, 'Los precios aprobados solo se cambian en el código, con aprobación de Jesse.');
  }

  if (seg[0] === 'establecimientos') {
    if (!id && m === 'GET') return listar(env, url);
    if (!id && m === 'POST') return crear(env, usuario, await cuerpo(req));
    if (id && seg.length === 2 && m === 'GET') return ficha(env, id);
    if (id && seg.length === 2 && m === 'PATCH') return actualizar(env, usuario, id, await cuerpo(req));
    if (id && seg.length === 2 && m === 'DELETE') {
      await env.DB.prepare("UPDATE establecimientos SET deleted_at=datetime('now') WHERE id=?").bind(id).run();
      await log(env, usuario, 'establecimiento', id, 'archivar', null);
      return json({ ok: true });
    }
    if (id && seg[2] === 'auditoria' && m === 'POST') return guardarAuditoria(env, usuario, id, await cuerpo(req));
    if (id && seg[2] === 'autoweb' && m === 'POST') return json(await autowebEst(env, id, true));
    if (id && seg[2] === 'textos' && m === 'GET') return textosEst(env, id);
    if (id && seg[2] === 'duplicado' && m === 'POST') {
      const b = await cuerpo<{ de: number | null }>(req);
      await env.DB.prepare("UPDATE establecimientos SET duplicado_de=?, updated_at=datetime('now') WHERE id=?").bind(b.de, id).run();
      await log(env, usuario, 'establecimiento', id, b.de ? 'marcar duplicado de ' + b.de : 'quitar duplicado', null);
      return json({ ok: true });
    }
  }
  if (p === '/importar' && m === 'POST') return importar(env, usuario, await cuerpo(req));
  if (p === '/duplicados' && m === 'GET') return duplicados(env);
  if (p === '/filtro-previo' && m === 'POST') {
    const n = await recalcularFiltro(env);
    await log(env, usuario, 'filtro_previo', null, 'recalcular', { cambiados: n });
    const r = await env.DB.prepare("SELECT COALESCE(filtro_previo,'apto') f, COUNT(*) n FROM establecimientos WHERE deleted_at IS NULL GROUP BY 1").all();
    return json({ cambiados: n, resumen: r.results });
  }

  if (seg[0] === 'actividades') {
    if (m === 'GET') {
      const pend = url.searchParams.get('pendientes') === '1';
      const r = await env.DB.prepare(
        `SELECT a.*, e.nombre_comercial, e.localidad FROM actividades a LEFT JOIN establecimientos e ON e.id=a.establecimiento_id
         WHERE ${pend ? "a.tipo='tarea' AND a.hecha=0" : '1=1'} ORDER BY ${pend ? 'COALESCE(a.vence, a.fecha) ASC' : 'a.fecha DESC'} LIMIT 300`,
      ).all();
      return json(r.results);
    }
    if (m === 'POST') {
      const b = await cuerpo(req);
      const tipo = txt(b.tipo, 20) || 'nota';
      const estId = num(b.establecimiento_id);
      const contacto = ['llamada', 'whatsapp', 'email', 'visita', 'demo'].includes(tipo) ? 1 : 0;
      if (contacto && estId) {
        const e = await env.DB.prepare('SELECT autorizacion_contacto FROM establecimientos WHERE id=?').bind(estId).first<{ autorizacion_contacto: string }>();
        if (e && !AUT_VALIDAS.has(e.autorizacion_contacto)) throw new HttpError(409, 'Este establecimiento no tiene autorización de contacto registrada. Actualízala antes de registrar un contacto.');
      }
      const r = await env.DB.prepare('INSERT INTO actividades (establecimiento_id, tipo, descripcion, resultado, fecha, vence, cuenta_contacto) VALUES (?,?,?,?,?,?,?) RETURNING id')
        .bind(estId, tipo, txt(b.descripcion, 2000), txt(b.resultado, 500), txt(b.fecha, 25) || new Date().toISOString().slice(0, 19).replace('T', ' '), txt(b.vence, 25), contacto)
        .first<{ id: number }>();
      if (contacto && estId) await env.DB.prepare("UPDATE establecimientos SET ultimo_contacto=?, updated_at=datetime('now') WHERE id=?").bind(hoy(), estId).run();
      if (tipo === 'tarea' && estId) await env.DB.prepare("UPDATE establecimientos SET proxima_accion=?, proxima_accion_fecha=?, updated_at=datetime('now') WHERE id=?").bind(txt(b.descripcion, 300), txt(b.vence, 25), estId).run();
      await log(env, usuario, 'actividad', r!.id, 'crear ' + tipo, { establecimiento_id: estId });
      return json({ id: r!.id });
    }
    if (m === 'PATCH' && id) {
      const b = await cuerpo(req);
      await env.DB.prepare('UPDATE actividades SET hecha=COALESCE(?,hecha), resultado=COALESCE(?,resultado), vence=COALESCE(?,vence) WHERE id=?').bind(num(b.hecha), txt(b.resultado), txt(b.vence, 25), id).run();
      await log(env, usuario, 'actividad', id, 'editar', b);
      return json({ ok: true });
    }
  }

  if (seg[0] === 'campanas') {
    if (m === 'GET') {
      const r = await env.DB.prepare(
        `SELECT c.*, (SELECT COALESCE(SUM(importe),0) FROM gastos g WHERE g.campana_id=c.id) gasto,
          (SELECT COUNT(*) FROM establecimientos e WHERE e.campana_id=c.id AND e.deleted_at IS NULL) leads,
          (SELECT COUNT(*) FROM contratos k JOIN establecimientos e ON e.id=k.establecimiento_id WHERE e.campana_id=c.id) clientes
         FROM campanas c ORDER BY c.created_at DESC`,
      ).all();
      return json(r.results);
    }
    const b = await cuerpo(req);
    const campos = ['nombre', 'canal', 'estado', 'inicio', 'fin', 'notas'] as const;
    const nums = ['presupuesto', 'impresiones', 'clics', 'envios', 'aperturas', 'bajas'] as const;
    if (m === 'POST') {
      if (!txt(b.nombre) || !txt(b.canal)) throw new HttpError(400, 'Nombre y canal son obligatorios');
      if (b.estado === 'activa') throw new HttpError(409, 'Una campaña nueva empieza en borrador. Se activa tras la aprobación de Jesse.');
      const r = await env.DB.prepare(`INSERT INTO campanas (${[...campos, ...nums].join(',')}) VALUES (${[...campos, ...nums].map(() => '?').join(',')}) RETURNING id`)
        .bind(...campos.map((c) => txt(b[c], 2000) ?? (c === 'estado' ? 'borrador' : null)), ...nums.map((c) => num(b[c])))
        .first<{ id: number }>();
      await log(env, usuario, 'campana', r!.id, 'crear', b);
      return json({ id: r!.id });
    }
    if (m === 'PATCH' && id) {
      const sets: string[] = [];
      const vals: unknown[] = [];
      for (const c of campos) if (c in b) (sets.push(`${c}=?`), vals.push(txt(b[c], 2000)));
      for (const c of nums) if (c in b) (sets.push(`${c}=?`), vals.push(num(b[c])));
      if (sets.length) await env.DB.prepare(`UPDATE campanas SET ${sets.join(',')} WHERE id=?`).bind(...vals, id).run();
      await log(env, usuario, 'campana', id, 'editar', b);
      return json({ ok: true });
    }
  }

  if (seg[0] === 'gastos') {
    if (m === 'GET') return json((await env.DB.prepare('SELECT g.*, c.nombre campana FROM gastos g LEFT JOIN campanas c ON c.id=g.campana_id ORDER BY fecha DESC LIMIT 500').all()).results);
    if (m === 'POST') {
      const b = await cuerpo(req);
      if (!txt(b.fecha) || !txt(b.concepto) || num(b.importe) == null) throw new HttpError(400, 'Fecha, concepto e importe son obligatorios');
      const r = await env.DB.prepare('INSERT INTO gastos (fecha, concepto, categoria, importe, campana_id) VALUES (?,?,?,?,?) RETURNING id')
        .bind(txt(b.fecha, 10), txt(b.concepto, 300), txt(b.categoria, 30) || 'otros', num(b.importe), num(b.campana_id))
        .first<{ id: number }>();
      await log(env, usuario, 'gasto', r!.id, 'crear', b);
      return json({ id: r!.id });
    }
    if (m === 'DELETE' && id) {
      await env.DB.prepare('DELETE FROM gastos WHERE id=?').bind(id).run();
      await log(env, usuario, 'gasto', id, 'borrar', null);
      return json({ ok: true });
    }
  }

  if (seg[0] === 'contratos') {
    if (m === 'GET')
      return json((await env.DB.prepare('SELECT k.*, e.nombre_comercial, e.localidad, e.provincia FROM contratos k JOIN establecimientos e ON e.id=k.establecimiento_id ORDER BY k.inicio DESC').all()).results);
    if (m === 'POST') return crearContrato(env, usuario, await cuerpo(req));
    if (m === 'PATCH' && id) {
      const b = await cuerpo(req);
      const campos = ['estado', 'fin', 'notas', 'forma_pago'] as const;
      const nums = ['horas_reales', 'horas_estimadas'] as const;
      const sets: string[] = [];
      const vals: unknown[] = [];
      for (const c of campos) if (c in b) (sets.push(`${c}=?`), vals.push(txt(b[c], 1000)));
      for (const c of nums) if (c in b) (sets.push(`${c}=?`), vals.push(num(b[c])));
      if (sets.length) await env.DB.prepare(`UPDATE contratos SET ${sets.join(',')} WHERE id=?`).bind(...vals, id).run();
      if (b.estado === 'activo' || b.estado === 'baja') {
        const k = await env.DB.prepare('SELECT establecimiento_id FROM contratos WHERE id=?').bind(id).first<{ establecimiento_id: number }>();
        if (k && b.estado === 'activo') await env.DB.prepare("UPDATE establecimientos SET estado='cliente_activo', updated_at=datetime('now') WHERE id=?").bind(k.establecimiento_id).run();
      }
      await log(env, usuario, 'contrato', id, 'editar', b);
      return json({ ok: true });
    }
  }

  if (p === '/dashboard' && m === 'GET') return dashboard(env, url);
  if (p === '/finanzas' && m === 'GET') return finanzas(env);
  if (p === '/registro' && m === 'GET') return json((await env.DB.prepare('SELECT * FROM registro ORDER BY id DESC LIMIT 300').all()).results);
  if (p === '/exportar' && m === 'GET') return exportar(env, url, usuario);

  if (seg[0] === 'trabajos') {
    if (m === 'GET') return json((await env.DB.prepare('SELECT id, tipo, estado, cursor, ok, fallos, json_array_length(ids) total, log, created_at, updated_at FROM trabajos ORDER BY id DESC LIMIT 20').all()).results);
    if (m === 'POST' && !id) {
      const b = await cuerpo<{ ids?: number[]; filtro?: string }>(req);
      let ids = (b.ids || []).filter((x) => Number.isInteger(x));
      if (!ids.length) {
        const r = await env.DB.prepare("SELECT id FROM establecimientos WHERE deleted_at IS NULL AND duplicado_de IS NULL AND web_url IS NOT NULL AND web_url<>'' AND fecha_auditoria IS NULL ORDER BY id LIMIT 500").all<{ id: number }>();
        ids = r.results.map((x) => x.id);
      }
      if (!ids.length) throw new HttpError(400, 'No hay establecimientos con web pendientes de revisar');
      const r = await env.DB.prepare("INSERT INTO trabajos (tipo, estado, ids) VALUES ('autoweb','pendiente',?) RETURNING id").bind(JSON.stringify(ids)).first<{ id: number }>();
      await log(env, usuario, 'trabajo', r!.id, 'crear autoweb', { total: ids.length });
      return json({ id: r!.id, total: ids.length });
    }
    if (m === 'POST' && id && seg[2] === 'avanzar') return avanzarTrabajo(env, id);
    if (m === 'POST' && id && seg[2] === 'pausar') {
      await env.DB.prepare("UPDATE trabajos SET estado='pausado', updated_at=datetime('now') WHERE id=?").bind(id).run();
      return json({ ok: true });
    }
  }

  throw new HttpError(404, 'Ruta no encontrada');
}

// ---------------------------------------------------------------------------
// Establecimientos
const COLS_LISTA =
  'id, codigo, nombre_comercial, razon_social, entidad, tipo, pais, provincia, localidad, web_url, telefono, score, score_min, score_max, score_definitivo, cobertura, confianza, oportunidad, segmentos, servicio_recomendado, necesidad_principal, ticket_inicial, mrr_potencial, prioridad, estado, autorizacion_contacto, ultimo_contacto, proxima_accion, proxima_accion_fecha, verificacion, fecha_auditoria, duplicado_de, valoracion, num_resenas, filtro_previo';

type Filtro = { where: string[]; vals: unknown[] };
function filtros(url: URL, alias = ''): Filtro {
  const a = alias ? alias + '.' : '';
  const q = url.searchParams;
  const where = [`${a}deleted_at IS NULL`];
  const vals: unknown[] = [];
  if (q.get('duplicados') !== '1') where.push(`${a}duplicado_de IS NULL`);
  const eq = (param: string, col: string) => {
    const v = q.get(param);
    if (v) {
      const lista = v.split(',');
      where.push(`${a}${col} IN (${lista.map(() => '?').join(',')})`);
      vals.push(...lista);
    }
  };
  eq('estado', 'estado');
  eq('provincia', 'provincia');
  eq('pais', 'pais');
  eq('tipo', 'tipo');
  eq('prioridad', 'prioridad');
  eq('oportunidad', 'oportunidad');
  eq('verificacion', 'verificacion');
  eq('confianza', 'confianza');
  eq('autorizacion', 'autorizacion_contacto');
  if (q.get('segmento')) {
    const segs = q.get('segmento')!.split(',');
    where.push('(' + segs.map(() => `${a}segmentos LIKE ?`).join(' OR ') + ')');
    vals.push(...segs.map((s) => `%"${s.replace(/[^A-F]/g, '')}"%`));
  }
  if (q.get('servicio')) {
    where.push(`${a}servicio_recomendado LIKE ?`);
    vals.push(`%"${q.get('servicio')!.replace(/[^a-z_]/g, '')}"%`);
  }
  if (q.get('score_min')) (where.push(`COALESCE(${a}score, (${a}score_min+${a}score_max)/2) >= ?`), vals.push(Number(q.get('score_min'))));
  if (q.get('score_max')) (where.push(`COALESCE(${a}score, (${a}score_min+${a}score_max)/2) <= ?`), vals.push(Number(q.get('score_max'))));
  if (q.get('filtro') === 'apto') where.push(`${a}filtro_previo IS NULL`);
  if (q.get('filtro') === 'excluido') where.push(`${a}filtro_previo IS NOT NULL`);
  if (q.get('auditado') === '1') where.push(`${a}fecha_auditoria IS NOT NULL`);
  if (q.get('auditado') === '0') where.push(`${a}fecha_auditoria IS NULL`);
  if (q.get('q')) {
    where.push(`(${a}nombre_comercial LIKE ? OR ${a}razon_social LIKE ? OR ${a}localidad LIKE ? OR ${a}codigo LIKE ?)`);
    const t = `%${q.get('q')}%`;
    vals.push(t, t, t, t);
  }
  if (q.get('region')) {
    // La región se deriva de la provincia en el servidor.
    const provs = PROVINCIAS_DE_REGION(q.get('region')!);
    where.push(`${a}provincia IN (${provs.map(() => '?').join(',') || "''"})`);
    vals.push(...provs);
  }
  return { where, vals };
}
function PROVINCIAS_DE_REGION(region: string) {
  const todas = ['A Coruña', 'Lugo', 'Ourense', 'Pontevedra', 'Asturias', 'Cantabria', 'Bizkaia', 'Gipuzkoa', 'Araba/Álava', 'Navarra', 'La Rioja', 'Huesca', 'Teruel', 'Zaragoza', 'Barcelona', 'Girona', 'Lleida', 'Tarragona', 'Madrid', 'Ávila', 'Burgos', 'León', 'Palencia', 'Salamanca', 'Segovia', 'Soria', 'Valladolid', 'Zamora', 'Albacete', 'Ciudad Real', 'Cuenca', 'Guadalajara', 'Toledo', 'Badajoz', 'Cáceres', 'Alicante', 'Castellón', 'Valencia', 'Murcia', 'Almería', 'Cádiz', 'Córdoba', 'Granada', 'Huelva', 'Jaén', 'Málaga', 'Sevilla', 'Illes Balears', 'Las Palmas', 'Santa Cruz de Tenerife', 'Ceuta', 'Melilla'];
  return todas.filter((p) => ccaaDe(p) === region);
}

async function listar(env: Env, url: URL) {
  const { where, vals } = filtros(url);
  const orden: Record<string, string> = {
    prioridad: "CASE prioridad WHEN 'alta' THEN 0 WHEN 'media' THEN 1 WHEN 'baja' THEN 2 WHEN 'datos' THEN 3 ELSE 4 END, COALESCE(score,(score_min+score_max)/2) ASC",
    score: 'COALESCE(score,(score_min+score_max)/2) ASC',
    nombre: 'nombre_comercial COLLATE NOCASE',
    provincia: 'provincia, localidad',
    reciente: 'updated_at DESC',
    accion: 'proxima_accion_fecha IS NULL, proxima_accion_fecha',
  };
  const o = orden[url.searchParams.get('orden') || 'prioridad'] || orden.prioridad;
  const limit = Math.min(Number(url.searchParams.get('limit') || 100), 2000);
  const offset = Math.max(Number(url.searchParams.get('offset') || 0), 0);
  const total = await env.DB.prepare(`SELECT COUNT(*) n FROM establecimientos WHERE ${where.join(' AND ')}`).bind(...vals).first<{ n: number }>();
  const rows = await env.DB.prepare(`SELECT ${COLS_LISTA} FROM establecimientos WHERE ${where.join(' AND ')} ORDER BY ${o} LIMIT ? OFFSET ?`).bind(...vals, limit, offset).all();
  return json({ total: total?.n ?? 0, filas: rows.results });
}

async function ficha(env: Env, id: number) {
  const e = await env.DB.prepare('SELECT * FROM establecimientos WHERE id=?').bind(id).first();
  if (!e) throw new HttpError(404, 'No existe');
  const aud = await env.DB.prepare('SELECT * FROM auditorias WHERE establecimiento_id=? ORDER BY id DESC LIMIT 1').bind(id).first();
  const act = await env.DB.prepare('SELECT * FROM actividades WHERE establecimiento_id=? ORDER BY fecha DESC LIMIT 100').bind(id).all();
  const con = await env.DB.prepare('SELECT * FROM contratos WHERE establecimiento_id=? ORDER BY inicio DESC').bind(id).all();
  const lote = (e as any).lote_id ? await env.DB.prepare('SELECT id, nombre, origen, autorizacion, created_at FROM lotes WHERE id=?').bind((e as any).lote_id).first() : null;
  const sucursales = (e as any).grupo_clave
    ? (await env.DB.prepare('SELECT id, codigo, nombre_comercial, localidad FROM establecimientos WHERE grupo_clave=? AND id<>? AND deleted_at IS NULL LIMIT 50').bind((e as any).grupo_clave, id).all()).results
    : [];
  return json({ establecimiento: e, auditoria: aud, actividades: act.results, contratos: con.results, lote, sucursales });
}

const CAMPOS_EDITABLES = ['nombre_comercial', 'razon_social', 'entidad', 'tipo', 'pais', 'provincia', 'localidad', 'cp', 'direccion', 'web_url', 'maps_url', 'telefono', 'email', 'facebook_url', 'instagram_url', 'otras_redes', 'estado', 'autorizacion_contacto', 'proxima_accion', 'proxima_accion_fecha', 'observaciones', 'fuente', 'verificacion', 'verificacion_nota', 'ultimo_contacto'] as const;

async function siguienteCodigo(env: Env) {
  const r = await env.DB.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM establecimientos').first<{ n: number }>();
  return 'AG-' + String(r!.n).padStart(6, '0');
}

async function crear(env: Env, usuario: string, b: Record<string, unknown>) {
  const nombre = nombrePropio(txt(b.nombre_comercial, 200) || '');
  if (!nombre) throw new HttpError(400, 'El nombre comercial es obligatorio');
  const localidad = nombrePropio(txt(b.localidad, 120) || '');
  const clave = claveDedup(nombre, localidad);
  const dup = await env.DB.prepare('SELECT id, codigo, nombre_comercial FROM establecimientos WHERE clave_dedup=? AND deleted_at IS NULL').bind(clave).first();
  if (dup && !b.forzar) return json({ duplicado: dup }, 409);
  const prov = normalizarProvincia(txt(b.provincia, 80));
  const codigo = await siguienteCodigo(env);
  const aut = txt(b.autorizacion_contacto, 30) || 'sin_evaluar';
  const r = await env.DB.prepare(
    `INSERT INTO establecimientos (codigo, nombre_comercial, razon_social, entidad, grupo_clave, tipo, pais, provincia, localidad, cp, direccion, web_url, maps_url, telefono, email, facebook_url, instagram_url, observaciones, fuente, autorizacion_contacto, clave_dedup)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
  )
    .bind(codigo, nombre, txt(b.razon_social, 200), txt(b.entidad, 20) || 'establecimiento', claveTexto(txt(b.razon_social, 200)) || null, TIPOS.includes(String(b.tipo)) ? b.tipo : 'otro', normalizarPais(txt(b.pais, 60)), prov.nombre || null, localidad || null, txt(b.cp, 10), txt(b.direccion, 200), txt(b.web_url, 300), txt(b.maps_url, 500), txt(b.telefono, 30), txt(b.email, 120), txt(b.facebook_url, 300), txt(b.instagram_url, 300), txt(b.observaciones, 4000), txt(b.fuente, 300) || 'Alta manual', aut, clave)
    .first<{ id: number }>();
  await recalcularFiltro(env, 'id=?', [r!.id]);
  await log(env, usuario, 'establecimiento', r!.id, 'crear', { nombre });
  return json({ id: r!.id, codigo });
}

/** Recalcula el filtro previo de los registros indicados (todos si no hay condición). */
async function recalcularFiltro(env: Env, cond = '1=1', binds: unknown[] = []) {
  const r = await env.DB.prepare(`SELECT id, nombre_comercial, razon_social, filtro_previo FROM establecimientos WHERE ${cond}`).bind(...binds).all<{ id: number; nombre_comercial: string; razon_social: string | null; filtro_previo: string | null }>();
  const cambios = r.results.map((e) => ({ id: e.id, f: filtroPrevio(e.nombre_comercial, e.razon_social) })).filter((x, i) => x.f !== r.results[i].filtro_previo);
  for (let i = 0; i < cambios.length; i += 50) {
    await env.DB.batch(cambios.slice(i, i + 50).map((c) => env.DB.prepare('UPDATE establecimientos SET filtro_previo=? WHERE id=?').bind(c.f, c.id)));
  }
  return cambios.length;
}

async function actualizar(env: Env, usuario: string, id: number, b: Record<string, unknown>) {
  const actual = await env.DB.prepare('SELECT * FROM establecimientos WHERE id=?').bind(id).first<Record<string, any>>();
  if (!actual) throw new HttpError(404, 'No existe');
  const cambios: Record<string, [unknown, unknown]> = {};
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const c of CAMPOS_EDITABLES) {
    if (!(c in b)) continue;
    let v: unknown = txt(b[c], c === 'observaciones' ? 4000 : 500);
    if (c === 'provincia' && v) v = normalizarProvincia(String(v)).nombre;
    if (c === 'pais') v = normalizarPais(v as string | null);
    if (c === 'estado' && (!v || !CLAVES_ESTADO.has(v as any))) throw new HttpError(400, 'Estado no válido');
    if (c === 'tipo' && !TIPOS.includes(String(v))) throw new HttpError(400, 'Tipo no válido');
    if (v !== actual[c]) {
      cambios[c] = [actual[c], v];
      sets.push(`${c}=?`);
      vals.push(v);
    }
  }
  const estado = (cambios.estado?.[1] as string) ?? actual.estado;
  let aut = (cambios.autorizacion_contacto?.[1] as string) ?? actual.autorizacion_contacto;
  if (estado === 'no_contactar' && aut !== 'no_contactar') {
    aut = 'no_contactar';
    cambios.autorizacion_contacto = [actual.autorizacion_contacto, aut];
    sets.push('autorizacion_contacto=?');
    vals.push(aut);
  }
  if (cambios.estado && ESTADOS_CONTACTO.has(estado) && !AUT_VALIDAS.has(aut)) {
    throw new HttpError(409, 'No se puede pasar a «' + ESTADOS.find((e) => e[0] === estado)![1] + '» sin autorización de contacto válida (solicitud entrante, consentimiento o relación previa propia).');
  }
  if (cambios.nombre_comercial || cambios.localidad) {
    sets.push('clave_dedup=?');
    vals.push(claveDedup(String(cambios.nombre_comercial?.[1] ?? actual.nombre_comercial), String(cambios.localidad?.[1] ?? actual.localidad ?? '')));
  }
  if (cambios.razon_social) (sets.push('grupo_clave=?'), vals.push(claveTexto(String(cambios.razon_social[1] || '')) || null));
  if (!sets.length) return json({ ok: true, cambios: 0 });
  sets.push("updated_at=datetime('now')");
  await env.DB.prepare(`UPDATE establecimientos SET ${sets.join(',')} WHERE id=?`).bind(...vals, id).run();
  if (cambios.estado) {
    await env.DB.prepare("INSERT INTO actividades (establecimiento_id, tipo, descripcion) VALUES (?, 'estado', ?)")
      .bind(id, `${ESTADOS.find((e) => e[0] === cambios.estado[0])?.[1] ?? cambios.estado[0]} → ${ESTADOS.find((e) => e[0] === estado)?.[1]}`)
      .run();
  }
  if (cambios.nombre_comercial || cambios.razon_social) await recalcularFiltro(env, 'id=?', [id]);
  await log(env, usuario, 'establecimiento', id, 'editar', cambios);
  return json({ ok: true, cambios: Object.keys(cambios).length });
}

// ---------------------------------------------------------------------------
// Auditoría
async function guardarAuditoria(env: Env, usuario: string, id: number, b: { respuestas?: Respuestas; cerrar?: boolean; auto_web?: unknown; valoracion?: number; num_resenas?: number }) {
  const e = await env.DB.prepare('SELECT * FROM establecimientos WHERE id=?').bind(id).first<Record<string, any>>();
  if (!e) throw new HttpError(404, 'No existe');
  const resp = normalizarRespuestas(b.respuestas || {});
  const res = calcularScore(resp);
  const precios = await getConfig<Precios>(env, 'precios');
  const rec = recomendar(resp, res, e.tipo, precios, e.nombre_comercial, e.localidad || '');
  const previa = await env.DB.prepare("SELECT id FROM auditorias WHERE establecimiento_id=? AND estado='borrador' ORDER BY id DESC LIMIT 1").bind(id).first<{ id: number }>();
  const estadoAud = b.cerrar ? 'cerrada' : 'borrador';
  const resultado = JSON.stringify({ ...res, recomendacion: rec });
  if (previa) {
    await env.DB.prepare("UPDATE auditorias SET respuestas=?, resultado=?, estado=?, auto_web=COALESCE(?,auto_web), updated_at=datetime('now') WHERE id=?")
      .bind(JSON.stringify(resp), resultado, estadoAud, b.auto_web ? JSON.stringify(b.auto_web) : null, previa.id)
      .run();
  } else {
    await env.DB.prepare('INSERT INTO auditorias (establecimiento_id, version_rubrica, estado, respuestas, resultado, auto_web) VALUES (?,?,?,?,?,?)')
      .bind(id, RUBRICA_VERSION, estadoAud, JSON.stringify(resp), resultado, b.auto_web ? JSON.stringify(b.auto_web) : null)
      .run();
  }
  // Estado comercial: avanza solo en la parte de investigación.
  let nuevoEstado = e.estado;
  if (['pendiente_investigar', 'auditando', 'auditado', 'oportunidad'].includes(e.estado)) {
    if (!b.cerrar) nuevoEstado = 'auditando';
    else nuevoEstado = (res.oportunidad === 'muy_alta' || res.oportunidad === 'alta') && rec.altas.length + rec.cuotas.length > 0 && res.confianza !== 'baja' ? 'oportunidad' : 'auditado';
  }
  const deficiencias = res.deficiencias.map((d) => d.nombre + (d.valor === 'parcial' ? ' (a medias)' : ''));
  await env.DB.prepare(
    `UPDATE establecimientos SET score=?, score_min=?, score_max=?, score_definitivo=?, cobertura=?, confianza=?, oportunidad=?, segmentos=?, deficiencias=?,
      servicio_recomendado=?, necesidad_principal=?, argumento=?, ticket_inicial=?, mrr_potencial=?, prioridad=?, fecha_auditoria=?, estado=?,
      valoracion=COALESCE(?,valoracion), num_resenas=COALESCE(?,num_resenas), updated_at=datetime('now') WHERE id=?`,
  )
    .bind(res.score, res.min, res.max, res.definitivo ? 1 : 0, res.cobertura, res.confianza, res.oportunidad, JSON.stringify(rec.segmentos), JSON.stringify(deficiencias),
      JSON.stringify({ altas: rec.altas.map((a) => a.id), cuotas: rec.cuotas.map((c) => c.id), nombres: [...rec.altas, ...rec.cuotas].map((x) => x.nombre) }),
      rec.necesidad, rec.argumento, rec.ticket, rec.mrr, rec.prioridad, b.cerrar ? hoy() : e.fecha_auditoria, nuevoEstado, num(b.valoracion), num(b.num_resenas), id)
    .run();
  await log(env, usuario, 'auditoria', id, b.cerrar ? 'cerrar' : 'guardar borrador', { score: res.score, min: res.min, max: res.max, cobertura: res.cobertura });
  return json({ resultado: res, recomendacion: rec, estado: nuevoEstado });
}

async function autowebEst(env: Env, id: number, forzar = false): Promise<AutoWeb | { error: string }> {
  const e = await env.DB.prepare('SELECT web_url FROM establecimientos WHERE id=?').bind(id).first<{ web_url: string | null }>();
  if (!e?.web_url) return { error: 'El establecimiento no tiene web registrada' };
  if (!forzar) {
    const c = await env.DB.prepare("SELECT resultado FROM cache_web WHERE url=? AND fecha > datetime('now','-7 days')").bind(e.web_url).first<{ resultado: string }>();
    if (c) return JSON.parse(c.resultado);
  }
  const r = await revisarWeb(e.web_url, env.PSI_API_KEY);
  await env.DB.prepare("INSERT INTO cache_web (url, resultado, fecha) VALUES (?,?,datetime('now')) ON CONFLICT(url) DO UPDATE SET resultado=excluded.resultado, fecha=excluded.fecha").bind(e.web_url, JSON.stringify(r)).run();
  return r;
}

/** Procesa los siguientes 5 elementos de un trabajo. El navegador lo llama en bucle; si se corta, se reanuda desde el cursor. */
async function avanzarTrabajo(env: Env, id: number) {
  const t = await env.DB.prepare('SELECT * FROM trabajos WHERE id=?').bind(id).first<Record<string, any>>();
  if (!t) throw new HttpError(404, 'No existe');
  if (t.estado === 'terminado') return json({ estado: 'terminado', cursor: t.cursor });
  const ids: number[] = JSON.parse(t.ids);
  const lote = ids.slice(t.cursor, t.cursor + 5);
  const logArr: string[] = t.log ? JSON.parse(t.log) : [];
  let ok = 0, fallos = 0;
  for (const estId of lote) {
    let intento = 0;
    while (true) {
      try {
        const r = await autowebEst(env, estId);
        if ('error' in r && r.error && !('propuestas' in r)) {
          fallos++;
          logArr.push(`${estId}: ${r.error}`);
        } else {
          // Guarda las propuestas como borrador de auditoría sin pisar respuestas manuales.
          const aud = await env.DB.prepare("SELECT respuestas FROM auditorias WHERE establecimiento_id=? ORDER BY id DESC LIMIT 1").bind(estId).first<{ respuestas: string }>();
          const previas: Respuestas = aud ? JSON.parse(aud.respuestas) : {};
          const combinadas: Respuestas = { ...(r as AutoWeb).propuestas };
          for (const [k, v] of Object.entries(previas)) if (v.v !== 'nd' && !v.auto) combinadas[k] = v;
          await guardarAuditoria(env, 'automatizacion', estId, { respuestas: combinadas, auto_web: r });
          const sug = (r as AutoWeb).sugerencias || {};
          await env.DB.prepare("UPDATE establecimientos SET facebook_url=COALESCE(facebook_url,?), instagram_url=COALESCE(instagram_url,?), telefono=COALESCE(telefono,?) WHERE id=?").bind(sug.facebook_url ?? null, sug.instagram_url ?? null, sug.telefono ?? null, estId).run();
          if ((r as AutoWeb).error) logArr.push(`${estId}: ${(r as AutoWeb).error}`);
          ok++;
        }
        break;
      } catch (err) {
        if (++intento >= 2) {
          fallos++;
          logArr.push(`${estId}: ${String((err as Error).message || err)}`);
          break;
        }
      }
    }
  }
  const cursor = t.cursor + lote.length;
  const estado = cursor >= ids.length ? 'terminado' : 'en_curso';
  await env.DB.prepare("UPDATE trabajos SET cursor=?, ok=ok+?, fallos=fallos+?, estado=?, log=?, updated_at=datetime('now') WHERE id=?").bind(cursor, ok, fallos, estado, JSON.stringify(logArr.slice(-50)), id).run();
  return json({ estado, cursor, total: ids.length, ok: t.ok + ok, fallos: t.fallos + fallos });
}

async function textosEst(env: Env, id: number) {
  const e = await env.DB.prepare('SELECT * FROM establecimientos WHERE id=?').bind(id).first<Record<string, any>>();
  const a = await env.DB.prepare('SELECT respuestas FROM auditorias WHERE establecimiento_id=? ORDER BY id DESC LIMIT 1').bind(id).first<{ respuestas: string }>();
  if (!e || !a) throw new HttpError(404, 'Primero hay que auditar el establecimiento');
  const resp = JSON.parse(a.respuestas) as Respuestas;
  const res = calcularScore(resp);
  const rec = recomendar(resp, res, e.tipo, await getConfig<Precios>(env, 'precios'), e.nombre_comercial, e.localidad || '');
  return json({ diagnostico: diagnostico(e as any, res, rec), borradores: borradores(e as any, res, rec), autorizado: AUT_VALIDAS.has(e.autorizacion_contacto) });
}

// ---------------------------------------------------------------------------
// Importación y duplicados
type FilaImport = Record<string, unknown>;
async function importar(env: Env, usuario: string, b: { lote_id?: number; lote?: { nombre: string; origen: string; autorizacion: string }; filas: FilaImport[]; ultimo?: boolean }) {
  if (!Array.isArray(b.filas) || b.filas.length > 500) throw new HttpError(400, 'Envía entre 1 y 500 filas por petición');
  let loteId = b.lote_id;
  if (!loteId) {
    if (!b.lote?.nombre || !b.lote?.origen || !b.lote?.autorizacion) throw new HttpError(400, 'Indica nombre, origen y alcance de la autorización del lote');
    const r = await env.DB.prepare('INSERT INTO lotes (nombre, origen, autorizacion) VALUES (?,?,?) RETURNING id').bind(txt(b.lote.nombre, 200), txt(b.lote.origen, 30), txt(b.lote.autorizacion, 1000)).first<{ id: number }>();
    loteId = r!.id;
    await log(env, usuario, 'lote', loteId, 'crear', b.lote);
  }
  const lote = await env.DB.prepare('SELECT * FROM lotes WHERE id=?').bind(loteId).first<Record<string, any>>();
  if (!lote) throw new HttpError(404, 'Lote no encontrado');
  // Los registros de una base de terceros entran SIEMPRE sin autorización de contacto.
  const autDefecto = lote.origen === 'inbound' ? 'solicitud_entrante' : lote.origen === 'bbdd_autorizada' ? 'no_autorizado' : 'sin_evaluar';
  const existentes = new Map<string, number>();
  const claves = b.filas.map((f) => claveDedup(nombrePropio(String(f.nombre_comercial || '')), nombrePropio(String(f.localidad || ''))));
  for (let i = 0; i < claves.length; i += 90) {
    const parte = claves.slice(i, i + 90);
    const r = await env.DB.prepare(`SELECT id, clave_dedup FROM establecimientos WHERE deleted_at IS NULL AND clave_dedup IN (${parte.map(() => '?').join(',')})`).bind(...parte).all<{ id: number; clave_dedup: string }>();
    for (const x of r.results) existentes.set(x.clave_dedup, x.id);
  }
  let n = (await env.DB.prepare('SELECT COALESCE(MAX(id),0) n FROM establecimientos').first<{ n: number }>())!.n;
  let insertadas = 0, duplicadas = 0;
  const errores: string[] = [];
  const stmts: D1PreparedStatement[] = [];
  const vistas = new Set<string>();
  b.filas.forEach((f, i) => {
    const nombre = nombrePropio(txt(f.nombre_comercial, 200) || '');
    if (!nombre) {
      errores.push(`Fila ${i + 1}: sin nombre comercial`);
      return;
    }
    const localidad = nombrePropio(txt(f.localidad, 120) || '');
    const clave = claves[i];
    if (existentes.has(clave) || vistas.has(clave)) {
      duplicadas++;
      return;
    }
    vistas.add(clave);
    const prov = normalizarProvincia(txt(f.provincia, 80));
    const razon = txt(f.razon_social, 200);
    n++;
    stmts.push(
      env.DB.prepare(
        `INSERT INTO establecimientos (codigo, nombre_comercial, razon_social, entidad, grupo_clave, tipo, pais, provincia, localidad, cp, direccion, web_url, telefono, email, fuente, lote_id, ref_origen, autorizacion_contacto, clave_dedup, verificacion)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pendiente')`,
      ).bind(
        'AG-' + String(n).padStart(6, '0'), nombre, razon ? nombrePropio(razon) : null, txt(f.entidad, 20) || 'establecimiento', claveTexto(razon) || null,
        TIPOS.includes(String(f.tipo)) ? f.tipo : inferirTipo(String(f.tipo_origen || f.tipo || '')), normalizarPais(txt(f.pais, 60)), prov.nombre || null, localidad || null,
        txt(f.cp, 10), txt(f.direccion, 200), txt(f.web_url, 300), txt(f.telefono, 30), txt(f.email, 120),
        `${lote.nombre} (${lote.origen}) · importado ${hoy()}`, loteId, txt(f.ref_origen, 80), autDefecto, clave,
      ),
    );
    insertadas++;
  });
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  await env.DB.prepare('UPDATE lotes SET filas=filas+?, insertadas=insertadas+?, duplicadas=duplicadas+? WHERE id=?').bind(b.filas.length, insertadas, duplicadas, loteId).run();
  await recalcularFiltro(env, 'lote_id=?', [loteId]);
  if (b.ultimo) {
    // Sucursales: misma razón social en varias localidades.
    await env.DB.prepare(
      `UPDATE establecimientos SET entidad='sucursal' WHERE lote_id=? AND entidad='establecimiento' AND grupo_clave IS NOT NULL
       AND grupo_clave IN (SELECT grupo_clave FROM establecimientos WHERE deleted_at IS NULL AND grupo_clave IS NOT NULL GROUP BY grupo_clave HAVING COUNT(*)>1)`,
    ).bind(loteId).run();
    await log(env, usuario, 'lote', loteId, 'importación terminada', null);
  }
  return json({ lote_id: loteId, insertadas, duplicadas, errores });
}

async function duplicados(env: Env) {
  // Coincidencias dudosas: mismo teléfono o dominio, o nombre muy parecido en la misma localidad.
  const rows = (await env.DB.prepare('SELECT id, codigo, nombre_comercial, localidad, provincia, telefono, web_url FROM establecimientos WHERE deleted_at IS NULL AND duplicado_de IS NULL').all<any>()).results;
  const grupos: { motivo: string; ids: any[] }[] = [];
  const por = (f: (r: any) => string, motivo: string) => {
    const m = new Map<string, any[]>();
    for (const r of rows) {
      const k = f(r);
      if (k) m.set(k, [...(m.get(k) || []), r]);
    }
    for (const [, v] of m) if (v.length > 1) grupos.push({ motivo, ids: v });
  };
  por((r) => (soloDigitos(r.telefono).length >= 9 ? soloDigitos(r.telefono) : ''), 'Mismo teléfono');
  por((r) => dominio(r.web_url), 'Misma web');
  const porLoc = new Map<string, any[]>();
  for (const r of rows) {
    const k = claveTexto(r.localidad);
    porLoc.set(k, [...(porLoc.get(k) || []), r]);
  }
  for (const [, v] of porLoc) {
    if (v.length > 400) continue;
    for (let i = 0; i < v.length; i++)
      for (let j = i + 1; j < v.length; j++) {
        const s = similitud(claveTexto(v[i].nombre_comercial), claveTexto(v[j].nombre_comercial));
        if (s >= 0.82) grupos.push({ motivo: `Nombre parecido (${Math.round(s * 100)} %) en la misma localidad`, ids: [v[i], v[j]] });
      }
  }
  return json(grupos.slice(0, 300));
}

// ---------------------------------------------------------------------------
async function crearContrato(env: Env, usuario: string, b: Record<string, unknown>) {
  const estId = num(b.establecimiento_id);
  if (!estId || !txt(b.inicio)) throw new HttpError(400, 'Establecimiento e inicio son obligatorios');
  const precios = await getConfig<Precios>(env, 'precios');
  const alta = txt(b.alta, 20) as keyof Precios['altas'] | null;
  const plan = txt(b.plan, 20) as keyof Precios['planes'] | null;
  // Importes por defecto = precios publicados. Un importe distinto (descuento) se guarda tal cual y queda registrado.
  const importeAlta = num(b.importe_alta) ?? (alta ? precios.altas[alta] ?? 0 : 0);
  const cuota = num(b.cuota) ?? (plan ? precios.planes[plan] ?? 0 : 0);
  const mant = num(b.mantenimiento) ?? (alta === 'catalogo' ? precios.mantenimiento.catalogo : alta === 'web' ? precios.mantenimiento.web : 0);
  const hip = await getConfig<any>(env, 'hipotesis');
  const horas = num(b.horas_estimadas) ?? (alta ? hip.horas_alta[alta] ?? null : null);
  const r = await env.DB.prepare('INSERT INTO contratos (establecimiento_id, alta, importe_alta, plan, cuota, mantenimiento, forma_pago, inicio, estado, horas_estimadas, notas) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id')
    .bind(estId, alta, importeAlta, plan, cuota, mant, txt(b.forma_pago, 20) || 'mensual', txt(b.inicio, 10), alta ? 'en_desarrollo' : 'activo', horas, txt(b.notas, 2000))
    .first<{ id: number }>();
  await env.DB.prepare("UPDATE establecimientos SET estado=?, updated_at=datetime('now') WHERE id=?").bind(alta ? 'en_desarrollo' : 'cliente_activo', estId).run();
  await log(env, usuario, 'contrato', r!.id, 'crear', { estId, alta, importeAlta, plan, cuota, mant });
  return json({ id: r!.id });
}

// ---------------------------------------------------------------------------
// Dashboard
async function dashboard(env: Env, url: URL) {
  const { where, vals } = filtros(url, 'e');
  const W = where.join(' AND ');
  const desde = url.searchParams.get('desde') || '2000-01-01';
  const hasta = url.searchParams.get('hasta') || '2999-12-31';
  const q1 = <T>(sql: string, ...v: unknown[]) => env.DB.prepare(sql).bind(...vals, ...v).first<T>();
  const qa = (sql: string, ...v: unknown[]) => env.DB.prepare(sql).bind(...vals, ...v).all<any>().then((r) => r.results);

  const base = await q1<any>(
    `SELECT COUNT(*) identificados,
      SUM(fecha_auditoria IS NOT NULL) auditados,
      SUM(segmentos LIKE '%"C"%') sin_web, SUM(segmentos LIKE '%"D"%') web_obsoleta, SUM(segmentos LIKE '%"E"%') sin_catalogo,
      SUM(segmentos LIKE '%"A"%') sin_google, SUM(segmentos LIKE '%"B"%') google_mejorable, SUM(segmentos LIKE '%"F"%') marketing,
      SUM(verificacion='dudoso') dudosos, SUM(verificacion='pendiente') sin_verificar,
      SUM(oportunidad IN ('muy_alta','alta') AND fecha_auditoria IS NOT NULL) oportunidades,
      SUM(CASE WHEN fecha_auditoria IS NOT NULL AND confianza<>'baja' THEN ticket_inicial ELSE 0 END) ticket_pot,
      SUM(CASE WHEN fecha_auditoria IS NOT NULL AND confianza<>'baja' THEN mrr_potencial ELSE 0 END) mrr_pot
     FROM establecimientos e WHERE ${W}`,
  );
  const distribucion = await qa(
    `SELECT CASE WHEN score_definitivo=0 THEN 'provisional' WHEN score<=30 THEN '0-30' WHEN score<=50 THEN '31-50' WHEN score<=75 THEN '51-75' ELSE '76-100' END rango, COUNT(*) n
     FROM establecimientos e WHERE ${W} AND fecha_auditoria IS NOT NULL GROUP BY rango`,
  );
  const porProvincia = await qa(
    `SELECT COALESCE(provincia,'Sin provincia') provincia, COUNT(*) total, SUM(oportunidad IN ('muy_alta','alta') AND fecha_auditoria IS NOT NULL) oportunidades, SUM(fecha_auditoria IS NOT NULL) auditados
     FROM establecimientos e WHERE ${W} GROUP BY provincia ORDER BY oportunidades DESC, total DESC`,
  );
  const regiones = new Map<string, { region: string; total: number; oportunidades: number; auditados: number }>();
  for (const p of porProvincia) {
    const r = ccaaDe(p.provincia);
    const x = regiones.get(r) || { region: r, total: 0, oportunidades: 0, auditados: 0 };
    x.total += p.total;
    x.oportunidades += p.oportunidades || 0;
    x.auditados += p.auditados || 0;
    regiones.set(r, x);
  }
  const servRows = await qa(`SELECT servicio_recomendado s FROM establecimientos e WHERE ${W} AND fecha_auditoria IS NOT NULL AND servicio_recomendado IS NOT NULL`);
  const porServicio: Record<string, number> = {};
  for (const r of servRows) {
    try {
      const s = JSON.parse(r.s);
      for (const x of [...(s.altas || []), ...(s.cuotas || [])]) porServicio[x] = (porServicio[x] || 0) + 1;
    } catch {
      /* */
    }
  }
  const porEstado = await qa(`SELECT estado, COUNT(*) n FROM establecimientos e WHERE ${W} GROUP BY estado`);
  const contactos = await q1<any>(
    `SELECT COUNT(*) acciones, COUNT(DISTINCT a.establecimiento_id) establecimientos FROM actividades a JOIN establecimientos e ON e.id=a.establecimiento_id
     WHERE ${W} AND a.cuenta_contacto=1 AND date(a.fecha) BETWEEN ? AND ?`, desde, hasta,
  );
  const leads = await q1<any>(`SELECT COUNT(*) n FROM establecimientos e WHERE ${W} AND estado IN (${[...LEADS].map((s) => `'${s}'`).join(',')})`);
  const contratos = await q1<any>(
    `SELECT COUNT(DISTINCT k.establecimiento_id) clientes, COALESCE(SUM(k.importe_alta),0) facturacion_inicial FROM contratos k JOIN establecimientos e ON e.id=k.establecimiento_id
     WHERE ${W} AND k.inicio BETWEEN ? AND ?`, desde, hasta,
  );
  const mrr = await q1<any>(
    `SELECT COALESCE(SUM(k.cuota+k.mantenimiento),0) mrr, COUNT(DISTINCT k.establecimiento_id) activos FROM contratos k JOIN establecimientos e ON e.id=k.establecimiento_id
     WHERE ${W} AND k.estado<>'baja' AND k.inicio<=? AND (k.fin IS NULL OR k.fin>?)`, hasta, hasta,
  );
  const gastos = await env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN categoria='publicidad' THEN importe END),0) publicidad, COALESCE(SUM(CASE WHEN categoria IN ('publicidad','captacion') THEN importe END),0) captacion, COALESCE(SUM(importe),0) total
     FROM gastos WHERE fecha BETWEEN ? AND ?`,
  ).bind(desde, hasta).first<any>();
  // Ingresos devengados en el periodo: altas + cuotas de cada mes activo dentro del periodo.
  const ks = await qa(`SELECT k.* FROM contratos k JOIN establecimientos e ON e.id=k.establecimiento_id WHERE ${W}`);
  let ingresos = 0;
  const finPeriodo = hasta > hoy() ? hoy() : hasta;
  for (const k of ks) {
    if (k.inicio >= desde && k.inicio <= hasta) ingresos += k.importe_alta || 0;
    const ini = k.inicio > desde ? k.inicio : desde;
    const fin = k.fin && k.fin < finPeriodo ? k.fin : finPeriodo;
    if (fin < ini) continue;
    const meses = (Number(fin.slice(0, 4)) - Number(ini.slice(0, 4))) * 12 + (Number(fin.slice(5, 7)) - Number(ini.slice(5, 7))) + 1;
    ingresos += Math.max(0, meses) * ((k.cuota || 0) + (k.mantenimiento || 0));
  }
  const proximas = await qa(
    `SELECT e.id, e.codigo, e.nombre_comercial, e.localidad, e.estado, e.proxima_accion, e.proxima_accion_fecha FROM establecimientos e
     WHERE ${W} AND e.proxima_accion IS NOT NULL AND e.estado NOT IN ('no_contactar','no_interesado') ORDER BY e.proxima_accion_fecha IS NULL, e.proxima_accion_fecha LIMIT 12`,
  );
  const clientesNuevos = contratos?.clientes || 0;
  const contactados = contactos?.establecimientos || 0;
  return json({
    filtros: Object.fromEntries(url.searchParams),
    base: { ...Object.fromEntries(Object.entries(base || {}).map(([k, v]) => [k, v ?? 0])), pct_auditados: base?.identificados ? Math.round((base.auditados / base.identificados) * 1000) / 10 : 0 },
    distribucion,
    porProvincia: porProvincia.slice(0, 25),
    porRegion: [...regiones.values()].sort((a, b) => b.oportunidades - a.oportunidades || b.total - a.total),
    porServicio,
    porEstado,
    paises: (await env.DB.prepare('SELECT DISTINCT pais FROM establecimientos WHERE deleted_at IS NULL ORDER BY pais').all<{ pais: string }>()).results.map((x) => x.pais),
    comercial: {
      contactos: contactos?.acciones || 0,
      contactados,
      leads: leads?.n || 0,
      clientes: clientesNuevos,
      conversion: contactados ? Math.round((clientesNuevos / contactados) * 1000) / 10 : null,
      facturacion_inicial: contratos?.facturacion_inicial || 0,
      mrr: mrr?.mrr || 0,
      clientes_activos: mrr?.activos || 0,
      inversion_publicitaria: gastos?.publicidad || 0,
      gasto_captacion: gastos?.captacion || 0,
      gasto_total: gastos?.total || 0,
      cac: clientesNuevos ? Math.round(((gastos?.captacion || 0) / clientesNuevos) * 100) / 100 : null,
      cpl: leads?.n ? Math.round(((gastos?.publicidad || 0) / leads.n) * 100) / 100 : null,
      ingresos_periodo: ingresos,
      rentabilidad: ingresos - (gastos?.total || 0),
    },
    proximas,
    notas: [
      'Los gastos no se filtran por provincia, segmento ni estado: siempre son los del periodo.',
      'Ingresos del periodo = altas firmadas en el periodo + cuotas de cada mes activo (hasta hoy).',
      'Ticket y MRR potenciales solo cuentan auditorías con confianza media o alta.',
    ],
  });
}

// ---------------------------------------------------------------------------
// Finanzas: datos reales (contratos, gastos) frente a hipótesis (config)
async function finanzas(env: Env) {
  const precios = await getConfig<Precios>(env, 'precios');
  const h = await getConfig<any>(env, 'hipotesis');
  const ks = (await env.DB.prepare('SELECT * FROM contratos').all<any>()).results;
  const gastos = (await env.DB.prepare("SELECT categoria, SUM(importe) total, MIN(fecha) desde FROM gastos GROUP BY categoria").all<any>()).results;
  const activos = ks.filter((k) => k.estado !== 'baja');
  const mrr = activos.reduce((s, k) => s + k.cuota + k.mantenimiento, 0);
  const conAlta = ks.filter((k) => k.importe_alta > 0);
  const facturacionInicial = conAlta.reduce((s, k) => s + k.importe_alta, 0);
  const captacion = gastos.filter((g) => g.categoria === 'publicidad' || g.categoria === 'captacion').reduce((s, g) => s + g.total, 0);
  const publicidad = gastos.find((g) => g.categoria === 'publicidad')?.total || 0;
  const leads = (await env.DB.prepare(`SELECT COUNT(*) n FROM establecimientos WHERE deleted_at IS NULL AND estado IN (${[...LEADS].map((s) => `'${s}'`).join(',')})`).first<any>())?.n || 0;
  const clientes = new Set(ks.map((k) => k.establecimiento_id)).size;
  const bajas = ks.filter((k) => k.estado === 'baja').length;
  const horasReales = ks.filter((k) => k.horas_reales != null);

  const costeHora = h.cm_externa ? h.coste_hora_cm : h.coste_hora_propio;
  const servicios = [
    ...Object.entries(precios.altas).map(([id, precio]) => ({ id, tipo: 'alta', precio, horas: h.horas_alta[id] })),
    ...Object.entries(precios.planes).map(([id, precio]) => ({ id, tipo: 'cuota', precio, horas: h.horas_mes[id] })),
    { id: 'mant_web', tipo: 'cuota', precio: precios.mantenimiento.web, horas: h.horas_mes.mantenimiento_web },
    { id: 'mant_catalogo', tipo: 'cuota', precio: precios.mantenimiento.catalogo, horas: h.horas_mes.mantenimiento_catalogo },
  ].map((s) => ({ ...s, euros_hora: s.horas ? Math.round((s.precio / s.horas) * 10) / 10 : null, margen: Math.round((s.precio - (s.horas || 0) * costeHora) * 100) / 100 }));

  const mrrMedioReal = activos.length ? mrr / new Set(activos.map((k) => k.establecimiento_id)).size : null;
  // Mezcla hipotética si aún no hay clientes: 70 % Visible + 30 % Activo, la mitad con mantenimiento de catálogo (Fase 2, conservador).
  const mrrMedioHip = 0.7 * precios.planes.visible + 0.3 * precios.planes.activo + 0.5 * precios.mantenimiento.catalogo;
  const mrrMedio = mrrMedioReal ?? mrrMedioHip;
  const horasMesMedio = 0.7 * h.horas_mes.visible + 0.3 * h.horas_mes.activo + 0.5 * h.horas_mes.mantenimiento_catalogo;
  const margenMesCliente = mrrMedio - horasMesMedio * costeHora;
  const ltv = h.churn_mensual > 0 ? Math.round((margenMesCliente / h.churn_mensual) * 100) / 100 : null;
  const fijos = h.cuota_autonomo + h.infra_mes + h.herramientas_mes;
  const puntoEquilibrio = margenMesCliente > 0 ? Math.ceil(fijos / margenMesCliente) : null;
  const ticketMedioHip = (precios.altas.local + precios.altas.catalogo) / 2;
  const escenarios = [
    { nombre: 'Conservador', nuevos_mes: 1 },
    { nombre: 'Base', nuevos_mes: 2 },
    { nombre: 'Optimista', nuevos_mes: 4 },
  ].map((e) => {
    let c = clientes - bajas;
    const filas = [];
    for (let mes = 1; mes <= 12; mes++) {
      c = c * (1 - h.churn_mensual) + e.nuevos_mes;
      if ([3, 6, 12].includes(mes))
        filas.push({ mes, clientes: Math.round(c * 10) / 10, mrr: Math.round(c * mrrMedio), beneficio_mes: Math.round(c * margenMesCliente - fijos - h.presupuesto_ads_mes) });
    }
    return { ...e, altas_12m: Math.round(e.nuevos_mes * 12 * ticketMedioHip), filas };
  });

  return json({
    real: {
      clientes,
      contratos_activos: activos.length,
      bajas,
      facturacion_inicial: facturacionInicial,
      mrr,
      arr: mrr * 12,
      ticket_medio: conAlta.length ? Math.round((facturacionInicial / conAlta.length) * 100) / 100 : null,
      gasto_publicidad: publicidad,
      gasto_captacion: captacion,
      gastos_por_categoria: gastos,
      leads,
      cac: clientes ? Math.round((captacion / clientes) * 100) / 100 : null,
      cpl: leads ? Math.round((publicidad / leads) * 100) / 100 : null,
      horas: {
        contratos_con_horas: horasReales.length,
        estimadas: horasReales.reduce((s, k) => s + (k.horas_estimadas || 0), 0),
        reales: horasReales.reduce((s, k) => s + (k.horas_reales || 0), 0),
      },
    },
    hipotesis: {
      ...h,
      coste_hora_aplicado: costeHora,
      mrr_medio: Math.round(mrrMedio * 100) / 100,
      mrr_medio_origen: mrrMedioReal != null ? 'real' : 'hipótesis (70 % Visible, 30 % Activo, 50 % con mantenimiento de catálogo)',
      margen_mes_cliente: Math.round(margenMesCliente * 100) / 100,
      ltv,
      costes_fijos_mes: fijos,
      punto_equilibrio_clientes: puntoEquilibrio,
    },
    servicios,
    escenarios,
    notas: [
      'Todo lo de «hipótesis» sale de Configuración y de la Fase 2: se sustituye por datos reales en cuanto los haya.',
      'Coste/hora 0 € significa que tu tiempo no se imputa como coste; la columna €/hora muestra lo que rinde cada servicio.',
      'La cuota de autónomo es una estimación: confirmarla con la gestoría.',
    ],
  });
}

// ---------------------------------------------------------------------------
async function exportar(env: Env, url: URL, usuario: string) {
  const tabla = url.searchParams.get('tabla') || 'establecimientos';
  const formato = url.searchParams.get('formato') || 'csv';
  const permitidas = ['establecimientos', 'auditorias', 'actividades', 'campanas', 'gastos', 'contratos', 'lotes', 'config', 'registro'];
  await log(env, usuario, 'exportacion', null, `${tabla}.${formato}`, null);
  if (tabla === 'todo') {
    const out: Record<string, unknown[]> = {};
    for (const t of permitidas) out[t] = (await env.DB.prepare(t === 'config' ? "SELECT * FROM config WHERE clave<>'auth_hash'" : `SELECT * FROM ${t}`).all()).results;
    return new Response(JSON.stringify({ exportado: new Date().toISOString(), ...out }), {
      headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="agrogrow-intelligence-${hoy()}.json"` },
    });
  }
  if (!permitidas.includes(tabla)) throw new HttpError(400, 'Tabla no válida');
  let rows: any[];
  if (tabla === 'establecimientos') {
    const { where, vals } = filtros(url);
    rows = (await env.DB.prepare(`SELECT * FROM establecimientos WHERE ${where.join(' AND ')} ORDER BY id`).bind(...vals).all()).results;
  } else rows = (await env.DB.prepare(tabla === 'config' ? "SELECT * FROM config WHERE clave<>'auth_hash'" : `SELECT * FROM ${tabla}`).all()).results;
  if (formato === 'json') return new Response(JSON.stringify(rows), { headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${tabla}-${hoy()}.json"` } });
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const esc = (v: unknown) => {
    if (v == null) return '';
    let s = String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s; // evita inyección de fórmulas en Excel
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\r\n');
  return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${tabla}-${hoy()}.csv"` } });
}
