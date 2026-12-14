// Genera el valor de APP_PASSWORD_HASH: node scripts/hash-password.mjs 'contraseña'
// Después: npx wrangler secret put APP_PASSWORD_HASH (y pega el resultado). La contraseña no se guarda en ningún sitio.
import { webcrypto as c } from 'node:crypto';
const pw = process.argv[2];
if (!pw || pw.length < 12) { console.error('Usa una contraseña de 12 caracteres o más.'); process.exit(1); }
const salt = c.getRandomValues(new Uint8Array(16));
const key = await c.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
const bits = await c.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
const b64 = (b) => Buffer.from(b).toString('base64');
console.log(`pbkdf2$100000$${b64(salt)}$${b64(new Uint8Array(bits))}`);
