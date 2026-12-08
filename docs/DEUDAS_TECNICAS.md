# DEUDAS TÉCNICAS — OnZitas

Registro centralizado y auditable de toda deuda técnica detectada durante el desarrollo o en auditorías entre sesiones.
Regla operativa: **no introducir deuda evitable en la tarea actual**; toda deuda legítima que dependa de una tarea/fase posterior debe quedar registrada aquí con archivo exacto y tarea de cierre.

---

## Deudas abiertas

| ID | Origen | Archivo / ubicación | Descripción e impacto | Cuándo cerrarla |
| --- | --- | --- | --- | --- |
| `DT-014-ISR` | `T-011` / `T-012` | `src/app/[slug]/page.tsx` | Actualmente exporta `dynamic = 'force-dynamic'` y usa `createSupabaseServerClient()` (que lee `cookies()`), además de no incluir aún el bloque ligero de estado en vivo ni el CTA fijo `"Reservar"`. Impide caché ISR y penalizaría Lighthouse móvil. | **`T-014`** (siguiente tarea inmediata en Fase 1) |
| `DT-015-SLUG-LIVE` | `T-011` | `src/app/onboarding/onboarding-wizard.tsx`, `src/core/onboarding/slug.ts` | La validación de `slug` en el paso 1 chequea regex/reservadas en local, pero la unicidad contra BD solo se comprueba al enviar el paso 3 (falta chequeo en tiempo real mientras escribe y cobertura exhaustiva de rutas reservadas). | **`T-015`** (Fase 1) |
| `DT-012-QR` | `T-012` (`D-012`) | `src/app/(panel)/perfil/profile-editor.tsx` | El código QR descargable del profesional apunta temporalmente a `/{slug}` porque la ruta `/{slug}/cola` aún no existe. | **`T-024`** (Fase 3 — Cola virtual) |
| `DT-FASE1-REMOTE` | Fase 1 | `supabase/migrations/20261207000000_*.sql`, `001000_*.sql`, `002000_*.sql` | Las migraciones y commits de `fase-1-perfil` están verificados en Supabase local, pero pendientes de `supabase db push --remote` y despliegue en producción hasta cerrar y auditar la Fase 1. | **Cierre de Fase 1** (antes de merge `fase-1-perfil` → `main`) |
| `DT-AUD-ORIGIN` | Auditoría Fase 0 (`A-2`) | `src/adapters/supabase/middleware.ts`, `src/app/auth/callback/route.ts`, `src/app/login/actions.ts` | En producción conviene anclar el origen de redirecciones y `emailRedirectTo` directamente a `NEXT_PUBLIC_APP_URL` en vez de confiar en encabezados `Origin` / `X-Forwarded-Host`. | **Cierre de Fase 1** (revisión previa a merge a `main`) |
| `DT-AUD-HEALTH-ENV` | Auditoría Fase 0 (`M-5`) | `src/app/api/health/route.ts`, `scripts/verify-env.mjs` | `/api/health` responde HTTP `200` (`supabaseConfigured: false`) si faltan variables públicas en vez de `503`, y `scripts/verify-env.mjs` debe compartir la validación condicional de `whatsapp_cloud`. | **Cierre de Fase 1** / **`T-037`** |
| `DT-AUD-MSG-RACE` | Auditoría Fase 0 (`M-2`) | `src/adapters/messaging/simulator-message-provider.ts` | `send()` hace `SELECT` + `INSERT` sobre `message_log`; si dos envíos idénticos corren en paralelo y el segundo recibe `23505` (`unique_violation`), debe tratarlo como `deduplicated: true` en lugar de `failed`. | **`T-034` / `T-035`** (Fase 5 — Motor de mensajería) |
| `DT-AUD-NEW-VERT-SQL` | Revisión `T-011` | `supabase/migrations/20261207000000_atomic_professional_onboarding.sql`, `docs/playbooks/new-vertical.md` | `complete_professional_onboarding` valida `p_vertical in ('barber', 'demo_minimal')` en SQL; documentar en `new-vertical.md` que al añadir verticales comerciales en v2 se debe actualizar esa lista o tabla catálogo. | **`T-042`** (Documentación final) |

---

## Deudas resueltas

| ID | Detectada en | Resuelta en | Qué se corrigió |
| --- | --- | --- | --- |
| `DT-AUD-C1-FKS` | Auditoría Fase 0 (`C-1`, `A-1`, `M-1`, `B-1`) | `T-010` (`20261206003000_phase0_security_and_spec_hardening.sql`) | Se migraron las FKs entre entidades a llaves compuestas `(business_id, id)`, triggers anti-cruce en tablas ítem, RLS con `user_id = auth.uid()` en `professionals` e índices completos de `SPEC` §15. |
| `DT-012-VITE-WARNING` | `T-012` | `T-013` | Se renombraron `vitest.config.ts` y `vitest.integration.config.ts` a `.mts`, eliminando el warning de cargador ESM nativo en cada corrida de `pnpm verify`. |
| `DT-012-TOUCH-44PX` | Revisión `T-012` | `T-013` | Se subieron los botones/enlaces con `min-h-11` (44 px) en `profile-editor.tsx` y `src/app/[slug]/page.tsx` a `min-h-12` (48 px) para cumplir `SPEC` §1 y §12. |
| `DT-012-IMG-DUP` | Revisión `T-012` / `T-013` | `T-013` | Se extrajo `compressImageForUpload` a `src/app/_lib/compress-image.ts` para reutilizarlo entre `Perfil` y `Servicios` sin duplicar código. |
| `DT-E2E-LINT` | Auditoría Fase 0 (`M-4`) | `T-013` | Se incluyó `e2e/` dentro de `pnpm lint` (`eslint src e2e`). |
