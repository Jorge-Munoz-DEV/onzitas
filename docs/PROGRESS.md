# PROGRESS — OnZitas

## Estado actual
- **Fase:** 0
- **Última tarea terminada:** `T-009b`
- **Tarea en curso:** `T-010` *(preparación local verificada; paso remoto todavía pendiente)*
- **Rama actual:** `fase-0-base`
- **Último commit de tarea:** `6d46218` — `WIP(T-010): sync deployment verification status`
- **Herramienta y modelo de la última sesión:** Codex — verificación de despliegue y hardening de Fase 0

## Siguiente paso exacto
Completar el paso asistido de **T-010** siguiendo `docs/playbooks/deploy-t010.md`:
1. Obtener aprobación explícita para aplicar la migración `20261206003000_phase0_security_and_spec_hardening.sql` a producción. `supabase migration list --remote` confirma `000`, `010` y `020` aplicadas; `030` está pendiente.
2. Confirmar en Vercel las seis variables de Production/Preview/Development y promover la aplicación de `fase-0-base` a Production. El proyecto ya quedó con Framework Preset `Next.js`; el Preview de `fase-0-base` respondió correctamente en `/api/health` con `supabaseConnected: true`. La Production actual aún corresponde al commit documental de `main` (`aedfab7`) y falta validar su URL y el login.
3. Tras la revisión ciega obligatoria y `pnpm verify` verde, marcar `[x]` en **T-010**, fusionar `fase-0-base` → `main` y abrir `fase-1-perfil` (`T-011`).

## Variables de entorno de `T-010`
- `NEXT_PUBLIC_APP_URL=https://onzitas.vercel.app` — el dueño informó que las seis variables ya están creadas en los tres entornos; verificar que el valor sea correcto en Production.
- `NEXT_PUBLIC_SUPABASE_URL=https://uvhhsxqcvwztpkwurnak.supabase.co` — el Preview confirmó conexión a Supabase remoto.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` o `NEXT_PUBLIC_SUPABASE_ANON_KEY` — el Preview confirmó que la clave pública configurada permite conectar.
- `SUPABASE_SERVICE_ROLE_KEY` — el dueño informó que está configurada en Vercel en los tres entornos; el endpoint de salud no valida su valor.
- `CRON_SECRET` — el dueño informó que está configurada en Vercel en los tres entornos; el endpoint de salud no valida su valor.
- `MESSAGE_PROVIDER=simulator` — el endpoint de salud devolvió `simulator`.
- `PROJECT_REF=uvhhsxqcvwztpkwurnak` — CLI ya enlazado al proyecto; `db push --remote` requiere aprobación explícita.

## Trabajo a medias (diff mocho)
- **Commits WIP:** rama `fase-0-base` publicada y sincronizada con `origin`; incluye `99fd6d1` (workflow manual), `222b672` (Node 22), `f5bf589` (migración `030` y pruebas) y las actualizaciones de estado de despliegue/CI.
- **Archivos tocados:** `.github/workflows/verify.yml`, `package.json`, migración de hardening `supabase/migrations/20261206003000_phase0_security_and_spec_hardening.sql`, pruebas RLS de Storage y documentación T-010; la preparación de entorno y health check está en WIP anteriores.
- **Qué falta:** migración `030` no aplicada al remoto. El dueño confirmó que creó las seis variables en Vercel para Production, Preview y Development. Preview de `fase-0-base` respondió `{"ok":true,"brand":"OnZitas","messageProvider":"simulator","supabaseConfigured":true,"supabaseConnected":true}` en `/api/health`. Eso no valida `SUPABASE_SERVICE_ROLE_KEY` ni `CRON_SECRET`. Production aún está asociada a `main` con solo documentación y hay que desplegar/promover el código de `fase-0-base` antes de validar `https://onzitas.vercel.app/api/health` y login. `pnpm run env:check` local informa ausentes variables porque no están en el entorno local. CI manual `47900974976` terminó correctamente (`pnpm verify` verde); el check anterior de `888ebe5` falló con Vitest 5 en Node 20 (`Map.groupBy` no disponible), corregido al fijar Node 22.
- **Cómo probar lo hecho:** `SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase db reset && pnpm verify`; `pnpm run env:check` valida el entorno disponible localmente sin mostrar valores.

## Bloqueos y tareas saltadas
- **T-010:** el auto-review rechazó `supabase db push --remote` porque cambia el esquema de producción y exigió aprobación explícita. No se necesita Vercel CLI para la validación que el dueño realizó en el Dashboard. La rama `fase-0-base` está publicada y sincronizada con `origin`; `main` sigue en el commit documental inicial.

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
- `2026-12-07` — Codex — `f5bf589` (`WIP(T-010)`) — Migración de hardening `030` aplicada desde cero en local; 33 Vitest, 21 pgTAP, 2 integración y build pasan. El remoto tiene `000`–`020` y `030` pendiente según CLI; `/api/health` de Production devuelve 404. El auto-review no autorizó aplicar `030` a producción. Commit local listo para subir a `fase-0-base`.
- `2026-12-07` — Codex — `99fd6d1` (`WIP(T-010)`) — GitHub CI en `888ebe5` falló en Vitest 5 bajo Node 20 por `Map.groupBy`; CI y `engines.node` se elevaron a Node 22 y se agregó `workflow_dispatch` para ejecutar una verificación manual; local `pnpm verify` pasa completo.
- `2026-12-07` — Codex — `6d46218` — Rama `fase-0-base` subida; CI manual `47900974976` pasa completo y Vercel reporta deployment completado, pero Production `/api/health` responde 404. `main` no se ha fusionado.
- `2026-12-07` — Codex — Verificación remota de Preview — Tras cambiar Framework Preset de `Other` a `Next.js` y redeplegar `fase-0-base`, el dueño comprobó `/api/health`: `ok=true`, `brand=OnZitas`, `messageProvider=simulator`, `supabaseConfigured=true`, `supabaseConnected=true`. Esto valida Preview y la conexión pública a Supabase; Production, secretos de servidor, login y migración `030` siguen pendientes.

## Bitácora (la más reciente arriba)
- `2026-12-07` — `WIP(T-010)` — Commits `99fd6d1` / `f49edad` habilitan y lanzan verificación manual en GitHub Actions; run `47900974976` terminó en verde.
- `2026-12-07` — `WIP(T-010)` — Commit `222b672` eleva Node de CI a 22 tras fallo de Vitest 5 en Node 20; `pnpm verify` vuelve a pasar localmente.
- `2026-12-07` — `WIP(T-010)` — Commit `f5bf589` con hardening tenant/Storage validado localmente; migración `030` pendiente en remoto, `/api/health` Production 404 y Vercel CLI sin sesión.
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
