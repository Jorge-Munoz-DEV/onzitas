'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { compressImageForUpload } from '@/app/_lib/compress-image';
import { buildBusinessMediaPath } from '@/core';
import { SupabaseFileStorage } from '@/adapters/storage/supabase-file-storage';
import { createSupabaseBrowserClient } from '@/adapters/supabase/browser';
import type { VerticalProfileCopy } from '@/verticals/types';
import { saveProfileAction } from './actions';

interface BusinessProfile {
  readonly uuid: string;
  readonly businessUuid: string;
  readonly name: string;
  readonly slug: string;
  readonly address: string | null;
  readonly lat: number | null;
  readonly lng: number | null;
  readonly instagram_handle: string | null;
  readonly tiktok_handle: string | null;
}

interface ProfileImage {
  readonly path: string;
  readonly url: string;
}

interface InitialProfessionalProfile {
  readonly professionalName: string;
  readonly bio: string;
  readonly avatarPath: string | null;
  readonly avatarUrl: string | null;
  readonly gallery: readonly ProfileImage[];
}

interface PaymentMethodSetting {
  readonly code: 'cash' | 'nequi' | 'daviplata' | 'bancolombia' | 'bre_b';
  readonly label: string;
  readonly isActive: boolean;
}

interface ProfileEditorProps {
  readonly appUrl: string;
  readonly business: BusinessProfile;
  readonly copy: VerticalProfileCopy;
  readonly initialProfile: InitialProfessionalProfile;
  readonly paymentMethods: readonly PaymentMethodSetting[];
}

const MAX_GALLERY_IMAGES = 8;

export function ProfileEditor({ appUrl, business, copy, initialProfile, paymentMethods }: ProfileEditorProps) {
  const router = useRouter();
  const [businessName, setBusinessName] = useState(business.name);
  const [professionalName, setProfessionalName] = useState(initialProfile.professionalName);
  const [bio, setBio] = useState(initialProfile.bio);
  const [address, setAddress] = useState(business.address ?? '');
  const [latitude, setLatitude] = useState(business.lat?.toString() ?? '');
  const [longitude, setLongitude] = useState(business.lng?.toString() ?? '');
  const [instagramHandle, setInstagramHandle] = useState(business.instagram_handle ?? '');
  const [tiktokHandle, setTiktokHandle] = useState(business.tiktok_handle ?? '');
  const [avatarPath, setAvatarPath] = useState(initialProfile.avatarPath);
  const [avatarUrl, setAvatarUrl] = useState(initialProfile.avatarUrl);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [gallery, setGallery] = useState<ProfileImage[]>([...initialProfile.gallery]);
  const [galleryFiles, setGalleryFiles] = useState<File[]>([]);
  const [methods, setMethods] = useState<PaymentMethodSetting[]>([...paymentMethods]);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'cleanup_warning' | 'error' | 'upload_error'>('idle');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [qrOpen, setQrOpen] = useState(false);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const qrDialogRef = useRef<HTMLElement | null>(null);
  const qrCloseRef = useRef<HTMLButtonElement | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const galleryPreviews = useMemo(() => galleryFiles.map((file) => URL.createObjectURL(file)), [galleryFiles]);
  const publicUrl = `${new URL(appUrl).origin}/${business.slug}`;
  const queueUrl = `${publicUrl}/cola?origin=qr`;

  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreview(null);
      return;
    }
    const objectUrl = URL.createObjectURL(avatarFile);
    setAvatarPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [avatarFile]);

  useEffect(() => () => galleryPreviews.forEach((url) => URL.revokeObjectURL(url)), [galleryPreviews]);

  useEffect(() => {
    if (!qrOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    qrCloseRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setQrOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;

      const focusables = Array.from(
        qrDialogRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [],
      );
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [qrOpen]);

  useEffect(() => {
    if (!qrOpen) return;
    let active = true;
    void QRCode.toDataURL(queueUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 512,
      color: { dark: '#111111', light: '#FFFFFF' },
    }).then((url) => {
      if (active) setQrImage(url);
    }).catch(() => {
      if (active) setQrImage(null);
    });
    return () => { active = false; };
  }, [queueUrl, qrOpen]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setSaveState('saving');
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setSaveState('error');
      return;
    }
    const storage = new SupabaseFileStorage({ supabase });
    const newlyUploadedPaths: string[] = [];
    let nextAvatarPath = avatarPath;
    const nextGallery = [...gallery];

    try {
      if (avatarFile) {
        const compressed = await compressImageForUpload(avatarFile);
        const path = buildBusinessMediaPath(business.businessUuid, 'avatar', compressed.name);
        await storage.uploadImage({ path, data: new Uint8Array(await compressed.arrayBuffer()), contentType: compressed.type });
        newlyUploadedPaths.push(path);
        nextAvatarPath = path;
      }
      for (const file of galleryFiles) {
        const compressed = await compressImageForUpload(file);
        const path = buildBusinessMediaPath(business.businessUuid, 'gallery', compressed.name);
        const uploaded = await storage.uploadImage({ path, data: new Uint8Array(await compressed.arrayBuffer()), contentType: compressed.type });
        newlyUploadedPaths.push(path);
        nextGallery.push({ path, url: uploaded.publicUrl });
      }

      formData.set('avatarPath', nextAvatarPath ?? '');
      formData.set('galleryPaths', JSON.stringify(nextGallery.map((image) => image.path)));
      formData.set('paymentMethods', JSON.stringify(methods.map(({ code, isActive }) => ({ code, isActive }))));
      const result = await saveProfileAction(formData);
      if (result.status === 'error') {
        await Promise.all(newlyUploadedPaths.map(async (path) => {
          try { await storage.deleteObject(path); } catch { /* Leave the saved profile unchanged. */ }
        }));
        setSaveState('error');
        return;
      }

      setAvatarPath(nextAvatarPath);
      if (avatarFile && nextAvatarPath) setAvatarUrl(storage.getPublicUrl(nextAvatarPath));
      setGallery(nextGallery);
      setAvatarFile(null);
      setGalleryFiles([]);
      setSaveState(result.status === 'saved_cleanup_warning' ? 'cleanup_warning' : 'saved');
      router.refresh();
    } catch {
      await Promise.all(newlyUploadedPaths.map(async (path) => {
        try { await storage.deleteObject(path); } catch { /* Surface the original upload/save error. */ }
      }));
      setSaveState('upload_error');
    }
  }

  async function copyPublicLink() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopyState('copied');
    } catch {
      setCopyState('error');
    }
  }

  function addGalleryFiles(files: FileList | null) {
    if (!files?.length) return;
    const selected = Array.from(files);
    if (gallery.length + galleryFiles.length + selected.length > MAX_GALLERY_IMAGES) {
      setSaveState('upload_error');
      return;
    }
    setGalleryFiles((current) => [...current, ...selected]);
    setSaveState('idle');
  }

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <section className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6" aria-labelledby="profile-details-title">
        <h2 id="profile-details-title" className="text-lg font-bold text-ink">{copy.publicDetailsTitle}</h2>
        <div className="mt-4 grid gap-4">
          <label className="block text-sm font-semibold text-ink">
            {copy.businessNameLabel}
            <input autoComplete="organization" className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-accent" maxLength={80} minLength={2} onChange={(event) => setBusinessName(event.currentTarget.value)} required value={businessName} />
          </label>
          <label className="block text-sm font-semibold text-ink">
            {copy.professionalNameLabel}
            <input autoComplete="name" className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-accent" maxLength={80} minLength={2} onChange={(event) => setProfessionalName(event.currentTarget.value)} required value={professionalName} />
          </label>
          <label className="block text-sm font-semibold text-ink">
            {copy.bioLabel}
            <textarea className="mt-2 min-h-28 w-full rounded-2xl border border-border bg-surface px-4 py-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-accent" maxLength={500} onChange={(event) => setBio(event.currentTarget.value)} value={bio} />
          </label>
          <label className="block text-sm font-semibold text-ink">
            {copy.addressLabel}
            <input autoComplete="street-address" className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-accent" maxLength={200} onChange={(event) => setAddress(event.currentTarget.value)} value={address} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-semibold text-ink">
              {copy.latitudeLabel}
              <input className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-accent" inputMode="decimal" max="90" min="-90" onChange={(event) => setLatitude(event.currentTarget.value)} step="any" type="number" value={latitude} />
            </label>
            <label className="block text-sm font-semibold text-ink">
              {copy.longitudeLabel}
              <input className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-accent" inputMode="decimal" max="180" min="-180" onChange={(event) => setLongitude(event.currentTarget.value)} step="any" type="number" value={longitude} />
            </label>
          </div>
          <label className="block text-sm font-semibold text-ink">
            {copy.instagramLabel}
            <span className="mt-2 flex min-h-12 items-center rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink-muted">@<input autoCapitalize="none" autoComplete="off" className="min-h-12 min-w-0 flex-1 bg-transparent pl-1 text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent" maxLength={30} onChange={(event) => setInstagramHandle(event.currentTarget.value.replace(/^@/, ''))} value={instagramHandle} /></span>
          </label>
          <label className="block text-sm font-semibold text-ink">
            {copy.tiktokLabel}
            <span className="mt-2 flex min-h-12 items-center rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink-muted">@<input autoCapitalize="none" autoComplete="off" className="min-h-12 min-w-0 flex-1 bg-transparent pl-1 text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent" maxLength={24} onChange={(event) => setTiktokHandle(event.currentTarget.value.replace(/^@/, ''))} value={tiktokHandle} /></span>
          </label>
        </div>
      </section>

      <section className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6" aria-labelledby="profile-images-title">
        <h2 id="profile-images-title" className="text-lg font-bold text-ink">{copy.imagesSectionTitle}</h2>
        <p className="mt-1 text-sm leading-6 text-ink-muted">{copy.galleryHint}</p>
        <div className="mt-4 grid gap-4">
          <label className="block text-sm font-semibold text-ink">
            {copy.avatarLabel}
            <input accept="image/jpeg,image/png,image/webp" className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-3 py-2 text-sm file:mr-3 file:min-h-10 file:rounded-xl file:border-0 file:bg-primary file:px-3 file:font-semibold file:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onChange={(event) => { setAvatarFile(event.currentTarget.files?.[0] ?? null); setSaveState('idle'); }} type="file" />
          </label>
          {(avatarPreview || avatarUrl) && (
            <Image alt={`${copy.imageAlt}: ${professionalName}`} className="h-28 w-28 rounded-2xl object-cover" height={112} src={avatarPreview ?? avatarUrl ?? ''} unoptimized width={112} />
          )}
          <label className="block text-sm font-semibold text-ink">
            {copy.addImagesAction}
            <input accept="image/jpeg,image/png,image/webp" className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-3 py-2 text-sm file:mr-3 file:min-h-10 file:rounded-xl file:border-0 file:bg-primary file:px-3 file:font-semibold file:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" multiple onChange={(event) => { addGalleryFiles(event.currentTarget.files); event.currentTarget.value = ''; }} type="file" />
          </label>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {gallery.map((image, index) => (
              <figure className="relative" key={image.path}>
                <Image alt={`${copy.imageAlt} ${index + 1}`} className="aspect-square w-full rounded-2xl object-cover" height={180} src={image.url} unoptimized width={180} />
                <button aria-label={`${copy.removeImageAction} ${index + 1}`} className="mt-2 min-h-12 w-full rounded-xl border border-border px-3 text-xs font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setGallery((current) => current.filter((item) => item.path !== image.path))} type="button">{copy.removeImageAction}</button>
              </figure>
            ))}
            {galleryPreviews.map((url, index) => (
              <figure className="relative" key={`${galleryFiles[index]?.name ?? 'image'}-${index}`}>
                <Image alt={`${copy.imageAlt} ${gallery.length + index + 1}`} className="aspect-square w-full rounded-2xl object-cover" height={180} src={url} unoptimized width={180} />
                <button aria-label={`${copy.removeImageAction} ${gallery.length + index + 1}`} className="mt-2 min-h-12 w-full rounded-xl border border-border px-3 text-xs font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setGalleryFiles((current) => current.filter((_file, fileIndex) => fileIndex !== index))} type="button">{copy.removeImageAction}</button>
              </figure>
            ))}
          </div>
          <p className="text-xs text-ink-muted">{gallery.length + galleryFiles.length} / {MAX_GALLERY_IMAGES}</p>
        </div>
      </section>

      <section className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6" aria-labelledby="profile-payments-title">
        <h2 id="profile-payments-title" className="text-lg font-bold text-ink">{copy.paymentsTitle}</h2>
        <p className="mt-1 text-sm text-ink-muted">{copy.paymentsHint}</p>
        <div className="mt-3 divide-y divide-border/30">
          {methods.map((method) => (
            <label className="flex min-h-12 items-center gap-3 py-2 font-medium text-ink" key={method.code}>
              <input checked={method.isActive} className="h-5 w-5 accent-accent" onChange={(event) => {
                const isActive = event.currentTarget.checked;
                setMethods((current) => current.map((item) => item.code === method.code ? { ...item, isActive } : item));
              }} type="checkbox" />
              <span>{method.label}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6" aria-labelledby="profile-share-title">
        <h2 id="profile-share-title" className="text-lg font-bold text-ink">{copy.shareTitle}</h2>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <input aria-label={copy.shareTitle} className="min-h-12 min-w-0 flex-1 rounded-2xl border border-border bg-surface-muted px-4 text-sm text-ink" readOnly value={publicUrl} />
          <button className="min-h-12 rounded-pill bg-primary px-5 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => void copyPublicLink()} type="button">{copy.copyLinkAction}</button>
          <button className="min-h-12 rounded-pill border border-border px-5 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setQrOpen(true)} type="button">{copy.showQrAction}</button>
        </div>
        <p aria-live="polite" className="mt-2 min-h-5 text-sm text-ink-muted">
          {copyState === 'copied' ? copy.linkCopied : copyState === 'error' ? copy.linkCopyError : ''}
        </p>
      </section>

      <input name="businessName" type="hidden" value={businessName} />
      <input name="professionalName" type="hidden" value={professionalName} />
      <input name="bio" type="hidden" value={bio} />
      <input name="address" type="hidden" value={address} />
      <input name="latitude" type="hidden" value={latitude} />
      <input name="longitude" type="hidden" value={longitude} />
      <input name="instagramHandle" type="hidden" value={instagramHandle} />
      <input name="tiktokHandle" type="hidden" value={tiktokHandle} />
      <input name="avatarPath" type="hidden" value={avatarPath ?? ''} />
      <input name="galleryPaths" type="hidden" value={JSON.stringify(gallery.map((image) => image.path))} />
      <input name="paymentMethods" type="hidden" value={JSON.stringify(methods.map(({ code, isActive }) => ({ code, isActive })))} />

      {saveState !== 'idle' && (
        <p aria-live="polite" className="rounded-2xl bg-surface px-4 py-3 text-sm font-medium text-ink" role={saveState === 'error' || saveState === 'upload_error' ? 'alert' : 'status'}>
          {saveState === 'saving' ? copy.savingLabel : saveState === 'saved' ? copy.savedMessage : saveState === 'cleanup_warning' ? copy.cleanupWarning : saveState === 'upload_error' ? copy.uploadError : copy.invalidData}
        </p>
      )}
      <button className="min-h-12 w-full rounded-pill bg-primary px-5 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-wait disabled:opacity-70" disabled={saveState === 'saving'} type="submit">
        {saveState === 'saving' ? copy.savingLabel : copy.saveAction}
      </button>

      {qrOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 sm:p-4" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setQrOpen(false); }}>
          <style>{`
            @media print {
              body * { visibility: hidden !important; }
              #qr-print-sheet, #qr-print-sheet * { visibility: visible !important; }
              #qr-print-sheet {
                display: flex !important;
                position: fixed;
                inset: 0;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 16px;
                padding: 32px;
                background: #ffffff;
                color: #111111;
                text-align: center;
              }
              #qr-print-sheet img { width: 320px; height: 320px; }
            }
          `}</style>
          <section ref={qrDialogRef} aria-labelledby="profile-qr-title" aria-modal="true" className="flex min-h-dvh w-full max-w-3xl flex-col items-center justify-between gap-4 overflow-y-auto bg-surface p-5 text-center text-ink shadow-xl ring-1 ring-border/30 sm:min-h-0 sm:max-h-[92dvh] sm:rounded-card sm:p-6" role="dialog">
            <div className="space-y-1">
              <h2 className="text-xl font-bold" id="profile-qr-title">{copy.qrTitle}</h2>
              <p className="text-sm text-ink-muted">{copy.qrHint}</p>
              <p className="mt-2 break-all text-sm font-medium text-ink-muted">{queueUrl}</p>
            </div>
            {qrImage ? (
              <Image alt={`${copy.qrTitle}: ${business.name}`} className="mx-auto h-auto max-h-[55dvh] w-auto max-w-[84vw] rounded-2xl sm:max-h-[58dvh]" height={512} src={qrImage} unoptimized width={512} />
            ) : (
              <p className="text-sm text-ink-muted" role="status">{copy.savingLabel}</p>
            )}
            <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-3">
              {qrImage && <a className="flex min-h-12 items-center justify-center rounded-pill bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" download={`${business.slug}-qr.png`} href={qrImage}>{copy.downloadQrAction}</a>}
              {qrImage && <button className="min-h-12 rounded-pill border border-border px-4 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => window.print()} type="button">{copy.printQrAction}</button>}
              <button ref={qrCloseRef} className="min-h-12 rounded-pill border border-border px-4 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setQrOpen(false)} type="button">{copy.closeAction}</button>
            </div>
          </section>
          <div id="qr-print-sheet" aria-hidden="true" className="hidden">
            <p>{copy.qrTitle}</p>
            <p>{business.name}</p>
            {qrImage ? (
              <img alt="" src={qrImage} />
            ) : null}
            <p>{queueUrl}</p>
          </div>
        </div>
      )}
    </form>
  );
}
