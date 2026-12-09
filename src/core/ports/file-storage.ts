export const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export type FileStorageErrorCode =
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_MIME_TYPE'
  | 'INVALID_PATH'
  | 'STORAGE_OPERATION_FAILED';

export class FileStorageError extends Error {
  readonly code: FileStorageErrorCode;

  constructor(code: FileStorageErrorCode, message: string) {
    super(message);
    this.name = 'FileStorageError';
    this.code = code;
  }
}

export interface UploadImageInput {
  readonly path: string;
  readonly data: Uint8Array;
  readonly contentType: string;
  readonly upsert?: boolean;
}

export interface ValidatedUploadImageInput {
  readonly path: string;
  readonly data: Uint8Array;
  readonly contentType: AllowedImageMimeType;
  readonly sizeBytes: number;
  readonly upsert: boolean;
}

export interface UploadedImage {
  readonly path: string;
  readonly publicUrl: string;
  readonly sizeBytes: number;
  readonly contentType: AllowedImageMimeType;
}

export interface FileStorage {
  uploadImage(input: UploadImageInput): Promise<UploadedImage>;
  deleteObject(path: string): Promise<void>;
  getPublicUrl(path: string): string;
}

export function isAllowedImageMimeType(mimeType: string): mimeType is AllowedImageMimeType {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType);
}

export function validateStorageObjectPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (
    trimmed.length === 0 ||
    trimmed.startsWith('/') ||
    trimmed.endsWith('/') ||
    trimmed.includes('//') ||
    trimmed.includes('\\') ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    throw new FileStorageError('INVALID_PATH', 'La ruta del archivo es inválida.');
  }

  const segments = trimmed.split('/');
  if (segments.some((segment) => segment === '.' || segment === '..' || segment.length === 0)) {
    throw new FileStorageError('INVALID_PATH', 'La ruta del archivo contiene segmentos no permitidos.');
  }

  return trimmed;
}

export function validateImageUpload(input: UploadImageInput): ValidatedUploadImageInput {
  const path = validateStorageObjectPath(input.path);
  const sizeBytes = input.data.byteLength;

  if (sizeBytes === 0) {
    throw new FileStorageError('EMPTY_FILE', 'El archivo de imagen está vacío.');
  }

  if (sizeBytes > MAX_IMAGE_SIZE_BYTES) {
    throw new FileStorageError(
      'FILE_TOO_LARGE',
      'La imagen supera el tamaño máximo permitido de 2 MB.',
    );
  }

  const normalizedMime = input.contentType.trim().toLowerCase();
  if (!isAllowedImageMimeType(normalizedMime)) {
    throw new FileStorageError(
      'UNSUPPORTED_MIME_TYPE',
      'Formato no permitido. Usa imágenes JPEG, PNG o WebP.',
    );
  }

  return {
    path,
    data: input.data,
    contentType: normalizedMime,
    sizeBytes,
    upsert: input.upsert ?? true,
  };
}

const BUSINESS_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MEDIA_FILENAME_PATTERN = /^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/;

export function buildBusinessMediaPath(
  businessUuid: string,
  folder: 'avatar' | 'gallery' | 'services',
  fileName: string,
): string {
  const cleanUuid = businessUuid.trim().toLowerCase();
  if (!BUSINESS_UUID_PATTERN.test(cleanUuid)) {
    throw new FileStorageError('INVALID_PATH', 'El identificador público del negocio es inválido.');
  }
  const cleanFileName = fileName.trim();
  if (!MEDIA_FILENAME_PATTERN.test(cleanFileName) || cleanFileName === '.' || cleanFileName === '..') {
    throw new FileStorageError('INVALID_PATH', 'El nombre del archivo es inválido.');
  }
  return validateStorageObjectPath(`${cleanUuid}/${folder}/${cleanFileName}`);
}

/** Rejects client-submitted paths that could escape `uuid/{folder}/`. */
export function isBusinessMediaPath(
  businessUuid: string,
  folder: 'avatar' | 'gallery' | 'services',
  rawPath: string,
): boolean {
  const cleanUuid = businessUuid.trim().toLowerCase();
  if (!BUSINESS_UUID_PATTERN.test(cleanUuid)) return false;

  let path: string;
  try {
    path = validateStorageObjectPath(rawPath);
  } catch {
    return false;
  }

  const segments = path.split('/');
  return (
    segments.length === 3 &&
    segments[0] === cleanUuid &&
    segments[1] === folder &&
    MEDIA_FILENAME_PATTERN.test(segments[2] ?? '')
  );
}
