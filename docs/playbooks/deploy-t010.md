# Playbook: Conexión y despliegue remoto (`T-010`)

Guía paso a paso para vincular **OnZitas** con un proyecto remoto de **Supabase** y un despliegue en **Vercel**.

## 1. Variables que debe entregar o configurar el dueño

Configura estas variables en **Vercel → Project Settings → Environment Variables** (para *Production* y *Preview*):

| Variable | Alcance | Descripción |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Público | URL final HTTPS en Vercel (ej. `https://onzitas.vercel.app` o `https://onzitas.co`) |
| `NEXT_PUBLIC_SUPABASE_URL` | Público | Project URL del proyecto remoto de Supabase (`https://<project-ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Público | Clave publishable del proyecto remoto; `NEXT_PUBLIC_SUPABASE_ANON_KEY` sigue admitida como alternativa heredada |
| `SUPABASE_SERVICE_ROLE_KEY` | **Solo servidor** | Clave `service_role` de Supabase (**jamás** con prefijo `NEXT_PUBLIC_`) |
| `CRON_SECRET` | **Solo servidor** | Cadena aleatoria de al menos 32 caracteres (`openssl rand -hex 32`) |
| `MESSAGE_PROVIDER` | **Solo servidor** | `simulator` en el arranque del MVP (`whatsapp_cloud` se activa en `T-037`) |

Para validar un conjunto de variables antes de desplegar:

```bash
pnpm run env:check
```

## 2. Preparar el proyecto remoto en Supabase

1. Crea un proyecto nuevo en Supabase (región recomendada para Colombia: `us-east-1`).
2. Obtén el `PROJECT_REF` (visible en la URL del dashboard) y la contraseña de base de datos.
3. Vincula y empuja las migraciones deterministas de `supabase/migrations/`:

```bash
SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase link --project-ref <PROJECT_REF>
SUPABASE_TELEMETRY_DISABLED=1 pnpm dlx supabase db push --remote
```

4. En **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL:** `https://<tu-dominio-vercel>` (nunca `http://localhost:3000` en producción).
   - **Redirect URLs:** agrega `https://<tu-dominio-vercel>`, `https://<tu-dominio-vercel>/auth/callback**` y `https://*-<tu-equipo>.vercel.app/auth/callback**` (si usas URLs de preview).
   - Si el correo de acceso llega a `http://localhost:3000/...`, estas dos listas están mal: Supabase descarta el `emailRedirectTo` de la app y usa su `Site URL` por defecto.

## 3. Desplegar en Vercel y verificar conexión

1. Importa el repositorio en Vercel o vincula desde CLI (`pnpm dlx vercel link`).
2. Carga las 6 variables de la tabla anterior y despliega (`pnpm dlx vercel --prod` o push a la rama conectada).
3. Comprueba salud y conexión en vivo con Supabase remoto:

```bash
curl -sS https://<tu-dominio-vercel>/api/health
```

Debe responder HTTP `200` con:

```json
{
  "ok": true,
  "brand": "OnZitas",
  "messageProvider": "simulator",
  "supabaseConfigured": true,
  "supabaseConnected": true
}
```

4. Abre `https://<tu-dominio-vercel>/login`, solicita un enlace mágico a tu correo y verifica el ingreso a `/hoy` y el botón **Cerrar sesión**.
