// Shrinks a photo to a small JPEG before storing/uploading. The default size suits a meter: its number fills the frame.
export async function compressImage(file: ImageBitmapSource, maxSide = 1024, quality = 0.6): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  // JPEG has no transparency: without this, a see-through scan turns black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', quality);
}

export const base64Of = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(base64Of(String(r.result)));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** A Tenant Document ready to upload. Photos are shrunk but stay readable; PDFs, and photos that can't be opened or shrunk, go as they are. */
export async function documentUpload(file: File): Promise<{ base64: string; mimeType: string; fileName: string }> {
  const original = await fileToBase64(file);
  if (file.type.startsWith('image/')) {
    const small = await compressImage(file, 2000, 0.7).then(base64Of).catch(() => original);
    // Keeps the old ending ("id.png.jpg"): Drive replaces files of the same name, so id.png must not become id.jpg.
    if (small.length < original.length) return { base64: small, mimeType: 'image/jpeg', fileName: /\.jpe?g$/i.test(file.name) ? file.name : `${file.name}.jpg` };
  }
  return { base64: original, mimeType: file.type, fileName: file.name };
}
