import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../../config';
import { ForbiddenError, NotFoundError } from '../../../core/errors';
import { AllowedDocumentMimeType } from '../constants/business.constants';
import {
  DocumentStorageProvider,
  SaveDocumentInput,
  StoredDocumentResult,
} from './document-storage.interface';

const MIME_TO_EXTENSION: Record<AllowedDocumentMimeType, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

/**
 * Local filesystem fallback storage provider.
 * Files are stored outside static routes with UUID filenames and path-traversal protection.
 */
export class LocalDocumentStorageProvider implements DocumentStorageProvider {
  public readonly providerName = 'local_filesystem_fallback';
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = path.resolve(baseDir ?? env.UPLOAD_DIR);
  }

  private resolveSafePath(storageKey: string): string {
    if (
      !storageKey ||
      storageKey.includes('\0') ||
      storageKey.includes('..') ||
      /%2e|%2f|%5c/i.test(storageKey) ||
      /^[a-zA-Z]:/.test(storageKey) ||
      storageKey.startsWith('\\\\')
    ) {
      throw new ForbiddenError('Invalid document storage path', 'INVALID_STORAGE_KEY');
    }

    const normalizedKey = storageKey.replace(/^[/\\]+/, '');
    const resolved = path.resolve(this.baseDir, normalizedKey);
    const relative = path.relative(this.baseDir, resolved);

    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new ForbiddenError('Invalid document storage path', 'INVALID_STORAGE_KEY');
    }

    return resolved;
  }

  public async save(input: SaveDocumentInput): Promise<StoredDocumentResult> {
    const safeBusinessSegment = input.businessId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeBusinessSegment) {
      throw new ForbiddenError('Invalid business identifier for storage', 'INVALID_STORAGE_KEY');
    }

    const extension = MIME_TO_EXTENSION[input.mimeType];
    const storedFileName = `${crypto.randomUUID()}${extension}`;
    const storageKey = path.posix.join(safeBusinessSegment, storedFileName);
    const targetPath = this.resolveSafePath(storageKey);

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, input.buffer);

    const sha256Checksum = crypto.createHash('sha256').update(input.buffer).digest('hex');

    return {
      storedFileName,
      storageKey,
      storageProvider: this.providerName,
      sizeBytes: input.buffer.length,
      sha256Checksum,
    };
  }

  public async readBuffer(storageKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      return await fs.readFile(targetPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundError('Stored document file not found', 'DOCUMENT_BLOB_NOT_FOUND');
      }
      throw err;
    }
  }

  public async delete(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(targetPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }
}
