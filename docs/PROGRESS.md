# PROGRESS — OnZitas

## Estado actual
- **Fase:** 1
- **Última tarea terminada:** `T-013`
- **Tarea en curso:** `T-014`
- **Rama actual:** `fase-1-perfil`
- **Último commit de tarea:** `T-013: CRUD, ordenamiento y activación de servicios con foto`
- **Herramienta y modelo de la última sesión:** Antigravity (Gemini 4 Carbon) — ejecución de `T-013` y registro centralizado de deudas técnicas

## Siguiente paso exacto
Continuar Fase 1 en `fase-1-perfil` con **T-014**: landing pública `/{slug}` real con ISR (sin lectura de cookies en el render estático), `revalidatePath` al editar perfil/servicios, bloque ligero de estado en vivo, botón "Cómo llegar" y CTA fijo "Reservar" (meta Lighthouse móvil ≥ 90 y carga < 2 s en 4G simulado).

## Deudas técnicas abiertas (fuente completa en `docs/DEUDAS_TECNICAS.md`)
- **`DT-014-ISR` (cierra en `T-014`):** `src/app/[slug]/page.tsx` usa hoy `force-dynamic` como vista preliminar; pasa a ISR real + bloque en vivo + CTA fijo `"Reservar"` en `T-014`.
- **`DT-015-SLUG-LIVE` (cierra en `T-015`):** validación en tiempo real de unicidad de `slug` y cobertura completa de rutas reservadas.
- **`DT-012-QR` (cierra en `T-024`):** el QR en `Perfil` apunta temporalmente a `/{slug}` (`D-012`) hasta que exista `/{slug}/cola`.
- **`DT-FASE1-REMOTE` (cierra al fusionar Fase 1):** aplicar migraciones `20261207000000`–`20261207002000` en Supabase remoto y desplegar al cerrar Fase 1.
- **`DT-AUD-ORIGIN`, `DT-AUD-HEALTH-ENV`, `DT-AUD-MSG-RACE`, `DT-AUD-NEW-VERT-SQL`:** hallazgos de endurecimiento registrados con archivo y tarea objetivo en `docs/DEUDAS_TECNICAS.md`.

## Trabajo a medias (diff mocho)
- **Commit WIP:** ninguno.
- **Archivos tocados:** ninguno pendiente; `T-013` está completo y comprometido.
- **Cómo probar lo hecho:** `pnpm verify` (43 unitarias, 54 pgTAP SQL, 2 integración y build limpio) y `pnpm exec playwright test --workers=1` (5/5 escenarios móviles en verde).

## Bloqueos y tareas saltadas
- Ninguno.

## Cuota (registro por sesión)
- `2026-12-06` — Antigravity — arranque Fase 0 (`T-001` completada).
- `2026-12-06` — Codex — `T-002` a `T-005` completadas.
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-006`, `T-007`, `T-008`, `T-009`, `T-009b` y preparación local de `T-010`.
- `2026-12-07` — Codex — cierre remoto de `T-010` (merge Fase 0 → `main`, producción en `https://onzitas.vercel.app`), apertura de `fase-1-perfil` y ejecución de `T-011` y `T-012`.
- `2026-12-07` — Antigravity (Gemini 4 Carbon) — `T-013` completada (CRUD de servicios con foto opcional vía `FileStorage`, switch instantáneo activo/inactivo, ordenamiento atómico, reflejo en `/{slug}`, 9 pruebas pgTAP + 2 unitarias + E2E móvil, eliminación de `DT-012-VITE-WARNING`/`DT-012-TOUCH-44PX`/`DT-012-IMG-DUP` y creación de `docs/DEUDAS_TECNICAS.md`).

## Bitácora (la más reciente arriba)
- `2026-12-07` — `T-013` — Pantalla `Servicios` completa (alta, edición, ordenamiento `↑`/`↓`, activación en un toque y foto opcional en Storage con limpieza de archivos obsoletos) reflejada en `/{slug}` + tablero `docs/DEUDAS_TECNICAS.md`.
- `2026-12-07` — `T-012` — Pantalla `Perfil` con avatar, galería, ubicación, redes, medios de pago, copiar enlace y QR.
- `2026-12-07` — `T-011` — Onboarding inicial atómico en 3 pasos y publicación de `/{slug}`.
- `2026-12-07` — `T-010` — Cierre de verificación en producción (`https://onzitas.vercel.app`) y fusión de `fase-0-base` a `main`.
