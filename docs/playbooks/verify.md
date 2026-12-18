# Playbook: Verificación (`pnpm verify`)

Ejecuta siempre `pnpm verify` antes de dar por terminada cualquier tarea.

`pnpm verify` también ejecuta `supabase test db`; antes de correrlo localmente, inicia Supabase CLI con `SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase start`. CI inicia la misma instancia local antes de verificar.

## Qué debe correr `pnpm verify` (en este orden)
1. **Reglas de arquitectura y léxico (`verify:arch`):**
   - Falla si aparece `"barber"`, `"barbero"`, `"barberia"` o `"barbería"` (insensible a mayúsculas) fuera de `src/verticals/barber/`.
   - Falla si algún archivo en `src/core/` importa `next`, `@supabase`, `react`, `src/adapters` o `src/app`.
2. **Lint (`pnpm lint`):** ESLint sin errores.
3. **Tipos (`pnpm typecheck`):** `tsc --noEmit` en modo estricto sin errores.
4. **Pruebas unitarias (`pnpm test`):** Vitest.
5. **Pruebas de base de datos y RLS (`pnpm test:db`):** pgTAP contra Supabase CLI local. Supabase debe estar iniciado antes de `pnpm verify`; si la tarea modifica SQL, reinicia primero con `SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase db reset`.
6. **Pruebas de integración (`pnpm test:integration`):** Vitest con Supabase local (reserva concurrente, RLS, seed demo, multi-vertical, mensajería/cron y métricas).
7. **Build de producción (`pnpm build`):** compilación limpia de Next.js.

`pnpm verify` no ejecuta Playwright E2E (`pnpm test:e2e`); si la tarea tocó UI o flujos, corre además la suite o el spec afectado.

## Si algo falla
1. Lee siempre el **primer error** del log, no los últimos en cascada.
2. Corrige la causa raíz. Está prohibido usar `any`, `@ts-ignore`, `eslint-disable` injustificado o `.skip` en pruebas para forzar el verde.
3. Vuelve a ejecutar `pnpm verify` completo hasta que todos los pasos pasen.
4. Si tu tarea creó o modificó pantallas de usuario, corre además la prueba Playwright de ese flujo (`pnpm test:e2e <archivo>`).

Nunca marques `[x]` en `docs/PLAN.md` sin haber visto `pnpm verify` terminar con código de salida `0`.
