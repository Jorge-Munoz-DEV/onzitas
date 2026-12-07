import { signOutAction } from '@/app/auth/actions';

interface SignOutButtonProps {
  readonly label?: string;
}

export function SignOutButton({ label = 'Cerrar sesión' }: SignOutButtonProps) {
  return (
    <form action={signOutAction}>
      <button
        type="submit"
        className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface-muted px-5 py-3 text-sm font-semibold text-ink ring-1 ring-border/30 transition-colors hover:bg-surface"
      >
        {label}
      </button>
    </form>
  );
}
