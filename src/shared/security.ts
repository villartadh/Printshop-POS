const SAFE_ENTITY_ID_REGEX = /^[A-Za-z0-9_-]{2,120}$/;
const VALID_USERNAME_REGEX = /^[a-z0-9._-]{2,60}$/;
const SAFE_LOGO_DATA_URL_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_BRANDING_LOGO_CHARS = 750_000;

export function isSafeEntityId(value: string): boolean {
  return SAFE_ENTITY_ID_REGEX.test(value);
}

const SAFE_HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

export function isValidUsername(value: string): boolean {
  return VALID_USERNAME_REGEX.test(value);
}

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && SAFE_HEX_COLOR_REGEX.test(value.trim());
}

export function sanitizeHexColor(value: unknown, fallback: string): string {
  return isValidHexColor(value) ? value.trim().toUpperCase() : fallback;
}

export function sanitizeBrandingLogoDataUrl(
  raw: unknown,
): { valid: true; value: string } | { valid: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: '' };
  }
  if (typeof raw !== 'string') {
    return {
      valid: false,
      error: 'Logo must be a base64-encoded PNG, JPEG, WebP, or GIF image.',
    };
  }
  const compact = raw.trim().replace(/[\r\n]+/g, '');
  if (!compact) {
    return { valid: true, value: '' };
  }
  if (compact.length > MAX_BRANDING_LOGO_CHARS) {
    return {
      valid: false,
      error: 'Logo image exceeds the maximum allowed size.',
    };
  }
  if (!SAFE_LOGO_DATA_URL_REGEX.test(compact)) {
    return {
      valid: false,
      error:
        'Logo must be a valid raster image (PNG, JPEG, WebP, or GIF) data URL. SVG and external URLs are not allowed.',
    };
  }
  return { valid: true, value: compact };
}

export function isSafeApiBaseUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return false;
    if (parsed.search || parsed.hash) return false;
    if (parsed.protocol === 'https:') {
      return Boolean(parsed.hostname);
    }
    if (parsed.protocol === 'http:') {
      const host = parsed.hostname.toLowerCase();
      return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    }
    return false;
  } catch {
    return false;
  }
}

function startsWithBytes(bytes: Uint8Array, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

export function verifyFileSignatureMatchesMime(mimeType: string, bytes: Uint8Array): boolean {
  if (!bytes || bytes.length === 0) return false;
  const normalized = mimeType.trim().toLowerCase();

  switch (normalized) {
    case 'application/pdf':
      // %PDF-
      return startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]);
    case 'image/png':
      return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
    case 'image/jpg':
      return startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
    case 'image/webp':
      return (
        bytes.length >= 12 &&
        startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      // ZIP local file header PK\x03\x04
      return startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]);
    case 'text/plain':
    case 'text/csv': {
      // Reject binary NUL bytes and disallowed C0 control bytes in sample
      const sampleLimit = Math.min(bytes.length, 4096);
      for (let i = 0; i < sampleLimit; i += 1) {
        const b = bytes[i];
        if (b === 0x00) return false;
        if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
          return false;
        }
      }
      return true;
    }
    default:
      return false;
  }
}
