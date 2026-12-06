# PROGRESS — OnZitas

## Estado actual
- **Fase:** 0
- **Última tarea terminada:** `T-003`
- **Tarea en curso:** `T-004`
- **Rama actual:** `fase-0-base`
- **Herramienta y modelo de la última sesión:** Antigravity — ejecución Fase 0

## Siguiente paso exacto
Implementar **T-002**: configurar Vitest, Playwright (perfil móvil), `supabase/config.toml` para Supabase CLI local y el workflow de GitHub Actions que ejecuta `pnpm verify`.

## Trabajo a medias (diff mocho)
- **Commit WIP:** ninguno
- **Archivos tocados:** `scripts/verify-architecture.mjs`, sus pruebas Vitest, scripts de `package.json`, y estado del plan.
- **Qué falta:** iniciar `T-004` (migraciones SQL; tarea difícil).
- **Cómo probar lo hecho:** `pnpm verify` ejecuta y prueba las reglas léxicas y de arquitectura.

## Bloqueos y tareas saltadas
- Ninguno.

## Cuota (registro por sesión)
- `2026-12-06` — Antigravity — arranque Fase 0 (`T-001` completada).
- `2026-12-06` — Codex — `T-002` — Vitest y Playwright móvil configurados, config local de Supabase y CI con `pnpm verify`; `pnpm verify` y `pnpm test:e2e` pasan.
- `2026-12-06` — Codex — `T-003` — reglas automáticas de lenguaje vertical y aislamiento de imports en `src/core/`; `pnpm verify` pasa y las pruebas semilla verifican que cada regla detecta infracciones.

## Bitácora (la más reciente arriba)
- `2026-12-06` — `T-001` — Proyecto Next.js 15.5 + TypeScript estricto + Tailwind CSS + `src/config/brand.ts` (`OnZitas`) + capas `core/adapters/verticals/app` + `pnpm verify` en verde.
- `2026-12-06` — `DOC-001` — Documentación inicial completa (`AGENTS.md`, `docs/SPEC.md`, `docs/PLAN.md`, `docs/DECISIONES.md`, `docs/playbooks/*` y `docs/PROMPTS.md`) lista para iniciar Fase 0.
