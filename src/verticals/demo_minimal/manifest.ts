import type { VerticalManifest } from '../types';

export const manifest: VerticalManifest = {
  key: 'demo_minimal',
  displayName: 'Estudio de bienestar',
  description: 'Agenda programada y lista de espera en tiempo real para especialistas.',
  defaultSessionTargetMin: 45,
  suggestedServices: [
    {
      name: 'Sesión integral',
      durationMin: 45,
      suggestedPriceCop: 45000,
    },
    {
      name: 'Valoración breve',
      durationMin: 20,
      suggestedPriceCop: 22000,
    },
  ],
};
