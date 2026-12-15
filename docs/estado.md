# Estado · 15/12/2026

## Hecho (comprobado)
- Revisión de las dos webs en vivo (200, noindex). Precios publicados = aprobados (190/550/750, 49/150/280, 15/29). **La web de AgroGrow no tiene WhatsApp, email ni teléfono, y los textos legales están pendientes: bloquea el lanzamiento.**
- Análisis de la base corporativa (autorizado para análisis y carga, sin contacto): export de un CRM con 22.286 cuentas; la hoja de España tiene 1.330 clientes (834 tiendas y 496 distribuidores; 50 provincias). **No trae web, teléfono ni email**: toda la presencia digital hay que investigarla con fuentes públicas.
- Prueba de importación en local de esa hoja: 1.328 registros, 2 duplicados exactos, 48 sucursales (misma razón social), 4 coincidencias dudosas por nombre; columnas internas sin importar.
- Arquitectura, modelo de datos, rúbrica del Digital Score, segmentación y recomendación.
- MVP del CRM y dashboard (9 módulos) y pruebas: 58/58 en local (seguridad, importación, score, reglas de contacto, contratos, finanzas, cambio de contraseña, 320/390/1440 px).
- Base D1 creada en Cloudflare (UE) con el esquema aplicado.
- Desplegado en https://agrogrow-intelligence.agrogrow.workers.dev con Workers Builds (cada push a `main` publica). Secretos puestos. Comprobado en vivo el 15/12: sin sesión redirige a `/login` y la API da 401; contraseña incorrecta 401; con sesión, dashboard, finanzas y establecimientos 200 (base vacía); CSP, HSTS y noindex activos.
- Hoja importada por Jesse (15/12): 1.308 registros. Origen corregido a base autorizada y contacto «no autorizado».
- Auditoría piloto de 25 (15/12) con fuentes públicas: 11 verificados, 13 dudosos, ningún score definitivo (sin acceso a Maps ni redes desde el entorno). Corregido: oportunidad «sin datos» por debajo del 40 % de cobertura y enlaces de comprobación manual en la ficha. Informe: https://claude.ai/artifact/LSrEechgExezkAspXQhzdN
- Filtro previo (15/12): 815 auditables, 481 persona física sin nombre comercial, 12 no comercio.
- Lote de 100 (15/12) con fuentes públicas: 69 verificados, 31 dudosos, 15 con encaje bajo, ningún score definitivo. 52 candidatos para revisión manual (18 de prioridad 1: sin web y con ficha de Google). Lista por códigos: https://claude.ai/artifact/SGH9eUf5RKWHXwRkfVNuxQ

## Pendiente
1. Jesse: cambiar la contraseña inicial (Configuración → Acceso) y poner `main` como rama por defecto en GitHub.
2. Comprobación manual (Maps, Facebook, Instagram) de los 8 candidatos del piloto y de la prioridad 1 del lote de 100.
3. Decidir si se audita otro lote de 100. Mejora pendiente del filtro: nombres de persona de dos palabras pasan como auditables.
4. Escalado por lotes, plan de 60 días, newsletter, Google Ads y Meta Ads (en borrador, sin gastos ni envíos sin aprobación).

## Bloqueado o con decisión de Jesse
- **Lanzamiento comercial**: falta el canal de contacto de AgroGrow (WhatsApp Business, email) y los textos legales.
- **Contactar a establecimientos de la base corporativa**: no autorizado. Hace falta autorización escrita que lo cubra; mientras, la captación sale de fuentes públicas e inbound.
- **Google Business Profile y reseñas automáticos**: Google Places API es de pago por uso. Manual hasta que Jesse decida.
- **PageSpeed automático**: necesita una clave gratuita de Google Cloud (sin facturación).
