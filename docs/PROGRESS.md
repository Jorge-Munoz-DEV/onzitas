# PROGRESS — OnZitas

## Estado actual
- **Fase:** 2 en curso (agenda y reservas)
- **Última tarea terminada:** `T-017`
- **Tarea en curso:** ninguna (siguiente `T-018`, Fase 2)
- **Rama actual:** `fase-2-agenda` (publicada en `origin` para el handoff)
- **Último commit de tarea:** `f972320` `T-017: generador puro de huecos disponibles`; HEAD de la rama: `e49ddce` (limpieza de validación duplicada).
- **Herramienta y modelo de la última sesión:** Codex (implementación de `T-017`) y OpenCode (DeepSeek V4.1 Flash Free, revisión de cierre y `D-017`); `pnpm verify` completo en verde en esta sesión.
- **Handoff:** listo para **Carbon** en `docs/PROMPTS.md` → Prompt 6 (T-018 con alcance, restricciones y criterio de cierre).

## Siguiente paso exacto
Entregar a **Carbon** el **Prompt 6** de `docs/PROMPTS.md` para ejecutar **T-018** `[d]` (reserva pública concurrente). Alcance mínimo verificable:
1. Migración nueva con RPC `SECURITY DEFINER` (p. ej. `create_public_appointment`) que valide negocio publicado, servicios activos del negocio/profesional, suma de duración/precio, horario/descanso/`time_off`/citas/cola con el generador de `T-017`, ventana `now + 30 min` a +14 días y tope de 3 citas futuras activas por `(business_id, phone_e164)`.
2. Insertar `customers` (upsert por teléfono, `data_policy_accepted_at`, `whatsapp_opt_in`) y `appointments` + `appointment_services` en una sola transacción; dejar que `EXCLUDE` (`btree_gist`) resuelva la carrera y mapear `23P01` a un rechazo limpio (`slot_taken`).
3. Rate limit por IP/teléfono y honeypot en la frontera (Route Handler/Server Action) con Zod; nunca confiar en el cliente.
4. Prueba de integración que dispare dos reservas simultáneas al mismo horario y demuestre que exactamente una se confirma y la otra recibe el error de conflicto.
Después, `T-019` (UI de reserva) ya puede consumir ambos contratos. No iniciar `T-019` antes de `T-018`. La migración nueva no se aplica al remoto en automático: el dueño ejecutará `pnpm dlx supabase db push --remote` al revisar el cierre.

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
- **Archivos tocados:** ninguno pendiente. `T-017` quedó en `f972320` con el generador puro (`src/core/schedule/availability.ts`), 7 pruebas unitarias y exportación desde `src/core/index.ts`. La semana debe traer las 7 filas y cada día se valida; los rangos son semiabiertos y la ventana es hoy + 14 días. `pnpm verify` pasó completo: lint, tipos, 81 unitarias, 83 pgTAP, 5 integración y build.
- **Cómo probar lo hecho:** `pnpm vitest run src/core/schedule/availability.test.ts` (anticipación de 30 min, descanso, días cerrados, cruce de medianoche, múltiples servicios, `time_off`/citas/cola y entradas inválidas) y, para la verificación completa, `pnpm verify`. No hay pantalla nueva que probar en el navegador hasta `T-019`.

## Bloqueos y tareas saltadas
- **`T-018` reservada para modelo fuerte** (`[d]`: concurrencia, RPC, rate limit y honeypot). Por la regla 2 de `AGENTS.md`, un modelo ligero no la improvisa; `T-019` depende de `T-017` y `T-018`, así que la cadena se detiene aquí con el handoff del Prompt 6.
- **Tarea en curso:** ninguna; rama `fase-2-agenda` limpia y publicada en `origin`; `main` sigue intacto y desplegado.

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

## Bitácora (la más reciente arriba)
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
