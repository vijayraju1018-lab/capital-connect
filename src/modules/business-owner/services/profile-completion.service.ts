import {
  DocumentType,
  MANDATORY_DOCUMENTS_BY_STRUCTURE,
} from '../constants/business.constants';
import {
  BusinessDocumentModel,
  BusinessOwnerProfileDocument,
  BusinessUploadedDocument,
} from '../models';

export interface MissingRequirement {
  section: 'business_details' | 'identifiers' | 'owner_profile' | 'documents';
  field: string;
  message: string;
  required: boolean;
}

export interface SectionCompletion {
  completed: number;
  total: number;
  percentage: number;
}

export interface BusinessReadinessSummary {
  completionPercentage: number;
  isReadyForSubmission: boolean;
  sections: {
    businessDetails: SectionCompletion;
    identifiers: SectionCompletion;
    ownerProfile: SectionCompletion;
    documents: SectionCompletion;
  };
  missingRequirements: MissingRequirement[];
}

function toSectionCompletion(completed: number, total: number): SectionCompletion {
  if (total <= 0) {
    return { completed: 0, total: 0, percentage: 100 };
  }
  return {
    completed,
    total,
    percentage: Math.round((completed / total) * 100),
  };
}

/**
 * Computes profile/registration completion percentage and missing verification requirements.
 */
export function calculateBusinessReadiness(params: {
  business: Pick<
    BusinessDocumentModel,
    | 'businessName'
    | 'description'
    | 'businessType'
    | 'industry'
    | 'category'
    | 'ownershipStructure'
    | 'address'
    | 'contact'
    | 'identifiers'
  >;
  ownerProfile: Pick<BusinessOwnerProfileDocument, 'fullName' | 'contact' | 'address'> | null;
  documents: Array<Pick<BusinessUploadedDocument, 'documentType' | 'verificationStatus' | 'isActive'>>;
}): BusinessReadinessSummary {
  const { business, ownerProfile, documents } = params;
  const missingRequirements: MissingRequirement[] = [];

  // 1. Business details checks (7 checks)
  const businessChecks: Array<{ ok: boolean; field: string; message: string }> = [
    { ok: Boolean(business.businessName), field: 'businessName', message: 'Business name is required' },
    { ok: Boolean(business.description), field: 'description', message: 'Business description is required' },
    {
      ok: Boolean(business.businessType && business.industry && business.category),
      field: 'classification',
      message: 'Business type, industry, and category are required',
    },
    { ok: Boolean(business.ownershipStructure), field: 'ownershipStructure', message: 'Ownership structure is required' },
    {
      ok: Boolean(
        business.address?.line1 &&
          business.address?.city &&
          business.address?.district &&
          business.address?.state &&
          business.address?.pinCode
      ),
      field: 'address',
      message: 'Complete business address including state, district, city, and PIN code is required',
    },
    { ok: Boolean(business.contact?.email), field: 'contact.email', message: 'Business email is required' },
    { ok: Boolean(business.contact?.phone), field: 'contact.phone', message: 'Business phone is required' },
  ];

  let businessDone = 0;
  for (const check of businessChecks) {
    if (check.ok) {
      businessDone += 1;
    } else {
      missingRequirements.push({
        section: 'business_details',
        field: check.field,
        message: check.message,
        required: true,
      });
    }
  }

  // 2. Conditional & recommended identifiers
  const structure = business.ownershipStructure;
  let idTotal = 2; // PAN/GSTIN or Udyam recommended/applicable
  let idDone = 0;

  if (structure === 'private_limited' || structure === 'public_limited' || structure === 'one_person_company') {
    idTotal += 1;
    if (business.identifiers?.cin) {
      idDone += 1;
    } else {
      missingRequirements.push({
        section: 'identifiers',
        field: 'identifiers.cin',
        message: `CIN is required for ${structure} businesses`,
        required: true,
      });
    }
  } else if (structure === 'llp') {
    idTotal += 1;
    if (business.identifiers?.llpin) {
      idDone += 1;
    } else {
      missingRequirements.push({
        section: 'identifiers',
        field: 'identifiers.llpin',
        message: 'LLPIN is required for LLP businesses',
        required: true,
      });
    }
  }

  if (business.identifiers?.pan) {
    idDone += 1;
  } else {
    missingRequirements.push({
      section: 'identifiers',
      field: 'identifiers.pan',
      message: 'Business or proprietor PAN is recommended for verification',
      required: false,
    });
  }

  if (business.identifiers?.gstin || business.identifiers?.udyamNumber) {
    idDone += 1;
  } else {
    missingRequirements.push({
      section: 'identifiers',
      field: 'identifiers.gstinOrUdyam',
      message: 'GSTIN or Udyam Registration Number is recommended when applicable',
      required: false,
    });
  }

  // 3. Owner profile checks (3 required, 1 recommended)
  const ownerTotal = 4;
  let ownerDone = 0;

  if (ownerProfile?.fullName) {
    ownerDone += 1;
  } else {
    missingRequirements.push({
      section: 'owner_profile',
      field: 'fullName',
      message: 'Owner full name must be completed in owner profile',
      required: true,
    });
  }

  if (ownerProfile?.contact?.primaryEmail) {
    ownerDone += 1;
  } else {
    missingRequirements.push({
      section: 'owner_profile',
      field: 'contact.primaryEmail',
      message: 'Owner primary email must be completed in owner profile',
      required: true,
    });
  }

  if (ownerProfile?.contact?.primaryPhone) {
    ownerDone += 1;
  } else {
    missingRequirements.push({
      section: 'owner_profile',
      field: 'contact.primaryPhone',
      message: 'Owner primary phone must be completed in owner profile',
      required: true,
    });
  }

  if (ownerProfile?.address?.pinCode) {
    ownerDone += 1;
  } else {
    missingRequirements.push({
      section: 'owner_profile',
      field: 'address',
      message: 'Owner residential/correspondence address is recommended',
      required: false,
    });
  }

  // 4. Mandatory documents per ownership structure
  const mandatoryDocs = MANDATORY_DOCUMENTS_BY_STRUCTURE[structure];
  const uploadedTypes = new Set<DocumentType>(
    documents
      .filter((doc) => doc.isActive && doc.verificationStatus !== 'rejected')
      .map((doc) => doc.documentType)
  );

  let docsDone = 0;
  for (const requiredType of mandatoryDocs) {
    if (uploadedTypes.has(requiredType)) {
      docsDone += 1;
    } else {
      missingRequirements.push({
        section: 'documents',
        field: requiredType,
        message: `Mandatory document "${requiredType}" has not been uploaded`,
        required: true,
      });
    }
  }

  const totalChecks = businessChecks.length + idTotal + ownerTotal + mandatoryDocs.length;
  const completedChecks = businessDone + idDone + ownerDone + docsDone;
  const completionPercentage = Math.round((completedChecks / totalChecks) * 100);
  const isReadyForSubmission = missingRequirements.every((item) => !item.required);

  return {
    completionPercentage,
    isReadyForSubmission,
    sections: {
      businessDetails: toSectionCompletion(businessDone, businessChecks.length),
      identifiers: toSectionCompletion(idDone, idTotal),
      ownerProfile: toSectionCompletion(ownerDone, ownerTotal),
      documents: toSectionCompletion(docsDone, mandatoryDocs.length),
    },
    missingRequirements,
  };
}
