# Especificación técnica y de producto — OnZitas (v1)

Última actualización: 6 de diciembre de 2026 · @Kalet

## 1. Resumen y objetivo

Se construye desde cero una aplicación web móvil primero (responsive e instalable en el celular como PWA, sin tiendas de apps en la v1) que le da a cada profesional un panel para manejar sus citas, su cola virtual en vivo y el registro de sus atenciones, y una landing pública en `/{slug}` donde sus clientes ven servicios, precios y fotos, reservan según disponibilidad real o entran a la cola del día.

**Nota de lenguaje:** en este documento se mencionan ejemplos de barbería porque es la primera vertical comercial, pero en la base de datos, rutas, lógica compartida y componentes está **prohibido** escribir nombres de oficio fijos (`barber`, `barbero`, `barbería`). Todo el motor usa términos neutros (`business`, `professional`, `customer`, `service`, `appointment`, `queue_entry`, `session`) y lee textos y colores de la vertical activa (sección 13).

**Proyecto limpio:** este documento es la única fuente de verdad. No se reutiliza código ni base de datos de versiones o repositorios anteriores. Se despliega en Vercel + Supabase.

**Meta de la v1:** un MVP funcional desplegado en una URL real para validar uso semanal sostenido con 2 o 3 profesionales reales y sus clientes durante al menos 4 semanas.

**Principios de producto (no negociables):**

- **Mínimos toques:** cada acción frecuente del profesional se resuelve en 1 o 2 toques.
- **Interfaz directa:** sin mensajes inflados, sin textos largos, sin modales de confirmación salvo acciones destructivas irreversibles (preferir deshacer con aviso breve).
- **Manos ocupadas o mojadas:** botones táctiles grandes (mínimo 48 px), atajos de un toque y cero formularios largos durante una atención.
- **La app solo registra información:** los pagos se registran (método, monto y propina) y los confirma únicamente el profesional. La app no cobra, no procesa tarjetas, no mueve dinero ni emite facturación electrónica DIAN.

---

## 2. Nombre del producto: OnZitas

El nombre oficial del producto es **OnZitas** (siempre escrito con `O` y `Z` mayúsculas: `OnZitas`).

- **Origen:** combina *"On"* (en línea, activo) + *"Zitas"* (citas), con guiño fonético cercano en Colombia y sin atar la marca a un oficio específico (funciona igual para barbería, uñas, peluquería o spa).
- **Fuente única en código:** toda referencia visible al nombre, dominio y metadatos de marca vive en `config/brand.ts` (`BRAND_NAME = "OnZitas"`, `BRAND_SHORT_NAME = "OnZitas"`, `BRAND_SLUG = "onzitas"`). Ningún componente escribe el nombre de marca fijo fuera de esa configuración.
- **Guía visual del nombre:** en interfaz y logotipo se respeta la grafía `OnZitas` (diferenciando visualmente `On` y `Zitas`) para reforzar la lectura *"On + Citas"*.
- **Pendientes legales y de dominio del dueño antes de lanzamiento comercial:**
  1. Consultar antecedentes marcarios en la SIC (Colombia, clases 9, 35 y 42) tanto para `"Onzitas"` como para su equivalente fonético `"Oncitas"`.
  2. Registrar el dominio principal (`onzitas.co` / `onzitas.com`) y, de estar libre, el dominio espejo con `c` (`oncitas.co` / `oncitas.com`) redirigiendo con HTTP 301 al principal para cubrir el seseo cuando el nombre se transmite de voz.
  3. Reservar el usuario `@onzitas` en Instagram, TikTok y WhatsApp Business.

---

## 3. Reglas de trabajo para el agente

El agente construye el proyecto siguiendo `AGENTS.md`, `docs/PLAN.md` y esta especificación, sin pedir confirmación por decisiones menores de implementación.

- **Sub-agentes:** puede usar sub-agentes para (a) trabajo paralelo en módulos que no tocan los mismos archivos y (b) la revisión independiente obligatoria al cerrar la entrega (pasándole únicamente `docs/SPEC.md` y el diff).
- **Skills:** antes de implementar con Next.js, React o Supabase, revisa si hay skills instaladas o disponibles (por ejemplo mediante `find-skills` si el entorno tiene red); si el entorno es local/sandbox sin acceso a catálogo externo, continúa sin bloquearse siguiendo las reglas de este documento.
- **Maquetas antes de lógica de negocio (`T-009b`):** al final de la Fase 0 se construyen las maquetas estáticas de las 5 pantallas clave (Hoy, Cola, Atención en curso, Landing pública y Reservar) siguiendo la sección 12, de modo que las fases 1 a 4 conecten datos sobre una interfaz coherente.
- **Ambigüedad:** si surge un detalle menor no cubierto aquí, elige la opción más simple, regístrala con fecha y motivo en `docs/DECISIONES.md` y avanza. Solo se detiene ante acciones irreversibles, credenciales externas (`T-010`) o costos económicos reales (`T-037`).
- **Documentación del repositorio:** mantiene actualizados `docs/PROGRESS.md`, `docs/DECISIONES.md`, `docs/CTX.md`, `docs/ARQUITECTURA.md` y `README.md`.

---

## 4. Alcance de la v1 y hoja de ruta

### Dentro de la v1 (construir ahora)

- Registro e inicio de sesión del profesional con correo y enlace mágico (Supabase Auth).
- Relación **1 negocio = 1 profesional** en la operación de la v1 (con esquema de base de datos que permite N profesionales por negocio en v2 sin migrar tablas).
- Onboarding de 3 pasos (nombre/slug, horario base y primer servicio).
- Perfil del negocio/profesional: foto, bio, dirección, coordenadas (`lat`, `lng`), redes sociales y `slug` único.
- Catálogo de servicios: nombre, precio entero en COP, duración en minutos, foto opcional y estado activo/inactivo.
- Landing pública `/{slug}` con ISR, botón "Cómo llegar", estado en vivo de cola/disponibilidad y botón fijo "Reservar".
- Agenda de citas con disponibilidad real (citas + cola en una misma línea de tiempo) y bloqueo estricto de dobles reservas en base de datos.
- Cola virtual del día en tiempo real: entrada por cliente vía QR (`/{slug}/cola`), entrada rápida por el profesional (`+`), ajuste manual de hora (`+5 / -5 min`) y prevención de duplicados el mismo día.
- Vista privada del turno del cliente sin cuenta mediante enlace con token secreto `/t/{token}` para consultar estado en vivo, salirse de la cola o cancelar cita (hasta 1 h antes).
- Atención en curso: cronómetro con meta de 45 min persistido con `started_at`, atajos de servicios extra con un toque, resumen de cuenta y registro de pago (método configurable, monto y propina) confirmado solo por el profesional.
- Mensajes de WhatsApp detrás de interfaz `MessageProvider`: simulador por defecto con registro en `message_log`, 6 plantillas por vertical, consentimiento, baja (`BAJA`), ventana horaria permitida, contador mensual con tope y despacho vía `pg_cron`, más adaptador real de WhatsApp Cloud API.
- Motor de verticales basado en `copy.ts` y `theme.ts`: vertical `barber` completa + 1 vertical mínima de prueba (`demo_minimal`) para verificar el contrato automático.
- PWA instalable (manifiesto, iconos y service worker mínimo).
- Eventos de uso (`usage_events`) y vistas SQL para medir las 5 métricas de validación.

### Fuera de la v1 (no construir ahora — reservado para v2 / versión de pago)

- **Equipos de varios profesionales** (invitaciones, roles admin/member, ingresos consolidados del equipo y reserva con "el primero disponible"): pasan íntegramente a la versión de pago (v2). No se crean tablas `teams`, `team_members` ni `invitations` en la v1.
- Pasarelas de pago, cobros en línea, enlaces bancarios o facturación electrónica DIAN.
- Apps nativas en App Store / Google Play y notificaciones push nativas.
- Verticales comerciales adicionales (`nails`, `hair_women`, `spa`), campos polimórficos `extra` por vertical o layouts reordenables dinámicamente (`flow.ts`).
- Calificaciones públicas, rankings entre profesionales, red social, marketplace o mapa público de negocios.

### Hoja de ruta

| Versión | Qué incluye | Condición de paso |
| --- | --- | --- |
| **v1 — Validar** | PWA móvil, 1 profesional por negocio, agenda + cola híbrida, `/t/{token}`, atención con cronómetro, registro de pagos, WhatsApp (simulador + Cloud API con tope), `barber` + vertical de prueba | Se construye ahora |
| **v2 — Monetizar y escalar** | Equipos multi-profesional con permisos e ingresos consolidados (plan de pago), verticales `nails`/`hair_women`/`spa`, apps en tiendas con push, mapa de descubrimiento local, planes pagos de Vercel y Supabase | Uso real validado en v1 durante 4 semanas |

### Las 5 métricas de validación de la v1 (vistas SQL sobre `usage_events`, `sessions` y `appointments`)

1. `v_weekly_active_professionals`: profesionales con al menos 1 sesión completada en la semana.
2. `v_weekly_completed_sessions`: atenciones completadas por negocio y semana.
3. `v_self_service_ratio`: porcentaje de citas y entradas a cola creadas por enlace público o QR (`origin IN ('public_web', 'qr')`) frente a las ingresadas manualmente por el profesional (`origin = 'manual'`).
4. `v_no_show_rate`: porcentaje de citas/turnos marcados `no_asistio` o `ausente` sobre el total programado/llamado.
5. `v_retention_week_4`: profesionales que registran actividad en la semana 4 tras su primera sesión completada.

---

## 5. Roles, identidad y acceso público

| Actor | Autenticación | Cómo opera | Nombre en vertical `barber` |
| --- | --- | --- | --- |
| `professional` | Supabase Auth (enlace mágico al correo) | Administra su negocio, agenda, cola, servicios, sesiones y pagos | Barbero |
| `customer` | Sin cuenta ni contraseña | Reserva o entra a la cola con nombre y celular; gestiona su turno desde `/t/{token}` | Cliente |

### Regla de negocio vs profesional en v1

- Cada profesional registrado mediante el onboarding crea exactamente **1 fila en `businesses`** y **1 fila en `professionals`** con `professionals.business_id = businesses.id`.
- En la v1 existe una restricción lógica de 1 profesional por negocio, pero todas las tablas operativas (`services`, `appointments`, `queue_entries`, `sessions`, `receipts`) referencian tanto `business_id` como `professional_id`. Así, cuando la v2 habilite equipos, bastará permitir varios `professionals` dentro del mismo `business_id` sin migrar datos históricos.
- El único `slug` público existe en `businesses.slug` y resuelve la ruta `/{slug}`. `professionals` no tiene `slug` propio en la v1 para evitar colisiones de rutas.

### Regla estricta de identificadores (`id` vs `uuid` vs `access_token`)

1. **`id` (`BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY`):** llave primaria interna de todas las tablas de dominio. **Todas** las llaves foráneas internas (`business_id`, `professional_id`, `customer_id`, `service_id`, `appointment_id`, `queue_entry_id`, `session_id`, `receipt_id`, `payment_method_id`) apuntan al `id` numérico `BIGINT`.
2. **`uuid` (`UUID NOT NULL UNIQUE DEFAULT gen_random_uuid()`):** presente en `businesses`, `professionals`, `services`, `customers`, `appointments`, `queue_entries`, `sessions`, `receipts` y `time_off`. Cualquier respuesta JSON enviada al cliente público o expuesta en atributos HTML usa `uuid`, nunca el `id` secuencial.
3. **`user_id` (`UUID NOT NULL UNIQUE REFERENCES auth.users(id)`):** exclusivo de `professionals` para vincular la sesión de Supabase Auth con el profesional.
4. **`access_token` (`TEXT NOT NULL UNIQUE`):** token secreto aleatorio de alta entropía (mínimo 32 caracteres hexadecimales / 128 bits generados con `encode(gen_random_bytes(16), 'hex')`) en `appointments` y `queue_entries`. Es la única credencial que permite a un cliente sin cuenta ver el detalle privado de su turno en `/t/{token}`, confirmar asistencia, cancelar su cita o salirse de la cola. Nunca se permite cancelar ni consultar un turno privado pasando únicamente el número de celular.

---

## 6. Arquitectura y stack técnico

Un único repositorio **Next.js (App Router, TypeScript estricto)** desplegable en Vercel y respaldado por **Supabase** (Postgres, Auth, Storage, Realtime y `pg_cron`).

| Capa / Servicio | Tecnología | Reglas de implementación |
| --- | --- | --- |
| Frontend | Next.js (App Router) + React + Tailwind CSS | Mobile-first, PWA instalable, cero lógica de negocio en componentes |
| Backend | Route Handlers / Server Actions | Validación con Zod en cada entrada; delega reglas a `core/` |
| Base de datos | Supabase Postgres | Migraciones SQL deterministas en `supabase/migrations/`, RLS en el 100 % de tablas, extensión `btree_gist` |
| Autenticación | Supabase Auth | Enlace mágico por correo (OTP/magic link) para `professional` |
| Archivos | Supabase Storage | Detrás de interfaz `FileStorage`; límite 2 MB, compresión antes de subir; prohibido usar Google Drive |
| Tiempo real | Supabase Realtime | Suscripción acotada únicamente a la vista activa de cola (nunca global) |
| Tareas programadas | Supabase `pg_cron` + `pg_net` | Única vía para recordatorios y reactivación: job cada 5 minutos llamando a `/api/internal/cron/dispatch` con `CRON_SECRET` |
| WhatsApp | Simulador local + WhatsApp Cloud API | Detrás de interfaz `MessageProvider`; simulador activo por defecto |
| QR | Librería `qrcode` en cliente/servidor | Apunta a `https://<dominio>/{slug}/cola`, descargable/imprimible y vista a pantalla completa |
| Pruebas | Vitest + Playwright + Supabase CLI local | Unitarias en `core/`, integración/RLS contra Supabase local y E2E móvil con Playwright |

### Capas del código y regla de dependencias

```text
src/
  config/       # brand.ts y constantes de entorno validadas con Zod
  core/         # Reglas puras del dominio (disponibilidad, cola, predicción, cuenta, cronómetro, estados, contratos)
  adapters/     # Supabase repositorios, Supabase FileStorage, Clock real/falso, MessageProvider (simulador y Meta Cloud API)
  verticals/    # Registro de verticales, barber/ y demo_minimal/ (manifest.ts, copy.ts, theme.ts)
  app/          # Rutas Next.js, componentes UI puros, Server Actions y Route Handlers
```

- **Dirección única de dependencia:** `app/` → (`verticals/`, `adapters/`, `core/`) y `adapters/` → `core/` y `verticals/` → `core/`.
- **Regla verificada en CI (`T-003`):** `src/core/` no puede importar nada de `next/*`, `@supabase/*`, `react` ni `src/adapters/*` o `src/app/*`.
- **Regla léxica verificada en CI (`T-003`):** las cadenas `barber`, `barbero`, `barberia`, `barbería` (insensible a mayúsculas) no pueden aparecer fuera de `src/verticals/barber/` (y los tests específicos de esa carpeta si los hubiera dentro de ella).

---

## 7. Modelo de datos completo (Postgres / Supabase)

Todas las tablas viven en `public`, tienen **RLS habilitado** (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`) y llevan `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` y `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()` (actualizado por trigger).

### Extensiones requeridas en migración inicial

- `pgcrypto` (para `gen_random_uuid()` y `gen_random_bytes()`).
- `btree_gist` (para la restricción de exclusión de solapes en `appointments`).
- `pg_cron` y `pg_net` (para el despacho periódico de recordatorios cada 5 minutos; en entorno de pruebas si `pg_cron` no está activo en un contenedor mínimo, la migración lo encapsula o documenta en el setup de Supabase CLI, donde sí viene soportado).

### Tablas y columnas clave

#### 1. `businesses`
- `id BIGINT PK`, `uuid UUID UNIQUE NOT NULL`
- `slug TEXT UNIQUE NOT NULL` (formato `^[a-z0-9]+(?:-[a-z0-9]+)*$`, 3–40 caracteres, validado contra lista de slugs reservados: `login`, `onboarding`, `app`, `hoy`, `agenda`, `servicios`, `perfil`, `api`, `t`, `admin`, `privacy`, `terms`, `manifest.webmanifest`, etc.)
- `name TEXT NOT NULL`
- `vertical TEXT NOT NULL DEFAULT 'barber'` (clave registrada en `verticals/`)
- `timezone TEXT NOT NULL DEFAULT 'America/Bogota'`
- `whatsapp_phone TEXT NULL` (E.164, ej. `+573001234567`)
- `address TEXT NULL`, `lat DOUBLE PRECISION NULL`, `lng DOUBLE PRECISION NULL`
- `instagram_handle TEXT NULL`, `tiktok_handle TEXT NULL`
- `late_tolerance_min INTEGER NOT NULL DEFAULT 10`
- `whatsapp_monthly_limit INTEGER NOT NULL DEFAULT 250`
- `is_onboarding_complete BOOLEAN NOT NULL DEFAULT false`

#### 2. `professionals`
- `id BIGINT PK`, `uuid UUID UNIQUE NOT NULL`
- `business_id BIGINT NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE` *(en v1 `UNIQUE` garantiza 1 profesional por negocio; en v2 se elimina este índice único para habilitar equipos)*
- `user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE`
- `display_name TEXT NOT NULL`
- `bio TEXT NULL`
- `avatar_storage_path TEXT NULL`
- `gallery_storage_paths TEXT[] NOT NULL DEFAULT '{}'`
- `session_target_min INTEGER NOT NULL DEFAULT 45`
- `is_active BOOLEAN NOT NULL DEFAULT true`

#### 3. `services`
- `id BIGINT PK`, `uuid UUID UNIQUE NOT NULL`
- `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
- `professional_id BIGINT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE`
- `name TEXT NOT NULL`
- `price_cop INTEGER NOT NULL CHECK (price_cop >= 0)` (pesos enteros, sin decimales)
- `duration_min INTEGER NOT NULL CHECK (duration_min BETWEEN 5 AND 480)`
- `photo_storage_path TEXT NULL`
- `is_active BOOLEAN NOT NULL DEFAULT true`
- `sort_order INTEGER NOT NULL DEFAULT 0`

#### 4. `working_hours`
- `id BIGINT PK`
- `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
- `professional_id BIGINT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE`
- `day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6)` (`0` = domingo … `6` = sábado)
- `is_working BOOLEAN NOT NULL DEFAULT true`
- `start_time TIME NOT NULL`
- `end_time TIME NOT NULL`
- `break_start TIME NULL`, `break_end TIME NULL`
- Restricciones: `UNIQUE (professional_id, day_of_week)`, `CHECK (end_time > start_time)` y descanso consistente: ambos nulos, o ambos presentes con `break_start >= start_time`, `break_end <= end_time` y `break_end > break_start`.

#### 5. `time_off`
- `id BIGINT PK`, `uuid UUID UNIQUE NOT NULL`
- `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
- `professional_id BIGINT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE`
- `starts_at TIMESTAMPTZ NOT NULL`, `ends_at TIMESTAMPTZ NOT NULL`
- `reason TEXT NULL`
- `CHECK (ends_at > starts_at)`
- **Restricción anti-solape:** `EXCLUDE USING gist (professional_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)` para que dos bloqueos del mismo profesional no se crucen nunca.

#### 6. `customers`
- `id BIGINT PK`, `uuid UUID UNIQUE NOT NULL`
- `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
- `full_name TEXT NOT NULL`
- `phone_e164 TEXT NOT NULL` (formato E.164 validado: `^\+[1-9][0-9]{7,14}$`)
- `whatsapp_opt_in BOOLEAN NOT NULL DEFAULT false`
- `whatsapp_opt_in_at TIMESTAMPTZ NULL`
- `whatsapp_opted_out_at TIMESTAMPTZ NULL`
- `data_policy_accepted_at TIMESTAMPTZ NULL`
- `last_completed_session_at TIMESTAMPTZ NULL`
- `deletion_requested_at TIMESTAMPTZ NULL`
- `UNIQUE (business_id, phone_e164)`

#### 7. `appointments` y `appointment_services`
- `appointments`:
  - `id BIGINT PK`, `uuid UUID UNIQUE NOT NULL`
  - `access_token TEXT UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex')`
  - `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
  - `professional_id BIGINT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE`
  - `customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT`
  - `starts_at TIMESTAMPTZ NOT NULL`, `ends_at TIMESTAMPTZ NOT NULL`
  - `total_price_cop INTEGER NOT NULL CHECK (total_price_cop >= 0)`
  - `total_duration_min INTEGER NOT NULL CHECK (total_duration_min > 0)`
  - `status TEXT NOT NULL CHECK (status IN ('programada', 'confirmada', 'en_curso', 'completada', 'cancelada', 'no_asistio'))`
  - `origin TEXT NOT NULL CHECK (origin IN ('public_web', 'manual'))`
  - `cancelled_at TIMESTAMPTZ NULL`, `cancellation_source TEXT NULL CHECK (cancellation_source IN ('customer', 'professional'))`
  - **Restricción anti-solape obligatoria (`btree_gist`):**
    ```sql
    EXCLUDE USING gist (
      professional_id WITH =,
      tstzrange(starts_at, ends_at, '[)') WITH &&
    ) WHERE (status IN ('programada', 'confirmada', 'en_curso'))
    ```
- `appointment_services`:
  - `id BIGINT PK`
  - `appointment_id BIGINT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE`
  - `service_id BIGINT NOT NULL REFERENCES services(id) ON DELETE RESTRICT`
  - `service_name_snapshot TEXT NOT NULL`
  - `price_cop_snapshot INTEGER NOT NULL`
  - `duration_min_snapshot INTEGER NOT NULL`
  - `UNIQUE (appointment_id, service_id)`

#### 8. `queue_entries` y `queue_entry_services`
- `queue_entries`:
  - `id BIGINT PK`, `uuid UUID UNIQUE NOT NULL`
  - `access_token TEXT UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex')`
  - `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
  - `professional_id BIGINT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE`
  - `customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT`
  - `queue_date DATE NOT NULL` (fecha local del negocio en `America/Bogota`)
  - `position INTEGER NOT NULL`
  - `estimated_start_at TIMESTAMPTZ NULL`
  - `manual_offset_min INTEGER NOT NULL DEFAULT 0`
  - `status TEXT NOT NULL CHECK (status IN ('esperando', 'llamado', 'en_curso', 'completado', 'ausente', 'cancelado'))`
  - `origin TEXT NOT NULL CHECK (origin IN ('qr', 'public_web', 'manual'))`
  - `called_at TIMESTAMPTZ NULL`
  - **Índice único parcial anti-duplicados del mismo día:**
    ```sql
    CREATE UNIQUE INDEX idx_queue_unique_active_customer_per_day
      ON queue_entries (professional_id, customer_id, queue_date)
      WHERE status IN ('esperando', 'llamado', 'en_curso');
    ```
- `queue_entry_services`:
  - `id BIGINT PK`
  - `queue_entry_id BIGINT NOT NULL REFERENCES queue_entries(id) ON DELETE CASCADE`
  - `service_id BIGINT NOT NULL REFERENCES services(id) ON DELETE RESTRICT`
  - `service_name_snapshot TEXT NOT NULL`
  - `price_cop_snapshot INTEGER NOT NULL`
  - `duration_min_snapshot INTEGER NOT NULL`

#### 9. `sessions` y `session_items`
- `sessions`:
  - `id BIGINT PK`, `uuid UUID UNIQUE NOT NULL`
  - `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
  - `professional_id BIGINT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE`
  - `customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT`
  - `appointment_id BIGINT UNIQUE NULL REFERENCES appointments(id) ON DELETE SET NULL`
  - `queue_entry_id BIGINT UNIQUE NULL REFERENCES queue_entries(id) ON DELETE SET NULL`
  - `started_at TIMESTAMPTZ NOT NULL DEFAULT now()`
  - `ended_at TIMESTAMPTZ NULL`
  - `target_duration_min INTEGER NOT NULL DEFAULT 45`
  - `duration_sec INTEGER NULL CHECK (duration_sec IS NULL OR duration_sec >= 0)`
  - `arrival_delay_sec INTEGER NULL` (diferencia respecto a `appointments.starts_at` cuando proviene de cita)
  - Índice único parcial: máximo 1 sesión en curso (`WHERE ended_at IS NULL`) por `professional_id`.
- `session_items`:
  - `id BIGINT PK`
  - `session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE`
  - `service_id BIGINT NULL REFERENCES services(id) ON DELETE SET NULL`
  - `service_name_snapshot TEXT NOT NULL`
  - `unit_price_cop INTEGER NOT NULL CHECK (unit_price_cop >= 0)`
  - `planned_duration_min INTEGER NOT NULL`
  - `quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0)`
  - `is_extra BOOLEAN NOT NULL DEFAULT false`

#### 10. `payment_methods`, `receipts` y `payments`
- `payment_methods`:
  - `id BIGINT PK`
  - `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
  - `code TEXT NOT NULL` (semilla inicial al crear negocio: `cash` = Efectivo, `nequi` = Nequi, `daviplata` = Daviplata, `bancolombia` = Bancolombia, `bre_b` = Llave Bre-B)
  - `label TEXT NOT NULL`
  - `is_active BOOLEAN NOT NULL DEFAULT true`
  - `sort_order INTEGER NOT NULL DEFAULT 0`
  - `UNIQUE (business_id, code)`
- `receipts`:
  - `id BIGINT PK`, `uuid UUID UNIQUE NOT NULL`
  - `session_id BIGINT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE`
  - `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
  - `professional_id BIGINT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE`
  - `customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT`
  - `subtotal_cop INTEGER NOT NULL CHECK (subtotal_cop >= 0)`
  - `status TEXT NOT NULL CHECK (status IN ('pendiente', 'confirmado_recibido'))`
  - `whatsapp_sent_at TIMESTAMPTZ NULL`
- `payments`:
  - `id BIGINT PK`
  - `receipt_id BIGINT NOT NULL UNIQUE REFERENCES receipts(id) ON DELETE CASCADE`
  - `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
  - `payment_method_id BIGINT NOT NULL REFERENCES payment_methods(id) ON DELETE RESTRICT`
  - `amount_cop INTEGER NOT NULL CHECK (amount_cop >= 0)`
  - `tip_cop INTEGER NOT NULL DEFAULT 0 CHECK (tip_cop >= 0)`
  - `confirmed_by_professional_id BIGINT NOT NULL REFERENCES professionals(id) ON DELETE RESTRICT`
  - `confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now()`

#### 11. `message_log` y `usage_events`
- `message_log`:
  - `id BIGINT PK`
  - `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
  - `customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE`
  - `template_key TEXT NOT NULL CHECK (template_key IN ('booking_confirmation', 'appointment_reminder', 'queue_turn_near', 'slot_available', 'reactivation', 'receipt_summary'))`
  - `provider TEXT NOT NULL CHECK (provider IN ('simulator', 'whatsapp_cloud'))`
  - `status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'simulated', 'blocked_limit', 'blocked_opt_out', 'blocked_quiet_hours', 'failed'))`
  - `dedupe_key TEXT UNIQUE NOT NULL`
  - `rendered_body TEXT NOT NULL`
  - `billing_month TEXT NOT NULL` (formato `YYYY-MM` en `America/Bogota`, indexado para el contador mensual)
  - `error_message TEXT NULL`
  - `sent_at TIMESTAMPTZ NULL`
- `usage_events`:
  - `id BIGINT PK`
  - `business_id BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE`
  - `professional_id BIGINT NULL REFERENCES professionals(id) ON DELETE SET NULL`
  - `event_type TEXT NOT NULL` (`onboarding_completed`, `booking_created`, `queue_joined`, `session_started`, `session_completed`, `payment_recorded`, `appointment_cancelled`, `appointment_no_show`)
  - `origin TEXT NULL` (`public_web`, `qr`, `manual`, `panel`)
  - `metadata JSONB NOT NULL DEFAULT '{}'::jsonb`

---

## 8. Flujos funcionales detallados

### 8.1 Onboarding y Panel del profesional

- **Primer ingreso (Onboarding de 3 pasos):**
  1. Nombre del negocio/profesional y `slug` (se sugiere automáticamente a partir del nombre y se valida disponibilidad en vivo). Se elige también la vertical (`barber` preseleccionada).
  2. Horario semanal base (viene precargado Lunes–Sábado 9:00 a 19:00 con 1 h de almuerzo editable en toques rápidos).
  3. Primer servicio (sugerido por el manifiesto de la vertical con nombre, precio y duración editables).
  Al guardar: se crean las semillas de `payment_methods`, se marca `is_onboarding_complete = true` y queda publicada `/{slug}` en menos de 3 minutos.
- **Menú inferior flotante del panel (5 ítems):** `Hoy`, `Agenda`, botón circular central `(+)`, `Servicios`, `Perfil`.
- **Pantalla `Hoy`:**
  - Si hay una sesión activa (`sessions.ended_at IS NULL`), muestra arriba el acceso directo o redirige a la atención en curso.
  - Muestra el siguiente turno inmediato (cita próxima o primero de la cola) con botón protagonista **"Iniciar atención"** (o copy de la vertical, ej. *"Iniciar corte"*).
  - Lista de cola del día en vivo con controles rápidos (`Llamar`, `+5 min`, `-5 min`, `Ausente`) y alertas de citas retrasadas (> 10 min) o huecos libres.
- **Botón central `(+)`:** modal inferior (bottom sheet) ultrarrápido de 2 campos (**Nombre** + **Celular**, con primer servicio activo preseleccionado y cambiable en un toque) para meter en la cola a un cliente presencial en segundos.
- **Pantalla `Agenda`:** vista de día con bloques horarios; tocar un hueco libre agenda cita manual (nombre, celular, servicio); tocar una cita permite mover hora, cancelar o marcar `no_asistio`. Incluye gestión de descansos puntuales (`time_off`).
- **Pantalla `Servicios`:** crear/editar servicio (nombre, precio COP, duración, foto opcional) y switch instantáneo activo/inactivo.
- **Pantalla `Perfil`:** foto/avatar, galería, bio, dirección + coordenadas, horario semanal, métodos de pago activos, botón **"Copiar enlace"** y botón **"Mostrar QR"** a pantalla completa.

### 8.2 Landing pública `/{slug}`

- Pública, sin login, servida con ISR y revalidada (`revalidatePath`) cuando el profesional edita su perfil o sus servicios.
- El bloque de estado en vivo ("Disponible ahora" / "En cola: N · espera aprox. X min") se hidrata de forma ligera sin invalidar el caché estático del resto de la página.
- Muestra: foto, nombre, bio, dirección con botón **"Cómo llegar"** (`https://www.google.com/maps/search/?api=1&query=<lat>,<lng>` o dirección codificada), horario semanal, galería, catálogo de servicios activos con precio formateado en COP (`$ 25.000`) y duración, botón fijo principal **"Reservar"** y, si el negocio atiende hoy y está dentro del horario, enlace secundario **"Entrar a la cola de hoy"**.

### 8.3 Reserva pública en 3 pasos (`/{slug}/reservar`)

1. **Servicios:** selecciona 1 o más servicios activos (muestra suma de precio y suma de duración en vivo).
2. **Fecha y hora:** calendario horizontal desde hoy hasta **+14 días**; solo muestra huecos reales libres que empiezan con al menos **30 minutos de anticipación** respecto a la hora actual (`now + 30 min`) y donde cabe `total_duration_min` completo sin chocar con horario de cierre, descanso, `time_off`, citas activas ni la cola proyectada de hoy.
3. **Tus datos:** nombre, celular (input con prefijo `+57` por defecto editable), casilla obligatoria de autorización de tratamiento de datos personales (Ley 1581, con enlace a `/privacy`) y casilla explícita opcional (desmarcada o clara, independiente) para recibir avisos por WhatsApp. Incluye honeypot oculto y rate limit por IP/teléfono (máximo **3 citas futuras activas** por mismo `phone_e164` en un mismo negocio).

Al confirmar: redirige a `/t/{access_token}` (guardando el token en `localStorage`), muestra resumen, botón **"Agregar al calendario"** y dispara confirmación por `MessageProvider` si dio consentimiento de WhatsApp.

### 8.4 Entrada rápida a la cola por QR (`/{slug}/cola`) y vista `/t/{token}`

- El cliente escanea el QR del local que abre `/{slug}/cola`.
- En una sola vista compacta escribe **Nombre** y **Celular**, ve el servicio principal preseleccionado (puede tocar otro chip si desea), marca aceptación de datos (y WhatsApp opcional) y pulsa un botón.
- Si ese celular ya tiene un turno activo hoy (`esperando`, `llamado` o `en_curso`), no crea duplicado: informa que ya está en la fila (sin revelar el token privado si no lo tiene en su dispositivo, o redirigiéndolo si su `localStorage` ya guarda el `access_token`).
- Al entrar, aterriza en `/t/{access_token}` donde ve su **posición en vivo** y su **hora aproximada** actualizadas por Supabase Realtime, más el botón **"Salirme de la cola"**.

---

## 9. Motor de disponibilidad, cola virtual y predicción (`src/core/`)

La agenda de citas y la cola virtual comparten **una sola línea de tiempo diaria por profesional**:

### Reglas exactas del algoritmo de predicción

1. **Duración estimada por servicio:**
   - Para cada servicio se calcula la **media móvil simple de las últimas 20 sesiones completadas** de ese profesional donde ese servicio fue el único ítem cobrado (para no contaminar la media con combos); si hay menos de 3 muestras históricas válidas, se usa `services.duration_min`.
   - Si un turno tiene varios servicios, se suman sus duraciones estimadas.
2. **Cursor de inicio (`cursor`):**
   - Si no hay sesión `en_curso`: `cursor = max(now, apertura_del_dia)`.
   - Si hay una sesión `en_curso`: `cursor = max(now, session.started_at + max(duracion_estimada_turno, media_historica))`.
3. **Ubicación de turnos de cola entre citas fijas y descansos:**
   - Los bloques fijos del día son: descanso de `working_hours`, bloqueos `time_off` y `appointments` con estado `programada` o `confirmada` (cuya hora aún no expiró sin atenderse).
   - Se recorren las entradas de `queue_entries` activas (`esperando`, `llamado`) en orden de `position` ascendente.
   - Para cada entrada de duración `D`: se busca el primer intervalo continuo libre `[t, t + D]` a partir de `cursor` que no solape ningún bloque fijo.
   - La hora estimada base del cliente es `t + manual_offset_min`, redondeada al múltiplo de **5 minutos** más cercano para mostrar en interfaz (ej. `"aprox. 3:40 p. m."`), y `cursor` avanza a `t + D + manual_offset_min` (nunca menor que `now`), propagando cualquier ajuste manual `+5 / -5 min` al resto de la fila.
4. **Retrasos y huecos libres:**
   - Una cita `programada`/`confirmada` cuya `starts_at + late_tolerance_min` (por defecto **10 min**) es menor que `now` sin haberse iniciado se marca visualmente como **"Con retraso"** y ofrece 3 acciones de un toque al profesional: **Esperar (+10 min)**, **Pasar a la cola** o **No asistió (`no_asistio`)**.
   - Cuando una cita se cancela o se marca `no_asistio` y queda un hueco libre antes de la siguiente cita fija donde cabe la duración estimada del primer cliente `esperando` en la cola, el panel muestra la sugerencia destacada **"Llamar a [Nombre]"** con un toque.

---

## 10. Atención en curso, cuenta y registro de pagos

1. **Inicio:** en `Hoy`, tocar **"Iniciar atención"** sobre la cita o el turno de cola crea la fila en `sessions` con `started_at = now()`, copia los servicios previstos a `session_items` (`is_extra = false`) con su precio actual y cambia la cita/cola a `en_curso`.
2. **Cronómetro resiliente:** la pantalla muestra en tipografía gigante el tiempo transcurrido calculado siempre como `clock.now() - session.started_at`. La meta visual es `session_target_min` (**45 min** por defecto); al superarla cambia el color del indicador sin sonidos ni bloqueos (el profesional puede seguir trabajando todo lo necesario). Recargar la página, bloquear el celular o cerrar la pestaña nunca reinicia el contador.
3. **Atajos de servicios extra:** fila de chips grandes con los demás servicios activos del profesional. Un toque agrega el servicio como `session_item` (`is_extra = true`, copiando `price_cop` actual); tocarlo de nuevo lo quita. El subtotal en pantalla se actualiza al instante.
4. **Terminar atención:** un toque en **"Terminar"** fija `ended_at = now()`, calcula `duration_sec`, actualiza `customers.last_completed_session_at = ended_at`, pasa la cita/cola a `completada`/`completado` y crea el `receipt` en estado `pendiente` con `subtotal_cop = SUM(unit_price_cop * quantity)`.
5. **Resumen y registro de pago (máximo 5 toques desde iniciar hasta confirmar pago):**
   - Muestra el desglose y total en COP, con opción de enviar el resumen por WhatsApp si el cliente dio consentimiento.
   - Muestra los chips de `payment_methods` activos del negocio (Efectivo, Nequi, Daviplata, Bancolombia, Llave Bre-B), monto precargado igual a `subtotal_cop` y campo opcional rápido de propina (`0` por defecto o chips rápidos).
   - El profesional pulsa **"Confirmar pago recibido"**: crea la fila en `payments` (`confirmed_by_professional_id`) y pasa el `receipt` a `confirmado_recibido`. El cliente no confirma nada ni interviene pasarela alguna.

---

## 11. WhatsApp, recordatorios y reactivación

Todo envío pasa por el caso de uso central `sendBusinessMessage` en `core/` que valida reglas antes de invocar la interfaz `MessageProvider`:

### Reglas duras (verificadas en orden antes de enviar)

1. **Consentimiento (`whatsapp_opt_in = true` y `whatsapp_opted_out_at IS NULL`):** sin consentimiento se registra `blocked_opt_out` y no se envía.
2. **Tope mensual (`businesses.whatsapp_monthly_limit`):** se cuentan los mensajes del mes actual (`YYYY-MM` en `America/Bogota`) con `status IN ('sent', 'simulated')`. Si `conteo >= tope`, se registra `blocked_limit` y se muestra aviso en el panel del profesional.
3. **Horario permitido (`07:00` a `21:00` en `America/Bogota`):** ningún mensaje automatizado (`appointment_reminder`, `queue_turn_near`, `slot_available`, `reactivation`) sale entre las 21:00 y las 07:00.
4. **Deduplicación (`dedupe_key` único en `message_log`):** impide doble envío ante reintentos de `pg_cron`.
5. **Pie de baja obligatorio:** toda plantilla renderizada incluye la instrucción para darse de baja (`"Responde BAJA para no recibir más mensajes"`). Cuando llega `"BAJA"` (por webhook real o acción en el simulador/página `/t/{token}`), se actualiza `whatsapp_opt_in = false` y `whatsapp_opted_out_at = now()`.

### Las 6 plantillas por vertical

| Clave (`template_key`) | Disparador | Regla específica |
| --- | --- | --- |
| `booking_confirmation` | Inmediato al crear cita | Incluye fecha/hora local, servicios, dirección y enlace `/t/{token}` |
| `appointment_reminder` | `pg_cron` cuando faltan entre 115 y 125 min para `starts_at` (o a las 07:05 si la cita es antes de las 09:00) | `dedupe_key = reminder_2h:<appointment_id>`; incluye enlace `/t/{token}` para confirmar o cancelar |
| `queue_turn_near` | Al avanzar la cola y quedar en posición `<= 2` | `dedupe_key = turn_near:<queue_entry_id>` |
| `slot_available` | Cuando el profesional pulsa "Avisar hueco" al primero de la cola | `dedupe_key = slot_offer:<queue_entry_id>:<YYYYMMDDHHmm>` |
| `reactivation` | `pg_cron` entre las 10:00 y 11:00 locales cuando `now - last_completed_session_at >= 14 días` y el cliente no tiene cita futura activa | Máximo 1 cada 14 días por cliente (`dedupe_key = reactivation:<customer_id>:<ciclo_14d>`); incluye 2 huecos reales disponibles hoy/mañana |
| `receipt_summary` | Al pulsar "Enviar resumen" al cerrar sesión | Detalle de ítems y total en COP |

### Despacho único con `pg_cron`

- No se usan crons diarios limitados de Vercel ni temporizadores en memoria.
- Una migración configura `pg_cron` cada **5 minutos** (`*/5 * * * *`) para invocar vía `pg_net` el endpoint `POST /api/internal/cron/dispatch` enviando el encabezado `Authorization: Bearer <CRON_SECRET>`.
- **Proveedores:**
  - `SimulatorMessageProvider` (activo cuando `MESSAGE_PROVIDER=simulator`, valor por defecto en desarrollo y MVP inicial): guarda en `message_log` con `status = 'simulated'` y permite inspeccionar la bandeja simulada desde el panel del profesional (y simular respuesta `BAJA`).
  - `WhatsAppCloudMessageProvider` (`MESSAGE_PROVIDER=whatsapp_cloud`): conecta con Meta Graph API usando variables de servidor (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`). Antes de activarlo en `T-037`, se consultan y documentan las tarifas vigentes por categoría de plantilla de Meta en `docs/DECISIONES.md`.

---

## 12. Diseño UI/UX y sistema visual

### Composición estructural

- **Contenedor móvil primero:** en escritorio el panel del profesional se presenta centrado como columna móvil limpia (`max-w-[480px]`); la landing pública `/{slug}` es mobile-first y en pantallas grandes expande a un layout limpio de 2 columnas sin perder jerarquía.
- **Menú inferior flotante:** barra redondeada tipo cápsula oscura flotando sobre el borde inferior con 4 accesos de icono + etiqueta corta y un botón circular central destacado `(+)` para ingreso rápido.
- **Tarjetas protagonistas:** bordes redondeados amplios (`24px`–`32px`), jerarquía clara con un dato principal grande (ej. `"3 en fila"`, `"18:42"`, `"$ 35.000"`) y subtítulo breve.
- **Chips táctiles tipo píldora:** mínimo `48px` de alto para servicios extra y métodos de pago.
- **Estados vacíos accionables y skeletons:** cero pantallas en blanco y cero spinners bloqueantes a pantalla completa; cada lista vacía explica en una frase qué hacer y ofrece el botón directo (ej. *"Aún no hay nadie en fila · Mostrar QR"*).

### Identidad cromática propia (por vertical vía CSS variables)

- **Vertical `barber`:** fondo cálido hueso (`#F7F4EF`), superficie blanca cálida (`#FFFFFF`), color primario carbón profundo (`#18181B`), acento único cobre/ámbar (`#9A4B16`), más semánticos suaves para estados (`esperando`, `en_curso`, `completado`, `retraso`). Contraste mínimo WCAG AA (≥ 4.5:1 en texto normal).
- **Vertical `demo_minimal`:** paleta neutra fría (pizarra/azul petróleo sobre gris perla) para comprobar visualmente en un segundo que el cambio de vertical transforma toda la interfaz mediante variables CSS sin tocar un solo componente.

---

## 13. Motor de verticales (`src/verticals/`)

Todas las verticales comparten el **mismo esqueleto funcional** (mismas pantallas, mismas tablas, mismo flujo de 3 pasos y misma cola). En la v1 una vertical solo cambia **textos (`copy.ts`), colores/tokens (`theme.ts`) y catálogo sugerido inicial (`manifest.ts`)**. No existen campos `extra` dinámicos ni `flow.ts` en la v1.

```text
src/verticals/
  types.ts          # Contrato estricto VerticalDefinition y VerticalCopyDictionary
  registry.ts       # Registro tipado y helper getVertical(key)
  barber/
    manifest.ts     # Clave 'barber', nombre, servicios sugeridos iniciales (ej. Corte clásico, Barba, Cejas)
    copy.ts         # Todos los textos de UI y las 6 plantillas de WhatsApp en español
    theme.ts        # Tokens CSS (colores, radios, tipografía)
  demo_minimal/
    manifest.ts     # Clave 'demo_minimal' para pruebas de contrato y aislamiento
    copy.ts         # Textos de otra actividad genérica (sin palabras de barbería)
    theme.ts        # Tokens CSS diferenciados
```

- Aplicar una vertical consiste en inyectar las variables CSS del `theme.ts` en el contenedor raíz (`data-vertical={business.vertical}`) y leer todas las etiquetas de `copy.ts`.
- Agregar en el futuro `nails`, `hair_women` o `spa` consiste únicamente en duplicar `demo_minimal/`, ajustar `manifest.ts`, `copy.ts` y `theme.ts`, y registrarla en `registry.ts` (ver `docs/playbooks/new-vertical.md`).
- Una prueba unitaria de contrato recorre todas las entradas de `registry.ts` y verifica que ningún campo de `copy.ts` esté vacío, que todas las plantillas interpolen las variables esperadas y que los colores cumplan formato válido.

---

## 14. Reglas de calidad de código y arquitectura limpia

- **TypeScript estricto (`strict: true`, `noUncheckedIndexedAccess: true`):** prohibido usar `any` o `@ts-ignore`.
- **Validación en fronteras con Zod:** todo Server Action, Route Handler y formulario valida su entrada con esquemas Zod reutilizables.
- **Idioma único por plano:** 100 % de identificadores de código, tablas, columnas y tipos en **inglés**; 100 % de textos visibles al usuario en **español** servidos desde `copy.ts` (o constantes de sistema para páginas legales/autenticación neutras). Excepción controlada: los literales de estado de negocio acordados en este documento (`programada`, `confirmada`, `en_curso`, `completada`, `cancelada`, `no_asistio`, `esperando`, `llamado`, `completado`, `ausente`, `cancelado`, `pendiente`, `confirmado_recibido`) se mantienen tal cual para trazabilidad directa con el dominio.
- **Reloj inyectado (`Clock`):** en `core/` está prohibido llamar `new Date()` o `Date.now()` directamente; siempre se recibe `clock: Clock` (`clock.now(): Date`) para poder probar zonas horarias (`America/Bogota`), bordes de medianoche, tolerancias de 10 minutos y el cronómetro de 45 minutos de forma determinista.
- **Dinero y fechas:** precios y montos siempre en enteros `COP` (sin centavos ni coma flotante); timestamps siempre almacenados en `TIMESTAMPTZ` (UTC) y formateados/calculados en la zona horaria del negocio (`America/Bogota`) usando utilidades explícitas.

---

## 15. Rendimiento, seguridad y privacidad (Ley 1581 de 2012)

### Rendimiento

- Landing `/{slug}` con Lighthouse Performance móvil ≥ 90 y carga < 2 s en 4G simulado.
- Imágenes subidas a Supabase Storage a través de `FileStorage`, rechazando archivos > 2 MB o tipos distintos de `image/jpeg`, `image/png`, `image/webp`, y servidas con `next/image`.
- Índices explícitos en: `(business_id)`, `(professional_id, starts_at)`, `(professional_id, queue_date, status)`, `(access_token)`, `(business_id, billing_month, status)` en `message_log`, y `(business_id, event_type, created_at)` en `usage_events`.

### Seguridad y RLS

- **Aislamiento total entre negocios:** un usuario autenticado (`auth.uid()`) solo puede hacer `SELECT/INSERT/UPDATE/DELETE` en filas cuyo `business_id` pertenezca al registro de `professionals` con `user_id = auth.uid()`.
- **Acceso público cerrado en tablas sensibles:** el rol `anon` **no** tiene `SELECT` directo sobre `customers`, `appointments`, `queue_entries`, `sessions`, `receipts`, `payments`, `message_log` ni `usage_events`.
  - La landing pública lee solo datos públicos de `businesses`, `professionals` (campos públicos) y `services` activos.
  - Crear reserva, entrar a cola, leer estado de `/t/{token}`, cancelar cita con token y salirse de la cola con token se ejecutan exclusivamente mediante funciones RPC `SECURITY DEFINER` con validaciones estrictas o Server Actions en servidor usando cliente controlado, más rate limiting y campo honeypot.
- **`SUPABASE_SERVICE_ROLE_KEY` y `CRON_SECRET`:** existen únicamente en entorno de servidor (`server-only`), jamás con prefijo `NEXT_PUBLIC_`.

### Privacidad de datos personales (Colombia, Ley 1581 de 2012)

- Casilla obligatoria y desmarcada por defecto de aceptación de política de tratamiento de datos personales en reserva y entrada a cola, guardando `data_policy_accepted_at`.
- Página pública clara en `/privacy` explicando finalidad (gestión de turnos y avisos del negocio), datos recolectados (solo nombre y celular) y canal/formulario para ejercer derechos de actualización, supresión y revocatoria (`deletion_requested_at` y anonimización del cliente sin romper totales contables históricos de `receipts`).
- Ninguna pantalla pública expone números de celular ni nombres completos de otros clientes.

---

## 16. Plan de fases y criterio de cierre por fase

El detalle tarea por tarea vive en `docs/PLAN.md`. Resumen de las 7 fases (`0` a `6`):

| Fase | Rama | Objetivo verificable |
| --- | --- | --- |
| **Fase 0 — Base y maquetas** | `fase-0-base` | Next.js + Tailwind + Vitest + Playwright + reglas de lint arquitectónicas/léxicas + migraciones completas y pruebas de RLS en Supabase local + login enlace mágico + interfaces `FileStorage`/`Clock`/`MessageProvider` + contrato de verticales (`barber` y `demo_minimal`) + PWA + maquetas estáticas de las 5 pantallas clave (`T-009b`) + despliegue inicial asistido (`T-010`) |
| **Fase 1 — Perfil y servicios** | `fase-1-perfil` | Onboarding en 3 pasos, edición de perfil con ubicación y galería, CRUD de servicios, validación de `slug` y landing pública `/{slug}` con ISR |
| **Fase 2 — Agenda y reservas** | `fase-2-agenda` | Horarios semanales y bloqueos `time_off`, motor `core` de huecos disponibles, reserva pública en 3 pasos sin solapes (`btree_gist` probado en concurrencia), vista `/t/{token}` de cita y agenda diaria del profesional |
| **Fase 3 — Cola virtual** | `fase-3-cola` | Motor `core` de cola + media móvil de 20 sesiones, cola en vivo con Realtime, QR + `/{slug}/cola`, ingreso rápido `(+)`, vista `/t/{token}` de cola, manejo de retrasos (10 min) y ajuste `+5 / -5 min` |
| **Fase 4 — Atención y pagos** | `fase-4-atencion` | Sesión con cronómetro de 45 min (`started_at`), chips de servicios extra con un toque, cálculo de cuenta con precios congelados, registro de pago confirmado por el profesional y vistas SQL de las 5 métricas de validación |
| **Fase 5 — WhatsApp** | `fase-5-whatsapp` | Las 6 plantillas por vertical, reglas de consentimiento/tope/horario/BAJA, bandeja del simulador en el panel, job `pg_cron` cada 5 min sin duplicados y proveedor real WhatsApp Cloud API |
| **Fase 6 — Prueba integral y entrega** | `fase-6-entrega` | Script repetible de datos demo (1 negocio, 1 profesional, servicios, citas y cola), suite E2E Playwright móvil de punta a punta, revisión independiente por sub-agente, documentación completa y verificación punto por punto del Definition of Done |

---

## 17. Tabla consolidada de supuestos y decisiones cerradas

| Tema | Regla cerrada en v1 |
| --- | --- |
| Marca | **OnZitas**, centralizada en `config/brand.ts` |
| Moneda, idioma y zona | Pesos enteros `COP`, UI en español, código en inglés, zona `America/Bogota` |
| Equipos | Pasan a la **versión de pago (v2)**. En v1: 1 profesional por negocio, sin tablas `teams` |
| Identificadores | `id` numérico (`BIGINT`) es PK y se usa en todas las FKs; `uuid` solo en URLs/respuestas públicas; `/t/{token}` usa `access_token` secreto |
| Dobles reservas | Impedidas en base de datos con `btree_gist` y restricción `EXCLUDE` en `appointments` |
| Verticales | Mismo esqueleto para todas; solo cambian `manifest.ts`, `copy.ts` y `theme.ts`. Incluidas: `barber` y `demo_minimal` |
| Tolerancia de retraso | 10 min por defecto (`businesses.late_tolerance_min`), configurable |
| Meta de cronómetro | 45 min visual (`professionals.session_target_min`); la agenda usa `services.duration_min` |
| Ventana de reservas | Mínimo 30 min de anticipación, máximo 14 días hacia adelante; cancelación por cliente en `/t/{token}` hasta 60 min antes |
| Pagos | Registro informativo confirmado solo por el profesional (Efectivo, Nequi, Daviplata, Bancolombia, Llave Bre-B configurables en `payment_methods`) |
| Recordatorios | Única vía: `pg_cron` cada 5 minutos invocando endpoint interno protegido con `CRON_SECRET` |
| Pruebas de RLS | Corren de forma automatizada contra Supabase CLI local |
| Despliegue (`T-010`) | Paso asistido: el dueño crea las cuentas/proyectos en Vercel y Supabase y entrega las variables de entorno |

---

## 18. Definition of Done (criterio final de aceptación de la v1)

El proyecto v1 solo se marca terminado cuando **cada casilla** está cumplida y verificada con evidencia reproducible:

### Producto y flujos
- [ ] Dos actores (`professional` con enlace mágico y `customer` sin cuenta); 1 profesional por negocio en v1 con `business_id` listo para crecer en v2.
- [ ] `id` numérico (`BIGINT`) como PK y en todas las relaciones; `uuid` únicamente en respuestas públicas; cliente gestiona su cita o turno exclusivamente mediante `/t/{token}` con `access_token` secreto.
- [ ] Onboarding de 3 pasos funcional que deja publicada `/{slug}` en menos de 3 minutos.
- [ ] Perfil completo con avatar, galería, bio, dirección + coordenadas, botón "Cómo llegar", horario semanal y validación de `slug`.
- [ ] CRUD de servicios con precio entero en COP, duración, foto opcional en Supabase Storage (`FileStorage`) y switch activo/inactivo.
- [ ] Reserva pública en 3 pasos con disponibilidad real (citas + cola + descansos + bloqueos) y cero dobles reservas garantizado por `btree_gist` + `EXCLUDE` (con prueba concurrente).
- [ ] Agenda diaria del profesional: agendar manual, mover, cancelar, marcar `no_asistio` y crear bloqueos `time_off`.
- [ ] Cola virtual en vivo (Supabase Realtime): ingreso por QR en `/{slug}/cola` en < 20 s, ingreso rápido `(+)` por el profesional, sin duplicados el mismo día, ajuste `+5 / -5 min` con recálculo y manejo de retrasos de 10 min.
- [ ] Atención en curso: cronómetro de 45 min basado en `started_at` que sobrevive a recargas, chips de servicios extra con un toque, resumen con precios congelados en `session_items` y registro de pago (Efectivo, Nequi, Daviplata, Bancolombia, Llave Bre-B) confirmado solo por el profesional en máximo 5 toques.
- [ ] WhatsApp: 6 plantillas por vertical, validación de consentimiento, horario `07:00–21:00`, baja con `BAJA`, tope mensual, bandeja simulador, job `pg_cron` cada 5 min idempotente y adaptador WhatsApp Cloud API probado o listo tras credenciales de Meta.
- [ ] PWA instalable con manifiesto, iconos y service worker mínimo.
- [ ] Eventos en `usage_events` y las 5 vistas SQL de validación funcionando.

### Verticales y diseño
- [ ] Cero apariciones de `"barber"`, `"barbero"` o `"barbería"` fuera de `src/verticals/barber/` verificadas automáticamente en `pnpm verify`.
- [ ] Contrato `VerticalDefinition` (`manifest.ts`, `copy.ts`, `theme.ts`) probado contra `barber` y `demo_minimal`; cambiar `businesses.vertical` cambia textos y paleta sin tocar `core/` ni `app/`.
- [ ] Maquetas y pantallas fieles a la sección 12: menú inferior flotante con `(+)` central, tarjetas redondeadas, zonas táctiles ≥ 48 px, paleta propia con contraste AA.

### Calidad, seguridad y entrega
- [ ] `src/core/` no importa `next`, `@supabase` ni `react` (verificado por regla automática en `pnpm verify`).
- [ ] TypeScript estricto sin `any`, validación Zod en formularios/acciones/endpoints, `pnpm verify` en verde en local y en CI.
- [ ] Pruebas de RLS pasando contra Supabase local: un profesional no lee ni modifica datos de otro negocio; `anon` no lee tablas privadas directamente.
- [ ] Rate limit, honeypot y política de tratamiento de datos (Ley 1581) activos en reserva y cola.
- [ ] Lighthouse móvil ≥ 90 en rendimiento sobre la landing pública `/{slug}`.
- [ ] Script repetible de datos demo (1 negocio, 1 profesional, servicios, citas y cola) y QR de demostración.
- [ ] Suite E2E de Playwright en viewport móvil pasando de punta a punta: onboarding/servicio → reserva pública → cola por QR → iniciar y terminar atención con extra → pago registrado → cancelación por `/t/{token}`.
- [ ] Documentación al día (`README.md`, `docs/CTX.md`, `docs/ARQUITECTURA.md`, `docs/DECISIONES.md`, `docs/PROGRESS.md`), revisión independiente por sub-agente resuelta y lista clara de pendientes del dueño (SIC/dominios de **OnZitas**, cuenta Meta WhatsApp Business y paso a planes pagos al escalar a v2).
