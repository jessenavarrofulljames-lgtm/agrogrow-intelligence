# Estado · 14/12/2026

## Hecho (comprobado)
- Revisión de las dos webs en vivo (200, noindex). Precios publicados = aprobados (190/550/750, 49/150/280, 15/29). **La web de AgroGrow no tiene WhatsApp, email ni teléfono, y los textos legales están pendientes: bloquea el lanzamiento.**
- Análisis de la base corporativa (autorizado para análisis y carga, sin contacto): export de un CRM con 22.286 cuentas; la hoja de España tiene 1.330 clientes (834 tiendas y 496 distribuidores; 50 provincias). **No trae web, teléfono ni email**: toda la presencia digital hay que investigarla con fuentes públicas.
- Prueba de importación en local de esa hoja: 1.328 registros, 2 duplicados exactos, 48 sucursales (misma razón social), 4 coincidencias dudosas por nombre; columnas internas sin importar.
- Arquitectura, modelo de datos, rúbrica del Digital Score, segmentación y recomendación.
- MVP del CRM y dashboard (9 módulos) y pruebas: 58/58 en local (seguridad, importación, score, reglas de contacto, contratos, finanzas, cambio de contraseña, 320/390/1440 px).
- Base D1 creada en Cloudflare (UE) con el esquema aplicado.

## Pendiente
1. Conectar el repositorio en Cloudflare (Workers Builds) y primer despliegue.
2. Secretos `APP_PASSWORD_HASH` y `SESSION_SECRET` (los pongo yo por API cuando exista el Worker) y cambio de contraseña inicial.
3. Importar la hoja autorizada en producción desde la interfaz (Configuración → Importar).
4. Auditoría piloto de 25 establecimientos con fuentes públicas, revisión de la metodología y correcciones.
5. Escalado por lotes, plan de 60 días, newsletter, Google Ads y Meta Ads (en borrador, sin gastos ni envíos sin aprobación).

## Bloqueado o con decisión de Jesse
- **Lanzamiento comercial**: falta el canal de contacto de AgroGrow (WhatsApp Business, email) y los textos legales.
- **Contactar a establecimientos de la base corporativa**: no autorizado. Hace falta autorización escrita que lo cubra; mientras, la captación sale de fuentes públicas e inbound.
- **Google Business Profile y reseñas automáticos**: Google Places API es de pago por uso. Manual hasta que Jesse decida.
- **PageSpeed automático**: necesita una clave gratuita de Google Cloud (sin facturación).
