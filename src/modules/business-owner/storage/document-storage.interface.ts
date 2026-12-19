import { AllowedDocumentMimeType } from '../constants/business.constants';

export interface SaveDocumentInput {
  businessId: string;
  originalFileName: string;
  mimeType: AllowedDocumentMimeType;
  buffer: Buffer;
}

export interface StoredDocumentResult {
  storedFileName: string;
  storageKey: string;
  storageProvider: string;
  sizeBytes: number;
  sha256Checksum: string;
}

/**
 * Storage provider abstraction so local disk fallback can be replaced with cloud object storage
 * (e.g., S3/GCS/Cloudinary) without changing document services or controllers.
 */
export interface DocumentStorageProvider {
  readonly providerName: string;
  save(input: SaveDocumentInput): Promise<StoredDocumentResult>;
  readBuffer(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
}
