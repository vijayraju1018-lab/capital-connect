import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { ForbiddenError, UnauthorizedError } from '../../../src/core/errors';
import { AuthMiddlewareContract, UserRole } from '../../../src/core/types';
import {
  BusinessAuditLogModel,
  LedgerTransactionModel,
} from '../../../src/modules/business-owner';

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
  'x-test-user-id': 'p6-owner-a',
  'x-test-user-role': 'business_owner',
};

const OWNER_B = {
  'x-test-user-id': 'p6-owner-b',
  'x-test-user-role': 'business_owner',
};

describe('Phase 6 Industrial Inventory, Suppliers & Purchase Orders Integration (lbi_test)', () => {
  let replSet: MongoMemoryReplSet;
  let app: ReturnType<typeof createApp>;
  let businessAId: string;
  let accounts: Record<string, string>;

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
        businessName: 'Godavari Auto Components',
        description: 'Precision machined automotive fasteners and steel shafts.',
        businessType: 'manufacturing',
        industry: 'Automotive Manufacturing',
        category: 'automotive_and_mobility',
        ownershipStructure: 'proprietorship',
        address: {
          line1: 'Plot 55, Auto Nagar',
          city: 'Visakhapatnam',
          district: 'Visakhapatnam',
          state: 'Andhra Pradesh',
          pinCode: '530012',
        },
        contact: {
          email: 'ops@godavariauto.in',
          phone: '+919848012345',
        },
      });
    businessAId = bizRes.body.data.business._id;

    const chart = [
      { accountCode: 'BANK-1010', name: 'Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'INV-1300', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
      { accountCode: 'AP-2000', name: 'Supplier Payables', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'EQ-3000', name: 'Owner Capital', accountType: 'equity', subType: 'owner_equity' },
      { accountCode: 'COGS-5000', name: 'Material Consumption COGS', accountType: 'expense', subType: 'cost_of_goods_sold' },
      { accountCode: 'DMG-5400', name: 'Damaged Stock Write-Off', accountType: 'expense', subType: 'operating_expense' },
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

    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/ledger/transactions`)
      .set(OWNER_A)
      .send({
        transactionDate: '2026-04-01T09:00:00.000Z',
        description: 'Initial working capital',
        category: 'capital_injection',
        paymentMethod: 'bank_transfer',
        status: 'posted',
        lines: [
          { accountId: accounts['BANK-1010'], side: 'debit', amount: '500000.00' },
          { accountId: accounts['EQ-3000'], side: 'credit', amount: '500000.00' },
        ],
      });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  it('manages inventory items, stock movements, WAC valuation, negative-stock prevention, and concurrent stock-outs', async () => {
    const itemRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'STEEL-ROD-10',
        name: '10mm EN8 Steel Rod',
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'kg',
        minimumStockQuantity: '50.000',
        currency: 'INR',
        inventoryAccountId: accounts['INV-1300'],
      });
    expect(itemRes.status).toBe(201);
    const itemId = itemRes.body.data.id;

    // Duplicate itemCode blocked
    const dupItem = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'steel-rod-10',
        name: 'Dup Rod',
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'kg',
      });
    expect(dupItem.status).toBe(409);

    // Stock-in 100.000 kg @ 100.00 = 10000.00
    const stockIn = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}/movements`)
      .set(OWNER_A)
      .send({
        movementType: 'stock_in',
        movementDate: '2026-04-05T10:00:00.000Z',
        quantity: '100.000',
        unitCost: '100.00',
        reason: 'Opening physical inventory count',
        inventoryAccountId: accounts['INV-1300'],
        counterAccountId: accounts['EQ-3000'],
      });
    expect(stockIn.status).toBe(201);
    expect(stockIn.body.data.item.availableQuantity).toBe('100.000');
    expect(stockIn.body.data.item.totalInventoryValue).toBe('10000.00');

    // Concurrent stock-outs: two simultaneous 60.000 kg issues against 100.000 kg available!
    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}/movements`)
        .set(OWNER_A)
        .send({
          movementType: 'stock_out',
          movementDate: '2026-04-06T10:00:00.000Z',
          quantity: '60.000',
          reason: 'Production Batch A',
        }),
      request(app)
        .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}/movements`)
        .set(OWNER_A)
        .send({
          movementType: 'stock_out',
          movementDate: '2026-04-06T10:00:00.000Z',
          quantity: '60.000',
          reason: 'Production Batch B',
        }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const afterItem = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}`)
      .set(OWNER_A);
    expect(afterItem.body.data.availableQuantity).toBe('40.000');
    expect(afterItem.body.data.isLowStock).toBe(true); // 40.000 <= 50.000 min

    // Reserve 10 kg and mark 5 kg damaged (deducted from usable inventory value)
    const reserveRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}/movements`)
      .set(OWNER_A)
      .send({
        movementType: 'reserve',
        movementDate: '2026-04-07T10:00:00.000Z',
        quantity: '10.000',
        reason: 'Reserved for OEM order',
      });
    expect(reserveRes.status).toBe(201);
    expect(reserveRes.body.data.item.availableQuantity).toBe('30.000');
    expect(reserveRes.body.data.item.reservedQuantity).toBe('10.000');

    const dmgRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}/movements`)
      .set(OWNER_A)
      .send({
        movementType: 'mark_damaged',
        movementDate: '2026-04-08T10:00:00.000Z',
        quantity: '5.000',
        reason: 'Corrosion found during inspection',
        inventoryAccountId: accounts['INV-1300'],
        counterAccountId: accounts['DMG-5400'],
      });
    expect(dmgRes.status).toBe(201);
    expect(dmgRes.body.data.item.damagedQuantity).toBe('5.000');
    expect(dmgRes.body.data.item.totalInventoryValue).toBe('3500.00'); // (25 avail + 10 res) * 100.00

    // Low-stock report surfaces STEEL-ROD-10
    const lowStock = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/reports/low-stock`)
      .set(OWNER_A);
    expect(lowStock.status).toBe(200);
    expect(lowStock.body.data.alertCount).toBe(1);
    expect(lowStock.body.data.items[0].deficitQuantity).toBe('25.000'); // 50 - 25 available
  });

  it('executes full PO lifecycle: draft -> approve (no ledger entry) -> partial/full receipts -> WAC + ledger -> payments & closed period guard', async () => {
    // 1. Create raw material item & supplier
    const itemRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_A)
      .send({
        itemCode: 'ALU-BAR-20',
        name: 'Aluminum Bar 20mm',
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'kg',
        minimumStockQuantity: '10.000',
        currency: 'INR',
      });
    const itemId = itemRes.body.data.id;

    // Initial stock: 10.000 kg @ 100.00 = 1000.00
    await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}/movements`)
      .set(OWNER_A)
      .send({
        movementType: 'stock_in',
        movementDate: '2026-04-02T10:00:00.000Z',
        quantity: '10.000',
        unitCost: '100.00',
        reason: 'Initial stock batch',
        inventoryAccountId: accounts['INV-1300'],
        counterAccountId: accounts['EQ-3000'],
      });

    const supRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/suppliers`)
      .set(OWNER_A)
      .send({
        supplierCode: 'SUP-VIZAG-01',
        name: 'Vizag Metals Pvt Ltd',
        gstin: '37AABCV1234E1Z5',
        contact: {
          contactPerson: 'Suresh Reddy',
          email: 'sales@vizagmetals.in',
          phone: '+919849012345',
        },
        address: {
          line1: 'Plot 14, Steel Plant Road',
          city: 'Visakhapatnam',
          district: 'Visakhapatnam',
          state: 'Andhra Pradesh',
          pinCode: '530031',
        },
        suppliedCategories: ['metals_and_alloys'],
        suppliedItemIds: [itemId],
        paymentTerms: { termType: 'net_30', creditDays: 30 },
      });
    expect(supRes.status).toBe(201);
    const supplierId = supRes.body.data.id;

    const ledgerCountBeforePo = await LedgerTransactionModel.countDocuments({ businessId: businessAId });

    // 2. Create & approve PO for 20.000 kg @ 130.00 = 2600.00 (no tax/discount for exact WAC check)
    const poRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders`)
      .set(OWNER_A)
      .send({
        poNumber: 'PO-2026-001',
        supplierId,
        orderDate: '2026-04-10T10:00:00.000Z',
        currency: 'INR',
        lines: [
          {
            itemId,
            orderedQuantity: '20.000',
            unitPrice: '130.00',
            discountAmount: '0.00',
            taxRatePercent: '0.00',
          },
        ],
      });
    expect(poRes.status).toBe(201);
    const poId = poRes.body.data.id;
    const poLineId = poRes.body.data.lines[0].id;

    const approveRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/approve`)
      .set(OWNER_A);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('approved');

    // PO creation & approval must NOT create any ledger entries!
    const ledgerCountAfterApprove = await LedgerTransactionModel.countDocuments({
      businessId: businessAId,
    });
    expect(ledgerCountAfterApprove).toBe(ledgerCountBeforePo);

    // 3. Partial receipt of 10.000 kg -> 10.000 * 130.00 = 1300.00
    const receipt1 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/receipts`)
      .set(OWNER_A)
      .send({
        receiptDate: '2026-04-12T10:00:00.000Z',
        supplierInvoiceNumber: 'VM-INV-01',
        idempotencyKey: 'grn-po1-part1',
        inventoryAccountId: accounts['INV-1300'],
        payableAccountId: accounts['AP-2000'],
        lines: [{ poLineId, receivedQuantity: '10.000' }],
      });
    expect(receipt1.status).toBe(201);
    expect(receipt1.body.data.purchaseOrder.status).toBe('partially_received');
    expect(receipt1.body.data.receipt.totalReceiptValue).toBe('1300.00');

    // Duplicate receipt idempotencyKey blocked (409)
    const dupReceipt = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/receipts`)
      .set(OWNER_A)
      .send({
        receiptDate: '2026-04-12T10:00:00.000Z',
        idempotencyKey: 'grn-po1-part1',
        lines: [{ poLineId, receivedQuantity: '5.000' }],
      });
    expect(dupReceipt.status).toBe(409);
    expect(dupReceipt.body.error.code).toBe('DUPLICATE_GOODS_RECEIPT');

    // Over-receiving blocked (remaining is 10.000, request 12.000 -> 422)
    const overReceipt = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/receipts`)
      .set(OWNER_A)
      .send({
        receiptDate: '2026-04-13T10:00:00.000Z',
        lines: [{ poLineId, receivedQuantity: '12.000' }],
      });
    expect(overReceipt.status).toBe(422);
    expect(overReceipt.body.error.code).toBe('OVER_RECEIPT_NOT_ALLOWED');

    // Duplicate supplier invoice blocked (409)
    const dupInv = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/receipts`)
      .set(OWNER_A)
      .send({
        receiptDate: '2026-04-14T10:00:00.000Z',
        supplierInvoiceNumber: 'VM-INV-01',
        lines: [{ poLineId, receivedQuantity: '5.000' }],
      });
    expect(dupInv.status).toBe(409);
    expect(dupInv.body.error.code).toBe('DUPLICATE_SUPPLIER_INVOICE');

    // Complete remaining 10.000 kg -> total stock 30.000 kg, value 3600.00 -> WAC = 120.00
    const receipt2 = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/receipts`)
      .set(OWNER_A)
      .send({
        receiptDate: '2026-04-15T10:00:00.000Z',
        supplierInvoiceNumber: 'VM-INV-02',
        inventoryAccountId: accounts['INV-1300'],
        payableAccountId: accounts['AP-2000'],
        lines: [{ poLineId, receivedQuantity: '10.000' }],
      });
    expect(receipt2.status).toBe(201);
    expect(receipt2.body.data.purchaseOrder.status).toBe('received');
    expect(receipt2.body.data.purchaseOrder.outstandingPayableAmount).toBe('2600.00');

    // Cancel after receipt blocked
    const cancelAfterReceipt = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/cancel`)
      .set(OWNER_A)
      .send({ reason: 'Too late' });
    expect(cancelAfterReceipt.status).toBe(409);

    // Valuation report checks exact WAC 120.00 and total 3600.00
    const valReport = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/reports/valuation?currency=INR`)
      .set(OWNER_A);
    expect(valReport.status).toBe(200);
    expect(valReport.body.data.totalInventoryValue).toBe('3600.00');
    expect(valReport.body.data.items[0].weightedAverageUnitCost).toBe('120.00');

    // 4. Supplier payment & overpayment check
    const overpay = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/payments`)
      .set(OWNER_A)
      .send({
        paymentDate: '2026-04-20T10:00:00.000Z',
        amount: '3000.00',
        paymentMethod: 'bank_transfer',
        payableAccountId: accounts['AP-2000'],
        paymentAccountId: accounts['BANK-1010'],
      });
    expect(overpay.status).toBe(422);
    expect(overpay.body.error.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    const payRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/${poId}/payments`)
      .set(OWNER_A)
      .send({
        paymentDate: '2026-04-20T10:00:00.000Z',
        amount: '1600.00',
        paymentMethod: 'bank_transfer',
        payableAccountId: accounts['AP-2000'],
        paymentAccountId: accounts['BANK-1010'],
        referenceNumber: 'NEFT-VM-01',
      });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.purchaseOrder.outstandingPayableAmount).toBe('1000.00');

    // Supplier purchase summary & reports
    const supDetail = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/suppliers/${supplierId}`)
      .set(OWNER_A);
    expect(supDetail.status).toBe(200);
    expect(supDetail.body.data.purchaseSummary).toEqual({
      totalOrders: 1,
      totalOrderedValue: '2600.00',
      totalReceivedValue: '2600.00',
      totalPaidAmount: '1600.00',
      outstandingPayableAmount: '1000.00',
    });

    const poStatusReport = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/purchase-orders/reports/status?currency=INR`)
      .set(OWNER_A);
    expect(poStatusReport.status).toBe(200);
    expect(poStatusReport.body.data.totalOrders).toBe(1);

    const stockSummary = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/reports/stock-summary?currency=INR`)
      .set(OWNER_A);
    expect(stockSummary.status).toBe(200);
    expect(stockSummary.body.data.totals.totalInventoryValue).toBe('3600.00');

    // Trial balance remains strictly balanced
    const tb = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/financials/trial-balance?currency=INR`)
      .set(OWNER_A);
    expect(tb.body.data.isBalanced).toBe(true);

    // 5. Close FY2026-27 -> block ledger-linked stock movements inside closed period!
    const closeRes = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/financial-periods/FY2026-27/close`)
      .set(OWNER_A)
      .send({ confirmClose: true, currency: 'INR' });
    expect(closeRes.status).toBe(200);

    const closedPeriodMovement = await request(app)
      .post(`/api/v1/business-owner/businesses/${businessAId}/inventory/items/${itemId}/movements`)
      .set(OWNER_A)
      .send({
        movementType: 'stock_out',
        movementDate: '2026-05-01T10:00:00.000Z',
        quantity: '5.000',
        reason: 'Attempted issue inside closed FY',
        inventoryAccountId: accounts['INV-1300'],
        counterAccountId: accounts['COGS-5000'],
      });
    expect(closedPeriodMovement.status).toBe(409);
    expect(closedPeriodMovement.body.error.code).toBe('FINANCIAL_PERIOD_CLOSED');

    // 6. Cross-business isolation for Owner B
    const crossSuppliers = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/suppliers`)
      .set(OWNER_B);
    expect(crossSuppliers.status).toBe(403);
    expect(crossSuppliers.body.error.code).toBe('CROSS_BUSINESS_ACCESS_DENIED');

    const crossInventory = await request(app)
      .get(`/api/v1/business-owner/businesses/${businessAId}/inventory/items`)
      .set(OWNER_B);
    expect(crossInventory.status).toBe(403);

    const opsAuditCount = await BusinessAuditLogModel.countDocuments({
      businessId: businessAId,
      entityType: {
        $in: ['inventory_item', 'stock_movement', 'supplier', 'purchase_order', 'goods_receipt', 'supplier_payment'],
      },
    });
    expect(opsAuditCount).toBeGreaterThanOrEqual(8);
  });
});
