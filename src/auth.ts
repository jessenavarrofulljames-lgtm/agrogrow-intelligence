/** Autenticación de un solo usuario: contraseña con PBKDF2 (secreto) + cookie de sesión firmada con HMAC. */

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  APP_USER?: string;
  APP_PASSWORD_HASH?: string; // pbkdf2$<iter>$<salt b64>$<hash b64>  (scripts/hash-password.mjs)
  SESSION_SECRET?: string;
  PSI_API_KEY?: string;
  ENTORNO?: string;
}

const enc = new TextEncoder();
export const COOKIE = 'agi_s';
const DURACION_S = 12 * 60 * 60;

const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

function igualSeguro(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function verificarPassword(password: string, almacenado: string): Promise<boolean> {
  const [alg, iterS, saltS, hashS] = almacenado.split('$');
  if (alg !== 'pbkdf2' || !iterS || !saltS || !hashS) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltS), iterations: Number(iterS) },
    key,
    256,
  );
  return igualSeguro(new Uint8Array(bits), unb64(hashS));
}

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(data))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashPassword(password: string, iter = 100000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  return `pbkdf2$${iter}$${b64(salt)}$${b64(bits)}`;
}

export async function crearSesion(env: Env, usuario: string) {
  const payload = b64url(JSON.stringify({ u: usuario, exp: Math.floor(Date.now() / 1000) + DURACION_S }));
  const firma = await hmac(env.SESSION_SECRET!, payload);
  return `${COOKIE}=${payload}.${firma}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DURACION_S}`;
}

export const cerrarSesion = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export async function leerSesion(req: Request, env: Env): Promise<string | null> {
  if (!env.SESSION_SECRET) return null;
  const cookie = req.headers.get('Cookie') || '';
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  const [payload, firma] = m[1].split('.');
  if (!payload || !firma) return null;
  const esperada = await hmac(env.SESSION_SECRET, payload);
  if (!igualSeguro(enc.encode(esperada), enc.encode(firma))) return null;
  try {
    const p = JSON.parse(unb64url(payload));
    if (typeof p.exp !== 'number' || p.exp < Date.now() / 1000) return null;
    return String(p.u);
  } catch {
    return null;
  }
}

export async function hashIp(req: Request, env: Env) {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  return (await hmac(env.SESSION_SECRET || 'x', 'ip:' + ip)).slice(0, 22);
}
