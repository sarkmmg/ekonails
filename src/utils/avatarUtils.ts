export const AVATAR_SIZE_SMALL = 64;
export const AVATAR_SIZE_LARGE = 128;
export const AVATAR_SIZE_UPLOAD = 200;
export const MAX_AVATAR_64_LENGTH = 16000;
export const MAX_AVATAR_128_LENGTH = 32000;
export const MAX_AVATAR_DATA_URL_LENGTH = 64000;
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/;

export interface GeneratedAvatarSet {
  avatar64: string;
  avatar128: string;
}

export interface SquareCropRect {
  sx: number;
  sy: number;
  size: number;
}

/**
 * Computes centered square crop coordinates so portrait and landscape images
 * produce clean undistorted 64x64 and 128x128 avatars.
 */
export function computeCenterSquareCrop(width: number, height: number): SquareCropRect {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const size = Math.min(safeW, safeH);
  const sx = Math.floor((safeW - size) / 2);
  const sy = Math.floor((safeH - size) / 2);
  return { sx, sy, size };
}

/**
 * Validates that an avatar string is a safe base64 image data URL within strict byte limits.
 */
export function sanitizeAvatarDataUrl(
  value: string | undefined | null,
  maxLength = MAX_AVATAR_128_LENGTH
): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return '';
  if (!SAFE_IMAGE_DATA_URL_RE.test(trimmed)) return '';
  return trimmed;
}

export const MAX_PHOTO_URL_LENGTH = 500;
const SAFE_EXTERNAL_PHOTO_URL_RE = /^https:\/\/[^\s<>"]+$/i;

/**
 * Validates that an external photo URL (e.g., Google photoURL) is a safe HTTPS URL.
 */
export function sanitizeExternalPhotoUrl(
  value: string | undefined | null,
  maxLength = MAX_PHOTO_URL_LENGTH
): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return '';
  if (!SAFE_EXTERNAL_PHOTO_URL_RE.test(trimmed)) return '';
  return trimmed;
}

export interface ClientAvatarSources {
  customAvatar?: string;
  avatarDataUrl?: string;
  avatar64?: string;
  avatar128?: string;
  photoURL?: string;
}

/**
 * Returns true if the client already has a manually uploaded customAvatar or a cached
 * WhatsApp/admin avatar data URL (intentionally ignores external Google photoURL so
 * WhatsApp auto-fetch can still enrich Google-registered clients).
 */
export function hasCustomOrWhatsAppAvatar(
  client: ClientAvatarSources | null | undefined
): boolean {
  if (!client) return false;
  if (sanitizeAvatarDataUrl(client.customAvatar, 120000)) return true;
  if (sanitizeAvatarDataUrl(client.avatarDataUrl, MAX_AVATAR_DATA_URL_LENGTH)) return true;
  if (sanitizeAvatarDataUrl(client.avatar128, MAX_AVATAR_128_LENGTH)) return true;
  if (sanitizeAvatarDataUrl(client.avatar64, MAX_AVATAR_64_LENGTH)) return true;
  return false;
}

/**
 * Picks the optimal avatar variant following strict priority:
 * 1) `customAvatar` (manually uploaded by customer)
 * 2) `avatarDataUrl` (WhatsApp Avatar API or 200x200 admin upload)
 * 3) legacy `avatar128` / `avatar64`
 * 4) `photoURL` (Google account photo)
 * 5) '' (caller falls back to monogram initials)
 */
export function getClientAvatarSrc(
  client: ClientAvatarSources | null | undefined,
  preferredSize: 64 | 128 = 64
): string {
  if (!client) return '';
  const custom = sanitizeAvatarDataUrl(client.customAvatar, 120000);
  if (custom) return custom;
  const direct = sanitizeAvatarDataUrl(client.avatarDataUrl, MAX_AVATAR_DATA_URL_LENGTH);
  if (direct) return direct;
  const small = sanitizeAvatarDataUrl(client.avatar64, MAX_AVATAR_64_LENGTH);
  const large = sanitizeAvatarDataUrl(client.avatar128, MAX_AVATAR_128_LENGTH);
  const legacy = preferredSize === 128 ? large || small : small || large;
  if (legacy) return legacy;
  const external = sanitizeExternalPhotoUrl(client.photoURL);
  if (external) return external;
  return '';
}

export interface CustomerProfileAvatarSources {
  customAvatar?: string;
  whatsappAvatar?: string;
  photoURL?: string;
}

/**
 * Resolves a public website customer's avatar in strict priority:
 * 1) `customAvatar` (manually uploaded by customer)
 * 2) `whatsappAvatar` (synced from Admin's WhatsApp Avatar API)
 * 3) `photoURL` (Google account photo, skipped if external image failed to load)
 * 4) '' (caller falls back to monogram initials)
 */
export function resolveCustomerProfileAvatarSrc(
  profile: CustomerProfileAvatarSources | null | undefined,
  fallbackGooglePhotoUrl?: string | null,
  externalPhotoBroken = false
): string {
  const custom = sanitizeAvatarDataUrl(profile?.customAvatar, 120000);
  if (custom) return custom;
  const wa = sanitizeAvatarDataUrl(profile?.whatsappAvatar, MAX_AVATAR_DATA_URL_LENGTH);
  if (wa) return wa;
  if (!externalPhotoBroken) {
    const external = sanitizeExternalPhotoUrl(profile?.photoURL || fallbackGooglePhotoUrl);
    if (external) return external;
  }
  return '';
}

/**
 * Extracts 1-2 clean monogram initials from Georgian or Latin client names,
 * stripping parentheses, punctuation, digits, and symbols first.
 */
export function getClientInitials(name: string | undefined | null): string {
  const cleaned = String(name ?? '')
    .replace(/[^\p{L}\s]/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return 'კ';
  const parts = cleaned.split(' ').filter(Boolean);
  const raw =
    parts.length >= 2
      ? Array.from(parts[0])[0] + Array.from(parts[1])[0]
      : Array.from(parts[0]).slice(0, 2).join('');
  return raw.replace(/[a-z]/g, (ch) => ch.toUpperCase());
}

function encodeCanvasVariant(
  canvas: HTMLCanvasElement,
  maxLength: number,
  initialQuality: number
): string {
  const mimeCandidates: Array<'image/webp' | 'image/jpeg'> = ['image/webp', 'image/jpeg'];

  for (const mime of mimeCandidates) {
    for (let quality = initialQuality; quality >= 0.45; quality -= 0.1) {
      const dataUrl = canvas.toDataURL(mime, Number(quality.toFixed(2)));
      // Browsers that do not support image/webp silently fall back to image/png
      if (mime === 'image/webp' && !dataUrl.startsWith('data:image/webp')) {
        break;
      }
      if (dataUrl.length <= maxLength && SAFE_IMAGE_DATA_URL_RE.test(dataUrl)) {
        return dataUrl;
      }
    }
  }

  // Final guaranteed compact JPEG fallback
  const fallback = canvas.toDataURL('image/jpeg', 0.42);
  return sanitizeAvatarDataUrl(fallback, maxLength);
}

function renderResizedSquare(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  targetSize: number,
  maxLength: number,
  quality: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ფოტოს დამუშავება ვერ მოხერხდა ამ ბრაუზერში.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Warm neutral background for transparent PNGs
  ctx.fillStyle = '#F7EFEA';
  ctx.fillRect(0, 0, targetSize, targetSize);

  const crop = computeCenterSquareCrop(sourceWidth, sourceHeight);
  ctx.drawImage(source, crop.sx, crop.sy, crop.size, crop.size, 0, 0, targetSize, targetSize);
  return encodeCanvasVariant(canvas, maxLength, quality);
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ფაილის წაკითხვა ვერ მოხერხდა.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('არჩეული ფაილი არ არის სწორი სურათი.'));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Takes a user-selected image File and creates both 64x64 (thumbnail) and 128x128 (profile)
 * square-cropped optimized avatars on the client.
 */
export async function generateClientAvatars(file: File): Promise<GeneratedAvatarSet> {
  if (!file.type.startsWith('image/')) {
    throw new Error('გთხოვ აირჩიო მხოლოდ სურათის ფაილი (JPG, PNG, WebP).');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('სურათი ძალიან დიდია (მაქს. 15 MB).');
  }

  let source: CanvasImageSource;
  let width: number;
  let height: number;
  let bitmapToClose: ImageBitmap | null = null;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      bitmapToClose = bitmap;
      source = bitmap;
      width = bitmap.width;
      height = bitmap.height;
    } catch {
      const img = await loadImageElement(file);
      source = img;
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
    }
  } else {
    const img = await loadImageElement(file);
    source = img;
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
  }

  try {
    const avatar64 = renderResizedSquare(
      source,
      width,
      height,
      AVATAR_SIZE_SMALL,
      MAX_AVATAR_64_LENGTH,
      0.82
    );
    const avatar128 = renderResizedSquare(
      source,
      width,
      height,
      AVATAR_SIZE_LARGE,
      MAX_AVATAR_128_LENGTH,
      0.84
    );

    if (!avatar64 || !avatar128) {
      throw new Error('ავატარის შეკუმშვა ვერ შესრულდა — სცადე სხვა ფოტო.');
    }

    return { avatar64, avatar128 };
  } finally {
    bitmapToClose?.close();
  }
}

/**
 * Resizes and square-crops a user-selected image File on an HTML <canvas> to max 200x200
 * JPEG at 0.8 quality (~10-15 KB) and returns a compact base64 data URL.
 */
export async function compressImageToAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('გთხოვთ აირჩიოთ მხოლოდ სურათის ფაილი (JPG, PNG, WebP).');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('სურათი ძალიან დიდია (მაქს. 15 MB).');
  }

  let source: CanvasImageSource;
  let width: number;
  let height: number;
  let bitmapToClose: ImageBitmap | null = null;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      bitmapToClose = bitmap;
      source = bitmap;
      width = bitmap.width;
      height = bitmap.height;
    } catch {
      const img = await loadImageElement(file);
      source = img;
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
    }
  } else {
    const img = await loadImageElement(file);
    source = img;
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
  }

  try {
    const crop = computeCenterSquareCrop(width, height);
    const targetSize = Math.min(AVATAR_SIZE_UPLOAD, Math.max(64, crop.size));
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('ფოტოს დამუშავება ვერ მოხერხდა ამ ბრაუზერში.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#F7EFEA';
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.drawImage(source, crop.sx, crop.sy, crop.size, crop.size, 0, 0, targetSize, targetSize);

    // Primary target: max 200x200 JPEG at 0.8 quality (~10-15 KB)
    const primary = canvas.toDataURL('image/jpeg', 0.8);
    const validPrimary = sanitizeAvatarDataUrl(primary, MAX_AVATAR_DATA_URL_LENGTH);
    if (validPrimary) return validPrimary;

    // Progressive step-down fallback only if image is unusually noisy/large
    for (const q of [0.7, 0.6, 0.5]) {
      const candidate = sanitizeAvatarDataUrl(
        canvas.toDataURL('image/jpeg', q),
        MAX_AVATAR_DATA_URL_LENGTH
      );
      if (candidate) return candidate;
    }

    throw new Error('ფოტოს შეკუმშვა ვერ შესრულდა — სცადეთ სხვა სურათი.');
  } finally {
    bitmapToClose?.close();
  }
}

export const CUSTOMER_AVATAR_SIZE = 300;
export const MAX_CUSTOMER_AVATAR_LENGTH = 80000; // <= 80KB JPEG Data URL

/**
 * Center-crops and compresses a customer profile image into a crisp 300x300px JPEG Data URL (<= 80KB).
 */
export async function compressCustomerProfileAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('გთხოვთ აირჩიოთ მხოლოდ სურათის ფაილი (JPG, PNG, WebP).');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('სურათი ძალიან დიდია (მაქს. 15 MB).');
  }

  let source: CanvasImageSource;
  let width: number;
  let height: number;
  let bitmapToClose: ImageBitmap | null = null;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      bitmapToClose = bitmap;
      source = bitmap;
      width = bitmap.width;
      height = bitmap.height;
    } catch {
      const img = await loadImageElement(file);
      source = img;
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
    }
  } else {
    const img = await loadImageElement(file);
    source = img;
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
  }

  try {
    const crop = computeCenterSquareCrop(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = CUSTOMER_AVATAR_SIZE;
    canvas.height = CUSTOMER_AVATAR_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('ფოტოს დამუშავება ვერ მოხერხდა ამ ბრაუზერში.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#FAF8F6';
    ctx.fillRect(0, 0, CUSTOMER_AVATAR_SIZE, CUSTOMER_AVATAR_SIZE);
    ctx.drawImage(
      source,
      crop.sx,
      crop.sy,
      crop.size,
      crop.size,
      0,
      0,
      CUSTOMER_AVATAR_SIZE,
      CUSTOMER_AVATAR_SIZE
    );

    for (const q of [0.84, 0.76, 0.68, 0.6, 0.5, 0.42]) {
      const candidate = sanitizeAvatarDataUrl(
        canvas.toDataURL('image/jpeg', q),
        MAX_CUSTOMER_AVATAR_LENGTH
      );
      if (candidate) return candidate;
    }

    throw new Error('ფოტოს შეკუმშვა ვერ შესრულდა — სცადეთ სხვა სურათი.');
  } finally {
    bitmapToClose?.close();
  }
}


