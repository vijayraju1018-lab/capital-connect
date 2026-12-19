import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import { BusinessAuditLogModel } from '../../../src/modules/business-owner';

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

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

const OWNER_A = {
  'x-test-user-id': 'p7-owner-a',
  'x-test-user-role': 'business_owner',
};

const OWNER_B = {
  'x-test-user-id': 'p7-owner-b',
  'x-test-user-role': 'business_owner',
};

describe('Phase 7 Projects, Work Orders, Machinery & Production Integration (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let app: ReturnType<typeof createApp>;
  let businessAId: string;
  let accounts: Record<string, string>;
  let steelItemId: string;
  let boltItemId: string;
  let finishedValveId: string;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });
    expect(mongoose.connection.name).toBe('lbi_test');

    app = createApp({
      routerOptions: {
        auth: createTestAuthMiddleware(),
      },
    });
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));

    const bizRes = await request(app)
      .post('/api/v1/business-owner/businesses')
      .set(OWNER_A)
      .send({
        businessName: 'Krishna Precision Valves Pvt Ltd',
        description: 'Industrial brass and stainless valve manufacturing unit.',
        businessType: 'manufacturing',
        industry: 'Industrial Engineering',
        category: 'manufacturing_and_industrial',
        ownershipStructure: 'proprietorship',
        address: {
          line1: 'Plot 12, Peenya Industrial Area',
          city: 'Bengaluru',
          district: 'Bengaluru Urban',
          state: 'Karnataka',
          pinCode: '560058',
        },
        contact: {
          email: 'ops@krishnavalves.in',
          phone: '+919845098765',
        },
      });
    expect(bizRes.status).toBe(201);
    businessAId = bizRes.body.data.business._id;

    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'INV-RM', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'INV-FG', name: 'Finished Goods Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'FA-1500', name: 'Plant & Machinery', accountType: 'asset', subType: 'fixed_asset' },
      { accountCode: 'AP-2000', name: 'Payables', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'EQ-3000', name: 'Owner Capital', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'WIP-5100', name: 'Work Order / WIP Consumption', accountType: 'expense', subType: 'cost_of_goods_sold' },
      { accountCode: 'LAB-5200', name: 'Direct Labour & Ops Expense', accountType: 'expense', subType: 'operating_expense' },
      { accountCode: 'MNT-5300', name: 'Machinery Maintenance Expense', accountType: 'expense', subType: 'operating_expense' },
    ];

    accounts = {};
    for (const acc of chart) {
      const r = await request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/financial-accounts`)
        .set(OWNER_A)
        .send(acc);
      expect(r.status).toBe(201);
      accounts[acc.accountCode] = r.body.data.id;
    }

    // Fund Bank Account
    const capRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-04-01T09:00:00.000Z',
        description: 'Share capital contribution',
        category: 'capital_injection',
        paymentMethod: 'bank_transfer',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '1000000.00' },
          { accountId: accounts['EQ-3000'], side: 'credit', amount: '1000000.00' },
        ],
      });
    expect(capRes.status).toBe(201);

    // Create Raw Material 1: Steel Casting (100 units @ 150.00 = 15,000.00)
    const rm1 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'CAST-SS316',
        name: 'SS316 Valve Body Casting',
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'piece',
        minimumStockQuantity: '10.000',
        currency: 'INR',
        inventoryAccountId: accounts['INV-RM'],
      });
    expect(rm1.status).toBe(201);
    steelItemId = rm1.body.data.id;

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${steelItemId}/movements`)
      .set(OWNER_A)
      .send({
        movementType: 'stock_in',
        movementDate: '2026-04-05T10:00:00.000Z',
        quantity: '100.000',
        unitCost: '150.00',
        reason: 'Opening raw material stock',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['BANK-1010'],
      });

    // Create Raw Material 2: Brass Stem (100 units @ 50.00)
    const rm2 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'STEM-BRASS',
        name: 'Precision Brass Stem',
        itemType: 'component',
        category: 'metals_and_alloys',
        unitOfMeasure: 'piece',
        minimumStockQuantity: '10.000',
        currency: 'INR',
        inventoryAccountId: accounts['INV-RM'],
      });
    expect(rm2.status).toBe(201);
    boltItemId = rm2.body.data.id;

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${boltItemId}/movements`)
      .set(OWNER_A)
      .send({
        movementType: 'stock_in',
        movementDate: '2026-04-05T10:30:00.000Z',
        quantity: '100.000',
        unitCost: '50.00',
        reason: 'Opening component stock',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['BANK-1010'],
      });

    // Finished Good: Assembled Industrial Valve
    const fg = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'FG-VALVE-25MM',
        name: '25mm Industrial Ball Valve',
        itemType: 'finished_good',
        category: 'finished_products',
        unitOfMeasure: 'piece',
        minimumStockQuantity: '5.000',
        currency: 'INR',
        inventoryAccountId: accounts['INV-FG'],
      });
    expect(fg.status).toBe(201);
    finishedValveId = fg.body.data.id;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  it('manages projects lifecycle, milestones, assignments, and never treats project budget as an accounting expense', async () => {
    const createRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects`)
      .set(OWNER_A)
      .send({
        projectCode: 'PRJ-2026-01',
        name: 'BHEL Valve Assembly Contract',
        description: 'Custom batch of 25mm valves for power plant',
        objectives: ['Deliver 50 QA-certified valves', 'Zero tolerance on hydro-test leaks'],
        budgetAmount: '150000.00',
        allocatedBudget: '120000.00',
        startDate: '2026-04-10T00:00:00.000Z',
        targetEndDate: '2026-06-30T00:00:00.000Z',
        milestones: [
          { title: 'Raw material procurement', dueDate: '2026-04-20T00:00:00.000Z', weightPercent: 40 },
          { title: 'Machining & QA', dueDate: '2026-06-15T00:00:00.000Z', weightPercent: 60 },
        ],
        assignments: [
          { memberName: 'Ramesh Rao', role: 'Production Lead', userId: 'emp-01' },
        ],
      });
    expect(createRes.status).toBe(201);
    const projectId = createRes.body.data.id;
    expect(createRes.body.data.budgetAmount).toBe('150000.00');
    expect(createRes.body.data.actualCost).toBe('0.00');

    // Duplicate projectCode blocked
    const dupRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects`)
      .set(OWNER_A)
      .send({
        projectCode: 'prj-2026-01',
        name: 'Duplicate',
        budgetAmount: '10000.00',
        startDate: '2026-04-10T00:00:00.000Z',
        targetEndDate: '2026-05-10T00:00:00.000Z',
      });
    expect(dupRes.status).toBe(409);

    // Invalid transition planning -> completed blocked
    const badTransition = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects/${projectId}/status`)
      .set(OWNER_A)
      .send({ status: 'completed' });
    expect(badTransition.status).toBe(409);
    expect(badTransition.body.error.code).toBe('INVALID_PROJECT_TRANSITION');

    // Valid transition planning -> active
    const activateRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects/${projectId}/status`)
      .set(OWNER_A)
      .send({ status: 'active' });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.data.status).toBe('active');

    // Complete first weighted milestone (40%)
    const m1Id = createRes.body.data.milestones[0].id;
    const msRes = await request(app)
      .patch(`/api/v1/business-owner/businesses/${businessAId}/projects/${projectId}/milestones/${m1Id}`)
      .set(OWNER_A)
      .send({ status: 'completed' });
    expect(msRes.status).toBe(200);
    expect(msRes.body.data.milestoneProgress.completionPercent).toBe('40.00');

    // Add assignment
    const assignRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects/${projectId}/assignments`)
      .set(OWNER_A)
      .send({ memberName: 'Anitha K', role: 'QA Inspector' });
    expect(assignRes.status).toBe(201);
    expect(assignRes.body.data.assignments.length).toBe(2);

    // Verify P&L has ZERO operating expenses fabricated from project budget
    const pnlRes = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/statements/profit-and-loss`)
      .set(OWNER_A)
      .query({ financialYear: 'FY2026-27' });
    expect(pnlRes.status).toBe(200);
    expect(pnlRes.body.data.totals.totalExpenses).toBe('0.00');
  });

  it('integrates work order BOM reserve/issue/return with Phase 6 inventory, auto-releases reservations on cancel, and posts labour costs cleanly', async () => {
    const projRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects`)
      .set(OWNER_A)
      .send({
        projectCode: 'PRJ-WO-1',
        name: 'Machining Project',
        budgetAmount: '100000.00',
        startDate: '2026-04-01T00:00:00.000Z',
        targetEndDate: '2026-07-01T00:00:00.000Z',
      });
    const projectId = projRes.body.data.id;

    // Create Work Order with BOM
    const woRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders`)
      .set(OWNER_A)
      .send({
        workOrderNumber: 'WO-2026-001',
        projectId,
        title: 'CNC Valve Body Machining',
        priority: 'high',
        dueDate: '2026-05-15T00:00:00.000Z',
        plannedQuantity: '20.000',
        bomItems: [
          { itemId: steelItemId, plannedQuantity: '20.000' },
          { itemId: boltItemId, plannedQuantity: '20.000' },
        ],
      });
    expect(woRes.status).toBe(201);
    const woId = woRes.body.data.id;

    // Prevent invalid transition draft -> completed
    const badComplete = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/complete`)
      .set(OWNER_A)
      .send({});
    expect(badComplete.status).toBe(409);

    // Approve & Start
    expect(
      (await request(app).post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/approve`).set(OWNER_A)).status
    ).toBe(200);
    expect(
      (await request(app).post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/start`).set(OWNER_A)).status
    ).toBe(200);

    // Reserve 20 steel castings
    const resMat = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/materials/reserve`)
      .set(OWNER_A)
      .send({
        itemId: steelItemId,
        quantity: '20.000',
        movementDate: '2026-04-12T10:00:00.000Z',
        reason: 'Reserve castings for WO-2026-001',
      });
    expect(resMat.status).toBe(201);

    // Check Phase 6 inventory reflects available 80.000, reserved 20.000
    let steelCheck = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${steelItemId}`)
      .set(OWNER_A);
    expect(steelCheck.body.data.availableQuantity).toBe('80.000');
    expect(steelCheck.body.data.reservedQuantity).toBe('20.000');

    // Issue 15 steel castings FROM reserved + post ledger entry (15 * 150 = 2250.00)
    const issueRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/materials/issue`)
      .set(OWNER_A)
      .send({
        itemId: steelItemId,
        quantity: '15.000',
        movementDate: '2026-04-13T10:00:00.000Z',
        reason: 'Issue reserved castings to shop floor',
        consumeFromReserved: true,
        idempotencyKey: 'wo-issue-cast-1',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['WIP-5100'],
      });
    expect(issueRes.status).toBe(201);
    expect(issueRes.body.data.totalMaterialCost).toBe('2250.00');

    // Return 3 unused steel castings back to inventory (3 * 150 = 450.00 -> net material = 1800.00)
    const returnRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/materials/return`)
      .set(OWNER_A)
      .send({
        itemId: steelItemId,
        quantity: '3.000',
        movementDate: '2026-04-14T10:00:00.000Z',
        reason: 'Return unused castings',
        idempotencyKey: 'wo-ret-cast-1',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['WIP-5100'],
      });
    expect(returnRes.status).toBe(201);
    expect(returnRes.body.data.totalMaterialCost).toBe('1800.00');

    // Record labour cost (5000.00) with ledger posting + duplicate idempotency guard
    const costPayload = {
      costType: 'labour',
      description: 'CNC machining operator shifts',
      amount: '5000.00',
      incurredDate: '2026-04-15T10:00:00.000Z',
      idempotencyKey: 'wo-lab-001',
      expenseAccountId: accounts['LAB-5200'],
      paymentOrPayableAccountId: accounts['BANK-1010'],
    };
    const costRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/costs`)
      .set(OWNER_A)
      .send(costPayload);
    expect(costRes.status).toBe(201);
    expect(costRes.body.data.totalLabourAndOperationalCost).toBe('5000.00');
    expect(costRes.body.data.totalActualCost).toBe('6800.00');

    const dupCostRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/costs`)
      .set(OWNER_A)
      .send(costPayload);
    expect(dupCostRes.status).toBe(409);

    // Complete WO -> remaining 5.000 reserved steel castings MUST auto-release back to available!
    const completeRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${woId}/complete`)
      .set(OWNER_A)
      .send({ actualQuantity: '12.000' });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.status).toBe('completed');

    steelCheck = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${steelItemId}`)
      .set(OWNER_A);
    // Started 100, reserved 20 (avail 80, res 20), issued 15 from res (avail 80, res 5), returned 3 (avail 83, res 5), auto-released 5 -> avail 88.000, res 0.000
    expect(steelCheck.body.data.availableQuantity).toBe('88.000');
    expect(steelCheck.body.data.reservedQuantity).toBe('0.000');

    // Create second WO, reserve 10 brass stems, then CANCEL -> verify auto-release!
    const wo2Res = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders`)
      .set(OWNER_A)
      .send({
        workOrderNumber: 'WO-2026-002',
        title: 'Cancelled Test Order',
        dueDate: '2026-05-20T00:00:00.000Z',
        plannedQuantity: '10.000',
        bomItems: [{ itemId: boltItemId, plannedQuantity: '10.000' }],
      });
    const wo2Id = wo2Res.body.data.id;
    await request(app).post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${wo2Id}/approve`).set(OWNER_A);
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${wo2Id}/materials/reserve`)
      .set(OWNER_A)
      .send({
        itemId: boltItemId,
        quantity: '10.000',
        movementDate: '2026-04-16T10:00:00.000Z',
        reason: 'Reserve brass stems',
      });
    const cancelRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/work-orders/${wo2Id}/cancel`)
      .set(OWNER_A)
      .send({ reason: 'Customer deferred order' });
    expect(cancelRes.status).toBe(200);

    const boltCheck = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${boltItemId}`)
      .set(OWNER_A);
    expect(boltCheck.body.data.availableQuantity).toBe('100.000');
    expect(boltCheck.body.data.reservedQuantity).toBe('0.000');
  });

  it('tracks machinery, project assignments, immutable maintenance records, downtime, production batches, and closed period protection', async () => {
    const projRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/projects`)
      .set(OWNER_A)
      .send({
        projectCode: 'PRJ-PROD-1',
        name: 'Valve Mass Production',
        budgetAmount: '250000.00',
        startDate: '2026-04-01T00:00:00.000Z',
        targetEndDate: '2026-08-01T00:00:00.000Z',
      });
    const projectId = projRes.body.data.id;

    // 1. Register Machinery & Assign
    const machRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/machinery`)
      .set(OWNER_A)
      .send({
        equipmentCode: 'CNC-LATHE-01',
        name: 'Mazak CNC Turning Center',
        category: 'cnc_machine',
        manufacturer: 'Yamazaki Mazak',
        purchaseDate: '2025-05-01T00:00:00.000Z',
        purchaseCost: '1800000.00',
        location: 'Bay A - Machining',
        maintenanceIntervalDays: 90,
      });
    expect(machRes.status).toBe(201);
    const machineryId = machRes.body.data.id;

    const assignMach = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/machinery/${machineryId}/assign`)
      .set(OWNER_A)
      .send({ projectId });
    expect(assignMach.status).toBe(200);
    expect(assignMach.body.data.operationalStatus).toBe('in_use');

    // Record Immutable Maintenance with Downtime + Ledger Posting
    const maintRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/machinery/${machineryId}/maintenance`)
      .set(OWNER_A)
      .send({
        maintenanceType: 'preventive',
        performedDate: '2026-04-18T08:00:00.000Z',
        description: 'Spindle calibration and coolant flush',
        technicianOrVendor: 'Mazak Authorised Service',
        downtimeMinutes: 180,
        cost: '4500.00',
        partsReplaced: ['Coolant Filter X2'],
        projectId,
        idempotencyKey: 'maint-cnc-01',
        expenseAccountId: accounts['MNT-5300'],
        paymentOrPayableAccountId: accounts['BANK-1010'],
      });
    expect(maintRes.status).toBe(201);
    expect(maintRes.body.data.downtimeMinutes).toBe(180);

    // Duplicate maintenance idempotency rejected
    const dupMaint = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/machinery/${machineryId}/maintenance`)
      .set(OWNER_A)
      .send({
        maintenanceType: 'preventive',
        performedDate: '2026-04-18T08:00:00.000Z',
        description: 'Duplicate call',
        technicianOrVendor: 'Mazak',
        downtimeMinutes: 180,
        cost: '4500.00',
        idempotencyKey: 'maint-cnc-01',
      });
    expect(dupMaint.status).toBe(409);

    const machCheck = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/machinery/${machineryId}`)
      .set(OWNER_A);
    expect(machCheck.body.data.totalDowntimeMinutes).toBe(180);
    expect(machCheck.body.data.totalMaintenanceCost).toBe('4500.00');
    expect(machCheck.body.data.maintenanceSchedule.nextMaintenanceDueDate).toBeDefined();

    // 2. Production Plan & Batch
    const planRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/plans`)
      .set(OWNER_A)
      .send({
        planCode: 'PLAN-VALVE-APR',
        title: 'April Valve Batch Plan',
        projectId,
        finishedGoodItemId: finishedValveId,
        plannedQuantity: '50.000',
        scheduledStartDate: '2026-04-15T00:00:00.000Z',
        scheduledEndDate: '2026-04-30T00:00:00.000Z',
      });
    expect(planRes.status).toBe(201);
    const planId = planRes.body.data.id;

    const batchRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches`)
      .set(OWNER_A)
      .send({
        batchNumber: 'BATCH-2026-001',
        planId,
        projectId,
        finishedGoodItemId: finishedValveId,
        assignedEquipmentIds: [machineryId],
        plannedQuantity: '25.000',
        plannedMaterials: [
          { itemId: steelItemId, plannedQuantity: '25.000' },
          { itemId: boltItemId, plannedQuantity: '25.000' },
        ],
      });
    expect(batchRes.status).toBe(201);
    const batchId = batchRes.body.data.id;
    const stage1Id = batchRes.body.data.stages[0].id;

    // Start Batch & update stage
    expect(
      (await request(app).post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/start`).set(OWNER_A)).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .patch(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/stages/${stage1Id}`)
          .set(OWNER_A)
          .send({ status: 'completed', notes: 'Cut & deburred' })
      ).status
    ).toBe(200);

    // Consume raw materials (25 castings @ 150 = 3750, 25 stems @ 50 = 1250 -> total material = 5000.00)
    const cons1 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/materials/consume`)
      .set(OWNER_A)
      .send({
        itemId: steelItemId,
        quantity: '25.000',
        movementDate: '2026-04-20T09:00:00.000Z',
        reason: 'Batch 001 castings',
        idempotencyKey: 'batch-1-cast',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['WIP-5100'],
      });
    expect(cons1.status).toBe(201);

    const cons2 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/materials/consume`)
      .set(OWNER_A)
      .send({
        itemId: boltItemId,
        quantity: '25.000',
        movementDate: '2026-04-20T09:15:00.000Z',
        reason: 'Batch 001 stems',
        idempotencyKey: 'batch-1-stem',
        inventoryAccountId: accounts['INV-RM'],
        counterAccountId: accounts['WIP-5100'],
      });
    expect(cons2.status).toBe(201);
    expect(cons2.body.data.totalMaterialCost).toBe('5000.00');

    // Duplicate material consumption blocked
    const dupCons = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/materials/consume`)
      .set(OWNER_A)
      .send({
        itemId: boltItemId,
        quantity: '5.000',
        movementDate: '2026-04-20T09:15:00.000Z',
        reason: 'Retry same idempotency',
        idempotencyKey: 'batch-1-stem',
      });
    expect(dupCons.status).toBe(409);

    // Quality inspection
    const qaRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/quality-inspection`)
      .set(OWNER_A)
      .send({ status: 'passed', remarks: '22 passed hydro-test, 2 scrap, 1 rejected' });
    expect(qaRes.status).toBe(200);
    expect(qaRes.body.data.status).toBe('quality_check');

    // Mismatched output sum rejected
    const badCompleteSum = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/complete`)
      .set(OWNER_A)
      .send({
        actualOutputQuantity: '25.000',
        goodOutputQuantity: '20.000',
        scrapQuantity: '2.000',
        rejectedQuantity: '1.000',
        completionDate: '2026-04-22T17:00:00.000Z',
      });
    expect(badCompleteSum.status).toBe(422);

    // Complete Batch with 1600.00 conversion cost -> totalBatchCost = 6600.00 across 22.000 good units -> unit cost = 300.00
    const compRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/complete`)
      .set(OWNER_A)
      .send({
        actualOutputQuantity: '25.000',
        goodOutputQuantity: '22.000',
        scrapQuantity: '2.000',
        rejectedQuantity: '1.000',
        completionDate: '2026-04-22T17:00:00.000Z',
        conversionCost: '1600.00',
        finishedGoodsInventoryAccountId: accounts['INV-FG'],
        wipOrCounterAccountId: accounts['WIP-5100'],
        conversionExpenseAccountId: accounts['LAB-5200'],
        conversionPaymentAccountId: accounts['BANK-1010'],
        idempotencyKey: 'batch-1-complete',
      });
    expect(compRes.status).toBe(200);
    expect(compRes.body.data.totalBatchCost).toBe('6600.00');
    expect(compRes.body.data.outputUnitCost).toBe('300.00');
    expect(compRes.body.data.outputStockMovementId).toBeDefined();

    // Prevent double output stock-in!
    const doubleComp = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/production/batches/${batchId}/complete`)
      .set(OWNER_A)
      .send({
        actualOutputQuantity: '25.000',
        goodOutputQuantity: '22.000',
        scrapQuantity: '2.000',
        rejectedQuantity: '1.000',
        completionDate: '2026-04-22T17:00:00.000Z',
      });
    expect(doubleComp.status).toBe(409);
    expect(doubleComp.body.error.code).toBe('PRODUCTION_OUTPUT_ALREADY_RECORDED');

    // Verify Finished Good Inventory increased exactly once to 22.000 @ 300.00 = 6600.00
    const fgCheck = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${finishedValveId}`)
      .set(OWNER_A);
    expect(fgCheck.body.data.availableQuantity).toBe('22.000');
    expect(fgCheck.body.data.weightedAverageUnitCost).toBe('300.00');
    expect(fgCheck.body.data.totalInventoryValue).toBe('6600.00');

    // Verify Production Plan updated producedQuantity to 22.000 & status in_progress
    const planCheck = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/production/plans/${planId}`)
      .set(OWNER_A);
    expect(planCheck.body.data.producedQuantity).toBe('22.000');
    expect(planCheck.body.data.status).toBe('in_progress');

    // 3. Verify All 9 Phase 7 Analytics Reports & Financial Integrity
    const [
      rProgress,
      rBudget,
      rWo,
      rVariance,
      rEfficiency,
      rScrap,
      rUtil,
      rMaint,
      rBatchHist,
      rTrial,
      rRecon,
    ] = await Promise.all([
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/projects/reports/progress`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/projects/reports/budget-vs-actual`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/work-orders/reports/analysis`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/operations/reports/material-variance`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/production/reports/efficiency`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/production/reports/scrap-analysis`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/machinery/reports/utilization`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/machinery/reports/maintenance`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/production/reports/batch-history`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/financials/trial-balance`).set(OWNER_A),
      request(app).get(`/api/v1/business-owner/businesses/${businessAId}/financials/reconciliation`).set(OWNER_A).query({ financialYear: 'FY2026-27' }),
    ]);

    expect(rProgress.status).toBe(200);
    expect(rBudget.status).toBe(200);
    expect(rBudget.body.data.projects[0].maintenanceActualCost).toBe('4500.00');
    expect(rWo.status).toBe(200);
    expect(rVariance.status).toBe(200);
    expect(rVariance.body.data.totalItemsTracked).toBe(2);
    expect(rEfficiency.status).toBe(200);
    expect(rEfficiency.body.data.summary.overallYieldPercent).toBe('88.00');
    expect(rScrap.status).toBe(200);
    expect(rScrap.body.data.summary.totalScrapQuantity).toBe('2.000');
    expect(rScrap.body.data.summary.overallScrapRatePercent).toBe('8.00');
    expect(rUtil.status).toBe(200);
    expect(rUtil.body.data.summary.totalDowntimeMinutes).toBe(180);
    expect(rMaint.status).toBe(200);
    expect(rMaint.body.data.summary.totalMaintenanceCost).toBe('4500.00');
    expect(rBatchHist.status).toBe(200);
    expect(rTrial.status).toBe(200);
    expect(rTrial.body.data.isBalanced).toBe(true);
    expect(rRecon.status).toBe(200);
    expect(rRecon.body.data.discrepancies).toHaveLength(0);

    // 4. Close FY2026-27 and verify ledger-linked maintenance in closed period is blocked with 409
    const closeRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/financial-periods/FY2026-27/close`)
      .set(OWNER_A)
      .send({ confirmClose: true, currency: 'INR', notes: 'Close FY to enforce period lock' });
    expect(closeRes.status).toBe(200);

    const closedMaint = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/machinery/${machineryId}/maintenance`)
      .set(OWNER_A)
      .send({
        maintenanceType: 'corrective',
        performedDate: '2026-04-25T10:00:00.000Z',
        description: 'Blocked closed FY posting',
        technicianOrVendor: 'Mazak',
        downtimeMinutes: 30,
        cost: '1000.00',
        expenseAccountId: accounts['MNT-5300'],
        paymentOrPayableAccountId: accounts['BANK-1010'],
      });
    expect(closedMaint.status).toBe(409);
    expect(closedMaint.body.error.code).toBe('FINANCIAL_PERIOD_CLOSED');

    // 5. Cross-business isolation & audit trail check
    const crossList = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/projects`)
      .set(OWNER_B);
    expect(crossList.status).toBe(403);

    const crossReport = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/production/reports/efficiency`)
      .set(OWNER_B);
    expect(crossReport.status).toBe(403);

    const auditCount = await BusinessAuditLogModel.countDocuments({
      businessId: businessAId,
      entityType: { $in: ['project', 'machinery', 'maintenance_record', 'production_plan', 'production_batch'] },
    });
    expect(auditCount).toBeGreaterThanOrEqual(8);
  });
});
