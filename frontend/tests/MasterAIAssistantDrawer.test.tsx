import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MasterAIAssistantDrawer } from '../src/features/ai-assistant/MasterAIAssistantDrawer';

describe('Phase 5 MasterAIAssistantDrawer — Persistent Multi-Turn UI, Feedback, PDF & Portal Modes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens drawer, creates conversation, sends message, renders metrics/sources, submits feedback, and handles retry on error', async () => {
    let messageCallCount = 0;
    const convId = 'conv_ui_001';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/api/v1/ai/master/conversations') && method === 'GET' && !url.includes(convId)) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              conversations: [
                {
                  conversationId: convId,
                  title: 'Business Performance Session',
                  portalType: 'BUSINESS_OWNER',
                  status: 'active',
                  businessContext: { businessId: 'biz1', compareBusinessIds: [] },
                  messageCount: 2,
                  lastMessagePreview: 'Revenue summary',
                  createdAt: '2026-12-19T11:00:00.000Z',
                  updatedAt: '2026-12-19T11:00:00.000Z',
                },
              ],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/api/v1/ai/master/conversations') && method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              conversation: {
                conversationId: convId,
                userId: 'u1',
                userRole: 'BUSINESS_OWNER',
                portalType: 'BUSINESS_OWNER',
                title: 'BUSINESS OWNER AI Session',
                status: 'active',
                businessContext: { businessId: 'biz1' },
                messages: [],
                createdAt: '2026-12-19T11:00:00.000Z',
                updatedAt: '2026-12-19T11:00:00.000Z',
              },
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes(`/conversations/${convId}/messages`) && method === 'POST') {
        messageCallCount += 1;
        if (messageCallCount === 1) {
          return new Response(
            JSON.stringify({
              success: false,
              error: { code: 'TEMPORARY_ERROR', message: 'Temporary network error' },
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              conversationId: convId,
              userMessageId: 'msg_u1',
              assistantMessageId: 'msg_a1',
              contextWindowTurnsUsed: 0,
              response: {
                intent: 'BUSINESS_ANALYSIS',
                status: 'SUCCESS',
                agentNames: ['Business Intelligence Agent'],
                summary: 'Revenue INR 5,90,000.00',
                answer: 'Verified financial analysis complete.',
                provider: 'deterministic_fallback',
                model: null,
                confidence: { intentScore: 0.92, calibrated: false, method: 'DETERMINISTIC', note: 'Heuristic' },
                metrics: [{ key: 'rev', label: 'Total Revenue', value: '590000.00', unit: 'INR' }],
                findings: [],
                risks: [],
                recommendations: [],
                sourceRecordIds: ['biz1', 'rev1'],
                limitations: [],
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes(`/conversations/${convId}`) && method === 'GET') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              conversation: {
                conversationId: convId,
                userId: 'u1',
                userRole: 'BUSINESS_OWNER',
                portalType: 'BUSINESS_OWNER',
                title: 'Analyze my business performance.',
                status: 'active',
                businessContext: { businessId: 'biz1' },
                messages: [
                  {
                    messageId: 'msg_u1',
                    sender: 'user',
                    content: 'Analyze my business performance.',
                    agentNames: [],
                    sourceRecordIds: [],
                    limitations: [],
                    createdAt: '2026-12-19T11:01:00.000Z',
                  },
                  {
                    messageId: 'msg_a1',
                    sender: 'assistant',
                    content: 'Verified financial analysis complete.',
                    intent: 'BUSINESS_ANALYSIS',
                    status: 'SUCCESS',
                    agentNames: ['Business Intelligence Agent'],
                    provider: 'deterministic_fallback',
                    model: null,
                    confidence: { intentScore: 0.92, calibrated: false, method: 'DETERMINISTIC' },
                    metrics: [{ key: 'rev', label: 'Total Revenue', value: '590000.00', unit: 'INR' }],
                    sourceRecordIds: ['biz1', 'rev1'],
                    limitations: [],
                    createdAt: '2026-12-19T11:01:01.000Z',
                  },
                ],
                createdAt: '2026-12-19T11:00:00.000Z',
                updatedAt: '2026-12-19T11:01:01.000Z',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes('/api/v1/ai/master/feedback') && method === 'POST') {
        return new Response(
          JSON.stringify({ success: true, data: { feedback: { id: 'fb1', rating: 'helpful' } } }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const user = userEvent.setup();
    render(
      <MasterAIAssistantDrawer
        token="mock-owner-token"
        portalType="BUSINESS_OWNER"
        businessId="biz1"
      />,
    );

    await user.click(screen.getByRole('button', { name: /open master ai assistant/i }));
    expect(screen.getByRole('dialog', { name: /lbi master ai assistant/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Business Health PDF/i })).toBeInTheDocument();

    // First attempt triggers simulated 503 error -> shows Retry button
    await user.click(screen.getByRole('button', { name: /Analyze my business performance\./i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Temporary network error/i);
    });

    // Click Retry -> succeeds and renders assistant bubble, metrics, sources, and feedback controls
    await user.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText(/Verified financial analysis complete\./i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Sources: 2 verified record/i)).toBeInTheDocument();
    expect(screen.getByText(/590000\.00/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /mark response helpful/i }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/feedback recorded as helpful/i);
    });
  });

  it('restricts Customer Portal drawer to public discovery only and hides private financial PDF exports', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: { conversations: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const user = userEvent.setup();
    render(<MasterAIAssistantDrawer token="mock-cust-token" portalType="CUSTOMER" />);
    await user.click(screen.getByRole('button', { name: /open master ai assistant/i }));

    expect(screen.getByText(/Public Businesses Only/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Business Health PDF/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Investor Research PDF/i })).not.toBeInTheDocument();
  });
});
