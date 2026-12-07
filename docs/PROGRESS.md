# PROGRESS — OnZitas

## Estado actual
- **Fase:** 0
- **Última tarea terminada:** `T-007`
- **Tarea en curso:** `T-008`
- **Rama actual:** `fase-0-base`
- **Último commit de tarea:** `T-007: add Clock, FileStorage, and MessageProvider contracts and adapters`
- **Herramienta y modelo de la última sesión:** Antigravity (Gemini 4 Carbon) — ejecución de T-007

## Siguiente paso exacto
Implementar **T-008**: contrato `VerticalDefinition` (`manifest.ts`, `copy.ts`, `theme.ts`) + `registry.ts` + vertical `barber` completa + vertical mínima `demo_minimal` + prueba automática de contrato.

## Trabajo a medias (diff mocho)
- **Commit WIP:** ninguno
- **Archivos tocados:** ninguno pendiente; T-007 está completo y comprometido.
- **Qué falta:** nada de T-007.
- **Cómo probar lo hecho:** `pnpm verify` ejecuta reglas de arquitectura, lint, tipos, pruebas unitarias con dobles, pruebas SQL pgTAP (incluyendo Storage RLS), pruebas de integración contra Supabase local y build de producción.

## Bloqueos y tareas saltadas
- Ninguno.

## Cuota (registro por sesión)
- `2026-12-06` — Antigravity — arranque Fase 0 (`T-001` completada).
- `2026-12-06` — Codex — `T-002` — Vitest y Playwright móvil configurados, config local de Supabase y CI con `pnpm verify`; `pnpm verify` y `pnpm test:e2e` pasan.
- `2026-12-06` — Codex — `T-003` — reglas automáticas de lenguaje vertical y aislamiento de imports en `src/core/`; `pnpm verify` pasa y las pruebas semilla verifican que cada regla detecta infracciones.
- `2026-12-06` — Codex — `T-004` — migración inicial con las 17 tablas, extensiones, restricciones, índices, timestamps, triggers y RLS habilitado; `supabase db reset` y `pnpm verify` pasan.
- `2026-12-06` — Codex — `T-005` — RLS por negocio en las 17 tablas, RPC públicas limitadas por `slug`/`access_token`, 14 pruebas SQL pgTAP, `test:db` integrado en `pnpm verify` y CI con Supabase local; `supabase db reset`, `supabase test db` y `pnpm verify` pasan.
- `2026-12-06` — Antigravity (Gemini 4 Carbon) — `T-006` — login por enlace mágico (`@supabase/ssr`), `/auth/callback`, middleware + guardia de rutas privadas, vista autenticada inicial `/hoy` con `SignOutButton`, pruebas unitarias y E2E Playwright contra Supabase local + Mailpit en verde.
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-007` — contratos `Clock`, `FileStorage` (≤ 2 MB, JPEG/PNG/WebP, rutas seguras por `uuid`) y `MessageProvider` en `src/core/`; `SystemClock`, `FakeClock`, `InMemoryFileStorage`, `SupabaseFileStorage`, `SimulatorMessageProvider` y migración de bucket `public-media` con RLS por tenant; pruebas unitarias, pgTAP e integración en verde.

## Bitácora (la más reciente arriba)
- `2026-12-07` — `T-007` — Contratos puros `Clock`, `FileStorage` y `MessageProvider` + adaptadores reales/dobles + bucket `public-media` con RLS por `uuid` de negocio y suite de integración contra Supabase local.
- `2026-12-06` — `T-006` — Login por enlace mágico con Supabase Auth, callback PKCE/OTP, guardia en middleware y servidor, botón de cerrar sesión y prueba E2E móvil contra Supabase local y Mailpit.
- `2026-12-06` — `T-005` — Políticas tenant RLS en todas las tablas y API RPC pública por slug/token; profesional A queda aislado de B y `anon` sin privilegios directos sobre tablas. Verificado en Supabase CLI local.
- `2026-12-06` — `T-004` — Migración inicial con las 17 tablas, extensiones, restricciones e índices de la especificación.
- `2026-12-06` — `T-003` — Reglas de arquitectura y neutralidad de oficio automatizadas en `pnpm verify`.
- `2026-12-06` — `T-002` — Vitest, Playwright móvil, Supabase local y workflow CI configurados.
- `2026-12-06` — `T-001` — Proyecto Next.js 15.5 + TypeScript estricto + Tailwind CSS + `src/config/brand.ts` (`OnZitas`) + capas `core/adapters/verticals/app` + `pnpm verify` en verde.
- `2026-12-06` — `DOC-001` — Documentación inicial completa (`AGENTS.md`, `docs/SPEC.md`, `docs/PLAN.md`, `docs/DECISIONES.md`, `docs/playbooks/*` y `docs/PROMPTS.md`) lista para iniciar Fase 0.
