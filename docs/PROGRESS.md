# PROGRESS — OnZitas

## Estado actual
- **Fase:** 0
- **Última tarea terminada:** `T-009b`
- **Tarea en curso:** `T-010` *(preparación local 100 % terminada; pendiente de claves remotas del dueño)*
- **Rama actual:** `fase-0-base`
- **Último commit de tarea:** `WIP(T-010): prepare Zod env validation, .env.example, health check, and remote setup guide`
- **Herramienta y modelo de la última sesión:** Antigravity (Gemini 4 Carbon) — ejecución de `T-006`, `T-007`, `T-008`, `T-009`, `T-009b` y preparación completa de `T-010`

## Siguiente paso exacto
Completar el paso asistido de **T-010** en cuanto el dueño entregue o configure las variables remotas siguiendo `docs/playbooks/deploy-t010.md`:
1. Empujar migraciones al proyecto remoto de Supabase (`supabase link` + `supabase db push`).
2. Configurar las variables en Vercel y verificar `GET https://<dominio>/api/health` (`supabaseConnected: true`) + login por enlace mágico.
3. Marcar `[x]` en **T-010**, hacer revisión ciega de cierre de Fase 0, fusionar `fase-0-base` → `main` y abrir `fase-1-perfil` (`T-011`).

## Variables que debe entregar el dueño para cerrar `T-010`
- `NEXT_PUBLIC_APP_URL` — URL pública HTTPS del despliegue en Vercel (ej. `https://onzitas.vercel.app` o `https://onzitas.co`).
- `NEXT_PUBLIC_SUPABASE_URL` — URL HTTPS del proyecto remoto de Supabase (`https://<project-ref>.supabase.co`).
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — clave `anon` / `publishable` del proyecto remoto de Supabase.
- `SUPABASE_SERVICE_ROLE_KEY` — clave `service_role` de Supabase (**exclusiva de servidor, jamás `NEXT_PUBLIC_`**).
- `CRON_SECRET` — secreto aleatorio de mínimo 32 caracteres (`openssl rand -hex 32`, **exclusivo de servidor**).
- `MESSAGE_PROVIDER` — `simulator` para el arranque del MVP.
- Además, `PROJECT_REF` (y contraseña de BD si se ejecuta desde CLI) para `supabase link` + `supabase db push`.

## Trabajo a medias (diff mocho)
- **Commit WIP:** `WIP(T-010): prepare Zod env validation, .env.example, health check, and remote setup guide`
- **Archivos tocados:** `.env.example`, `src/config/env.ts`, `src/config/server-env.ts`, `src/config/env.test.ts`, `src/app/api/health/route.ts`, `scripts/verify-env.mjs`, `docs/playbooks/deploy-t010.md`, `e2e/home.spec.ts`, `package.json`.
- **Qué falta:** únicamente vincular el proyecto remoto de Supabase y la URL remota de Vercel con las credenciales del dueño.
- **Cómo probar lo hecho:** `pnpm verify`, `pnpm test:e2e` y `pnpm run env:check`.

## Bloqueos y tareas saltadas
- **T-010 (bloqueo externo esperado):** esperando credenciales de Vercel y Supabase remoto del dueño para ejecutar el vínculo remoto y cerrar Fase 0.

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
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-009b` — 5 maquetas interactivas en `/admin/maquetas` (`Hoy`, `Cola`, `Atención en curso`, `Landing pública` y `Reservar`) con selector de vertical y estados poblado/vacío/skeleton; zonas táctiles ≥ 48 px verificadas en Playwright móvil y `pnpm verify` en verde.
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `WIP(T-010)` — `.env.example`, validación Zod (`env.ts` + `server-env.ts` con bloqueo anti-fuga `NEXT_PUBLIC_*`), `pnpm env:check`, `GET /api/health` y guía `docs/playbooks/deploy-t010.md` listos y verificados en local (`pnpm verify` y `pnpm test:e2e` en verde).

## Bitácora (la más reciente arriba)
- `2026-12-07` — `WIP(T-010)` — Validación Zod de entorno público/servidor, `.env.example`, `/api/health`, `scripts/verify-env.mjs` y guía de despliegue `docs/playbooks/deploy-t010.md` listos a la espera de claves remotas del dueño.
- `2026-12-07` — `T-009b` — Las 5 maquetas clave interactivas en `/admin/maquetas` consumiendo `copy.ts` y `theme.ts`, estados vacíos accionables, skeletons, zonas táctiles ≥ 48 px y conmutador de vertical en vivo.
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
