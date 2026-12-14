-- AgroGrow Intelligence · modelo de datos inicial (D1 / SQLite)
-- Principios: datos mínimos, procedencia registrada, sin borrar en duro (deleted_at), registro de cambios.

PRAGMA foreign_keys = ON;

-- Lotes de importación: de dónde viene cada registro y con qué autorización.
CREATE TABLE lotes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre        TEXT NOT NULL,                 -- nombre del archivo o de la fuente
  origen        TEXT NOT NULL,                 -- 'publica' | 'bbdd_autorizada' | 'manual' | 'inbound'
  autorizacion  TEXT NOT NULL,                 -- texto libre: alcance de uso autorizado
  filas         INTEGER NOT NULL DEFAULT 0,
  insertadas    INTEGER NOT NULL DEFAULT 0,
  duplicadas    INTEGER NOT NULL DEFAULT 0,
  dudosas       INTEGER NOT NULL DEFAULT 0,
  errores       TEXT,                          -- JSON
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE establecimientos (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo               TEXT NOT NULL UNIQUE,   -- identificador legible AG-000001
  nombre_comercial     TEXT NOT NULL,
  razon_social         TEXT,
  entidad              TEXT NOT NULL DEFAULT 'establecimiento', -- 'empresa' | 'establecimiento' | 'sucursal'
  grupo_clave          TEXT,                   -- razón social normalizada: agrupa sucursales
  tipo                 TEXT NOT NULL DEFAULT 'otro', -- agrotienda | distribuidor | mascotas | veterinaria | ganadero | otro
  pais                 TEXT NOT NULL DEFAULT 'España',
  provincia            TEXT,
  localidad            TEXT,
  cp                   TEXT,
  direccion            TEXT,
  web_url              TEXT,
  maps_url             TEXT,
  telefono             TEXT,                   -- solo teléfono comercial público
  email                TEXT,                   -- solo email comercial público
  facebook_url         TEXT,
  instagram_url        TEXT,
  otras_redes          TEXT,
  valoracion           REAL,
  num_resenas          INTEGER,
  -- Resultado de la última auditoría (copiado para filtrar rápido)
  score                INTEGER,                -- 0-100, NULL si no hay auditoría
  score_min            INTEGER,
  score_max            INTEGER,
  score_definitivo     INTEGER NOT NULL DEFAULT 0,
  cobertura            INTEGER,                -- % de puntos con dato
  confianza            TEXT,                   -- alta | media | baja
  oportunidad          TEXT,                   -- muy_alta | alta | media | baja
  segmentos            TEXT,                   -- JSON ["A","C"]
  deficiencias         TEXT,                   -- JSON
  servicio_recomendado TEXT,                   -- JSON {altas:[...], cuotas:[...]}
  necesidad_principal  TEXT,
  argumento            TEXT,
  ticket_inicial       REAL,
  mrr_potencial        REAL,
  prioridad            TEXT,                   -- alta | media | baja | datos
  fecha_auditoria      TEXT,
  -- Comercial
  estado               TEXT NOT NULL DEFAULT 'pendiente_investigar',
  autorizacion_contacto TEXT NOT NULL DEFAULT 'sin_evaluar', -- sin_evaluar | no_autorizado | no_contactar | solicitud_entrante | consentimiento | relacion_previa
  ultimo_contacto      TEXT,
  proxima_accion       TEXT,
  proxima_accion_fecha TEXT,
  observaciones        TEXT,
  campana_id           INTEGER REFERENCES campanas(id),
  -- Procedencia y verificación
  fuente               TEXT,                   -- descripción de la fuente
  lote_id              INTEGER REFERENCES lotes(id),
  ref_origen           TEXT,                   -- id en el origen, si se necesita para trazar (nunca números de cuenta internos)
  verificacion         TEXT NOT NULL DEFAULT 'pendiente', -- pendiente | verificado | dudoso
  verificacion_nota    TEXT,
  clave_dedup          TEXT,
  duplicado_de         INTEGER REFERENCES establecimientos(id),
  created_at           TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at           TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at           TEXT
);
CREATE INDEX ix_est_estado ON establecimientos(estado);
CREATE INDEX ix_est_prov ON establecimientos(provincia);
CREATE INDEX ix_est_dedup ON establecimientos(clave_dedup);
CREATE INDEX ix_est_grupo ON establecimientos(grupo_clave);
CREATE INDEX ix_est_score ON establecimientos(score);

-- Cada auditoría guarda las respuestas por indicador con su evidencia y fuente.
CREATE TABLE auditorias (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  establecimiento_id INTEGER NOT NULL REFERENCES establecimientos(id),
  version_rubrica   TEXT NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'borrador', -- borrador | cerrada
  respuestas        TEXT NOT NULL,             -- JSON {indicador: {v:'si'|'parcial'|'no'|'nd', ev:'', url:'', f:'AAAA-MM-DD', auto:bool}}
  resultado         TEXT,                      -- JSON calculado
  auto_web          TEXT,                      -- JSON de la revisión automática de la web
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_aud_est ON auditorias(establecimiento_id);

-- Actividad comercial y tareas de seguimiento.
CREATE TABLE actividades (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  establecimiento_id INTEGER REFERENCES establecimientos(id),
  tipo              TEXT NOT NULL,             -- nota | llamada | whatsapp | email | visita | demo | propuesta | estado | tarea
  descripcion       TEXT,
  resultado         TEXT,
  fecha             TEXT NOT NULL DEFAULT (datetime('now')),
  vence             TEXT,                      -- tareas
  hecha             INTEGER NOT NULL DEFAULT 0,
  cuenta_contacto   INTEGER NOT NULL DEFAULT 0 -- 1 si es un contacto real con el establecimiento
);
CREATE INDEX ix_act_est ON actividades(establecimiento_id);
CREATE INDEX ix_act_vence ON actividades(vence, hecha);

CREATE TABLE campanas (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre       TEXT NOT NULL,
  canal        TEXT NOT NULL,                  -- directa | newsletter | google_ads | meta_ads | organico | referido
  estado       TEXT NOT NULL DEFAULT 'borrador', -- borrador | aprobada | activa | pausada | terminada
  inicio       TEXT,
  fin          TEXT,
  presupuesto  REAL,
  impresiones  INTEGER,
  clics        INTEGER,
  envios       INTEGER,
  aperturas    INTEGER,
  bajas        INTEGER,
  notas        TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Gastos reales (publicidad, infraestructura, herramientas…).
CREATE TABLE gastos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha       TEXT NOT NULL,
  concepto    TEXT NOT NULL,
  categoria   TEXT NOT NULL,                   -- publicidad | infraestructura | herramientas | captacion | otros
  importe     REAL NOT NULL,
  campana_id  INTEGER REFERENCES campanas(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Contratos reales firmados con clientes.
CREATE TABLE contratos (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  establecimiento_id INTEGER NOT NULL REFERENCES establecimientos(id),
  alta               TEXT,                     -- local | web | catalogo | NULL
  importe_alta       REAL NOT NULL DEFAULT 0,
  plan               TEXT,                     -- visible | activo | impulso | NULL
  cuota              REAL NOT NULL DEFAULT 0,
  mantenimiento      REAL NOT NULL DEFAULT 0,
  forma_pago         TEXT NOT NULL DEFAULT 'mensual', -- mensual | trimestral | anual
  inicio             TEXT NOT NULL,
  fin                TEXT,                     -- baja
  estado             TEXT NOT NULL DEFAULT 'en_desarrollo', -- en_desarrollo | activo | baja
  horas_estimadas    REAL,
  horas_reales       REAL,
  notas              TEXT,
  created_at         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_con_est ON contratos(establecimiento_id);

-- Configuración e hipótesis (clave/valor JSON).
CREATE TABLE config (
  clave  TEXT PRIMARY KEY,
  valor  TEXT NOT NULL,
  nota   TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Trabajos por lotes reanudables (auditoría automática, etc.).
CREATE TABLE trabajos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo        TEXT NOT NULL,
  estado      TEXT NOT NULL DEFAULT 'pendiente', -- pendiente | en_curso | pausado | terminado | error
  ids         TEXT NOT NULL,                   -- JSON lista de establecimientos
  cursor      INTEGER NOT NULL DEFAULT 0,
  ok          INTEGER NOT NULL DEFAULT 0,
  fallos      INTEGER NOT NULL DEFAULT 0,
  log         TEXT,                            -- JSON últimas incidencias
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Caché de comprobaciones externas (evita repetir peticiones a la misma URL).
CREATE TABLE cache_web (
  url        TEXT PRIMARY KEY,
  resultado  TEXT NOT NULL,
  fecha      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Registro de modificaciones.
CREATE TABLE registro (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha     TEXT NOT NULL DEFAULT (datetime('now')),
  usuario   TEXT NOT NULL,
  entidad   TEXT NOT NULL,
  entidad_id INTEGER,
  accion    TEXT NOT NULL,
  cambios   TEXT
);
CREATE INDEX ix_reg_ent ON registro(entidad, entidad_id);

-- Intentos de acceso (limitación por fuerza bruta). Se guarda un hash de la IP, no la IP.
CREATE TABLE accesos (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash  TEXT NOT NULL,
  ok       INTEGER NOT NULL,
  fecha    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_acc ON accesos(ip_hash, fecha);

-- Hipótesis iniciales (editables en Configuración). Todas marcadas como hipótesis.
INSERT INTO config (clave, valor, nota) VALUES
 ('precios', '{"altas":{"local":190,"web":550,"catalogo":750},"planes":{"visible":49,"activo":150,"impulso":280},"mantenimiento":{"web":15,"catalogo":29},"permanencia_meses":3}', 'Precios aprobados Fase 2 (30/11/2026) y publicados en la web. Sin IVA.'),
 ('hipotesis', '{"horas_alta":{"local":3,"web":10,"catalogo":20},"horas_mes":{"visible":2,"activo":5,"impulso":10,"mantenimiento_web":0.5,"mantenimiento_catalogo":1},"coste_hora_propio":0,"coste_hora_cm":17,"cm_externa":false,"churn_mensual":0.05,"cuota_autonomo":200,"infra_mes":0,"herramientas_mes":0,"meses_objetivo":2,"clientes_objetivo":10,"presupuesto_ads_mes":200}', 'HIPÓTESIS: horas de la Fase 2, churn, cuota de autónomo (confirmar con gestoría).'),
 ('objetivos', '{"clientes_60_dias":10,"diagnosticos_validacion":10}', 'Objetivos iniciales del lanzamiento (hipótesis).');
