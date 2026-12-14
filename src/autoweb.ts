/**
 * Revisión automática y respetuosa de la web pública de un establecimiento.
 * - Una petición a la portada (más robots.txt y la versión http para comprobar la redirección).
 * - Respeta robots.txt (si prohíbe «/» a todos los agentes, no se analiza).
 * - Solo propone valores: cada indicador queda marcado como automático para revisión humana.
 * - Opcional: PageSpeed Insights (API oficial de Google) si hay PSI_API_KEY.
 */
import type { Respuestas } from './scoring';

const UA = 'AgroGrowIntelligence/0.1 (auditoria digital de presencia publica)';
const PLATAFORMAS_TERCEROS = /(business\.site|wixsite\.com|blogspot\.|wordpress\.com|webnode\.|jimdo|site123|facebook\.com|instagram\.com|google\.com|paginasamarillas|negocio\.site|godaddysites\.com)/i;

export type AutoWeb = {
  url: string;
  urlFinal?: string;
  ok: boolean;
  estado?: number;
  ms?: number;
  error?: string;
  robotsBloquea?: boolean;
  detectado: Record<string, unknown>;
  propuestas: Respuestas;
  sugerencias: { facebook_url?: string; instagram_url?: string; telefono?: string };
  fecha: string;
};

export function urlSegura(u: string): URL | null {
  try {
    const url = new URL(/^https?:\/\//i.test(u) ? u.trim() : 'https://' + u.trim());
    if (!/^https?:$/.test(url.protocol)) return null;
    const h = url.hostname;
    if (!h.includes('.') || /^(localhost|.*\.local|.*\.internal)$/i.test(h)) return null;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':')) return null; // sin IPs directas
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

async function fetchTimeout(url: string, init: RequestInit = {}, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: 'text/html,*/*', ...(init.headers || {}) } });
  } finally {
    clearTimeout(t);
  }
}

async function leerLimitado(res: Response, max = 1_500_000) {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const dec = new TextDecoder();
  let out = '';
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    out += dec.decode(value, { stream: true });
    if (total > max) {
      await reader.cancel();
      break;
    }
  }
  return out;
}

function robotsProhibeTodo(txt: string) {
  // Busca el grupo User-agent: * y un Disallow: / exacto.
  const lineas = txt.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim());
  let enGrupo = false;
  for (const l of lineas) {
    const [k, ...r] = l.split(':');
    const v = r.join(':').trim();
    if (/^user-agent$/i.test(k)) enGrupo = v === '*';
    else if (enGrupo && /^disallow$/i.test(k) && v === '/') return true;
  }
  return false;
}

export async function revisarWeb(urlTexto: string, psiKey?: string): Promise<AutoWeb> {
  const fecha = new Date().toISOString().slice(0, 10);
  const base: AutoWeb = { url: urlTexto, ok: false, detectado: {}, propuestas: {}, sugerencias: {}, fecha };
  const url = urlSegura(urlTexto);
  if (!url) return { ...base, error: 'URL no válida o no pública' };
  const ev = (txt: string) => `Auto ${fecha}: ${txt}`;
  const P = base.propuestas;

  // robots.txt
  try {
    const r = await fetchTimeout(`${url.protocol}//${url.host}/robots.txt`, {}, 5000);
    if (r.ok && robotsProhibeTodo(await leerLimitado(r, 100_000))) {
      return { ...base, robotsBloquea: true, error: 'robots.txt no permite el análisis automático: revisar a mano' };
    }
  } catch {
    /* sin robots.txt: se continúa */
  }

  let res: Response;
  const t0 = Date.now();
  try {
    res = await fetchTimeout(url.toString(), { redirect: 'follow' });
  } catch (e) {
    // Si https falla, probar http (webs antiguas sin certificado).
    try {
      const alt = new URL(url.toString());
      alt.protocol = 'http:';
      res = await fetchTimeout(alt.toString(), { redirect: 'follow' });
    } catch {
      P.W1 = { v: 'nd', ev: ev('la URL no responde; comprobar a mano antes de marcar «no»'), url: url.toString(), f: fecha, auto: true };
      return { ...base, error: 'No responde: ' + String((e as Error).message || e) };
    }
  }
  const ms = Date.now() - t0;
  const html = await leerLimitado(res);
  const final = res.url || url.toString();
  const hostFinal = new URL(final).hostname;
  const d: Record<string, unknown> = { estado: res.status, ms, urlFinal: final };
  if (!res.ok) {
    P.W1 = { v: 'nd', ev: ev(`responde ${res.status}; revisar a mano`), url: final, f: fecha, auto: true };
    return { ...base, ok: false, estado: res.status, ms, urlFinal: final, detectado: d };
  }

  // W1 web propia
  const terceros = PLATAFORMAS_TERCEROS.test(hostFinal);
  P.W1 = { v: terceros ? 'parcial' : 'si', ev: ev(terceros ? `página en plataforma de terceros (${hostFinal})` : `web propia responde (${hostFinal})`), url: final, f: fecha, auto: true };

  // W6 HTTPS
  const httpsFinal = final.startsWith('https:');
  let redirige = false;
  if (httpsFinal) {
    try {
      const h = new URL(final);
      h.protocol = 'http:';
      const r = await fetchTimeout(h.toString(), { redirect: 'manual' }, 5000);
      redirige = r.status >= 300 && r.status < 400 && (r.headers.get('Location') || '').startsWith('https:');
    } catch {
      /* sin respuesta en http: se considera que no hay versión insegura */
      redirige = true;
    }
  }
  P.W6 = { v: httpsFinal ? (redirige ? 'si' : 'parcial') : 'no', ev: ev(httpsFinal ? (redirige ? 'HTTPS y redirección desde http' : 'HTTPS sin redirección desde http') : 'sin HTTPS'), url: final, f: fecha, auto: true };

  // W3 móvil
  const viewport = /<meta[^>]+name=["']?viewport["']?[^>]*width=device-width/i.test(html);
  d.viewport = viewport;
  P.W3 = { v: viewport ? 'si' : 'no', ev: ev(viewport ? 'etiqueta viewport presente (confirmar vista en 390 px)' : 'sin etiqueta viewport'), url: final, f: fecha, auto: true };

  // W2 actualización: año de © más reciente
  const anios = [...html.matchAll(/(?:©|&copy;|&#169;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map((m) => Number(m[1])).filter((y) => y > 1995 && y <= new Date().getFullYear() + 1);
  const anio = anios.length ? Math.max(...anios) : null;
  d.anioCopyright = anio;
  const generador = html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i)?.[1];
  if (generador) d.generador = generador;
  if (anio) {
    const edad = new Date().getFullYear() - anio;
    P.W2 = { v: edad <= 1 ? 'si' : edad <= 4 ? 'parcial' : 'no', ev: ev(`© ${anio} (revisar diseño a mano)`), url: final, f: fecha, auto: true };
  }

  // Enlaces
  const hrefs = [...html.matchAll(/href=["']([^"'#]+)["']/gi)].map((m) => m[1]);
  const wa = hrefs.some((h) => /wa\.me\/|api\.whatsapp\.com|whatsapp:\/\//i.test(h));
  const tel = hrefs.find((h) => /^tel:/i.test(h));
  const fb = hrefs.find((h) => /facebook\.com\/(?!sharer|share|dialog|plugins|tr\b)[^/?]+/i.test(h));
  const ig = hrefs.find((h) => /instagram\.com\/(?!p\/|explore)[^/?]+/i.test(h));
  const mencionaWa = /whatsapp/i.test(html);
  P.K1 = wa
    ? { v: 'si', ev: ev('enlace de WhatsApp en la web'), url: final, f: fecha, auto: true }
    : mencionaWa
      ? { v: 'parcial', ev: ev('menciona WhatsApp sin enlace directo'), url: final, f: fecha, auto: true }
      : { v: 'nd', ev: ev('sin WhatsApp en la web; revisar ficha y redes antes de marcar «no»'), url: final, f: fecha, auto: true };
  if (tel) {
    P.K2 = { v: 'si', ev: ev('teléfono pulsable (tel:)'), url: final, f: fecha, auto: true };
    base.sugerencias.telefono = decodeURIComponent(tel.replace(/^tel:/i, '')).trim();
  }
  const formulario = /<form[\s\S]{0,4000}?(<textarea|type=["']?email)/i.test(html);
  P.K3 = { v: formulario ? 'si' : 'nd', ev: ev(formulario ? 'formulario con campo de mensaje o email' : 'sin formulario en portada; puede estar en «Contacto»'), url: final, f: fecha, auto: true };
  if (fb) base.sugerencias.facebook_url = fb.split('?')[0];
  if (ig) base.sugerencias.instagram_url = ig.split('?')[0];
  if (fb || ig) P.R1 = { v: fb && ig ? 'si' : 'parcial', ev: ev(`enlaces a ${[fb && 'Facebook', ig && 'Instagram'].filter(Boolean).join(' y ')}`), url: final, f: fecha, auto: true };

  // Catálogo: enlaces que parecen secciones o fichas de producto
  const internos = hrefs.filter((h) => !/^(mailto|tel|javascript):/i.test(h) && (!/^https?:/i.test(h) || h.includes(hostFinal)));
  const seccionCat = internos.filter((h) => /\/(productos?|catalogo|cat[aá]logo|tienda|shop|piensos?|alimentaci[oó]n|categor(y|ia)|product-category)(\/|$|\?)/i.test(h));
  const fichas = new Set(internos.filter((h) => /\/(producto|product|p)\/[^/]+/i.test(h)));
  d.enlacesCatalogo = seccionCat.length;
  d.fichasProducto = fichas.size;
  if (seccionCat.length || fichas.size) {
    P.C1 = { v: fichas.size >= 5 || seccionCat.length >= 3 ? 'si' : 'parcial', ev: ev(`${seccionCat.length} enlaces a catálogo, ${fichas.size} fichas detectadas (confirmar a mano)`), url: final, f: fecha, auto: true };
    if (fichas.size >= 5) P.C3 = { v: 'si', ev: ev(`${fichas.size} fichas de producto enlazadas`), url: final, f: fecha, auto: true };
  } else if (/\.pdf/i.test(hrefs.join(' ')) && /cat[aá]logo/i.test(html)) {
    P.C1 = { v: 'parcial', ev: ev('catálogo en PDF'), url: final, f: fecha, auto: true };
  }
  if (/oferta|promoci[oó]n|descuento/i.test(html)) d.mencionaPromociones = true;

  // W4 rendimiento (solo con PageSpeed Insights; el tiempo de respuesta es orientativo)
  if (psiKey) {
    try {
      const api = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(final)}&strategy=mobile&category=performance&key=${psiKey}`;
      const r = await fetchTimeout(api, {}, 60000);
      if (r.ok) {
        const j = (await r.json()) as { lighthouseResult?: { categories?: { performance?: { score?: number } } } };
        const s = j.lighthouseResult?.categories?.performance?.score;
        if (typeof s === 'number') {
          const n = Math.round(s * 100);
          d.pagespeedMovil = n;
          P.W4 = { v: n >= 80 ? 'si' : n >= 50 ? 'parcial' : 'no', ev: ev(`PageSpeed móvil ${n}`), url: final, f: fecha, auto: true };
        }
      } else d.pagespeedError = r.status;
    } catch (e) {
      d.pagespeedError = String((e as Error).message || e);
    }
  }

  return { ...base, ok: true, estado: res.status, ms, urlFinal: final, detectado: d };
}
