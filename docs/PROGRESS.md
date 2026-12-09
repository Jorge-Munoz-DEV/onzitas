# PROGRESS — OnZitas

## Estado actual
- **Fase:** 2 en curso (agenda y reservas)
- **Última tarea terminada:** `T-016`
- **Tarea en curso:** ninguna (siguiente `T-017`, Fase 2)
- **Rama actual:** `main` (T-016 fusionada desde `fase-2-agenda`; la rama queda disponible para T-017)
- **Último commit de tarea:** `4f53755` `T-016: horarios semanales y bloqueos puntuales` (publicado en `main` junto al cierre documental `cd516ad`)
- **Herramienta y modelo de la última sesión:** OpenCode (DeepSeek V4.1 Flash Free) — `T-016` ejecutada por instrucción explícita del dueño, con `pnpm verify` completo y E2E en verde.

## Siguiente paso exacto
Relevar a un **modelo fuerte** para **T-017** `[d]` (generador puro de huecos disponibles con `Clock` inyectado) y luego **T-018** `[d]` (reserva concurrente sin dobles citas). `T-019` depende de ambas. `T-016` era `[d]`; se abordó en esta sesión solo porque el dueño lo pidió de forma explícita y quedó cubierta por pruebas unitarias, pgTAP y E2E. La migración `20261208000000` ya está aplicada en el Supabase remoto, `main` está publicado en `origin` y no quedan pasos manuales pendientes para `T-016`; continuar en `fase-2-agenda` partiendo de `main`.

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
- **Archivos tocados:** ninguno pendiente; `T-016` completa y desplegada con `pnpm verify` (lint, tipos, 74 unitarias, 83 pgTAP, 5 integración y build) y `playwright test e2e/schedule.spec.ts` en verde. Base local reseteada y sin residuos (`businesses`, `professionals`, `time_off` y `auth.users` en 0).
- **Cómo probar lo hecho:** local con `pnpm dev` → `/perfil` (editar el horario semanal y guardar) → `/{slug}` (los horarios se muestran de lunes a domingo con el cambio aplicado) → `/agenda` (crear y quitar un bloqueo puntual). El estado en vivo de la landing muestra "Cerrado en este momento" mientras un bloqueo cubra la hora actual. En producción, el mismo flujo sobre `https://onzitas.vercel.app`.

## Bloqueos y tareas saltadas
- **`T-017` y `T-018` siguen bloqueadas para modelo fuerte** (marcas `[d]`: motor de huecos y concurrencia de reservas). `T-019` depende de ambas. `T-016` se ejecutó en esta sesión por instrucción explícita del dueño.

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

## Bitácora (la más reciente arriba)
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
