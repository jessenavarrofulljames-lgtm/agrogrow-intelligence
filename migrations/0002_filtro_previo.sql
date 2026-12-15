-- Filtro previo a la auditoría (piloto 15/12/2026): NULL = apto; 'persona_fisica' | 'no_comercio'.
ALTER TABLE establecimientos ADD COLUMN filtro_previo TEXT;
CREATE INDEX ix_est_filtro ON establecimientos(filtro_previo);
