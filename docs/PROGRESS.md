# PROGRESS — OnZitas

## Estado actual
- **Fase:** 1
- **Última tarea terminada:** `T-015`
- **Tarea en curso:** ninguna (siguiente `T-016`, Fase 2)
- **Rama actual:** `fase-1-perfil`
- **Último commit de tarea:** `T-015: validación integral de slug con disponibilidad en vivo`
- **Herramienta y modelo de la última sesión:** OpenCode (DeepSeek V4.1 Flash Free) — `T-014` y `T-015` cerradas, deudas `DT-AUD-ORIGIN`, `DT-AUD-HEALTH-ENV`, `DT-E2E-MAILPIT-DUP` y `DT-015-SLUG-LIVE` resueltas

## Siguiente paso exacto
Cerrar Fase 1 (auditoría `pnpm verify` + merge `fase-1-perfil` → `main` y despliegue con `DT-FASE1-REMOTE`) y abrir la rama `fase-2-agenda` con **T-016**: edición de horarios semanales (`working_hours` con descanso) y bloqueos puntuales (`time_off`). **AC:** validaciones impiden rangos inválidos o descansos fuera de jornada; probado con tests.

## Deudas técnicas abiertas (fuente completa en `docs/DEUDAS_TECNICAS.md`)
- **`DT-014-RESERVAR` (cierra en `T-019`):** el CTA fijo `"Reservar"` apunta a `/{slug}/reservar`, ruta de la Fase 2.
- **`DT-014-COLA` (cierra en `T-024`):** el CTA `"Entrar a la cola de hoy"` apunta a `/{slug}/cola`, ruta de la Fase 3.
- **`DT-014-ESTIMATE` (cierra en `T-022`):** `estimated_wait_min` usa suma de duraciones + 15 min fijos si hay sesión activa; lo sustituye el motor de cola.
- **`DT-012-QR` (cierra en `T-024`):** el QR en `Perfil` apunta temporalmente a `/{slug}` (`D-012`) hasta que exista `/{slug}/cola`.
- **`DT-FASE1-REMOTE` (cierra al fusionar Fase 1):** aplicar migraciones `20261207000000`–`20261207004000` en Supabase remoto y desplegar al cerrar Fase 1.
- **`DT-E2E-CLEANUP` (cierra en `T-040`):** los E2E dejan usuarios Auth, negocios y archivos en Storage del Supabase local; falta `globalTeardown`.
- **`DT-AUD-MSG-RACE`, `DT-AUD-NEW-VERT-SQL`:** hallazgos de endurecimiento con archivo y tarea objetivo en `docs/DEUDAS_TECNICAS.md`.

## Trabajo a medias (diff mocho)
- **Commit WIP:** ninguno.
- **Archivos tocados:** ninguno pendiente; `T-014` y `T-015` están completas y comprometidas.
- **Cómo probar lo hecho:** `pnpm verify` (53 unitarias, 67 pgTAP SQL, 5 integración y build limpio), `pnpm exec playwright test --workers=1` (6/6 escenarios móviles) y Lighthouse móvil contra `next start` (Performance 100, LCP 0.8 s). Datos de prueba del Supabase local (usuarios `@test.local`, negocios, clientes y archivos de Storage) eliminados y verificados en cero.

## Bloqueos y tareas saltadas
- Ninguno.

## Cuota (registro por sesión)
- `2026-12-06` — Antigravity — arranque Fase 0 (`T-001` completada).
- `2026-12-06` — Codex — `T-002` a `T-005` completadas.
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-006`, `T-007`, `T-008`, `T-009`, `T-009b` y preparación local de `T-010`.
- `2026-12-07` — Codex — cierre remoto de `T-010` (merge Fase 0 → `main`, producción en `https://onzitas.vercel.app`), apertura de `fase-1-perfil` y ejecución de `T-011` y `T-012`.
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-013` completada (CRUD de servicios con foto opcional vía `FileStorage`, switch instantáneo activo/inactivo, ordenamiento atómico, reflejo en `/{slug}`, 9 pruebas pgTAP + 2 unitarias + E2E móvil, eliminación de `DT-012-VITE-WARNING`/`DT-012-TOUCH-44PX`/`DT-012-IMG-DUP` y creación de `docs/DEUDAS_TECNICAS.md`).
- `2026-12-08` — OpenCode (DeepSeek V4.1 Flash Free) — `T-014` completada (ISR real + cliente público sin cookies, estado en vivo con refresco suave, "Cómo llegar", CTA fijo "Reservar"/"Entrar a la cola de hoy", `revalidatePath` en perfil/servicios/onboarding, Lighthouse 100) y deudas `DT-AUD-ORIGIN` + `DT-AUD-HEALTH-ENV` + `DT-E2E-MAILPIT-DUP` resueltas con pruebas.
- `2026-12-08` — OpenCode (DeepSeek V4.1 Flash Free) — `T-015` completada (lista única de rutas reservadas en SQL sincronizada con TS por prueba, RPC `is_business_slug_available` SECURITY DEFINER, endpoint público sin caché, validación en vivo en el onboarding con estados verificar/disponible/ocupado/inválido, 9 pgTAP + 3 integración + unitarias) y `DT-015-SLUG-LIVE` resuelta.

## Bitácora (la más reciente arriba)
- `2026-12-08` — `T-015` — Validación integral del enlace público: longitud/formato/rutas reservadas en TS y SQL, sonda de disponibilidad en vivo (detecta colisiones incluso con negocios en borrador) y mensajes accesibles en el paso 1; `supabase db reset` reaplicó las nueve migraciones desde cero.
- `2026-12-08` — `T-014` — Landing `/{slug}` servida con ISR mediante `createSupabasePublicReadClient()` (sin `cookies()`), RPC pública `get_public_business_live_status` + endpoint `/api/public/businesses/{slug}/live` para hidratar estado/cola sin romper el caché, refresco de 60 s, "Cómo llegar" a Google Maps por coordenadas, barra fija con `"Reservar"` y `"Entrar a la cola de hoy"`, y anclaje del origen de auth a `NEXT_PUBLIC_APP_URL` cuando es HTTPS público.
- `2026-12-07` — `T-013` — Pantalla `Servicios` completa (alta, edición, ordenamiento `↑`/`↓`, activación en un toque y foto opcional en Storage con limpieza de archivos obsoletos) reflejada en `/{slug}` + tablero `docs/DEUDAS_TECNICAS.md`.
- `2026-12-07` — `T-012` — Pantalla `Perfil` con avatar, galería, ubicación, redes, medios de pago, copiar enlace y QR.
- `2026-12-07` — `T-011` — Onboarding inicial atómico en 3 pasos y publicación de `/{slug}`.
- `2026-12-07` — `T-010` — Cierre de verificación en producción (`https://onzitas.vercel.app`) y fusión de `fase-0-base` a `main`.
