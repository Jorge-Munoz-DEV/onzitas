# AGENTS.md — OnZitas

**OnZitas** es una plataforma web móvil (PWA) de citas y cola virtual en tiempo real para profesionales independientes (primero barberías, con motor multi-vertical). La especificación única y obligatoria vive en `docs/SPEC.md`. Esa especificación manda; este archivo define el método de trabajo entre sesiones, modelos y herramientas.

## Al empezar cualquier sesión (en este orden estricto)
1. Lee este archivo (`AGENTS.md`).
2. Lee `docs/PROGRESS.md` (estado exacto, último commit y siguiente paso).
3. Lee `docs/DECISIONES.md` para no reabrir decisiones ya cerradas.
4. Lee en `docs/PLAN.md` únicamente la fase actual (y consulta `docs/SPEC.md` en las secciones que toque tu tarea).
5. Ejecuta `git status` y `git log -10 --oneline`. Si hay cambios sin commit o un commit `WIP(...)`, retómalos antes de abrir otra tarea siguiendo `docs/playbooks/handoff.md`.

## Flujo por tarea
1. Toma la **primera tarea sin marcar** de la fase actual en `docs/PLAN.md`. No saltes tareas salvo la regla 2.
2. Si la tarea está marcada `[d]` (difícil: diseño de esquema, algoritmos de `core/`, concurrencia, RLS, `pg_cron` o E2E complejo) y eres un modelo ligero/ejecutor económico, **no la improvises**: anótala como bloqueada para modelo fuerte en `docs/PROGRESS.md` y avanza solo si la siguiente `[m]` no depende de archivos de esa `[d]`; si depende, detente y deja el relevo claro.
3. Implementa **únicamente** el alcance de esa tarea. No adelantes trabajo de fases futuras.
4. Si la tarea es asistida (`T-010` despliegue remoto o `T-037` credenciales reales de Meta) y faltan claves del dueño, deja todo el código, scripts y `.env.example` listos, verifica en local y registra en `docs/PROGRESS.md` exactamente qué variables debe entregar el dueño.
5. Ejecuta `pnpm verify` (lint + reglas de arquitectura/léxico + tipos + pruebas unitarias/RLS + build). Debe terminar en verde completo (ver `docs/playbooks/verify.md`).
6. Marca `[x]` en `docs/PLAN.md`, actualiza `docs/PROGRESS.md` y haz un commit atómico con mensaje `T-0XX: descripción corta`.

## Reglas de arquitectura y código (no negociables)
- **Marca centralizada:** el nombre `OnZitas` se importa siempre desde `src/config/brand.ts`.
- **Capas (`src/`):** `config/` + `core/` (reglas puras del negocio) → `adapters/` (Supabase, Storage, WhatsApp, Clock) + `verticals/` (`barber/`, `demo_minimal/`) → `app/` (rutas Next.js, UI y acciones).
- **Aislamiento de `core/`:** `src/core/` **jamás** importa `next/*`, `@supabase/*`, `react` ni archivos de `adapters/` o `app/`. El reloj se inyecta siempre mediante la interfaz `Clock`.
- **Neutralidad de oficio:** prohibido escribir `"barber"`, `"barbero"`, `"barberia"` o `"barbería"` fuera de `src/verticals/barber/`. Usa términos neutros en inglés en código/BD (`business`, `professional`, `customer`, `service`, `appointment`, `queue_entry`, `session`) y lee los textos en español desde `copy.ts` de la vertical.
- **Verticales simples en v1:** todas las verticales usan el mismo esqueleto de pantallas y datos; solo cambian `manifest.ts`, `copy.ts` y `theme.ts`. Prohibido agregar campos polimórficos `extra` o `flow.ts` en la v1.
- **Sin equipos en v1:** en la v1 hay 1 profesional por negocio (`professionals.business_id` único). Equipos pasa a la versión de pago (v2). No crees tablas ni pantallas de `teams`.
- **Identificadores y acceso público:**
  - `id` numérico (`BIGINT`) es llave primaria y se usa en **todas** las llaves foráneas internas.
  - `uuid` solo se usa en URLs y respuestas públicas JSON (nunca expongas el `id` secuencial al público).
  - Un cliente sin cuenta solo ve o cancela su cita/turno mediante `/t/{token}` usando su `access_token` secreto (jamás validando únicamente el número de celular).
- **Base de datos y concurrencia:**
  - Dobles reservas bloqueadas en Postgres con `btree_gist` y restricción `EXCLUDE` sobre `appointments`.
  - Recordatorios y reactivación por una única vía: `pg_cron` cada 5 minutos invocando el endpoint interno protegido con `CRON_SECRET`.
  - Pruebas de migraciones y RLS ejecutadas contra **Supabase CLI local**.
- **Tipado y validación:** TypeScript estricto sin `any`; esquemas Zod en cada frontera (formularios, Server Actions y Route Handlers); sin lógica de negocio dentro de componentes React.
- **Dinero, fechas y teléfonos:** precios en pesos colombianos enteros (`COP`); fechas guardadas en UTC (`TIMESTAMPTZ`) y operadas/mostradas en `America/Bogota`; teléfonos en formato `E.164` (`+57...`).
- **Almacenamiento y pagos:** imágenes siempre detrás de la interfaz `FileStorage` en Supabase Storage (nunca Google Drive); los pagos solo se registran y los confirma exclusivamente el profesional (jamás integres pasarelas ni cobros).

## Alcance y toma de decisiones
- No inventes funciones fuera de `docs/SPEC.md`.
- Si surge una micro-decisión técnica no cubierta en `docs/SPEC.md` ni `docs/DECISIONES.md`, toma la opción más simple y regístrala con fecha en `docs/DECISIONES.md`.

## Seguridad
- Nunca hagas commit de `.env`, `.env.local` ni secretos reales.
- `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET` y tokens de Meta viven solo en servidor (`server-only`), nunca con prefijo `NEXT_PUBLIC_`.
- Toda tabla en `public` lleva RLS activo y su prueba automática en local.

## Git y ramas
- Una rama por fase: `fase-0-base`, `fase-1-perfil`, `fase-2-agenda`, `fase-3-cola`, `fase-4-atencion`, `fase-5-whatsapp`, `fase-6-entrega`. Al cerrar y revisar una fase se fusiona a `main`.
- Commits pequeños, uno por tarea: `T-014: landing pública con ISR` o `WIP(T-014): estructura base de landing`.
- Prohibido `git push --force` y prohibido dejar `main` rompiendo `pnpm verify`.

## Cuota por agotarse o cierre de sesión ("diff mocho")
Si notas que se acerca el límite de cuota o vas a cerrar sesión a mitad de una tarea:
1. Deja el árbol compilando sin errores de sintaxis.
2. Haz `git add -A` y commit `WIP(T-0XX): qué quedó listo y qué falta`.
3. Actualiza `docs/PROGRESS.md` detallando archivos tocados, qué falta exactamente y con qué comando probar. **Nunca dejes cambios sin commit.**

## Sub-agentes y skills
- Usa sub-agentes para: (a) revisión ciega independiente al cerrar una fase o en `T-041` (dándole solo `docs/SPEC.md` y el diff); (b) tareas paralelas sin archivos compartidos.
- Si el entorno dispone de buscador de skills (p. ej. `find-skills`), consúltalo para Next.js y Supabase al iniciar Fase 0; si corres en sandbox sin red externa, sigue adelante sin bloquearte.
- Playbooks operativos fijos: `docs/playbooks/verify.md`, `docs/playbooks/handoff.md` y `docs/playbooks/new-vertical.md`.

## Una tarea está terminada solo cuando
1. Cumple su criterio de aceptación (`AC`) en `docs/PLAN.md` y respeta `docs/SPEC.md`.
2. `pnpm verify` pasa completo en verde.
3. Su casilla está marcada en `docs/PLAN.md`, `docs/PROGRESS.md` está actualizado y el commit está creado.
