# AgroGrow Digital Score · rúbrica v1 (14/12/2026)

28 indicadores, 100 puntos. La rúbrica completa (criterios de Sí / Parcial / No y fuente de cada indicador) está en `src/scoring.ts` y se ve en la pestaña Auditoría de cada ficha.

| Bloque | Puntos | Indicadores |
|---|---|---|
| Google y posicionamiento local | 25 | G1 ficha (8, esencial) · G2 información (5) · G3 horarios y contacto (4) · G4 fotos (4) · G5 visibilidad local documentada (4) |
| Calidad de la web | 25 | W1 web propia (7, esencial) · W2 diseño y actualización (4) · W3 móvil (4) · W4 rendimiento (4) · W5 navegación (3) · W6 HTTPS (3) |
| Catálogo digital | 20 | C1 existe (6, esencial) · C2 categorías (4) · C3 fichas (4) · C4 imágenes y descripciones (4) · C5 promociones (2) |
| Contacto y conversión | 15 | K1 WhatsApp (4, esencial) · K2 teléfono (3) · K3 formulario (2) · K4 pedidos (3) · K5 llamadas a la acción (3) |
| Redes sociales | 10 | R1 presencia FB/IG (3, esencial) · R2 actualización (3) · R3 calidad (2) · R4 frecuencia (2) |
| Reputación | 5 | P1 valoración (2) · P2 número y actualidad (2) · P3 respuestas (1) |

## Reglas
- **Sí** = 100 % · **Parcial** = 50 % · **No** = 0 (deficiencia comprobada) · **Sin dato** = no suma ni resta.
- **Dependencias**: si G1, W1, C1 o R1 son «No», sus indicadores dependientes son «No» por consecuencia (no hay ficha → no hay fotos en la ficha).
- **Cobertura** = puntos con dato ÷ 100.
- **Score definitivo** solo si cobertura ≥ 70 % y están los 5 esenciales. Si no, **rango provisional** [mínimo, máximo] (lo pendiente a 0 % o a 100 %).
- **Confianza**: alta (cobertura ≥ 85 % y esenciales), media (definitivo), baja (provisional).
- **Oportunidad**: 0-30 muy alta · 31-50 alta · 51-75 media · 76-100 baja (con el punto medio del rango si es provisional).

## Segmentos (un establecimiento puede tener varios)
A sin ficha de Google · B ficha mejorable (parcial o < 18/25) · C sin web localizada · D web obsoleta (actualización, móvil o HTTPS en «No», o < 13/25) · E web sin catálogo · F web profesional (≥ 18/25, sin D ni E).

## Recomendación (precios publicados, sin IVA)
- A o B → Arranque Local 190 € + Visible 49 €/mes.
- C, D o E → Web con catálogo 750 € + 29 €/mes (agrotiendas, distribuidores, mascotas o segmento E) o Web 550 € + 15 €/mes (resto).
- F, o redes flojas sin otra necesidad → Activo 150 €/mes.
- Ticket = suma de altas. Recurrente = suma de cuotas. Son potenciales, no previsiones.
- Prioridad: «faltan datos» si la confianza es baja; alta si la oportunidad es muy alta o alta; media sube a alta si hay ≥ 20 reseñas recientes (negocio activo).
- Argumento: frases construidas solo con los «No» y «Parcial» comprobados.

## Automatizado frente a manual
- Automático (propuesta, siempre revisable): W1, W2 (año de ©), W3 (viewport), W6 (HTTPS y redirección), K1, K2, K3, R1 (enlaces en la web), C1/C3 (enlaces de catálogo), W4 con PageSpeed si hay clave.
- Manual: G1-G5 y P1-P3 (Google Maps), R2-R4 (perfiles), W5 y diseño de W2.
