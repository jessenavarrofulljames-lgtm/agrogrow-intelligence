# Arquitectura y modelo de datos · AgroGrow Intelligence v0.1 (14/12/2026)

## Decisión
| Pieza | Elección | Por qué |
|---|---|---|
| Backend | Cloudflare Worker (TypeScript, sin framework) | Misma cuenta e infraestructura que las webs; plan gratuito (100.000 peticiones/día). |
| Base de datos | Cloudflare D1, jurisdicción UE (`eu`, Europa occidental) | SQL, copias automáticas (Time Travel), gratis hasta 5 GB. Datos dentro de la UE. |
| Interfaz | HTML + JS sin dependencias, servida por el mismo Worker | Rápida, sin build, sin librerías de terceros en el navegador. |
| Acceso | Usuario + contraseña (PBKDF2-SHA256, 100.000 iteraciones), cookie de sesión firmada HMAC (HttpOnly, Secure, SameSite=Strict, 12 h) | Gratis y suficiente para un usuario. Opcional: añadir Cloudflare Access (Zero Trust Free) delante. |
| Despliegue | Workers Builds desde GitHub (`main` → agrogrow-intelligence.agrogrow.workers.dev) | Igual que las otras dos webs. |
| Coste | 0 € | Todo dentro de planes gratuitos. PageSpeed Insights gratis con clave; Google Places API NO se usa (de pago). |

## Seguridad
- Todo pasa por el Worker (`run_worker_first`): sin sesión solo se sirven `/login`, la hoja de estilos, las fuentes y el icono. El código de la app y la API devuelven 302/401.
- Cabeceras: CSP `default-src 'self'`, `X-Robots-Tag: noindex`, `X-Frame-Options: DENY`, HSTS, `no-store`, `robots.txt` con `Disallow: /`.
- CSRF: cabecera propia `X-AGI` + comprobación de `Origin` + cookie SameSite=Strict.
- Fuerza bruta: 5 fallos por IP (guardada como hash, no la IP) o 30 en total cada 15 minutos.
- Secretos en Cloudflare (`APP_PASSWORD_HASH`, `SESSION_SECRET`, opcional `PSI_API_KEY`). Ninguna clave en el código ni en el navegador.
- Registro de modificaciones (`registro`): cada alta, cambio, auditoría, importación, exportación y acceso.
- Exportación CSV/JSON con protección contra fórmulas; copia completa JSON.
- Minimización: solo datos comerciales públicos; la base corporativa entra sin campos internos.
- La revisión automática solo visita URLs públicas (sin IPs ni hosts internos), respeta robots.txt, una petición por web, caché 7 días.

## Modelo de datos (D1)
- `establecimientos`: identificador (`codigo` AG-000001), nombre comercial, razón social, entidad (empresa/establecimiento/sucursal), `grupo_clave` (razón social normalizada), tipo, país, provincia, localidad, CP, dirección, web, Google Maps, teléfono y email comerciales, redes, valoración y reseñas; resultado de la última auditoría (score o rango, cobertura, confianza, oportunidad, segmentos, deficiencias, servicio recomendado, necesidad, argumento, ticket, recurrente, prioridad, fecha); comercial (estado, autorización de contacto, último contacto, próxima acción, observaciones, campaña); procedencia (fuente, lote, verificación, clave de duplicidad, duplicado de); fechas y borrado lógico.
- `auditorias`: respuestas por indicador `{v, ev, url, f, auto}`, resultado calculado y revisión automática.
- `actividades`: notas, contactos (cuentan para el dashboard) y tareas con vencimiento.
- `campanas`, `gastos`, `contratos` (alta, plan, cuota, mantenimiento, forma de pago, horas estimadas y reales).
- `lotes`: cada importación con su origen y el alcance de la autorización.
- `config`: precios (solo lectura), hipótesis financieras, objetivos.
- `trabajos` y `cache_web`: lotes automáticos reanudables. `registro` y `accesos`: trazabilidad.

## Pipeline
14 estados. Los de investigación (pendiente, auditando, auditado, oportunidad) los mueve la auditoría. «Contactado» y siguientes exigen autorización de contacto válida: solicitud entrante, consentimiento registrado o relación comercial propia previa. «No contactar» bloquea el registro para siempre.

## Indicadores del dashboard
Calculados en cada consulta con filtros de fecha, provincia, país, segmento, score, servicio y estado. Fórmulas:
- Conversión = clientes contratados ÷ establecimientos contactados (periodo).
- CAC = gasto en publicidad y captación ÷ clientes nuevos. CPL = publicidad ÷ leads (interesado o más).
- Ingresos del periodo = altas firmadas + cuotas de cada mes activo. Rentabilidad = ingresos − gastos.
- Ticket y recurrente «potenciales» solo con auditorías de confianza media o alta.
