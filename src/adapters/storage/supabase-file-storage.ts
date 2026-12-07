import type { SupabaseClient } from '@supabase/supabase-js';
import {
  FileStorageError,
  validateImageUpload,
  validateStorageObjectPath,
  type FileStorage,
  type UploadedImage,
  type UploadImageInput,
} from '@/core';

export const PUBLIC_MEDIA_BUCKET = 'public-media' as const;

export interface SupabaseFileStorageOptions {
  readonly supabase: SupabaseClient;
  readonly bucket?: string;
}

export class SupabaseFileStorage implements FileStorage {
  private readonly supabase: SupabaseClient;
  private readonly bucket: string;

  constructor(options: SupabaseFileStorageOptions) {
    this.supabase = options.supabase;
    this.bucket = options.bucket ?? PUBLIC_MEDIA_BUCKET;
  }

  async uploadImage(input: UploadImageInput): Promise<UploadedImage> {
    const validated = validateImageUpload(input);

    const { error } = await this.supabase.storage
      .from(this.bucket)
      .upload(validated.path, validated.data, {
        contentType: validated.contentType,
        upsert: validated.upsert,
      });

    if (error) {
      throw new FileStorageError('STORAGE_OPERATION_FAILED', error.message);
    }

    return {
      path: validated.path,
      publicUrl: this.getPublicUrl(validated.path),
      sizeBytes: validated.sizeBytes,
      contentType: validated.contentType,
    };
  }

  async deleteObject(rawPath: string): Promise<void> {
    const path = validateStorageObjectPath(rawPath);
    const { error } = await this.supabase.storage.from(this.bucket).remove([path]);
    if (error) {
      throw new FileStorageError('STORAGE_OPERATION_FAILED', error.message);
    }
  }

  getPublicUrl(rawPath: string): string {
    const path = validateStorageObjectPath(rawPath);
    const { data } = this.supabase.storage.from(this.bucket).getPublicUrl(path);
    return data.publicUrl;
  }
}
