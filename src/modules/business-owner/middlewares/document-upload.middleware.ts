import path from 'path';
import { RequestHandler } from 'express';
import multer from 'multer';
import { env } from '../../../config/env';
import { BadRequestError } from '../../../core/errors';
import { ALLOWED_DOCUMENT_MIME_TYPES } from '../constants/business.constants';

const allowedMimeSet = new Set<string>(ALLOWED_DOCUMENT_MIME_TYPES);

const MIME_TO_EXTENSIONS: Record<string, readonly string[]> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

/**
 * Validates and normalizes an uploaded document filename against its declared MIME type,
 * blocking path traversal, null bytes, and mismatched extensions.
 */
export function validateAndNormalizeDocumentFilename(
  originalName: string,
  mimeType: string
): string {
  if (!originalName || typeof originalName !== 'string') {
    throw new BadRequestError('A valid document filename is required', 'INVALID_FILE_NAME');
  }

  if (
    originalName.includes('\0') ||
    originalName.includes('/') ||
    originalName.includes('\\') ||
    originalName.includes('..')
  ) {
    throw new BadRequestError('Unsafe characters in document filename', 'INVALID_FILE_NAME');
  }

  const baseName = path
    .basename(originalName)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();

  if (!baseName || baseName.length > 255) {
    throw new BadRequestError('Document filename length is invalid', 'INVALID_FILE_NAME');
  }

  const ext = path.extname(baseName).toLowerCase();
  const allowedExts = MIME_TO_EXTENSIONS[mimeType];
  if (!allowedExts || !allowedExts.includes(ext)) {
    throw new BadRequestError(
      `File extension "${ext || 'none'}" does not match MIME type "${mimeType}"`,
      'UNSUPPORTED_FILE_EXTENSION'
    );
  }

  return baseName;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_DOCUMENT_SIZE_MB * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!allowedMimeSet.has(file.mimetype)) {
      callback(
        new BadRequestError(
          `Unsupported file type "${file.mimetype}". Allowed types: ${ALLOWED_DOCUMENT_MIME_TYPES.join(', ')}`,
          'UNSUPPORTED_FILE_TYPE'
        )
      );
      return;
    }

    try {
      file.originalname = validateAndNormalizeDocumentFilename(file.originalname, file.mimetype);
    } catch (error) {
      callback(error as Error);
      return;
    }

    callback(null, true);
  },
});

/**
 * Handles multipart/form-data single-file uploads under the "file" field.
 */
export const uploadSingleDocument: RequestHandler = (req, res, next) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new BadRequestError(
            `Uploaded file exceeds maximum allowed size of ${env.MAX_DOCUMENT_SIZE_MB}MB`,
            'FILE_TOO_LARGE'
          )
        );
        return;
      }

      next(new BadRequestError(err.message, 'FILE_UPLOAD_ERROR'));
      return;
    }

    next(err);
  });
};
