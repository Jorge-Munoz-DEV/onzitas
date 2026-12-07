import type { VerticalManifest } from '../types';

export const manifest: VerticalManifest = {
  key: 'barber',
  displayName: 'Barbería',
  description: 'Citas sin solapes y fila en vivo para barberos independientes.',
  defaultSessionTargetMin: 45,
  suggestedServices: [
    {
      name: 'Corte clásico',
      durationMin: 40,
      suggestedPriceCop: 25000,
    },
    {
      name: 'Barba y perfilado',
      durationMin: 25,
      suggestedPriceCop: 18000,
    },
    {
      name: 'Corte + barba',
      durationMin: 55,
      suggestedPriceCop: 38000,
    },
    {
      name: 'Cejas',
      durationMin: 10,
      suggestedPriceCop: 8000,
    },
  ],
};
