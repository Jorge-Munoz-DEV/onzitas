# DEUDAS TÉCNICAS — OnZitas

Registro centralizado y auditable de toda deuda técnica detectada durante el desarrollo o en auditorías entre sesiones.
Regla operativa: **no introducir deuda evitable en la tarea actual**; toda deuda legítima que dependa de una tarea/fase posterior debe quedar registrada aquí con archivo exacto y tarea de cierre.

---

## Deudas abiertas

| ID | Origen | Archivo / ubicación | Descripción e impacto | Cuándo cerrarla |
| --- | --- | --- | --- | --- |
| `DT-014-RESERVAR` | `T-014` | `src/app/[slug]/live-business-status.tsx` | El CTA fijo `"Reservar"` apunta a `/{slug}/reservar`, ruta que se implementa en `T-019`; hasta entonces devuelve 404 si un visitante la abre. | **`T-019`** (Fase 2 — flujo de reserva) |
| `DT-014-COLA` | `T-014` | `src/app/[slug]/live-business-status.tsx` | El CTA `"Unirme a la fila"` (visible solo con el negocio abierto) apunta a `/{slug}/cola`, ruta que se implementa en `T-024`. | **`T-024`** (Fase 3 — cola virtual) |
| `DT-014-ESTIMATE` | `T-014` | `supabase/migrations/20261207003000_public_business_live_status.sql` | `estimated_wait_min` suma las duraciones de la cola activa y añade 15 min fijos cuando hay sesión en curso; es una aproximación provisional que se sustituye por el motor de predicción (media móvil + citas fijas) de `T-022`. | **`T-022`** (Fase 3 — motor de cola) |
| `DT-018-QUEUE-PROJECTION` | Handoff `T-017` → `T-018` | RPC de reserva de `T-018` + `src/core/schedule/availability.ts` | El `SPEC` §8.3 exige que los huecos de hoy no choquen con la cola proyectada, pero el motor completo llega en `T-022`. `T-018` debe usar una proyección provisional (suma de duraciones activas desde `now`, respetando citas fijas y `time_off`) aislada en una función reemplazable. | **`T-022`** (Fase 3 — motor de cola) |
| `DT-E2E-CLEANUP` | `T-014` | `e2e/*.spec.ts`, `playwright.config.ts` | Los E2E crean negocios, usuarios Auth y archivos en Storage del Supabase local y no los eliminan; hay que añadir `globalTeardown` con la `SERVICE_ROLE_KEY` local (solo desarrollo) para dejar la base limpia tras cada corrida. | **`T-040`** (suite E2E integral) |
| `DT-012-QR` | `T-012` (`D-012`) | `src/app/(panel)/perfil/profile-editor.tsx` | El código QR descargable del profesional apunta temporalmente a `/{slug}` porque la ruta `/{slug}/cola` aún no existe. | **`T-024`** (Fase 3 — Cola virtual) |
| `DT-REV1-SESSION-TARGET` | Revisión Fase 1 | `supabase/migrations/20261207000000_atomic_professional_onboarding.sql` | `session_target_min` está fijo en 45 min y no lee `manifest.defaultSessionTargetMin`; una vertical futura con otro valor quedaría mal configurada. | **`T-041`** |
| `DT-REV1-NOT-FOUND` | Revisión Fase 1 | `src/app/not-found.tsx`, `src/app/error.tsx` | No hay páginas propias de "no encontrado" ni de error: un `/{slug}` inexistente o un fallo muestran la pantalla por defecto de Next en inglés. | **`T-019`** |
| `DT-REV1-PRIVACY` | Revisión Fase 1 | `src/app/privacy/page.tsx` | `/privacy` está en la lista de slugs reservados pero la ruta no existe; el `SPEC` §8.3 la exige para la casilla de la Ley 1581. | **`T-019`** |
| `DT-REV1-RATE-LIMIT` | Revisión Fase 1 | `src/app/api/public/slugs/[slug]/route.ts`, `src/app/api/public/businesses/[slug]/live/route.ts` | Los endpoints públicos permiten sondear slugs y carga de cola sin límite por IP. La decisión `D-014` acepta la sonda, pero conviene un límite básico. | **`T-041`** |
| `DT-REV1-SLUG-CHECKING` | Revisión Fase 1 | `src/app/onboarding/onboarding-wizard.tsx` | El paso 1 permite continuar con la disponibilidad en `checking` o `idle` (fallo de red); el error se descubre al publicar. | **`T-041`** |
| `DT-REV1-QR-FULLSCREEN` | Revisión Fase 1 | `src/app/(panel)/perfil/profile-editor.tsx` | El QR se muestra en un diálogo `max-w-sm` con 256 px, no "a pantalla completa" como pide el `SPEC` §8.1. | **`T-041`** |
| `DT-REV1-ORIGIN-HTTP` | Revisión Fase 1 | `src/adapters/supabase/middleware.ts`, `src/config/env.ts` | Con `NEXT_PUBLIC_APP_URL` en `http://` fuera de local, el origen cae a encabezados y reabre la falsificación de `Origin`/`X-Forwarded-Host`. El allowlist de Supabase lo mitiga, no el código. | **`T-041`** |
| `DT-REV1-MW-TEST` | Revisión Fase 1 | `src/adapters/supabase/middleware.test.ts` | La optimización del middleware (salida temprana sin cookie) no tiene prueba; solo se cubre `getRequestOrigin`. | **`T-041`** |
| `DT-REV1-SQL-PATH-REGEX` | Revisión Fase 1 | `supabase/migrations/20261207001000_*.sql`, `20261207002000_*.sql` | Las RPC aceptan nombres de archivo como `..`; la app ya los bloquea con `isBusinessMediaPath`, pero falta defensa en profundidad en SQL (nueva migración, no editar las aplicadas). | **`T-041`** |
| `DT-AUD-MSG-RACE` | Auditoría Fase 0 (`M-2`) | `src/adapters/messaging/simulator-message-provider.ts` | `send()` hace `SELECT` + `INSERT` sobre `message_log`; si dos envíos idénticos corren en paralelo y el segundo recibe `23505` (`unique_violation`), debe tratarlo como `deduplicated: true` en lugar de `failed`. | **`T-034` / `T-035`** (Fase 5 — Motor de mensajería) |
| `DT-AUD-NEW-VERT-SQL` | Revisión `T-011` | `supabase/migrations/20261207000000_atomic_professional_onboarding.sql`, `docs/playbooks/new-vertical.md` | `complete_professional_onboarding` valida `p_vertical in ('barber', 'demo_minimal')` en SQL; documentar en `new-vertical.md` que al añadir verticales comerciales en v2 se debe actualizar esa lista o tabla catálogo. | **`T-042`** (Documentación final) |

---

## Deudas resueltas

| ID | Detectada en | Resuelta en | Qué se corrigió |
| --- | --- | --- | --- |
| `DT-014-ISR` | `T-011` / `T-012` | `T-014` | `src/app/[slug]/page.tsx` dejó de usar `force-dynamic`/`cookies()`; ahora lee con un cliente anónimo sin sesión (`src/adapters/supabase/public-client.ts`), renderiza con ISR (`revalidate = 3600`), invalida con `revalidatePath` en perfil/servicios/onboarding y añade estado en vivo + CTA fijo `"Reservar"`. Lighthouse móvil: 100. |
| `DT-AUD-ORIGIN` | Auditoría Fase 0 (`A-2`) | `T-014` | `getConfiguredPublicOrigin()` ancla redirecciones de auth y `emailRedirectTo` a `NEXT_PUBLIC_APP_URL` cuando es HTTPS público; el fallback a encabezados queda solo para desarrollo local. Cubierto por pruebas unitarias. |
| `DT-AUD-HEALTH-ENV` | Auditoría Fase 0 (`M-5`) | `T-014` | `/api/health` responde `503` con `ok: false` si falta la configuración pública de Supabase (prueba unitaria nueva) y `scripts/verify-env.mjs` valida condicionalmente las tres variables de `whatsapp_cloud`. |
| `DT-E2E-MAILPIT-DUP` | `T-014` | `T-014` | El sondeo de Mailpit y la extracción del magic link se extrajeron a `e2e/mailpit.ts`, eliminando cuatro copias idénticas en los specs. |
| `DT-REV1-QR-MODAL` | Revisión Fase 1 | Revisión Fase 1 | El diálogo del QR cierra con `Escape`, atrapa el foco dentro y lo devuelve al botón que lo abrió. |
| `DT-REV1-COPY-A11Y` | Revisión Fase 1 | Revisión Fase 1 | Los textos accesibles de onboarding (`aria-label` de pasos, prefijo "Paso N"), servicios (`aria-label` de la lista) y perfil (título de imágenes) viven en `copy.ts` de cada vertical. |
| `DT-REV1-MEDIA-PATH` | Revisión Fase 1 | Revisión Fase 1 | `isBusinessMediaPath()` en `src/core/ports/file-storage.ts` valida ruta, carpeta y nombre exactos, rechazando `.`/`..` y segmentos extra; lo usan perfil y servicios. `getPublicMediaUrl()` evita el 500 si una ruta antigua es inválida. Cubierto por prueba unitaria. |
| `DT-REV1-VERTICAL-FALLBACK` | Revisión Fase 1 | Revisión Fase 1 | El panel volvió a `resolveVerticalOrDefault()` en layout, hoy, agenda, perfil y servicios: una vertical desconocida ya no tumba la pantalla con 500. |
| `DT-REV1-INVALID-CLASS` | Revisión Fase 1 | Revisión Fase 1 | Se reemplazó la clase Tailwind inexistente `h-22 w-22` por `h-[88px] w-[88px]` en el editor de servicios. |
| `DT-FASE1-REMOTE` | Fase 1 | Cierre de Fase 1 | `supabase db push --remote` aplicó las migraciones `20261207000000`–`20261207004000` al proyecto `uvhhsxqcvwztpkwurnak` y Vercel desplegó `main@28f5512`. Verificado: `/api/health` → 200 `ok:true`, `GET /api/public/slugs/prueba-verificacion-8471` → 200 `{"available":true}` (prueba de que la RPC nueva existe y responde a `anon`), `/login` y `/manifest.webmanifest` 200, rutas privadas 307 al login y `/{slug}` inexistente 404. El dueño confirmó además el login con correo real en producción (tras alinear `Site URL` y `Redirect URLs`); los commits posteriores (`cf0f938`, `873f3e9`, `80d154c`) son de documentación y correcciones de revisión. |
| `DT-015-SLUG-LIVE` | `T-011` | `T-015` | La lista reservada es única en SQL (`is_reserved_business_slug`, sincronizada por prueba con TS), el onboarding rechaza palabras reservadas en servidor, `GET /api/public/slugs/{slug}` consulta `is_business_slug_available` (SECURITY DEFINER, detecta también borradores) y el formulario muestra en vivo los estados verificando/disponible/ocupado/inválido. |
| `DT-AUD-C1-FKS` | Auditoría Fase 0 (`C-1`, `A-1`, `M-1`, `B-1`) | `T-010` (`20261206003000_phase0_security_and_spec_hardening.sql`) | Se migraron las FKs entre entidades a llaves compuestas `(business_id, id)`, triggers anti-cruce en tablas ítem, RLS con `user_id = auth.uid()` en `professionals` e índices completos de `SPEC` §15. |
| `DT-012-VITE-WARNING` | `T-012` | `T-013` | Se renombraron `vitest.config.ts` y `vitest.integration.config.ts` a `.mts`, eliminando el warning de cargador ESM nativo en cada corrida de `pnpm verify`. |
| `DT-012-TOUCH-44PX` | Revisión `T-012` | `T-013` | Se subieron los botones/enlaces con `min-h-11` (44 px) en `profile-editor.tsx` y `src/app/[slug]/page.tsx` a `min-h-12` (48 px) para cumplir `SPEC` §1 y §12. |
| `DT-012-IMG-DUP` | Revisión `T-012` / `T-013` | `T-013` | Se extrajo `compressImageForUpload` a `src/app/_lib/compress-image.ts` para reutilizarlo entre `Perfil` y `Servicios` sin duplicar código. |
| `DT-E2E-LINT` | Auditoría Fase 0 (`M-4`) | `T-013` | Se incluyó `e2e/` dentro de `pnpm lint` (`eslint src e2e`). |
| `DT-REV1-TIMEOFF-OPEN` | Revisión Fase 1 | `T-016` | `get_public_business_live_status` consulta los `time_off` activos y devuelve `is_open_now = false`; pgTAP verifica que un bloqueo activo cierra el estado público y que al eliminarlo vuelve a abrir. |
| `DT-REV1-WEEK-START` | Revisión Fase 1 | `T-016` | `WEEK_DISPLAY_ORDER` en `src/core/schedule/working-hours.ts` ordena lunes→domingo en onboarding, editor de `Perfil` y landing pública; prueba unitaria cubre el orden sin mutar la entrada. |
