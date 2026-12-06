# Prompts operativos y método de trabajo — OnZitas

Guía rápida de operación entre herramientas (Antigravity, OpenCode u otro agente) sin perder contexto ni quemar cuota innecesariamente.

## Regla de reparto de modelos
- **Modelo fuerte / razonador (orquestador y tareas `[d]`):** úsalo para tareas marcadas `[d]` en `docs/PLAN.md` (`T-004`, `T-005`, `T-008`, `T-016`–`T-018`, `T-022`, `T-026`, `T-028`, `T-030`, `T-034`, `T-036`, `T-040`, `T-041`, `T-043`) y para revisiones de cierre de fase.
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
