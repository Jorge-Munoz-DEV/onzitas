import { MAX_IMAGE_SIZE_BYTES, isAllowedImageMimeType } from '@/core';

const MAX_IMAGE_DIMENSION = 1600;

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('image_encode_failed'));
        }
      },
      type,
      quality,
    );
  });
}

export async function compressImageForUpload(file: File): Promise<File> {
  if (!isAllowedImageMimeType(file.type)) {
    throw new Error('unsupported_image');
  }
  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = sourceUrl;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('image_decode_failed'));
    });

    const initialScale = Math.min(
      1,
      MAX_IMAGE_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement('canvas');

    for (const scale of [initialScale, initialScale * 0.8, initialScale * 0.64, initialScale * 0.5]) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('canvas_unavailable');
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      for (const type of ['image/webp', 'image/jpeg']) {
        for (const quality of [0.86, 0.74, 0.62, 0.5]) {
          const blob = await canvasBlob(canvas, type, quality);
          if (blob.type === type && blob.size <= MAX_IMAGE_SIZE_BYTES) {
            const extension = type === 'image/webp' ? 'webp' : 'jpg';
            return new File([blob], `${crypto.randomUUID()}.${extension}`, { type });
          }
        }
      }
    }

    throw new Error('image_too_large');
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
