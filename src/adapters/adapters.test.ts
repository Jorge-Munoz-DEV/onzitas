import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import {
  FakeClock,
  InMemoryFileStorage,
  PUBLIC_MEDIA_BUCKET,
  SimulatorMessageProvider,
  SupabaseFileStorage,
  SystemClock,
} from '@/adapters';
import {
  buildBusinessMediaPath,
  FileStorageError,
  isBusinessMediaPath,
  MAX_IMAGE_SIZE_BYTES,
} from '@/core';

const SAMPLE_BUSINESS_UUID = '11111111-2222-4333-8444-555555555555';
const TINY_PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

describe('Clock adapters', () => {
  it('SystemClock returns current Date instances close to real wall time', () => {
    const clock = new SystemClock();
    const before = Date.now();
    const now = clock.now();
    const after = Date.now();

    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(now.getTime()).toBeLessThanOrEqual(after);
  });

  it('FakeClock advances deterministically and returns defensive Date copies', () => {
    const clock = new FakeClock('2026-12-06T14:00:00.000Z');
    const firstRead = clock.now();
    firstRead.setFullYear(1999);

    expect(clock.now().toISOString()).toBe('2026-12-06T14:00:00.000Z');

    clock.advanceMinutes(45);
    expect(clock.now().toISOString()).toBe('2026-12-06T14:45:00.000Z');

    clock.advanceSeconds(30);
    expect(clock.now().toISOString()).toBe('2026-12-06T14:45:30.000Z');

    clock.set('2026-12-07T05:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-12-07T05:00:00.000Z');
  });
});

describe('FileStorage contracts and InMemoryFileStorage', () => {
  it('uploads valid JPEG, PNG, and WebP images up to 2 MB and deletes them', async () => {
    const storage = new InMemoryFileStorage('https://cdn.example.test/public-media');
    const objectPath = buildBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'avatar', 'profile.webp');

    const exactTwoMb = new Uint8Array(MAX_IMAGE_SIZE_BYTES);
    exactTwoMb[0] = 1;

    const uploaded = await storage.uploadImage({
      path: objectPath,
      data: exactTwoMb,
      contentType: 'IMAGE/WEBP',
    });

    expect(uploaded).toEqual({
      path: `${SAMPLE_BUSINESS_UUID}/avatar/profile.webp`,
      publicUrl: `https://cdn.example.test/public-media/${SAMPLE_BUSINESS_UUID}/avatar/profile.webp`,
      sizeBytes: MAX_IMAGE_SIZE_BYTES,
      contentType: 'image/webp',
    });
    expect(storage.hasObject(objectPath)).toBe(true);

    await storage.deleteObject(objectPath);
    expect(storage.hasObject(objectPath)).toBe(false);
  });

  it('rejects files larger than 2 MB, empty files, unsupported MIME types, and unsafe paths', async () => {
    const storage = new InMemoryFileStorage();
    const validPath = buildBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'services', 'item.png');

    await expect(
      storage.uploadImage({
        path: validPath,
        data: new Uint8Array(MAX_IMAGE_SIZE_BYTES + 1),
        contentType: 'image/png',
      }),
    ).rejects.toMatchObject({
      name: 'FileStorageError',
      code: 'FILE_TOO_LARGE',
    });

    await expect(
      storage.uploadImage({
        path: validPath,
        data: new Uint8Array(0),
        contentType: 'image/jpeg',
      }),
    ).rejects.toMatchObject({
      code: 'EMPTY_FILE',
    });

    await expect(
      storage.uploadImage({
        path: validPath,
        data: TINY_PNG,
        contentType: 'image/svg+xml',
      }),
    ).rejects.toMatchObject({
      code: 'UNSUPPORTED_MIME_TYPE',
    });

    await expect(
      storage.uploadImage({
        path: '../secret/escape.png',
        data: TINY_PNG,
        contentType: 'image/png',
      }),
    ).rejects.toBeInstanceOf(FileStorageError);
  });

  it('accepts only exact business media paths and blocks traversal segments', () => {
    const avatar = buildBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'avatar', 'profile.webp');

    expect(isBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'avatar', avatar)).toBe(true);
    expect(isBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'gallery', avatar)).toBe(false);
    expect(isBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'avatar', `${SAMPLE_BUSINESS_UUID}/gallery/profile.webp`)).toBe(false);
    expect(isBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'avatar', `${SAMPLE_BUSINESS_UUID}/avatar/..`)).toBe(false);
    expect(isBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'avatar', `${SAMPLE_BUSINESS_UUID}/avatar/.`)).toBe(false);
    expect(isBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'avatar', `${SAMPLE_BUSINESS_UUID}/avatar/nested/profile.webp`)).toBe(false);
    expect(isBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'avatar', `${SAMPLE_BUSINESS_UUID}/avatar//profile.webp`)).toBe(false);
    expect(isBusinessMediaPath('otro-negocio', 'avatar', avatar)).toBe(false);
  });

  it('SupabaseFileStorage delegates to Supabase Storage bucket after validation', async () => {
    const calls: string[] = [];
    const stubClient = {
      storage: {
        from(bucket: string) {
          expect(bucket).toBe(PUBLIC_MEDIA_BUCKET);
          return {
            async upload(path: string) {
              calls.push(`upload:${path}`);
              return { data: { path }, error: null };
            },
            async remove(paths: string[]) {
              calls.push(`remove:${paths.join(',')}`);
              return { data: [], error: null };
            },
            getPublicUrl(path: string) {
              return {
                data: {
                  publicUrl: `http://127.0.0.1:55321/storage/v1/object/public/${bucket}/${path}`,
                },
              };
            },
          };
        },
      },
    } as unknown as SupabaseClient;

    const storage = new SupabaseFileStorage({ supabase: stubClient });
    const path = buildBusinessMediaPath(SAMPLE_BUSINESS_UUID, 'gallery', 'photo-1.jpg');

    const result = await storage.uploadImage({
      path,
      data: TINY_PNG,
      contentType: 'image/jpeg',
    });

    expect(result.publicUrl).toContain(`${PUBLIC_MEDIA_BUCKET}/${path}`);
    await storage.deleteObject(path);
    expect(calls).toEqual([`upload:${path}`, `remove:${path}`]);
  });
});

describe('SimulatorMessageProvider', () => {
  it('records simulated messages deterministically with FakeClock and deduplicates by dedupeKey', async () => {
    const clock = new FakeClock('2026-12-06T15:30:00.000Z');
    const provider = new SimulatorMessageProvider({ clock });

    const first = await provider.send({
      businessId: 10,
      customerId: 25,
      recipientPhoneE164: '+573001112233',
      templateKey: 'booking_confirmation',
      renderedBody: 'Tu cita quedó confirmada. Responde BAJA para no recibir más mensajes.',
      dedupeKey: 'booking:1001',
      billingMonth: '2026-12',
    });

    expect(first).toEqual({
      provider: 'simulator',
      status: 'simulated',
      sentAt: new Date('2026-12-06T15:30:00.000Z'),
      deduplicated: false,
      externalMessageId: 'sim:booking:1001',
    });

    clock.advanceMinutes(5);

    const duplicate = await provider.send({
      businessId: 10,
      customerId: 25,
      recipientPhoneE164: '+573001112233',
      templateKey: 'booking_confirmation',
      renderedBody: 'Tu cita quedó confirmada. Responde BAJA para no recibir más mensajes.',
      dedupeKey: 'booking:1001',
      billingMonth: '2026-12',
    });

    expect(duplicate.deduplicated).toBe(true);
    expect(duplicate.sentAt?.toISOString()).toBe('2026-12-06T15:30:00.000Z');
    expect(provider.getDispatchedMessages()).toHaveLength(1);
  });

  it('rejects non-E.164 phone numbers and invalid billing months', async () => {
    const provider = new SimulatorMessageProvider({
      clock: new FakeClock('2026-12-06T15:30:00.000Z'),
    });

    await expect(
      provider.send({
        businessId: 1,
        customerId: 1,
        recipientPhoneE164: '3001112233',
        templateKey: 'receipt_summary',
        renderedBody: 'Resumen de atención. Responde BAJA para no recibir más mensajes.',
        dedupeKey: 'receipt:1',
        billingMonth: '2026-12',
      }),
    ).rejects.toThrow(/E\.164/);

    await expect(
      provider.send({
        businessId: 1,
        customerId: 1,
        recipientPhoneE164: '+573001112233',
        templateKey: 'receipt_summary',
        renderedBody: 'Resumen de atención. Responde BAJA para no recibir más mensajes.',
        dedupeKey: 'receipt:1',
        billingMonth: '2026-13',
      }),
    ).rejects.toThrow(/YYYY-MM/);
  });
});
