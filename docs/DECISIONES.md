# DECISIONES — OnZitas

Registro cronológico de decisiones de producto y arquitectura cerradas. **Ningún agente debe revertir estas decisiones sin instrucción explícita del dueño.**

---

## D-001 — Nombre oficial del producto: OnZitas (`2026-12-06`)
- **Decisión:** El producto se llama **OnZitas** (grafía fija `OnZitas`, combinando *On* + *Zitas*). Toda referencia de marca vive en `src/config/brand.ts`.
- **Motivo:** Mayor distintividad marcaria frente a nombres genéricos previos, neutralidad total entre verticales y lectura clara de citas en línea.
- **Implicación operativa:** Antes del lanzamiento público, el dueño verificará `"Onzitas"` y `"Oncitas"` en la SIC (clases 9, 35 y 42) y registrará dominio principal (`onzitas`) + espejo con `c` (`oncitas`) redirigiendo al principal.

## D-002 — Equipos pasa a la versión de pago (v2); 1 profesional por negocio en v1 (`2026-12-06`)
- **Decisión:** En la v1 no existen tablas `teams`, `team_members` ni `invitations`, ni pantallas de equipos. Cada negocio tiene 1 profesional (`professionals.business_id UNIQUE` en v1) y un único `slug` público en `businesses.slug`.
- **Motivo:** Reducir complejidad y tiempo para validar primero retención real de 4 semanas con profesionales individuales, reservando Equipos como funcionalidad diferencial de pago en v2.
- **Preparación sin sobrecosto:** Todas las tablas operativas conservan `business_id` y `professional_id` para habilitar múltiples profesionales por negocio en v2 quitando únicamente la restricción `UNIQUE` sobre `professionals.business_id` y añadiendo permisos.

## D-003 — Estrategia de identificadores: `id` numérico interno y `uuid` público (`2026-12-06`)
- **Decisión:** Todas las tablas usan `id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY` y todas las llaves foráneas internas apuntan a ese `id` numérico. Las entidades expuestas incluyen además `uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid()`, que es el único identificador devuelto en URLs o JSON públicos.
- **Motivo:** Uniones e índices internos rápidos y uniformes sin exponer contadores secuenciales enumerables en internet.

## D-004 — Gestión del turno del cliente mediante token secreto `/t/{token}` (`2026-12-06`)
- **Decisión:** El cliente no crea cuenta ni contraseña. Al crear una cita o entrada en cola se genera un `access_token` aleatorio de 128 bits (`encode(gen_random_bytes(16), 'hex')`) que resuelve `/t/{token}`. Consultar detalle privado, salirse de la cola o cancelar cita requiere obligatoriamente ese token.
- **Motivo:** Proteger la privacidad (Ley 1581) e impedir que un tercero cancele o espíe turnos ajenos probando números de celular.

## D-005 — Prevención de dobles reservas en Postgres con `btree_gist` (`2026-12-06`)
- **Decisión:** La tabla `appointments` declara una restricción `EXCLUDE USING gist (professional_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (status IN ('programada', 'confirmada', 'en_curso'))`.
- **Motivo:** Garantizar atomicidad real en base de datos ante solicitudes concurrentes sin depender de chequeos `SELECT` previos en aplicación.

## D-006 — Motor de verticales acotado a `manifest.ts`, `copy.ts` y `theme.ts` (`2026-12-06`)
- **Decisión:** Todas las verticales comparten exactamente el mismo esqueleto de pantallas, rutas y tablas. En la v1 solo se incluyen `barber` (completa) y `demo_minimal` (vertical mínima para pruebas de contrato), sin campos JSON `extra` ni `flow.ts`.
- **Motivo:** Mantener cero acoplamiento al oficio de barbería sin sobreingeniería antes de validar el producto. `nails`, `hair_women` y `spa` se agregarán después copiando la carpeta base.

## D-007 — Única vía de tareas programadas: `pg_cron` cada 5 minutos (`2026-12-06`)
- **Decisión:** Los recordatorios (2 h antes) y mensajes de reactivación (14 días) se despachan exclusivamente desde `pg_cron` en Supabase corriendo cada 5 minutos (`*/5 * * * *`) vía `pg_net` hacia `/api/internal/cron/dispatch` autenticado con `CRON_SECRET` e idempotencia por `dedupe_key`.
- **Motivo:** Evitar la limitación de 1 ejecución diaria del cron gratuito de Vercel y evitar caminos duplicados difíciles de depurar.

## D-008 — Pagos informativos confirmados solo por el profesional (`2026-12-06`)
- **Decisión:** La app no procesa dinero ni usa pasarelas. Los métodos de pago viven en la tabla `payment_methods` por negocio (semilla inicial: Efectivo, Nequi, Daviplata, Bancolombia y Llave Bre-B) y únicamente el profesional marca "Pago recibido".
- **Motivo:** Cero fricción financiera, cero comisiones de pasarela y control directo por parte del profesional en el local.

## D-009 — Almacenamiento de imágenes y pruebas locales autónomas (`2026-12-06`)
- **Decisión:** Imágenes en Supabase Storage detrás de `FileStorage` (jamás Google Drive). Todas las migraciones y políticas RLS se prueban contra Supabase CLI local dentro de `pnpm verify`. Las maquetas estáticas de las 5 pantallas clave se validan en `T-009b` antes de iniciar Fase 1, y el despliegue remoto (`T-010`) se ejecuta como paso asistido con las credenciales del dueño.
- **Motivo:** Permitir que cualquier agente avance y verifique calidad en local sin depender de servicios externos hasta el momento de publicar.

## D-010 — Importación estática acotada en `src/verticals/registry.ts` (`2026-12-07`)
- **Decisión:** `scripts/verify-architecture.mjs` permite únicamente el especificador de módulo relativo `'./barber'` dentro de `src/verticals/registry.ts` para registrar estáticamente la carpeta exigida en `SPEC` §13 (`src/verticals/barber/`), manteniendo bloqueado cualquier otro uso de `"barber"`, `"barbero"`, `"barberia"` o `"barbería"` incluso dentro del propio `registry.ts` y prohibiendo que `app/`, `core/` o `adapters/` importen `@/verticals/barber` directamente.
- **Motivo:** Hacer compatible el bundling estático de Next.js/TypeScript en `src/verticals/registry.ts` con la regla de neutralidad léxica estricta fuera de `src/verticals/barber/`.

## D-011 — Alta inicial atómica del profesional (`2026-12-07`)
- **Decisión:** El onboarding crea negocio, profesional, siete filas de horario, primer servicio, cinco métodos de pago y evento de uso mediante una única RPC `SECURITY DEFINER`, ejecutable solo por usuarios autenticados. La RPC valida la sesión, los datos y la unicidad del enlace, y confirma todo o nada.
- **Motivo:** Las políticas RLS requieren un profesional existente para autorizar filas de negocio; permitir inserciones iniciales directas debilitaría el aislamiento. Una RPC estrecha resuelve el bootstrap sin abrir permisos genéricos y evita registros parciales ante errores o colisiones concurrentes.

## D-012 — QR del perfil apunta a la landing del negocio hasta T-024 (`2026-12-07`)
- **Decisión:** El QR que se ofrece desde `Perfil` apunta a `/{slug}`, la página pública funcional disponible en T-012. Al implementar T-024, el QR del profesional pasará a apuntar a `/{slug}/cola` para que el cliente pueda unirse a la fila.
- **Motivo:** La ruta de cola y su flujo de ingreso todavía no existen; generar un QR hacia una ruta inexistente produciría un enlace roto.
- **Seguimiento:** deuda técnica DT-012-QR registrada en `docs/PROGRESS.md`, con cierre previsto en T-024.

## D-013 — Origen de autenticación anclado a `NEXT_PUBLIC_APP_URL` cuando es HTTPS público (`2026-12-08`)
- **Decisión:** `getConfiguredPublicOrigin()` devuelve el origen de `NEXT_PUBLIC_APP_URL` solo si es `https:` y su host no es local; en ese caso middleware, callback y `emailRedirectTo` lo usan como origen fijo. Si la URL configurada apunta a `localhost`, `127.0.0.1` o un host HTTP local, se mantiene el fallback por encabezados (`Origin`, `Host`, `X-Forwarded-*`) para desarrollo y CI.
- **Motivo:** Evitar que un encabezado falsificado redirija el flujo de acceso mágico en producción, sin romper el desarrollo local ni las pruebas E2E que corren en `localhost`.
- **Cierre de deuda:** resuelve `DT-AUD-ORIGIN` con pruebas unitarias en `src/adapters/supabase/middleware.test.ts` y `src/config/env.test.ts`.

## D-014 — Disponibilidad de `slug` pública y con alcance total (`2026-12-08`)
- **Decisión:** `GET /api/public/slugs/{slug}` consulta `public.is_business_slug_available(text)` (`SECURITY DEFINER`, sin caché) para confirmar en vivo si un enlace está libre; la función devuelve solo un booleano y detecta también slugs de negocios aún no publicados. La lista de rutas reservadas vive en una única función SQL (`is_reserved_business_slug`) y una prueba unitaria falla si diverge de `RESERVED_BUSINESS_SLUGS` en `src/core/onboarding/slug.ts`.
- **Motivo:** Evitar que el profesional avance con un enlace que fallará al publicar, sin exponer datos de negocios en borrador (solo se revela que el enlace está ocupado) y sin mantener dos listas de rutas reservadas desincronizadas.
- **Cierre de deuda:** resuelve `DT-015-SLUG-LIVE`; cubierto por pgTAP (colisión publicada, borrador, reservadas, formato) e integración con el stack local.

## D-015 — Acento de `barber` en `#9A4B16` por contraste AA (`2026-12-08`)
- **Decisión:** El acento de la vertical `barber` se mantiene en `#9A4B16` (usado en `theme.ts` y `globals.css`) y el `SPEC` se corrige a ese valor.
- **Motivo:** El `#C26D2D` original daba ≈3.8:1 sobre blanco y no cumplía el mínimo AA de 4.5:1 que el propio `SPEC` exige para texto normal. `#9A4B16` supera 4.5:1 sobre las superficies claras de la vertical.

## D-016 — Horario semanal por RPC, `time_off` con uuid y semana Lunes→Domingo (`2026-12-08`)
- **Decisión:** El horario semanal se guarda completo (7 filas) mediante `save_professional_working_hours(jsonb)` con validación en Zod y en SQL; los bloqueos puntuales se crean/eliminan con `create_professional_time_off` / `delete_professional_time_off` sobre filas `time_off` que ahora tienen `uuid` público (no se expone el `id` secuencial) y una restricción `EXCLUDE USING gist` que impide solapes por profesional. Toda la interfaz (onboarding, editor de `Perfil`, `Agenda` y landing pública) muestra la semana de lunes a domingo mediante `WEEK_DISPLAY_ORDER` en `src/core/schedule/`.
- **Motivo:** Evitar guardados parciales y descansos fuera de jornada, garantizar el anti-solape en la base (no solo en el formulario) y unificar la lectura semanal con la operación descrita en `SPEC` §8.1. El `time_off` activo también cierra el estado "abierto" de la landing, corrigiendo `DT-REV1-TIMEOFF-OPEN`.
- **Cierre de deuda:** resuelve `DT-REV1-TIMEOFF-OPEN` y `DT-REV1-WEEK-START`; cubierto por 15 pgTAP, pruebas unitarias de reglas/zonas horarias y E2E móvil del flujo.

## D-017 — Contrato del generador puro de disponibilidad (`2026-12-12`)
- **Decisión:** `generateAvailableSlots(clock, input, options)` en `src/core/schedule/availability.ts` recibe el `Clock`, la semana completa de 7 filas `working_hours`, los servicios elegidos (sus duraciones se suman) y rangos ocupados opcionales de `time_off`, citas activas y bloques de la cola proyectada. La ventana cubre hoy más 14 días locales (15 fechas en total), la anticipación mínima es de 30 minutos y la rejilla de candidatos es de 5 minutos anclada a la medianoche local. Todos los rangos son semiabiertos `[inicio, fin)`, por lo que un hueco puede terminar exactamente donde empieza el siguiente bloque. El resultado incluye todas las fechas de la ventana con `slots` (posiblemente vacío) para que la UI pinte días deshabilitados.
- **Motivo:** Mantener `core/` puro y determinista, reutilizar una única regla entre la UI de reserva (T-019) y la revalidación del servidor (T-018), y no duplicar el motor de cola de la Fase 3: el generador consume los bloques ya proyectados que entregará `T-022`. Exigir la semana completa hace visible una fila corrupta en lugar de asumir un día cerrado en silencio.
- **Seguimiento:** `T-018` revalida servidor-side antes de insertar; `T-019` consume este contrato para el calendario de 3 pasos; `T-022` sustituye los bloques provisionales de cola por el motor de predicción.

## D-018 — Reserva pública concurrente, rate limit serverless en Postgres sin PII y extracción confiable de IP (`2026-12-13`)
- **Decisión:**
  1. **RPCs públicas sin `service_role`:** `public.create_public_appointment` y `public.get_public_booking_context` (`SECURITY DEFINER`, `set search_path = ''`, ejecutables por `anon` y `authenticated`) operan desde la app únicamente con el cliente público `anon`. `get_public_booking_context` expone solo rangos ocupados anónimos (`[starts_at, ends_at)`) y duraciones de cola/sesión sin IDs secuenciales, razones privadas de `time_off` ni datos de clientes; `create_public_appointment` devuelve únicamente `appointment_uuid`, `access_token` y resumen calculado en servidor.
  2. **Concurrencia y tope de 3 citas sin carreras:** la contienda por un mismo horario la resuelve exclusivamente la restricción `EXCLUDE USING gist` existente en `public.appointments` (sin `SELECT` previo sobre `appointments`), mapeando `23P01` (`exclusion_violation`) a `{ ok: false, code: 'slot_taken' }` y revirtiendo toda la subtransacción de escritura. El tope de 3 citas futuras activas por `(business_id, phone_e164)` se serializa haciendo primero el `INSERT ... ON CONFLICT (business_id, phone_e164) DO UPDATE` sobre `public.customers` (bloqueo de fila por cliente) antes de contar citas futuras activas dentro de la misma subtransacción.
  3. **Rate limit compartido en serverless y expiración:** en lugar de contadores en memoria que se pierden entre instancias serverless de Vercel, el estado vive en `public.public_rate_limits` (con RLS habilitado y cero permisos directos para `anon` y `authenticated`). Solo se guardan digests SHA-256 con prefijo de ámbito (`booking:ip:<sha256>`, `booking:phone:<sha256>`, `booking:gw:<sha256>`), nunca IPs ni teléfonos en claro. Las ventanas fijas de 10 minutos (`600 s`: máx. 15 intentos por IP de cliente, 8 por teléfono y 60 por IP de pasarela PostgREST) se reinician atómicamente en el `ON CONFLICT DO UPDATE` cuando `expires_at <= now()`, y cada consumo purga oportunistamente hasta 50 filas vencidas hace más de 5 minutos.
  4. **Obtención confiable de IP y honeypot:** en `src/adapters/http/client-ip.ts`, cuando corre en Vercel (`VERCEL=1`) solo se confía en `x-vercel-forwarded-for` (sobreescrito en el Edge de Vercel) con respaldo en `x-real-ip`; en desarrollo/pruebas (`NODE_ENV !== 'production'`) se usa `x-real-ip` o la última IP válida de `x-forwarded-for`; en un host de producción fuera de Vercel no se confía en `x-forwarded-for` sin validación de borde, recayendo en los topes por teléfono y pasarela. En `POST /api/public/businesses/[slug]/appointments`, si el campo oculto `website` trae cualquier contenido, se responde `{ ok: false, code: 'request_rejected' }` (`400`) sin tocar Postgres.
- **Motivo:** Garantizar atomicidad real frente a reservas simultáneas, cumplir privacidad de la Ley 1581 (cero PII en tablas de control ni en respuestas de error) y mantener efectividad del rate limit tanto desde Next.js/Vercel como ante llamadas directas al endpoint REST de Supabase con la llave `anon`.
- **Seguimiento:** `T-019` consume `getPublicBookingAvailability` y `POST /api/public/businesses/{slug}/appointments`; `T-022` reemplaza la proyección provisional aislada (`DT-018-QUEUE-PROJECTION`).

## D-019 — Gestión privada por `/t/{token}`, blindaje HTTP anti-fuga del token y copy neutral de sistema (`2026-12-13`)
- **Decisión:**
  1. **RPCs de gestión por token con respuesta de dominio:** `public.get_token_status(text)` devuelve solo la proyección mínima necesaria para `/t/{token}` (sin `id` secuenciales ni teléfono del cliente); `public.confirm_appointment(text)` y `public.cancel_appointment(text)` (`SECURITY DEFINER`, `set search_path = ''`, bloqueo `FOR UPDATE`) son idempotentes y devuelven `{ ok, status, already_applied }` o `{ ok: false, code }` (`not_found`, `not_confirmable`, `not_cancellable`, `cancellation_window_closed`), registrando `appointment_cancelled` (`origin = 'public_web'`) en `usage_events`.
  2. **Blindaje HTTP de `/t/*`:** dado que `access_token` viaja en la ruta, `next.config.ts` inyecta en `/t/:path*` los encabezados `Referrer-Policy: no-referrer` (para que enlaces externos como Google Maps jamás filtren el token vía `Referer`), `X-Robots-Tag: noindex, nofollow, noarchive` y `Cache-Control: no-store`.
  3. **Recuperación en vivo ante colisión concurrente y accesibilidad:** en `/{slug}/reservar`, si la confirmación recibe `slot_taken` / `slot_unavailable`, el asistente regresa automáticamente al paso 2 recargando `GET /api/public/businesses/{slug}/availability` y mostrando el aviso accesible para elegir otro hueco en un toque; el calendario horizontal incluye botones de puntero único de 48 px además del desplazamiento táctil, y el archivo `.ics` se construye de forma pura en `src/core/booking/calendar.ts` con `Clock` y `BRAND` inyectados.
  4. **Copy neutral de sistema:** las pantallas fuera de una vertical (`/privacy`, `not-found.tsx`, `error.tsx`) leen textos en español desde `src/app/_lib/system-copy.ts` conforme a `SPEC` §14.
- **Motivo:** Proteger la credencial secreta del cliente sin cuenta, dar mensajes accionables cuando vence la ventana de 60 minutos o ocurre una carrera de horario, y cerrar `DT-014-RESERVAR`, `DT-REV1-PRIVACY` y `DT-REV1-NOT-FOUND`.

## D-020 — Agenda diaria por bloques en `America/Bogota` y reglas del agendamiento manual (`2026-12-13`)
- **Decisión:**
  1. **Línea de tiempo diaria pura en `src/core/agenda/daily-agenda.ts`:** `buildDailyAgendaTimeline(clock, input)` resuelve la ventana exacta `[00:00, siguiente 00:00)` en la zona horaria del negocio (`America/Bogota`), ordena cronológicamente citas activas/completadas, descanso semanal (`break`), bloqueos (`time_off`) y huecos libres (`free_slot`), recorta los tramos libres ya transcurridos antes de `clock.now()` alineando al múltiplo de 5 minutos, y separa las citas `cancelada` / `no_asistio` en `inactiveAppointments` para mantenerlas visibles sin bloquear la reutilización del hueco liberado.
  2. **Ventana y validaciones de `public.create_manual_appointment`:** a diferencia de la reserva web pública (que exige +30 min de anticipación, horizonte de +14 días y tope de 3 citas futuras por teléfono), el agendamiento manual del profesional autenticado (`SECURITY DEFINER`, `set search_path = ''`, exclusivo para `authenticated`) permite agendar desde el minuto actual (`date_trunc('minute', now())`) hasta +90 días en rejilla local de 5 minutos, validando jornada activa, descanso y `time_off`, delegando la contienda concurrente a `btree_gist` `EXCLUDE` (`23P01` → `slot_taken`) y registrando `booking_created` con `origin = 'manual'` en `usage_events`.
  3. **Preservación de consentimiento Ley 1581 / WhatsApp en alta manual:** cuando el profesional registra manualmente un cliente nuevo, se inserta con `whatsapp_opt_in = false` y `data_policy_accepted_at = null` (no se fabrica consentimiento en nombre del titular); si el teléfono ya existía en ese negocio, el `ON CONFLICT` actualiza solo `full_name` conservando intactos `whatsapp_opt_in`, `whatsapp_opt_in_at`, `whatsapp_opted_out_at` y `data_policy_accepted_at`.
- **Motivo:** Permitir al profesional atender llamadas o clientes presenciales inmediatos en 1–2 toques sin dobles reservas, mostrar con exactitud citas nocturnas en `America/Bogota` que cruzan medianoche UTC y respetar estrictamente la Ley 1581.

## D-021 — Máquina de estados de citas, invariantes `BEFORE UPDATE` en Postgres y endurecimiento de cierre de Fase 2 (`2026-12-15`)
- **Decisión:**
  1. **Grafo único de estados (`src/core/agenda/appointment-status.ts` + trigger `public.enforce_appointment_lifecycle`):** el ciclo completo de `appointments.status` permite únicamente `programada → confirmada | en_curso | cancelada | no_asistio`, `confirmada → en_curso | cancelada | no_asistio` y `en_curso → completada`, dejando `completada`, `cancelada` y `no_asistio` como estados terminales inmutables. Desde `Agenda` (`transition_professional_appointment_status`) solo se disparan `confirmada`, `cancelada` (`cancellation_source = 'professional'`, `appointment_cancelled` con `origin = 'panel'`) y `no_asistio` (`appointment_no_show` con `origin = 'panel'`), reservando `en_curso` y `completada` para el inicio/cierre atómico de `sessions` en Fase 4. El trigger `BEFORE UPDATE` en `public.appointments` impide además mutar identidad, `origin`, `total_price_cop`, `total_duration_min` o el ancho `ends_at - starts_at` incluso ante `UPDATE` directos vía RLS.
  2. **Guardia temporal de `no_asistio` y reprogramación (`reschedule_professional_appointment`):** marcar `no_asistio` exige que la hora de inicio ya haya llegado (`starts_at <= now()`, código `no_show_before_start` en SQL y ocultamiento del botón en citas futuras) para no contaminar `v_no_show_rate` cuando lo que se libera es una cita futura. La reprogramación conserva el estado activo (`programada` o `confirmada`) y `total_duration_min`, permite desplazar la cita sobre su propio intervalo previo y delega colisiones con otras citas activas a `btree_gist` `EXCLUDE` (`23P01` → `slot_taken`).
  3. **Endurecimiento tras auditoría ciega de Fase 2:** (a) `normalizePhoneToE164` exige exactamente 10 dígitos nacionales válidos en Colombia (`3XXXXXXXXX` o fijo `60[1-8]XXXXXXX`) para el prefijo `+57`, evitando duplicados `+5757...` o errores de 9/11 dígitos; (b) `create_public_appointment` preserva un `whatsapp_opt_in = true` previo cuando una reserva posterior deja sin marcar la casilla opcional (la revocatoria ocurre vía `BAJA`, `SPEC` §11.5) registrando `whatsapp_opt_in_requested` en `usage_events.metadata`; (c) `get_public_booking_context`, `publicBookingContextRpcSchema` y `projectProvisionalQueueBlocks` acotan duraciones acumuladas multi-servicio a `[5, 9600]` minutos para que combos > 480 min en sesión o cola jamás provoquen HTTP 500.
- **Motivo:** Blindar la integridad de `appointments` en dominio y base de datos, proteger métricas de validación (`v_no_show_rate`, `v_self_service_ratio`) y cerrar todos los hallazgos altos, medios y bajos de la revisión ciega independiente de Fase 2 sin editar migraciones ya aplicadas en remoto.

## D-022 — Motor puro de cola y predicción (`2026-12-15`)
- **Decisión:**
  1. **Estimación (`src/core/queue/duration-estimate.ts`):** media móvil simple de las 20 sesiones más recientes (por `endedAt`) de servicio único; con menos de 3 muestras válidas (`durationSec > 0`, fecha válida) se usa `duration_min` del catálogo; se redondea al minuto y se acota a `[5, 9600]`. Turnos multiservicio suman estimaciones.
  2. **Predicción (`predictQueueTimeline`):** `cursor = max(now, apertura, fin de sesión)` con fin de sesión `startedAt + max(estimado, media histórica)`. Bloques fijos: descanso, `time_off` y citas `programada`/`confirmada`; una cita sin iniciar con `startsAt + late_tolerance_min < now` deja de bloquear (aparece como "Con retraso", T-026). Cada turno ocupa el primer hueco continuo `[t, t+D]` (un turno puede terminar justo donde empieza un bloque).
  3. **Offsets:** estimado = `max(now, t + manual_offset_min)` redondeado al múltiplo de 5 min más cercano; el cursor avanza a `max(now, t + D + offset)`, propagando el ajuste. El offset no se reubica contra bloques fijos (ajuste manual del profesional). Se acota a ±600 min.
  4. **Fuera de jornada:** día no laborable → sin estimaciones (`workingToday = false`); turnos que terminarían tras el cierre se marcan `exceedsShift` sin descartarlos.
  5. La proyección provisional (`projectProvisionalQueueBlocks` y su RPC SQL) se mantiene hasta que `T-023`/`T-024` integren este motor en consumidores y en `estimated_start_at`.
- **Motivo:** Una única fuente pura, determinista (reloj inyectado) y testeable para posición/hora aproximada en `Hoy` y `/t/{token}`.
