/** Normalización de nombres, localidades y provincias; claves de duplicidad. */

const FORMAS_JURIDICAS =
  /\b(s\s*l\s*u|s\s*l\s*l|s\s*l|s\s*a\s*u|s\s*a\s*t|s\s*a|s\s*coop(\s*and|\s*v|\s*g)?|sdad\s*coop(erativa)?|sociedad\s+cooperativa(\s+\w+)?|sociedad\s+limitada|sociedad\s+anonima|c\s*b|scl|sccl|slp|slne)\b\.?/gi;

export function sinAcentos(s: string) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

/** Clave para comparar: minúsculas, sin acentos, sin forma jurídica ni signos. */
export function claveTexto(s: string | null | undefined) {
  if (!s) return '';
  return sinAcentos(String(s))
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(FORMAS_JURIDICAS, ' ')
    .replace(/[^a-z0-9ñ ]/g, ' ')
    .replace(/\b(el|la|los|las|de|del|y)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const MINUSCULAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'en', 'a']);
/** «AGROPECUARIA LOPEZ S.L.» → «Agropecuaria Lopez S.L.»; respeta siglas cortas. */
export function nombrePropio(s: string | null | undefined) {
  if (!s) return '';
  const limpio = String(s).replace(/\s+/g, ' ').trim();
  if (limpio !== limpio.toUpperCase() && limpio !== limpio.toLowerCase()) return limpio; // ya mezcla mayúsculas y minúsculas: no tocar
  return limpio
    .toLowerCase()
    .split(' ')
    .map((w, i) => {
      if (i > 0 && MINUSCULAS.has(w)) return w;
      if (/^(s\.?l\.?u?\.?|s\.?a\.?|s\.?a\.?t\.?|c\.?b\.?|sl|sa|sat|cb|slu)$/.test(w)) return w.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

/** Provincias con su comunidad autónoma. Clave: nombre normalizado (incluye variantes habituales). */
const PROVINCIAS: [string, string, string[]][] = [
  ['A Coruña', 'Galicia', ['la coruna', 'coruna', 'a coruna']], ['Lugo', 'Galicia', []], ['Ourense', 'Galicia', ['orense']], ['Pontevedra', 'Galicia', []],
  ['Asturias', 'Principado de Asturias', ['oviedo']], ['Cantabria', 'Cantabria', ['santander']],
  ['Bizkaia', 'País Vasco', ['vizcaya']], ['Gipuzkoa', 'País Vasco', ['guipuzcoa', 'guipozcoa', 'guipuzkoa']], ['Araba/Álava', 'País Vasco', ['alava', 'araba']],
  ['Navarra', 'Comunidad Foral de Navarra', ['nafarroa']], ['La Rioja', 'La Rioja', ['rioja', 'logrono']],
  ['Huesca', 'Aragón', []], ['Teruel', 'Aragón', []], ['Zaragoza', 'Aragón', []],
  ['Barcelona', 'Cataluña', []], ['Girona', 'Cataluña', ['gerona']], ['Lleida', 'Cataluña', ['lerida']], ['Tarragona', 'Cataluña', []],
  ['Madrid', 'Comunidad de Madrid', []],
  ['Ávila', 'Castilla y León', []], ['Burgos', 'Castilla y León', []], ['León', 'Castilla y León', []], ['Palencia', 'Castilla y León', []], ['Salamanca', 'Castilla y León', []], ['Segovia', 'Castilla y León', []], ['Soria', 'Castilla y León', []], ['Valladolid', 'Castilla y León', []], ['Zamora', 'Castilla y León', []],
  ['Albacete', 'Castilla-La Mancha', []], ['Ciudad Real', 'Castilla-La Mancha', []], ['Cuenca', 'Castilla-La Mancha', []], ['Guadalajara', 'Castilla-La Mancha', []], ['Toledo', 'Castilla-La Mancha', []],
  ['Badajoz', 'Extremadura', []], ['Cáceres', 'Extremadura', []],
  ['Alicante', 'Comunitat Valenciana', ['alacant']], ['Castellón', 'Comunitat Valenciana', ['castello', 'castellon de la plana']], ['Valencia', 'Comunitat Valenciana', ['valencia/valencia']],
  ['Murcia', 'Región de Murcia', []],
  ['Almería', 'Andalucía', []], ['Cádiz', 'Andalucía', []], ['Córdoba', 'Andalucía', []], ['Granada', 'Andalucía', []], ['Huelva', 'Andalucía', []], ['Jaén', 'Andalucía', []], ['Málaga', 'Andalucía', []], ['Sevilla', 'Andalucía', []],
  ['Illes Balears', 'Illes Balears', ['baleares', 'illes baleares', 'islas baleares', 'balears']],
  ['Las Palmas', 'Canarias', ['palmas']], ['Santa Cruz de Tenerife', 'Canarias', ['tenerife', 's c tenerife']],
  ['Ceuta', 'Ceuta', []], ['Melilla', 'Melilla', []],
];
const MAPA_PROV = new Map<string, { nombre: string; ccaa: string }>();
for (const [nombre, ccaa, variantes] of PROVINCIAS) {
  const k = (x: string) => sinAcentos(x).toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  MAPA_PROV.set(k(nombre), { nombre, ccaa });
  for (const v of variantes) MAPA_PROV.set(k(v), { nombre, ccaa });
}

export function normalizarProvincia(p: string | null | undefined) {
  if (!p) return { nombre: '', ccaa: '' };
  const k = sinAcentos(String(p)).toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  return MAPA_PROV.get(k) ?? { nombre: nombrePropio(String(p)), ccaa: '' };
}

export function ccaaDe(provincia: string | null | undefined) {
  return normalizarProvincia(provincia).ccaa || 'Sin región';
}

export function soloDigitos(t: string | null | undefined) {
  const d = String(t || '').replace(/\D/g, '');
  return d.length > 9 && d.startsWith('34') ? d.slice(2) : d;
}

export function dominio(u: string | null | undefined) {
  if (!u) return '';
  try {
    return new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

/** Clave de duplicidad: nombre comercial + localidad normalizados. */
export function claveDedup(nombre: string, localidad: string | null | undefined) {
  return `${claveTexto(nombre)}|${claveTexto(localidad)}`;
}

/** Tipo AgroGrow a partir de texto libre del origen (p. ej. subgrupo de cliente). */
export function inferirTipo(texto: string | null | undefined): string {
  const t = sinAcentos(String(texto || '')).toLowerCase();
  if (!t) return 'otro';
  if (/retail - other|mass grocery|private consumer/.test(t)) return 'otro';
  if (/pet|mascota|animal de compania/.test(t)) return 'mascotas';
  if (/veterin/.test(t)) return 'veterinaria';
  if (/farm shop|agrotienda|agro tienda|tienda agricola|agricola|cooperativa/.test(t)) return 'agrotienda';
  if (/distrib|almacen|mayorista/.test(t)) return 'distribuidor';
  if (/farmer|ganader|explotacion|granja/.test(t)) return 'ganadero';
  if (/retail|tienda/.test(t)) return 'agrotienda';
  return 'otro';
}

/** Similitud de Dice por bigramas (0-1) para avisar de coincidencias dudosas. */
export function similitud(a: string, b: string) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const big = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      m.set(g, (m.get(g) || 0) + 1);
    }
    return m;
  };
  const A = big(a), B = big(b);
  let inter = 0;
  for (const [g, n] of A) inter += Math.min(n, B.get(g) || 0);
  return (2 * inter) / (a.length - 1 + (b.length - 1));
}

const PAISES: Record<string, string> = { spain: 'España', espana: 'España', es: 'España', portugal: 'Portugal', pt: 'Portugal', france: 'Francia', francia: 'Francia', andorra: 'Andorra' };
export function normalizarPais(p: string | null | undefined) {
  if (!p) return 'España';
  const k = sinAcentos(String(p)).toLowerCase().trim();
  return PAISES[k] ?? nombrePropio(String(p));
}

const PALABRAS_COMERCIALES =
  /\b(piensos?|agro\w*|tienda|centro|almac[eé]n(es)?|suministros?|comercial|distribuc\w*|distribuidora|mascotas?|animal(es)?|veterinari\w*|cl[ií]nica|grupo|hermanos|hnos|jard[ií]n\w*|garden|pet\w*|zoo\w*|can(in[oa]s?)?|dog\w*|cat|ferreter\w*|granja|agr[ií]col\w*|ganader\w*|semillas|feed|botiga|casa|cereales|forrajes|cooperativa|coop|ads|vet|c\.?\s?vet)\b/i;
/** Nombre que empieza por artículo (El Nou Molinet, Sa Botiga, Can Ramon): es un nombre comercial, no una persona. */
const ARTICULO_INICIAL = /^(el|la|los|las|l'|es|sa|ses|can|ca'n|ca|o|a|os|as)\s/i;
const NO_COMERCIO = /\b(protectora|asociaci[oó]n|refugio|perrera|ayuntamiento|concello|ajuntament|residencia canina|guarder[ií]a canina|hotel canino|club|federaci[oó]n|fundaci[oó]n|universidad|colegio)\b/i;

/**
 * Filtro previo a la auditoría (piloto 15/12/2026). Devuelve null si el registro es auditable.
 * - persona_fisica: nombre de persona (3+ palabras, sin forma jurídica ni palabra comercial). Sin nombre comercial no se puede auditar.
 * - no_comercio: protectoras, asociaciones, administraciones, residencias caninas…
 * Es una heurística: la ficha permite corregir el nombre comercial y se recalcula.
 */
export function filtroPrevio(nombre: string | null | undefined, razon: string | null | undefined): 'persona_fisica' | 'no_comercio' | null {
  const n = sinAcentos(String(nombre || '')).trim();
  const r = sinAcentos(String(razon || '')).trim();
  const forma = (s: string) => new RegExp(FORMAS_JURIDICAS.source, 'i').test(s.replace(/[.,]/g, ' '));
  const nc = (n.match(NO_COMERCIO) || r.match(NO_COMERCIO))?.[0].toLowerCase();
  // Un club con forma jurídica (hípica SL) es un negocio; el resto de coincidencias no son comercio.
  if (nc && !(nc === 'club' && (forma(n) || forma(r)))) return 'no_comercio';
  if (forma(n) || forma(r) || PALABRAS_COMERCIALES.test(n) || ARTICULO_INICIAL.test(n)) return null;
  if (n.split(/[\s,]+/).filter(Boolean).length >= 3) return 'persona_fisica';
  return null;
}
