# PROGRESS — OnZitas

## Estado actual
- **Fase:** 2 en curso (agenda y reservas)
- **Última tarea terminada:** `T-018`
- **Tarea en curso:** ninguna (siguiente `T-019`, Fase 2)
- **Rama actual:** `fase-2-agenda`
- **Último commit de tarea:** `T-018: reserva pública sin dobles citas` (previo: `f972320` `T-017: generador puro de huecos disponibles`).
- **Herramienta y modelo de la última sesión:** Antigravity (Gemini 4 Carbon) — implementación y verificación integral de `T-018` (`pnpm verify` completo en verde: arquitectura, lint, tipos, 97 unitarias, 109 pgTAP, 7 integración con concurrencia real y build).
- **Remoto sincronizado (2026-12-13):** las 11 migraciones (incluida `20261213000000_public_appointment_booking.sql`) están aplicadas en el proyecto Supabase `uvhhsxqcvwztpkwurnak` y `fase-2-agenda` está publicada en `origin` (`0d8a68f`). Producción en Vercel sigue sirviendo `main` (`0370483`, T-016) por disciplina de fase.

## Siguiente paso exacto
Ejecutar **`T-019`** `[m]` (flujo UI de reserva en 3 pasos y vista privada `/t/{token}` de cita) sobre la rama `fase-2-agenda`, consumiendo los contratos ya cerrados en `T-017` y `T-018`:
1. Ruta pública `/{slug}/reservar` en 3 pasos (servicios con suma en vivo → calendario horizontal hoy a +14 días vía `getPublicBookingAvailability` → formulario con prefijo `+57` editable, casilla obligatoria desmarcada de Ley 1581 con enlace a `/privacy`, casilla opcional de WhatsApp y campo honeypot oculto `website`) enviando a `POST /api/public/businesses/{slug}/appointments` y redirigiendo a `/t/{access_token}` (guardando el token en `localStorage`).
2. Página pública `/privacy` (cierra `DT-REV1-PRIVACY`) y páginas propias `not-found.tsx` / `error.tsx` en español (cierra `DT-REV1-NOT-FOUND`, más cierre de `DT-014-RESERVAR`).
3. Vista privada `/t/{token}` para cita (`get_token_status` / confirmación de asistencia / botón `"Agregar al calendario"` / cancelación con `cancel_appointment` hasta 60 min antes).
4. Prueba E2E móvil Playwright de reserva pública y cancelación por token en verde, más `pnpm verify` completo.

## Deudas técnicas abiertas (fuente completa en `docs/DEUDAS_TECNICAS.md`)
- **`DT-014-RESERVAR` (cierra en `T-019`):** el CTA fijo `"Reservar"` apunta a `/{slug}/reservar`, ruta de la Fase 2.
- **`DT-014-COLA` (cierra en `T-024`):** el CTA `"Entrar a la cola de hoy"` apunta a `/{slug}/cola`, ruta de la Fase 3.
- **`DT-014-ESTIMATE` (cierra en `T-022`):** `estimated_wait_min` usa suma de duraciones + 15 min fijos si hay sesión activa; lo sustituye el motor de cola.
- **`DT-012-QR` (cierra en `T-024`):** el QR en `Perfil` apunta temporalmente a `/{slug}` (`D-012`) hasta que exista `/{slug}/cola`.
- **`DT-E2E-CLEANUP` (cierra en `T-040`):** los E2E dejan usuarios Auth, negocios y archivos en Storage del Supabase local; falta `globalTeardown`. Tras esta sesión la base local se dejó limpia con `supabase db reset`.
- **Revisión Fase 1:** `DT-REV1-NOT-FOUND` y `DT-REV1-PRIVACY` cierran en `T-019`; el resto (`RATE-LIMIT`, `SLUG-CHECKING`, `QR-FULLSCREEN`, `ORIGIN-HTTP`, `MW-TEST`, `SQL-PATH-REGEX`, `SESSION-TARGET`) en `T-041`.
- **`DT-AUD-MSG-RACE`, `DT-AUD-NEW-VERT-SQL`:** hallazgos de endurecimiento con archivo y tarea objetivo en `docs/DEUDAS_TECNICAS.md`.
- **Resueltas en `T-016`:** `DT-REV1-TIMEOFF-OPEN` (el estado en vivo ya cierra con un `time_off` activo) y `DT-REV1-WEEK-START` (semana Lunes→Domingo en onboarding, panel y landing).

## Trabajo a medias (diff mocho)
- **Commit WIP:** ninguno.
- **Archivos tocados:** ninguno pendiente. `T-018` quedó cerrada con migración `20261213000000_public_appointment_booking.sql`, dominio puro (`src/core/booking/public-booking.ts`, `src/core/schedule/provisional-queue.ts`), adaptadores (`src/adapters/http/client-ip.ts`, `src/adapters/booking/public-booking-schema.ts`, `src/adapters/booking/public-booking.ts`), endpoint `POST /api/public/businesses/[slug]/appointments` y suites de pruebas unitarias, pgTAP e integración concurrente.
- **Cómo probar lo hecho:**
  - Reset limpio de migraciones: `SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase db reset`
  - Unitarias de reserva, cola provisional, IP y endpoint: `pnpm vitest run src/core/booking/public-booking.test.ts src/core/schedule/provisional-queue.test.ts src/adapters/http/client-ip.test.ts "src/app/api/public/businesses/[slug]/appointments/route.test.ts"`
  - pgTAP de permisos/RLS/tope/rate limit: `pnpm run test:db`
  - Concurrencia real con llave `anon`: `pnpm vitest run --config vitest.integration.config.mts src/adapters/booking/public-booking.integration.test.ts`
  - Verificación integral: `pnpm verify`

## Bloqueos y tareas saltadas
- **Ningún bloqueo activo:** `T-018` (`[d]`) quedó resuelta y verificada; `T-019`, `T-020` y `T-021` son `[m]` y están desbloqueadas en orden sobre `fase-2-agenda`.
- **Pendiente operativo del dueño:** ninguno. La migración de `T-018` ya está aplicada en el Supabase remoto (verificación: `supabase migration list --remote` sin diferencias).

## Cuota (registro por sesión)
- `2026-12-06` — Antigravity — arranque Fase 0 (`T-001` completada).
- `2026-12-06` — Codex — `T-002` a `T-005` completadas.
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-006`, `T-007`, `T-008`, `T-009`, `T-009b` y preparación local de `T-010`.
- `2026-12-07` — Codex — cierre remoto de `T-010` (merge Fase 0 → `main`, producción en `https://onzitas.vercel.app`), apertura de `fase-1-perfil` y ejecución de `T-011` y `T-012`.
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-013` completada (CRUD de servicios con foto opcional vía `FileStorage`, switch instantáneo activo/inactivo, ordenamiento atómico, reflejo en `/{slug}`, 9 pruebas pgTAP + 2 unitarias + E2E móvil, eliminación de `DT-012-VITE-WARNING`/`DT-012-TOUCH-44PX`/`DT-012-IMG-DUP` y creación de `docs/DEUDAS_TECNICAS.md`).
- `2026-12-08` — OpenCode (DeepSeek V4.1 Flash Free) — `T-014` completada (ISR real + cliente público sin cookies, estado en vivo con refresco suave, "Cómo llegar", CTA fijo "Reservar"/"Entrar a la cola de hoy", `revalidatePath` en perfil/servicios/onboarding, Lighthouse 100) y deudas `DT-AUD-ORIGIN` + `DT-AUD-HEALTH-ENV` + `DT-E2E-MAILPIT-DUP` resueltas con pruebas.
- `2026-12-08` — OpenCode (DeepSeek V4.1 Flash Free) — `T-015` completada (lista única de rutas reservadas en SQL sincronizada con TS por prueba, RPC `is_business_slug_available` SECURITY DEFINER, endpoint público sin caché, validación en vivo en el onboarding con estados verificar/disponible/ocupado/inválido, 9 pgTAP + 3 integración + unitarias) y `DT-015-SLUG-LIVE` resuelta.
- `2026-12-08` — OpenCode (DeepSeek V4.1 Flash Free) — Fase 1 fusionada a `main` (`28f5512`) y desplegada: `supabase db push --remote` aplicado por el dueño y verificación de producción desde el entorno (`/api/health`, endpoint de slug, rutas privadas y landing 404). `DT-FASE1-REMOTE` resuelta.
- `2026-12-08` — OpenCode (DeepSeek V4.1 Flash Free) — Revisión ciega atendida, login real verificado en producción y cierre documental de Fase 1 (`main` en `80d154c`).
- `2026-12-08` — OpenCode (DeepSeek V4.1 Flash Free) — `T-016` completada (edición semanal con descanso, bloqueos `time_off` con uuid público y restricción `EXCLUDE` anti-solape, estado en vivo cerrado por bloqueo, semana Lunes→Domingo en onboarding/panel/landing; 16 pgTAP + 20 unitarias nuevas + E2E móvil) y deudas `DT-REV1-TIMEOFF-OPEN` y `DT-REV1-WEEK-START` resueltas.
- `2026-12-08` — OpenCode (DeepSeek V4.1 Flash Free) — Cierre de `T-016`: migración `20261208000000_working_hours_and_time_off.sql` aplicada en el Supabase remoto, `fase-2-agenda` fusionada a `main` por fast-forward y `main` publicado en `origin` (`cd516ad`). Producción verificada con `/api/health` → 200 `ok:true` y `supabase migration list --remote` sincronizado.
- `2026-12-12` — OpenCode (DeepSeek V4.1 Flash Free) — Revisión de cierre de `T-017`: contrato congelado en `D-017` (semana completa, ventana hoy + 14 días, rejilla de 5 min, rangos semiabiertos y cola inyectada), prueba adicional de semana duplicada y `pnpm verify` completo en verde (81 unitarias, 83 pgTAP, 5 integración y build).
- `2026-12-13` — OpenCode (DeepSeek V4.1 Flash Free) — Alineación de cierre y handoff: Prompt 6 para Carbon, rama `fase-2-agenda` publicada, deuda de proyección provisional de cola registrada y `pnpm verify` completo en verde.
- `2026-12-13` — Antigravity (Gemini 4 Carbon) — `T-018` completada: migración `20261213000000_public_appointment_booking.sql` (`public_rate_limits` con SHA-256 sin PII, `get_public_booking_context`, `create_public_appointment` con `EXCLUDE` `23P01` → `slot_taken` y tope serializado de 3 citas futuras activas por teléfono/negocio), proyección provisional de cola aislada (`DT-018-QUEUE-PROJECTION`), IP confiable + honeypot + Zod en `POST /api/public/businesses/[slug]/appointments`, `D-018` registrada y `pnpm verify` completo en verde (97 unitarias, 109 pgTAP, 7 integración con carrera concurrente `anon` y build).
- `2026-12-13` — OpenCode (DeepSeek V4.1 Flash Free) — Alineación local ↔ remoto: migración de `T-018` aplicada en el Supabase de producción (`db push --remote`), rama `fase-2-agenda` publicada en `origin` y producción de Vercel verificada tras el cambio (salud 200, landing 200); sin cambios de código, `pnpm verify` completo en verde.

## Bitácora (la más reciente arriba)
- `2026-12-13` — Alineación local ↔ remoto: `supabase db push --remote` aplicó `20261213000000_public_appointment_booking.sql` en producción (verificado con `migration list --remote` sin diferencias y sonda real con llave publishable: `get_public_booking_context` responde, `create_public_appointment` valida, `public_rate_limits` rechaza a `anon` con `42501`), `fase-2-agenda` publicada en `origin` (`0d8a68f`) y Vercel verificado (`/api/health` 200 `ok:true`). Vercel CLI está deslogueado, así que las variables de entorno del proyecto no se pudieron auditar; el health confirma Supabase configurado y conectado.
- `2026-12-13` — `T-018` — Reserva pública concurrente sin `service_role`: RPCs `get_public_booking_context` y `create_public_appointment` (`SECURITY DEFINER`, `set search_path = ''`), tabla `public_rate_limits` con RLS y digests SHA-256 (15 intentos/10 min por IP, 8/10 min por teléfono, 60/10 min por pasarela), bloqueo por fila de cliente para el tope de 3 citas futuras activas, carrera de horario resuelta por `btree_gist` `EXCLUDE` (`23P01` → `slot_taken`), proyección provisional de cola aislada en TS y SQL (`DT-018-QUEUE-PROJECTION`), honeypot + Zod en `POST /api/public/businesses/[slug]/appointments` y decisión `D-018`. `supabase db reset` + `pnpm verify` completos en verde (97 unitarias, 109 pgTAP, 7 integración sin residuos y build); siguiente tarea: `T-019`.
- `2026-12-13` — Handoff de `T-018` preparado para **Carbon** — Prompt 6 en `docs/PROMPTS.md` con alcance, restricciones de seguridad/concurrencia, entregables, pruebas y criterio de cierre; `fase-2-agenda` publicada en `origin` y `DT-018-QUEUE-PROJECTION` registrada para `T-022`. Sin cambios de código; `pnpm verify` completo en verde.
- `2026-12-12` — Cierre documental de `T-017` — Se congeló el contrato del generador en `D-017`, se retiró de la lista de tareas `[d]` pendientes y se documentó el handoff técnico de `T-018`; sin cambios de comportamiento, `pnpm verify` completo en verde (81 unitarias, 83 pgTAP, 5 integración y build).
- `2026-12-08` — `T-017` — Generador puro de huecos en `core/schedule` con `Clock` inyectado, hoy a +14 días, suma de duraciones, validación de semana completa y exclusión de descansos, `time_off`, citas y cola proyectada. Bordes contiguos de cita/cola cubiertos por Vitest. `pnpm verify` completo en verde (81 unitarias, 83 pgTAP, 5 integración y build); siguiente tarea: T-018.
- `2026-12-08` — Cierre de `T-016` — Migración de horarios/bloqueos aplicada en producción, rama fusionada a `main` y desplegada; árbol limpio, base local reseteada y documentación alineada (SPEC, PROMPTS, PROGRESS, PLAN y deudas).
- `2026-12-08` — `T-016` — RPCs `save_professional_working_hours`, `create_professional_time_off` y `delete_professional_time_off` con validación en TS y SQL, `time_off.uuid` + `EXCLUDE` por rango, editor de horario en `Perfil`, bloqueos en `Agenda`, `is_open_now` consciente de `time_off` y orden semanal unificado. `pnpm verify` completo y E2E de horario/bloqueos en verde; base local reseteada al cerrar.
- `2026-12-08` — El dueño confirmó el flujo de acceso en producción tras corregir `Site URL` y `Redirect URLs` en Supabase (el enlace llegaba a `localhost:3000`). Fase 1 queda verificada de punta a punta; Fase 2 se releva a modelo fuerte porque varias de sus tareas son `[d]`.
- `2026-12-08` — Revisión ciega de Fase 1 (sin bloqueantes ni altos): se corrigieron los tres hallazgos medios (rutas de media con `..` que podían romper el render, textos accesibles hardcodeados fuera de `copy.ts` y modal QR sin teclado), más la caída del panel por vertical desconocida y una clase Tailwind inválida. El resto quedó registrado como deuda con tarea objetivo; el acento se fijó en `#9A4B16` (`D-015`) y el `SPEC` se alineó.
- `2026-12-08` — Despliegue remoto de Fase 1: migraciones `20261207000000`–`20261207004000` aplicadas en `uvhhsxqcvwztpkwurnak`, `main` empujado a `28f5512` y verificado en `https://onzitas.vercel.app` (`/api/health` 200, sonda de slug 200, privadas 307, landing inexistente 404). El magic link se verificó después con el correo real del dueño (ver entrada superior).
- `2026-12-08` — `T-015` — Validación integral del enlace público: longitud/formato/rutas reservadas en TS y SQL, sonda de disponibilidad en vivo (detecta colisiones incluso con negocios en borrador) y mensajes accesibles en el paso 1; `supabase db reset` reaplicó las nueve migraciones desde cero.
- `2026-12-08` — `T-014` — Landing `/{slug}` servida con ISR mediante `createSupabasePublicReadClient()` (sin `cookies()`), RPC pública `get_public_business_live_status` + endpoint `/api/public/businesses/{slug}/live` para hidratar estado/cola sin romper el caché, refresco de 60 s, "Cómo llegar" a Google Maps por coordenadas, barra fija con `"Reservar"` y `"Entrar a la cola de hoy"`, y anclaje del origen de auth a `NEXT_PUBLIC_APP_URL` cuando es HTTPS público.
- `2026-12-07` — `T-013` — Pantalla `Servicios` completa (alta, edición, ordenamiento `↑`/`↓`, activación en un toque y foto opcional en Storage con limpieza de archivos obsoletos) reflejada en `/{slug}` + tablero `docs/DEUDAS_TECNICAS.md`.
- `2026-12-07` — `T-012` — Pantalla `Perfil` con avatar, galería, ubicación, redes, medios de pago, copiar enlace y QR.
- `2026-12-07` — `T-011` — Onboarding inicial atómico en 3 pasos y publicación de `/{slug}`.
- `2026-12-07` — `T-010` — Cierre de verificación en producción (`https://onzitas.vercel.app`) y fusión de `fase-0-base` a `main`.
