export const BUSINESS_CATEGORIES = [
  'retail_and_commerce',
  'food_and_beverage',
  'manufacturing_and_industrial',
  'agriculture_and_agritech',
  'healthcare_and_wellness',
  'education_and_training',
  'hospitality_and_tourism',
  'logistics_and_supply_chain',
  'construction_and_real_estate',
  'professional_services',
  'technology_and_it',
  'textiles_and_apparel',
  'automotive_and_mobility',
  'renewable_energy_and_utilities',
  'other',
] as const;

export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

export const BUSINESS_TYPES = [
  'manufacturing',
  'trading',
  'services',
  'retail',
  'wholesale',
  'agriculture',
  'hospitality',
  'healthcare',
  'education',
  'technology',
  'logistics',
  'construction',
  'other',
] as const;

export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const OWNERSHIP_STRUCTURES = [
  'proprietorship',
  'partnership',
  'llp',
  'private_limited',
  'public_limited',
  'one_person_company',
  'other',
] as const;

export type OwnershipStructure = (typeof OWNERSHIP_STRUCTURES)[number];

export const VERIFICATION_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'approved',
  'rejected',
  'resubmission_required',
] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const DOCUMENT_TYPES = [
  'business_registration_certificate',
  'gst_certificate',
  'cin_certificate',
  'llp_agreement',
  'partnership_deed',
  'udyam_certificate',
  'pan_card',
  'owner_identity_proof',
  'address_proof',
  'business_photograph',
  'supporting_document',
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const INVESTOR_DISCLOSABLE_DOCUMENT_TYPES: readonly DocumentType[] = [
  'business_registration_certificate',
  'gst_certificate',
  'cin_certificate',
  'udyam_certificate',
  'business_photograph',
  'supporting_document',
];

export const MULTI_FILE_DOCUMENT_TYPES: readonly DocumentType[] = [
  'business_photograph',
  'supporting_document',
];

export const DOCUMENT_VERIFICATION_STATUSES = [
  'pending',
  'under_review',
  'approved',
  'rejected',
  'resubmission_required',
] as const;

export type DocumentVerificationStatus = (typeof DOCUMENT_VERIFICATION_STATUSES)[number];

export const REPRESENTATIVE_PERMISSIONS = [
  'view',
  'edit_profile',
  'manage_documents',
  'submit_verification',
  'view_financials',
  'manage_financials',
  'view_operations',
  'manage_operations',
] as const;

export type RepresentativePermission = (typeof REPRESENTATIVE_PERMISSIONS)[number];

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedDocumentMimeType = (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];

export const OWNER_ALLOWED_TRANSITIONS: Record<VerificationStatus, readonly VerificationStatus[]> = {
  draft: ['submitted'],
  resubmission_required: ['submitted'],
  submitted: [],
  under_review: [],
  approved: [],
  rejected: [],
};

export const ADMIN_ALLOWED_TRANSITIONS: Record<VerificationStatus, readonly VerificationStatus[]> = {
  draft: [],
  submitted: ['under_review', 'approved', 'rejected', 'resubmission_required'],
  under_review: ['approved', 'rejected', 'resubmission_required'],
  approved: [],
  rejected: [],
  resubmission_required: [],
};

const BASE_MANDATORY_DOCUMENTS: readonly DocumentType[] = [
  'owner_identity_proof',
  'address_proof',
];

export const MANDATORY_DOCUMENTS_BY_STRUCTURE: Record<OwnershipStructure, readonly DocumentType[]> = {
  proprietorship: [...BASE_MANDATORY_DOCUMENTS, 'business_registration_certificate'],
  partnership: [...BASE_MANDATORY_DOCUMENTS, 'partnership_deed'],
  llp: [...BASE_MANDATORY_DOCUMENTS, 'llp_agreement'],
  private_limited: [...BASE_MANDATORY_DOCUMENTS, 'cin_certificate'],
  public_limited: [...BASE_MANDATORY_DOCUMENTS, 'cin_certificate'],
  one_person_company: [...BASE_MANDATORY_DOCUMENTS, 'cin_certificate'],
  other: [...BASE_MANDATORY_DOCUMENTS, 'business_registration_certificate'],
};
