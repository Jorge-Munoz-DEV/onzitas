# PROGRESS — OnZitas

## Estado actual
- **Fase:** 0
- **Última tarea terminada:** `T-004`
- **Tarea en curso:** `T-005`
- **Rama actual:** `fase-0-base`
- **Herramienta y modelo de la última sesión:** Antigravity — ejecución Fase 0

## Siguiente paso exacto
Implementar **T-002**: configurar Vitest, Playwright (perfil móvil), `supabase/config.toml` para Supabase CLI local y el workflow de GitHub Actions que ejecuta `pnpm verify`.

## Trabajo a medias (diff mocho)
- **Commit WIP:** ninguno
- **Archivos tocados:** migración inicial SQL y configuración Supabase local.
- **Qué falta:** iniciar `T-005` (políticas RLS, RPC públicas y pruebas de aislamiento).
- **Cómo probar lo hecho:** `pnpm dlx supabase db reset` aplica la migración; `pnpm verify` valida el proyecto.

## Bloqueos y tareas saltadas
- Ninguno.

## Cuota (registro por sesión)
- `2026-12-06` — Antigravity — arranque Fase 0 (`T-001` completada).
- `2026-12-06` — Codex — `T-002` — Vitest y Playwright móvil configurados, config local de Supabase y CI con `pnpm verify`; `pnpm verify` y `pnpm test:e2e` pasan.
- `2026-12-06` — Codex — `T-003` — reglas automáticas de lenguaje vertical y aislamiento de imports en `src/core/`; `pnpm verify` pasa y las pruebas semilla verifican que cada regla detecta infracciones.
- `2026-12-06` — Codex — `T-004` — migración inicial con las 17 tablas, extensiones, restricciones, índices, timestamps, triggers y RLS habilitado; `supabase db reset` y `pnpm verify` pasan.

## Bitácora (la más reciente arriba)
- `2026-12-06` — `T-001` — Proyecto Next.js 15.5 + TypeScript estricto + Tailwind CSS + `src/config/brand.ts` (`OnZitas`) + capas `core/adapters/verticals/app` + `pnpm verify` en verde.
- `2026-12-06` — `DOC-001` — Documentación inicial completa (`AGENTS.md`, `docs/SPEC.md`, `docs/PLAN.md`, `docs/DECISIONES.md`, `docs/playbooks/*` y `docs/PROMPTS.md`) lista para iniciar Fase 0.
