import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import {
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SupportTicketModel,
  type SupportTicketDoc,
} from '../admin/governance.models';
import { recordAuditLog } from '../audit/audit.models';
import { PERMISSIONS } from '../rbac/permissions';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const ticketIdParamSchema = z.object({
  ticketId: z.string().regex(objectIdRegex, 'Invalid ticket identifier'),
});

const createTicketSchema = z.object({
  category: z.enum(SUPPORT_TICKET_CATEGORIES).default('OTHER'),
  subject: z.string().trim().min(4).max(180),
  description: z.string().trim().min(5).max(3000),
  priority: z.enum(SUPPORT_TICKET_PRIORITIES).default('MEDIUM'),
});

const userReplySchema = z.object({
  message: z.string().trim().min(1).max(2000),
});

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
    resolvedAt: ticket.resolvedAt,
    closedAt: ticket.closedAt,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
  };
}

export function createSupportRouter(config: AppEnv): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(config);

  router.use(authenticate);

  router.post(
    '/tickets',
    requirePermission(PERMISSIONS.SUPPORT_TICKET_OWN),
    validateBody(createTicketSchema),
    async (req, res, next) => {
      try {
        const ticketCode = `SUP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const ticket = await SupportTicketModel.create({
          ticketCode,
          submittedByUserId: req.auth!.userId,
          submittedByRole: req.auth!.role,
          category: req.body.category,
          subject: req.body.subject,
          description: req.body.description,
          priority: req.body.priority,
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

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'SUPPORT_TICKET_CREATED',
          resourceType: 'SupportTicket',
          resourceId: ticket._id.toString(),
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { ticketCode, category: ticket.category, priority: ticket.priority },
        });

        res.status(201).json({
          status: 'ok',
          data: { ticket: toUserSafeTicket(ticket) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/tickets',
    requirePermission(PERMISSIONS.SUPPORT_TICKET_OWN),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { submittedByUserId: req.auth!.userId };
        const [tickets, total] = await Promise.all([
          SupportTicketModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit),
          SupportTicketModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: {
            tickets: tickets.map(toUserSafeTicket),
            pagination: buildPaginationMeta(total, page, limit),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/tickets/:ticketId',
    requirePermission(PERMISSIONS.SUPPORT_TICKET_OWN),
    validateParams(ticketIdParamSchema),
    async (req, res, next) => {
      try {
        const ticket = await SupportTicketModel.findById(req.params.ticketId);
        if (!ticket) {
          throw new NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');
        }
        if (ticket.submittedByUserId.toString() !== req.auth!.userId) {
          throw new ForbiddenError(
            'FORBIDDEN_TICKET_ACCESS',
            'You are not authorized to view this support ticket',
          );
        }
        res.status(200).json({
          status: 'ok',
          data: { ticket: toUserSafeTicket(ticket) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/tickets/:ticketId/responses',
    requirePermission(PERMISSIONS.SUPPORT_TICKET_OWN),
    validateParams(ticketIdParamSchema),
    validateBody(userReplySchema),
    async (req, res, next) => {
      try {
        const ticket = await SupportTicketModel.findById(req.params.ticketId);
        if (!ticket) {
          throw new NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');
        }
        if (ticket.submittedByUserId.toString() !== req.auth!.userId) {
          throw new ForbiddenError(
            'FORBIDDEN_TICKET_ACCESS',
            'You are not authorized to reply to this support ticket',
          );
        }
        if (ticket.status === 'CLOSED') {
          throw new ForbiddenError('TICKET_CLOSED', 'Cannot reply to a closed support ticket');
        }

        ticket.responses.push({
          authorUserId: req.auth!.userId as unknown as typeof ticket.submittedByUserId,
          authorRole: req.auth!.role,
          visibility: 'USER_VISIBLE',
          message: req.body.message,
          createdAt: new Date(),
        });
        if (ticket.status === 'WAITING_FOR_USER') {
          ticket.status = 'IN_REVIEW';
          ticket.resolutionHistory.push({
            status: 'IN_REVIEW',
            actorUserId: req.auth!.userId as unknown as typeof ticket.submittedByUserId,
            actorRole: req.auth!.role,
            note: 'User replied to ticket',
            timestamp: new Date(),
          });
        }
        await ticket.save();

        res.status(201).json({
          status: 'ok',
          data: { ticket: toUserSafeTicket(ticket) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
