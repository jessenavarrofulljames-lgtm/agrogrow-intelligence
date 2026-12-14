# AgroGrow Intelligence · CRM privado de inteligencia comercial

Aplicación privada de un solo usuario (Jesse) para prospección, auditoría digital, pipeline, campañas, clientes y finanzas de AgroGrow. Todo en español de España.

## Reglas que no se rompen
- **Privada**: todo exige sesión salvo `/login`. Nunca datos de establecimientos en una web pública ni en el repositorio (ni CSV, ni capturas con datos reales, ni semillas).
- **Base corporativa** («5. All Accounts (TN)…xlsx»): autorizada SOLO para análisis y carga en este CRM, sin contacto comercial (Jesse, 14/12/2026). Se importa como origen `bbdd_autorizada` → `autorizacion_contacto = no_autorizado`. Solo nombre, razón social, tipo, dirección, CP, localidad, provincia y país. Nunca segmentación, comportamiento de compra, números de cuenta ni empleados.
- **Nada se envía solo**: los borradores se copian a mano; pasar a «Contactado» o registrar llamadas exige autorización de contacto válida.
- **Precios**: los aprobados (altas 190/550/750, planes 49/150/280, mantenimiento 15/29, permanencia 3 meses). Están en la migración y no se editan desde la app.
- **Nada inventado**: ni URLs, ni reseñas, ni puntuaciones, ni resultados. «Sin dato» ≠ «No». Fuente y fecha en cada indicador.
- Sin servicios de pago (Google Places API, Zero Trust de pago, etc.) sin aprobación de Jesse.
- El nombre de Jesse no aparece en la interfaz.

## Estructura
- `src/worker.ts`: API y control de acceso (Worker con `run_worker_first`). `src/auth.ts`: PBKDF2 + cookie HMAC. `src/scoring.ts`: rúbrica del Digital Score, segmentación y recomendación. `src/autoweb.ts`: revisión automática de webs. `src/textos.ts`: diagnóstico y borradores. `src/normalizar.ts`: nombres, provincias, duplicados.
- `public/`: interfaz sin dependencias (`js/app.js`, `js/xlsx.js` lector de Excel en el navegador, `app.css` con la identidad AgroGrow).
- `migrations/`: esquema D1. `pruebas/e2e.cjs`: pruebas con Playwright. `docs/`: arquitectura, Digital Score, estado.

## Cómo trabajar
1. `npm install`; `.dev.vars` con `APP_PASSWORD_HASH` (`node scripts/hash-password.mjs '...'`) y `SESSION_SECRET`.
2. `npx wrangler d1 migrations apply agrogrow-intelligence --local` y `npx wrangler dev --local`.
3. Antes de subir: `npx tsc -p .` y `AGI_PASS=... node pruebas/e2e.cjs http://localhost:8787` (todas en verde).
4. Migraciones en producción: `npx wrangler d1 migrations apply agrogrow-intelligence --remote` ANTES de desplegar código que las necesite.
5. Comprobar 320, 390 y 1440 px sin desbordes.
