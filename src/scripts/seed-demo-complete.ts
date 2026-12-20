import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { InvestmentOpportunityModel } from '../modules/admin/admin-governance.module';
import { AdminActionLogModel, hashPassword, SecurityEventModel, sha256Hex, UserModel } from '../modules/auth';
import {
  BusinessDocumentRecordModel,
  BusinessModel,
  DocumentStorageProvider,
  ExpenseRecordModel,
  FinancialAccountModel,
  FundingRequirementModel,
  InventoryItemModel,
  LedgerTransactionModel,
  ProjectModel,
  PurchaseOrderModel,
  RevenueRecordModel,
  SupplierModel,
  WorkOrderModel,
} from '../modules/business-owner';
import { BusinessCategory, BusinessType, VerificationStatus } from '../modules/business-owner/constants/business.constants';
import { renderStructuredReportPdf } from '../modules/business-owner/utils/pdf-renderer.util';
import { DealModel, DealStatus } from '../modules/deals/deals.module';
import { allocateNextDocumentVersion } from '../modules/documents/document-version-counter.model';
import {
  InvestorBusinessInterestModel,
  InvestorComparisonModel,
  InvestorDueDiligenceNoteModel,
  InvestorFinancialProfileModel,
  InvestorNotificationModel,
  InvestorOwnerMessageModel,
  InvestorPreferencesModel,
  InvestorProfileModel,
  InvestorVerificationModel,
  InvestorWatchlistModel,
} from '../modules/investor/investor-foundation.module';
import {
  executePaperOrderForInvestor,
  InvestorPaperOrderModel,
} from '../modules/investor/investor-virtual-market.module';
import { MasterAiConversationModel } from '../modules/master-ai/models/master-ai-conversation.model';
import { BusinessWebsiteModel } from '../modules/public-website/public-website.module';
import { assertDemoSeedDatabaseAllowed } from './seed-demo-deccan';

export interface DemoAccountCredential {
  key: string;
  label: string;
  email: string;
  password: string;
  role: 'SUPER_ADMIN' | 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER';
  fullName: string;
  portalPath: string;
  sectorFocus: string;
}

/**
 * Local-only synthetic demo accounts strictly restricted to lbi_demo.
 * Never used in lbi_dev, lbi_test, or production.
 */
export const COMPLETE_DEMO_ACCOUNTS: readonly DemoAccountCredential[] = [
  {
    key: 'admin',
    label: 'Super Admin',
    email: 'demo.admin@lbi.demo',
    password: 'LbiDemoAdmin#2026!',
    role: 'SUPER_ADMIN',
    fullName: 'Arjun Varma (Demo Super Admin)',
    portalPath: '/admin',
    sectorFocus: 'Platform Governance, Document & KYC Review, Audit Logs',
  },
  {
    key: 'owner_mfg',
    label: 'Business Owner 1 — Manufacturing',
    email: 'owner.manufacturing@lbi.demo',
    password: 'LbiDemoMfg#2026!',
    role: 'BUSINESS_OWNER',
    fullName: 'Suresh Babu Naidu',
    portalPath: '/owner',
    sectorFocus: 'Manufacturing & Industrial Engineering',
  },
  {
    key: 'owner_agri',
    label: 'Business Owner 2 — Agriculture',
    email: 'owner.agriculture@lbi.demo',
    password: 'LbiDemoAgri#2026!',
    role: 'BUSINESS_OWNER',
    fullName: 'Lakshmi Narayana Reddy',
    portalPath: '/owner',
    sectorFocus: 'Agriculture & Cold-Chain Food Processing',
  },
  {
    key: 'owner_health',
    label: 'Business Owner 3 — Healthcare',
    email: 'owner.healthcare@lbi.demo',
    password: 'LbiDemoHealth#2026!',
    role: 'BUSINESS_OWNER',
    fullName: 'Dr. Padma Priya',
    portalPath: '/owner',
    sectorFocus: 'Healthcare, Diagnostics & Pharma',
  },
  {
    key: 'owner_tech',
    label: 'Business Owner 4 — Technology',
    email: 'owner.technology@lbi.demo',
    password: 'LbiDemoTech#2026!',
    role: 'BUSINESS_OWNER',
    fullName: 'Vikram Aditya Rao',
    portalPath: '/owner',
    sectorFocus: 'Technology, Industrial IoT & FinOps SaaS',
  },
  {
    key: 'owner_retail',
    label: 'Business Owner 5 — Retail',
    email: 'owner.retail@lbi.demo',
    password: 'LbiDemoRetail#2026!',
    role: 'BUSINESS_OWNER',
    fullName: 'Meenakshi Devi',
    portalPath: '/owner',
    sectorFocus: 'Retail, Handlooms & Regional Superstores',
  },
  {
    key: 'investor_ind',
    label: 'Investor 1 — Manufacturing & Industrial',
    email: 'investor.industrial@lbi.demo',
    password: 'LbiDemoInvInd#2026!',
    role: 'INVESTOR',
    fullName: 'Rajeshwar Capital Partners',
    portalPath: '/investor',
    sectorFocus: 'Manufacturing & Industrial Growth',
  },
  {
    key: 'investor_agri',
    label: 'Investor 2 — Agriculture & Food Processing',
    email: 'investor.agri@lbi.demo',
    password: 'LbiDemoInvAgri#2026!',
    role: 'INVESTOR',
    fullName: 'Godavari Agri Ventures',
    portalPath: '/investor',
    sectorFocus: 'Agriculture, Cold-Chain & Food Processing',
  },
  {
    key: 'investor_tech',
    label: 'Investor 3 — Technology & Healthcare',
    email: 'investor.techhealth@lbi.demo',
    password: 'LbiDemoInvTech#2026!',
    role: 'INVESTOR',
    fullName: 'Deccan HealthTech Fund',
    portalPath: '/investor',
    sectorFocus: 'Technology, SaaS & Healthcare',
  },
  {
    key: 'customer_1',
    label: 'Customer 1 — Local Explorer',
    email: 'demo.customer@lbi.demo',
    password: 'LbiDemoCust#2026!',
    role: 'CUSTOMER',
    fullName: 'Kiran Kumar (Demo Customer)',
    portalPath: '/customer',
    sectorFocus: 'Public Local Business Discovery & Enquiries',
  },
] as const;

type RiskArchetype = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

interface DemoBusinessBlueprint {
  code: string;
  ownerKey: string;
  businessName: string;
  slug: string;
  businessType: BusinessType;
  category: BusinessCategory;
  industry: string;
  city: string;
  district: string;
  state: string;
  pinCode: string;
  verificationStatus: VerificationStatus;
  verificationRemark?: string;
  riskProfile: RiskArchetype;
  baseMonthlyRevInr: number;
  fundingAmountInr: number;
  fundingPurpose: string;
  gstin: string;
  pan: string;
  cin: string;
  seedVersionedDoc?: boolean;
}

const DEMO_BUSINESS_BLUEPRINTS: readonly DemoBusinessBlueprint[] = [
  // Owner 1 — Manufacturing (3 businesses)
  {
    code: 'MFG01',
    ownerKey: 'owner_mfg',
    businessName: 'Vizag Precision Hydraulics Pvt Ltd',
    slug: 'vizag-precision-hydraulics',
    businessType: 'manufacturing',
    category: 'manufacturing_and_industrial',
    industry: 'Precision Hydraulics & CNC Manufacturing',
    city: 'Visakhapatnam',
    district: 'Visakhapatnam',
    state: 'Andhra Pradesh',
    pinCode: '530012',
    verificationStatus: 'approved',
    riskProfile: 'LOW',
    baseMonthlyRevInr: 620000,
    fundingAmountInr: 7500000,
    fundingPurpose: 'Automated CNC turning center and port-equipment hydraulic test rig',
    gstin: '37AABCV1001M1Z2',
    pan: 'AABCV1001M',
    cin: 'U29100AP2018PTC108101',
    seedVersionedDoc: true,
  },
  {
    code: 'MFG02',
    ownerKey: 'owner_mfg',
    businessName: 'Vijayawada Auto Forgings LLP',
    slug: 'vijayawada-auto-forgings',
    businessType: 'manufacturing',
    category: 'automotive_and_mobility',
    industry: 'Automotive Forgings & Axle Components',
    city: 'Vijayawada',
    district: 'NTR',
    state: 'Andhra Pradesh',
    pinCode: '520007',
    verificationStatus: 'approved',
    riskProfile: 'MODERATE',
    baseMonthlyRevInr: 540000,
    fundingAmountInr: 12000000,
    fundingPurpose: 'Heat-treatment furnace modernization and alloy billet inventory',
    gstin: '37AABFV2002N1Z4',
    pan: 'AABFV2002N',
    cin: 'AAK-4421',
    seedVersionedDoc: true,
  },
  {
    code: 'MFG03',
    ownerKey: 'owner_mfg',
    businessName: 'Kakinada Marine Valves & Castings',
    slug: 'kakinada-marine-valves',
    businessType: 'manufacturing',
    category: 'manufacturing_and_industrial',
    industry: 'Marine Valves & Industrial Castings',
    city: 'Kakinada',
    district: 'Kakinada',
    state: 'Andhra Pradesh',
    pinCode: '533005',
    verificationStatus: 'submitted',
    verificationRemark: 'Submitted for statutory GST & foundry license verification',
    riskProfile: 'HIGH',
    baseMonthlyRevInr: 390000,
    fundingAmountInr: 9000000,
    fundingPurpose: 'Foundry induction furnace overhaul and port-export compliance',
    gstin: '37AABCK3003P1Z6',
    pan: 'AABCK3003P',
    cin: 'U27310AP2020PTC114203',
  },

  // Owner 2 — Agriculture (3 businesses)
  {
    code: 'AGR01',
    ownerKey: 'owner_agri',
    businessName: 'Godavari Cold-Chain Agro Exports Pvt Ltd',
    slug: 'godavari-cold-chain-agro',
    businessType: 'agriculture',
    category: 'agriculture_and_agritech',
    industry: 'Cold-Chain Storage & Agro Exports',
    city: 'Rajahmundry',
    district: 'East Godavari',
    state: 'Andhra Pradesh',
    pinCode: '533101',
    verificationStatus: 'approved',
    riskProfile: 'LOW',
    baseMonthlyRevInr: 580000,
    fundingAmountInr: 6000000,
    fundingPurpose: 'Solar-assisted 2,500 MT multi-commodity cold storage expansion',
    gstin: '37AABCG4004Q1Z8',
    pan: 'AABCG4004Q',
    cin: 'U01409AP2019PTC112304',
    seedVersionedDoc: true,
  },
  {
    code: 'AGR02',
    ownerKey: 'owner_agri',
    businessName: 'Guntur Spice & Millet Processing Co',
    slug: 'guntur-spice-millet-processing',
    businessType: 'agriculture',
    category: 'food_and_beverage',
    industry: 'Spice Grading & Millet Value-Added Processing',
    city: 'Guntur',
    district: 'Guntur',
    state: 'Andhra Pradesh',
    pinCode: '522002',
    verificationStatus: 'approved',
    riskProfile: 'MODERATE',
    baseMonthlyRevInr: 460000,
    fundingAmountInr: 4500000,
    fundingPurpose: 'Optical color-sorter line and FSSAI export packaging unit',
    gstin: '37AABCG5005R1Z1',
    pan: 'AABCG5005R',
    cin: 'U15499AP2021PTC118505',
  },
  {
    code: 'AGR03',
    ownerKey: 'owner_agri',
    businessName: 'Kurnool Drip Irrigation Systems',
    slug: 'kurnool-drip-irrigation',
    businessType: 'agriculture',
    category: 'agriculture_and_agritech',
    industry: 'Micro-Irrigation & Precision Farming Hardware',
    city: 'Kurnool',
    district: 'Kurnool',
    state: 'Andhra Pradesh',
    pinCode: '518002',
    verificationStatus: 'resubmission_required',
    verificationRemark: 'Resubmission requested: Updated FY2025-26 GST filing and BIS extrusion certificate needed',
    riskProfile: 'HIGH',
    baseMonthlyRevInr: 340000,
    fundingAmountInr: 5000000,
    fundingPurpose: 'HDPE lateral extrusion line and Rayalaseema dealer distribution',
    gstin: '37AABCK6006S1Z3',
    pan: 'AABCK6006S',
    cin: 'U25209AP2020PTC115606',
  },

  // Owner 3 — Healthcare (3 businesses)
  {
    code: 'HLT01',
    ownerKey: 'owner_health',
    businessName: 'Tirupati Diagnostic & Imaging Centre Pvt Ltd',
    slug: 'tirupati-diagnostic-imaging',
    businessType: 'healthcare',
    category: 'healthcare_and_wellness',
    industry: 'Medical Diagnostics & MRI/CT Imaging',
    city: 'Tirupati',
    district: 'Tirupati',
    state: 'Andhra Pradesh',
    pinCode: '517501',
    verificationStatus: 'approved',
    riskProfile: 'LOW',
    baseMonthlyRevInr: 680000,
    fundingAmountInr: 8500000,
    fundingPurpose: '1.5T MRI upgrade and NABL automated pathology hub',
    gstin: '37AABCT7007T1Z5',
    pan: 'AABCT7007T',
    cin: 'U85195AP2017PTC106707',
    seedVersionedDoc: true,
  },
  {
    code: 'HLT02',
    ownerKey: 'owner_health',
    businessName: 'Amaravati MediCare Labs LLP',
    slug: 'amaravati-medicare-labs',
    businessType: 'healthcare',
    category: 'healthcare_and_wellness',
    industry: 'Clinical Pathology & Preventive Healthcare',
    city: 'Vijayawada',
    district: 'NTR',
    state: 'Andhra Pradesh',
    pinCode: '520010',
    verificationStatus: 'approved',
    riskProfile: 'MODERATE',
    baseMonthlyRevInr: 490000,
    fundingAmountInr: 6500000,
    fundingPurpose: '12 spoke sample-collection centres across Krishna & Guntur',
    gstin: '37AABFA8008U1Z7',
    pan: 'AABFA8008U',
    cin: 'AAL-8008',
  },
  {
    code: 'HLT03',
    ownerKey: 'owner_health',
    businessName: 'Nellore Generic Pharma Distributors',
    slug: 'nellore-generic-pharma',
    businessType: 'healthcare',
    category: 'healthcare_and_wellness',
    industry: 'Pharmaceutical Cold-Chain Distribution',
    city: 'Nellore',
    district: 'SPSR Nellore',
    state: 'Andhra Pradesh',
    pinCode: '524003',
    verificationStatus: 'under_review',
    verificationRemark: 'Under compliance review for Drug License renewal and overdue supplier payables',
    riskProfile: 'CRITICAL',
    baseMonthlyRevInr: 360000,
    fundingAmountInr: 5500000,
    fundingPurpose: 'Working capital stabilization and refrigerated delivery fleet',
    gstin: '37AABCN9009V1Z9',
    pan: 'AABCN9009V',
    cin: 'U51397AP2021PTC119909',
  },

  // Owner 4 — Technology (3 businesses)
  {
    code: 'TEC01',
    ownerKey: 'owner_tech',
    businessName: 'Vizag CloudERP & Industrial IoT Pvt Ltd',
    slug: 'vizag-clouderp-industrial-iot',
    businessType: 'technology',
    category: 'technology_and_it',
    industry: 'Industrial SaaS, ERP & Factory IoT Sensors',
    city: 'Visakhapatnam',
    district: 'Visakhapatnam',
    state: 'Andhra Pradesh',
    pinCode: '530045',
    verificationStatus: 'approved',
    riskProfile: 'LOW',
    baseMonthlyRevInr: 740000,
    fundingAmountInr: 11000000,
    fundingPurpose: 'Edge-telemetry hardware rollout and Pan-India SME sales team',
    gstin: '37AABCV1110W1Z1',
    pan: 'AABCV1110W',
    cin: 'U72900AP2020PTC116110',
    seedVersionedDoc: true,
  },
  {
    code: 'TEC02',
    ownerKey: 'owner_tech',
    businessName: 'Hyderabad FinOps Automation Labs',
    slug: 'hyderabad-finops-automation',
    businessType: 'technology',
    category: 'technology_and_it',
    industry: 'B2B GST & Treasury Automation Software',
    city: 'Hyderabad',
    district: 'Rangareddy',
    state: 'Telangana',
    pinCode: '500081',
    verificationStatus: 'approved',
    riskProfile: 'MODERATE',
    baseMonthlyRevInr: 560000,
    fundingAmountInr: 9500000,
    fundingPurpose: 'Enterprise banking connectors and SOC2 security certification',
    gstin: '36AABCH1211X1Z3',
    pan: 'AABCH1211X',
    cin: 'U72200TG2021PTC151211',
  },
  {
    code: 'TEC03',
    ownerKey: 'owner_tech',
    businessName: 'Warangal Edge Robotics Systems',
    slug: 'warangal-edge-robotics',
    businessType: 'technology',
    category: 'technology_and_it',
    industry: 'Warehouse Autonomous Robotics',
    city: 'Warangal',
    district: 'Hanumakonda',
    state: 'Telangana',
    pinCode: '506001',
    verificationStatus: 'rejected',
    verificationRemark: 'Rejected: Incomplete statutory incorporation filings and unverified R&D asset claims',
    riskProfile: 'CRITICAL',
    baseMonthlyRevInr: 280000,
    fundingAmountInr: 8000000,
    fundingPurpose: 'Prototype assembly batch and lidar component procurement',
    gstin: '36AABCW1312Y1Z5',
    pan: 'AABCW1312Y',
    cin: 'U72900TG2022PTC161312',
  },

  // Owner 5 — Retail (3 businesses)
  {
    code: 'RET01',
    ownerKey: 'owner_retail',
    businessName: 'Andhra Handloom & Silk Emporium Pvt Ltd',
    slug: 'andhra-handloom-silk-emporium',
    businessType: 'retail',
    category: 'textiles_and_apparel',
    industry: 'Handloom Apparel & Regional Retail Chain',
    city: 'Vijayawada',
    district: 'NTR',
    state: 'Andhra Pradesh',
    pinCode: '520002',
    verificationStatus: 'approved',
    riskProfile: 'LOW',
    baseMonthlyRevInr: 510000,
    fundingAmountInr: 4000000,
    fundingPurpose: 'Omnichannel D2C storefront and Mangalgiri weaver working capital',
    gstin: '37AABCA1413Z1Z7',
    pan: 'AABCA1413Z',
    cin: 'U52322AP2018PTC109413',
  },
  {
    code: 'RET02',
    ownerKey: 'owner_retail',
    businessName: 'Vizag FreshMart Superstores LLP',
    slug: 'vizag-freshmart-superstores',
    businessType: 'retail',
    category: 'retail_and_commerce',
    industry: 'Neighborhood Grocery & Farm-Direct Retail',
    city: 'Visakhapatnam',
    district: 'Visakhapatnam',
    state: 'Andhra Pradesh',
    pinCode: '530017',
    verificationStatus: 'approved',
    riskProfile: 'MODERATE',
    baseMonthlyRevInr: 640000,
    fundingAmountInr: 7000000,
    fundingPurpose: '3 new neighborhood stores and POS cold-produce inventory',
    gstin: '37AABFV1514A1Z9',
    pan: 'AABFV1514A',
    cin: 'AAM-1514',
  },
  {
    code: 'RET03',
    ownerKey: 'owner_retail',
    businessName: 'Tirupati Electronics & Home Appliances',
    slug: 'tirupati-electronics-appliances',
    businessType: 'retail',
    category: 'retail_and_commerce',
    industry: 'Consumer Electronics & Appliance Retail',
    city: 'Tirupati',
    district: 'Tirupati',
    state: 'Andhra Pradesh',
    pinCode: '517502',
    verificationStatus: 'rejected',
    verificationRemark: 'Rejected: Mismatched GST turnover vs declared sales invoices; resubmit after reconciliation',
    riskProfile: 'HIGH',
    baseMonthlyRevInr: 370000,
    fundingAmountInr: 3500000,
    fundingPurpose: 'Festive inventory expansion and service center setup',
    gstin: '37AABCT1615B1Z2',
    pan: 'AABCT1615B',
    cin: 'U52335AP2021PTC118615',
  },
];

// 24 consecutive months: December 2024 – November 2026 (FY2024-25 Q4, full FY2025-26, FY2026-27 Q1–Q3)
const MONTHS_24: readonly string[] = [
  '2024-12', '2025-01', '2025-02', '2025-03',
  '2025-04', '2025-05', '2025-06', '2025-07',
  '2025-08', '2025-09', '2025-10', '2025-11',
  '2025-12', '2026-01', '2026-02', '2026-03',
  '2026-04', '2026-05', '2026-06', '2026-07',
  '2026-08', '2026-09', '2026-10', '2026-11',
];

const SECONDARY_EXPENSE_CATEGORIES = [
  'salaries_and_wages',
  'rent_and_utilities',
  'logistics_and_freight',
  'equipment_and_maintenance',
] as const;

function computeMonthlyFinancials(
  baseRev: number,
  riskProfile: RiskArchetype,
  monthIdx: number,
): { revInr: number; expInr: number; overdueExpense: boolean } {
  const seasonal = 1 + 0.04 * Math.sin((monthIdx / 12) * Math.PI * 2);
  if (riskProfile === 'LOW') {
    // Healthy +2.2% monthly compounding growth, 66% expense ratio, never overdue
    const rev = Math.round(baseRev * (1 + monthIdx * 0.022) * seasonal);
    const exp = Math.round(rev * 0.66);
    return { revInr: rev, expInr: exp, overdueExpense: false };
  }
  if (riskProfile === 'MODERATE') {
    // Mild +0.7% growth, 79% expense ratio, occasional overdue in Q3
    const rev = Math.round(baseRev * (1 + monthIdx * 0.007) * seasonal);
    const expRatio = monthIdx >= 18 && monthIdx <= 20 ? 0.87 : 0.78;
    return { revInr: rev, expInr: Math.round(rev * expRatio), overdueExpense: monthIdx === 21 };
  }
  if (riskProfile === 'HIGH') {
    // Revenue declining -1.4%/mo in year 2, 92-97% expense ratio, multiple overdue bills
    const revFactor = monthIdx < 12 ? 1 + monthIdx * 0.005 : 1.06 - (monthIdx - 11) * 0.025;
    const rev = Math.max(120000, Math.round(baseRev * revFactor * seasonal));
    const exp = Math.round(rev * (monthIdx >= 16 ? 0.96 : 0.89));
    return { revInr: rev, expInr: exp, overdueExpense: monthIdx >= 19 };
  }
  // CRITICAL: Steep revenue contraction + sustained cash burn (expenses > revenue) + frequent overdue bills
  const revFactor = monthIdx < 10 ? 1.0 : Math.max(0.45, 1.0 - (monthIdx - 9) * 0.038);
  const rev = Math.max(95000, Math.round(baseRev * revFactor));
  const exp = Math.round(rev * (monthIdx >= 14 ? 1.16 : 1.04));
  return { revInr: rev, expInr: exp, overdueExpense: monthIdx >= 15 };
}

export interface CompleteDemoSeedSummary {
  databaseName: string;
  accountsReady: number;
  businessesSeeded: number;
  financialMonthsPerBusiness: number;
  opportunitiesReady: number;
  websitesReady: number;
  documentsReady: number;
  dealsReady: number;
  investorProfilesReady: number;
}

/**
 * Idempotent, strictly isolated lbi_demo full dataset seeder covering:
 * - 10 working role-specific demo accounts (Argon2id hashed via existing UserModel)
 * - 15 fictional businesses across 5 sectors (16 total with Deccan) with 24 months of financial history
 * - Approved, pending/under_review, rejected, and resubmission_required workflows
 * - 3 fully populated investor accounts (profiles, preferences, watchlists, comparisons, EOIs, messages, DD, AI history)
 * - 10 deals spanning all lifecycle stages with >= 3 dated milestones, versioned term sheets, versioned docs & notifications
 * - Sample admin & security audit logs
 */
export async function seedCompleteLbiDemoEnvironment(
  storage: DocumentStorageProvider,
  options: { allowIsolatedTestDb?: boolean } = {},
): Promise<CompleteDemoSeedSummary> {
  const dbName = mongoose.connection?.db?.databaseName ?? '';
  assertDemoSeedDatabaseAllowed(dbName, options);

  // 1. Seed all 10 demo user accounts idempotently
  const userIdsByKey = new Map<string, Types.ObjectId>();
  for (const acct of COMPLETE_DEMO_ACCOUNTS) {
    let user = await UserModel.findOne({ email: acct.email });
    if (!user) {
      user = await UserModel.create({
        email: acct.email,
        fullName: acct.fullName,
        passwordHash: await hashPassword(acct.password),
        role: acct.role,
        status: 'ACTIVE',
        emailVerified: true,
      });
    }
    userIdsByKey.set(acct.key, user._id);
  }

  const adminUserId = userIdsByKey.get('admin')!;

  // 2. Seed all 15 businesses + 24 months financials + funding + opportunities + websites + versioned PDF docs
  const businessByCode = new Map<
    string,
    { id: Types.ObjectId; ownerId: string; blueprint: DemoBusinessBlueprint; oppId?: Types.ObjectId }
  >();
  let documentsReady = 0;
  let opportunitiesReady = 0;
  let websitesReady = 0;

  for (const bp of DEMO_BUSINESS_BLUEPRINTS) {
    const ownerObjectId = userIdsByKey.get(bp.ownerKey)!;
    const ownerId = ownerObjectId.toString();

    let biz = await BusinessModel.findOne({ ownerId, businessName: bp.businessName });
    if (!biz) {
      biz = await BusinessModel.create({
        ownerId,
        businessName: bp.businessName,
        description: `[SYNTHETIC DEMO DATA] ${bp.businessName} — ${bp.industry} enterprise operating in ${bp.city}, ${bp.state}.`,
        businessType: bp.businessType,
        industry: bp.industry,
        category: bp.category,
        ownershipStructure: bp.businessName.includes('LLP') ? 'llp' : 'private_limited',
        address: {
          line1: `Plot ${bp.code}, Industrial & Commercial Park`,
          city: bp.city,
          district: bp.district,
          state: bp.state,
          pinCode: bp.pinCode,
        },
        contact: {
          email: `contact@${bp.slug}.lbi.demo`,
          phone: `+9198480${bp.pinCode.slice(-5)}`,
        },
        verificationStatus: bp.verificationStatus,
        isActive: true,
        investorDisclosure: {
          profileDiscoverable: bp.verificationStatus === 'approved',
          financialSummaryEnabled: bp.verificationStatus === 'approved',
        },
      });
    }

    const businessId = biz._id;

    // 2a. Chart of accounts (5 standard accounts)
    const accountSpecs = [
      { accountCode: 'BANK-1010', name: 'Operating Bank Account', accountType: 'asset', subType: 'bank' },
      { accountCode: 'AP-2000', name: 'Vendor Payables', accountType: 'liability', subType: 'accounts_payable' },
      { accountCode: 'REV-4000', name: 'Core Operating Revenue', accountType: 'revenue', subType: 'operating_revenue' },
      { accountCode: 'EXP-5200', name: 'Operating & Supply Costs', accountType: 'expense', subType: 'operating_expense' },
    ] as const;

    const accMap = new Map<string, Types.ObjectId>();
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
      }
      accMap.set(spec.accountCode, acc._id);
    }

    // 2b. 24 months of financial history (Apr 2024 - Mar 2026) — batched insertMany for speed
    const existingRevCount = await RevenueRecordModel.countDocuments({ businessId });
    if (existingRevCount < 24) {
      const ledgerDocs: Record<string, unknown>[] = [];
      const revDocs: Record<string, unknown>[] = [];
      const expDocs: Record<string, unknown>[] = [];

      for (let i = 0; i < MONTHS_24.length; i += 1) {
        const m = MONTHS_24[i];
        const txDate = new Date(`${m}-15T10:00:00.000Z`);
        const { revInr, expInr, overdueExpense } = computeMonthlyFinancials(
          bp.baseMonthlyRevInr,
          bp.riskProfile,
          i,
        );
        const revStr = `${revInr}.00`;
        const expStr = `${expInr}.00`;
        const revLedgerId = new Types.ObjectId();
        const expLedgerId = new Types.ObjectId();
        const revRef = `DEMO-${bp.code}-REV-${m}`;
        const expRef = `DEMO-${bp.code}-EXP-${m}`;

        ledgerDocs.push(
          {
            _id: revLedgerId,
            businessId,
            ownerId,
            createdBy: ownerId,
            transactionNumber: `TXN-${revRef}`,
            entryType: 'revenue',
            transactionDate: txDate,
            description: `[DEMO] ${bp.businessName} revenue ${m}`,
            category: 'product_sales',
            paymentMethod: 'bank_transfer',
            referenceNumber: revRef,
            currency: 'INR',
            status: 'posted',
            totalDebit: Types.Decimal128.fromString(revStr),
            totalCredit: Types.Decimal128.fromString(revStr),
            lines: [
              {
                accountId: accMap.get('BANK-1010')!,
                accountCode: 'BANK-1010',
                accountName: 'Operating Bank Account',
                accountType: 'asset',
                side: 'debit',
                amount: Types.Decimal128.fromString(revStr),
              },
              {
                accountId: accMap.get('REV-4000')!,
                accountCode: 'REV-4000',
                accountName: 'Core Operating Revenue',
                accountType: 'revenue',
                side: 'credit',
                amount: Types.Decimal128.fromString(revStr),
              },
            ],
          },
          {
            _id: expLedgerId,
            businessId,
            ownerId,
            createdBy: ownerId,
            transactionNumber: `TXN-${expRef}`,
            entryType: 'expense',
            transactionDate: txDate,
            description: `[DEMO] ${bp.businessName} operating expense ${m}`,
            category: 'raw_materials',
            paymentMethod: 'bank_transfer',
            referenceNumber: expRef,
            currency: 'INR',
            status: 'posted',
            totalDebit: Types.Decimal128.fromString(expStr),
            totalCredit: Types.Decimal128.fromString(expStr),
            lines: [
              {
                accountId: accMap.get('EXP-5200')!,
                accountCode: 'EXP-5200',
                accountName: 'Operating & Supply Costs',
                accountType: 'expense',
                side: 'debit',
                amount: Types.Decimal128.fromString(expStr),
              },
              {
                accountId: accMap.get('BANK-1010')!,
                accountCode: 'BANK-1010',
                accountName: 'Operating Bank Account',
                accountType: 'asset',
                side: 'credit',
                amount: Types.Decimal128.fromString(expStr),
              },
            ],
          },
        );

        revDocs.push({
          businessId,
          ownerId,
          createdBy: ownerId,
          source: 'direct_sales',
          category: 'product_sales',
          description: `[DEMO] Monthly revenue ${m}`,
          amount: Types.Decimal128.fromString(revStr),
          currency: 'INR',
          revenueDate: txDate,
          paymentMethod: 'bank_transfer',
          referenceNumber: revRef,
          debitAccountId: accMap.get('BANK-1010')!,
          revenueAccountId: accMap.get('REV-4000')!,
          ledgerTransactionId: revLedgerId,
          status: 'posted',
        });

        const expCategoryPrimary = 'raw_materials';
        const expCategorySecondary = SECONDARY_EXPENSE_CATEGORIES[i % SECONDARY_EXPENSE_CATEGORIES.length];
        const primaryExpInr = Math.round(expInr * 0.62);
        const secondaryExpInr = Math.max(1000, expInr - primaryExpInr);
        const primaryExpStr = `${primaryExpInr}.00`;
        const secondaryExpStr = `${secondaryExpInr}.00`;
        const exp2LedgerId = new Types.ObjectId();
        const exp2Ref = `DEMO-${bp.code}-OPS-${m}`;

        expDocs.push(
          {
            businessId,
            ownerId,
            createdBy: ownerId,
            vendorName: `${bp.city} Regional Supply Co`,
            category: expCategoryPrimary,
            description: `[DEMO] Direct materials & supply cost ${m}`,
            amount: Types.Decimal128.fromString(primaryExpStr),
            currency: 'INR',
            expenseDate: txDate,
            dueDate: new Date(`${m}-28T10:00:00.000Z`),
            paymentMethod: 'bank_transfer',
            paymentStatus: overdueExpense ? 'overdue' : 'paid',
            referenceNumber: expRef,
            expenseAccountId: accMap.get('EXP-5200')!,
            creditAccountId: accMap.get(overdueExpense ? 'AP-2000' : 'BANK-1010')!,
            ledgerTransactionId: expLedgerId,
            status: 'posted',
          },
          {
            businessId,
            ownerId,
            createdBy: ownerId,
            vendorName: `${bp.city} Operations & Services`,
            category: expCategorySecondary,
            description: `[DEMO] Monthly ${expCategorySecondary.replace(/_/g, ' ')} ${m}`,
            amount: Types.Decimal128.fromString(secondaryExpStr),
            currency: 'INR',
            expenseDate: txDate,
            dueDate: new Date(`${m}-28T10:00:00.000Z`),
            paymentMethod: 'bank_transfer',
            paymentStatus: overdueExpense && i % 2 === 1 ? 'overdue' : 'paid',
            referenceNumber: exp2Ref,
            expenseAccountId: accMap.get('EXP-5200')!,
            creditAccountId: accMap.get('BANK-1010')!,
            ledgerTransactionId: exp2LedgerId,
            status: 'posted',
          },
        );
      }

      await LedgerTransactionModel.insertMany(ledgerDocs, { ordered: false });
      await RevenueRecordModel.insertMany(revDocs, { ordered: false });
      await ExpenseRecordModel.insertMany(expDocs, { ordered: false });
    }

    // 2b-ops. Inventory Items (2), Supplier + Purchase Orders (4), and Projects + Work Orders (2) per business
    const existingInvCount = await InventoryItemModel.countDocuments({ businessId });
    if (existingInvCount === 0) {
      const primaryItem = await InventoryItemModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        itemCode: `${bp.code}-MAT-01`,
        name: `${bp.industry.split(' ')[0]} Core Input Stock`,
        itemType: 'raw_material',
        category: 'metals_and_alloys',
        unitOfMeasure: 'piece',
        reservedQuantity: Types.Decimal128.fromString('25.000'),
        availableQuantity: Types.Decimal128.fromString(bp.riskProfile === 'LOW' ? '420.000' : '110.000'),
        damagedQuantity: Types.Decimal128.fromString('2.000'),
        minimumStockQuantity: Types.Decimal128.fromString('150.000'),
        weightedAverageUnitCost: Types.Decimal128.fromString('850.00'),
        totalInventoryValue: Types.Decimal128.fromString(
          bp.riskProfile === 'LOW' ? '357000.00' : '93500.00',
        ),
        currency: 'INR',
        status: 'active',
      });

      await InventoryItemModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        itemCode: `${bp.code}-FIN-02`,
        name: `${bp.businessName.split(' ')[0]} Finished Commercial Batch`,
        itemType: 'finished_good',
        category: 'packaging',
        unitOfMeasure: 'piece',
        reservedQuantity: Types.Decimal128.fromString('10.000'),
        availableQuantity: Types.Decimal128.fromString(bp.riskProfile === 'CRITICAL' ? '15.000' : '160.000'),
        damagedQuantity: Types.Decimal128.fromString('0.000'),
        minimumStockQuantity: Types.Decimal128.fromString('40.000'),
        weightedAverageUnitCost: Types.Decimal128.fromString('1450.00'),
        totalInventoryValue: Types.Decimal128.fromString(
          bp.riskProfile === 'CRITICAL' ? '21750.00' : '232000.00',
        ),
        currency: 'INR',
        status: 'active',
      });

      const supplier = await SupplierModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        supplierCode: `SUP-${bp.code}-01`,
        name: `${bp.city} Primary Industrial & Trade Suppliers`,
        contact: {
          contactPerson: 'Srinivas Rao',
          email: `supply@${bp.slug}.lbi.demo`,
          phone: '+919848011223',
        },
        address: {
          line1: `Industrial Supply Yard, ${bp.city}`,
          city: bp.city,
          district: bp.district,
          state: bp.state,
          pinCode: bp.pinCode,
        },
        status: 'active',
      });

      const poQuarterDates = [
        { suffix: 'Q1', date: '2025-03-10T09:00:00.000Z', factor: 0.92 },
        { suffix: 'Q2', date: '2025-09-12T09:00:00.000Z', factor: 1.0 },
        { suffix: 'Q3', date: '2026-03-14T09:00:00.000Z', factor: bp.riskProfile === 'LOW' ? 1.04 : 1.18 },
        { suffix: 'Q4', date: '2026-09-18T09:00:00.000Z', factor: bp.riskProfile === 'LOW' ? 1.08 : 1.31 },
      ];
      const basePoValue = Math.round(bp.baseMonthlyRevInr * 0.35);
      for (const poQ of poQuarterDates) {
        const total = Math.round(basePoValue * poQ.factor);
        const unitPrice = Math.max(100, Math.round(total / 100));
        const exactTotal = `${unitPrice * 100}.00`;
        await PurchaseOrderModel.create({
          businessId,
          ownerId,
          createdBy: ownerId,
          poNumber: `PO-${bp.code}-${poQ.suffix}`,
          supplierId: supplier._id,
          orderDate: new Date(poQ.date),
          expectedDeliveryDate: new Date(poQ.date),
          currency: 'INR',
          status: 'received',
          lines: [
            {
              itemId: primaryItem._id,
              itemCode: primaryItem.itemCode,
              itemName: primaryItem.name,
              unitOfMeasure: 'piece',
              orderedQuantity: Types.Decimal128.fromString('100.000'),
              receivedQuantity: Types.Decimal128.fromString('100.000'),
              unitPrice: Types.Decimal128.fromString(`${unitPrice}.00`),
              discountAmount: Types.Decimal128.fromString('0.00'),
              taxRateBps: 0,
              taxAmount: Types.Decimal128.fromString('0.00'),
              lineTotal: Types.Decimal128.fromString(exactTotal),
            },
          ],
          subtotal: Types.Decimal128.fromString(exactTotal),
          totalDiscount: Types.Decimal128.fromString('0.00'),
          totalTax: Types.Decimal128.fromString('0.00'),
          grandTotal: Types.Decimal128.fromString(exactTotal),
          totalReceivedValue: Types.Decimal128.fromString(exactTotal),
          totalPaidAmount: Types.Decimal128.fromString(
            bp.riskProfile === 'HIGH' || bp.riskProfile === 'CRITICAL' ? `${Math.round(unitPrice * 60)}.00` : exactTotal,
          ),
          outstandingPayableAmount: Types.Decimal128.fromString(
            bp.riskProfile === 'HIGH' || bp.riskProfile === 'CRITICAL' ? `${Math.round(unitPrice * 40)}.00` : '0.00',
          ),
        });
      }

      // 2 Projects + Work Orders (Project 1 healthy; Project 2 over-budget/delayed on Moderate/High/Critical risk)
      const proj1Budget = Math.round(bp.fundingAmountInr * 0.18);
      const proj1Actual = Math.round(proj1Budget * 0.91);
      const proj2Budget = Math.round(bp.fundingAmountInr * 0.24);
      const proj2Overrun =
        bp.riskProfile === 'LOW' ? 0.88 : bp.riskProfile === 'MODERATE' ? 1.09 : 1.28;
      const proj2Actual = Math.round(proj2Budget * proj2Overrun);
      const proj2Delayed = bp.riskProfile !== 'LOW';

      const p1 = await ProjectModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        updatedBy: ownerId,
        projectCode: `PRJ-${bp.code}-01`,
        name: `${bp.businessName.split(' ')[0]} Phase-1 Capacity Upgrade`,
        status: 'completed',
        startDate: new Date('2025-02-01T00:00:00.000Z'),
        targetEndDate: new Date('2025-11-30T00:00:00.000Z'),
        budgetAmount: Types.Decimal128.fromString(`${proj1Budget}.00`),
        currency: 'INR',
        milestones: [
          { title: 'Procurement & Civil Readiness', status: 'completed', dueDate: new Date('2025-06-30T00:00:00.000Z'), weightPercent: 50 },
          { title: 'Commissioning & QA Sign-off', status: 'completed', dueDate: new Date('2025-11-30T00:00:00.000Z'), weightPercent: 50 },
        ],
      });
      await WorkOrderModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        updatedBy: ownerId,
        projectId: p1._id,
        workOrderNumber: `WO-${bp.code}-01`,
        title: `${p1.name} Execution`,
        status: 'completed',
        dueDate: new Date('2025-11-30T00:00:00.000Z'),
        plannedQuantity: Types.Decimal128.fromString('10.000'),
        currency: 'INR',
        totalMaterialCost: Types.Decimal128.fromString('0.00'),
        totalLabourAndOperationalCost: Types.Decimal128.fromString(`${proj1Actual}.00`),
        totalActualCost: Types.Decimal128.fromString(`${proj1Actual}.00`),
      });

      const p2 = await ProjectModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        updatedBy: ownerId,
        projectCode: `PRJ-${bp.code}-02`,
        name: `${bp.businessName.split(' ')[0]} Phase-2 Automation & Delivery`,
        status: 'active',
        startDate: new Date('2025-12-01T00:00:00.000Z'),
        targetEndDate: new Date(proj2Delayed ? '2026-08-31T00:00:00.000Z' : '2027-03-31T00:00:00.000Z'),
        budgetAmount: Types.Decimal128.fromString(`${proj2Budget}.00`),
        currency: 'INR',
        milestones: [
          { title: 'Equipment Sourcing & Tooling', status: 'completed', dueDate: new Date('2026-04-30T00:00:00.000Z'), weightPercent: 40 },
          { title: 'Line Integration & Output Ramp', status: 'in_progress', dueDate: new Date(proj2Delayed ? '2026-08-31T00:00:00.000Z' : '2027-03-31T00:00:00.000Z'), weightPercent: 60 },
        ],
      });
      await WorkOrderModel.create({
        businessId,
        ownerId,
        createdBy: ownerId,
        updatedBy: ownerId,
        projectId: p2._id,
        workOrderNumber: `WO-${bp.code}-02`,
        title: `${p2.name} Execution`,
        status: 'in_progress',
        dueDate: new Date(proj2Delayed ? '2026-08-31T00:00:00.000Z' : '2027-03-31T00:00:00.000Z'),
        plannedQuantity: Types.Decimal128.fromString('15.000'),
        currency: 'INR',
        totalMaterialCost: Types.Decimal128.fromString('0.00'),
        totalLabourAndOperationalCost: Types.Decimal128.fromString(`${proj2Actual}.00`),
        totalActualCost: Types.Decimal128.fromString(`${proj2Actual}.00`),
      });
    }

    // 2c. Funding requirement
    const existingFunding = await FundingRequirementModel.findOne({ businessId });
    if (!existingFunding) {
      const frStatus =
        bp.verificationStatus === 'approved'
          ? 'OPEN'
          : bp.verificationStatus === 'submitted' || bp.verificationStatus === 'under_review'
            ? 'SUBMITTED'
            : 'DRAFT';
      await FundingRequirementModel.create({
        businessId,
        ownerId,
        fundingAmount: Types.Decimal128.fromString(`${bp.fundingAmountInr}.00`),
        currency: 'INR',
        purpose: bp.fundingPurpose,
        intendedUse: `[SYNTHETIC DEMO DATA] Milestone-linked capital deployment for ${bp.fundingPurpose}.`,
        supportingBusinessInformation: `24 months of FY2024-26 operating financials recorded in lbi_demo. Risk profile fixture: ${bp.riskProfile}.`,
        status: frStatus,
        statusHistory: [
          {
            fromStatus: null,
            toStatus: frStatus,
            changedBy: ownerId,
            changedAt: new Date('2026-03-10T09:00:00.000Z'),
            note: 'Preloaded synthetic demo funding requirement',
          },
        ],
        submittedAt: frStatus !== 'DRAFT' ? new Date('2026-03-10T09:00:00.000Z') : undefined,
        openedAt: frStatus === 'OPEN' ? new Date('2026-03-12T09:00:00.000Z') : undefined,
        createdBy: ownerId,
        updatedBy: ownerId,
      });
    }

    // 2d. Published Investment Opportunity & Public Website for APPROVED businesses
    let oppId: Types.ObjectId | undefined;
    if (bp.verificationStatus === 'approved') {
      let opp = await InvestmentOpportunityModel.findOne({ businessId });
      if (!opp) {
        opp = await InvestmentOpportunityModel.create({
          businessId,
          createdByUserId: ownerId,
          title: `${bp.businessName} — Growth Expansion Tranche`,
          summary: `[SYNTHETIC DEMO DATA] ${bp.fundingPurpose} in ${bp.city}, ${bp.state}.`,
          targetAmountPaise: bp.fundingAmountInr * 100,
          fundingPurpose: bp.fundingPurpose,
          businessStage: bp.riskProfile === 'LOW' ? 'ESTABLISHED' : 'GROWTH',
          publicationStatus: 'PUBLISHED',
        });
      }
      oppId = opp._id;
      opportunitiesReady += 1;

      const existingSite = await BusinessWebsiteModel.findOne({ slug: bp.slug });
      if (!existingSite) {
        await BusinessWebsiteModel.create({
          businessId,
          ownerId,
          slug: bp.slug,
          displayName: bp.businessName,
          tagline: `${bp.industry} — ${bp.city}, ${bp.state}`,
          city: bp.city,
          district: bp.district,
          state: bp.state,
          status: 'PUBLISHED',
          publishedAt: new Date('2026-03-15T10:00:00.000Z'),
          services: [
            { name: bp.industry, description: bp.fundingPurpose },
            { name: 'Regional Commercial Supply', description: `Verified business in ${bp.city}, ${bp.state}` },
          ],
        });
      }
      websitesReady += 1;
    }

    // 2e. Supporting PDF documents (real stored bytes + valid SHA-256 + v1/v2 for selected businesses)
    const logicalGstId = `doc_demo_${bp.code.toLowerCase()}_gst`;
    const existingGstCount = await BusinessDocumentRecordModel.countDocuments({
      logicalDocumentId: logicalGstId,
    });
    if (existingGstCount === 0) {
      const pdfV1 = renderStructuredReportPdf({
        title: `GST Registration Certificate — ${bp.businessName}`,
        businessName: bp.businessName,
        generatedAt: '2026-03-01T10:00:00.000Z',
        reportingPeriodLabel: 'FY2025-26',
        currency: 'INR',
        sections: [
          {
            heading: 'Statutory Details (Synthetic Demo Fixture v1)',
            paragraphs: [
              `Legal Name: ${bp.businessName} (${bp.city}, ${bp.state})`,
              `GSTIN: ${bp.gstin} | PAN: ${bp.pan} | CIN/LLPIN: ${bp.cin}`,
              `Issue Date: 2025-04-05 | Annualized Revenue Baseline: INR ${(bp.baseMonthlyRevInr * 12).toLocaleString('en-IN')}.00`,
            ],
          },
        ],
        notesAndDisclaimers: ['SYNTHETIC DEMO DATA — lbi_demo only.'],
      });
      const storedV1 = await storage.save({
        businessId: businessId.toString(),
        originalFileName: `${bp.slug}-gst-v1.pdf`,
        mimeType: 'application/pdf',
        buffer: pdfV1.buffer,
      });
      const v1 = await allocateNextDocumentVersion(logicalGstId, 0);
      await BusinessDocumentRecordModel.create({
        logicalDocumentId: logicalGstId,
        documentScope: 'BUSINESS',
        businessId,
        ownerId,
        documentType: 'gst_certificate',
        title: `${bp.businessName} — GST Registration Certificate`,
        changeSummary: 'Initial GST certificate upload (v1)',
        fileMetadata: {
          originalFileName: `${bp.slug}-gst-v1.pdf`,
          storedFileName: storedV1.storedFileName,
          storageKey: storedV1.storageKey,
          storageProvider: storedV1.storageProvider,
          mimeType: 'application/pdf',
          sizeBytes: storedV1.sizeBytes,
          sha256Checksum: storedV1.sha256Checksum,
        },
        verificationStatus:
          bp.verificationStatus === 'approved'
            ? 'approved'
            : bp.verificationStatus === 'rejected'
              ? 'rejected'
              : bp.verificationStatus === 'resubmission_required'
                ? 'resubmission_required'
                : 'under_review',
        verification: bp.verificationRemark ? { remarks: bp.verificationRemark } : undefined,
        investorDisclosure: {
          approved: bp.verificationStatus === 'approved',
          approvedAt: bp.verificationStatus === 'approved' ? new Date('2026-03-12T10:00:00.000Z') : undefined,
          approvedBy: bp.verificationStatus === 'approved' ? ownerId : undefined,
        },
        accessClassification: bp.verificationStatus === 'approved' ? 'INVESTOR_DISCLOSED' : 'OWNER_PRIVATE',
        version: v1,
        uploadedBy: ownerId,
        isActive: !bp.seedVersionedDoc,
      });
      documentsReady += 1;

      // Seed v2 revision for selected businesses so version history is immediately demonstrable
      if (bp.seedVersionedDoc) {
        const pdfV2 = renderStructuredReportPdf({
          title: `GST Registration Certificate (Updated FY2025-26) — ${bp.businessName}`,
          businessName: bp.businessName,
          generatedAt: '2026-04-02T10:00:00.000Z',
          reportingPeriodLabel: 'FY2025-26',
          currency: 'INR',
          sections: [
            {
              heading: 'Updated Statutory Amendment (Synthetic Demo Fixture v2)',
              paragraphs: [
                `Legal Name: ${bp.businessName} (${bp.city}, ${bp.state})`,
                `GSTIN: ${bp.gstin} | PAN: ${bp.pan} | CIN/LLPIN: ${bp.cin}`,
                `Revision Date: 2026-04-02 | Added branch warehouse endorsement & FY2025-26 GST-3B compliance confirmation.`,
              ],
            },
          ],
          notesAndDisclaimers: ['SYNTHETIC DEMO DATA — Revision v2 in lbi_demo.'],
        });
        const storedV2 = await storage.save({
          businessId: businessId.toString(),
          originalFileName: `${bp.slug}-gst-v2.pdf`,
          mimeType: 'application/pdf',
          buffer: pdfV2.buffer,
        });
        const v2 = await allocateNextDocumentVersion(logicalGstId, v1);
        await BusinessDocumentRecordModel.create({
          logicalDocumentId: logicalGstId,
          documentScope: 'BUSINESS',
          businessId,
          ownerId,
          documentType: 'gst_certificate',
          title: `${bp.businessName} — GST Registration Certificate (Amended v2)`,
          changeSummary: 'Uploaded amended FY2025-26 GST certificate with branch warehouse endorsement',
          fileMetadata: {
            originalFileName: `${bp.slug}-gst-v2.pdf`,
            storedFileName: storedV2.storedFileName,
            storageKey: storedV2.storageKey,
            storageProvider: storedV2.storageProvider,
            mimeType: 'application/pdf',
            sizeBytes: storedV2.sizeBytes,
            sha256Checksum: storedV2.sha256Checksum,
          },
          verificationStatus: 'approved',
          investorDisclosure: {
            approved: true,
            approvedAt: new Date('2026-04-03T10:00:00.000Z'),
            approvedBy: ownerId,
          },
          accessClassification: 'INVESTOR_DISCLOSED',
          version: v2,
          uploadedBy: ownerId,
          isActive: true,
        });
        documentsReady += 1;
      }
    }

    // 2f. Seed Admin governance audit trail for verification decisions
    const existingAudit = await AdminActionLogModel.findOne({
      targetId: businessId.toString(),
      action: `BUSINESS_DEMO_${bp.verificationStatus.toUpperCase()}`,
    });
    if (!existingAudit) {
      await AdminActionLogModel.create({
        adminUserId,
        adminRole: 'SUPER_ADMIN',
        action: `BUSINESS_DEMO_${bp.verificationStatus.toUpperCase()}`,
        targetType: 'BUSINESS',
        targetId: businessId.toString(),
        reason: bp.verificationRemark ?? `[DEMO] Business verification status set to ${bp.verificationStatus}`,
      });
    }

    businessByCode.set(bp.code, { id: businessId, ownerId, blueprint: bp, oppId });
  }

  // 3. Seed all 3 rich Investor Accounts (profiles, KYC verified, preferences, watchlists, comparisons, EOIs, messages, DD notes, notifications, AI conversations)
  const investorSpecs = [
    {
      key: 'investor_ind',
      displayName: 'Rajeshwar Capital Partners',
      investorType: 'INSTITUTIONAL' as const,
      org: 'Rajeshwar Industrial Capital LLP',
      city: 'Visakhapatnam',
      district: 'Visakhapatnam',
      state: 'Andhra Pradesh',
      sectors: ['manufacturing_and_industrial', 'automotive_and_mobility', 'retail_and_commerce'],
      states: ['Andhra Pradesh', 'Telangana'],
      minTicketPaise: 250000000,
      maxTicketPaise: 2000000000,
      riskAppetite: 'MODERATE' as const,
      pan: 'AABCR7701M',
      watchCodes: ['MFG01', 'MFG02', 'RET02'],
      compareCodes: ['MFG01', 'MFG02'] as [string, string],
      compareName: 'AP Industrial Manufacturing Comparison (FY2025-26)',
      interestCode: 'MFG01',
      aiPrompt: 'Compare Vizag Precision Hydraulics and Vijayawada Auto Forgings risk and margin trends.',
      aiReply:
        '[SYNTHETIC DEMO DATA] Vizag Precision Hydraulics shows steady 24-month compounding revenue growth and 34% gross margin (LOW risk), whereas Vijayawada Auto Forgings experienced mild Q3 alloy-cost pressure (MODERATE risk).',
    },
    {
      key: 'investor_agri',
      displayName: 'Godavari Agri Ventures',
      investorType: 'FAMILY_OFFICE' as const,
      org: 'Godavari Agro & Cold-Chain Fund',
      city: 'Rajahmundry',
      district: 'East Godavari',
      state: 'Andhra Pradesh',
      sectors: ['agriculture_and_agritech', 'food_and_beverage', 'textiles_and_apparel'],
      states: ['Andhra Pradesh'],
      minTicketPaise: 150000000,
      maxTicketPaise: 1000000000,
      riskAppetite: 'CONSERVATIVE' as const,
      pan: 'AABCG7702N',
      watchCodes: ['AGR01', 'AGR02', 'RET01'],
      compareCodes: ['AGR01', 'AGR02'] as [string, string],
      compareName: 'Coastal Andhra Agri & Spice Processing Comparison',
      interestCode: 'AGR01',
      aiPrompt: 'Evaluate Godavari Cold-Chain Agro Exports cash-flow stability over 24 months.',
      aiReply:
        '[SYNTHETIC DEMO DATA] Godavari Cold-Chain Agro Exports maintained positive monthly net cash flow across all 24 months (FY2024-26) with zero overdue vendor payables (LOW risk).',
    },
    {
      key: 'investor_tech',
      displayName: 'Deccan HealthTech Fund',
      investorType: 'ANGEL' as const,
      org: 'Deccan Innovation & HealthTech Syndicate',
      city: 'Hyderabad',
      district: 'Rangareddy',
      state: 'Telangana',
      sectors: ['technology_and_it', 'healthcare_and_wellness'],
      states: ['Andhra Pradesh', 'Telangana'],
      minTicketPaise: 200000000,
      maxTicketPaise: 1500000000,
      riskAppetite: 'GROWTH' as const,
      pan: 'AABCD7703P',
      watchCodes: ['TEC01', 'TEC02', 'HLT01'],
      compareCodes: ['TEC01', 'HLT01'] as [string, string],
      compareName: 'AP High-Growth SaaS vs Diagnostics Comparison',
      interestCode: 'TEC01',
      aiPrompt: 'Summarize due-diligence readiness for Vizag CloudERP & Industrial IoT.',
      aiReply:
        '[SYNTHETIC DEMO DATA] Vizag CloudERP & Industrial IoT holds approved GST/PAN filings (including amended v2), 24 months of consistent growth, and an open ₹1.10 Cr expansion tranche.',
    },
  ];

  for (const inv of investorSpecs) {
    const invUserId = userIdsByKey.get(inv.key)!;

    await InvestorProfileModel.findOneAndUpdate(
      { investorUserId: invUserId },
      {
        $setOnInsert: {
          investorUserId: invUserId,
          displayName: inv.displayName,
          investorType: inv.investorType,
          organizationName: inv.org,
          bio: `[SYNTHETIC DEMO DATA] Verified ${inv.investorType} investor focused on ${inv.sectors.join(', ')}.`,
          city: inv.city,
          district: inv.district,
          state: inv.state,
          kycStatus: 'VERIFIED',
          preferredStates: inv.states,
        },
      },
      { upsert: true },
    );

    await InvestorVerificationModel.findOneAndUpdate(
      { investorUserId: invUserId },
      {
        $setOnInsert: {
          investorUserId: invUserId,
          kycStatus: 'VERIFIED',
          panHash: sha256Hex(inv.pan),
          panMasked: `${inv.pan.slice(0, 2)}*****${inv.pan.slice(-3)}`,
          documentStorageKeys: [`demo-kyc/${inv.key}-pan.pdf`],
          reviewerUserId: adminUserId,
          decisionReason: '[DEMO] Verified synthetic investor KYC for hackathon demonstration',
          reviewedAt: new Date('2026-03-05T10:00:00.000Z'),
        },
      },
      { upsert: true },
    );

    await InvestorPreferencesModel.findOneAndUpdate(
      { investorUserId: invUserId },
      {
        $setOnInsert: {
          investorUserId: invUserId,
          preferredSectors: inv.sectors,
          preferredStates: inv.states,
          preferredDistricts: [inv.district],
          minTicketPaise: inv.minTicketPaise,
          maxTicketPaise: inv.maxTicketPaise,
          riskAppetite: inv.riskAppetite,
          investmentHorizonMonths: 36,
        },
      },
      { upsert: true },
    );

    await InvestorFinancialProfileModel.findOneAndUpdate(
      { investorUserId: invUserId },
      {
        $setOnInsert: {
          investorUserId: invUserId,
          annualIncomeBand: 'ABOVE_1CR',
          investableSurplusPaise: 5000000000,
          experienceYears: 9,
          suitabilityDeclared: true,
          declaredAt: new Date('2026-03-05T10:00:00.000Z'),
        },
      },
      { upsert: true },
    );

    // Watchlists
    for (const code of inv.watchCodes) {
      const target = businessByCode.get(code)!;
      await InvestorWatchlistModel.findOneAndUpdate(
        { investorUserId: invUserId, businessId: target.id },
        {
          $setOnInsert: {
            investorUserId: invUserId,
            businessId: target.id,
            folderName: `${inv.displayName} Shortlist`,
            privateNotes: `[DEMO] Private investor thesis note for ${target.blueprint.businessName} (isolated to ${inv.displayName}).`,
            alertOnUpdates: true,
          },
        },
        { upsert: true },
      );
    }

    // Comparison
    const existingComp = await InvestorComparisonModel.findOne({
      investorUserId: invUserId,
      name: inv.compareName,
    });
    if (!existingComp) {
      const [c1, c2] = inv.compareCodes.map((c) => businessByCode.get(c)!);
      await InvestorComparisonModel.create({
        investorUserId: invUserId,
        name: inv.compareName,
        financialYear: 'FY2025-26',
        businessIds: [c1.id, c2.id],
        snapshot: [c1, c2].map((b) => ({
          businessId: b.id.toString(),
          businessName: b.blueprint.businessName,
          industry: b.blueprint.industry,
          district: b.blueprint.district,
          state: b.blueprint.state,
          targetAmountPaise: b.blueprint.fundingAmountInr * 100,
          revenuePaise: b.blueprint.baseMonthlyRevInr * 12 * 100,
          expensesPaise: Math.round(b.blueprint.baseMonthlyRevInr * 12 * 0.72 * 100),
          netProfitPaise: Math.round(b.blueprint.baseMonthlyRevInr * 12 * 0.28 * 100),
          lowStockAlerts: b.blueprint.riskProfile === 'LOW' ? 0 : 2,
          riskScore: b.blueprint.riskProfile === 'LOW' ? 22 : 46,
          riskBand: b.blueprint.riskProfile === 'LOW' ? 'LOW' : 'MODERATE',
        })),
      });
    }

    // Interest + Persisted 2-way Messages + Due Diligence Note + Notification
    const primaryBiz = businessByCode.get(inv.interestCode)!;
    let interest = await InvestorBusinessInterestModel.findOne({
      investorUserId: invUserId,
      businessId: primaryBiz.id,
    });
    if (!interest) {
      interest = await InvestorBusinessInterestModel.create({
        investorUserId: invUserId,
        businessId: primaryBiz.id,
        opportunityId: primaryBiz.oppId,
        interestType: 'EXPRESSION_OF_INTEREST',
        proposedAmountPaise: Math.round(primaryBiz.blueprint.fundingAmountInr * 0.6 * 100),
        status: 'ACCEPTED',
        note: `[DEMO] Non-binding expression of interest from ${inv.displayName} for ${primaryBiz.blueprint.businessName}.`,
        ownerResponseNote: 'Thank you for your interest. Ready to proceed to milestone-backed term sheet review.',
        respondedAt: new Date('2026-03-18T11:30:00.000Z'),
        isNonBindingExpressionOnly: true,
      });

      await InvestorOwnerMessageModel.create([
        {
          interestId: interest._id,
          businessId: primaryBiz.id,
          investorUserId: invUserId,
          ownerUserId: primaryBiz.ownerId,
          senderUserId: invUserId.toString(),
          senderRole: 'INVESTOR',
          body: `Hello! We reviewed your 24-month financials for ${primaryBiz.blueprint.businessName}. Could you share the machinery delivery schedule for Tranche 1?`,
          readByRecipient: true,
        },
        {
          interestId: interest._id,
          businessId: primaryBiz.id,
          investorUserId: invUserId,
          ownerUserId: primaryBiz.ownerId,
          senderUserId: primaryBiz.ownerId,
          senderRole: 'BUSINESS_OWNER',
          body: 'Welcome! We have attached the amended v2 GST certificate and uploaded 3 dated milestones in our Deal Workspace.',
          readByRecipient: false,
        },
      ]);
    }

    const existingDd = await InvestorDueDiligenceNoteModel.findOne({
      investorUserId: invUserId,
      businessId: primaryBiz.id,
    });
    if (!existingDd) {
      await InvestorDueDiligenceNoteModel.create({
        investorUserId: invUserId,
        businessId: primaryBiz.id,
        title: `Financial & Statutory Checklist — ${primaryBiz.blueprint.businessName}`,
        category: 'FINANCIAL',
        content: `[DEMO] Verified 24 months of posted revenues/expenses, GSTIN ${primaryBiz.blueprint.gstin}, and milestone tranche schedule.`,
        riskRating: 'LOW',
        status: 'REVIEWED',
      });
    }

    const existingNotif = await InvestorNotificationModel.findOne({
      investorUserId: invUserId,
      businessId: primaryBiz.id,
    });
    if (!existingNotif) {
      await InvestorNotificationModel.create({
        investorUserId: invUserId,
        type: 'OWNER_MESSAGE',
        title: `Milestone & Message Update — ${primaryBiz.blueprint.businessName}`,
        message: `${primaryBiz.blueprint.businessName} posted a milestone progress update and replied to your due-diligence thread.`,
        businessId: primaryBiz.id,
        interestId: interest._id,
        read: false,
      });
    }

    // Investor AI Analyst sample conversation
    const convId = `conv_demo_${inv.key}_fy26`;
    const existingConv = await MasterAiConversationModel.findOne({ conversationId: convId });
    if (!existingConv) {
      await MasterAiConversationModel.create({
        conversationId: convId,
        userId: invUserId.toString(),
        userRole: 'INVESTOR',
        portalType: 'INVESTOR',
        title: `[DEMO] ${inv.displayName} — Portfolio Intelligence`,
        businessContext: {
          businessId: primaryBiz.id,
          businessName: primaryBiz.blueprint.businessName,
          compareBusinessIds: inv.compareCodes.map((c) => businessByCode.get(c)!.id),
          financialYear: 'FY2025-26',
          lastIntent: 'INVESTOR_OPPORTUNITY_RESEARCH',
        },
        messages: [
          {
            messageId: `msg_${inv.key}_1`,
            sender: 'user',
            content: inv.aiPrompt,
            agentNames: [],
            sourceRecordIds: [],
            limitations: [],
            createdAt: new Date('2026-03-22T09:00:00.000Z'),
          },
          {
            messageId: `msg_${inv.key}_2`,
            sender: 'assistant',
            content: inv.aiReply,
            summary: inv.aiReply,
            intent: 'INVESTOR_OPPORTUNITY_RESEARCH',
            status: 'SUCCESS',
            agentNames: ['Investor Intelligence Agent', 'Risk Intelligence Engine'],
            provider: 'deterministic_fallback',
            model: null,
            sourceRecordIds: [primaryBiz.id.toString()],
            limitations: ['SYNTHETIC DEMO DATA: Seeded in lbi_demo only.'],
            createdAt: new Date('2026-03-22T09:00:02.000Z'),
          },
        ],
        agentExecutionRefs: [],
        status: 'active',
      });
    }
  }

  // 4. Seed 9 R3 Deals across EVERY requested lifecycle stage (each with >= 3 dated milestones, term sheets, versioned docs & progress history)
  const dealSpecs: Array<{
    dealCode: string;
    businessCode: string;
    investorKey: string;
    status: DealStatus;
    title: string;
    instrumentType: 'EQUITY' | 'REVENUE_SHARE' | 'CONVERTIBLE_NOTE' | 'TERM_DEBT';
    amountPaise: number;
    valuationPaise?: number;
    equityPct?: number;
    hasV2TermSheet?: boolean;
    hasVersionedDealDoc?: boolean;
  }> = [
    {
      dealCode: 'DEAL-2026-IND-01',
      businessCode: 'MFG01',
      investorKey: 'investor_ind',
      status: 'ACTIVE',
      title: 'Vizag Precision Hydraulics — Series A CNC Automation Tranche',
      instrumentType: 'EQUITY',
      amountPaise: 500000000,
      valuationPaise: 4500000000,
      equityPct: 10,
      hasV2TermSheet: true,
      hasVersionedDealDoc: true,
    },
    {
      dealCode: 'DEAL-2026-IND-02',
      businessCode: 'MFG02',
      investorKey: 'investor_ind',
      status: 'NEGOTIATION',
      title: 'Vijayawada Auto Forgings — Furnace Modernization Note',
      instrumentType: 'CONVERTIBLE_NOTE',
      amountPaise: 750000000,
      valuationPaise: 5500000000,
      hasV2TermSheet: true,
      hasVersionedDealDoc: true,
    },
    {
      dealCode: 'DEAL-2026-IND-03',
      businessCode: 'RET02',
      investorKey: 'investor_ind',
      status: 'CANCELLED',
      title: 'Vizag FreshMart — Store Lease Bridge Facility (Cancelled)',
      instrumentType: 'TERM_DEBT',
      amountPaise: 300000000,
    },
    {
      dealCode: 'DEAL-2026-AGR-01',
      businessCode: 'AGR01',
      investorKey: 'investor_agri',
      status: 'COMPLETED',
      title: 'Godavari Cold-Chain — 2,500 MT Solar Cold-Storage Tranche',
      instrumentType: 'REVENUE_SHARE',
      amountPaise: 450000000,
      hasV2TermSheet: true,
      hasVersionedDealDoc: true,
    },
    {
      dealCode: 'DEAL-2026-AGR-02',
      businessCode: 'AGR02',
      investorKey: 'investor_agri',
      status: 'TERM_SHEET_DRAFT',
      title: 'Guntur Spice & Millet — Optical Sorter Line Proposal',
      instrumentType: 'EQUITY',
      amountPaise: 320000000,
      valuationPaise: 2880000000,
      equityPct: 10,
    },
    {
      dealCode: 'DEAL-2026-AGR-03',
      businessCode: 'RET01',
      investorKey: 'investor_agri',
      status: 'INTERESTED',
      title: 'Andhra Handloom Emporium — Weaver Working Capital Exploration',
      instrumentType: 'REVENUE_SHARE',
      amountPaise: 200000000,
    },
    {
      dealCode: 'DEAL-2026-TEC-01',
      businessCode: 'TEC01',
      investorKey: 'investor_tech',
      status: 'APPROVED',
      title: 'Vizag CloudERP & IoT — Pan-India Sensor Rollout Round',
      instrumentType: 'EQUITY',
      amountPaise: 850000000,
      valuationPaise: 7650000000,
      equityPct: 10,
      hasV2TermSheet: true,
      hasVersionedDealDoc: true,
    },
    {
      dealCode: 'DEAL-2026-TEC-02',
      businessCode: 'HLT01',
      investorKey: 'investor_tech',
      status: 'DISCUSSION',
      title: 'Tirupati Diagnostic Centre — 1.5T MRI Expansion Proposal',
      instrumentType: 'CONVERTIBLE_NOTE',
      amountPaise: 600000000,
    },
    {
      dealCode: 'DEAL-2026-TEC-03',
      businessCode: 'TEC02',
      investorKey: 'investor_tech',
      status: 'DUE_DILIGENCE',
      title: 'Hyderabad FinOps Labs — Enterprise Banking Connector Round',
      instrumentType: 'EQUITY',
      amountPaise: 650000000,
      valuationPaise: 5850000000,
      equityPct: 10,
    },
    {
      dealCode: 'DEAL-2026-HLT-02',
      businessCode: 'HLT02',
      investorKey: 'investor_tech',
      status: 'REJECTED',
      title: 'Amaravati MediCare Labs — Spoke Network Bridge (Declined)',
      instrumentType: 'TERM_DEBT',
      amountPaise: 400000000,
    },
  ];

  let dealsReady = 0;
  for (const ds of dealSpecs) {
    const bizRef = businessByCode.get(ds.businessCode)!;
    const invUserId = userIdsByKey.get(ds.investorKey)!.toString();
    const existing = await DealModel.findOne({ dealCode: ds.dealCode });
    if (!existing) {
      const now = new Date('2026-04-01T10:00:00.000Z');
      const m1Status =
        ds.status === 'COMPLETED' || ds.status === 'ACTIVE' || ds.status === 'APPROVED'
          ? 'VERIFIED'
          : ds.status === 'DUE_DILIGENCE' || ds.status === 'NEGOTIATION'
            ? 'COMPLETED'
            : 'IN_PROGRESS';
      const m2Status =
        ds.status === 'COMPLETED'
          ? 'VERIFIED'
          : ds.status === 'ACTIVE'
            ? 'IN_PROGRESS'
            : 'PENDING';
      const m3Status = ds.status === 'COMPLETED' ? 'COMPLETED' : 'PENDING';

      const t1 = Math.round(ds.amountPaise * 0.35);
      const t2 = Math.round(ds.amountPaise * 0.35);
      const t3 = ds.amountPaise - t1 - t2;

      const termSheets = [
        {
          version: 1,
          title: `${bizRef.blueprint.businessName} — DRAFT Term Sheet v1`,
          generatedAt: new Date('2026-03-15T10:00:00.000Z'),
          generatedBy: invUserId,
          generatedByRole: 'INVESTOR',
          instrumentType: ds.instrumentType,
          investmentAmountPaise: ds.amountPaise,
          preMoneyValuationPaise: ds.valuationPaise,
          equityPercentage: ds.equityPct,
          fundingPurpose: bizRef.blueprint.fundingPurpose,
          investorRightsAndObligations: [
            'Monthly financial ledger visibility and quarterly milestone verification.',
            'Tranche disbursement tied strictly to dated milestone sign-off.',
          ],
          conditionsPrecedent: [
            'Statutory GST, PAN, and incorporation verification.',
            'Execution of definitive investment documentation.',
          ],
          expiryDate: new Date('2026-09-30T00:00:00.000Z'),
          referencedDocumentIds: [],
          missingInformation: ds.valuationPaise ? [] : ['Pre-money valuation pending final diligence'],
          governingLaw: `Laws of India (Jurisdiction: ${bizRef.blueprint.state})`,
          summary: `[DRAFT] Non-binding commercial proposal for ${ds.title} across 3 dated milestones.`,
          sha256Checksum: crypto.createHash('sha256').update(`${ds.dealCode}|ts|v1`).digest('hex'),
          nonBindingNotice:
            'DRAFT / PROPOSAL — NON-BINDING COMMERCIAL SUMMARY. NOT A LEGALLY EXECUTED AGREEMENT.',
          status: (ds.hasV2TermSheet ? 'SUPERSEDED' : 'DRAFT') as
            | 'DRAFT'
            | 'PROPOSAL'
            | 'ISSUED'
            | 'ACCEPTED'
            | 'SUPERSEDED',
        },
      ];

      if (ds.hasV2TermSheet) {
        termSheets.push({
          version: 2,
          title: `${bizRef.blueprint.businessName} — Revised Term Sheet v2`,
          generatedAt: new Date('2026-03-28T14:00:00.000Z'),
          generatedBy: invUserId,
          generatedByRole: 'INVESTOR',
          instrumentType: ds.instrumentType,
          investmentAmountPaise: ds.amountPaise,
          preMoneyValuationPaise: ds.valuationPaise,
          equityPercentage: ds.equityPct,
          fundingPurpose: bizRef.blueprint.fundingPurpose,
          investorRightsAndObligations: [
            'Monthly financial ledger visibility and quarterly milestone verification.',
            'Tranche release upon verified evidence upload and mutual sign-off.',
          ],
          conditionsPrecedent: [
            'Updated v2 GST compliance certificate verified.',
            'Board resolution approving milestone-based tranche schedule.',
          ],
          expiryDate: new Date('2026-10-31T00:00:00.000Z'),
          referencedDocumentIds: [],
          missingInformation: [],
          governingLaw: `Laws of India (Jurisdiction: ${bizRef.blueprint.state})`,
          summary: `[REVISED v2] Updated commercial terms incorporating milestone tranche adjustments for ${ds.title}.`,
          sha256Checksum: crypto.createHash('sha256').update(`${ds.dealCode}|ts|v2`).digest('hex'),
          nonBindingNotice:
            'DRAFT / PROPOSAL — NON-BINDING COMMERCIAL SUMMARY. NOT A LEGALLY EXECUTED AGREEMENT.',
          status: ds.status === 'NEGOTIATION' ? 'PROPOSAL' : 'ACCEPTED',
        });
      }

      const dealDocs = ds.hasVersionedDealDoc
        ? [
            {
              documentId: `ddoc_${ds.dealCode.toLowerCase()}_v1`,
              documentKey: `${ds.dealCode.toLowerCase()}_diligence_pack`,
              documentType: 'DD_REPORT' as const,
              title: `${bizRef.blueprint.businessName} — Due Diligence Pack`,
              version: 1,
              fileName: `${ds.dealCode.toLowerCase()}-dd-pack-v1.pdf`,
              mimeType: 'application/pdf',
              sizeBytes: 24576,
              sha256Checksum: crypto.createHash('sha256').update(`${ds.dealCode}|dd|v1`).digest('hex'),
              changeSummary: 'Initial financial & statutory diligence pack (v1)',
              uploadedBy: bizRef.ownerId,
              uploadedByRole: 'BUSINESS_OWNER',
              isLatest: false,
              createdAt: new Date('2026-03-16T10:00:00.000Z'),
            },
            {
              documentId: `ddoc_${ds.dealCode.toLowerCase()}_v2`,
              documentKey: `${ds.dealCode.toLowerCase()}_diligence_pack`,
              documentType: 'DD_REPORT' as const,
              title: `${bizRef.blueprint.businessName} — Due Diligence Pack (Revised v2)`,
              version: 2,
              fileName: `${ds.dealCode.toLowerCase()}-dd-pack-v2.pdf`,
              mimeType: 'application/pdf',
              sizeBytes: 28910,
              sha256Checksum: crypto.createHash('sha256').update(`${ds.dealCode}|dd|v2`).digest('hex'),
              changeSummary: 'Added Q4 ledger reconciliation and supplier clearance annexure (v2)',
              uploadedBy: bizRef.ownerId,
              uploadedByRole: 'BUSINESS_OWNER',
              isLatest: true,
              createdAt: new Date('2026-03-29T11:00:00.000Z'),
            },
          ]
        : [];

      await DealModel.create({
        dealCode: ds.dealCode,
        businessId: bizRef.id,
        businessName: bizRef.blueprint.businessName,
        ownerId: bizRef.ownerId,
        investorUserId: invUserId,
        opportunityId: bizRef.oppId,
        title: ds.title,
        instrumentType: ds.instrumentType,
        investmentAmountPaise: ds.amountPaise,
        preMoneyValuationPaise: ds.valuationPaise,
        equityPercentage: ds.equityPct,
        currency: 'INR',
        status: ds.status,
        termSheets,
        milestones: [
          {
            milestoneId: `ms_${ds.dealCode.toLowerCase()}_1`,
            sequence: 1,
            title: 'Statutory Verification & 24-Month Financial Audit',
            description: 'Verify GSTIN, PAN, and 24-month posted revenue/expense ledger.',
            dueDate: new Date('2026-06-30T00:00:00.000Z'),
            trancheAmountPaise: t1,
            status: m1Status,
            evidenceNote: 'GST v2 certificate and FY2024-26 ledger verified',
            updatedBy: bizRef.ownerId,
            updatedAt: now,
            history: [
              {
                status: 'IN_PROGRESS',
                note: 'Owner uploaded initial statutory & financial pack',
                updatedBy: bizRef.ownerId,
                updatedByRole: 'BUSINESS_OWNER',
                updatedAt: new Date('2026-03-18T10:00:00.000Z'),
              },
              {
                status: m1Status,
                note: 'Milestone status updated during review',
                updatedBy: invUserId,
                updatedByRole: 'INVESTOR',
                updatedAt: now,
              },
            ],
          },
          {
            milestoneId: `ms_${ds.dealCode.toLowerCase()}_2`,
            sequence: 2,
            title: 'Core Capital Equipment / Expansion Deployment',
            description: bizRef.blueprint.fundingPurpose,
            dueDate: new Date('2026-09-30T00:00:00.000Z'),
            trancheAmountPaise: t2,
            status: m2Status,
            evidenceNote: m2Status !== 'PENDING' ? 'Vendor purchase orders and installation timeline submitted' : undefined,
            updatedBy: bizRef.ownerId,
            updatedAt: now,
            history: [
              {
                status: m2Status,
                note: 'Deployment milestone scheduled with vendor delivery dates',
                updatedBy: bizRef.ownerId,
                updatedByRole: 'BUSINESS_OWNER',
                updatedAt: now,
              },
            ],
          },
          {
            milestoneId: `ms_${ds.dealCode.toLowerCase()}_3`,
            sequence: 3,
            title: 'Commercial Scale-up & Post-Deployment Margin Review',
            description: 'Verify commercial output targets and operating margin stability.',
            dueDate: new Date('2026-12-31T00:00:00.000Z'),
            trancheAmountPaise: t3,
            status: m3Status,
            updatedBy: bizRef.ownerId,
            updatedAt: now,
            history: [],
          },
        ],
        documents: dealDocs,
        createdBy: invUserId,
      });
    }
    dealsReady += 1;
  }

  // 5. Seed simulated Virtual Market paper-trade holdings/orders for demo investors (lbi_demo ONLY)
  const approvedBusinessList = Array.from(businessByCode.values()).filter(
    (b) => b.blueprint.verificationStatus === 'approved',
  );
  const investorKeysForPaperTrades = ['investor_ind', 'investor_agri', 'investor_tech'] as const;
  for (let idx = 0; idx < investorKeysForPaperTrades.length; idx += 1) {
    const invKey = investorKeysForPaperTrades[idx];
    const invUserObjId = userIdsByKey.get(invKey);
    if (!invUserObjId || approvedBusinessList.length < 2) continue;

    const existingOrderCount = await InvestorPaperOrderModel.countDocuments({
      investorUserId: invUserObjId,
    });
    if (existingOrderCount === 0) {
      const pickA = approvedBusinessList[idx % approvedBusinessList.length]!;
      const pickB = approvedBusinessList[(idx + 2) % approvedBusinessList.length]!;
      await executePaperOrderForInvestor({
        investorUserId: invUserObjId,
        businessId: pickA.id.toString(),
        side: 'BUY',
        units: 120,
        note: 'Initial simulated paper-trade position (lbi_demo)',
      });
      await executePaperOrderForInvestor({
        investorUserId: invUserObjId,
        businessId: pickB.id.toString(),
        side: 'BUY',
        units: 80,
        note: 'Sector diversification simulated paper-trade order (lbi_demo)',
      });
    }
  }

  // 6. Seed baseline SecurityEvent entries so Admin audit dashboard has realistic events
  const existingSecCount = await SecurityEventModel.countDocuments({ eventType: 'LOGIN_SUCCESS' });
  if (existingSecCount === 0) {
    await SecurityEventModel.create({
      eventType: 'LOGIN_SUCCESS',
      outcome: 'SUCCESS',
      userId: adminUserId,
      actorUserId: adminUserId,
      actorRole: 'SUPER_ADMIN',
      ipAddress: '127.0.0.1',
      userAgent: 'LBI-Demo-Seeder',
      metadata: { syntheticDemo: true, note: 'Initial lbi_demo governance bootstrap' },
    });
  }

  return {
    databaseName: dbName,
    accountsReady: COMPLETE_DEMO_ACCOUNTS.length,
    businessesSeeded: DEMO_BUSINESS_BLUEPRINTS.length,
    financialMonthsPerBusiness: MONTHS_24.length,
    opportunitiesReady,
    websitesReady,
    documentsReady,
    dealsReady,
    investorProfilesReady: investorSpecs.length,
  };
}
