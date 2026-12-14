/** Diagnóstico personalizado y borradores de mensajes. Solo usan hechos de la auditoría. Nunca se envían solos. */
import { BLOQUES, INDICADORES, SEGMENTOS, type Resultado, type Recomendacion } from './scoring';

const WEB = 'https://agrogrow-pruebas.agrogrow.workers.dev';
const DEMO = 'https://agrocentro-demo.agrogrow.workers.dev';
const eur = (n: number) => n.toLocaleString('es-ES') + ' €';

type Est = { nombre_comercial: string; localidad?: string | null; provincia?: string | null };

export function diagnostico(est: Est, res: Resultado, rec: Recomendacion) {
  const l: string[] = [];
  l.push(`Diagnóstico digital · ${est.nombre_comercial}${est.localidad ? ' (' + est.localidad + ')' : ''}`);
  l.push(`Fecha: ${new Date().toISOString().slice(0, 10)} · Rúbrica ${res.version}`);
  l.push('');
  if (res.definitivo) l.push(`AgroGrow Digital Score: ${res.score}/100 · confianza ${res.confianza} · cobertura ${res.cobertura} %`);
  else l.push(`AgroGrow Digital Score provisional: entre ${res.min} y ${res.max}/100 (faltan datos; cobertura ${res.cobertura} %)`);
  l.push('');
  l.push('Por bloques:');
  for (const b of res.bloques) {
    l.push(`  · ${b.nombre}: ${b.conocidos ? Math.round(b.obtenidos) + '/' + b.max : 'sin datos'}${b.conocidos && b.conocidos < b.max ? ' (parcial)' : ''}`);
  }
  if (res.deficiencias.length) {
    l.push('');
    l.push('Lo primero que mejoraríamos:');
    for (const d of res.deficiencias.slice(0, 5)) l.push(`  · ${d.nombre}${d.valor === 'parcial' ? ' (a medias)' : ''}`);
  }
  if (rec.segmentos.length) {
    l.push('');
    l.push('Situación: ' + rec.segmentos.map((s) => SEGMENTOS[s]).join(' · '));
  }
  if (rec.altas.length || rec.cuotas.length) {
    l.push('');
    l.push('Propuesta (precios publicados, sin IVA):');
    for (const a of rec.altas) l.push(`  · ${a.nombre}: ${eur(a.precio)} (pago único)`);
    for (const c of rec.cuotas) l.push(`  · ${c.nombre}: ${eur(c.precio)}/mes`);
    l.push('  Mínimo 3 meses y después mes a mes.');
  }
  l.push('');
  l.push(`Web con catálogo de ejemplo: ${DEMO}`);
  l.push(`Planes y precios: ${WEB}/planes/`);
  if (!res.definitivo) {
    l.push('');
    l.push('Pendiente de comprobar: ' + res.pendientes.map((id) => INDICADORES.find((i) => i.id === id)?.nombre).filter(Boolean).join(', '));
  }
  return l.join('\n');
}

export function borradores(est: Est, res: Resultado, rec: Recomendacion) {
  const n = est.nombre_comercial;
  const hecho = rec.argumento || 'hemos revisado vuestra presencia en Google, web y redes';
  const servicio = rec.altas[0]?.nombre || rec.cuotas[0]?.nombre || 'el diagnóstico';
  const precio = rec.altas[0] ? `${eur(rec.altas[0].precio)} de alta` : rec.cuotas[0] ? `${eur(rec.cuotas[0].precio)}/mes` : '';
  const demo = rec.altas.some((a) => a.id === 'catalogo') ? `\nAsí quedaría una web con catálogo y pedido por WhatsApp: ${DEMO}` : '';
  const whatsapp = `Hola, ¿qué tal? Soy de AgroGrow, ayudamos a agrotiendas y distribuidores con Google, web y WhatsApp. ${hecho}${demo}\nSi os interesa, os lo enseño en 20 minutos y sin compromiso. ¿Os viene bien esta semana?`;
  const email = {
    asunto: [`${n}: lo que ve un cliente cuando os busca en Google`, `Una idea para ${n}${est.localidad ? ' en ' + est.localidad : ''}`, `Diagnóstico digital gratuito para ${n}`],
    cuerpo: `Hola:\n\nHemos revisado cómo aparece ${n} en internet. En resumen: ${hecho}\n\nLo que proponemos: ${servicio}${precio ? ' (' + precio + ', precio publicado sin IVA)' : ''}.${demo}\nPrecios: ${WEB}/planes/\n\n¿Os parece si os lo enseño en 20 minutos?\n\nUn saludo,\nAgroGrow\n\n—\nSi no queréis recibir más mensajes nuestros, respondednos «baja» y no volveremos a escribir.`,
  };
  const seguimiento = `Hola de nuevo. Os escribí hace unos días sobre ${n} en Google y la web. Sin prisa: si ahora no es buen momento, decídmelo y no insisto. Si queréis, os dejo el diagnóstico por escrito.`;
  return { whatsapp, email, seguimiento };
}

export function resumenBloques(res: Resultado) {
  return BLOQUES.map((b) => {
    const x = res.bloques.find((y) => y.id === b.id)!;
    return { ...x };
  });
}
