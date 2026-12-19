import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { z } from 'zod/v3';
import { ForbiddenError, NotFoundError } from '../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../core/utils';
import {
  createAuthenticateMiddleware,
  PERMISSIONS,
  requirePermissions,
  SharedAuthConfig,
} from '../auth';

export const SUPPORT_TICKET_STATUSES = [
  'OPEN',
  'IN_REVIEW',
  'WAITING_FOR_USER',
  'RESOLVED',
  'CLOSED',
] as const;

export const SUPPORT_TICKET_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

export const SUPPORT_TICKET_CATEGORIES = [
  'ACCOUNT',
  'VERIFICATION',
  'BILLING',
  'INVESTOR_ENQUIRY',
  'TECHNICAL',
  'COMPLAINT',
  'OTHER',
] as const;

export interface SupportTicketDoc extends Document {
  _id: Types.ObjectId;
  ticketCode: string;
  submittedByUserId: Types.ObjectId;
  submittedByRole: string;
  category: (typeof SUPPORT_TICKET_CATEGORIES)[number];
  subject: string;
  description: string;
  priority: (typeof SUPPORT_TICKET_PRIORITIES)[number];
  status: (typeof SUPPORT_TICKET_STATUSES)[number];
  assignedAdminUserId?: Types.ObjectId;
  responses: Array<{
    authorUserId: Types.ObjectId;
    authorRole: string;
    visibility: 'USER_VISIBLE' | 'INTERNAL_NOTE';
    message: string;
    createdAt: Date;
  }>;
  resolutionHistory: Array<{
    status: (typeof SUPPORT_TICKET_STATUSES)[number];
    actorUserId: Types.ObjectId;
    actorRole: string;
    note: string;
    timestamp: Date;
  }>;
  resolvedAt?: Date;
  closedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const supportTicketSchema = new Schema<SupportTicketDoc>(
  {
    ticketCode: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    submittedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    submittedByRole: { type: String, required: true, maxlength: 40 },
    category: { type: String, enum: SUPPORT_TICKET_CATEGORIES, required: true, default: 'OTHER' },
    subject: { type: String, required: true, trim: true, minlength: 4, maxlength: 180 },
    description: { type: String, required: true, trim: true, minlength: 5, maxlength: 3000 },
    priority: { type: String, enum: SUPPORT_TICKET_PRIORITIES, required: true, default: 'MEDIUM' },
    status: { type: String, enum: SUPPORT_TICKET_STATUSES, required: true, default: 'OPEN' },
    assignedAdminUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    responses: {
      type: [
        {
          authorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          authorRole: { type: String, required: true, maxlength: 40 },
          visibility: {
            type: String,
            enum: ['USER_VISIBLE', 'INTERNAL_NOTE'],
            required: true,
            default: 'USER_VISIBLE',
          },
          message: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
          createdAt: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    resolutionHistory: {
      type: [
        {
          status: { type: String, enum: SUPPORT_TICKET_STATUSES, required: true },
          actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          actorRole: { type: String, required: true, maxlength: 40 },
          note: { type: String, required: true, trim: true, maxlength: 500 },
          timestamp: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    resolvedAt: { type: Date },
    closedAt: { type: Date },
  },
  { timestamps: true, collection: 'support_tickets' },
);
supportTicketSchema.index({ submittedByUserId: 1, status: 1, createdAt: -1 });
supportTicketSchema.index({ status: 1, priority: 1, updatedAt: -1 });

export const SupportTicketModel: Model<SupportTicketDoc> =
  (mongoose.models.SupportTicket as Model<SupportTicketDoc> | undefined) ??
  mongoose.model<SupportTicketDoc>('SupportTicket', supportTicketSchema);

function toUserSafeTicket(ticket: SupportTicketDoc) {
  return {
    id: ticket._id.toString(),
    ticketCode: ticket.ticketCode,
    category: ticket.category,
    subject: ticket.subject,
    description: ticket.description,
    priority: ticket.priority,
    status: ticket.status,
    responses: ticket.responses
      .filter((r) => r.visibility === 'USER_VISIBLE')
      .map((r) => ({
        authorRole: r.authorRole,
        visibility: r.visibility,
        message: r.message,
        createdAt: r.createdAt,
      })),
    resolutionHistory: ticket.resolutionHistory.map((h) => ({
      status: h.status,
      actorRole: h.actorRole,
      note: h.note,
      timestamp: h.timestamp,
    })),
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
  };
}

const createTicketSchema = z.object({
  category: z.enum(SUPPORT_TICKET_CATEGORIES).default('OTHER'),
  subject: z.string().trim().min(4).max(180),
  description: z.string().trim().min(5).max(3000),
  priority: z.enum(SUPPORT_TICKET_PRIORITIES).default('MEDIUM'),
});

const replySchema = z.object({ message: z.string().trim().min(1).max(2000) });

export function createSupportRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);
  router.use(authenticate);

  router.post(
    '/tickets',
    requirePermissions(PERMISSIONS.SUPPORT_TICKET_OWN),
    asyncHandler(async (req, res) => {
      const body = createTicketSchema.parse(req.body);
      const ticketCode = `SUP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const ticket = await SupportTicketModel.create({
        ticketCode,
        submittedByUserId: req.auth!.userId,
        submittedByRole: req.auth!.role,
        ...body,
        status: 'OPEN',
        resolutionHistory: [
          {
            status: 'OPEN',
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            note: 'Ticket submitted by user',
            timestamp: new Date(),
          },
        ],
      });
      sendSuccess(res, {
        statusCode: 201,
        message: 'Support ticket created',
        data: { ticket: toUserSafeTicket(ticket) },
      });
    }),
  );

  router.get(
    '/tickets',
    requirePermissions(PERMISSIONS.SUPPORT_TICKET_OWN),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20)));
      const skip = (page - 1) * limit;
      const filter = { submittedByUserId: req.auth!.userId };
      const [tickets, total] = await Promise.all([
        SupportTicketModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit),
        SupportTicketModel.countDocuments(filter),
      ]);
      sendPaginated(res, {
        message: 'Support tickets fetched',
        data: tickets.map(toUserSafeTicket),
        page,
        limit,
        total,
      });
    }),
  );

  router.get(
    '/tickets/:ticketId',
    requirePermissions(PERMISSIONS.SUPPORT_TICKET_OWN),
    asyncHandler(async (req, res) => {
      const ticket = await SupportTicketModel.findById(req.params.ticketId);
      if (!ticket) throw new NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');
      if (ticket.submittedByUserId.toString() !== req.auth!.userId) {
        throw new ForbiddenError('Not authorized to view this ticket', 'FORBIDDEN_TICKET_ACCESS');
      }
      sendSuccess(res, {
        message: 'Support ticket fetched',
        data: { ticket: toUserSafeTicket(ticket) },
      });
    }),
  );

  router.post(
    '/tickets/:ticketId/responses',
    requirePermissions(PERMISSIONS.SUPPORT_TICKET_OWN),
    asyncHandler(async (req, res) => {
      const { message } = replySchema.parse(req.body);
      const ticket = await SupportTicketModel.findById(req.params.ticketId);
      if (!ticket) throw new NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');
      if (ticket.submittedByUserId.toString() !== req.auth!.userId) {
        throw new ForbiddenError('Not authorized to reply to this ticket', 'FORBIDDEN_TICKET_ACCESS');
      }
      if (ticket.status === 'CLOSED') {
        throw new ForbiddenError('Cannot reply to a closed ticket', 'TICKET_CLOSED');
      }
      ticket.responses.push({
        authorUserId: req.auth!.userId as unknown as Types.ObjectId,
        authorRole: req.auth!.role,
        visibility: 'USER_VISIBLE',
        message,
        createdAt: new Date(),
      });
      await ticket.save();
      sendSuccess(res, {
        statusCode: 201,
        message: 'Reply posted',
        data: { ticket: toUserSafeTicket(ticket) },
      });
    }),
  );

  return router;
}
