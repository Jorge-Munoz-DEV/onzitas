# PROGRESS — OnZitas

## Estado actual
- **Fase:** 1 cerrada y desplegada (siguiente Fase 2)
- **Última tarea terminada:** `T-015`
- **Tarea en curso:** ninguna (siguiente `T-016`, Fase 2)
- **Rama actual:** `main` (`80d154c`, desplegada en Vercel)
- **Último commit de tarea:** `T-015: validación integral de slug con disponibilidad en vivo`
- **Herramienta y modelo de la última sesión:** OpenCode (DeepSeek V4.1 Flash Free) — `T-014` y `T-015` cerradas, Fase 1 desplegada y hallazgos medios de la revisión ciega corregidos

## Siguiente paso exacto
Relevar a un **modelo fuerte**: crear `fase-2-agenda` desde `main` y ejecutar **T-016** `[d]` (horarios semanales con descanso y bloqueos `time_off`). Esta sesión no la improvisa por la regla de tareas `[d]`; T-017 y T-018 también son `[d]` y T-019 depende de ellas, así que Fase 2 no avanza con este modelo.

## Deudas técnicas abiertas (fuente completa en `docs/DEUDAS_TECNICAS.md`)
- **`DT-014-RESERVAR` (cierra en `T-019`):** el CTA fijo `"Reservar"` apunta a `/{slug}/reservar`, ruta de la Fase 2.
- **`DT-014-COLA` (cierra en `T-024`):** el CTA `"Entrar a la cola de hoy"` apunta a `/{slug}/cola`, ruta de la Fase 3.
- **`DT-014-ESTIMATE` (cierra en `T-022`):** `estimated_wait_min` usa suma de duraciones + 15 min fijos si hay sesión activa; lo sustituye el motor de cola.
- **`DT-012-QR` (cierra en `T-024`):** el QR en `Perfil` apunta temporalmente a `/{slug}` (`D-012`) hasta que exista `/{slug}/cola`.
- **`DT-E2E-CLEANUP` (cierra en `T-040`):** los E2E dejan usuarios Auth, negocios y archivos en Storage del Supabase local; falta `globalTeardown` (la base quedó en cero por limpieza manual, no automática).
- **Revisión Fase 1:** `DT-REV1-TIMEOFF-OPEN` y `DT-REV1-WEEK-START` cierran en `T-016`; `DT-REV1-NOT-FOUND` y `DT-REV1-PRIVACY` en `T-019`; el resto (`RATE-LIMIT`, `SLUG-CHECKING`, `QR-FULLSCREEN`, `ORIGIN-HTTP`, `MW-TEST`, `SQL-PATH-REGEX`, `SESSION-TARGET`) en `T-041`.
- **`DT-AUD-MSG-RACE`, `DT-AUD-NEW-VERT-SQL`:** hallazgos de endurecimiento con archivo y tarea objetivo en `docs/DEUDAS_TECNICAS.md`.

## Trabajo a medias (diff mocho)
- **Commit WIP:** ninguno.
- **Archivos tocados:** ninguno pendiente; Fase 1 completa, fusionada a `main`, desplegada y con los hallazgos medios de la revisión corregidos.
- **Cómo probar lo hecho:** local con `pnpm typecheck`, `pnpm lint`, `pnpm test` (54 unitarias) y `pnpm build` en verde tras los arreglos; el último `pnpm verify` completo (53 unitarias, 67 pgTAP, 5 integración) y `playwright test` (6/6) fue antes de los arreglos de revisión, que no tocan SQL ni E2E. Producción: `/api/health` → `ok:true`; `GET /api/public/slugs/{slug-libre}` → 200; rutas privadas 307 al login; `/{slug}` inexistente → 404. La base local quedó en cero por limpieza manual; los E2E siguen dejando residuos hasta `T-040`.

## Bloqueos y tareas saltadas
- **`T-016` bloqueada para modelo fuerte** (marca `[d]`: esquema de `working_hours`/`time_off` y validaciones de rangos). `T-017` y `T-018` también son `[d]` y `T-019` depende de ambas; Fase 2 no debe iniciarse con un modelo ligero.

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

## Bitácora (la más reciente arriba)
- `2026-12-08` — El dueño confirmó el flujo de acceso en producción tras corregir `Site URL` y `Redirect URLs` en Supabase (el enlace llegaba a `localhost:3000`). Fase 1 queda verificada de punta a punta; Fase 2 se releva a modelo fuerte porque sus primeras tres tareas son `[d]`.
- `2026-12-08` — Revisión ciega de Fase 1 (sin bloqueantes ni altos): se corrigieron los tres hallazgos medios (rutas de media con `..` que podían romper el render, textos accesibles hardcodeados fuera de `copy.ts` y modal QR sin teclado), más la caída del panel por vertical desconocida y una clase Tailwind inválida. El resto quedó registrado como deuda con tarea objetivo; el acento se fijó en `#9A4B16` (`D-015`) y el `SPEC` se alineó.
- `2026-12-08` — Despliegue remoto de Fase 1: migraciones `20261207000000`–`20261207004000` aplicadas en `uvhhsxqcvwztpkwurnak`, `main` empujado a `28f5512` y verificado en `https://onzitas.vercel.app` (`/api/health` 200, sonda de slug 200, privadas 307, landing inexistente 404). El magic link se verificó después con el correo real del dueño (ver entrada superior).
- `2026-12-08` — `T-015` — Validación integral del enlace público: longitud/formato/rutas reservadas en TS y SQL, sonda de disponibilidad en vivo (detecta colisiones incluso con negocios en borrador) y mensajes accesibles en el paso 1; `supabase db reset` reaplicó las nueve migraciones desde cero.
- `2026-12-08` — `T-014` — Landing `/{slug}` servida con ISR mediante `createSupabasePublicReadClient()` (sin `cookies()`), RPC pública `get_public_business_live_status` + endpoint `/api/public/businesses/{slug}/live` para hidratar estado/cola sin romper el caché, refresco de 60 s, "Cómo llegar" a Google Maps por coordenadas, barra fija con `"Reservar"` y `"Entrar a la cola de hoy"`, y anclaje del origen de auth a `NEXT_PUBLIC_APP_URL` cuando es HTTPS público.
- `2026-12-07` — `T-013` — Pantalla `Servicios` completa (alta, edición, ordenamiento `↑`/`↓`, activación en un toque y foto opcional en Storage con limpieza de archivos obsoletos) reflejada en `/{slug}` + tablero `docs/DEUDAS_TECNICAS.md`.
- `2026-12-07` — `T-012` — Pantalla `Perfil` con avatar, galería, ubicación, redes, medios de pago, copiar enlace y QR.
- `2026-12-07` — `T-011` — Onboarding inicial atómico en 3 pasos y publicación de `/{slug}`.
- `2026-12-07` — `T-010` — Cierre de verificación en producción (`https://onzitas.vercel.app`) y fusión de `fase-0-base` a `main`.
