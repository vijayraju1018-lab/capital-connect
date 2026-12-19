import crypto from 'node:crypto';
import { Response } from 'express';
import { InternalServerError } from '../../core/errors';

/**
 * Only explicitly vetted, non-scriptable document & image MIME types may be rendered inline.
 * HTML, SVG, JS, and unknown MIME types are never permitted for inline preview.
 */
export const INLINE_PREVIEW_ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export function computeSha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Verifies a stored buffer against its recorded SHA-256 hex digest using constant-time comparison.
 * Throws a structured DOCUMENT_INTEGRITY_FAILED error if corrupted or tampered.
 */
export function verifyDocumentBufferIntegrity(
  buffer: Buffer,
  expectedSha256Hex: string,
): { valid: boolean; actualSha256: string } {
  const actualSha256 = computeSha256Hex(buffer);
  const expected = expectedSha256Hex.trim().toLowerCase();

  if (actualSha256.length !== expected.length) {
    return { valid: false, actualSha256 };
  }

  const valid = crypto.timingSafeEqual(
    Buffer.from(actualSha256, 'utf8'),
    Buffer.from(expected, 'utf8'),
  );
  return { valid, actualSha256 };
}

export function assertDocumentIntegrityOrThrow(
  buffer: Buffer,
  expectedSha256Hex: string,
): string {
  const { valid, actualSha256 } = verifyDocumentBufferIntegrity(buffer, expectedSha256Hex);
  if (!valid) {
    throw new InternalServerError(
      'Stored document failed SHA-256 integrity verification and cannot be served',
      'DOCUMENT_INTEGRITY_FAILED',
    );
  }
  return actualSha256;
}

export function sanitizeHeaderFileName(fileName: string): string {
  return fileName
    .replace(/[\r\n"\\;/]/g, '_')
    .replace(/[^\x20-\x7E]/g, '_')
    .slice(0, 200);
}

/**
 * Applies hardened security headers for binary download or sandboxed inline preview.
 */
export function applySecureDocumentHeaders(params: {
  res: Response;
  mode: 'download' | 'preview';
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  sha256Checksum: string;
  version: number;
}): void {
  const { res, mode, mimeType, fileName, sizeBytes, sha256Checksum, version } = params;
  const safeName = sanitizeHeaderFileName(fileName);
  const canInline = mode === 'preview' && INLINE_PREVIEW_ALLOWED_MIME_TYPES.has(mimeType);
  const disposition = canInline ? 'inline' : 'attachment';

  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', String(sizeBytes));
  res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Document-SHA256', sha256Checksum);
  res.setHeader('X-Document-Version', String(version));

  if (canInline) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; sandbox; img-src 'self' blob:; object-src 'none'; script-src 'none'",
    );
  } else {
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  }
}
