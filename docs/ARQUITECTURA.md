# ARQUITECTURA — OnZitas

Documento técnico de referencia. La especificación de producto y los contratos de dominio viven en [`docs/SPEC.md`](SPEC.md); este documento explica cómo están materializados en el repositorio.

## 1. Vista general

Un único repositorio Next.js 15 (App Router, React 19, TypeScript estricto, Tailwind CSS) desplegado en Vercel contra Supabase (Postgres, Auth, Storage, Realtime, `pg_cron`, `pg_net`).

```text
Navegador (PWA móvil)
   │
   ├── Next.js App Router (src/app)
   │      ├── Server Components / UI (sin lógica de negocio)
   │      ├── Server Actions + Zod
   │      ├── Route Handlers + Zod (públicos, webhook, cron, health)
   │      └── Middleware (sesión y guardia de rutas privadas)
   │
   ├── Verticales (src/verticals) ── manifest + copy + theme
   │
   ├── Adaptadores (src/adapters)
   │      ├── Supabase server/browser/admin/public-read + RLS
   │      ├── Storage (FileStorage → Supabase Storage)
   │      ├── HTTP/IP + rate limits
   │      ├── Booking, agenda, cola, sesión
   │      └── Mensajería (simulador / WhatsApp Cloud API / webhook / cron)
   │
   ├── Núcleo puro (src/core) ── reglas, máquinas de estado, predicción, validación
   │
   └── Supabase local/remoto
          ├── Postgres: tablas + RLS + RPCs SECURITY DEFINER + triggers
          ├── btree_gist EXCLUDE + advisory locks + índices únicos parciales
          ├── Realtime (solo cola acotada)
          ├── Storage (bucket public-media)
          └── pg_cron + pg_net → /api/internal/cron/dispatch
```

### Regla de dependencia

```text
app/ ───────► verticals/ ───► core/
 │              │
 ├───────────► adapters/ ───► core/
 └───────────► core/
```

- `src/core/` es puro: **prohibido** importar `next/*`, `@supabase/*`, `react`, `src/adapters/*` o `src/app/*`. El tiempo se inyecta vía `Clock`.
- `src/adapters/` implementa puertos y persistencia, y puede leer contratos de `core/` y `verticals/`.
- `src/app/` orquesta UI/acciones/rutas; no contiene reglas de negocio.
- `scripts/verify-architecture.mjs` (dentro de `pnpm verify`) falla si se viola la dirección de dependencias o la neutralidad léxica.

## 2. Capas y módulos

### 2.1 `src/config/`

- `brand.ts`: nombre, slug y prefijo/sufijo de marca (`OnZitas`); única fuente visible.
- `env.ts`: variables públicas con Zod; `assertNoPublicSecretLeaks`; `getConfiguredPublicOrigin()` que ancla cualquier host no local (incluido `http://`) y solo permite fallback a encabezados en hosts locales/privados.
- `server-env.ts`: variables `server-only`, validación de proveedor de mensajería y secreto cron.

### 2.2 `src/core/`

| Módulo | Responsabilidad |
| --- | --- |
| `auth/route-guard.ts` | Clasificación de rutas públicas/privadas, `sanitizeNextPath` y decisión de redirección. |
| `onboarding/slug.ts` | Formato de slug, lista `RESERVED_BUSINESS_SLUGS` (sincronizada por prueba con SQL). |
| `schedule/working-hours.ts` | Semana completa de 7 días, orden lunes→domingo (`WEEK_DISPLAY_ORDER`), validación de jornada/descanso. |
| `schedule/timezone.ts` | Conversión local `America/Bogota` ↔ UTC, fechas y etiquetas. |
| `schedule/availability.ts` | Generador puro de huecos (`generateAvailableSlots`) con ventana hoy + 14 días, rejilla de 5 min, anticipación mínima 30 min. |
| `booking/public-booking.ts` | Contratos de reserva pública, totales, errores y mapeo de respuestas RPC. |
| `booking/appointment-token.ts` | Vista privada del turno por token, ventana de cancelación (60 min), estados y acciones. |
| `booking/calendar.ts` | Generación pura de `.ics` con `Clock` y `BRAND`. |
| `agenda/appointment-status.ts` | Máquina de estados de citas y validación de transiciones/reprogramaciones. |
| `agenda/daily-agenda.ts` | Línea de tiempo diaria por bloques (citas, cola, descanso, `time_off`, libres) en zona del negocio. |
| `queue/duration-estimate.ts` | Estimación de duración por servicio (media de últimas 20 sesiones o catálogo; con <3 muestras usa catálogo). |
| `queue/queue-prediction.ts` | `predictQueueTimeline`, `estimateQueueWaitMin`, offsets manuales, `exceedsShift`, carrera con sesión activa. |
| `queue/queue-context.ts` | Composición del contexto público de cola/token y parseo de respuestas. |
| `queue/professional-queue-controls.ts` | Controles de panel: llamar, ausente, ajustar offset, retrasos, hueco liberado. |
| `queue/public-queue-join.ts` | Validación y mapeo de errores de ingreso público a cola. |
| `queue/queue-gap.ts` | Sugerencia del primer turno que cabe en hueco liberado. |
| `session/session-timer.ts` | Cronómetro por `started_at` (sobrevive recargas) y alerta visual > meta. |
| `session/session-lifecycle.ts` | Contratos de inicio/fin de sesión y mapeo de RPCs. |
| `session/session-extras.ts` | Opciones de extras, toggle optimista y subtotales. |
| `session/session-receipt.ts` | Congelado de ítems, `arrival_delay_sec`, resumen de recibo. |
| `session/session-payment.ts` | Topes, propina rápida, total pagado y método por defecto. |
| `messaging/policy.ts` | Evaluación pura de políticas: opt-out → tope mensual → horario 07:00–21:00; claves de dedupe y ventanas de despacho. |
| `messaging/send-business-message.ts` | Caso de uso puro de envío con puertos y `Clock`. |
| `ports/` | `Clock`, `FileStorage` (`isBusinessMediaPath`), `MessageProvider`. |

### 2.3 `src/adapters/`

- **Supabase:** `server.ts` (cliente de sesión), `browser.ts`, `admin.ts` (solo servidor), `public-client.ts` (lectura anónima sin cookies para ISR), `middleware.ts` (renovación de sesión, salida temprana en rutas públicas sin cookies, guardia), `auth.ts`, `local-supabase-status.ts` (solo pruebas/scripts).
- **HTTP:** `client-ip.ts` (`resolveTrustedClientIp` con `x-vercel-forwarded-for` en Vercel y respaldo local; `hashClientIpForRateLimit` SHA-256), `public-read-rate-limit.ts` (`consumePublicReadRateLimit`, fail-open).
- **Storage:** `supabase-file-storage.ts` e `in-memory-file-storage.ts` (pruebas), ambos tras `FileStorage`. Bucket `public-media` con carpetas `avatar/`, `gallery/`, `services/` por `businessUuid`.
- **Booking/agenda/cola/sesión:** adaptadores que llaman RPCs `SECURITY DEFINER`, validan respuestas con Zod y nunca exponen `id` secuenciales a superficies públicas.
- **Mensajería:** `simulator-message-provider.ts`, `whatsapp-cloud-message-provider.ts`, `message-provider-factory.ts`, `business-message.ts` (`sendMessageToCustomer`), `professional-messaging.ts`, `notification-triggers.ts`, `cron-dispatch.ts`, `whatsapp-webhook.ts`, `whatsapp-webhook-signature.ts`.
- **Métricas:** `validation-metrics.integration.test.ts` cubre las 5 vistas de validación.

### 2.4 `src/verticals/`

Contrato `VerticalDefinition` con tres piezas obligatorias por vertical:

- `manifest.ts`: `key`, `displayName`, descripción, `defaultSessionTargetMin`, servicios sugeridos (nombre, duración, precio COP).
- `copy.ts`: todos los textos en español (términos de profesional/cliente, onboarding, landing, reserva, token, panel, agenda, cola, sesión, mensajes, WhatsApp con pie `BAJA`) y textos accesibles.
- `theme.ts`: paleta y tokens CSS con contraste AA.

En v1 existen `barber` (vertical comercial) y `demo_minimal` (prueba de contrato). Cambiar `businesses.vertical` cambia textos y tema sin tocar `core/` ni `app/`; la prueba `multi-vertical.integration.test.ts` renderiza landing y `/t/{token}` con ambas verticales y valida copy y variables CSS. El alta de nuevas verticales está en [`docs/playbooks/new-vertical.md`](playbooks/new-vertical.md).

### 2.5 `src/app/`

| Zona | Rutas principales |
| --- | --- |
| Público | `/` (home), `/[slug]` (landing ISR), `/[slug]/reservar`, `/[slug]/cola`, `/t/[token]`, `/privacy` |
| Acceso | `/login`, `/auth/callback` |
| Onboarding | `/onboarding` |
| Panel privado | `/hoy`, `/hoy/sesion`, `/hoy/recibo/[uuid]`, `/agenda`, `/servicios`, `/perfil`, `/mensajes` |
| API pública | `/api/public/slugs/[slug]`, `/api/public/businesses/[slug]/live`, `/api/public/businesses/[slug]/availability`, `POST /api/public/businesses/[slug]/appointments`, `POST /api/public/businesses/[slug]/queue` |
| API interna | `/api/health`, `/api/internal/cron/dispatch`, `/api/webhooks/whatsapp` |
| Maquetas | `/admin/maquetas` |

El middleware protege las rutas del panel y redirige a `/login?next=...`; las rutas públicas sin cookie no hacen round-trip a Supabase Auth.

## 3. Modelo de datos y seguridad

### 3.1 Tablas

- **Negocio:** `businesses`, `professionals`, `services`, `working_hours`, `time_off`, `payment_methods`.
- **Clientes/reservas:** `customers`, `appointments`, `appointment_services`.
- **Cola:** `queue_entries`, `queue_entry_services`.
- **Atención/dinero:** `sessions`, `session_items`, `receipts`, `payments`.
- **Comunicaciones/operación:** `message_log`, `usage_events`, `public_rate_limits`.
- **Vistas:** `v_weekly_active_professionals`, `v_weekly_completed_sessions`, `v_self_service_ratio`, `v_no_show_rate`, `v_retention_week_4` con `security_invoker = true`.

Todas las tablas en `public` tienen RLS activo. Las migraciones viven en `supabase/migrations/` y son incrementales; en remoto nunca se edita una migración aplicada.

### 3.2 Identificadores y exposición

- `id BIGINT GENERATED ALWAYS AS IDENTITY` como PK y en todas las FKs internas.
- `uuid UUID` en entidades expuestas; es lo único que viaja en URLs/JSON públicos.
- `access_token` (hex de 128 bits con `gen_random_bytes(16)`) en `appointments` y `queue_entries`; es la credencial del enlace `/t/{token}`.
- `user_id` en `professionals` referencia `auth.users(id)`.

### 3.3 Roles y RLS

- `anon`: solo RPCs públicas acotadas (reserva, cola, token, slug, live, availability, rate limit de lectura) y lecturas públicas definidas; sin `SELECT` directo sobre tablas privadas.
- `authenticated`: acceso a su propio negocio mediante políticas `owns_business(...)`; escrituras sensibles solo vía RPCs `SECURITY DEFINER` con `set search_path = ''`.
- `service_role`: cliente `server-only` limitado a seed demo, webhook/cron y teardown local; nunca en cliente ni como sustituto de pruebas de RLS.
- `public_rate_limits` y buckets de control: sin acceso directo para `anon`/`authenticated`; solo se almacenan digests SHA-256 con prefijo de ámbito, nunca IPs/teléfonos en claro.

### 3.4 Invariantes y concurrencia

- **Dobles reservas:** `EXCLUDE USING gist (professional_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE status IN ('programada','confirmada','en_curso')`; violación `23P01` → `slot_taken`.
- **Bloqueos:** `time_off` con `EXCLUDE` por profesional; descansos semanales validados en TS y SQL.
- **Serialización:** `pg_advisory_xact_lock` por profesional/día para cola↔citas y para inicio de sesión; índice único parcial de sesión activa por profesional; unicidad parcial de extras y de turnos activos.
- **Máquinas de estado:** trigger `enforce_appointment_lifecycle` y `enforce_session_lifecycle` impiden transiciones/identidad inválidas incluso con SQL directo.
- **Inmutabilidad:** triggers de `session_items` (ítems planeados/sesión cerrada), `receipts` (subtotal/identidad/estado confirmado) y `payments` (sin UPDATE/DELETE con recibo padre).
- **Consentimiento:** `whatsapp_opt_in` solo se activa con casilla explícita; alta manual no fabrica consentimiento; `BAJA` deja `whatsapp_opted_out_at` y no se revierte.

## 4. Flujos principales

1. **Acceso y onboarding:** enlace mágico → `/auth/callback` → `/onboarding`. Validación de slug en vivo (`/api/public/slugs/[slug]`); al confirmar, `complete_professional_onboarding` crea todo atómicamente y publica `/{slug}`. `p_session_target_min` se toma del manifest de la vertical.
2. **Landing pública:** `src/app/[slug]/page.tsx` con ISR (`revalidate = 3600`) usando cliente público sin cookies; el estado en vivo se hidrata por `/api/public/businesses/[slug]/live`.
3. **Reserva pública:** asistente de 3 pasos → `GET availability` → `POST appointments`. El servidor recalcula disponibilidad, valida Ley 1581 y honeypot, aplica rate limit y delega la inserción en `create_public_appointment`; devuelve `appointment_uuid`, `access_token` y resumen. Lleva a `/t/{token}`.
4. **Cola pública y panel:** `/{slug}/cola` → `create_public_queue_entry` (política de datos, anti-duplicado, posición bajo advisory lock, cierre horario/`time_off`, `origin` `qr`/`public_web`). En `Hoy`, el profesional ve la cola, usa `(+)` (`create_manual_queue_entry`), ajusta `±5 min`, marca ausente o llama.
5. **Realtime acotado:** `Hoy` se suscribe a `postgres_changes` filtrado por `professional_id` bajo RLS; `/t/{token}` escucha broadcasts públicos al topic `queue-entry:<uuid>` con payload mínimo (`uuid`, `position`, `status`, `estimated_start_at`) y refresca vía RPC. El broadcast no lleva PII ni `access_token`.
6. **Atención:** `start_professional_session` bloquea al profesional, valida una única sesión activa, copia ítems planeados y registra `session_started`. Durante la sesión, `ActiveSessionTimer` mantiene el cronómetro por `started_at` y aplica extras optimistas serializados (`set_professional_session_extra`). `finish_professional_session` congela el recibo en `receipts`.
7. **Pago:** `/hoy/recibo/[uuid]` preselecciona método, monto y propina rápida; `confirm_professional_payment` valida y registra el pago en un RPC atómico. Sin pasarelas.
8. **Mensajería:** `sendBusinessMessage` decide política y renderiza la plantilla de la vertical; `message_log` deduplica por `(business_id, dedupe_key)`. `pg_cron` cada 5 min invoca `invoke_messaging_cron_dispatch()` → `POST /api/internal/cron/dispatch` con `CRON_SECRET`. El webhook `/api/webhooks/whatsapp` valida firma y procesa `BAJA`/estados de entrega.
9. **Métricas:** eventos en `usage_events` (por ejemplo `onboarding_completed`, `booking_created`, `queue_joined`, `session_started`, `session_completed`, `payment_recorded`, `appointment_cancelled`, `appointment_no_show`) y 5 vistas de validación para las métricas de `SPEC` §4.

## 5. Rate limiting y protección de endpoints

- **Escrituras públicas** (reserva y cola): cubetas en `public_rate_limits` con vencimiento atómico y digests SHA-256 por IP, teléfono y pasarela; honeypot en reserva; falla abierto sin IP confiable.
- **Lecturas públicas GET:** RPC `consume_public_read_rate_limit` por scope (`slugs` 120/min, `live` 120/min, `availability` 60/min) y hash de IP; las rutas responden `429` con `Retry-After` y `Cache-Control: no-store`; el adaptador falla abierto ante error.
- **Token de cola:** `get_queue_day_context` / `leave_queue` con cubetas por IP+token.
- **Cron y webhook:** comparación de secretos en tiempo constante; `CRON_SECRET` solo servidor.

## 6. UI móvil, PWA y accesibilidad

- Tailwind con tokens por vertical (`themeToCssVariables`); `data-vertical` en contenedores para permitir verificación de aislamiento.
- Objetivos táctiles de al menos 48 px (`min-h-12`), botones de puntero único en lugar de gestos exclusivos, `aria-live` para posición/estado y estados de foco visibles (`:focus-visible`).
- PWA: `src/app/manifest.ts` (manifiesto dinámico con marca), iconos en `public/icons/`, service worker mínimo en `public/sw.js`.
- Modales (QR) cierran con `Escape`, atrapan el foco y lo devuelven al disparador.

## 7. Pruebas y CI

- **Unitarias (Vitest):** `src/core/**/*.test.ts` y adaptadores con `FakeClock`.
- **Base de datos (pgTAP):** `pnpm test:db` contra Supabase CLI local; cubre RLS, RPCs, triggers, restricciones, concurrencia simulada, vistas y hardening.
- **Integración:** `pnpm test:integration` contra Supabase local (reserva pública concurrente, RLS, seed demo, multi-vertical, mensajería/cron, métricas).
- **E2E (Playwright):** `pnpm test:e2e` en viewport `Pixel 7`; `e2e/full-journey.spec.ts` recorre onboarding → reserva → QR/cola → atención con extra → pago → cancelación por token. `global-teardown.ts` limpia datos de prueba.
- **CI:** `.github/workflows/verify.yml` inicia Supabase local, exporta claves, corre `pnpm verify`, instala Chromium y corre E2E. `pnpm verify` no ejecuta E2E.

## 8. Despliegue

- **Vercel:** variables públicas `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (o `ANON_KEY`); secretos de servidor `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET` y, si aplica, `MESSAGE_PROVIDER=whatsapp_cloud` con credenciales Meta. `pnpm env:check` valida el conjunto y bloquea fugas.
- **Supabase remoto:** aplicar migraciones con `supabase db push`; configurar en Vault `onzitas_cron_dispatch_url` y `onzitas_cron_secret` (o `app.settings.*`) para `invoke_messaging_cron_dispatch`.
- **Almacenamiento:** bucket `public-media` y políticas incluidas en migración.
- **Respaldos y planes:** el paso a planes pagos de Vercel/Supabase y el dimensionamiento de costos se definen al escalar a v2; los costos de Meta se documentan en `D-036`.

## 9. Deuda y límites conocidos v1

- `DT-037-WHATSAPP-TEMPLATES`: **cerrada en `T-052`** — el proveedor Cloud envía `type: 'template'` (`es_CO`, parámetros posicionales canónicos; `queue_turn_near` → `turno_por_comenzar`). Requiere app publicada en Meta para tráfico real.
- `DT-AUD-NEW-VERT-SQL`: `complete_professional_onboarding` valida `p_vertical` contra `('barber', 'demo_minimal')`; al añadir verticales comerciales en v2 hay que actualizar esa lista (o migrar a tabla catálogo) y el registro TS.
- Fuera de v1: equipos, pasarelas de pago, apps nativas y verticales comerciales adicionales.
