# OnZitas

PWA móvil de citas, agenda y cola virtual en tiempo real para profesionales independientes. La v1 se valida primero con una vertical comercial (`barber`) y una vertical mínima de contrato (`demo_minimal`) sobre exactamente el mismo esqueleto de pantallas, rutas y base de datos.

La especificación única y obligatoria es [`docs/SPEC.md`](docs/SPEC.md). Las reglas de trabajo entre sesiones están en [`AGENTS.md`](AGENTS.md) y el estado real siempre vive en [`docs/PROGRESS.md`](docs/PROGRESS.md) y [`docs/PLAN.md`](docs/PLAN.md).

## Qué incluye

- Acceso de profesionales por enlace mágico (Supabase Auth) y onboarding atómico en 3 pasos que publica `/{slug}`.
- Perfil, horario semanal con descansos, bloqueos puntuales (`time_off`) y catálogo de servicios con foto opcional en Supabase Storage.
- Landing pública `/{slug}` con ISR, estado en vivo, "Cómo llegar" y CTA fijo de reserva/cola.
- Reserva pública en 3 pasos con disponibilidad real y protección de dobles reservas en Postgres (`btree_gist` + `EXCLUDE`).
- Agenda diaria en `America/Bogota` y cola virtual del día: ingreso por QR (`/{slug}/cola`), alta rápida `(+)`, ajustes `±5 min`, retrasos y avisos de hueco liberado.
- Atención en curso con cronómetro persistente, servicios extra de un toque, recibo congelado y registro de pago confirmado solo por el profesional.
- Vista privada `/t/{token}` para consultar, confirmar, cancelar (hasta 1 h antes) o salir de la cola sin crear cuenta.
- WhatsApp detrás de `MessageProvider`: simulador local con bandeja `/mensajes`, 6 plantillas por vertical, `BAJA`, tope mensual, horario permitido, `pg_cron` cada 5 minutos y adaptador WhatsApp Cloud API.
- Eventos `usage_events` y 5 vistas SQL de validación.
- PWA instalable (manifiesto, iconos y service worker) y UI táctil con objetivos de 48 px y contraste AA.

## Requisitos

- **Node.js 22.15 o superior** (probado en 22 LTS y 26; el seed demo usa `module.registerHooks`).
- **pnpm 10.12.1** (`corepack enable` y `corepack prepare pnpm@10.12.1 --activate`).
- **Docker Desktop** encendido (para Supabase CLI local).
- **Supabase CLI** vía `pnpm dlx supabase`; no hace falta instalarla globalmente.
- Navegador Chromium de Playwright solo si vas a correr E2E: `pnpm exec playwright install chromium`.

## Levantar todo en menos de 15 minutos

> La primera descarga de imágenes de Supabase y de dependencias depende de tu red. Con caché local el arranque completo toma alrededor de 2–3 minutos.

1. **Instalar dependencias**

   ```bash
   corepack enable
   pnpm install
   ```

2. **Iniciar Supabase local y aplicar migraciones**

   ```bash
   SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase start
   SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase db reset
   ```

   `supabase db reset` aplica las 27 migraciones desde cero y deja la base local limpia. En este proyecto local las URLs habituales son: API `http://127.0.0.1:55321`, Studio `http://127.0.0.1:55323` y Mailpit `http://127.0.0.1:55324`.

3. **Crear `.env.local`**

   Copia `.env.example` y completa los valores con lo que imprima `SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase status` (o `supabase status -o env`):

   ```dotenv
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY de supabase status>
   SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY de supabase status>
   CRON_SECRET=<genera uno con: openssl rand -hex 32>
   MESSAGE_PROVIDER=simulator
   ```

   Nunca uses el prefijo `NEXT_PUBLIC_` para `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET` ni credenciales de WhatsApp. `pnpm env:check` verifica las variables de despliegue y detecta fugas.

4. **Arrancar la app**

   ```bash
   pnpm dev
   ```

   Abre `http://localhost:3000`.

5. **Opcional: cargar datos demo y entrar**

   ```bash
   pnpm db:seed:demo
   ```

   Deja el negocio `demo-onzitas`, el usuario `demo@onzitas.local`, servicios, citas, cola, sesiones con pago y el QR en `public/demo-qr.png`. Para entrar:

   - Abre `http://localhost:3000/login` e ingresa `demo@onzitas.local`.
   - El enlace mágico llega a Mailpit: `http://127.0.0.1:55324`.
   - Abre el enlace del correo para entrar al panel en `/hoy` y visita la landing pública en `http://localhost:3000/demo-onzitas`.

6. **Verificar**

   ```bash
   pnpm verify
   ```

   `pnpm verify` ejecuta en orden: reglas de arquitectura y léxico, lint, tipos, unitarias, pgTAP contra Supabase local, integración contra Supabase local y `next build`. Para la suite móvil completa:

   ```bash
   pnpm exec playwright install chromium
   pnpm test:e2e
   ```

## Scripts útiles

| Comando | Para qué sirve |
| --- | --- |
| `pnpm dev` | Servidor de desarrollo en `http://localhost:3000`. |
| `pnpm verify` | Verificación completa obligatoria antes de cerrar una tarea. |
| `pnpm verify:arch` | Reglas de capas (`core/` aislado) y neutralidad léxica de oficios. |
| `pnpm lint` / `pnpm typecheck` | ESLint y TypeScript estricto. |
| `pnpm test` | Pruebas unitarias de Vitest. |
| `pnpm test:db` | pgTAP/RLS contra Supabase local (ejecuta `supabase db reset` si cambiaste SQL). |
| `pnpm test:integration` | Pruebas de integración contra Supabase local. |
| `pnpm test:e2e` | Suite Playwright móvil con teardown automático de datos `@test.local`. |
| `pnpm db:seed:demo` | Siembra idempotente de demo local y QR. |
| `pnpm env:check` | Valida variables de despliegue y secretos filtrados. |

## Arquitectura en una mirada

```text
src/
  config/       Marca (brand.ts) y validación de entorno (Zod).
  core/         Reglas puras del negocio, sin Next.js, Supabase ni React.
  adapters/     Supabase, Storage, Clock, HTTP/IP, mensajería (simulador y Meta), cola, sesión, agenda.
  verticals/    Contrato VerticalDefinition, barber/ y demo_minimal/.
  app/          Rutas Next.js (App Router), UI, Server Actions y Route Handlers.
supabase/
  migrations/   Esquema, RLS, RPCs, triggers, Realtime, pg_cron y migraciones incrementales.
  tests/        pgTAP de RLS, concurrencia, invariantes y contratos SQL.
e2e/            Suite Playwright móvil y teardown local/CI.
docs/           SPEC, plan, progreso, decisiones, deudas, arquitectura y playbooks.
```

- `core/` jamás importa `next/*`, `@supabase/*`, `react` ni `adapters/`/`app/`; el reloj se inyecta con `Clock`.
- El nombre visible de marca se importa desde `src/config/brand.ts`.
- Las palabras de oficio (`barber`, `barbero`, `barbería`) están prohibidas fuera de `src/verticals/barber/`; los textos viven en `copy.ts` de cada vertical.
- En v1 hay 1 profesional por negocio; no existen tablas de equipos. Los `id` son `BIGINT` internos y los `uuid`/`access_token` son lo único expuesto al público.
- No hay pasarelas de pago: el profesional solo registra y confirma pagos.

Más detalle en [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) y [`docs/CTX.md`](docs/CTX.md).

## Documentación del proyecto

| Documento | Contenido |
| --- | --- |
| [`docs/SPEC.md`](docs/SPEC.md) | Especificación de producto y técnica; fuente de verdad. |
| [`docs/PLAN.md`](docs/PLAN.md) | Fases, tareas y criterios de aceptación. |
| [`docs/PROGRESS.md`](docs/PROGRESS.md) | Estado exacto, último commit, siguiente paso y bitácora. |
| [`docs/DECISIONES.md`](docs/DECISIONES.md) | Registro consolidado e indexado de decisiones cerradas. |
| [`docs/DEUDAS_TECNICAS.md`](docs/DEUDAS_TECNICAS.md) | Deudas abiertas y resueltas con ubicación exacta. |
| [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) | Capas, datos, seguridad, concurrencia, flujos y pruebas. |
| [`docs/CTX.md`](docs/CTX.md) | Contexto operativo resumido para agentes y nuevos colaboradores. |
| [`docs/AUDITORIA_ENTREGA.md`](docs/AUDITORIA_ENTREGA.md) | Auditoría punto por punto de `SPEC` §18 y checklist de pendientes externos del dueño. |
| [`docs/playbooks/`](docs/playbooks) | Verificación, relevo entre sesiones y alta de nuevas verticales. |

## Despliegue y pendientes del dueño

- **App:** Vercel con Next.js 15 (App Router) y variables públicas/servidor separadas.
- **Datos:** Supabase remoto; las migraciones se aplican con `supabase db push` tras revisar el diff y antes de desplegar. No se editan migraciones ya aplicadas.
- **Cron:** `pg_cron` cada 5 minutos llama vía `pg_net` a `POST /api/internal/cron/dispatch` con `CRON_SECRET`; en remoto el secreto y la URL se configuran en Vault (`onzitas_cron_dispatch_url`, `onzitas_cron_secret`) o `app.settings.*`.
- **WhatsApp:** `MESSAGE_PROVIDER=simulator` por defecto; `whatsapp_cloud` requiere credenciales de Meta y plantillas aprobadas (`DT-037-WHATSAPP-TEMPLATES`).
- **Pendientes externos del dueño:** verificación marcaria SIC y dominios de OnZitas, cuenta/plantillas de Meta WhatsApp Business y paso futuro a planes pagos v2. El checklist accionable y la auditoría contra `SPEC` §18 están en [`docs/AUDITORIA_ENTREGA.md`](docs/AUDITORIA_ENTREGA.md).
