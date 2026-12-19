import crypto from 'node:crypto';
import { Types } from 'mongoose';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../../core/errors';
import {
  AdminActionLogModel,
  isAdminRole,
  SecurityEventModel,
  SrinuAuthContext,
} from '../../auth';
import {
  AiActionTier,
  MasterAiApprovalTaskDoc,
  MasterAiApprovalTaskModel,
} from '../models/master-ai-approval-task.model';

const PROHIBITED_ACTIONS: ReadonlySet<string> = new Set([
  'AUTO_APPROVE_BUSINESS_VERIFICATION',
  'EXECUTE_REAL_FINANCIAL_TRANSACTION',
  'EXECUTE_SECURITIES_TRADE',
  'SIGN_LEGAL_AGREEMENT',
  'DELETE_HISTORICAL_DOCUMENT',
  'BYPASS_ROLE_PERMISSIONS',
]);

const APPROVAL_REQUIRED_ACTIONS: ReadonlySet<string> = new Set([
  'PROPOSE_DOCUMENT_RESUBMISSION_REQUEST',
  'PROPOSE_TERM_SHEET_REVISION',
  'PROPOSE_RISK_COMPLIANCE_FLAG',
  'PROPOSE_BUSINESS_DISCLOSURE_UPDATE',
  'PROPOSE_DEAL_MILESTONE_ALERT',
]);

const REVERSIBLE_INTERNAL_ACTIONS: ReadonlySet<string> = new Set([
  'GENERATE_PDF_REPORT',
  'SAVE_BUSINESS_HEALTH_SNAPSHOT',
  'TAG_CONVERSATION_SUMMARY',
]);

export function classifyAiActionGovernance(actionType: string): {
  tier: AiActionTier;
  allowedForAiAutonomousExecution: boolean;
  reason: string;
} {
  const normalized = actionType.trim().toUpperCase();
  if (PROHIBITED_ACTIONS.has(normalized)) {
    return {
      tier: 'PROHIBITED',
      allowedForAiAutonomousExecution: false,
      reason: `Action "${normalized}" is strictly prohibited for AI execution under LBI security and regulatory governance.`,
    };
  }
  if (APPROVAL_REQUIRED_ACTIONS.has(normalized)) {
    return {
      tier: 'APPROVAL_REQUIRED',
      allowedForAiAutonomousExecution: false,
      reason: `Action "${normalized}" requires explicit authorized human approval before execution.`,
    };
  }
  if (REVERSIBLE_INTERNAL_ACTIONS.has(normalized)) {
    return {
      tier: 'REVERSIBLE_INTERNAL',
      allowedForAiAutonomousExecution: true,
      reason: `Action "${normalized}" is a reversible internal AI operation.`,
    };
  }
  return {
    tier: 'READ_ONLY',
    allowedForAiAutonomousExecution: true,
    reason: `Action "${normalized}" is classified as read-only analytical intelligence.`,
  };
}

export async function createMasterAiApprovalTask(params: {
  auth: SrinuAuthContext;
  actionType: string;
  targetType: string;
  targetId: string;
  proposedSummary: string;
  rationale: string;
  payload?: Record<string, unknown>;
  executionId?: string;
  conversationId?: string;
  requestId?: string;
}): Promise<MasterAiApprovalTaskDoc> {
  if (params.auth.role === 'CUSTOMER') {
    throw new ForbiddenError('Customers cannot submit internal AI approval tasks', 'AI_APPROVAL_FORBIDDEN');
  }

  const normalizedAction = params.actionType.trim().toUpperCase();
  const governance = classifyAiActionGovernance(normalizedAction);

  if (governance.tier === 'PROHIBITED') {
    const actorObjId = /^[0-9a-fA-F]{24}$/.test(params.auth.userId)
      ? new Types.ObjectId(params.auth.userId)
      : undefined;
    await SecurityEventModel.create({
      userId: actorObjId,
      actorUserId: actorObjId,
      actorRole: params.auth.role,
      eventType: 'AI_PROHIBITED_ACTION_BLOCKED',
      outcome: 'BLOCKED',
      requestId: params.requestId,
      metadata: {
        actionType: normalizedAction,
        targetType: params.targetType,
        targetId: params.targetId,
      },
    });
    throw new ForbiddenError(governance.reason, 'AI_PROHIBITED_ACTION');
  }

  const taskId = `aitask_${crypto.randomUUID().slice(0, 12)}`;
  const task = await MasterAiApprovalTaskModel.create({
    taskId,
    executionId: params.executionId,
    conversationId: params.conversationId,
    requestedByUserId: params.auth.userId,
    requestedByRole: params.auth.role,
    actionType: normalizedAction,
    actionTier: governance.tier === 'APPROVAL_REQUIRED' ? 'APPROVAL_REQUIRED' : governance.tier,
    targetType: params.targetType,
    targetId: params.targetId,
    proposedSummary: params.proposedSummary,
    rationale: params.rationale,
    payload: params.payload ?? {},
    status: 'PENDING_APPROVAL',
    retryCount: 0,
  });

  const actorObjId = /^[0-9a-fA-F]{24}$/.test(params.auth.userId)
    ? new Types.ObjectId(params.auth.userId)
    : undefined;
  await SecurityEventModel.create({
    userId: actorObjId,
    actorUserId: actorObjId,
    actorRole: params.auth.role,
    eventType: 'AI_APPROVAL_TASK_CREATED',
    outcome: 'SUCCESS',
    requestId: params.requestId,
    metadata: {
      taskId,
      actionType: normalizedAction,
      actionTier: task.actionTier,
      targetType: params.targetType,
      targetId: params.targetId,
    },
  });

  return task;
}

export async function listMasterAiApprovalTasks(params: {
  auth: SrinuAuthContext;
  status?: string;
}): Promise<MasterAiApprovalTaskDoc[]> {
  if (params.auth.role === 'CUSTOMER') {
    throw new ForbiddenError('Customers cannot view internal AI approval queues', 'AI_APPROVAL_FORBIDDEN');
  }

  const query: Record<string, unknown> = {};
  if (!isAdminRole(params.auth.role)) {
    query.requestedByUserId = params.auth.userId;
  }
  if (params.status) query.status = params.status;

  return MasterAiApprovalTaskModel.find(query).sort({ createdAt: -1 }).limit(50);
}

export async function decideMasterAiApprovalTask(params: {
  auth: SrinuAuthContext;
  taskId: string;
  decision: 'APPROVE' | 'REJECT';
  reason: string;
  requestId?: string;
}): Promise<MasterAiApprovalTaskDoc> {
  if (!isAdminRole(params.auth.role)) {
    throw new ForbiddenError(
      'Only authorized administrators can approve or reject AI approval-gated tasks',
      'AI_APPROVAL_DECISION_FORBIDDEN',
    );
  }

  const task = await MasterAiApprovalTaskModel.findOne({ taskId: params.taskId });
  if (!task) {
    throw new NotFoundError('AI approval task not found', 'AI_APPROVAL_TASK_NOT_FOUND');
  }
  if (task.status !== 'PENDING_APPROVAL') {
    throw new ConflictError(
      `AI approval task is already in "${task.status}" state`,
      'AI_APPROVAL_ALREADY_DECIDED',
    );
  }
  if (!params.reason || params.reason.trim().length < 5) {
    throw new BadRequestError('A human decision reason (min 5 chars) is required', 'DECISION_REASON_REQUIRED');
  }

  const previousStatus = task.status;
  task.status = params.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  task.decidedByUserId = params.auth.userId;
  task.decidedByRole = params.auth.role;
  task.decisionReason = params.reason.trim();
  task.decidedAt = new Date();
  await task.save();

  const actorObjId = /^[0-9a-fA-F]{24}$/.test(params.auth.userId)
    ? new Types.ObjectId(params.auth.userId)
    : undefined;

  await Promise.all([
    SecurityEventModel.create({
      userId: actorObjId,
      actorUserId: actorObjId,
      actorRole: params.auth.role,
      eventType: `AI_APPROVAL_TASK_${task.status}`,
      outcome: 'SUCCESS',
      requestId: params.requestId,
      metadata: {
        taskId: task.taskId,
        actionType: task.actionType,
        previousStatus,
        newStatus: task.status,
      },
    }),
    actorObjId
      ? AdminActionLogModel.create({
          adminUserId: actorObjId,
          adminRole: params.auth.role,
          action: `AI_APPROVAL_TASK_${task.status}`,
          targetType: 'MasterAiApprovalTask',
          targetId: task.taskId,
          reason: task.decisionReason,
          beforeState: { status: previousStatus },
          afterState: { status: task.status, actionType: task.actionType },
          requestId: params.requestId,
        })
      : Promise.resolve(),
  ]);

  return task;
}
