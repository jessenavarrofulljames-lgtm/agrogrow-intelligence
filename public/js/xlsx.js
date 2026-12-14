// Lector mínimo de .xlsx en el navegador (sin dependencias): lee el ZIP, descomprime con
// DecompressionStream y extrae la hoja elegida como matriz de textos. El archivo no sale del navegador
// hasta que se importan las columnas elegidas.

async function inflar(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function leerZip(buf) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('No es un archivo .xlsx válido');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entradas = {};
  for (let i = 0; i < n; i++) {
    const metodo = dv.getUint16(p + 10, true);
    const comp = dv.getUint32(p + 20, true);
    const ln = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const nombre = dec.decode(new Uint8Array(buf, p + 46, ln));
    const lnl = dv.getUint16(off + 26, true), lel = dv.getUint16(off + 28, true);
    entradas[nombre] = { metodo, datos: new Uint8Array(buf, off + 30 + lnl + lel, comp) };
    p += 46 + ln + le + lc;
  }
  return entradas;
}

async function texto(ent) {
  const b = ent.metodo === 0 ? ent.datos : await inflar(ent.datos);
  return new TextDecoder().decode(b);
}

const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');

function colIndex(ref) {
  const letras = ref.replace(/\d+/g, '');
  let n = 0;
  for (const c of letras) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

export async function hojasXlsx(file) {
  const z = leerZip(await file.arrayBuffer());
  const wb = xml(await texto(z['xl/workbook.xml']));
  const rels = xml(await texto(z['xl/_rels/workbook.xml.rels']));
  const mapa = {};
  for (const r of rels.getElementsByTagName('Relationship')) mapa[r.getAttribute('Id')] = r.getAttribute('Target');
  const hojas = [...wb.getElementsByTagName('sheet')]
    .filter((s) => s.getAttribute('state') !== 'hidden' && s.getAttribute('state') !== 'veryHidden')
    .map((s) => {
      const t = mapa[s.getAttribute('r:id')] || mapa[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')];
      return { nombre: s.getAttribute('name'), ruta: 'xl/' + t.replace(/^\/?xl\//, '') };
    });
  let compartidas = [];
  if (z['xl/sharedStrings.xml']) {
    const ss = xml(await texto(z['xl/sharedStrings.xml']));
    compartidas = [...ss.getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
  }
  return {
    hojas: hojas.map((h) => h.nombre),
    async leer(nombre) {
      const h = hojas.find((x) => x.nombre === nombre);
      const doc = xml(await texto(z[h.ruta]));
      const filas = [];
      for (const row of doc.getElementsByTagName('row')) {
        const fila = [];
        for (const c of row.getElementsByTagName('c')) {
          const i = colIndex(c.getAttribute('r') || 'A1');
          const t = c.getAttribute('t');
          const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
          let val = v;
          if (t === 's') val = compartidas[Number(v)] ?? '';
          else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
          fila[i] = val;
        }
        filas.push(Array.from(fila, (x) => (x == null ? '' : String(x))));
      }
      return filas;
    },
  };
}

export function leerCsv(textoCsv) {
  const sep = (textoCsv.split('\n')[0].match(/;/g) || []).length >= (textoCsv.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const filas = [];
  let fila = [], campo = '', q = false;
  for (let i = 0; i < textoCsv.length; i++) {
    const c = textoCsv[i];
    if (q) {
      if (c === '"' && textoCsv[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') q = false;
      else campo += c;
    } else if (c === '"') q = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && textoCsv[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter((f) => f.some((x) => x.trim()));
}
