import { describe, expect, it } from 'vitest';
import { profileSubmissionSchema } from './schema';

const validProfile = {
  businessName: 'Estudio Luna',
  professionalName: 'Ana Luna',
  bio: 'Atención con cita previa.',
  address: 'Calle 10 # 5-20',
  latitude: '4.65',
  longitude: '-74.05',
  instagramHandle: '@estudio.luna',
  tiktokHandle: 'estudio_luna',
  avatarPath: null,
  galleryPaths: [],
  paymentMethods: [
    { code: 'cash', isActive: true },
    { code: 'nequi', isActive: true },
    { code: 'daviplata', isActive: false },
    { code: 'bancolombia', isActive: false },
    { code: 'bre_b', isActive: false },
  ],
};

describe('profile submission schema', () => {
  it('normalizes social handles and validates location and payment selections', () => {
    const parsed = profileSubmissionSchema.safeParse(validProfile);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.instagramHandle).toBe('estudio.luna');
      expect(parsed.data.latitude).toBe(4.65);
      expect(parsed.data.longitude).toBe(-74.05);
    }
  });

  it('rejects invalid coordinates, duplicate payment codes, and oversized galleries', () => {
    expect(profileSubmissionSchema.safeParse({ ...validProfile, latitude: '91' }).success).toBe(false);
    expect(profileSubmissionSchema.safeParse({
      ...validProfile,
      paymentMethods: [...validProfile.paymentMethods.slice(0, 4), { code: 'cash', isActive: false }],
    }).success).toBe(false);
    expect(profileSubmissionSchema.safeParse({
      ...validProfile,
      galleryPaths: Array.from({ length: 9 }, (_, index) => `gallery-${index}`),
    }).success).toBe(false);
  });
});
