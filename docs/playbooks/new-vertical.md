# Playbook: Agregar una nueva vertical

En **OnZitas (v1)** todas las verticales comparten exactamente las mismas pantallas, rutas y tablas. Una vertical solo define sus metadatos y servicios sugeridos (`manifest.ts`), sus textos en español (`copy.ts`) y su paleta/tokens visuales (`theme.ts`).

## Pasos para crear una vertical nueva (ej. `nails`, `hair_women` o `spa`)
1. Duplica la carpeta `src/verticals/demo_minimal/` como `src/verticals/<clave>/` (usa `snake_case` en inglés, ej. `nails`, `hair_women`, `spa`).
2. Edita los tres archivos obligatorios cumpliendo `VerticalDefinition`:
   - `manifest.ts`: `key`, nombre legible de la vertical y lista de servicios iniciales sugeridos para el onboarding (nombre en español, `durationMin` y `suggestedPriceCop` entero).
   - `copy.ts`: términos del profesional (singular/plural), cliente, atención, cola, etiquetas de botones, estados vacíos y las 6 plantillas de WhatsApp con todas sus variables requeridas y pie de `BAJA`.
   - `theme.ts`: variables CSS de fondo, superficie, color primario, acento y estados cuidando contraste WCAG AA (≥ 4.5:1).
3. Registra la nueva vertical en `src/verticals/registry.ts`.
4. **Prohibido modificar `src/core/`, `src/adapters/` ni otras carpetas dentro de `src/verticals/`.** Tampoco agregues campos `extra` ni `flow.ts` en la v1.
5. **Actualiza la validación SQL de la vertical (deuda `DT-AUD-NEW-VERT-SQL`):** en una migración nueva, amplía la lista permitida de `public.complete_professional_onboarding` (`p_vertical in ('barber', 'demo_minimal', '<nueva_clave>')`). La lista vive embebida en la función (migración `20261218000000_phase6_review_hardening.sql`); no edites migraciones ya aplicadas. En la v2, cuando existan varias verticales comerciales, esta lista debe migrarse a una tabla catálogo o restricción `CHECK` mantenida junto al registro TS. Añade el nuevo valor también en las pruebas pgTAP de onboarding.
6. Ejecuta `SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase db reset`, `pnpm test:db` y `pnpm verify` completos; si tocaste pantallas o datos, agrega o ajusta la prueba de integración multi-vertical y el E2E correspondiente.
7. Verifica que en la nueva carpeta no haya quedado ninguna palabra propia de otra vertical (como `"barbero"`, `"corte de barba"`, etc.) y que las 6 plantillas de WhatsApp incluyan todas las variables requeridas y el pie de `BAJA`.
