const MAX_IMAGE_BYTES = 512 * 1024;
const MAX_IMAGE_DIMENSION = 1280;

const readAsDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the compressed image.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the compressed image.'));
    reader.readAsDataURL(blob);
  });

export interface CompressOptions {
  /** Longest side in pixels (default 1280) */
  maxDimension?: number;
  /** Target size in bytes (default 512 KB) */
  maxBytes?: number;
}

export async function compressSkillImage(file: File, options: CompressOptions = {}): Promise<string> {
  const maxDimension = options.maxDimension ?? MAX_IMAGE_DIMENSION;
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;
  const image = await createImageBitmap(file);
  try {
    let width = image.width;
    let height = image.height;
    const initialScale = Math.min(1, maxDimension / Math.max(width, height));
    width = Math.max(1, Math.round(width * initialScale));
    height = Math.max(1, Math.round(height * initialScale));

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not prepare the image for upload.');
    }

    for (let attempt = 0; attempt < 9; attempt += 1) {
      if (attempt > 0 && attempt % 3 === 0) {
        width = Math.max(1, Math.round(width * 0.8));
        height = Math.max(1, Math.round(height * 0.8));
      }

      canvas.width = width;
      canvas.height = height;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);

      const quality = Math.max(0.45, 0.82 - (attempt % 3) * 0.17);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', quality);
      });

      if (!blob) {
        throw new Error('Could not compress the selected image.');
      }
      if (blob.size <= maxBytes) {
        return readAsDataUrl(blob);
      }
    }

    throw new Error('The image could not be reduced enough to upload.');
  } finally {
    image.close();
  }
}
