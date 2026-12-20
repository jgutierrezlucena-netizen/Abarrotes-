/**
 * Compresses and resizes an uploaded image file to a small data URL suitable
 * for storing in Firestore and rendering offline on PC, Android, and thermal tickets.
 */
export async function compressLogoFile(file: File, maxSize = 220): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona una imagen válida (PNG, JPG o WebP).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('La imagen debe pesar menos de 5 MB.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('El archivo no es una imagen compatible.'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo procesar la imagen en este dispositivo.');
  }

  // Keep clean white background if image has transparency for thermal receipts
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let out = canvas.toDataURL('image/webp', 0.82);
  if (out.length > 130000 || !out.startsWith('data:image/webp')) {
    out = canvas.toDataURL('image/jpeg', 0.78);
  }
  if (out.length > 140000) {
    out = canvas.toDataURL('image/jpeg', 0.6);
  }
  if (out.length > 148000) {
    throw new Error('El logo sigue siendo demasiado pesado. Intenta con una imagen más simple.');
  }
  return out;
}
