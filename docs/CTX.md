# CTX — Contexto operativo de OnZitas

Resumen compacto para que un agente o colaborador nuevo entienda el proyecto sin releer todo el historial. La fuente de verdad sigue siendo [`docs/SPEC.md`](SPEC.md); ante conflicto, manda la especificación y luego [`docs/DECISIONES.md`](DECISIONES.md).

## Qué es

OnZitas es una PWA móvil para profesionales independientes (primera vertical comercial: `barber`) que combina:

1. Panel privado: onboarding, perfil, horario, servicios, agenda diaria, cola del día, atención en curso, recibos, registro de pagos y bandeja de mensajes.
2. Landing pública `/{slug}`: servicios, fotos, precios, estado en vivo, cómo llegar y CTAs de reserva/cola.
3. Reserva pública y cola virtual sin cuenta, gestionadas por el cliente mediante un enlace secreto `/t/{token}`.
4. Mensajería WhatsApp con simulador local por defecto y adaptador real WhatsApp Cloud API listo para credenciales del dueño.

**Fuera de alcance v1:** equipos/multi-profesional, pasarelas de pago o cobros, apps nativas en tiendas, verticales comerciales adicionales, campos polimórficos, marketplace o mapa público.

## Stack y comandos

- Next.js 15 (App Router) + React 19 + Tailwind CSS + TypeScript estricto + Zod.
- Supabase local (Postgres, Auth, Storage, Realtime, `pg_cron`, `pg_net`) vía Supabase CLI + Docker.
- Vitest (unitarias/integración), pgTAP (`supabase test db`), Playwright (E2E móvil).
- Gestor: pnpm 10.12.1; Node >= 22.

```bash
SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase start
SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase db reset
pnpm dev
pnpm verify          # arch + lint + typecheck + unit + pgTAP + integración + build
pnpm test:e2e        # Playwright móvil; teardown limpia @test.local
pnpm db:seed:demo    # datos demo + public/demo-qr.png
```

La guía de arranque paso a paso está en [`README.md`](../README.md).

## Mapa del repositorio

| Ruta | Responsabilidad |
| --- | --- |
| `src/config/brand.ts` | Marca (`BRAND.name = "OnZitas"`, slug, prefijo/sufijo). Única fuente visible. |
| `src/config/env.ts`, `server-env.ts` | Validación Zod de entorno público/servidor y prohibición de secretos con prefijo público. |
| `src/core/` | Reglas puras del negocio; sin `next/*`, `@supabase/*`, `react` ni `adapters/`/`app/`. Clock inyectado. |
| `src/adapters/` | I/O: Supabase (server/browser/admin/public read), Storage, reloj, HTTP/IP, agenda, booking, cola, sesión, mensajería. |
| `src/verticals/` | `types.ts` (contrato `VerticalDefinition`), `registry.ts`, `barber/` y `demo_minimal/` (`manifest.ts`, `copy.ts`, `theme.ts`). |
| `src/app/` | Rutas Next.js, UI, Server Actions y Route Handlers. |
| `supabase/migrations/` | 27 migraciones SQL, de la base inicial al hardening de Fase 6. |
| `supabase/tests/` | 24 archivos pgTAP de RLS, concurrencia, invariantes y contratos. |
| `e2e/` | 13 specs Playwright móviles (14 pruebas) + helpers Mailpit/onboarding + teardown. |
| `scripts/` | `seed-demo.mjs`, `verify-architecture.mjs`, `verify-env.mjs`. |
| `docs/playbooks/` | Procedimientos de verificación, relevo y nueva vertical. |

## Reglas duras que nunca se rompen

1. **SPEC manda.** No inventar funciones fuera de `docs/SPEC.md`; micro-decisiones nuevas se registran con fecha en `docs/DECISIONES.md`.
2. **Neutralidad léxica:** `barber`, `barbero`, `barberia`, `barbería` prohibidos fuera de `src/verticals/barber/`. `pnpm verify:arch` falla si aparecen. Textos en `copy.ts` de cada vertical.
3. **Aislamiento de `core/`:** sin imports de `next/*`, `@supabase/*`, `react`, `adapters/`, `app/`; `pnpm verify:arch` lo verifica.
4. **Marca centralizada:** `OnZitas` y su slug se leen de `src/config/brand.ts`.
5. **Identificadores:** `id BIGINT` interno y todas las FKs; `uuid` y `access_token` (128 bits hex) en URLs/JSON públicos; nunca exponer `id` secuencial ni permitir gestionar turnos solo con teléfono.
6. **Seguridad:** secretos (`SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, tokens Meta) solo en servidor (`server-only`); prohibido `NEXT_PUBLIC_*` para ellos. Escrituras de negocio bajo RLS con la sesión real del profesional; `service_role` solo para tareas administrativas acotadas (seed, webhook, cron, teardown E2E, tests que preparan datos). Las pruebas de RLS/escritura se corren con el rol real (`authenticated`/`anon`).
7. **Concurrencia e integridad en Postgres:** `btree_gist` + `EXCLUDE` para citas, `time_off` y unicidad de turnos activos; `pg_advisory_xact_lock` para serializar cola/citas/sesiones; triggers `BEFORE UPDATE` para inmutabilidad de citas, sesiones, ítems, recibos y pagos; RPCs `SECURITY DEFINER` con `set search_path = ''`.
8. **1 profesional por negocio en v1:** `professionals.business_id` es único; no existen tablas `teams`/`invitations`.
9. **Pagos solo registro:** sin pasarelas; el profesional confirma manualmente (`payment_methods` + `payments`).
10. **Imágenes:** siempre Supabase Storage detrás de `FileStorage`; nada de Google Drive.
11. **Migraciones:** en proyecto ya desplegado no se editan migraciones aplicadas: se crea una nueva; localmente tras cambiar SQL se ejecuta `supabase db reset` y luego `pnpm test:db`.
12. **Verificación:** una tarea se cierra solo con `pnpm verify` en verde; si tocó UI, correr el E2E del flujo. Marcar `[x]` en `docs/PLAN.md`, actualizar `docs/PROGRESS.md` y commit atómico `T-0XX: descripción`.

## Modelo de datos (resumen)

- **Núcleo del negocio:** `businesses`, `professionals`, `services`, `working_hours`, `time_off`, `payment_methods`.
- **Clientes y reservas:** `customers`, `appointments`, `appointment_services`.
- **Cola:** `queue_entries`, `queue_entry_services`.
- **Atención y dinero:** `sessions`, `session_items`, `receipts`, `payments`.
- **Operación/comunicaciones:** `message_log`, `usage_events`, `public_rate_limits`.
- **Vistas de validación:** `v_weekly_active_professionals`, `v_weekly_completed_sessions`, `v_self_service_ratio`, `v_no_show_rate`, `v_retention_week_4` (`security_invoker = true`, solo `authenticated`/`service_role`).
- RLS activo en todas las tablas de `public`; `anon` solo accede a RPCs públicas acotadas y lecturas públicas definidas; nunca `SELECT` directo sobre tablas privadas.

## Flujos clave y ubicación

| Flujo | Punto de entrada | Regla central |
| --- | --- | --- |
| Onboarding atómico | `/onboarding` + `complete_professional_onboarding` | 1 RPC crea negocio, profesional, horario, servicio, medios de pago y evento. `session_target_min` viene del manifest de la vertical. |
| Validación de slug | `GET /api/public/slugs/[slug]` + `is_business_slug_available` | Lista reservada única en SQL y TS; detección de borradores; el wizard bloquea `Continuar` hasta `available`. |
| Landing pública | `src/app/[slug]/page.tsx` | ISR con cliente público sin cookies + estado en vivo por `/api/public/businesses/[slug]/live`. |
| Reserva pública | `/{slug}/reservar` + `POST /api/public/businesses/[slug]/appointments` | Disponibilidad real (`generateAvailableSlots`), rate limit por IP/teléfono, honeypot, Ley 1581, `EXCLUDE` → `slot_taken`, tope 3 citas futuras activas. |
| Gestión por token | `/t/[token]` + `confirm_appointment` / `cancel_appointment` / `get_token_status` | Token secreto; ventana de cancelación 60 min; headers `no-referrer`, `no-store`, `noindex`. |
| Cola del día | `/{slug}/cola` + `create_public_queue_entry` | Posición bajo advisory lock, anti-duplicado mismo día, bloqueo por horario/`time_off`/cierre, `origin` `qr`/`public_web`. |
| Predicción de cola | `core/queue/queue-prediction.ts` | Motor único para `Hoy`, `/t/{token}` y disponibilidad; media histórica por servicio, descansos, `time_off`, citas y `late_tolerance_min`. |
| Agenda y estados | `/agenda` + `transition_professional_appointment_status` / `reschedule_professional_appointment` | Máquina de estados pura replicada en trigger; `no_asistio` solo tras `starts_at`. |
| Sesión en curso | `/hoy/sesion` + `start_professional_session` / `finish_professional_session` | Una sesión activa por profesional, cronómetro por `started_at`, copia de ítems, servicios extra idempotentes. |
| Recibo y pago | `/hoy/recibo/[uuid]` + `confirm_professional_payment` | Snapshot congelado en `session_items`/`receipts`, inmutabilidad por trigger, pago confirmado solo por profesional. |
| Mensajería | `/mensajes`, `/api/webhooks/whatsapp`, `/api/internal/cron/dispatch`, `invoke_messaging_cron_dispatch` | `evaluateMessagePolicy` (opt-out → tope → horario 07:00–21:00), dedupe por `message_log`, cron cada 5 min, `BAJA`. |

## Entorno local y pruebas

- Supabase local: API `http://127.0.0.1:55321`, Studio `http://127.0.0.1:55323`, Mailpit `http://127.0.0.1:55324` y Postgres en `postgresql://postgres:postgres@127.0.0.1:55322/postgres`.
- Para tests E2E, `playwright.config.ts` levanta `next dev` en `http://localhost:3000` y `e2e/global-teardown.ts` borra negocios/usuarios `@test.local`, Storage y `public_rate_limits`; no toca usuarios reales ni el seed demo.
- Las pruebas de integración no cargan `.env.local` automáticamente; los tests que necesitan el cliente público leen `readLocalSupabaseStatus()` y setean/restauran el entorno.
- Tras cambios de esquema: `SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase db reset`, `pnpm test:db`, `pnpm test:integration`, `pnpm verify`.
- CI (`.github/workflows/verify.yml`) levanta Supabase local, exporta sus claves a `$GITHUB_ENV`, ejecuta `pnpm verify` y luego `pnpm test:e2e`.

## Dónde mirar según la tarea

1. Estado y siguiente paso: [`docs/PROGRESS.md`](PROGRESS.md) y [`docs/PLAN.md`](PLAN.md).
2. Qué está decidido y por qué: [`docs/DECISIONES.md`](DECISIONES.md).
3. Deuda pendiente: [`docs/DEUDAS_TECNICAS.md`](DEUDAS_TECNICAS.md).
4. Diseño técnico detallado: [`docs/ARQUITECTURA.md`](ARQUITECTURA.md).
5. Auditoría final y pendientes del dueño: [`docs/AUDITORIA_ENTREGA.md`](AUDITORIA_ENTREGA.md).
6. Alta de vertical: [`docs/playbooks/new-vertical.md`](playbooks/new-vertical.md).
7. Verificación y relevo: [`docs/playbooks/verify.md`](playbooks/verify.md) y [`docs/playbooks/handoff.md`](playbooks/handoff.md).
