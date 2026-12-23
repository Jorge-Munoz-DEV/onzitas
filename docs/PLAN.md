# PLAN — OnZitas (v1 cerrada · v2 en planificación)

Fase actual: `7` *(v2 planificada el 2026-12-19; ejecución bloqueada por la puerta de validación de la Fase 7)*

Convenciones:
- `[d]` = **difícil** (requiere modelo fuerte/razonador: arquitectura de datos, RLS, algoritmos de `core/`, concurrencia, `pg_cron`, E2E integral o auditoría).
- `[m]` = **mecánica** (apta para modelo rápido/económico siguiendo contratos ya creados).
- `AC` = **criterio de aceptación verificable**.
- Nota de alcance: **Equipos** está fuera de la v1 (pasa a la versión de pago v2). En toda la v1 opera 1 profesional por negocio.

---

## Fase 0 — Base y maquetas (rama `fase-0-base`)
- [x] **T-001** `[m]` Proyecto Next.js (App Router, TypeScript estricto) + Tailwind CSS + `src/config/brand.ts` (`OnZitas`) + estructura `src/core/`, `src/adapters/`, `src/verticals/`, `src/app/` + script `pnpm verify`. **AC:** `pnpm verify` pasa en limpio desde cero.
- [x] **T-002** `[m]` Configurar Vitest + Playwright (perfil móvil) + Supabase CLI local (`supabase/config.toml`) + workflow de GitHub Actions que ejecuta `pnpm verify`. **AC:** pruebas semilla pasan en local y el workflow de CI es válido.
- [x] **T-003** `[m]` Reglas automáticas en `pnpm verify`: (1) prohibido `"barber"`, `"barbero"`, `"barberia"` o `"barbería"` fuera de `src/verticals/barber/`; (2) prohibido que `src/core/` importe `next`, `@supabase`, `react`, `adapters` o `app`. **AC:** pruebas automatizadas verifican que violar cualquiera de las dos reglas hace fallar `pnpm verify`.
- [x] **T-004** `[d]` Migraciones SQL completas de `docs/SPEC.md` §7 en `supabase/migrations/`: extensiones `pgcrypto` y `btree_gist`, tablas de la v1 con `id BIGINT` como PK/FKs, `uuid` público, `access_token` en citas y cola, restricción `EXCLUDE` anti-solapes en `appointments`, índice único diario en `queue_entries`, `payment_methods`, `receipts`, `payments`, `message_log` y `usage_events` (sin tablas de equipos). **AC:** `supabase db reset` aplica limpio sin errores ni warnings.
- [x] **T-005** `[d]` Políticas RLS en el 100 % de las tablas + funciones RPC `SECURITY DEFINER` controladas para operaciones públicas por `slug` y `access_token` + suite de pruebas de seguridad contra Supabase local. **AC:** pruebas demuestran que un profesional A no lee ni modifica filas del negocio B y que `anon` no puede leer tablas privadas directamente.
- [x] **T-006** `[m]` Login por enlace mágico con Supabase Auth para el profesional, callback de sesión, middleware/guardia de rutas privadas y botón de salir. **AC:** iniciar y cerrar sesión funciona contra Supabase local.
- [x] **T-007** `[m]` Contratos en `src/core/` e implementaciones en `src/adapters/`: `FileStorage` (Supabase Storage con validación ≤ 2 MB y MIME de imagen), `Clock` (`SystemClock` y `FakeClock`) y `MessageProvider` (`SimulatorMessageProvider`). **AC:** pruebas unitarias y de integración pasan con dobles y adaptadores locales.
- [x] **T-008** `[d]` Contrato `VerticalDefinition` (`manifest.ts`, `copy.ts`, `theme.ts`) + `registry.ts` + vertical `barber` completa + vertical mínima de prueba `demo_minimal` + prueba automática de contrato. **AC:** el test recorre todas las verticales registradas validando copys, plantillas y variables CSS sin errores.
- [x] **T-009** `[m]` Configuración PWA (`manifest.webmanifest` alimentado desde `config/brand.ts`, iconos y service worker mínimo) + shell móvil del panel (`max-w-[480px]`) con menú inferior flotante oscuro y botón circular central `(+)`. **AC:** manifiesto válido sin errores de consola y navegación base operativa.
- [x] **T-009b** `[m]` Maquetas estáticas interactivas de las 5 pantallas clave según `SPEC` §12 (`Hoy`, `Cola`, `Atención en curso`, `Landing pública` y `Reservar`) consumiendo `copy.ts` y `theme.ts`, incluyendo estados vacíos accionables y skeletons. **AC:** las 5 maquetas son navegables en ruta de previsualización local, cumplen zonas táctiles ≥ 48 px y contraste AA, y cambian de aspecto al alternar `barber` / `demo_minimal`.
- [x] **T-010** `[m]` *(Paso asistido con el dueño)* Documentar `.env.example` y guía de conexión + vincular despliegue en Vercel y proyecto remoto de Supabase cuando el dueño entregue las claves. **AC:** variables validadas con Zod; URL remota de Vercel abre y conecta con Supabase remoto. Verificado en producción el 2026-12-07; el login carga, y el dueño debe completar el envío del enlace mágico para probar el ingreso hasta `/hoy`.

---

## Fase 1 — Perfil y servicios (rama `fase-1-perfil`, fusionada a `main` y desplegada)
- [x] **T-011** `[m]` Onboarding en 3 pasos (nombre + `slug` sugerido, horario semanal precargado, primer servicio sugerido por vertical) + creación automática de los 5 `payment_methods` base. **AC:** un profesional recién autenticado deja publicada `/{slug}` en menos de 3 minutos.
- [x] **T-012** `[m]` Pantalla `Perfil`: foto/avatar y galería vía `FileStorage`, bio, dirección, coordenadas (`lat`, `lng`), redes sociales, activación de métodos de pago y botones "Copiar enlace" / "Mostrar QR". **AC:** datos guardados y reflejados en la landing pública.
- [x] **T-013** `[m]` Pantalla `Servicios`: crear, editar, ordenar y activar/desactivar servicios (nombre, precio entero COP, duración en minutos y foto opcional). **AC:** cambios visibles tras revalidación en `/{slug}`.
- [x] **T-014** `[m]` Landing pública `/{slug}` real con ISR, `revalidatePath` al editar perfil/servicios, bloque ligero de estado en vivo, botón "Cómo llegar" y CTA fijo "Reservar". **AC:** Lighthouse móvil de rendimiento ≥ 90 y carga < 2 s en 4G simulado.
- [x] **T-015** `[m]` Validación integral de `slug` (regex, longitud 3–40, lista completa de rutas reservadas y chequeo de unicidad en tiempo real y en servidor). **AC:** pruebas unitarias e integración cubren colisiones y palabras reservadas.

---

## Fase 2 — Agenda y reservas (rama `fase-2-agenda`, fusionada a `main` y migraciones aplicadas en Supabase remoto el 2026-12-15)
- [x] **T-016** `[d]` Edición de horarios semanales (`working_hours` con descanso) y bloqueos puntuales (`time_off`). **AC:** validaciones impiden rangos inválidos o descansos fuera de jornada; probado con tests.
- [x] **T-017** `[d]` `src/core/`: generador puro de huecos disponibles según suma de duración de servicios elegidos, horario semanal, descanso, `time_off`, citas activas, cola proyectada y ventana `[now + 30 min, +14 días]` con `Clock` inyectado en `America/Bogota`. **AC:** suite Vitest cubre bordes de medianoche, descansos, días cerrados y múltiples servicios.
- [x] **T-018** `[d]` Caso de uso y RPC/acción de reserva pública sin dobles reservas apoyado en `btree_gist` `EXCLUDE` + tope de 3 citas activas por celular + rate limit + honeypot. **AC:** prueba de integración dispara dos reservas simultáneas al mismo horario y exactamente una se confirma mientras la otra recibe rechazo limpio.
- [x] **T-019** `[m]` Flujo UI de reserva en 3 pasos (`/{slug}/reservar`) con casilla obligatoria Ley 1581 (`/privacy`), casilla opcional de WhatsApp y vista privada `/t/{token}` de cita (detalle, "Agregar al calendario", confirmar asistencia y cancelar hasta 60 min antes). **AC:** prueba E2E móvil de reserva y cancelación por token en verde.
- [x] **T-020** `[m]` Pantalla `Agenda` del profesional (vista diaria por bloques con citas reales y agendamiento manual rápido en hueco libre). **AC:** citas creadas por web o manuales se visualizan correctamente en `America/Bogota`.
- [x] **T-021** `[m]` Máquina de transiciones de estado de cita en `core/` y controles en panel: confirmar, reprogramar hora, cancelar y marcar `no_asistio`. **AC:** transiciones inválidas son rechazadas con pruebas unitarias.

---

## Fase 3 — Cola virtual (rama `fase-3-cola`, fusionada a `main` y migraciones aplicadas en Supabase remoto el 2026-12-16)
- [x] **T-022** `[d]` `src/core/`: motor de cola virtual y predicción de hora en línea de tiempo única (media móvil de últimas 20 sesiones de servicio único, respeto estricto de citas fijas y descansos, propagación de `manual_offset_min` y redondeo a 5 min). **AC:** pruebas unitarias deterministas cubren mezclas de cola + citas fijas + sesión en curso.
- [x] **T-023** `[m]` Suscripción Supabase Realtime acotada a la cola del día en `Hoy` (profesional) y en `/t/{token}` (cliente, con posición en vivo, hora aproximada y botón "Salirme de la cola"). **AC:** posición cambia en vivo sin recargar y sin filtrar teléfonos ni apellidos de terceros.
- [x] **T-024** `[m]` Vista QR a pantalla completa del profesional y pantalla pública `/{slug}/cola` (nombre, celular, servicio principal preseleccionado y políticas). **AC:** un cliente entra a la cola en menos de 20 s y recibe su vista `/t/{token}`.
- [x] **T-025** `[m]` Modal rápido del botón central `(+)` para que el profesional agregue clientes presenciales en 2 campos + prevención de duplicados el mismo `queue_date`. **AC:** intentar meter dos veces el mismo celular activo el mismo día devuelve aviso limpio sin duplicar fila.
- [x] **T-026** `[d]` Manejo de retrasos (`late_tolerance_min` = 10 min: esperar, pasar a cola o `no_asistio`) y detector de hueco liberado que sugiere llamar al primer cliente en cola cuya duración quepa antes de la siguiente cita. **AC:** escenarios probados con tests unitarios y de integración.
- [x] **T-027** `[m]` Controles rápidos `+5 min` / `-5 min` por turno en `Hoy`. **AC:** editar el offset de un turno recalcula de inmediato las horas estimadas del resto de la fila.

---

## Fase 4 — Atención en curso y pagos (rama `fase-4-atencion`)
- [x] **T-028** `[d]` Inicio y fin de sesión (`sessions`) desde cita o cola con cronómetro de 45 min basado en `started_at`, cambio visual al superar la meta y garantía de máximo 1 sesión activa por profesional. **AC:** recargar la página o reabrir el navegador mantiene el tiempo exacto transcurrido.
- [x] **T-029** `[m]` Chips táctiles de un toque en la sesión activa para sumar o quitar servicios extra (`session_items` con `is_extra = true`). **AC:** el total en pantalla cambia al instante con cada toque.
- [x] **T-030** `[d]` `src/core/`: cierre de cuenta y creación de `receipt` congelando `unit_price_cop` y nombre del servicio en `session_items`, más actualización de `last_completed_session_at` y `arrival_delay_sec`. **AC:** cambiar después el precio en `services` no modifica ningún `receipt` anterior (probado).
- [x] **T-031** `[m]` Pantalla de cierre y registro de pago confirmado únicamente por el profesional (chips de `payment_methods`, monto precargado y propina opcional). **AC:** flujo completo desde tocar "Iniciar" hasta "Confirmar pago recibido" toma como máximo 5 toques.
- [x] **T-032** `[m]` Instrumentación de `usage_events` en todos los hitos y migración con las 5 vistas SQL de validación (`SPEC` §4). **AC:** pruebas de integración verifican los cálculos de las 5 vistas SQL.

---

## Fase 5 — WhatsApp (rama `fase-5-whatsapp`)
- [x] **T-033** `[m]` Las 6 plantillas parametrizadas en `copy.ts` (`booking_confirmation`, `appointment_reminder`, `queue_turn_near`, `slot_available`, `reactivation`, `receipt_summary`) con instrucción obligatoria de `BAJA`. **AC:** pruebas validan renderizado completo con datos reales en todas las verticales registradas.
- [x] **T-034** `[d]` `src/core/`: motor de políticas de mensajería (verificación de `whatsapp_opt_in`, ventana `07:00–21:00` en `America/Bogota`, contador mensual contra `whatsapp_monthly_limit`, `dedupe_key` único y procesamiento de `BAJA`). **AC:** pruebas unitarias verifican cada bloqueo y transición de opt-out.
- [x] **T-035** `[m]` Bandeja de mensajes (`message_log`) en el panel del profesional conectada a `SimulatorMessageProvider`, incluyendo acción de prueba para simular respuesta `BAJA` de un cliente. **AC:** los envíos simulados y los bloqueados por tope/horario/opt-out son visibles en el panel.
- [x] **T-036** `[d]` Migración de `pg_cron` (`*/5 * * * *`) + `pg_net` invocando `POST /api/internal/cron/dispatch` protegido con `CRON_SECRET` para enviar recordatorios (2 h antes) y reactivación (14 días sin visita ofreciendo 2 huecos reales). **AC:** correr el despachador múltiples veces seguidas es 100 % idempotente y no duplica ningún mensaje.
- [x] **T-037** `[m]` *(Paso asistido para envío real)* Implementar `WhatsAppCloudMessageProvider` + endpoint de webhook de Meta (`GET` verificación y `POST` recepción de `BAJA`/estados). Antes de activar con credenciales reales: consultar tarifas vigentes de WhatsApp Cloud API y documentarlas en `docs/DECISIONES.md`. **AC:** tests con mocks HTTP pasan en `pnpm verify`; listo para prueba a número propio con credenciales del dueño.

---

## Fase 6 — Prueba integral, demo y entrega (rama `fase-6-entrega`)
- [x] **T-038** `[m]` Prueba automatizada de aislamiento multi-vertical: alternar `businesses.vertical` entre `barber` y `demo_minimal` verificando que landing, reserva, cola y panel cambian textos y colores sin errores. **AC:** test automatizado en verde.
- [x] **T-039** `[m]` Script idempotente `pnpm db:seed:demo` (1 negocio, 1 profesional, catálogo de servicios, horario, citas del día, clientes en cola, sesiones completadas con pagos y QR de demostración). **AC:** ejecutar el seed dos veces seguidas deja datos limpios sin duplicados.
- [x] **T-040** `[d]` Suite E2E Playwright en viewport móvil cubriendo el recorrido completo: login/onboarding → landing `/{slug}` → reserva pública → entrada a cola por QR → iniciar y terminar atención con servicio extra → registrar pago → cancelar otra cita desde `/t/{token}`. **AC:** verde en local y en CI.
- [x] **T-041** `[d]` Revisión independiente con sub-agente (entregándole solo `docs/SPEC.md` y el diff completo de la entrega) + resolución de todos los hallazgos. **AC:** reporte de revisión atendido y decisiones documentadas en `docs/DECISIONES.md`.
- [x] **T-042** `[m]` Redacción final de `README.md`, `docs/CTX.md`, `docs/ARQUITECTURA.md` y consolidación de `docs/DECISIONES.md`. **AC:** guía paso a paso permite levantar todo en menos de 15 minutos.
- [x] **T-043** `[d]` Auditoría final punto por punto contra `docs/SPEC.md` §18 (Definition of Done) y entrega de checklist de pendientes externos del dueño (SIC/dominios de **OnZitas**, Meta Business y paso futuro a planes pagos). **AC:** 100 % de los puntos de §18 verificados o documentados si dependen de cuenta externa del dueño.

---

## Fase 7 — v2: monetización y escalado (rama `fase-7-v2`)

**Puerta de entrada (no saltar):** la Fase 7 no empieza a codificar hasta que el dueño confirme (a) 4 semanas de uso real en v1 (`SPEC` §4) y (b) el modelo comercial de `T-044`. Mientras la puerta esté cerrada, el trabajo permitido es de documentación y diseño.

**Reglas de ejecución de la fase:**
- Todo cambio de esquema entra como **migración nueva**; está prohibido editar las 27 migraciones ya aplicadas en producción (`D-040`).
- El orden 7A → 7B → 7C → 7D es obligatorio: cada bloque deja `pnpm verify` en verde y la v1 funcionando para los negocios existentes.
- Una rama por bloque (`fase-7a-fundaciones`, `fase-7b-verticales`, `fase-7c-equipos`, `fase-7d-mensajeria`), fusionada a `fase-7-v2` y luego a `main`.
- Fuera de la Fase 7: apps nativas con push y mapa de descubrimiento local (`SPEC` §4) se planifican en una Fase 8 posterior a validar la monetización.

### 7A — Fundaciones de datos (sin cambio visible de comportamiento)
- [ ] **T-044** `[m]` *(paso asistido con el dueño)* Actualizar `docs/SPEC.md` a v2: alcance de equipos (invitaciones, roles `owner`/`member`, ingresos consolidados, reserva con "el primero disponible"), planes pagos (free 1 profesional / team N profesionales), verticales `nails`/`hair_women`/`spa` y lista explícita de lo que sigue fuera. **AC:** `SPEC` §2, §4, §7 y §13 describen la v2 sin contradicción con la v1, y la decisión comercial queda en `docs/DECISIONES.md`.
- [ ] **T-045** `[d]` Catálogo de verticales en tabla (`public.verticals` con `code`/`is_active` + FK desde `businesses.vertical`), retirando el `CHECK ('barber','demo_minimal')` de `complete_professional_onboarding`, y prueba que sincroniza `src/verticals/registry.ts` con el catálogo. **AC:** agregar una vertical nueva no exige migrar `core/` ni `app/`; pgTAP cubre vertical inactiva/desconocida y el registro TS queda verificado contra SQL. Cierra `DT-AUD-NEW-VERT-SQL`.
- [ ] **T-046** `[d]` Esquema de equipos: tabla `business_members (business_id, user_id, role)` con RLS por membresía, eliminación del índice `UNIQUE` sobre `professionals.business_id` y reescritura de las policies de negocio para autorizar por membresía en lugar de por `professionals.user_id`. **AC:** pgTAP demuestra aislamiento total entre negocios (un `member` de A no lee ni escribe B), que el `owner` conserva todos los permisos y que los 24 archivos pgTAP de v1 siguen en verde con 1 profesional por negocio.
- [ ] **T-047** `[d]` Planes y suscripciones: tablas `plans` y `business_subscriptions` (plan vigente, periodo, estado), RPC de lectura del plan activo y motor puro `src/core/billing/` con los límites del plan (profesionales y mensajes/mes) y su vencimiento. **AC:** pruebas unitarias cubren límites y expiración con `Clock` inyectado; `D-008` sigue vigente (sin pasarela de cobro, solo registro del estado del plan).

### 7B — Verticales nuevas
- [ ] **T-048** `[m]` Verticales `nails`, `hair_women` y `spa` copiando el esqueleto de `barber/` (`manifest.ts`, `copy.ts`, `theme.ts`) y registrándolas en el catálogo de `T-045` con semilla de servicios por vertical. **AC:** la prueba de contrato y la de aislamiento multi-vertical cubren las 5 verticales con textos, paleta y servicios distintos; `pnpm verify:arch` sigue verde (neutralidad de oficio).

### 7C — Equipos
- [ ] **T-049** `[m]` Invitaciones de equipo por enlace (`owner` invita, `member` acepta) y selector de profesional activo en el panel. **AC:** E2E móvil: el `owner` invita, el `member` entra y opera su propia agenda, y el `member` no puede editar el negocio ni ver ingresos consolidados.
- [ ] **T-050** `[d]` Agenda y cola multi-profesional: vista consolidada del día del negocio y reserva pública con "el primero disponible" asignado de forma atómica. **AC:** prueba de integración con dos reservas concurrentes a la misma hora: ambas se confirman en profesionales distintos sin doble reserva, o una recibe rechazo limpio; el `EXCLUDE` por profesional sigue vigente.
- [ ] **T-051** `[m]` Ingresos consolidados del equipo en `Hoy` y en el cierre del día, con desglose por profesional y total del negocio. **AC:** prueba de integración verifica que la suma de `payments` confirmados coincide con los recibos congelados y con el total mostrado.

### 7D — Mensajería real
- [x] **T-052** `[d]` `WhatsAppCloudMessageProvider` con `type: 'template'` para las 6 plantillas aprobadas en Meta Business Manager, mapeo de parámetros posicionales por plantilla y `dedupe_key` intacto. **AC:** pruebas con mocks HTTP cubren las 6 plantillas y el manejo de errores de Meta; verificación real a número propio del dueño y cierre de `DT-037-WHATSAPP-TEMPLATES`. *(Ejecutada el 2026-12-22 como excepción autorizada por el dueño a la puerta de la fase, `D-042`: `language.code = es_CO`, `queue_turn_near` → `turno_por_comenzar`, orden posicional canónico `WHATSAPP_TEMPLATE_PARAMETER_ORDER`; `reactivation` aprobada como Marketing. Verificación real completada el 2026-12-23: envío `queue_turn_near` → `turno_por_comenzar` entregado por WhatsApp a `+573246660495`; panel `/mensajes` mostró `Jorge Kalet: Enviado` y consumo 2/250.)*
