import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--color-canvas)',
        surface: 'var(--color-surface)',
        'surface-muted': 'var(--color-surface-muted)',
        ink: 'var(--color-ink)',
        'ink-muted': 'var(--color-ink-muted)',
        primary: {
          DEFAULT: 'var(--color-primary)',
          foreground: 'var(--color-primary-foreground)',
        },
        accent: {
          DEFAULT: 'var(--color-accent)',
          foreground: 'var(--color-accent-foreground)',
          soft: 'var(--color-accent-soft)',
        },
        border: 'var(--color-border)',
        status: {
          waiting: 'var(--color-status-waiting)',
          'waiting-ink': 'var(--color-status-waiting-ink)',
          active: 'var(--color-status-active)',
          'active-ink': 'var(--color-status-active-ink)',
          done: 'var(--color-status-done)',
          'done-ink': 'var(--color-status-done-ink)',
          late: 'var(--color-status-late)',
          'late-ink': 'var(--color-status-late-ink)',
        },
      },
      borderRadius: {
        card: 'var(--radius-card)',
        pill: '9999px',
      },
    },
  },
  plugins: [],
};

export default config;
