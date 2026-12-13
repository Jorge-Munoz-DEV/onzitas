# Prompts operativos y método de trabajo — OnZitas

Guía rápida de operación entre herramientas (Antigravity, OpenCode u otro agente) sin perder contexto ni quemar cuota innecesariamente.

## Regla de reparto de modelos
- **Modelo fuerte / razonador (orquestador y tareas `[d]`):** úsalo para tareas marcadas `[d]` en `docs/PLAN.md` (`T-018`, `T-022`, `T-026`, `T-028`, `T-030`, `T-034`, `T-036`, `T-040`, `T-041`, `T-043`) y para revisiones de cierre de fase.
- **Modelo ligero / económico (ejecutor de tareas `[m]`):** úsalo para tareas `[m]` donde los contratos y tablas ya existen.
- **Control de cuota:** trabaja por bloques (1 sesión = un grupo corto de tareas o 1 fase, nunca todo el proyecto de golpe). Evita `/swarm` mientras mides el consumo real por fase.

---

## Prompt 1 — Revisión con ojos nuevos antes de programar (opcional, validación en frío)
*(Conversación limpia adjuntando únicamente `docs/SPEC.md`)*

```text
Eres un revisor técnico escéptico. Solo tienes este documento (docs/SPEC.md de OnZitas). Haz tres cosas:
1. Resúmelo con tus palabras en 10 líneas. Si algo no lo puedes resumir con precisión, dímelo porque es ambiguo.
2. Busca contradicciones, huecos, supuestos peligrosos o casos límite en cola, disponibilidad, pagos, tokens públicos (/t/{token}), pg_cron o RLS.
3. Dime si un agente de código podría implementarlo de principio a fin sin frenarse a hacer preguntas, y qué faltaría si hubiera algún hueco.
No escribas código. Sé directo y ordena los hallazgos por gravedad.
```

---

## Prompt 2 — Primera sesión de código (arranque de Fase 0)

```text
Lee AGENTS.md, docs/SPEC.md y docs/DECISIONES.md completos. Luego lee docs/PROGRESS.md y la Fase 0 de docs/PLAN.md.
Crea la rama fase-0-base desde main y ejecuta las tareas en orden estricto empezando por T-001.
Sigue el flujo por tarea de AGENTS.md: implementar únicamente esa tarea, ejecutar pnpm verify hasta verlo en verde, marcar la casilla en docs/PLAN.md, actualizar docs/PROGRESS.md y hacer commit T-0XX.
Recuerda: T-004 y T-005 corren contra Supabase CLI local; T-009b construye las 5 maquetas clave; cuando llegues a T-010 deja todo preparado y pídele al dueño las claves de Vercel y Supabase remoto.
Si la cuota está por agotarse antes de cerrar la fase, aplica docs/playbooks/handoff.md. No empieces la Fase 1.
```

---

## Prompt 3 — Cualquier sesión siguiente en el mismo entorno

```text
Sigue AGENTS.md al pie de la letra. Empieza leyendo docs/PROGRESS.md, docs/DECISIONES.md, la fase activa de docs/PLAN.md, git status y git log -10 --oneline.
Si existe un commit WIP, complétalo primero siguiendo docs/playbooks/handoff.md.
Luego continúa tarea por tarea en orden, cerrando cada una con pnpm verify en verde, casilla marcada en docs/PLAN.md, docs/PROGRESS.md actualizado y commit individual.
Detente al terminar la fase actual o antes si la cuota está baja (aplicando docs/playbooks/handoff.md).
```

---

## Prompt 4 — Retomar con un modelo económico o en otra herramienta

```text
Vienes a continuar el desarrollo de OnZitas desde el estado guardado en el repositorio.
Lee AGENTS.md, docs/PROGRESS.md, docs/DECISIONES.md, la fase actual de docs/PLAN.md y aplica la sección "Al retomar" de docs/playbooks/handoff.md.
Completa primero cualquier commit WIP pendiente si es [m]. Ejecuta únicamente tareas marcadas [m]; cuando encuentres una tarea [d] cuyos archivos bloqueen la siguiente, regístrala en docs/PROGRESS.md para el modelo fuerte, deja todo con commit limpio y detente.
```

---

## Prompt 5 — Revisión independiente al cerrar una fase (o en `T-041`)
*(Sub-agente limpio o conversación nueva; entrégale solo `docs/SPEC.md`, `AGENTS.md` y `git diff main...fase-N-nombre`)*

```text
Eres un auditor de código independiente. No escribiste este código. Tienes docs/SPEC.md, AGENTS.md y el diff de la rama actual contra main.
Revisa con rigor:
1. Cumplimiento exacto de docs/SPEC.md para esta fase.
2. Reglas de AGENTS.md (aislamiento de src/core/, cero palabras de barbería fuera de src/verticals/barber/, marca centralizada en config/brand.ts, sin any, Zod en fronteras, id numérico interno vs uuid público vs /t/{token}).
3. Seguridad, RLS y condiciones de carrera.
4. Cobertura real de pruebas y casos borde omitidos.
Devuelve una lista ordenada por severidad (Crítica, Alta, Media, Baja) indicando archivo y línea. No modifiques código.
```

---

## Prompt 6 — Handoff de `T-018` para un modelo fuerte (Carbon)

*(Copiar completo en una sesión nueva con acceso al repositorio. La rama `fase-2-agenda` ya está publicada en `origin`.)*

```text
Eres el modelo fuerte que asume T-018 de OnZitas. Trabaja directamente en el repositorio, sobre la rama `fase-2-agenda` ya publicada en origin. No reinicies el proyecto, no reescribas T-017 y no empieces T-019.

Lectura obligatoria, en este orden: AGENTS.md, docs/PROGRESS.md, docs/DECISIONES.md (D-001 a D-017), la Fase 2 de docs/PLAN.md y docs/SPEC.md §5, §7, §8.3, §9, §15 y §16. Antes de tocar código ejecuta `git status`, `git log -10 --oneline` y revisa `src/core/schedule/availability.ts` (T-017) y `supabase/migrations/20261208000000_working_hours_and_time_off.sql`.

Estado real: T-017 está cerrada y verificada; `pnpm verify` termina en verde (81 unitarias, 83 pgTAP, 5 integración y build). T-018 es la única tarea que bloquea T-019. La base local se prueba contra Supabase CLI; el proyecto remoto ya está en producción y sus migraciones aplicadas no se editan.

Objetivo T-018: caso de uso y RPC de reserva pública sin dobles reservas, apoyado en `btree_gist`/`EXCLUDE`, con tope de 3 citas futuras activas por celular y negocio, rate limit por IP/teléfono y honeypot. AC: una prueba de integración dispara dos reservas simultáneas al mismo horario y exactamente una se confirma mientras la otra recibe un rechazo limpio.

Entregables obligatorios:
1. Migración NUEVA en `supabase/migrations/` (nunca editar una aplicada). RPC `SECURITY DEFINER` con `set search_path = ''`, permisos explícitos y mínimos para `anon` (solo la reserva pública), sin `service_role` en la ruta de la aplicación.
2. La RPC debe: resolver negocio publicado y su profesional activo por slug; validar que cada servicio esté activo y pertenezca al negocio/profesional; calcular precio y duración en servidor con snapshots; validar ventana `[now + 30 min, hoy + 14 días]`, horario/descanso, `time_off`, citas activas y cola; hacer upsert de `customers` por `(business_id, phone_e164)` guardando `data_policy_accepted_at` y `whatsapp_opt_in`; insertar `appointments` y `appointment_services` en una transacción; aplicar el tope de 3 citas futuras activas por teléfono y devolver al cliente solo `uuid` y `access_token`, nunca ids secuenciales.
3. La carrera la resuelve la restricción `EXCLUDE` existente. No sustituyas la garantía con un `SELECT` previo. Mapea SQLSTATE `23P01` a un resultado limpio (por ejemplo `{ ok: false, code: 'slot_taken' }`) sin filtrar detalles internos ni PII.
4. Frontera: Route Handler o Server Action con Zod, honeypot oculto (si llega lleno, respuesta genérica) y rate limit por IP/teléfono. Decide y documenta en `docs/DECISIONES.md` dónde vive el rate limit en serverless (tabla/ventana en Supabase u otra alternativa), cómo expira y cómo obtienes la IP de forma confiable en Next.js/Vercel sin confiar ciegamente en headers del cliente.
5. Reutiliza `generateAvailableSlots` donde aporte (validación previa o UX); la verdad final de concurrencia es Postgres. Si necesitas la cola proyectada de hoy y T-022 aún no existe, implementa una proyección provisional mínima (suma de duraciones activas desde `now`, respetando citas fijas y `time_off`) aislada en una función reemplazable y registra `DT-018-QUEUE-PROJECTION` para T-022.
6. Pruebas: unitarias para esquemas y mapeo de errores; pgTAP para permisos/RLS y para el tope de 3 citas; integración con el stack local usando la llave `anon` (nunca `service_role` para ejecutar la operación bajo prueba) que dispare dos reservas concurrentes al mismo horario y compruebe exactamente un éxito y un conflicto limpio. Limpia todos los datos de prueba y verifica con una consulta amplia que no quedaron residuos.
7. Documentación: marca `T-018` en `docs/PLAN.md`, actualiza `docs/PROGRESS.md` (estado, siguiente `T-019`, comandos para reproducir), registra micro-decisiones en `docs/DECISIONES.md` y deudas en `docs/DEUDAS_TECNICAS.md`.
8. Verificación: aplica la migración desde cero en local con `pnpm dlx supabase db reset` y ejecuta `pnpm verify` completo hasta verde (arquitectura, lint, tipos, unitarias, pgTAP, integración y build). No cierres la tarea si algo falla.
9. Cierre: commit atómico `T-018: reserva pública sin dobles citas`. No hagas `supabase db push --remote`; deja anotado el comando exacto y la migración pendiente para que el dueño la aplique al remoto. No hagas force push ni cambies de rama.

Entrega final: archivos tocados, evidencia real de la prueba concurrente (salida obtenida), hash del commit, decisiones registradas y deudas abiertas.
```
