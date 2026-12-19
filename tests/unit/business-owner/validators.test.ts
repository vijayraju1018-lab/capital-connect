import { describe, expect, it } from 'vitest';
import {
  registerBusinessSchema,
  verifyFileMagicBytes,
} from '../../../src/modules/business-owner/validators/business-owner.validators';

const baseAddress = {
  line1: '14 Industrial Estate Road',
  city: 'Bengaluru',
  district: 'Bengaluru Urban',
  state: 'Karnataka',
  pinCode: '560001',
};

const baseContact = {
  email: 'contact@acmefoods.in',
  phone: '+919876543210',
};

describe('Business Owner Validators', () => {
  it('accepts a valid proprietorship registration with GSTIN, Udyam, and PAN', () => {
    const result = registerBusinessSchema.safeParse({
      businessName: 'Acme Spice Mills',
      description: 'Cold-pressed spice grinding and packaged food manufacturing unit.',
      businessType: 'manufacturing',
      industry: 'Food Processing',
      category: 'food_and_beverage',
      ownershipStructure: 'proprietorship',
      address: baseAddress,
      contact: baseContact,
      identifiers: {
        gstin: '29abcde1234f1z5',
        udyamNumber: 'udyam-ka-01-0012345',
        pan: 'abcde1234f',
      },
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.identifiers?.gstin).toBe('29ABCDE1234F1Z5');
      expect(result.data.identifiers?.udyamNumber).toBe('UDYAM-KA-01-0012345');
      expect(result.data.identifiers?.pan).toBe('ABCDE1234F');
    }
  });

  it('requires CIN for private_limited ownership structure', () => {
    const result = registerBusinessSchema.safeParse({
      businessName: 'Acme Tech Pvt Ltd',
      description: 'Industrial IoT automation and predictive maintenance hardware.',
      businessType: 'technology',
      industry: 'Industrial Automation',
      category: 'technology_and_it',
      ownershipStructure: 'private_limited',
      address: baseAddress,
      contact: baseContact,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const paths = result.error.issues.map((i) => i.path.join('.'));
      expect(paths).toContain('identifiers.cin');
    }
  });

  it('requires LLPIN for llp ownership structure', () => {
    const missingLlpin = registerBusinessSchema.safeParse({
      businessName: 'Acme Logistics LLP',
      description: 'Regional cold-chain warehousing and freight distribution service.',
      businessType: 'logistics',
      industry: 'Cold Chain',
      category: 'logistics_and_supply_chain',
      ownershipStructure: 'llp',
      address: baseAddress,
      contact: baseContact,
    });

    expect(missingLlpin.success).toBe(false);

    const validLlp = registerBusinessSchema.safeParse({
      businessName: 'Acme Logistics LLP',
      description: 'Regional cold-chain warehousing and freight distribution service.',
      businessType: 'logistics',
      industry: 'Cold Chain',
      category: 'logistics_and_supply_chain',
      ownershipStructure: 'llp',
      address: baseAddress,
      contact: baseContact,
      identifiers: {
        llpin: 'AAA-1234',
      },
    });

    expect(validLlp.success).toBe(true);
  });

  it('rejects malformed GSTIN, CIN, and PIN code', () => {
    const result = registerBusinessSchema.safeParse({
      businessName: 'Invalid Corp',
      description: 'Testing strict validation of Indian statutory identifiers.',
      businessType: 'services',
      industry: 'Consulting',
      category: 'professional_services',
      ownershipStructure: 'private_limited',
      address: {
        ...baseAddress,
        pinCode: '000123',
      },
      contact: baseContact,
      identifiers: {
        gstin: 'BADGSTIN',
        cin: 'BADCIN',
      },
    });

    expect(result.success).toBe(false);
  });

  it('verifies file magic bytes for PDF, PNG, JPEG, and WEBP and rejects spoofed files', () => {
    const pdfBuf = Buffer.from('%PDF-1.7 sample content');
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const webpBuf = Buffer.from('RIFF\x00\x00\x00\x00WEBP');
    const spoofedBuf = Buffer.from('<html>not a pdf</html>');

    expect(verifyFileMagicBytes(pdfBuf, 'application/pdf')).toBe(true);
    expect(verifyFileMagicBytes(pngBuf, 'image/png')).toBe(true);
    expect(verifyFileMagicBytes(jpgBuf, 'image/jpeg')).toBe(true);
    expect(verifyFileMagicBytes(webpBuf, 'image/webp')).toBe(true);
    expect(verifyFileMagicBytes(spoofedBuf, 'application/pdf')).toBe(false);
    expect(verifyFileMagicBytes(pngBuf, 'application/pdf')).toBe(false);
  });
});
