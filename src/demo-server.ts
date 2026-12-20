import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createIntegratedApp } from './app';
import {
  hashPassword,
  InMemoryAuthEmailAdapter,
  loadSharedAuthConfig,
  UserModel,
} from './modules/auth';
import {
  BusinessDocumentRecordModel,
  LocalDocumentStorageProvider,
} from './modules/business-owner';
import { renderStructuredReportPdf } from './modules/business-owner/utils/pdf-renderer.util';
import { DealModel } from './modules/deals/deals.module';
import { allocateNextDocumentVersion } from './modules/documents/document-version-counter.model';
import { seedCompleteLbiDemoEnvironment } from './scripts/seed-demo-complete';
import { seedDeccanIndustrialDemo } from './scripts/seed-demo-deccan';

if (process.env.NODE_ENV === 'production') {
  throw new Error('demo-server.ts must NEVER run in production');
}

process.env.NODE_ENV = 'demo';
process.env.MONGODB_DB_NAME = 'lbi_demo';

async function main(): Promise<void> {
  let replSet: MongoMemoryReplSet | null = null;
  const mongoUri = process.env.MONGODB_URI?.trim();

  if (mongoUri && (mongoUri.startsWith('mongodb://') || mongoUri.startsWith('mongodb+srv://'))) {
    await mongoose.connect(mongoUri, { dbName: 'lbi_demo' });
  } else {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri(), { dbName: 'lbi_demo' });
  }

  // 1. Seed Deccan Industrial Engineering Pvt Ltd (Hyderabad) — strictly gated to lbi_demo
  const seeded = await seedDeccanIndustrialDemo();

  // 2. Ensure Demo Admin and Demo Customer accounts exist in lbi_demo (idempotent)
  const adminEmail = 'demo.admin@deccan-industrial.lbi.demo';
  if (!(await UserModel.findOne({ email: adminEmail }))) {
    await UserModel.create({
      email: adminEmail,
      fullName: 'LBI Governance Admin (Demo)',
      passwordHash: await hashPassword(process.env.LBI_DEMO_ADMIN_PASSWORD ?? 'DeccanDemoAdmin#2026!'),
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
    });
  }

  const customerEmail = 'demo.customer@deccan-industrial.lbi.demo';
  if (!(await UserModel.findOne({ email: customerEmail }))) {
    await UserModel.create({
      email: customerEmail,
      fullName: 'Karthik Rao (Demo Customer)',
      passwordHash: await hashPassword(process.env.LBI_DEMO_CUSTOMER_PASSWORD ?? 'DeccanDemoCustomer#2026!'),
      role: 'CUSTOMER',
      status: 'ACTIVE',
      emailVerified: true,
    });
  }

  // 3. Seed one real stored PDF document for Document Intelligence live demo
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-jury-demo-docs-'));
  const storage = new LocalDocumentStorageProvider(path.join(tempDir, 'docs'));

  const gstPdf = renderStructuredReportPdf({
    title: 'Goods and Services Tax Registration Certificate',
    businessName: 'Deccan Industrial Engineering Pvt Ltd',
    generatedAt: '2026-04-10T10:00:00.000Z',
    reportingPeriodLabel: 'FY2025-26',
    currency: 'INR',
    sections: [
      {
        heading: 'Statutory Registration Details (Demo Fixture)',
        paragraphs: [
          'Goods and Services Tax Registration Certificate — Deccan Industrial Engineering Pvt Ltd, Jeedimetla Industrial Area, Hyderabad, Telangana.',
          'GSTIN: 36AABCD4521M1Z8 | PAN: AABCD4521M | CIN: U28999TG2019PTC134521',
          'Issue Date: 2025-04-10 | Declared FY2025-26 Turnover: INR 1,82,40,000.00',
        ],
      },
    ],
    notesAndDisclaimers: ['Synthetic lbi_demo fixture document for live jury demonstration.'],
  });

  const savedPdf = await storage.save({
    businessId: seeded.businessId,
    originalFileName: 'deccan-gst-certificate-fy26.pdf',
    mimeType: 'application/pdf',
    buffer: gstPdf.buffer,
  });

  const logicalDocId = `doc_${seeded.businessId}_gst_certificate_demo`;
  const existingStored = await BusinessDocumentRecordModel.findOne({ logicalDocumentId: logicalDocId });
  if (!existingStored) {
    const version = await allocateNextDocumentVersion(logicalDocId, 0);
    await BusinessDocumentRecordModel.create({
      logicalDocumentId: logicalDocId,
      documentScope: 'BUSINESS',
      businessId: new mongoose.Types.ObjectId(seeded.businessId),
      ownerId: seeded.ownerUserId,
      documentType: 'gst_certificate',
      title: 'Deccan Industrial GST Registration Certificate (FY2025-26)',
      changeSummary: 'Initial verified GST filing for live demo',
      fileMetadata: {
        originalFileName: 'deccan-gst-certificate-fy26.pdf',
        storedFileName: savedPdf.storedFileName,
        storageKey: savedPdf.storageKey,
        storageProvider: savedPdf.storageProvider,
        mimeType: 'application/pdf',
        sizeBytes: savedPdf.sizeBytes,
        sha256Checksum: savedPdf.sha256Checksum,
      },
      verificationStatus: 'approved',
      investorDisclosure: { approved: true, approvedAt: new Date() },
      accessClassification: 'INVESTOR_DISCLOSED',
      version,
      uploadedBy: seeded.ownerUserId,
      isActive: true,
    });
  }

  // 4. Seed one R3 Demo Deal with 3 dated milestones & DRAFT Non-Binding Term Sheet v1
  const existingDeal = await DealModel.findOne({
    businessId: new mongoose.Types.ObjectId(seeded.businessId),
    investorUserId: seeded.investorUserId,
  });
  if (!existingDeal) {
    const now = new Date();
    const dealCode = 'DEAL-2026-DECCAN';
    const checksum = crypto.createHash('sha256').update(`${dealCode}|v1`).digest('hex');
    await DealModel.create({
      dealCode,
      businessId: new mongoose.Types.ObjectId(seeded.businessId),
      businessName: 'Deccan Industrial Engineering Pvt Ltd',
      ownerId: seeded.ownerUserId,
      investorUserId: seeded.investorUserId,
      title: 'Deccan CNC Capacity Expansion Tranche (Demo Proposal)',
      instrumentType: 'EQUITY',
      investmentAmountPaise: 75000000, // INR 7,50,000
      preMoneyValuationPaise: 675000000, // INR 67,50,000
      equityPercentage: 10,
      currency: 'INR',
      status: 'TERM_SHEET_ISSUED',
      termSheets: [
        {
          version: 1,
          title: 'Deccan Industrial Engineering Pvt Ltd — DRAFT Term Sheet v1',
          generatedAt: now,
          generatedBy: seeded.investorUserId,
          generatedByRole: 'INVESTOR',
          instrumentType: 'EQUITY',
          investmentAmountPaise: 75000000,
          preMoneyValuationPaise: 675000000,
          equityPercentage: 10,
          fundingPurpose: '5-Axis CNC machine installation and raw-material buffer for Q2 industrial orders',
          investorRightsAndObligations: [
            'Monthly financial ledger summary and quarterly milestone verification access.',
            'Tranche disbursement tied strictly to dated milestone verification.',
          ],
          conditionsPrecedent: [
            'Completion of statutory GST/PAN/CIN verification and financial audit.',
            'Execution of definitive Share Subscription Agreement.',
          ],
          expiryDate: new Date('2026-08-31T00:00:00.000Z'),
          referencedDocumentIds: [],
          missingInformation: [],
          governingLaw: 'Laws of India (Jurisdiction: Hyderabad, Telangana)',
          summary:
            '[DRAFT] Non-binding commercial proposal for Deccan CNC Capacity Expansion Tranche across 3 dated milestones.',
          sha256Checksum: checksum,
          nonBindingNotice:
            'DRAFT / PROPOSAL — NON-BINDING COMMERCIAL SUMMARY. NOT A LEGALLY EXECUTED AGREEMENT.',
          status: 'DRAFT',
        },
      ],
      milestones: [
        {
          milestoneId: 'ms_deccan_01',
          sequence: 1,
          title: 'Statutory & Financial Due Diligence Sign-off',
          dueDate: new Date('2026-07-15T00:00:00.000Z'),
          trancheAmountPaise: 25000000,
          status: 'COMPLETED',
          evidenceNote: 'GST, PAN, and FY2025-26 ledger verified',
          updatedBy: seeded.ownerUserId,
          updatedAt: now,
          history: [],
        },
        {
          milestoneId: 'ms_deccan_02',
          sequence: 2,
          title: '5-Axis CNC Machine Delivery & Commissioning',
          dueDate: new Date('2026-09-30T00:00:00.000Z'),
          trancheAmountPaise: 30000000,
          status: 'IN_PROGRESS',
          updatedBy: seeded.ownerUserId,
          updatedAt: now,
          history: [],
        },
        {
          milestoneId: 'ms_deccan_03',
          sequence: 3,
          title: 'Q3 Commercial Batch Audit & Margin Recovery Check',
          dueDate: new Date('2026-12-15T00:00:00.000Z'),
          trancheAmountPaise: 20000000,
          status: 'PENDING',
          updatedBy: seeded.ownerUserId,
          updatedAt: now,
          history: [],
        },
      ],
      documents: [],
      createdBy: seeded.investorUserId,
    });
  }

  // 5. Seed complete 10-account, 15-business (24m financials), 3-investor, 10-deal synthetic lbi_demo dataset
  const completeDemo = await seedCompleteLbiDemoEnvironment(storage);

  const emailAdapter = new InMemoryAuthEmailAdapter();
  const app = createIntegratedApp({
    routerOptions: {
      authConfig: loadSharedAuthConfig({
        rateLimitAuthMax: 500,
        requireEmailVerification: false,
      }),
      authEmailAdapter: emailAdapter,
      documentStorage: storage,
      aiRateLimitMaxPerMinute: 60,
      documentUploadRateLimitMaxPerMinute: 60,
    },
  });

  const port = Number(process.env.PORT ?? 5000);
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(
      JSON.stringify({
        event: 'lbi_jury_demo_server_ready',
        port,
        dbName: 'lbi_demo',
        aiProvider: process.env.AI_PROVIDER ?? 'none',
        geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
        grokKeyConfigured: Boolean(process.env.GROK_API_KEY?.trim()),
        businessId: seeded.businessId,
        completeDemoSummary: completeDemo,
        healthUrl: `http://127.0.0.1:${port}/api/v1/health`,
      }),
    );
  });

  const shutdown = async () => {
    server.close();
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main();
