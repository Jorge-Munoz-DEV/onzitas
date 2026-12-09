import type { FileStorage } from '@/core';

/**
 * Turns a stored media path into a public URL, returning null instead of
 * throwing when a legacy or malformed path would break the page render.
 */
export function getPublicMediaUrl(files: FileStorage, path: string | null | undefined): string | null {
  if (!path) return null;
  try {
    return files.getPublicUrl(path);
  } catch {
    return null;
  }
}
