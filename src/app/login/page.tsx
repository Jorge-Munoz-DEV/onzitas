import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuthenticatedProfessionalUser } from '@/adapters/supabase/auth';
import { BRAND } from '@/config/brand';
import { sanitizeNextPath } from '@/core';
import { LoginForm } from './login-form';

interface LoginPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function mapCallbackError(errorCode: string | undefined): string | undefined {
  if (!errorCode) {
    return undefined;
  }
  return 'El enlace de acceso expiró o ya fue utilizado. Solicita uno nuevo.';
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(firstParam(params.next));
  const user = await getAuthenticatedProfessionalUser();

  if (user) {
    redirect(nextPath);
  }

  const callbackError = mapCallbackError(firstParam(params.error));

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col justify-between px-6 py-10">
      <header className="space-y-3">
        <Link
          href="/"
          className="inline-flex min-h-12 items-center text-sm font-medium text-ink-muted"
        >
          ← Volver al inicio
        </Link>
        <h1 className="text-3xl font-bold tracking-tight text-ink">
          <span>{BRAND.prefix}</span>
          <span className="text-accent">{BRAND.suffix}</span>
        </h1>
        <p className="text-base text-ink-muted">
          Entra a tu panel sin contraseña. Te enviaremos un enlace seguro a tu correo.
        </p>
      </header>

      <section className="my-auto rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h2 className="mb-4 text-lg font-semibold text-ink">Acceso para profesionales</h2>
        <LoginForm nextPath={nextPath} callbackError={callbackError} />
      </section>

      <footer className="text-center text-xs text-ink-muted">
        {BRAND.name} · Agenda y fila en tiempo real
      </footer>
    </main>
  );
}
