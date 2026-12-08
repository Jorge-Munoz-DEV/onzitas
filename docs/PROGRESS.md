# PROGRESS — OnZitas

## Estado actual
- **Fase:** 1
- **Última tarea terminada:** `T-012`
- **Tarea en curso:** ninguna; T-012 verificada en `fase-1-perfil`
- **Rama actual:** `fase-1-perfil`
- **Último commit de implementación:** `T-012: perfil público e imágenes` (HEAD de esta rama)
- **Herramienta y modelo de la última sesión:** Codex — perfil público y gestión de imágenes

## Siguiente paso exacto
Continuar Fase 1 en `fase-1-perfil` con **T-013**: alta, edición, orden y activación de servicios, incluida foto opcional; los cambios deben reflejarse en la landing pública.

## Deudas técnicas abiertas
- **DT-012-QR — QR de cola (planificada, no bloquea T-012):** el QR actual abre `/{slug}` porque `/{slug}/cola` aún no existe. En T-024 actualizar el destino a la pantalla de cola y cubrir el ingreso con E2E. Decisión relacionada: D-012.
- **DT-012-REMOTE — publicar el trabajo de Fase 1 (pendiente de cierre de fase):** la migración `20261207001000_professional_profile_management.sql` y los cambios de T-011/T-012 solo se probaron en Supabase local; aún deben aplicarse al proyecto remoto y desplegarse al fusionar la fase. Antes de ese paso, ejecutar `supabase migration list --remote`, aplicar migraciones pendientes con autorización del dueño y verificar `/api/health`, `/perfil` y `/{slug}` en el despliegue.
- **DT-012-VITE-WARNING — advertencia de configuración de Vitest (baja prioridad):** Vitest avisa que la sintaxis actual de `vitest.config.ts` y `vitest.integration.config.ts` no es compatible con el cargador nativo que se planea habilitar por defecto en una versión futura. Las pruebas pasan hoy; actualizar el formato/cargador y comprobar las dos suites cuando se acerque ese cambio de Vitest.

## Variables de entorno de `T-010`
- `NEXT_PUBLIC_APP_URL=https://onzitas.vercel.app` — dominio asignado al despliegue Production; el dueño informó que las seis variables están creadas en Production, Preview y Development.
- `NEXT_PUBLIC_SUPABASE_URL=https://uvhhsxqcvwztpkwurnak.supabase.co` — el Preview confirmó conexión a Supabase remoto.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` o `NEXT_PUBLIC_SUPABASE_ANON_KEY` — el Preview confirmó que la clave pública configurada permite conectar.
- `SUPABASE_SERVICE_ROLE_KEY` — el dueño informó que está configurada como Secret en Vercel para Production, Preview y Development; el valor queda oculto tras guardarlo y `/api/health` no valida su valor directamente.
- `CRON_SECRET` — el dueño informó que está configurada en Vercel para Production, Preview y Development; `/api/health` no valida su valor directamente.
- `MESSAGE_PROVIDER=simulator` — el endpoint de salud devolvió `simulator`.
- `PROJECT_REF=uvhhsxqcvwztpkwurnak` — CLI enlazado; `000`–`030` están aplicadas en el remoto.

## Detalles y límites comprobados
- **T-011 verificada:** onboarding de tres pasos con datos de negocio/profesional, slug sugerido y vertical, horario semanal editable precargado, servicio sugerido por vertical y cinco métodos de pago. RPC autenticada atómica crea negocio/profesional/horarios/servicio/métodos/evento; se añadió `/onboarding`, guardia del panel y página pública mínima `/{slug}`. E2E móvil cubre login, publicación, acceso al panel y a la página pública.
- **T-012 verificada:** perfil autenticado edita datos del negocio y profesional, ubicación y redes, medios de pago, avatar y galería mediante `FileStorage`; valida el formulario con Zod, convierte imágenes a WebP/JPEG de hasta 2 MB, guarda cambios atómicamente mediante RPC acotada y limpia medios retirados. La landing pública expone únicamente datos públicos, horarios y medios activos. Botones de copiar enlace y generar/descargar QR incluidos.
- **Verificación T-012:** `pnpm verify` completo en verde: 41 pruebas unitarias, 45 pgTAP/RLS, 2 integración y build; `pnpm test:e2e --workers=1`: 4/4 escenarios móviles. El reinicio de Supabase fue local; ningún cambio fue aplicado al proyecto remoto.
- **Verificación T-011:** `pnpm verify` completo en verde: arquitectura, lint, TypeScript, 39 unitarias, 34 pgTAP/RLS, 2 integración y build. `pnpm test:e2e`: 4/4 escenarios móviles.
- **Límites:** T-011 está validada localmente; no se aplicó la nueva migración al Supabase remoto ni se desplegó esta rama. La landing queda en su versión mínima; su alcance completo corresponde a T-014. El selector de vertical y los datos del onboarding ya preservan la vertical elegida.
- Los commits `99fd6d1` (workflow manual), `222b672` (Node 22), `f5bf589` (migración `030` y pruebas) y demás WIP de T-010 quedaron integrados en `main` al fusionar Fase 0.
- **Cierre verificado el 2026-12-07:** `fase-0-base` fue fusionada a `main`; el commit `f166d92` tiene despliegue Vercel **Production Ready** y asigna `onzitas.vercel.app`. Desde el navegador autenticado se comprobó que la portada y `/login` cargan, y `https://onzitas.vercel.app/api/health` devuelve `{"ok":true,"brand":"OnZitas","messageProvider":"simulator","supabaseConfigured":true,"supabaseConnected":true}`. `supabase migration list --remote` confirmó las migraciones `000`–`030` aplicadas. La revisión ciega de fase y `pnpm verify` quedaron en verde (33 unitarias, 21 pgTAP/RLS, 2 integración y build). El inicio de sesión con correo no se completó: el dueño debe enviar el enlace mágico y verificar `/hoy` cuando quiera probar el flujo autenticado.
- **Variables:** el dueño informó que configuró las seis en Production, Preview y Development; la captura confirma `SUPABASE_SERVICE_ROLE_KEY` con tipo Secret y All Environments. `pnpm run env:check` local reporta ausentes `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `CRON_SECRET`, lo cual afecta solo al entorno local y no permite comprobar los valores remotos. `/api/health` valida conexión pública a Supabase, pero no comprueba directamente `SUPABASE_SERVICE_ROLE_KEY` ni `CRON_SECRET`.
- **CI:** el run manual `47900974976` terminó correctamente; el check anterior de `888ebe5` falló con Vitest 5 bajo Node 20 (`Map.groupBy` no disponible), corregido al fijar Node 22.
- **Decisión aplicada:** la dependencia de RLS descrita arriba se resolvió con la RPC acotada registrada en D-011 y su suite pgTAP; no se agregó una policy de altas directas.
- **Cómo probar lo hecho:** `pnpm verify` y `pnpm test:e2e`; el primero usa el stack local de Supabase/Docker.

## Bloqueos y tareas saltadas
- **T-010:** completada según su AC. Producción (`main`) y Supabase remoto están alineados; la validación de health confirma conexión a la base. No se validó por separado el funcionamiento de `SUPABASE_SERVICE_ROLE_KEY` ni `CRON_SECRET` porque el endpoint no las consume/comprueba. El flujo de login solo se comprobó hasta la pantalla; falta que el dueño envíe un enlace mágico para validar `/hoy`.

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
- `2026-12-07` — Codex — Revisión de alineación — Git local y `origin/fase-0-base` coinciden en `10825c5`; `main` sigue en `aedfab7`. `pnpm verify` completo pasa (33 unitarias, 21 pgTAP/RLS, 2 integración y build); Supabase remoto confirma `030` pendiente; Production `/api/health` devuelve 404. El Preview reciente requiere una nueva comprobación desde navegador por SSO.
- `2026-12-07` — Codex — Migración remota — Con autorización del dueño, se aplicó `20261206003000_phase0_security_and_spec_hardening.sql`; `supabase migration list --remote` confirma ahora `000`–`030` aplicadas. No se cambió el código ni se desplegó Production.
- `2026-12-07` — Revisión independiente ciega — No halló un flujo de onboarding inicial en el diff de Fase 0; el bootstrap bloqueado por el modelo RLS se registra como requisito de T-011 y no como impedimento para fusionar esta fase.
- `2026-12-07` — Cierre T-010 — `main` está desplegada como Production en `https://onzitas.vercel.app`; portada, `/login` y `/api/health` verificados desde Chrome. Health devuelve `ok=true` y `supabaseConnected=true`; migraciones remotas `000`–`030` aplicadas; `pnpm verify` verde; revisión ciega completada. Login hasta `/hoy` queda pendiente de que el dueño envíe el enlace mágico.

## Bitácora (la más reciente arriba)
- `2026-12-07` — `T-012` — Perfil, medios, imágenes, enlaces/QR, RPC y landing pública alineados; `pnpm verify` (41 unitarias, 45 pgTAP/RLS, 2 integración, build) y 4 E2E móviles pasan. Se registran DT-012-QR, DT-012-REMOTE y DT-012-VITE-WARNING.
- `2026-12-07` — `T-011` — Onboarding en 3 pasos con alta atómica autenticada, horarios/servicio/métodos iniciales, guardia y página pública mínima; `pnpm verify` y 4 E2E móviles en verde.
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
