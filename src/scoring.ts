/**
 * AgroGrow Digital Score · rúbrica v1 (0-100)
 *
 * Cada indicador se responde con:
 *   si      → cumple (100 % de sus puntos)
 *   parcial → cumple a medias (50 %)
 *   no      → deficiencia COMPROBADA (0 %)
 *   nd      → dato NO DISPONIBLE: no suma ni resta; baja la cobertura
 *
 * Un "no" en el indicador raíz de un bloque (no hay ficha, no hay web, no hay catálogo, no hay redes)
 * convierte en "no" los indicadores que dependen de él: es consecuencia comprobada, no falta de dato.
 *
 * Score provisional: cuando faltan datos esenciales o la cobertura es < 70 %, no se da una cifra
 * definitiva sino un rango [mínimo, máximo] (todo lo pendiente a 0 o a 100 %).
 */

export const RUBRICA_VERSION = 'v1-2026-12';

export type Valor = 'si' | 'parcial' | 'no' | 'nd';
export type Respuesta = { v: Valor; ev?: string; url?: string; f?: string; auto?: boolean };
export type Respuestas = Record<string, Respuesta>;

export type Indicador = {
  id: string;
  bloque: string;
  nombre: string;
  puntos: number;
  si: string;
  parcial: string;
  no: string;
  fuente: string;
  depende?: string;
  esencial?: boolean;
};

export const BLOQUES = [
  { id: 'google', nombre: 'Google y posicionamiento local', max: 25 },
  { id: 'web', nombre: 'Calidad de la página web', max: 25 },
  { id: 'catalogo', nombre: 'Catálogo digital', max: 20 },
  { id: 'contacto', nombre: 'Contacto y conversión', max: 15 },
  { id: 'redes', nombre: 'Redes sociales', max: 10 },
  { id: 'reputacion', nombre: 'Reputación digital', max: 5 },
] as const;

export const INDICADORES: Indicador[] = [
  // Google 25
  { id: 'G1', bloque: 'google', nombre: 'Ficha de Google Business Profile', puntos: 8, esencial: true,
    si: 'Ficha propia encontrada en Google Maps y verificada (o reclamada).', parcial: 'Ficha encontrada pero sin reclamar, con nombre o dirección incorrectos, o marcada como cerrada sin serlo.', no: 'Buscado por nombre + localidad en Google Maps y no aparece.', fuente: 'Google Maps (búsqueda manual)' },
  { id: 'G2', bloque: 'google', nombre: 'Información comercial completa', puntos: 5, depende: 'G1',
    si: 'Categoría correcta, dirección, web (si la tiene) y descripción o productos.', parcial: 'Falta 1 o 2 de esos elementos.', no: 'Solo nombre y dirección.', fuente: 'Ficha de Google' },
  { id: 'G3', bloque: 'google', nombre: 'Horarios y datos de contacto', puntos: 4, depende: 'G1',
    si: 'Horario completo y teléfono.', parcial: 'Solo uno de los dos.', no: 'Ni horario ni teléfono.', fuente: 'Ficha de Google' },
  { id: 'G4', bloque: 'google', nombre: 'Fotografías del establecimiento', puntos: 4, depende: 'G1',
    si: '5 o más fotos propias (fachada, interior o producto) y alguna del último año.', parcial: '1-4 fotos o todas antiguas.', no: 'Sin fotos propias.', fuente: 'Ficha de Google' },
  { id: 'G5', bloque: 'google', nombre: 'Visibilidad en búsqueda local', puntos: 4, depende: 'G1',
    si: 'Sale en los 3 primeros de Maps para «[categoría] [localidad]».', parcial: 'Sale del 4.º al 10.º.', no: 'No sale en los 10 primeros.', fuente: 'Búsqueda en Google Maps documentada (consulta, fecha)' },
  // Web 25
  { id: 'W1', bloque: 'web', nombre: 'Página web propia', puntos: 7, esencial: true,
    si: 'Web con dominio propio que responde.', parcial: 'Solo página en plataforma de terceros (web de Google, directorio, subdominio gratuito).', no: 'No se localiza web (Google, ficha y redes revisadas).', fuente: 'Google, ficha, redes · revisión automática' },
  { id: 'W2', bloque: 'web', nombre: 'Diseño y actualización', puntos: 4, depende: 'W1',
    si: 'Diseño actual y contenido o © de los últimos 2 años.', parcial: 'Diseño anticuado o contenido de hace 2-4 años.', no: 'Abandonada (> 4 años) o rota.', fuente: 'Revisión visual · año de © detectado' },
  { id: 'W3', bloque: 'web', nombre: 'Adaptación a móviles', puntos: 4, depende: 'W1',
    si: 'Etiqueta viewport y se lee bien en 390 px.', parcial: 'Viewport presente pero con problemas.', no: 'Sin adaptación a móvil.', fuente: 'Revisión automática + vista móvil' },
  { id: 'W4', bloque: 'web', nombre: 'Rendimiento técnico', puntos: 4, depende: 'W1',
    si: 'PageSpeed móvil ≥ 80 o carga < 2,5 s.', parcial: 'PageSpeed 50-79.', no: 'PageSpeed < 50 o no carga.', fuente: 'PageSpeed Insights (fecha)' },
  { id: 'W5', bloque: 'web', nombre: 'Claridad de navegación', puntos: 3, depende: 'W1',
    si: 'Menú claro y contacto a un clic.', parcial: 'Navegación confusa o contacto escondido.', no: 'Sin navegación útil.', fuente: 'Revisión visual' },
  { id: 'W6', bloque: 'web', nombre: 'Seguridad HTTPS', puntos: 3, depende: 'W1',
    si: 'HTTPS válido y redirección desde http.', parcial: 'HTTPS sin redirección o con avisos.', no: 'Sin HTTPS.', fuente: 'Revisión automática' },
  // Catálogo 20
  { id: 'C1', bloque: 'catalogo', nombre: 'Existe catálogo digital', puntos: 6, esencial: true,
    si: 'Catálogo navegable de productos en la web.', parcial: 'Solo PDF, imágenes sueltas o catálogo en redes.', no: 'No hay catálogo en ningún canal revisado.', fuente: 'Web y redes' },
  { id: 'C2', bloque: 'catalogo', nombre: 'Clasificación por categorías', puntos: 4, depende: 'C1',
    si: 'Por especie, familia o marca.', parcial: 'Clasificación pobre.', no: 'Sin clasificación.', fuente: 'Web' },
  { id: 'C3', bloque: 'catalogo', nombre: 'Fichas individuales de producto', puntos: 4, depende: 'C1',
    si: 'Cada producto tiene su página.', parcial: 'Solo algunos.', no: 'Ninguno.', fuente: 'Web' },
  { id: 'C4', bloque: 'catalogo', nombre: 'Imágenes y descripciones', puntos: 4, depende: 'C1',
    si: 'Foto y descripción en la mayoría.', parcial: 'Falta una de las dos o en pocos productos.', no: 'Sin fotos ni descripciones.', fuente: 'Web' },
  { id: 'C5', bloque: 'catalogo', nombre: 'Comunicación de promociones', puntos: 2, depende: 'C1',
    si: 'Ofertas o promociones visibles y vigentes.', parcial: 'Promociones caducadas.', no: 'Sin promociones.', fuente: 'Web y redes' },
  // Contacto 15
  { id: 'K1', bloque: 'contacto', nombre: 'WhatsApp', puntos: 4, esencial: true,
    si: 'Botón o enlace de WhatsApp visible.', parcial: 'Número de WhatsApp mencionado sin enlace.', no: 'Sin WhatsApp en web, ficha ni redes.', fuente: 'Web, ficha, redes · revisión automática' },
  { id: 'K2', bloque: 'contacto', nombre: 'Teléfono visible', puntos: 3,
    si: 'Teléfono visible y pulsable en web o ficha.', parcial: 'Visible pero no pulsable o difícil de encontrar.', no: 'No se encuentra.', fuente: 'Web y ficha' },
  { id: 'K3', bloque: 'contacto', nombre: 'Formulario', puntos: 2, depende: 'W1',
    si: 'Formulario de contacto que funciona.', parcial: 'Solo email.', no: 'Ninguno.', fuente: 'Web · revisión automática' },
  { id: 'K4', bloque: 'contacto', nombre: 'Solicitud de pedidos', puntos: 3,
    si: 'Pedido o reserva online o por WhatsApp guiado.', parcial: 'Se invita a pedir por teléfono.', no: 'No se puede pedir.', fuente: 'Web y redes' },
  { id: 'K5', bloque: 'contacto', nombre: 'Llamadas a la acción', puntos: 3, depende: 'W1',
    si: 'Botones claros (llamar, pedir, cómo llegar) en la primera pantalla.', parcial: 'CTA poco visibles.', no: 'Sin CTA.', fuente: 'Web' },
  // Redes 10
  { id: 'R1', bloque: 'redes', nombre: 'Presencia en Facebook e Instagram', puntos: 3, esencial: true,
    si: 'Perfil propio en ambas.', parcial: 'Solo en una.', no: 'En ninguna.', fuente: 'Facebook, Instagram (consulta pública)' },
  { id: 'R2', bloque: 'redes', nombre: 'Actualización', puntos: 3, depende: 'R1',
    si: 'Última publicación hace ≤ 30 días.', parcial: '31-180 días.', no: '> 180 días.', fuente: 'Perfiles (fecha de la última publicación)' },
  { id: 'R3', bloque: 'redes', nombre: 'Calidad del contenido', puntos: 2, depende: 'R1',
    si: 'Fotos propias, producto y tienda, textos útiles.', parcial: 'Mezcla o contenido genérico.', no: 'Solo contenido reenviado o de baja calidad.', fuente: 'Perfiles' },
  { id: 'R4', bloque: 'redes', nombre: 'Frecuencia de publicación', puntos: 2, depende: 'R1',
    si: '≥ 4 publicaciones en los últimos 30 días.', parcial: '1-3.', no: '0.', fuente: 'Perfiles' },
  // Reputación 5
  { id: 'P1', bloque: 'reputacion', nombre: 'Valoración media', puntos: 2, depende: 'G1',
    si: '≥ 4,5.', parcial: '4,0-4,4.', no: '< 4,0 o sin valoraciones.', fuente: 'Ficha de Google' },
  { id: 'P2', bloque: 'reputacion', nombre: 'Número y actualidad de reseñas', puntos: 2, depende: 'G1',
    si: '≥ 20 reseñas y alguna de los últimos 3 meses.', parcial: '5-19 o ninguna reciente.', no: '< 5.', fuente: 'Ficha de Google' },
  { id: 'P3', bloque: 'reputacion', nombre: 'Respuestas del establecimiento', puntos: 1, depende: 'G1',
    si: 'Responde ≥ 50 % de las reseñas recientes.', parcial: 'Responde alguna.', no: 'No responde.', fuente: 'Ficha de Google' },
];

const FACTOR: Record<Valor, number | null> = { si: 1, parcial: 0.5, no: 0, nd: null };

/** Aplica dependencias: si la raíz es "no", los dependientes son "no" comprobado. */
export function normalizarRespuestas(r: Respuestas): Respuestas {
  const out: Respuestas = {};
  for (const ind of INDICADORES) {
    const raw = r[ind.id] ?? { v: 'nd' as Valor };
    const raiz = ind.depende ? r[ind.depende] : undefined;
    if (raiz && raiz.v === 'no') {
      out[ind.id] = { ...raw, v: 'no', ev: raw.ev || `Consecuencia: ${ind.depende} = no` };
    } else {
      out[ind.id] = { ...raw, v: (['si', 'parcial', 'no', 'nd'] as Valor[]).includes(raw.v) ? raw.v : 'nd' };
    }
  }
  return out;
}

export type Resultado = {
  version: string;
  score: number | null;      // definitivo o null
  min: number;
  max: number;
  puntual: number;           // puntos obtenidos sobre lo conocido, reescalado (orientativo)
  cobertura: number;         // %
  confianza: 'alta' | 'media' | 'baja';
  definitivo: boolean;
  faltanEsenciales: string[];
  bloques: { id: string; nombre: string; max: number; obtenidos: number; conocidos: number }[];
  oportunidad: 'muy_alta' | 'alta' | 'media' | 'baja' | 'sin_datos';
  deficiencias: { id: string; nombre: string; valor: Valor; puntosPerdidos: number }[];
  pendientes: string[];
};

export const COBERTURA_MIN_OPORTUNIDAD = 40;

export function clasificar(score: number): Resultado['oportunidad'] {
  if (score <= 30) return 'muy_alta';
  if (score <= 50) return 'alta';
  if (score <= 75) return 'media';
  return 'baja';
}

export function calcularScore(input: Respuestas): Resultado {
  const r = normalizarRespuestas(input);
  let obtenidos = 0;
  let conocidos = 0;
  const bloques = BLOQUES.map((b) => ({ id: b.id, nombre: b.nombre, max: b.max, obtenidos: 0, conocidos: 0 }));
  const deficiencias: Resultado['deficiencias'] = [];
  const pendientes: string[] = [];
  for (const ind of INDICADORES) {
    const f = FACTOR[r[ind.id].v];
    const b = bloques.find((x) => x.id === ind.bloque)!;
    if (f === null) {
      pendientes.push(ind.id);
      continue;
    }
    const p = ind.puntos * f;
    obtenidos += p;
    conocidos += ind.puntos;
    b.obtenidos += p;
    b.conocidos += ind.puntos;
    if (f < 1) deficiencias.push({ id: ind.id, nombre: ind.nombre, valor: r[ind.id].v, puntosPerdidos: ind.puntos - p });
  }
  const cobertura = Math.round(conocidos);
  const min = Math.round(obtenidos);
  const max = Math.round(obtenidos + (100 - conocidos));
  const faltanEsenciales = INDICADORES.filter((i) => i.esencial && r[i.id].v === 'nd').map((i) => i.id);
  // K1 y K2 se consideran juntos: basta con saber uno de los dos canales de contacto.
  const definitivo = cobertura >= 70 && faltanEsenciales.length === 0;
  const confianza: Resultado['confianza'] =
    cobertura >= 85 && faltanEsenciales.length === 0 ? 'alta' : definitivo ? 'media' : 'baja';
  const puntual = conocidos > 0 ? Math.round((obtenidos / conocidos) * 100) : 0;
  const score = definitivo ? min : null;
  // La oportunidad se calcula con el score definitivo o, si no lo hay, con el punto medio del rango.
  // Con menos del 40 % de cobertura el rango es demasiado amplio: no se clasifica (piloto 15/12/2026).
  const oportunidad: Resultado['oportunidad'] = score === null && cobertura < COBERTURA_MIN_OPORTUNIDAD ? 'sin_datos' : clasificar(score ?? Math.round((min + max) / 2));
  deficiencias.sort((a, b) => b.puntosPerdidos - a.puntosPerdidos);
  return { version: RUBRICA_VERSION, score, min, max, puntual, cobertura, confianza, definitivo, faltanEsenciales, bloques, oportunidad, deficiencias, pendientes };
}

// ---------------------------------------------------------------------------
// Segmentación y recomendación (precios reales, leídos de config)
// ---------------------------------------------------------------------------

export type Precios = {
  altas: { local: number; web: number; catalogo: number };
  planes: { visible: number; activo: number; impulso: number };
  mantenimiento: { web: number; catalogo: number };
  permanencia_meses: number;
};

export const SEGMENTOS: Record<string, string> = {
  A: 'Sin presencia en Google',
  B: 'Google Business Profile mejorable',
  C: 'Sin página web localizada',
  D: 'Página web obsoleta',
  E: 'Página web sin catálogo digital',
  F: 'Web profesional con oportunidades de marketing',
};

/** Tipos de negocio en los que el catálogo es la recomendación natural (venden producto por familias). */
const TIPOS_CATALOGO = new Set(['agrotienda', 'distribuidor', 'mascotas']);

export type Recomendacion = {
  segmentos: string[];
  necesidad: string;
  altas: { id: string; nombre: string; precio: number }[];
  cuotas: { id: string; nombre: string; precio: number }[];
  ticket: number;
  mrr: number;
  prioridad: 'alta' | 'media' | 'baja' | 'datos';
  argumento: string;
  confianza: Resultado['confianza'];
};

export function recomendar(input: Respuestas, res: Resultado, tipo: string, precios: Precios, nombre = 'tu negocio', localidad = ''): Recomendacion {
  const r = normalizarRespuestas(input);
  const v = (id: string) => r[id].v;
  const bloque = (id: string) => res.bloques.find((b) => b.id === id)!;
  const seg: string[] = [];
  if (v('G1') === 'no') seg.push('A');
  else if (v('G1') !== 'nd' && (v('G1') === 'parcial' || bloque('google').obtenidos < 18 && bloque('google').conocidos >= 17)) seg.push('B');
  if (v('W1') === 'no') seg.push('C');
  if ((v('W1') === 'si' || v('W1') === 'parcial') && (v('W2') === 'no' || v('W3') === 'no' || v('W6') === 'no' || (bloque('web').conocidos >= 18 && bloque('web').obtenidos < 13))) seg.push('D');
  if ((v('W1') === 'si' || v('W1') === 'parcial') && (v('C1') === 'no' || v('C1') === 'parcial')) seg.push('E');
  if (v('W1') === 'si' && !seg.includes('D') && !seg.includes('E') && bloque('web').obtenidos >= 18) seg.push('F');

  const altas: Recomendacion['altas'] = [];
  const cuotas: Recomendacion['cuotas'] = [];
  const quiereCatalogo = TIPOS_CATALOGO.has(tipo);
  if (seg.includes('A') || seg.includes('B')) {
    altas.push({ id: 'local', nombre: 'Arranque Local', precio: precios.altas.local });
    cuotas.push({ id: 'visible', nombre: 'Plan Visible', precio: precios.planes.visible });
  }
  if (seg.includes('C') || seg.includes('D') || seg.includes('E')) {
    if (quiereCatalogo || seg.includes('E')) {
      altas.push({ id: 'catalogo', nombre: 'Web con catálogo', precio: precios.altas.catalogo });
      cuotas.push({ id: 'mant_catalogo', nombre: 'Mantenimiento web con catálogo', precio: precios.mantenimiento.catalogo });
    } else {
      altas.push({ id: 'web', nombre: 'Web', precio: precios.altas.web });
      cuotas.push({ id: 'mant_web', nombre: 'Mantenimiento web', precio: precios.mantenimiento.web });
    }
  }
  const redesFlojas = v('R1') !== 'nd' && bloque('redes').conocidos >= 8 && bloque('redes').obtenidos < 5;
  if (seg.includes('F') || (redesFlojas && altas.length === 0)) {
    cuotas.push({ id: 'activo', nombre: 'Plan Activo', precio: precios.planes.activo });
  }

  const necesidades: Record<string, string> = {
    A: 'Aparecer en Google Maps',
    B: 'Completar y cuidar la ficha de Google',
    C: 'Tener una web propia',
    D: 'Renovar una web anticuada',
    E: 'Mostrar el catálogo y recibir pedidos por WhatsApp',
    F: 'Más visibilidad y redes constantes',
  };
  const orden = ['A', 'C', 'E', 'D', 'B', 'F'];
  const principal = orden.find((s) => seg.includes(s));
  const necesidad = principal ? necesidades[principal] : res.definitivo ? 'Sin necesidad clara detectada' : 'Completar la auditoría';

  let prioridad: Recomendacion['prioridad'];
  if (res.confianza === 'baja') prioridad = 'datos';
  else if ((res.oportunidad === 'muy_alta' || res.oportunidad === 'alta') && altas.length + cuotas.length > 0) prioridad = 'alta';
  else if (res.oportunidad === 'media') prioridad = 'media';
  else prioridad = 'baja';
  // Una ficha de Google con reseñas indica negocio activo: sube la prioridad media.
  if (prioridad === 'media' && v('P2') === 'si') prioridad = 'alta';

  const ticket = altas.reduce((s, a) => s + a.precio, 0);
  const mrr = cuotas.reduce((s, c) => s + c.precio, 0);
  const argumento = construirArgumento(seg, r, nombre, localidad);
  return { segmentos: seg, necesidad, altas, cuotas, ticket, mrr, prioridad, argumento, confianza: res.confianza };
}

/** Argumento breve, construido SOLO con hechos de la auditoría. */
function construirArgumento(seg: string[], r: Respuestas, nombre: string, localidad: string): string {
  const donde = localidad ? ` en ${localidad}` : '';
  const frases: string[] = [];
  if (seg.includes('A')) frases.push(`Quien busca en Google Maps${donde} no encuentra ${nombre}: no hemos localizado su ficha.`);
  else if (seg.includes('B')) {
    const faltas = ['G2', 'G3', 'G4'].filter((id) => r[id].v === 'no' || r[id].v === 'parcial').map((id) => ({ G2: 'información', G3: 'horarios o teléfono', G4: 'fotos' } as Record<string, string>)[id]);
    frases.push(`La ficha de Google existe pero le falta ${faltas.length ? faltas.join(', ') : 'trabajo'}; es lo primero que ve un cliente nuevo.`);
  }
  if (seg.includes('C')) frases.push('No hemos localizado web propia: hoy dependen de que el cliente llame o pase por la tienda.');
  if (seg.includes('D')) frases.push('La web existe pero está anticuada (actualización, móvil o seguridad).');
  if (seg.includes('E')) frases.push('La web no enseña el catálogo: el cliente no ve qué tienen ni puede pedir por WhatsApp. La demo de Agrocentro enseña cómo quedaría.');
  if (seg.includes('F')) frases.push('Tienen buena base web; el siguiente paso es constancia en redes y difusiones de WhatsApp.');
  if (r.K1?.v === 'no') frases.push('No tienen WhatsApp visible, que es como prefiere pedir el cliente rural.');
  if (r.P3?.v === 'no') frases.push('Hay reseñas sin responder.');
  return frases.join(' ');
}
