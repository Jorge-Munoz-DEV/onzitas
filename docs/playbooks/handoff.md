# Playbook: Relevo entre sesiones, modelos o herramientas

El contexto del proyecto vive en el repositorio, nunca en la memoria de un chat. Sigue este procedimiento al cerrar y al abrir cada sesión.

## Al detenerte (cierre de fase, pausa del dueño o cuota baja)
1. Asegúrate de que el código al menos compile o que quede aislado sin errores de sintaxis.
2. Revisa `git status`. **Prohibido dejar archivos sin seguimiento o cambios sin commit.**
3. Si la tarea actual quedó terminada y `pnpm verify` pasó en verde:
   - Marca `[x]` en `docs/PLAN.md`.
   - Haz commit `T-0XX: resumen corto`.
4. Si la tarea quedó a medias ("diff mocho"):
   - No marques la casilla en `docs/PLAN.md`.
   - Haz `git add -A` y commit `WIP(T-0XX): qué está hecho y qué falta`.
5. Actualiza `docs/PROGRESS.md` antes del último commit (o en un commit inmediato `chore: update PROGRESS.md`) incluyendo:
   - Fase y rama actual.
   - Última tarea cerrada y tarea en curso.
   - Si hay `WIP`: hash/mensaje, archivos modificados, lista exacta de lo que falta y comando para probar.
   - Herramienta/modelo usado y nota de cuota si aplica.

## Al retomar en una nueva sesión o herramienta
1. Lee en orden: `AGENTS.md` → `docs/PROGRESS.md` → `docs/DECISIONES.md` → la fase activa de `docs/PLAN.md`.
2. Ejecuta `git status` y `git log -10 --oneline`.
3. Si el último commit empieza por `WIP(T-0XX)`:
   - Ejecuta `git show --stat HEAD` y revisa los archivos tocados.
   - Corre `pnpm verify` para ver el estado real actual.
   - Termina por completo esa tarea `T-0XX` antes de tocar la siguiente.
   - Si algo del commit `WIP` era ambiguo, anota cómo lo resolviste en `docs/PROGRESS.md` (o en `docs/DECISIONES.md` si es una decisión permanente).
