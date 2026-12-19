import { describe, expect, it } from 'vitest';
import { calculateBusinessReadiness } from '../../../src/modules/business-owner/services/profile-completion.service';

const baseBusiness = {
  businessName: 'Green Valley Dairy',
  description: 'Pasteurized milk processing and regional retail distribution center.',
  businessType: 'manufacturing' as const,
  industry: 'Dairy Processing',
  category: 'food_and_beverage' as const,
  ownershipStructure: 'proprietorship' as const,
  address: {
    line1: 'Plot 8, MIDC',
    city: 'Pune',
    district: 'Pune',
    state: 'Maharashtra',
    pinCode: '411001',
    country: 'India',
  },
  contact: {
    email: 'owner@greenvalleydairy.in',
    phone: '+919822001122',
  },
  identifiers: {},
};

describe('calculateBusinessReadiness', () => {
  it('flags missing owner profile and mandatory documents on a fresh draft business', () => {
    const result = calculateBusinessReadiness({
      business: baseBusiness,
      ownerProfile: null,
      documents: [],
    });

    expect(result.isReadyForSubmission).toBe(false);
    expect(result.completionPercentage).toBeLessThan(70);
    const missingFields = result.missingRequirements.map((r) => r.field);
    expect(missingFields).toContain('fullName');
    expect(missingFields).toContain('owner_identity_proof');
    expect(missingFields).toContain('address_proof');
    expect(missingFields).toContain('business_registration_certificate');
  });

  it('reaches 100% and becomes ready for submission when all fields, identifiers, profile, and docs exist', () => {
    const result = calculateBusinessReadiness({
      business: {
        ...baseBusiness,
        identifiers: {
          pan: 'ABCDE1234F',
          gstin: '27ABCDE1234F1Z5',
        },
      },
      ownerProfile: {
        fullName: 'Ramesh Patil',
        contact: {
          primaryEmail: 'ramesh@greenvalleydairy.in',
          primaryPhone: '+919822001122',
        },
        address: {
          line1: '12 MG Road',
          city: 'Pune',
          district: 'Pune',
          state: 'Maharashtra',
          pinCode: '411001',
          country: 'India',
        },
      },
      documents: [
        { documentType: 'owner_identity_proof', verificationStatus: 'pending', isActive: true },
        { documentType: 'address_proof', verificationStatus: 'pending', isActive: true },
        {
          documentType: 'business_registration_certificate',
          verificationStatus: 'pending',
          isActive: true,
        },
      ],
    });

    expect(result.isReadyForSubmission).toBe(true);
    expect(result.completionPercentage).toBe(100);
    expect(result.missingRequirements).toHaveLength(0);
  });
});
