'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { SupabaseFileStorage } from '@/adapters/storage/supabase-file-storage';
import { createSupabaseBrowserClient } from '@/adapters/supabase/browser';
import { compressImageForUpload } from '@/app/_lib/compress-image';
import { buildBusinessMediaPath } from '@/core';
import type { VerticalServicesCopy } from '@/verticals';
import {
  reorderServicesAction,
  saveServiceAction,
  toggleServiceActiveAction,
} from './actions';

export interface ManagedServiceItem {
  readonly uuid: string;
  readonly name: string;
  readonly priceCop: number;
  readonly durationMin: number;
  readonly photoPath: string | null;
  readonly photoUrl: string | null;
  readonly isActive: boolean;
  readonly sortOrder: number;
}

interface ServicesManagerProps {
  readonly businessUuid: string;
  readonly copy: VerticalServicesCopy;
  readonly initialServices: readonly ManagedServiceItem[];
}

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});

export function ServicesManager({
  businessUuid,
  copy,
  initialServices,
}: ServicesManagerProps) {
  const router = useRouter();
  const [services, setServices] = useState<ManagedServiceItem[]>([...initialServices]);
  const [editorMode, setEditorMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingUuid, setEditingUuid] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [priceCop, setPriceCop] = useState('25000');
  const [durationMin, setDurationMin] = useState('40');
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);

  const [feedback, setFeedback] = useState<
    'idle' | 'saving' | 'saved' | 'cleanup_warning' | 'upload_error' | 'error'
  >('idle');
  const [busyServiceUuid, setBusyServiceUuid] = useState<string | null>(null);

  useEffect(() => {
    setServices([...initialServices]);
  }, [initialServices]);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photoFile]);

  function openCreateEditor() {
    setEditorMode('create');
    setEditingUuid(null);
    setName('');
    setPriceCop('25000');
    setDurationMin('40');
    setPhotoPath(null);
    setPhotoUrl(null);
    setPhotoFile(null);
    setIsActive(true);
    setFeedback('idle');
  }

  function openEditEditor(service: ManagedServiceItem) {
    setEditorMode('edit');
    setEditingUuid(service.uuid);
    setName(service.name);
    setPriceCop(String(service.priceCop));
    setDurationMin(String(service.durationMin));
    setPhotoPath(service.photoPath);
    setPhotoUrl(service.photoUrl);
    setPhotoFile(null);
    setIsActive(service.isActive);
    setFeedback('idle');
  }

  function closeEditor() {
    setEditorMode('closed');
    setEditingUuid(null);
    setPhotoFile(null);
  }

  async function handleSaveService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback('saving');

    let nextPhotoPath = photoPath;
    let newlyUploadedPath: string | null = null;
    const supabase = createSupabaseBrowserClient();

    try {
      if (photoFile) {
        if (!supabase) {
          setFeedback('error');
          return;
        }
        const storage = new SupabaseFileStorage({ supabase });
        const compressed = await compressImageForUpload(photoFile);
        const uploadedPath = buildBusinessMediaPath(businessUuid, 'services', compressed.name);
        await storage.uploadImage({
          path: uploadedPath,
          data: new Uint8Array(await compressed.arrayBuffer()),
          contentType: compressed.type,
        });
        newlyUploadedPath = uploadedPath;
        nextPhotoPath = uploadedPath;
      }

      const formData = new FormData();
      formData.set('serviceUuid', editingUuid ?? '');
      formData.set('name', name);
      formData.set('priceCop', priceCop);
      formData.set('durationMin', durationMin);
      formData.set('photoPath', nextPhotoPath ?? '');
      formData.set('isActive', String(isActive));

      const result = await saveServiceAction(formData);
      if (result.status === 'error') {
        if (newlyUploadedPath && supabase) {
          const storage = new SupabaseFileStorage({ supabase });
          try {
            await storage.deleteObject(newlyUploadedPath);
          } catch {
            // Preserve previous saved state on failure.
          }
        }
        setFeedback('error');
        return;
      }

      setFeedback(result.status === 'saved_cleanup_warning' ? 'cleanup_warning' : 'saved');
      closeEditor();
      router.refresh();
    } catch {
      if (newlyUploadedPath && supabase) {
        const storage = new SupabaseFileStorage({ supabase });
        try {
          await storage.deleteObject(newlyUploadedPath);
        } catch {
          // Surface upload error cleanly.
        }
      }
      setFeedback('upload_error');
    }
  }

  async function handleToggleActive(service: ManagedServiceItem) {
    const nextActive = !service.isActive;
    setBusyServiceUuid(service.uuid);
    setFeedback('idle');

    const previous = services;
    setServices((current) =>
      current.map((item) => (item.uuid === service.uuid ? { ...item, isActive: nextActive } : item)),
    );

    const result = await toggleServiceActiveAction({
      serviceUuid: service.uuid,
      isActive: nextActive,
    });
    setBusyServiceUuid(null);

    if (result.status === 'error') {
      setServices(previous);
      setFeedback('error');
      return;
    }

    setFeedback('saved');
    router.refresh();
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= services.length) {
      return;
    }
    const currentItem = services[index];
    const swapItem = services[targetIndex];
    if (!currentItem || !swapItem) {
      return;
    }

    const reordered = [...services];
    reordered[index] = swapItem;
    reordered[targetIndex] = currentItem;

    const previous = services;
    setServices(reordered);
    setBusyServiceUuid(currentItem.uuid);
    setFeedback('idle');

    const result = await reorderServicesAction({
      orderedServiceUuids: reordered.map((item) => item.uuid),
    });
    setBusyServiceUuid(null);

    if (result.status === 'error') {
      setServices(previous);
      setFeedback('error');
      return;
    }

    setFeedback('saved');
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={openCreateEditor}
          className="inline-flex min-h-12 items-center justify-center rounded-pill bg-accent px-5 py-3 text-sm font-semibold text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          + {copy.newServiceAction}
        </button>
      </div>

      {feedback !== 'idle' ? (
        <p
          aria-live="polite"
          role={feedback === 'error' || feedback === 'upload_error' ? 'alert' : 'status'}
          className={`rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback === 'error' || feedback === 'upload_error'
              ? 'bg-status-late text-status-late-ink'
              : 'bg-status-done text-status-done-ink'
          }`}
        >
          {feedback === 'saving'
            ? copy.savingLabel
            : feedback === 'saved'
              ? copy.savedMessage
              : feedback === 'cleanup_warning'
                ? copy.cleanupWarning
                : feedback === 'upload_error'
                  ? copy.uploadError
                  : copy.invalidData}
        </p>
      ) : null}

      {editorMode !== 'closed' ? (
        <form
          onSubmit={handleSaveService}
          aria-labelledby="service-editor-title"
          className="space-y-4 rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="service-editor-title" className="text-lg font-bold text-ink">
              {editorMode === 'create' ? copy.formCreateTitle : copy.formEditTitle}
            </h2>
            <button
              type="button"
              onClick={closeEditor}
              className="inline-flex min-h-12 items-center justify-center rounded-pill border border-border px-4 text-sm font-semibold text-ink"
            >
              {copy.cancelAction}
            </button>
          </div>

          <label className="block text-sm font-semibold text-ink">
            {copy.nameLabel}
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-semibold text-ink">
              {copy.priceCopLabel}
              <input
                type="number"
                inputMode="numeric"
                required
                min={0}
                max={100000000}
                step={1}
                value={priceCop}
                onChange={(event) => setPriceCop(event.currentTarget.value)}
                className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-3 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </label>

            <label className="block text-sm font-semibold text-ink">
              {copy.durationMinLabel}
              <input
                type="number"
                inputMode="numeric"
                required
                min={5}
                max={480}
                step={1}
                value={durationMin}
                onChange={(event) => setDurationMin(event.currentTarget.value)}
                className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-3 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </label>
          </div>

          <label className="block text-sm font-semibold text-ink">
            {copy.photoLabel}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                setPhotoFile(event.currentTarget.files?.[0] ?? null);
                setFeedback('idle');
              }}
              className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-3 py-2 text-sm file:mr-3 file:min-h-10 file:rounded-xl file:border-0 file:bg-primary file:px-3 file:font-semibold file:text-primary-foreground"
            />
          </label>

          {photoPreviewUrl || photoUrl ? (
            <div className="flex items-center gap-3">
              <Image
                alt={`${copy.photoAlt}: ${name || copy.nameLabel}`}
                src={photoPreviewUrl ?? photoUrl ?? ''}
                width={88}
                height={88}
                unoptimized
                className="h-[88px] w-[88px] rounded-2xl object-cover"
              />
              <button
                type="button"
                onClick={() => {
                  setPhotoFile(null);
                  setPhotoPath(null);
                  setPhotoUrl(null);
                }}
                className="inline-flex min-h-12 items-center justify-center rounded-pill border border-border px-4 text-xs font-semibold text-ink"
              >
                {copy.removePhotoAction}
              </button>
            </div>
          ) : null}

          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-canvas px-4 py-2 text-sm font-medium text-ink ring-1 ring-border/25">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.currentTarget.checked)}
              className="h-5 w-5 accent-accent"
            />
            <span>{copy.activeSwitchLabel}</span>
          </label>

          <button
            type="submit"
            disabled={feedback === 'saving'}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-base font-semibold text-primary-foreground disabled:opacity-60"
          >
            {feedback === 'saving'
              ? copy.savingLabel
              : editorMode === 'create'
                ? copy.saveCreateAction
                : copy.saveEditAction}
          </button>
        </form>
      ) : null}

      {services.length === 0 ? (
        <section className="rounded-card bg-surface p-6 text-center ring-1 ring-border/25">
          <h2 className="text-lg font-bold text-ink">{copy.emptyTitle}</h2>
          <p className="mt-1 text-sm text-ink-muted">{copy.emptyHint}</p>
          <button
            type="button"
            onClick={openCreateEditor}
            className="mt-4 inline-flex min-h-12 items-center justify-center rounded-pill bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
          >
            {copy.newServiceAction}
          </button>
        </section>
      ) : (
        <ul className="space-y-3" aria-label={copy.listAriaLabel}>
          {services.map((service, index) => {
            const isBusy = busyServiceUuid === service.uuid;
            return (
              <li
                key={service.uuid}
                className="rounded-card bg-surface p-5 ring-1 ring-border/25"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {service.photoUrl ? (
                      <Image
                        alt={`${copy.photoAlt}: ${service.name}`}
                        src={service.photoUrl}
                        width={64}
                        height={64}
                        unoptimized
                        className="h-16 w-16 shrink-0 rounded-2xl object-cover"
                      />
                    ) : null}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-ink">{service.name}</h2>
                        <span
                          className={`inline-flex rounded-pill px-2.5 py-0.5 text-xs font-bold ${
                            service.isActive
                              ? 'bg-status-done text-status-done-ink'
                              : 'bg-surface-muted text-ink-muted'
                          }`}
                        >
                          {service.isActive ? copy.activeBadge : copy.inactiveBadge}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-ink-muted">
                        {copFormatter.format(service.priceCop)} · {service.durationMin} min
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleActive(service)}
                    aria-label={`${service.isActive ? copy.deactivateAction : copy.activateAction} ${service.name}`}
                    className={`inline-flex min-h-12 items-center justify-center rounded-pill px-4 py-2 text-xs font-semibold ${
                      service.isActive
                        ? 'bg-surface-muted text-ink ring-1 ring-border/25'
                        : 'bg-primary text-primary-foreground'
                    }`}
                  >
                    {service.isActive ? copy.deactivateAction : copy.activateAction}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => openEditEditor(service)}
                    aria-label={`${copy.editAction} ${service.name}`}
                    className="inline-flex min-h-12 items-center justify-center rounded-pill border border-border px-4 py-2 text-xs font-semibold text-ink"
                  >
                    {copy.editAction}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || index === 0}
                    onClick={() => void handleMove(index, -1)}
                    aria-label={`${copy.moveUpAction} ${service.name}`}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-pill border border-border px-3 py-2 text-xs font-bold text-ink disabled:opacity-40"
                  >
                    ↑ {copy.moveUpAction}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || index === services.length - 1}
                    onClick={() => void handleMove(index, 1)}
                    aria-label={`${copy.moveDownAction} ${service.name}`}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-pill border border-border px-3 py-2 text-xs font-bold text-ink disabled:opacity-40"
                  >
                    ↓ {copy.moveDownAction}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
