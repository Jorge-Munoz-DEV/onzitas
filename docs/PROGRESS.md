# PROGRESS — OnZitas

## Estado actual
- **Fase:** 0
- **Última tarea terminada:** `T-009`
- **Tarea en curso:** `T-009b`
- **Rama actual:** `fase-0-base`
- **Último commit de tarea:** `T-009: add PWA webmanifest, icons, service worker, and mobile panel shell`
- **Herramienta y modelo de la última sesión:** Antigravity (Gemini 4 Carbon) — ejecución de T-009

## Siguiente paso exacto
Implementar **T-009b**: maquetas estáticas interactivas de las 5 pantallas clave según `SPEC` §12 (`Hoy`, `Cola`, `Atención en curso`, `Landing pública` y `Reservar`) consumiendo `copy.ts` y `theme.ts`, incluyendo estados vacíos accionables y skeletons.

## Trabajo a medias (diff mocho)
- **Commit WIP:** ninguno
- **Archivos tocados:** ninguno pendiente; T-009 está completo y comprometido.
- **Qué falta:** nada de T-009.
- **Cómo probar lo hecho:** `pnpm verify` y `pnpm test:e2e` verifican el manifiesto PWA, iconos PNG, `/sw.js` y navegación del shell móvil sin errores de consola.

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
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-008` — contrato `VerticalDefinition` (`manifest.ts`, `copy.ts`, `theme.ts`), `registry.ts`, verticales `barber` y `demo_minimal`, decisión `D-010` y suite automática de contrato (55+ claves de copy, 6 plantillas WhatsApp con `BAJA` y 13 pares de contraste WCAG AA ≥ 4.5:1) en verde.
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-009` — `manifest.webmanifest` conectado a `BRAND`, iconos PNG (192/512/180), `/sw.js` registrado y `PanelShell` móvil (`max-w-[480px]`) con cápsula inferior flotante oscura (`Hoy`, `Agenda`, `(+)`, `Servicios`, `Perfil`); pruebas unitarias, E2E y `pnpm verify` en verde.

## Bitácora (la más reciente arriba)
- `2026-12-07` — `T-009` — PWA instalable (`manifest.webmanifest`, iconos PNG y service worker mínimo) + shell móvil del panel con menú inferior flotante oscuro y modal rápido `(+)`.
- `2026-12-07` — `T-008` — Contrato `VerticalDefinition`, registro tipado, vertical `barber` completa, `demo_minimal` de prueba y suite automática de copys, plantillas y contraste WCAG AA.
- `2026-12-07` — `T-007` — Contratos puros `Clock`, `FileStorage` y `MessageProvider` + adaptadores reales/dobles + bucket `public-media` con RLS por `uuid` de negocio y suite de integración contra Supabase local.
- `2026-12-06` — `T-006` — Login por enlace mágico con Supabase Auth, callback PKCE/OTP, guardia en middleware y servidor, botón de cerrar sesión y prueba E2E móvil contra Supabase local y Mailpit.
- `2026-12-06` — `T-005` — Políticas tenant RLS en todas las tablas y API RPC pública por slug/token; profesional A queda aislado de B y `anon` sin privilegios directos sobre tablas. Verificado en Supabase CLI local.
- `2026-12-06` — `T-004` — Migración inicial con las 17 tablas, extensiones, restricciones e índices de la especificación.
- `2026-12-06` — `T-003` — Reglas de arquitectura y neutralidad de oficio automatizadas en `pnpm verify`.
- `2026-12-06` — `T-002` — Vitest, Playwright móvil, Supabase local y workflow CI configurados.
- `2026-12-06` — `T-001` — Proyecto Next.js 15.5 + TypeScript estricto + Tailwind CSS + `src/config/brand.ts` (`OnZitas`) + capas `core/adapters/verticals/app` + `pnpm verify` en verde.
- `2026-12-06` — `DOC-001` — Documentación inicial completa (`AGENTS.md`, `docs/SPEC.md`, `docs/PLAN.md`, `docs/DECISIONES.md`, `docs/playbooks/*` y `docs/PROMPTS.md`) lista para iniciar Fase 0.
