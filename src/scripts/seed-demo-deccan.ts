import mongoose, { Types } from 'mongoose';
import { InvestmentOpportunityModel } from '../modules/admin/admin-governance.module';
import { hashPassword, UserModel } from '../modules/auth';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
  ExpenseRecordModel,
  FinancialAccountModel,
  InventoryItemModel,
  LedgerTransactionModel,
  ProjectModel,
  PurchaseOrderModel,
  RevenueRecordModel,
  SupplierModel,
  WorkOrderModel,
} from '../modules/business-owner';
import { InvestorWatchlistModel } from '../modules/investor/investor-foundation.module';
import { MasterAiConversationModel } from '../modules/master-ai/models/master-ai-conversation.model';
import { BusinessWebsiteModel } from '../modules/public-website/public-website.module';

export interface SeedDeccanOptions {
  /** Only automated tests running on isolated in-memory lbi_test may set this to true. */
  allowIsolatedTestDb?: boolean;
}

export interface SeedDeccanResult {
  databaseName: string;
  businessId: string;
  ownerUserId: string;
  investorUserId: string;
  createdCounts: {
    users: number;
    businesses: number;
    accounts: number;
    revenues: number;
    expenses: number;
    inventoryItems: number;
    suppliers: number;
    purchaseOrders: number;
    projects: number;
    workOrders: number;
    documents: number;
    opportunities: number;
    websites: number;
    watchlists: number;
    sampleConversations: number;
  };
}

/**
 * Strictly guards against accidental seeding into lbi_dev or lbi_prod.
 */
export function assertDemoSeedDatabaseAllowed(
  databaseName: string,
  options: SeedDeccanOptions = {},
): void {
  const normalized = databaseName.trim().toLowerCase();
  if (normalized === 'lbi_demo') {
    return;
  }
  if (normalized === 'lbi_test' && options.allowIsolatedTestDb === true) {
    return;
  }
  throw new Error(
    `REFUSED TO SEED SYNTHETIC DEMO DATA into database "${databaseName}". Synthetic Deccan Industrial Engineering data is strictly restricted to "lbi_demo" (never lbi_dev or lbi_prod).`,
  );
}

/**
 * Idempotent, non-destructive seeder for synthetic demo business:
 * Deccan Industrial Engineering Pvt Ltd (Hyderabad, India) — 12 months FY2025-26 data.
 */
export async function seedDeccanIndustrialDemo(
  options: SeedDeccanOptions = {},
): Promise<SeedDeccanResult> {
  const dbName = mongoose.connection?.db?.databaseName ?? '';
  assertDemoSeedDatabaseAllowed(dbName, options);

  const created = {
    users: 0,
    businesses: 0,
    accounts: 0,
    revenues: 0,
    expenses: 0,
    inventoryItems: 0,
    suppliers: 0,
    purchaseOrders: 0,
    projects: 0,
    workOrders: 0,
    documents: 0,
    opportunities: 0,
    websites: 0,
    watchlists: 0,
    sampleConversations: 0,
  };

  // 1. Demo Owner & Demo Investor users (idempotent by email)
  let owner = await UserModel.findOne({ email: 'demo.owner@deccan-industrial.lbi.demo' });
  if (!owner) {
    owner = await UserModel.create({
      email: 'demo.owner@deccan-industrial.lbi.demo',
      fullName: 'Raghavendra Rao (Demo Owner)',
      passwordHash: await hashPassword('DeccanDemoOwner#2026!'),
      role: 'BUSINESS_OWNER',
      status: 'ACTIVE',
      emailVerified: true,
    });
    created.users += 1;
  }

  let investor = await UserModel.findOne({ email: 'demo.investor@deccan-industrial.lbi.demo' });
  if (!investor) {
    investor = await UserModel.create({
      email: 'demo.investor@deccan-industrial.lbi.demo',
      fullName: 'Ananya Reddy (Demo Investor)',
      passwordHash: await hashPassword('DeccanDemoInvestor#2026!'),
      role: 'INVESTOR',
      status: 'ACTIVE',
      emailVerified: true,
    });
    created.users += 1;
  }

  const ownerId = owner._id.toString();
  const investorId = investor._id.toString();

  // 2. Synthetic Deccan Industrial Engineering Pvt Ltd (Hyderabad, India)
  let biz = await BusinessModel.findOne({
    ownerId,
    businessName: 'Deccan Industrial Engineering Pvt Ltd',
  });
  if (!biz) {
    biz = await BusinessModel.create({
      ownerId,
      businessName: 'Deccan Industrial Engineering Pvt Ltd',
      description:
        '[DEMO] Synthetic demo industrial engineering & heavy mechanical manufacturing unit in Hyderabad, India.',
      businessType: 'manufacturing',
      industry: 'Industrial Engineering and Manufacturing',
      category: 'manufacturing_and_industrial',
      ownershipStructure: 'private_limited',
      address: {
        line1: 'Plot 42, Phase II, Jeedimetla Industrial Area',
        city: 'Hyderabad',
        district: 'Medchal-Malkajgiri',
        state: 'Telangana',
        pinCode: '500055',
      },
      contact: {
        email: 'ops@deccan-industrial.lbi.demo',
        phone: '+919849001122',
      },
      verificationStatus: 'approved',
      isActive: true,
      investorDisclosure: {
        profileDiscoverable: true,
        financialSummaryEnabled: true,
      },
    });
    created.businesses += 1;
  }

  const businessId = biz._id;

  // 3. Chart of Accounts (idempotent by accountCode)
  const accountSpecs = [
    { accountCode: 'BANK-1010', name: 'HDFC Industrial Bank', accountType: 'asset', subType: 'bank' },
    { accountCode: 'INV-RM', name: 'Raw Material Inventory', accountType: 'asset', subType: 'inventory' },
    { accountCode: 'AP-2000', name: 'Supplier Payables', accountType: 'liability', subType: 'accounts_payable' },
    { accountCode: 'REV-4000', name: 'Industrial Equipment Sales', accountType: 'revenue', subType: 'operating_revenue' },
    { accountCode: 'EXP-5200', name: 'Raw Materials & Shop Operations', accountType: 'expense', subType: 'operating_expense' },
  ] as const;

  const accountIds = new Map<string, Types.ObjectId>();
  for (const spec of accountSpecs) {
    let acc = await FinancialAccountModel.findOne({ businessId, accountCode: spec.accountCode });
    if (!acc) {
      acc = await FinancialAccountModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        accountCode: spec.accountCode,
        name: spec.name,
        accountType: spec.accountType,
        subType: spec.subType,
        currency: 'INR',
        isActive: true,
      });
      created.accounts += 1;
    }
    accountIds.set(spec.accountCode, acc._id);
  }

  // 4. 12 consecutive months of FY2025-26 Revenue & Expense records (Apr 2025 - Mar 2026)
  // Includes realistic Q3 raw-material cost escalation & margin squeeze for Master AI demos
  const monthlyPlan = [
    { month: '2025-04', rev: '420000.00', exp: '315000.00' },
    { month: '2025-05', rev: '440000.00', exp: '325000.00' },
    { month: '2025-06', rev: '465000.00', exp: '340000.00' },
    { month: '2025-07', rev: '485000.00', exp: '355000.00' },
    { month: '2025-08', rev: '505000.00', exp: '370000.00' },
    { month: '2025-09', rev: '520000.00', exp: '385000.00' },
    { month: '2025-10', rev: '510000.00', exp: '445000.00' }, // Q3 steel escalation begins
    { month: '2025-11', rev: '495000.00', exp: '465000.00' },
    { month: '2025-12', rev: '480000.00', exp: '490000.00' }, // Q3 margin inversion
    { month: '2026-01', rev: '535000.00', exp: '410000.00' },
    { month: '2026-02', rev: '560000.00', exp: '420000.00' },
    { month: '2026-03', rev: '590000.00', exp: '435000.00' },
  ];

  for (const row of monthlyPlan) {
    const txDate = new Date(`${row.month}-15T10:00:00.000Z`);
    const revRef = `DECCAN-DEMO-REV-${row.month}`;
    const existingRev = await RevenueRecordModel.findOne({ businessId, referenceNumber: revRef });
    if (!existingRev) {
      const revLedger = await LedgerTransactionModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        transactionNumber: `TXN-${revRef}`,
        entryType: 'revenue',
        transactionDate: txDate,
        description: `[DEMO] Industrial contract billing ${row.month}`,
        category: 'product_sales',
        paymentMethod: 'bank_transfer',
        referenceNumber: revRef,
        currency: 'INR',
        status: 'posted',
        totalDebit: Types.Decimal128.fromString(row.rev),
        totalCredit: Types.Decimal128.fromString(row.rev),
        lines: [
          {
            accountId: accountIds.get('BANK-1010')!,
            accountCode: 'BANK-1010',
            accountName: 'HDFC Industrial Bank',
            accountType: 'asset',
            side: 'debit',
            amount: Types.Decimal128.fromString(row.rev),
          },
          {
            accountId: accountIds.get('REV-4000')!,
            accountCode: 'REV-4000',
            accountName: 'Industrial Equipment Sales',
            accountType: 'revenue',
            side: 'credit',
            amount: Types.Decimal128.fromString(row.rev),
          },
        ],
      });
      await RevenueRecordModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        source: 'b2b_contract',
        category: 'product_sales',
        description: `[DEMO] Hydraulic & CNC delivery ${row.month}`,
        amount: Types.Decimal128.fromString(row.rev),
        currency: 'INR',
        revenueDate: txDate,
        paymentMethod: 'bank_transfer',
        referenceNumber: revRef,
        debitAccountId: accountIds.get('BANK-1010')!,
        revenueAccountId: accountIds.get('REV-4000')!,
        ledgerTransactionId: revLedger._id,
        status: 'posted',
      });
      created.revenues += 1;
    }

    const expRef = `DECCAN-DEMO-EXP-${row.month}`;
    const existingExp = await ExpenseRecordModel.findOne({ businessId, referenceNumber: expRef });
    if (!existingExp) {
      const expLedger = await LedgerTransactionModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        transactionNumber: `TXN-${expRef}`,
        entryType: 'expense',
        transactionDate: txDate,
        description: `[DEMO] Alloy steel & plant power ${row.month}`,
        category: 'raw_materials',
        paymentMethod: 'bank_transfer',
        referenceNumber: expRef,
        currency: 'INR',
        status: 'posted',
        totalDebit: Types.Decimal128.fromString(row.exp),
        totalCredit: Types.Decimal128.fromString(row.exp),
        lines: [
          {
            accountId: accountIds.get('EXP-5200')!,
            accountCode: 'EXP-5200',
            accountName: 'Raw Materials & Shop Operations',
            accountType: 'expense',
            side: 'debit',
            amount: Types.Decimal128.fromString(row.exp),
          },
          {
            accountId: accountIds.get('BANK-1010')!,
            accountCode: 'BANK-1010',
            accountName: 'HDFC Industrial Bank',
            accountType: 'asset',
            side: 'credit',
            amount: Types.Decimal128.fromString(row.exp),
          },
        ],
      });
      await ExpenseRecordModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        category: 'raw_materials',
        vendorName: 'Hyderabad Alloy Steels Pvt Ltd',
        description: `[DEMO] Steel billets, tooling & utilities ${row.month}`,
        amount: Types.Decimal128.fromString(row.exp),
        currency: 'INR',
        expenseDate: txDate,
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        paidDate: txDate,
        referenceNumber: expRef,
        expenseAccountId: accountIds.get('EXP-5200')!,
        paymentAccountId: accountIds.get('BANK-1010')!,
        paymentLedgerTransactionId: expLedger._id,
        isRecurring: false,
      });
      created.expenses += 1;
    }
  }

  // 5. Inventory Items with intentional material shortages
  let steelItem = await InventoryItemModel.findOne({ businessId, itemCode: 'STL-MS-10MM' });
  if (!steelItem) {
    steelItem = await InventoryItemModel.create({
      businessId,
      ownerId,
      createdBy: ownerId,
      itemCode: 'STL-MS-10MM',
      name: 'MS Steel Plate 10mm',
      itemType: 'raw_material',
      category: 'metals_and_alloys',
      unitOfMeasure: 'kg',
      reservedQuantity: Types.Decimal128.fromString('20.000'),
      availableQuantity: Types.Decimal128.fromString('120.000'),
      damagedQuantity: Types.Decimal128.fromString('0.000'),
      minimumStockQuantity: Types.Decimal128.fromString('500.000'),
      weightedAverageUnitCost: Types.Decimal128.fromString('94.00'),
      totalInventoryValue: Types.Decimal128.fromString('13160.00'),
      currency: 'INR',
      inventoryAccountId: accountIds.get('INV-RM')!,
      status: 'active',
    });
    created.inventoryItems += 1;
  }

  let sealItem = await InventoryItemModel.findOne({ businessId, itemCode: 'HYD-SEAL-25' });
  if (!sealItem) {
    sealItem = await InventoryItemModel.create({
      businessId,
      ownerId,
      createdBy: ownerId,
      itemCode: 'HYD-SEAL-25',
      name: 'High-Pressure Hydraulic Seal Kit 25mm',
      itemType: 'consumable',
      category: 'consumables',
      unitOfMeasure: 'piece',
      reservedQuantity: Types.Decimal128.fromString('0.000'),
      availableQuantity: Types.Decimal128.fromString('8.000'),
      damagedQuantity: Types.Decimal128.fromString('0.000'),
      minimumStockQuantity: Types.Decimal128.fromString('40.000'),
      weightedAverageUnitCost: Types.Decimal128.fromString('450.00'),
      totalInventoryValue: Types.Decimal128.fromString('3600.00'),
      currency: 'INR',
      status: 'active',
    });
    created.inventoryItems += 1;
  }

  // 6. Supplier + 4 Purchase Orders demonstrating material cost escalation (+39.5%)
  let supplier = await SupplierModel.findOne({ businessId, supplierCode: 'SUP-HYD-ALLOY-01' });
  if (!supplier) {
    supplier = await SupplierModel.create({
      businessId,
      ownerId,
      createdBy: ownerId,
      supplierCode: 'SUP-HYD-ALLOY-01',
      name: 'Hyderabad Alloy Steels Pvt Ltd',
      contact: {
        contactPerson: 'Srinivasulu Naidu',
        email: 'sales@hydalloys.lbi.demo',
        phone: '+919849112233',
      },
      address: {
        line1: 'Plot 18, Balanagar Industrial Estate',
        city: 'Hyderabad',
        district: 'Medchal-Malkajgiri',
        state: 'Telangana',
        pinCode: '500037',
      },
      status: 'active',
    });
    created.suppliers += 1;
  }

  const poPlans = [
    { poNumber: 'PO-DECCAN-001', date: '2025-05-10T09:00:00.000Z', unitPrice: '76.00', total: '76000.00' },
    { poNumber: 'PO-DECCAN-002', date: '2025-08-10T09:00:00.000Z', unitPrice: '78.00', total: '78000.00' },
    { poNumber: 'PO-DECCAN-003', date: '2025-10-10T09:00:00.000Z', unitPrice: '82.00', total: '82000.00' },
    { poNumber: 'PO-DECCAN-004', date: '2025-12-10T09:00:00.000Z', unitPrice: '106.00', total: '106000.00' },
  ];

  for (const po of poPlans) {
    const existingPo = await PurchaseOrderModel.findOne({ businessId, poNumber: po.poNumber });
    if (!existingPo) {
      await PurchaseOrderModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        poNumber: po.poNumber,
        supplierId: supplier._id,
        orderDate: new Date(po.date),
        expectedDeliveryDate: new Date(po.date),
        currency: 'INR',
        status: 'received',
        lines: [
          {
            itemId: steelItem._id,
            itemCode: steelItem.itemCode,
            itemName: steelItem.name,
            unitOfMeasure: 'kg',
            orderedQuantity: Types.Decimal128.fromString('1000.000'),
            receivedQuantity: Types.Decimal128.fromString('1000.000'),
            unitPrice: Types.Decimal128.fromString(po.unitPrice),
            discountAmount: Types.Decimal128.fromString('0.00'),
            taxRateBps: 0,
            taxAmount: Types.Decimal128.fromString('0.00'),
            lineTotal: Types.Decimal128.fromString(po.total),
          },
        ],
        subtotal: Types.Decimal128.fromString(po.total),
        totalDiscount: Types.Decimal128.fromString('0.00'),
        totalTax: Types.Decimal128.fromString('0.00'),
        grandTotal: Types.Decimal128.fromString(po.total),
        totalReceivedValue: Types.Decimal128.fromString(po.total),
        totalPaidAmount: Types.Decimal128.fromString(po.total),
        outstandingPayableAmount: Types.Decimal128.fromString('0.00'),
      });
      created.purchaseOrders += 1;
    }
  }

  // 7. Three Industrial Projects (including delays & budget overruns) + Work Orders
  const projectPlans = [
    {
      projectCode: 'PRJ-DECCAN-01',
      name: 'Port Crane Hydraulic Press Assembly',
      status: 'active' as const,
      budget: '350000.00',
      actualCost: '435000.00', // Over budget & overdue
      startDate: new Date('2025-07-01T00:00:00.000Z'),
      targetEndDate: new Date('2025-11-30T00:00:00.000Z'),
      woNumber: 'WO-DECCAN-01',
    },
    {
      projectCode: 'PRJ-DECCAN-02',
      name: 'CNC Valve Housing Export Batch',
      status: 'completed' as const,
      budget: '280000.00',
      actualCost: '252000.00', // Under budget
      startDate: new Date('2025-04-01T00:00:00.000Z'),
      targetEndDate: new Date('2025-09-30T00:00:00.000Z'),
      woNumber: 'WO-DECCAN-02',
    },
    {
      projectCode: 'PRJ-DECCAN-03',
      name: 'Thermal Heat Exchanger Manifold Line',
      status: 'active' as const,
      budget: '400000.00',
      actualCost: '310000.00', // Delayed schedule
      startDate: new Date('2025-10-01T00:00:00.000Z'),
      targetEndDate: new Date('2026-01-31T00:00:00.000Z'),
      woNumber: 'WO-DECCAN-03',
    },
  ];

  for (const p of projectPlans) {
    let proj = await ProjectModel.findOne({ businessId, projectCode: p.projectCode });
    if (!proj) {
      proj = await ProjectModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        updatedBy: ownerId,
        projectCode: p.projectCode,
        name: p.name,
        status: p.status,
        startDate: p.startDate,
        targetEndDate: p.targetEndDate,
        budgetAmount: Types.Decimal128.fromString(p.budget),
        currency: 'INR',
        milestones: [
          { title: 'Raw Material Fabrication', status: 'completed', dueDate: p.startDate, weightPercent: 50 },
          {
            title: 'Precision QA & Delivery',
            status: p.status === 'completed' ? 'completed' : 'in_progress',
            dueDate: p.targetEndDate,
            weightPercent: 50,
          },
        ],
      });
      created.projects += 1;
    }

    const existingWo = await WorkOrderModel.findOne({ businessId, workOrderNumber: p.woNumber });
    if (!existingWo) {
      await WorkOrderModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        updatedBy: ownerId,
        projectId: proj._id,
        workOrderNumber: p.woNumber,
        title: `${p.name} Shop Execution`,
        status: p.status === 'completed' ? 'completed' : 'in_progress',
        dueDate: p.targetEndDate,
        plannedQuantity: Types.Decimal128.fromString('10.000'),
        currency: 'INR',
        totalMaterialCost: Types.Decimal128.fromString('0.00'),
        totalLabourAndOperationalCost: Types.Decimal128.fromString(p.actualCost),
        totalActualCost: Types.Decimal128.fromString(p.actualCost),
      });
      created.workOrders += 1;
    }
  }

  // 8. Partial Document Completeness (PAN & GST approved; Incorporation missing intentionally)
  for (const docSpec of [
    { documentType: 'pan_card' as const, title: 'Deccan PAN Registration (Demo)' },
    { documentType: 'gst_certificate' as const, title: 'Deccan Telangana GSTIN Certificate (Demo)' },
  ]) {
    const existingDoc = await BusinessDocumentRecordModel.findOne({
      businessId,
      documentType: docSpec.documentType,
      isActive: { $ne: false },
    });
    if (!existingDoc) {
      await BusinessDocumentRecordModel.create({
        businessId,
        ownerId,
        uploadedBy: ownerId,
        documentType: docSpec.documentType,
        title: docSpec.title,
        fileMetadata: {
          originalFileName: `${docSpec.documentType}.pdf`,
          storedFileName: `demo-${docSpec.documentType}.pdf`,
          storageKey: `demo/${businessId.toString()}/${docSpec.documentType}.pdf`,
          storageProvider: 'local',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
          sha256Checksum: '0'.repeat(64),
        },
        verificationStatus: 'approved',
        verification: { remarks: 'Synthetic demo approved metadata' },
        investorDisclosure: { approved: true, approvedAt: new Date(), approvedBy: ownerId },
        isActive: true,
      });
      created.documents += 1;
    }
  }

  // 9. Published Opportunity, Public Website & Investor Watchlist Context
  const existingOpp = await InvestmentOpportunityModel.findOne({
    businessId,
    title: 'Hyderabad 5-Axis CNC & Hydraulic Line Expansion (Demo)',
  });
  if (!existingOpp) {
    await InvestmentOpportunityModel.create({
      businessId,
      createdByUserId: ownerId,
      title: 'Hyderabad 5-Axis CNC & Hydraulic Line Expansion (Demo)',
      summary:
        '[DEMO] Expanding CNC machining and hydraulic press assembly capacity in Jeedimetla Industrial Area, Hyderabad.',
      targetAmountPaise: 500000000, // INR 50,00,000
      fundingPurpose: 'Machinery expansion and raw material working capital',
      businessStage: 'ESTABLISHED',
      publicationStatus: 'PUBLISHED',
    });
    created.opportunities += 1;
  }

  const existingSite = await BusinessWebsiteModel.findOne({ slug: 'deccan-industrial-engineering-hyd' });
  if (!existingSite) {
    await BusinessWebsiteModel.create({
      businessId,
      ownerId,
      slug: 'deccan-industrial-engineering-hyd',
      displayName: 'Deccan Industrial Engineering Pvt Ltd',
      tagline: 'Precision CNC Fabrication & Industrial Hydraulic Systems - Hyderabad',
      city: 'Hyderabad',
      district: 'Medchal-Malkajgiri',
      state: 'Telangana',
      status: 'PUBLISHED',
      publishedAt: new Date(),
      services: [
        { name: '5-Axis CNC Machining', description: 'High-tolerance industrial components' },
        { name: 'Hydraulic Press Fabrication', description: 'Custom heavy-duty hydraulic assemblies' },
      ],
    });
    created.websites += 1;
  }

  const existingWatch = await InvestorWatchlistModel.findOne({
    investorUserId: investor._id,
    businessId,
  });
  if (!existingWatch) {
    await InvestorWatchlistModel.create({
      investorUserId: investor._id,
      businessId,
      folderName: 'Telangana Manufacturing Demo',
      privateNotes: '[DEMO] Monitoring Q3 steel cost escalation and PRJ-DECCAN-01 recovery.',
    });
    created.watchlists += 1;
  }

  // 10. Monthly AI Analysis Sample Conversation (idempotent by conversationId)
  const sampleConvId = 'conv_deccan_demo_fy2025_26';
  const existingConv = await MasterAiConversationModel.findOne({ conversationId: sampleConvId });
  if (!existingConv) {
    await MasterAiConversationModel.create({
      conversationId: sampleConvId,
      userId: ownerId,
      userRole: 'BUSINESS_OWNER',
      portalType: 'BUSINESS_OWNER',
      title: '[DEMO] FY2025-26 Monthly Business Performance Review',
      businessContext: {
        businessId,
        businessName: biz.businessName,
        compareBusinessIds: [],
        financialYear: 'FY2025-26',
        lastIntent: 'BUSINESS_ANALYSIS',
      },
      messages: [
        {
          messageId: 'msg_deccan_demo_1',
          sender: 'user',
          content: 'Analyze Deccan Industrial Engineering performance across FY2025-26.',
          agentNames: [],
          sourceRecordIds: [],
          limitations: [],
          createdAt: new Date('2026-03-20T10:00:00.000Z'),
        },
        {
          messageId: 'msg_deccan_demo_2',
          sender: 'assistant',
          content:
            '[SYNTHETIC DEMO DATA] FY2025-26 recorded 12 months of operations with Q3 steel price escalation (+39.5% on MS Steel Plate 10mm) and an ₹85,000 budget overrun on PRJ-DECCAN-01.',
          summary: 'FY2025-26 synthetic demo review highlighting Q3 cost escalation and PRJ-DECCAN-01 overrun.',
          intent: 'BUSINESS_ANALYSIS',
          status: 'SUCCESS',
          agentNames: ['Business Intelligence Agent'],
          provider: 'deterministic_fallback',
          model: null,
          sourceRecordIds: [businessId.toString()],
          limitations: ['SYNTHETIC DEMO DATA: Seeded in lbi_demo only.'],
          createdAt: new Date('2026-03-20T10:00:02.000Z'),
        },
      ],
      agentExecutionRefs: [],
      status: 'active',
    });
    created.sampleConversations += 1;
  }

  return {
    databaseName: dbName,
    businessId: businessId.toString(),
    ownerUserId: ownerId,
    investorUserId: investorId,
    createdCounts: created,
  };
}
