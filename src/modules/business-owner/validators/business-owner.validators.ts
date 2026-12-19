import { z } from 'zod/v3';
import {
  BUSINESS_CATEGORIES,
  BUSINESS_TYPES,
  DOCUMENT_TYPES,
  OWNERSHIP_STRUCTURES,
  OwnershipStructure,
  REPRESENTATIVE_PERMISSIONS,
  VERIFICATION_STATUSES,
} from '../constants/business.constants';

export const PIN_CODE_REGEX = /^[1-9][0-9]{5}$/;
export const PHONE_REGEX = /^\+?[1-9][0-9]{9,14}$/;
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
export const LLPIN_REGEX = /^[A-Z]{3}-[0-9]{4}$/;
export const UDYAM_REGEX = /^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
export const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const optionalUpperIdentifier = (regex: RegExp, label: string) =>
  z
    .string()
    .trim()
    .transform((val) => val.toUpperCase())
    .refine((val) => regex.test(val), {
      message: `Invalid ${label} format`,
    })
    .optional();

const addressSchema = z.object({
  line1: z.string().trim().min(3, 'Address line1 must be at least 3 characters').max(200),
  line2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2).max(100),
  district: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  pinCode: z.string().trim().regex(PIN_CODE_REGEX, 'PIN code must be a valid 6-digit Indian PIN'),
  country: z.string().trim().min(2).max(80).default('India'),
});

const businessContactSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid business email address'),
  phone: z.string().trim().regex(PHONE_REGEX, 'Invalid business phone number'),
  alternatePhone: z.string().trim().regex(PHONE_REGEX, 'Invalid alternate phone number').optional(),
  website: z
    .string()
    .trim()
    .url('Invalid website URL')
    .refine((val) => val.startsWith('http://') || val.startsWith('https://'), {
      message: 'Website URL must start with http:// or https://',
    })
    .optional(),
});

const identifiersSchema = z.object({
  gstin: optionalUpperIdentifier(GSTIN_REGEX, 'GSTIN'),
  cin: optionalUpperIdentifier(CIN_REGEX, 'CIN'),
  llpin: optionalUpperIdentifier(LLPIN_REGEX, 'LLPIN'),
  udyamNumber: optionalUpperIdentifier(UDYAM_REGEX, 'Udyam Registration Number'),
  pan: optionalUpperIdentifier(PAN_REGEX, 'PAN'),
  otherRegistrationNumber: z.string().trim().min(3).max(80).optional(),
});

export type IdentifiersInput = z.infer<typeof identifiersSchema>;

export function validateConditionalIdentifiers(
  ownershipStructure: OwnershipStructure,
  identifiers: IdentifiersInput | undefined,
  ctx: z.RefinementCtx
): void {
  if (
    (ownershipStructure === 'private_limited' ||
      ownershipStructure === 'public_limited' ||
      ownershipStructure === 'one_person_company') &&
    !identifiers?.cin
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['identifiers', 'cin'],
      message: `CIN is required for ${ownershipStructure} ownership structure`,
    });
  }

  if (ownershipStructure === 'llp' && !identifiers?.llpin) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['identifiers', 'llpin'],
      message: 'LLPIN is required for LLP ownership structure',
    });
  }
}

export const registerBusinessSchema = z
  .object({
    businessName: z.string().trim().min(2).max(160),
    description: z.string().trim().min(20, 'Description must be at least 20 characters').max(2000),
    businessType: z.enum(BUSINESS_TYPES),
    industry: z.string().trim().min(2).max(120),
    category: z.enum(BUSINESS_CATEGORIES),
    ownershipStructure: z.enum(OWNERSHIP_STRUCTURES),
    address: addressSchema,
    contact: businessContactSchema,
    identifiers: identifiersSchema.optional(),
  })
  .superRefine((data, ctx) => {
    validateConditionalIdentifiers(data.ownershipStructure, data.identifiers, ctx);
  });

export type RegisterBusinessInput = z.infer<typeof registerBusinessSchema>;

export const updateBusinessSchema = z
  .object({
    businessName: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().min(20).max(2000).optional(),
    businessType: z.enum(BUSINESS_TYPES).optional(),
    industry: z.string().trim().min(2).max(120).optional(),
    category: z.enum(BUSINESS_CATEGORIES).optional(),
    ownershipStructure: z.enum(OWNERSHIP_STRUCTURES).optional(),
    address: addressSchema.partial().optional(),
    contact: businessContactSchema.partial().optional(),
    identifiers: identifiersSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type UpdateBusinessInput = z.infer<typeof updateBusinessSchema>;

export const upsertOwnerProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  dateOfBirth: z.coerce.date().optional(),
  designation: z.string().trim().min(2).max(100).optional(),
  bio: z.string().trim().max(1000).optional(),
  contact: z.object({
    primaryEmail: z.string().trim().toLowerCase().email('Invalid primary email'),
    primaryPhone: z.string().trim().regex(PHONE_REGEX, 'Invalid primary phone number'),
    alternatePhone: z.string().trim().regex(PHONE_REGEX, 'Invalid alternate phone number').optional(),
    whatsappNumber: z.string().trim().regex(PHONE_REGEX, 'Invalid WhatsApp number').optional(),
  }),
  address: addressSchema.optional(),
});

export type UpsertOwnerProfileInput = z.infer<typeof upsertOwnerProfileSchema>;

export const addAuthorizedRepresentativeSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  designation: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email('Invalid representative email'),
  phone: z.string().trim().regex(PHONE_REGEX, 'Invalid representative phone number'),
  userId: z.string().trim().min(1).optional(),
  permissions: z
    .array(z.enum(REPRESENTATIVE_PERMISSIONS))
    .min(1, 'At least one permission is required')
    .default(['view']),
});

export type AddAuthorizedRepresentativeInput = z.infer<typeof addAuthorizedRepresentativeSchema>;

export const updateAuthorizedRepresentativeSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    designation: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().regex(PHONE_REGEX, 'Invalid representative phone number').optional(),
    userId: z.string().trim().min(1).optional(),
    permissions: z.array(z.enum(REPRESENTATIVE_PERMISSIONS)).min(1).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one representative field must be provided',
  });

export type UpdateAuthorizedRepresentativeInput = z.infer<typeof updateAuthorizedRepresentativeSchema>;

export const uploadDocumentMetadataSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES),
  title: z.string().trim().min(2).max(150),
  description: z.string().trim().max(500).optional(),
});

export type UploadDocumentMetadataInput = z.infer<typeof uploadDocumentMetadataSchema>;

export const adminVerifyBusinessSchema = z
  .object({
    status: z.enum(['under_review', 'approved', 'rejected', 'resubmission_required']),
    rejectionReason: z.string().trim().min(5).max(1000).optional(),
    resubmissionNotes: z.string().trim().min(5).max(1000).optional(),
    requiredActions: z.array(z.string().trim().min(3).max(300)).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.status === 'rejected' && !data.rejectionReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rejectionReason'],
        message: 'rejectionReason is required when rejecting a business',
      });
    }

    if (
      data.status === 'resubmission_required' &&
      !data.resubmissionNotes &&
      (!data.requiredActions || data.requiredActions.length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['resubmissionNotes'],
        message: 'resubmissionNotes or requiredActions is required when requesting resubmission',
      });
    }
  });

export type AdminVerifyBusinessInput = z.infer<typeof adminVerifyBusinessSchema>;

export const adminVerifyDocumentSchema = z
  .object({
    status: z.enum(['under_review', 'approved', 'rejected', 'resubmission_required']),
    remarks: z.string().trim().min(3).max(1000).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.status === 'rejected' || data.status === 'resubmission_required') &&
      !data.remarks
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['remarks'],
        message: 'remarks is required when rejecting or requesting resubmission for a document',
      });
    }
  });

export type AdminVerifyDocumentInput = z.infer<typeof adminVerifyDocumentSchema>;

export const objectIdSchema = z.string().regex(OBJECT_ID_REGEX, 'Invalid resource identifier');

export const listBusinessesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
  category: z.enum(BUSINESS_CATEGORIES).optional(),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Validates file signatures (magic bytes) against the declared MIME type to prevent spoofed uploads.
 */
export function verifyFileMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) {
    return false;
  }

  switch (mimeType) {
    case 'application/pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case 'image/webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    default:
      return false;
  }
}
