import {
  validateImageUpload,
  validateStorageObjectPath,
  type AllowedImageMimeType,
  type FileStorage,
  type UploadedImage,
  type UploadImageInput,
} from '@/core';

interface StoredObject {
  readonly data: Uint8Array;
  readonly contentType: AllowedImageMimeType;
}

export class InMemoryFileStorage implements FileStorage {
  private readonly objects = new Map<string, StoredObject>();
  private readonly baseUrl: string;

  constructor(baseUrl: string = 'http://localhost:55321/storage/v1/object/public/public-media') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async uploadImage(input: UploadImageInput): Promise<UploadedImage> {
    const validated = validateImageUpload(input);
    const copy = new Uint8Array(validated.data.byteLength);
    copy.set(validated.data);

    this.objects.set(validated.path, {
      data: copy,
      contentType: validated.contentType,
    });

    return {
      path: validated.path,
      publicUrl: this.getPublicUrl(validated.path),
      sizeBytes: validated.sizeBytes,
      contentType: validated.contentType,
    };
  }

  async deleteObject(rawPath: string): Promise<void> {
    const path = validateStorageObjectPath(rawPath);
    this.objects.delete(path);
  }

  getPublicUrl(rawPath: string): string {
    const path = validateStorageObjectPath(rawPath);
    return `${this.baseUrl}/${path}`;
  }

  hasObject(rawPath: string): boolean {
    const path = validateStorageObjectPath(rawPath);
    return this.objects.has(path);
  }

  getObjectSize(rawPath: string): number | null {
    const path = validateStorageObjectPath(rawPath);
    return this.objects.get(path)?.data.byteLength ?? null;
  }
}
