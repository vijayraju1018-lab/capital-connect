import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import {
  BusinessAuditLogModel,
  BusinessDocumentRecordModel,
  BusinessModel,
  businessFinancialReadService,
  businessInvestorReadService,
  businessReadService,
} from '../../../src/modules/business-owner';
import {
  getInvestorFinancialSummary,
  updateInvestorDocumentDisclosure,
  updateOwnerInvestorDisclosure,
} from '../../../src/modules/business-owner/services/investor-integration.service';
import { DocumentStorageProvider } from '../../../src/modules/business-owner/storage/document-storage.interface';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

const OWNER_A = { 'x-test-user-id': 'investor-disclosure-owner-a', 'x-test-user-role': 'business_owner' };
const OWNER_B = { 'x-test-user-id': 'investor-disclosure-owner-b', 'x-test-user-role': 'business_owner' };
const INVESTOR = { 'x-test-user-id': 'investor-disclosure-investor', 'x-test-user-role': 'investor' };

function createTestAuthMiddleware(): AuthMiddlewareContract {
  return {
    authenticate: (req, _res, next) => {
      const userId = req.header('x-test-user-id');
      const role = req.header('x-test-user-role') as UserRole | undefined;
      if (!userId || !role) {
        next(new UnauthorizedError('Missing test auth headers', 'UNAUTHORIZED'));
        return;
      }
      req.user = { userId, role, email: `${userId}@example.test` };
      next();
    },
    authorizeRoles: (...roles) => (req, _res, next) => {
      if (!req.user) {
        next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
        return;
      }
      if (!roles.includes(req.user.role)) {
        next(new ForbiddenError('Insufficient role permissions', 'FORBIDDEN_ROLE'));
        return;
      }
      next();
    },
  };
}

const storage: DocumentStorageProvider = {
  providerName: 'test-storage',
  save: async () => {
    throw new Error('Not used by this test');
  },
  readBuffer: async (storageKey) => Buffer.from(`document:${storageKey}`),
  delete: async () => undefined,
};

describe('Business owner investor disclosure integration (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let app: ReturnType<typeof createApp>;
  let businessAId: string;
  let businessBId: string;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    expect(mongoose.connection.name).toBe('lbi_test');
    app = createApp({ routerOptions: { auth: createTestAuthMiddleware() } });
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));

    const createBusiness = async (ownerId: string, suffix: string) => {
      const business = await BusinessModel.create({
        ownerId,
        businessName: `Disclosure Test ${suffix}`,
        description: 'Public-safe business summary for testing.',
        businessType: 'manufacturing',
        industry: 'Industrial Manufacturing',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Confidential street address',
          city: 'Pune',
          district: 'Pune',
          state: 'Maharashtra',
          pinCode: '411001',
          country: 'India',
        },
        contact: { email: 'private@example.test', phone: '+911234567890' },
        identifiers: {
          pan: suffix === 'A' ? 'AAACA1111A' : 'AAACA2222A',
          cin: suffix === 'A' ? 'U29100MH2020PTC111111' : 'U29100MH2020PTC222222',
        },
        verificationStatus: 'approved',
      });
      return business._id.toString();
    };

    businessAId = await createBusiness(OWNER_A['x-test-user-id'], 'A');
    businessBId = await createBusiness(OWNER_B['x-test-user-id'], 'B');
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  it('keeps the approved business profile private until owner opt-in and returns only safe fields', async () => {
    expect(await businessReadService.getApprovedBusinessSummary(businessAId)).toBeNull();

    await updateOwnerInvestorDisclosure({
      businessId: businessAId,
      actor: {
        userId: OWNER_A['x-test-user-id'],
        role: 'business_owner',
      },
      updates: { profileDiscoverable: true },
    });

    const profile = await businessReadService.getApprovedBusinessSummary(businessAId);
    expect(profile).toEqual({
      businessId: businessAId,
      businessName: 'Disclosure Test A',
      description: 'Public-safe business summary for testing.',
      businessType: 'manufacturing',
      industry: 'Industrial Manufacturing',
      category: 'manufacturing_and_industrial',
      verificationStatus: 'approved',
      location: { city: 'Pune', district: 'Pune', state: 'Maharashtra' },
    });
    expect(profile).not.toHaveProperty('ownerId');
    expect(profile).not.toHaveProperty('contact');
    expect(profile).not.toHaveProperty('identifiers');
    expect(profile).not.toHaveProperty('ownershipStructure');
    expect(profile).not.toHaveProperty('verification');
  });

  it('requires an authenticated investor and explicit opt-in before sharing financial summaries', async () => {
    const investorActor = { userId: INVESTOR['x-test-user-id'], role: 'investor' as const };
    await updateOwnerInvestorDisclosure({
      businessId: businessAId,
      actor: { userId: OWNER_A['x-test-user-id'], role: 'business_owner' },
      updates: { profileDiscoverable: true },
    });

    await expect(
      businessFinancialReadService.getApprovedBusinessFinancialSummary(
        businessAId,
        { userId: OWNER_A['x-test-user-id'], role: 'business_owner' }
      )
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ROLE' });
    await expect(
      businessFinancialReadService.getApprovedBusinessFinancialSummary(
        businessAId,
        investorActor
      )
    ).rejects.toMatchObject({ code: 'BUSINESS_NOT_FOUND' });

    await updateOwnerInvestorDisclosure({
      businessId: businessAId,
      actor: { userId: OWNER_A['x-test-user-id'], role: 'business_owner' },
      updates: { financialSummaryEnabled: true },
    });
    const summary = await businessFinancialReadService.getApprovedBusinessFinancialSummary(
      businessAId,
      investorActor
    );
    expect(summary).toMatchObject({
      businessId: businessAId,
      currency: 'INR',
      profitAndLoss: { totalRevenue: '0.00', totalExpenses: '0.00', netProfit: '0.00' },
      cashFlow: {
        cashInflows: '0.00',
        cashOutflows: '0.00',
        netCashFlow: '0.00',
        closingCashBalance: '0.00',
      },
    });
    await updateOwnerInvestorDisclosure({
      businessId: businessAId,
      actor: { userId: OWNER_A['x-test-user-id'], role: 'business_owner' },
      updates: { financialSummaryEnabled: false },
    });
    await expect(
      businessFinancialReadService.getApprovedBusinessFinancialSummary(
        businessAId,
        investorActor
      )
    ).rejects.toMatchObject({ code: 'BUSINESS_NOT_FOUND' });

    await expect(
      getInvestorFinancialSummary({
        businessId: businessAId,
        actor: { userId: OWNER_B['x-test-user-id'], role: 'business_owner' },
      })
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ROLE' });
  });

  it('keeps investor documents hidden until explicit owner approval and verified eligibility', async () => {
    await updateOwnerInvestorDisclosure({
      businessId: businessAId,
      actor: { userId: OWNER_A['x-test-user-id'], role: 'business_owner' },
      updates: { profileDiscoverable: true },
    });
    const eligible = await BusinessDocumentRecordModel.create({
      businessId: businessAId,
      ownerId: OWNER_A['x-test-user-id'],
      documentType: 'business_registration_certificate',
      title: 'Registration certificate',
      fileMetadata: {
        originalFileName: 'registration.pdf',
        storedFileName: 'stored.pdf',
        storageKey: 'private/storage/key',
        storageProvider: 'test-storage',
        mimeType: 'application/pdf',
        sizeBytes: 120,
        sha256Checksum: 'a'.repeat(64),
      },
      verificationStatus: 'approved',
      version: 1,
      uploadedBy: OWNER_A['x-test-user-id'],
      isActive: true,
    });
    const privateDoc = await BusinessDocumentRecordModel.create({
      businessId: businessAId,
      ownerId: OWNER_A['x-test-user-id'],
      documentType: 'owner_identity_proof',
      title: 'Owner ID',
      fileMetadata: {
        originalFileName: 'owner-id.pdf',
        storedFileName: 'owner-id.pdf',
        storageKey: 'private/id/key',
        storageProvider: 'test-storage',
        mimeType: 'application/pdf',
        sizeBytes: 100,
        sha256Checksum: 'b'.repeat(64),
      },
      verificationStatus: 'approved',
      version: 1,
      uploadedBy: OWNER_A['x-test-user-id'],
      isActive: true,
    });
    const incompleteLegacyApproval = await BusinessDocumentRecordModel.create({
      businessId: businessAId,
      ownerId: OWNER_A['x-test-user-id'],
      documentType: 'business_registration_certificate',
      title: 'Incomplete legacy approval',
      fileMetadata: {
        originalFileName: 'legacy.pdf',
        storedFileName: 'legacy.pdf',
        storageKey: 'private/legacy/key',
        storageProvider: 'test-storage',
        mimeType: 'application/pdf',
        sizeBytes: 120,
        sha256Checksum: 'c'.repeat(64),
      },
      verificationStatus: 'approved',
      investorDisclosure: { approved: true },
      version: 1,
      uploadedBy: OWNER_A['x-test-user-id'],
      isActive: true,
    });
    const actor = { userId: INVESTOR['x-test-user-id'], role: 'investor' as const };

    expect(
      await businessInvestorReadService.listApprovedDocuments({
        businessId: businessAId,
        actor,
      })
    ).toHaveLength(0);
    await expect(
      businessInvestorReadService.readApprovedDocument({
        businessId: businessAId,
        documentId: incompleteLegacyApproval._id.toString(),
        actor,
        storage,
      })
    ).rejects.toMatchObject({ code: 'DOCUMENT_NOT_FOUND' });

    await expect(
      businessInvestorReadService.readApprovedDocument({
        businessId: businessAId,
        documentId: privateDoc._id.toString(),
        actor,
        storage,
      })
    ).rejects.toMatchObject({ code: 'DOCUMENT_NOT_FOUND' });
    await expect(
      updateInvestorDocumentDisclosure({
        businessId: businessAId,
        documentId: privateDoc._id.toString(),
        approved: true,
        actor: { userId: OWNER_A['x-test-user-id'], role: 'business_owner' },
      })
    ).rejects.toMatchObject({ code: 'DOCUMENT_NOT_DISCLOSABLE' });

    await updateInvestorDocumentDisclosure({
      businessId: businessAId,
      documentId: eligible._id.toString(),
      approved: true,
      actor: { userId: OWNER_A['x-test-user-id'], role: 'business_owner' },
    });
    const docs = await businessInvestorReadService.listApprovedDocuments({
      businessId: businessAId,
      actor,
    });
    expect(docs).toHaveLength(1);
    expect(docs[0]).not.toHaveProperty('storageKey');
    expect(docs[0]).not.toHaveProperty('ownerId');
    expect(docs[0]).not.toHaveProperty('uploadedBy');

    const content = await businessInvestorReadService.readApprovedDocument({
      businessId: businessAId,
      documentId: eligible._id.toString(),
      actor,
      storage,
    });
    expect(content.buffer.toString()).toBe('document:private/storage/key');
    expect(content).not.toHaveProperty('storageKey');
  });

  it('restricts disclosure settings to the primary owner and audits accepted changes', async () => {
    const path = `/api/v1/business-owner/businesses/${businessAId}/investor-disclosure`;
    expect((await request(app).get(path)).status).toBe(401);
    expect((await request(app).patch(path).set(INVESTOR).send({ profileDiscoverable: true })).status)
      .toBe(403);
    expect((await request(app).patch(path).set(OWNER_B).send({ profileDiscoverable: true })).status)
      .toBe(403);

    const updated = await request(app)
      .patch(path)
      .set(OWNER_A)
      .send({ profileDiscoverable: true, financialSummaryEnabled: true });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toEqual({
      profileDiscoverable: true,
      financialSummaryEnabled: true,
    });

    const invalid = await request(app)
      .patch(path)
      .set(OWNER_A)
      .send({ profileDiscoverable: 'yes', unknownDisclosure: true });
    expect(invalid.status).toBe(422);

    const logs = await BusinessAuditLogModel.find({
      businessId: businessAId,
      action: 'INVESTOR_DISCLOSURE_SETTINGS_UPDATED',
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].actorUserId).toBe(OWNER_A['x-test-user-id']);
    expect(logs[0].entityType).toBe('investor_disclosure');
  });

  it('returns only disclosure events to the primary owner through the history API', async () => {
    const settingsPath = `/api/v1/business-owner/businesses/${businessAId}/investor-disclosure`;
    await request(app)
      .patch(settingsPath)
      .set(OWNER_A)
      .send({ profileDiscoverable: true });
    await request(app)
      .patch(settingsPath)
      .set(OWNER_A)
      .send({ profileDiscoverable: false });

    const historyPath = `${settingsPath}/history`;
    const history = await request(app).get(historyPath).set(OWNER_A);
    expect(history.status).toBe(200);
    expect(history.body.data).toHaveLength(2);
    expect(history.body.data.every((entry: { action: string }) =>
      entry.action === 'INVESTOR_DISCLOSURE_SETTINGS_UPDATED'
    )).toBe(true);
    expect(history.body.meta.pagination.total).toBe(2);
    expect(await businessReadService.getApprovedBusinessSummary(businessAId)).toBeNull();

    expect((await request(app).get(historyPath).set(OWNER_B)).status).toBe(403);
    expect((await request(app).get(historyPath).set(INVESTOR)).status).toBe(403);
  });

  it('prevents disclosures and document access across business IDs', async () => {
    await updateOwnerInvestorDisclosure({
      businessId: businessAId,
      actor: { userId: OWNER_A['x-test-user-id'], role: 'business_owner' },
      updates: { profileDiscoverable: true, financialSummaryEnabled: true },
    });
    expect(await businessReadService.getApprovedBusinessSummary(businessBId)).toBeNull();
    await expect(
      businessInvestorReadService.listApprovedDocuments({
        businessId: businessBId,
        actor: { userId: INVESTOR['x-test-user-id'], role: 'investor' },
      })
    ).rejects.toMatchObject({ code: 'BUSINESS_NOT_FOUND' });

    await expect(
      updateOwnerInvestorDisclosure({
        businessId: businessAId,
        actor: { userId: OWNER_B['x-test-user-id'], role: 'business_owner' },
        updates: { profileDiscoverable: false },
      })
    ).rejects.toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
  });
});
