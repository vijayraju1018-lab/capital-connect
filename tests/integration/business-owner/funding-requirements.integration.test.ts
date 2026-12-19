import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import {
  BusinessAuditLogModel,
  BusinessModel,
  businessFinancialReadService,
  businessInvestorReadService,
} from '../../../src/modules/business-owner';
import { updateOwnerInvestorDisclosure } from '../../../src/modules/business-owner/services/investor-integration.service';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

const OWNER_A = { 'x-test-user-id': 'funding-owner-a', 'x-test-user-role': 'business_owner' };
const OWNER_B = { 'x-test-user-id': 'funding-owner-b', 'x-test-user-role': 'business_owner' };
const ADMIN = { 'x-test-user-id': 'funding-admin', 'x-test-user-role': 'admin' };
const INVESTOR = { 'x-test-user-id': 'funding-investor', 'x-test-user-role': 'investor' };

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

describe('Business owner funding requirements (lbi_test)', () => {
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

    const createBusiness = async (ownerId: string, suffix: string, verificationStatus = 'approved') => {
      const business = await BusinessModel.create({
        ownerId,
        businessName: `Funding Test ${suffix}`,
        description: 'Funding workflow business',
        businessType: 'manufacturing',
        industry: 'Manufacturing',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'private_limited',
        address: {
          line1: 'Test street',
          city: 'Pune',
          district: 'Pune',
          state: 'Maharashtra',
          pinCode: '411001',
          country: 'India',
        },
        contact: { email: `${suffix.toLowerCase()}@example.test`, phone: '+911234567890' },
        identifiers: {
          pan: suffix === 'A' ? 'AAACA3333A' : 'AAACA4444A',
          cin: suffix === 'A' ? 'U29100MH2020PTC333333' : 'U29100MH2020PTC444444',
        },
        verificationStatus,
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

  it('creates and updates draft requirements using decimal-string amounts and enforces ownership', async () => {
    const path = `/api/v1/business-owner/businesses/${businessAId}/funding-requirements`;
    const invalidNumber = await request(app)
      .post(path)
      .set(OWNER_A)
      .send({
        fundingAmount: 125.25,
        currency: 'INR',
        purpose: 'Expand production',
        intendedUse: 'Purchase production equipment',
      });
    expect(invalidNumber.status).toBe(422);
    const invalidPrecision = await request(app)
      .post(path)
      .set(OWNER_A)
      .send({
        fundingAmount: '125.001',
        currency: 'INR',
        purpose: 'Expand production',
        intendedUse: 'Purchase production equipment',
      });
    expect(invalidPrecision.status).toBe(422);
    const zeroAmount = await request(app)
      .post(path)
      .set(OWNER_A)
      .send({
        fundingAmount: '0.00',
        currency: 'INR',
        purpose: 'Expand production',
        intendedUse: 'Purchase production equipment',
      });
    expect(zeroAmount.status).toBe(422);

    const created = await request(app)
      .post(path)
      .set(OWNER_A)
      .send({
        fundingAmount: '1250.01',
        currency: 'INR',
        purpose: 'Expand production',
        intendedUse: 'Purchase production equipment',
        supportingBusinessInformation: 'Existing orders exceed current capacity.',
      });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      fundingAmount: '1250.01',
      currency: 'INR',
      status: 'DRAFT',
    });
    const id = created.body.data.id as string;

    const updated = await request(app)
      .patch(`${path}/${id}`)
      .set(OWNER_A)
      .send({ fundingAmount: '0.01', supportingBusinessInformation: null });
    expect(updated.status).toBe(200);
    expect(updated.body.data.fundingAmount).toBe('0.01');
    expect(updated.body.data.supportingBusinessInformation).toBeUndefined();

    expect((await request(app).get(`${path}/${id}`).set(OWNER_B)).status).toBe(403);
    expect((await request(app).get(path).set(OWNER_B)).status).toBe(403);
    expect((await request(app).patch(`${path}/${id}`).set(OWNER_B).send({ purpose: 'Other' })).status)
      .toBe(403);

    const logs = await BusinessAuditLogModel.find({
      businessId: businessAId,
      entityType: 'funding_requirement',
    });
    expect(logs.map((log) => log.action).sort()).toEqual([
      'FUNDING_REQUIREMENT_CREATED',
      'FUNDING_REQUIREMENT_DRAFT_UPDATED',
    ]);

    const second = await request(app)
      .post(path)
      .set(OWNER_A)
      .send({
        fundingAmount: '1.00',
        currency: 'INR',
        purpose: 'Short-term need',
        intendedUse: 'Pay an approved supplier invoice',
      });
    const secondPath = `${path}/${second.body.data.id}`;
    const cancelled = await request(app).post(`${secondPath}/cancel`).set(OWNER_A).send({});
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    expect((await request(app).post(`${secondPath}/cancel`).set(OWNER_A).send({})).status).toBe(409);
  });

  it('enforces owner and admin transitions and records an auditable status history', async () => {
    const collectionPath = `/api/v1/business-owner/businesses/${businessAId}/funding-requirements`;
    const created = await request(app)
      .post(collectionPath)
      .set(OWNER_A)
      .send({
        fundingAmount: '500000.99',
        currency: 'INR',
        purpose: 'Working capital',
        intendedUse: 'Purchase raw materials and fulfill confirmed orders',
      });
    expect(created.status).toBe(201);
    const requirementPath = `${collectionPath}/${created.body.data.id}`;

    const directStatusChange = await request(app)
      .patch(`${requirementPath}/status`)
      .set(OWNER_A)
      .send({ status: 'OPEN' });
    expect(directStatusChange.status).toBe(403);

    const submitted = await request(app).post(`${requirementPath}/submit`).set(OWNER_A).send({});
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.status).toBe('SUBMITTED');

    const cannotEditSubmitted = await request(app)
      .patch(requirementPath)
      .set(OWNER_A)
      .send({ purpose: 'Changed after submission' });
    expect(cannotEditSubmitted.status).toBe(409);

    const cannotSkipReview = await request(app)
      .patch(`${requirementPath}/status`)
      .set(ADMIN)
      .send({ status: 'OPEN' });
    expect(cannotSkipReview.status).toBe(409);

    const underReview = await request(app)
      .patch(`${requirementPath}/status`)
      .set(ADMIN)
      .send({ status: 'UNDER_REVIEW', note: 'Initial review completed' });
    expect(underReview.status).toBe(200);
    const opened = await request(app)
      .patch(`${requirementPath}/status`)
      .set(ADMIN)
      .send({ status: 'OPEN' });
    expect(opened.status).toBe(200);
    expect(opened.body.data.statusHistory.map((entry: { toStatus: string }) => entry.toStatus)).toEqual([
      'DRAFT',
      'SUBMITTED',
      'UNDER_REVIEW',
      'OPEN',
    ]);

    const audit = await BusinessAuditLogModel.find({
      entityId: created.body.data.id,
      entityType: 'funding_requirement',
    });
    expect(audit).toHaveLength(4);
    expect(audit.some((log) => log.action === 'FUNDING_REQUIREMENT_SUBMITTED')).toBe(true);
    expect(audit.filter((log) => log.actorRole === 'admin')).toHaveLength(2);
  });

  it('requires approved business submission and only exposes open requests to opted-in investors', async () => {
    const unverified = await BusinessModel.findById(businessAId);
    if (!unverified) throw new Error('Test business missing');
    unverified.verificationStatus = 'draft';
    await unverified.save();

    const collectionPath = `/api/v1/business-owner/businesses/${businessAId}/funding-requirements`;
    const created = await request(app)
      .post(collectionPath)
      .set(OWNER_A)
      .send({
        fundingAmount: '250.50',
        currency: 'INR',
        purpose: 'Equipment purchase',
        intendedUse: 'Replace outdated manufacturing equipment',
      });
    expect(created.status).toBe(201);
    const requirementPath = `${collectionPath}/${created.body.data.id}`;
    expect((await request(app).post(`${requirementPath}/submit`).set(OWNER_A).send({})).status)
      .toBe(409);

    unverified.verificationStatus = 'approved';
    await unverified.save();
    expect((await request(app).post(`${requirementPath}/submit`).set(OWNER_A).send({})).status)
      .toBe(200);
    expect(
      (
        await request(app)
          .patch(`${requirementPath}/status`)
          .set(ADMIN)
          .send({ status: 'UNDER_REVIEW' })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .patch(`${requirementPath}/status`)
          .set(ADMIN)
          .send({ status: 'OPEN' })
      ).status
    ).toBe(200);

    const investorActor = {
      userId: INVESTOR['x-test-user-id'],
      role: 'investor' as const,
    };
    await expect(
      businessInvestorReadService.listOpenFundingRequirements({
        businessId: businessAId,
        actor: investorActor,
      })
    ).rejects.toMatchObject({ code: 'BUSINESS_NOT_FOUND' });

    await updateOwnerInvestorDisclosure({
      businessId: businessAId,
      actor: { userId: OWNER_A['x-test-user-id'], role: 'business_owner' },
      updates: { profileDiscoverable: true },
    });
    const openRequirements = await businessInvestorReadService.listOpenFundingRequirements({
      businessId: businessAId,
      actor: investorActor,
    });
    expect(openRequirements).toHaveLength(1);
    expect(openRequirements[0]).toMatchObject({
      fundingAmount: '250.50',
      purpose: 'Equipment purchase',
    });
    expect(openRequirements[0]).not.toHaveProperty('ownerId');

    await expect(
      businessInvestorReadService.listOpenFundingRequirements({
        businessId: businessAId,
        actor: { userId: OWNER_B['x-test-user-id'], role: 'business_owner' },
      })
    ).rejects.toMatchObject({ code: 'FORBIDDEN_ROLE' });
    await expect(
      businessFinancialReadService.getApprovedBusinessFinancialSummary(
        businessAId,
        investorActor
      )
    ).rejects.toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
  });
});
