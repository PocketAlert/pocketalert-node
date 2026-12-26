const EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
};

export interface UploadFile {
  blob: Blob;
  filename: string;
}

/**
 * The server derives the stored content type from the filename extension, not from the
 * part's Content-Type, so an unnamed upload gets a name matching its detected type.
 */
export function toUploadFile(
  image: Blob | ArrayBuffer | ArrayBufferView,
  filename?: string,
): UploadFile {
  const blob = image instanceof Blob ? image : bytesToBlob(image);
  const ownName = typeof File !== 'undefined' && blob instanceof File ? blob.name : '';
  return {
    blob,
    filename: filename || ownName || `image${EXTENSIONS[blob.type.toLowerCase()] ?? ''}`,
  };
}

function bytesToBlob(data: ArrayBuffer | ArrayBufferView): Blob {
  const view = ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data);
  // Copying detaches the Blob from caller-owned (possibly shared or later mutated) memory.
  const bytes = new Uint8Array(view);
  return new Blob([bytes], { type: sniffImageType(bytes) });
}

export function sniffImageType(bytes: Uint8Array): string {
  const startsWith = (signature: number[], offset = 0) =>
    signature.every((byte, i) => bytes[offset + i] === byte);

  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith([0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
    return 'image/webp';
  }
  return 'application/octet-stream';
}
