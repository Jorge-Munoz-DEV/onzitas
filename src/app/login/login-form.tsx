'use client';

import { useActionState } from 'react';
import { requestMagicLinkAction } from './actions';
import { INITIAL_MAGIC_LINK_STATE } from './schema';

interface LoginFormProps {
  readonly nextPath: string;
  readonly callbackError?: string | undefined;
}

export function LoginForm({ nextPath, callbackError }: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(
    requestMagicLinkAction,
    INITIAL_MAGIC_LINK_STATE,
  );

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="next" value={nextPath} />

      <div>
        <label htmlFor="email" className="block text-sm font-medium text-ink">
          Correo electrónico
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          placeholder="tu@correo.com"
          className="mt-2 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/40 placeholder:text-ink-muted/70"
        />
      </div>

      {callbackError ? (
        <p
          role="alert"
          className="rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink"
        >
          {callbackError}
        </p>
      ) : null}

      {state.status === 'error' && state.message ? (
        <p
          role="alert"
          className="rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink"
        >
          {state.message}
        </p>
      ) : null}

      {state.status === 'sent' && state.message ? (
        <p
          role="status"
          className="rounded-2xl bg-status-done px-4 py-3 text-sm font-medium text-status-done-ink"
        >
          {state.message}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isPending}
        className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-base font-semibold text-primary-foreground transition-opacity disabled:opacity-60"
      >
        {isPending ? 'Enviando enlace…' : 'Enviar enlace de acceso'}
      </button>
    </form>
  );
}
