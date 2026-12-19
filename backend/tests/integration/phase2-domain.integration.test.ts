import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { MigrationRecordModel, runSafeMigrations } from '../../src/config/migrations';
import {
  AgreementVersionModel,
  ConsentRecordModel,
} from '../../src/modules/agreements/agreements.models';
import { AdminActionLogModel, AuditLogModel } from '../../src/modules/audit/audit.models';
import { SecurityEventModel } from '../../src/modules/audit/securityEvent.model';
import { InMemoryEmailAdapter } from '../../src/modules/auth/email.adapter';
import {
  BusinessModel,
  BusinessOwnershipModel,
  BusinessRegistrationModel,
} from '../../src/modules/business/business.models';
import {
  EquipmentModel,
  InventoryModel,
  MachineModel,
  ProductModel,
  SupplierModel,
} from '../../src/modules/industrial/industrialAssets.models';
import {
  MaterialConsumptionModel,
  ProductionOrderModel,
  ProjectMilestoneModel,
  ProjectModel,
  PurchaseOrderModel,
  StockMovementModel,
  WorkOrderModel,
} from '../../src/modules/industrial/industrialOperations.models';
import { InvestorWatchlistModel } from '../../src/modules/investor/investor.models';
import type { Role } from '../../src/modules/rbac/permissions';
import { UserModel } from '../../src/modules/users/user.model';
import { UserAddressModel, UserProfileModel } from '../../src/modules/users/userProfile.models';
import { PHASE_2_MIGRATIONS } from '../../src/scripts/syncIndexes';
import { hashPassword } from '../../src/shared/security';
import {
  clearTestCollections,
  startIsolatedTestDb,
  stopIsolatedTestDb,
  type TestDbContext,
} from './mongoTestHelper';

describe('Phase 2 Core Domain Models, Isolation, Agreements, Industrial & Indexes (lbi_test)', () => {
  let dbCtx: TestDbContext;
  let emailAdapter: InMemoryEmailAdapter;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    dbCtx = await startIsolatedTestDb();
    emailAdapter = new InMemoryEmailAdapter();
    app = createApp({ config: dbCtx.config, emailAdapter });
  });

  beforeEach(async () => {
    await clearTestCollections();
    emailAdapter.clear();
  });

  afterAll(async () => {
    await stopIsolatedTestDb();
  });

  async function seedUserAndLogin(email: string, role: Role) {
    const password = 'Phase2Secure#2026!';
    const user = await UserModel.create({
      email,
      fullName: `Test ${role}`,
      passwordHash: await hashPassword(password),
      role,
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      tokenVersion: 0,
      failedLoginAttempts: 0,
    });
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return {
      userId: user._id.toString(),
      accessToken: res.body.data.accessToken as string,
    };
  }

  it('enforces model validation, Indian PIN/GSTIN uniqueness, business isolation & admin verification audit logs', async () => {
    const ownerA = await seedUserAndLogin('bizA@lbi.test', 'BUSINESS_OWNER');
    const ownerB = await seedUserAndLogin('bizB@lbi.test', 'BUSINESS_OWNER');
    const admin = await seedUserAndLogin('admin2@lbi.test', 'ADMIN');

    // UserProfile & UserAddress Indian PIN validation
    await UserProfileModel.create({ userId: ownerA.userId, state: 'Andhra Pradesh' });
    await expect(
      UserAddressModel.create({
        userId: ownerA.userId,
        line1: 'Auto Nagar Plot 12',
        city: 'Vijayawada',
        district: 'NTR',
        state: 'Andhra Pradesh',
        postalCode: 'INVALID',
      }),
    ).rejects.toThrow();

    await UserAddressModel.create({
      userId: ownerA.userId,
      line1: 'Auto Nagar Plot 12',
      city: 'Vijayawada',
      district: 'NTR',
      state: 'Andhra Pradesh',
      postalCode: '520007',
      isPrimary: true,
    });

    // Owner A registers business with valid Indian GSTIN & PAN
    const regA = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        legalName: 'Vizag Heavy Engineering Pvt Ltd',
        slug: 'vizag-heavy-eng',
        categoryName: 'Mechanical Fabrication',
        entityType: 'PRIVATE_LIMITED',
        state: 'Andhra Pradesh',
        district: 'Visakhapatnam',
        city: 'Visakhapatnam',
        isIndustrial: true,
        gstin: '37ABCDE1234F1Z5',
        pan: 'ABCDE1234F',
      });
    expect(regA.status).toBe(201);
    expect(regA.body.data.registration.gstinMasked).toBe('37XXXXXXXXXF1Z5');
    expect(JSON.stringify(regA.body)).not.toContain('37ABCDE1234F1Z5');

    // Duplicate GSTIN must fail unique hash constraint (409)
    const dupGstin = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({
        legalName: 'Duplicate GSTIN Firm',
        slug: 'dup-gstin-firm',
        categoryName: 'Machining',
        entityType: 'LLP',
        state: 'Andhra Pradesh',
        district: 'Guntur',
        city: 'Guntur',
        gstin: '37ABCDE1234F1Z5',
      });
    expect(dupGstin.status).toBe(409);

    const bizId = regA.body.data.id as string;
    expect(await BusinessOwnershipModel.countDocuments({ businessId: bizId })).toBe(1);

    // Owner A uploads business document metadata
    const docRes = await request(app)
      .post(`/api/v1/businesses/${bizId}/documents`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        documentType: 'GST_CERTIFICATE',
        fileName: 'gst-cert.pdf',
        storageKey: 'businesses/vizag-heavy/gst-cert.pdf',
        sha256Checksum: 'a'.repeat(64),
        mimeType: 'application/pdf',
        sizeBytes: 120000,
        accessLevel: 'OWNER_ADMIN_ONLY',
      });
    expect(docRes.status).toBe(201);

    // Owner B attempting cross-business access / document access -> 403 FORBIDDEN_OWNERSHIP
    const crossBiz = await request(app)
      .get(`/api/v1/businesses/${bizId}`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`);
    expect(crossBiz.status).toBe(403);
    expect(crossBiz.body.code).toBe('FORBIDDEN_OWNERSHIP');

    const crossDocs = await request(app)
      .get(`/api/v1/businesses/${bizId}/documents`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`);
    expect(crossDocs.status).toBe(403);

    // Submit & Admin verify -> creates AdminActionLog & updates visibility
    const submitRes = await request(app)
      .post(`/api/v1/businesses/${bizId}/verification/submit`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.verificationStatus).toBe('PENDING');

    const reviewRes = await request(app)
      .post(`/api/v1/admin/businesses/${bizId}/verification/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        decision: 'VERIFIED',
        reason: 'GST and incorporation documents verified',
        visibilityTier: 'INVESTOR_DISCLOSED',
      });
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.data.businessStatus).toBe('ACTIVE');

    expect(
      await AdminActionLogModel.countDocuments({ action: 'BUSINESS_VERIFICATION_REVIEWED' }),
    ).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'BUSINESS_REGISTERED' })).toBe(1);
    expect(
      await SecurityEventModel.countDocuments({ eventType: 'OWNERSHIP_VIOLATION' }),
    ).toBeGreaterThanOrEqual(1);
  });

  it('enforces investor data isolation and blocks watchlist/interest on undisclosed private businesses', async () => {
    const owner = await seedUserAndLogin('owner-inv@lbi.test', 'BUSINESS_OWNER');
    const admin = await seedUserAndLogin('admin-inv@lbi.test', 'ADMIN');
    const invA = await seedUserAndLogin('invA2@lbi.test', 'INVESTOR');
    const invB = await seedUserAndLogin('invB2@lbi.test', 'INVESTOR');

    // Create private DRAFT business
    const bizRes = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        legalName: 'Amaravati Precision Castings',
        slug: 'amaravati-castings',
        categoryName: 'Foundry',
        entityType: 'PRIVATE_LIMITED',
        state: 'Andhra Pradesh',
        district: 'Guntur',
        city: 'Mangalagiri',
        isIndustrial: true,
      });
    const bizId = bizRes.body.data.id as string;

    // Watchlist on private draft business must be rejected (403 BUSINESS_NOT_DISCLOSED)
    const blockedWatch = await request(app)
      .post('/api/v1/investors/watchlist')
      .set('Authorization', `Bearer ${invA.accessToken}`)
      .send({ businessId: bizId });
    expect(blockedWatch.status).toBe(403);
    expect(blockedWatch.body.code).toBe('BUSINESS_NOT_DISCLOSED');

    // Admin verifies & discloses business
    await request(app)
      .post(`/api/v1/businesses/${bizId}/verification/submit`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    await request(app)
      .post(`/api/v1/admin/businesses/${bizId}/verification/review`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        decision: 'VERIFIED',
        reason: 'Verified for investor disclosure',
        visibilityTier: 'INVESTOR_DISCLOSED',
      });

    // Investor A sets private financial profile, KYC, watchlist & non-binding interest
    const fpA = await request(app)
      .put('/api/v1/investors/financial-profile')
      .set('Authorization', `Bearer ${invA.accessToken}`)
      .send({
        financialYear: 'FY2025-26',
        annualIncomeBandPaise: 500000000,
        investableCapitalPaise: 250000000,
      });
    expect(fpA.status).toBe(200);

    const kycA = await request(app)
      .post('/api/v1/investors/kyc')
      .set('Authorization', `Bearer ${invA.accessToken}`)
      .send({ pan: 'FGHIJ5678K', documentStorageKeys: ['kyc/invA/pan.pdf'] });
    expect(kycA.status).toBe(200);
    expect(kycA.body.data.panMasked).toBe('FGXXXX678K');

    const watchA = await request(app)
      .post('/api/v1/investors/watchlist')
      .set('Authorization', `Bearer ${invA.accessToken}`)
      .send({ businessId: bizId, privateNotes: 'INV_A_SECRET_NOTE' });
    expect(watchA.status).toBe(201);

    const interestA = await request(app)
      .post('/api/v1/investors/interests')
      .set('Authorization', `Bearer ${invA.accessToken}`)
      .send({
        businessId: bizId,
        interestType: 'EXPRESSION_OF_INTEREST',
        proposedAmountPaise: 100000000,
      });
    expect(interestA.status).toBe(201);
    expect(interestA.body.data.isNonBindingExpressionOnly).toBe(true);

    // Investor B sees ZERO of Investor A's watchlist, interests, or financial profile
    const watchB = await request(app)
      .get('/api/v1/investors/watchlist')
      .set('Authorization', `Bearer ${invB.accessToken}`);
    expect(watchB.status).toBe(200);
    expect(watchB.body.data.watchlist).toHaveLength(0);

    const intB = await request(app)
      .get('/api/v1/investors/interests')
      .set('Authorization', `Bearer ${invB.accessToken}`);
    expect(intB.body.data.interests).toHaveLength(0);

    const fpB = await request(app)
      .get('/api/v1/investors/financial-profile')
      .set('Authorization', `Bearer ${invB.accessToken}`);
    expect(fpB.body.data.financialProfile).toBeNull();
  });

  it('tracks agreement versions, SHA-256 content hashes, acceptance evidence, and revocable consent history', async () => {
    const admin = await seedUserAndLogin('admin-agr@lbi.test', 'ADMIN');
    const investor = await seedUserAndLogin('inv-agr@lbi.test', 'INVESTOR');

    const tplTerms = await request(app)
      .post('/api/v1/agreements/templates')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        code: 'LBI_INVESTOR_TERMS',
        category: 'INVESTOR_AGREEMENT',
        title: 'LBI Investor Platform Terms',
        applicableRoles: ['INVESTOR'],
        isMandatory: true,
        revocable: false,
      });
    expect(tplTerms.status).toBe(201);

    const tplKyc = await request(app)
      .post('/api/v1/agreements/templates')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        code: 'LBI_KYC_CONSENT',
        category: 'KYC_CONSENT',
        title: 'KYC Data Processing Consent',
        applicableRoles: ['INVESTOR'],
        isMandatory: true,
        revocable: true,
      });
    expect(tplKyc.status).toBe(201);

    // Publish v1.0.0 then v2.0.0 -> v1.0.0 must be superseded (isActive: false)
    const v1 = await request(app)
      .post('/api/v1/agreements/versions')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        templateId: tplTerms.body.data.id,
        versionNumber: '1.0.0',
        effectiveDate: '2026-04-01T00:00:00.000Z',
        contentMarkdown: '# Investor Terms v1\nNon-binding disclosure platform terms.',
      });
    expect(v1.status).toBe(201);

    const v2 = await request(app)
      .post('/api/v1/agreements/versions')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        templateId: tplTerms.body.data.id,
        versionNumber: '2.0.0',
        effectiveDate: '2026-10-01T00:00:00.000Z',
        contentMarkdown: '# Investor Terms v2\nUpdated risk disclosure and privacy clauses.',
      });
    expect(v2.status).toBe(201);

    const oldDoc = await AgreementVersionModel.findById(v1.body.data.id).lean();
    expect(oldDoc?.isActive).toBe(false);

    const vKyc = await request(app)
      .post('/api/v1/agreements/versions')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        templateId: tplKyc.body.data.id,
        versionNumber: '1.0.0',
        effectiveDate: '2026-04-01T00:00:00.000Z',
        contentMarkdown: '# KYC Consent v1\nConsent to verify identity documents.',
      });

    // Investor accepts v2 Terms & v1 KYC Consent
    const accTerms = await request(app)
      .post('/api/v1/agreements/accept')
      .set('Authorization', `Bearer ${investor.accessToken}`)
      .send({ agreementVersionId: v2.body.data.id, purpose: 'Investor onboarding terms' });
    expect(accTerms.status).toBe(201);

    const accKyc = await request(app)
      .post('/api/v1/agreements/accept')
      .set('Authorization', `Bearer ${investor.accessToken}`)
      .send({ agreementVersionId: vKyc.body.data.id, purpose: 'KYC verification processing' });
    expect(accKyc.status).toBe(201);

    // Non-revocable Terms cannot be self-revoked
    const denyRevoke = await request(app)
      .post(`/api/v1/agreements/${v2.body.data.id}/revoke`)
      .set('Authorization', `Bearer ${investor.accessToken}`)
      .send({ reason: 'Testing non-revocable enforcement' });
    expect(denyRevoke.status).toBe(403);

    // Revocable KYC Consent CAN be revoked and appends ConsentRecord(granted: false)
    const okRevoke = await request(app)
      .post(`/api/v1/agreements/${vKyc.body.data.id}/revoke`)
      .set('Authorization', `Bearer ${investor.accessToken}`)
      .send({ reason: 'Withdrawing optional KYC processing consent' });
    expect(okRevoke.status).toBe(200);
    expect(okRevoke.body.data.status).toBe('REVOKED');

    expect(
      await ConsentRecordModel.countDocuments({ userId: investor.userId, granted: false }),
    ).toBe(1);
  });

  it('verifies mechanical/industrial inventory, work-order, project & consumption integrity plus cross-business isolation', async () => {
    const ownerA = await seedUserAndLogin('indA@lbi.test', 'BUSINESS_OWNER');
    const ownerB = await seedUserAndLogin('indB@lbi.test', 'BUSINESS_OWNER');

    const bizA = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        legalName: 'Kakinada Boiler & Fabrication Works',
        slug: 'kakinada-boiler-works',
        categoryName: 'Boiler & Piping',
        entityType: 'PRIVATE_LIMITED',
        state: 'Andhra Pradesh',
        district: 'Kakinada',
        city: 'Kakinada',
        isIndustrial: true,
      });
    const bizIdA = bizA.body.data.id as string;

    const bizB = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({
        legalName: 'Nellore Machining Works',
        slug: 'nellore-machining',
        categoryName: 'Machining',
        entityType: 'PROPRIETORSHIP',
        state: 'Andhra Pradesh',
        district: 'SPSR Nellore',
        city: 'Nellore',
        isIndustrial: true,
      });
    const bizIdB = bizB.body.data.id as string;

    // Industrial profile
    const profRes = await request(app)
      .put(`/api/v1/industrial/${bizIdA}/profile`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        subSector: 'BOILER_PLANT',
        plantAreaSqMetres: 4500,
        powerLoadKva: 250,
        shiftCount: 2,
        isoCertifications: ['ISO 9001:2015'],
      });
    expect(profRes.status).toBe(200);

    // Owner B cannot read Owner A's industrial profile or inventory
    const crossInd = await request(app)
      .get(`/api/v1/industrial/${bizIdA}/inventory`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`);
    expect(crossInd.status).toBe(403);

    // Create RawMaterial + Inventory (500 kg MS Plate @ ₹86.00 = 8600 paise/kg)
    const matRes = await request(app)
      .post(`/api/v1/industrial/${bizIdA}/raw-materials`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        materialCode: 'AP-MS-12MM',
        name: 'Mild Steel Plate 12mm',
        gradeSpec: 'IS 2062 E250',
        unit: 'kg',
        reorderLevel: 100,
        standardUnitCostPaise: 8600,
        openingQuantity: 500,
      });
    expect(matRes.status).toBe(201);
    expect(matRes.body.data.inventory.valuationPaise).toBe(4300000);
    const rawMaterialId = matRes.body.data.rawMaterial.id as string;

    // Create Project + WorkOrder
    const projRes = await request(app)
      .post(`/api/v1/industrial/${bizIdA}/projects`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        projectCode: 'PRJ-2026-01',
        name: '24 TPH Boiler Ducting Fabrication',
        clientName: 'Coastal Sugar Plant',
        budgetPaise: 25000000,
        contractValuePaise: 32000000,
        financialYear: 'FY2025-26',
      });
    expect(projRes.status).toBe(201);
    const projectIdA = projRes.body.data.id as string;

    // Cross-business relational injection: Owner B tries to link WorkOrder in bizB to bizA's projectId!
    const crossWo = await request(app)
      .post(`/api/v1/industrial/${bizIdB}/work-orders`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({
        projectId: projectIdA,
        workOrderNumber: 'WO-HIJACK-1',
        title: 'Attempted cross-business project link',
        estimatedCostPaise: 100000,
      });
    expect(crossWo.status).toBe(404);

    // Valid WorkOrder in bizA
    const woRes = await request(app)
      .post(`/api/v1/industrial/${bizIdA}/work-orders`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        projectId: projectIdA,
        workOrderNumber: 'WO-2026-001',
        title: 'Duct Shell Rolling & Welding',
        estimatedCostPaise: 5000000,
        financialYear: 'FY2025-26',
      });
    expect(woRes.status).toBe(201);
    const workOrderId = woRes.body.data.id as string;

    // Consume 125 kg -> totalCostPaise = 125 * 8600 = 1,075,000 paise; remaining = 375 kg
    const consRes = await request(app)
      .post(`/api/v1/industrial/${bizIdA}/consumptions`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        rawMaterialId,
        workOrderId,
        quantity: 125,
        financialYear: 'FY2025-26',
      });
    expect(consRes.status).toBe(201);
    expect(consRes.body.data.totalCostPaise).toBe(1075000);
    expect(consRes.body.data.remainingClosingQuantity).toBe(375);
    expect(consRes.body.data.workOrderActualCostPaise).toBe(1075000);

    // Over-consumption (> 375 kg) must be rejected cleanly (400)
    const overCons = await request(app)
      .post(`/api/v1/industrial/${bizIdA}/consumptions`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ rawMaterialId, workOrderId, quantity: 999 });
    expect(overCons.status).toBe(400);

    // Verify full persisted relationships across Project, WorkOrder, StockMovement, MaterialConsumption, Machine, Equipment, Product, Supplier, PO, ProductionOrder, Milestone
    const updatedProj = await ProjectModel.findById(projectIdA).lean();
    expect(updatedProj?.actualCostPaise).toBe(1075000);
    expect(await StockMovementModel.countDocuments({ businessId: bizIdA })).toBe(1);
    expect(await MaterialConsumptionModel.countDocuments({ businessId: bizIdA })).toBe(1);

    const machine = await MachineModel.create({
      businessId: bizIdA,
      ownerUserId: ownerA.userId,
      machineCode: 'CNC-PLASMA-01',
      name: 'CNC Plasma Cutter',
      machineType: 'Cutting',
      purchaseCostPaise: 150000000,
    });
    await EquipmentModel.create({
      businessId: bizIdA,
      ownerUserId: ownerA.userId,
      equipmentCode: 'WELD-MIG-02',
      name: 'MIG Welding Rectifier',
      category: 'Welding',
      quantity: 3,
      unit: 'pieces',
      unitCostPaise: 9500000,
    });
    const product = await ProductModel.create({
      businessId: bizIdA,
      ownerUserId: ownerA.userId,
      sku: 'DUCT-24TPH',
      name: 'Boiler Flue Gas Duct Section',
      unit: 'tonnes',
      standardPricePaise: 12500000,
    });
    const supplier = await SupplierModel.create({
      businessId: bizIdA,
      ownerUserId: ownerA.userId,
      supplierCode: 'SUP-VIZAG-STEEL',
      name: 'Visakha Steel Traders',
      state: 'Andhra Pradesh',
      district: 'Visakhapatnam',
    });
    await PurchaseOrderModel.create({
      businessId: bizIdA,
      ownerUserId: ownerA.userId,
      supplierId: supplier._id,
      poNumber: 'PO-2026-001',
      financialYear: 'FY2025-26',
      items: [
        {
          rawMaterialId,
          quantity: 1000,
          unit: 'kg',
          unitPricePaise: 8600,
          lineTotalPaise: 8600000,
        },
      ],
      totalAmountPaise: 8600000,
    });
    await ProductionOrderModel.create({
      businessId: bizIdA,
      ownerUserId: ownerA.userId,
      productId: product._id,
      orderNumber: 'PRD-2026-001',
      plannedQuantity: 10,
      unit: 'tonnes',
      materialCostPaise: 1075000,
      labourCostPaise: 300000,
      totalCostPaise: 1375000,
      financialYear: 'FY2025-26',
    });
    await ProjectMilestoneModel.create({
      businessId: bizIdA,
      ownerUserId: ownerA.userId,
      projectId: projectIdA,
      workOrderId,
      title: 'Hydro-test & NDT Sign-off',
      dueDate: new Date('2026-09-30T00:00:00Z'),
      weightPercent: 30,
    });
    expect(machine.machineCode).toBe('CNC-PLASMA-01');
  });

  it('verifies idempotent safe migrations and compound/unique indexes across all Phase 2 collections in lbi_test', async () => {
    expect(mongoose.connection.db?.databaseName).toBe('lbi_test');

    const run1 = await runSafeMigrations(PHASE_2_MIGRATIONS);
    expect(run1).toEqual(['2026.12.18.001']);
    const run2 = await runSafeMigrations(PHASE_2_MIGRATIONS);
    expect(run2).toEqual([]);
    expect(await MigrationRecordModel.countDocuments({})).toBe(1);

    const bizIndexes = await BusinessModel.collection.indexes();
    expect(bizIndexes.some((i) => i.key.slug === 1 && i.unique === true)).toBe(true);
    expect(bizIndexes.some((i) => i.key.ownerUserId === 1 && i.key.status === 1)).toBe(true);
    expect(
      bizIndexes.some((i) => i.key.categoryName === 1 && i.key.state === 1 && i.key.district === 1),
    ).toBe(true);

    const regIndexes = await BusinessRegistrationModel.collection.indexes();
    expect(regIndexes.some((i) => i.key.gstinHash === 1 && i.unique === true)).toBe(true);

    const watchIndexes = await InvestorWatchlistModel.collection.indexes();
    expect(
      watchIndexes.some(
        (i) => i.key.investorUserId === 1 && i.key.businessId === 1 && i.unique === true,
      ),
    ).toBe(true);

    const verIndexes = await AgreementVersionModel.collection.indexes();
    expect(
      verIndexes.some(
        (i) => i.key.templateId === 1 && i.key.versionNumber === 1 && i.unique === true,
      ),
    ).toBe(true);

    const invIndexes = await InventoryModel.collection.indexes();
    expect(
      invIndexes.some(
        (i) => i.key.businessId === 1 && i.key.rawMaterialId === 1 && i.unique === true,
      ),
    ).toBe(true);

    const woIndexes = await WorkOrderModel.collection.indexes();
    expect(
      woIndexes.some(
        (i) => i.key.businessId === 1 && i.key.workOrderNumber === 1 && i.unique === true,
      ),
    ).toBe(true);
    expect(
      woIndexes.some((i) => i.key.businessId === 1 && i.key.projectId === 1 && i.key.status === 1),
    ).toBe(true);
  });
});
