# PROGRESS — OnZitas

## Estado actual
- **Fase:** 0
- **Última tarea terminada:** `T-002`
- **Tarea en curso:** `T-003`
- **Rama actual:** `fase-0-base`
- **Herramienta y modelo de la última sesión:** Antigravity — ejecución Fase 0

## Siguiente paso exacto
Implementar **T-002**: configurar Vitest, Playwright (perfil móvil), `supabase/config.toml` para Supabase CLI local y el workflow de GitHub Actions que ejecuta `pnpm verify`.

## Trabajo a medias (diff mocho)
- **Commit WIP:** ninguno
- **Archivos tocados:** Vitest, Playwright móvil, prueba semilla, `supabase/config.toml`, workflow CI y scripts de `package.json`.
- **Qué falta:** iniciar `T-003` (reglas automáticas de arquitectura y léxico).
- **Cómo probar lo hecho:** `pnpm verify`; `pnpm test:e2e` ejecuta la prueba móvil.

## Bloqueos y tareas saltadas
- Ninguno.

## Cuota (registro por sesión)
- `2026-12-06` — Antigravity — arranque Fase 0 (`T-001` completada).
- `2026-12-06` — Codex — `T-002` — Vitest y Playwright móvil configurados, config local de Supabase y CI con `pnpm verify`; `pnpm verify` y `pnpm test:e2e` pasan.

## Bitácora (la más reciente arriba)
- `2026-12-06` — `T-001` — Proyecto Next.js 15.5 + TypeScript estricto + Tailwind CSS + `src/config/brand.ts` (`OnZitas`) + capas `core/adapters/verticals/app` + `pnpm verify` en verde.
- `2026-12-06` — `DOC-001` — Documentación inicial completa (`AGENTS.md`, `docs/SPEC.md`, `docs/PLAN.md`, `docs/DECISIONES.md`, `docs/playbooks/*` y `docs/PROMPTS.md`) lista para iniciar Fase 0.
