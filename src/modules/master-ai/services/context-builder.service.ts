import crypto from 'crypto';
import mongoose from 'mongoose';
import { env } from '../../../config';
import { ForbiddenError } from '../../../core/errors';
import { SrinuAuthContext } from '../../auth/auth.middleware';
import { isAdminRole } from '../../auth/permissions';
import { BusinessDocumentRecordModel, BusinessModel, ProjectModel } from '../../business-owner/models';
import { getFinancialYearForDate } from '../../business-owner/utils/financial-year.util';
import {
  AgentContext,
  AnalysisPeriod,
  DataEnvironment,
  IntentClassificationResult,
  MasterAIRequest,
} from '../contracts/master-ai.types';

function resolveDataEnvironment(): DataEnvironment {
  const connectedDb = mongoose.connection?.db?.databaseName ?? env.MONGODB_DB_NAME;
  if (connectedDb === 'lbi_demo') return 'lbi_demo';
  if (connectedDb === 'lbi_test') return 'lbi_test';
  if (connectedDb === 'lbi_prod') return 'lbi_prod';
  return 'lbi_dev';
}

function buildAnalysisPeriod(
  request: MasterAIRequest,
  extracted: IntentClassificationResult['extractedEntities'],
): { period: AnalysisPeriod; financialYear: string } {
  const now = new Date();
  const defaultFy = getFinancialYearForDate(now);
  const financialYear = request.financialYear ?? extracted.financialYear ?? defaultFy;
  const quarter = request.quarter ?? extracted.quarter;
  const month = request.month ?? extracted.month;

  if (request.fromDate && request.toDate) {
    return {
      financialYear,
      period: {
        label: `${request.fromDate.slice(0, 10)} to ${request.toDate.slice(0, 10)}`,
        financialYear,
        fromDate: request.fromDate,
        toDate: request.toDate,
      },
    };
  }

  if (extracted.monthsWindow && extracted.monthsWindow > 0 && !request.financialYear && !quarter && !month) {
    const toDate = now;
    const fromDate = new Date(
      Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth() - extracted.monthsWindow + 1, 1, 0, 0, 0),
    );
    return {
      financialYear,
      period: {
        label: `Past ${extracted.monthsWindow} months (${fromDate.toISOString().slice(0, 10)} to ${toDate.toISOString().slice(0, 10)})`,
        financialYear,
        fromDate: fromDate.toISOString(),
        toDate: toDate.toISOString(),
        monthsWindow: extracted.monthsWindow,
      },
    };
  }

  if (month) {
    return {
      financialYear,
      period: {
        label: `Month ${month} (${financialYear})`,
        financialYear,
        month,
      },
    };
  }

  if (quarter) {
    return {
      financialYear,
      period: {
        label: `${quarter} ${financialYear}`,
        financialYear,
        quarter,
      },
    };
  }

  return {
    financialYear,
    period: {
      label: financialYear,
      financialYear,
    },
  };
}

function isSyntheticBusinessRecord(biz: {
  businessName?: string;
  legalName?: string;
  description?: string;
  metadata?: Record<string, unknown>;
} | null): boolean {
  if (!biz) return false;
  const meta = biz.metadata;
  if (meta && (meta.isSyntheticDemo === true || meta.syntheticData === true)) {
    return true;
  }
  const combined = `${biz.businessName ?? ''} ${biz.legalName ?? ''} ${biz.description ?? ''}`.toLowerCase();
  if (combined.includes('synthetic demo') || combined.includes('[demo]')) {
    return true;
  }
  return false;
}

/**
 * Constructs a strictly server-validated AgentContext from authenticated JWT/DB identity.
 * Never trusts client-supplied roles, permissions, or unverified business/document ownership.
 */
export async function buildVerifiedAgentContext(params: {
  requestId: string;
  auth: SrinuAuthContext;
  request: MasterAIRequest;
  classification: IntentClassificationResult;
}): Promise<AgentContext> {
  const { requestId, auth, request, classification } = params;
  const dataEnvironment = resolveDataEnvironment();
  const { period, financialYear } = buildAnalysisPeriod(request, classification.extractedEntities);
  const conversationId = request.conversationId ?? `conv_${crypto.randomUUID()}`;

  let authorizedBusinessId: string | undefined;
  let authorizedBusinessName: string | undefined;
  let authorizedInvestorId: string | undefined;
  let selectedProjectId: string | undefined;
  const selectedDocumentIds: string[] = [];
  const compareBusinessIds: string[] = [];
  let syntheticDataFlag = dataEnvironment === 'lbi_demo';

  if (auth.role === 'BUSINESS_OWNER') {
    if (request.businessId) {
      const owned = await BusinessModel.findOne({
        _id: request.businessId,
        ownerId: auth.userId,
        isActive: true,
      })
        .select('_id businessName description')
        .lean();

      if (!owned) {
        throw new ForbiddenError(
          'Requested businessId does not belong to the authenticated business owner',
          'FORBIDDEN_BUSINESS_OWNERSHIP',
        );
      }
      authorizedBusinessId = owned._id.toString();
      authorizedBusinessName = owned.businessName;
      if (isSyntheticBusinessRecord(owned as unknown as Record<string, unknown>)) {
        syntheticDataFlag = true;
      }
    } else {
      const ownedBusinesses = await BusinessModel.find({
        ownerId: auth.userId,
        isActive: true,
      })
        .select('_id businessName description')
        .sort({ createdAt: -1 })
        .limit(10)
        .lean();

      if (ownedBusinesses.length > 0) {
        const nameHint = classification.extractedEntities.businessNameHint?.toLowerCase();
        const queryLower = request.query.toLowerCase();
        const matchedByName = ownedBusinesses.find((b) => {
          const bName = b.businessName.toLowerCase();
          return (
            (nameHint && (bName.includes(nameHint) || nameHint.includes(bName))) ||
            queryLower.includes(bName)
          );
        });
        const chosen = matchedByName ?? (ownedBusinesses.length === 1 ? ownedBusinesses[0] : undefined);
        if (chosen) {
          authorizedBusinessId = chosen._id.toString();
          authorizedBusinessName = chosen.businessName;
          if (isSyntheticBusinessRecord(chosen as unknown as Record<string, unknown>)) {
            syntheticDataFlag = true;
          }
        }
      }
    }

    if (request.projectId && authorizedBusinessId) {
      const project = await ProjectModel.findOne({
        _id: request.projectId,
        businessId: authorizedBusinessId,
      })
        .select('_id')
        .lean();
      if (!project) {
        throw new ForbiddenError(
          'Requested projectId does not belong to the authorized business',
          'FORBIDDEN_PROJECT_OWNERSHIP',
        );
      }
      selectedProjectId = project._id.toString();
    }

    if (request.documentIds && request.documentIds.length > 0 && authorizedBusinessId) {
      const docs = await BusinessDocumentRecordModel.find({
        _id: { $in: request.documentIds },
        businessId: authorizedBusinessId,
        isDeleted: { $ne: true },
      })
        .select('_id')
        .lean();
      if (docs.length !== request.documentIds.length) {
        throw new ForbiddenError(
          'One or more requested documents do not belong to the authorized business',
          'FORBIDDEN_DOCUMENT_ACCESS',
        );
      }
      for (const doc of docs) {
        selectedDocumentIds.push(doc._id.toString());
      }
    }
  } else if (auth.role === 'INVESTOR') {
    authorizedInvestorId = auth.userId;

    if (request.businessId) {
      const discoverable = await BusinessModel.findOne({
        _id: request.businessId,
        isActive: true,
        verificationStatus: 'approved',
        'investorDisclosure.profileDiscoverable': true,
      })
        .select('_id businessName legalName description')
        .lean();
      if (!discoverable) {
        throw new ForbiddenError(
          'Requested business is not approved or discoverable for investors',
          'FORBIDDEN_INVESTOR_BUSINESS_ACCESS',
        );
      }
      authorizedBusinessId = discoverable._id.toString();
      authorizedBusinessName = discoverable.businessName;
      if (isSyntheticBusinessRecord(discoverable as unknown as Record<string, unknown>)) {
        syntheticDataFlag = true;
      }
    }

    if (request.compareBusinessIds && request.compareBusinessIds.length > 0) {
      const uniqueIds = Array.from(new Set(request.compareBusinessIds));
      const discoverables = await BusinessModel.find({
        _id: { $in: uniqueIds },
        isActive: true,
        verificationStatus: 'approved',
        'investorDisclosure.profileDiscoverable': true,
      })
        .select('_id')
        .lean();

      if (discoverables.length !== uniqueIds.length) {
        throw new ForbiddenError(
          'One or more businesses selected for comparison are not approved or investor-discoverable',
          'FORBIDDEN_INVESTOR_COMPARISON',
        );
      }
      for (const b of discoverables) {
        compareBusinessIds.push(b._id.toString());
      }
    }
  } else if (isAdminRole(auth.role)) {
    if (request.businessId) {
      const biz = await BusinessModel.findById(request.businessId)
        .select('_id businessName legalName description')
        .lean();
      if (biz) {
        authorizedBusinessId = biz._id.toString();
        authorizedBusinessName = biz.businessName;
        if (isSyntheticBusinessRecord(biz as unknown as Record<string, unknown>)) {
          syntheticDataFlag = true;
        }
      }
    }
  } else if (auth.role === 'CUSTOMER') {
    // Customer role NEVER receives private business/project/document authorization context.
    // Public discovery queries only published websites and approved public business attributes.
    if (request.businessId) {
      const pubBiz = await BusinessModel.findOne({
        _id: request.businessId,
        isActive: true,
        verificationStatus: 'approved',
      })
        .select('_id businessName')
        .lean();
      if (pubBiz) {
        authorizedBusinessId = pubBiz._id.toString();
        authorizedBusinessName = pubBiz.businessName;
      }
    }
  }

  return {
    requestId,
    conversationId,
    authenticatedUserId: auth.userId,
    authenticatedRole: auth.role,
    authorizedBusinessId,
    authorizedBusinessName,
    authorizedInvestorId,
    selectedProjectId,
    selectedDocumentIds,
    compareBusinessIds,
    analysisPeriod: period,
    financialYear,
    currency: request.currency ?? 'INR',
    dataEnvironment,
    syntheticDataFlag,
    permissions: auth.permissions,
  };
}
