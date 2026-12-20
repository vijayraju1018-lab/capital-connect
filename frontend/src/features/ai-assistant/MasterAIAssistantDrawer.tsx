import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  masterAiApi,
  type ConversationDetailDto,
  type ConversationMessageDto,
  type ConversationSummaryDto,
  type MasterAiExportReportTypeDto,
  type PortalTypeDto,
} from '../../api/masterAiApi';
import { ApiRequestError } from '../../types/auth';
import { useI18n } from '../../app/I18nProvider';

interface Props {
  token: string;
  portalType: PortalTypeDto;
  businessId?: string;
  compareBusinessIds?: string[];
  financialYear?: string;
}

const SUGGESTED_QUESTIONS: Record<PortalTypeDto, readonly string[]> = {
  BUSINESS_OWNER: [
    'Analyze my business performance.',
    'Why is my business losing money?',
    'Forecast my revenue for the next three months.',
    'Which material prices increased unusually?',
    'Which projects are over budget?',
  ],
  INVESTOR: [
    'Show my portfolio risk.',
    'Discover verified investment opportunities.',
    'Compare these two businesses.',
    'Which business has higher operational risk?',
  ],
  ADMIN: [
    'How many businesses registered this month?',
    'Show pending verification summaries.',
    'Summarize platform analytics and activity.',
  ],
  CUSTOMER: [
    'Show me nearby businesses.',
    'Find local businesses in Hyderabad.',
    'Find published businesses in Vijayawada.',
  ],
};

const PORTAL_EXPORT_OPTIONS: Record<
  PortalTypeDto,
  ReadonlyArray<{ type: MasterAiExportReportTypeDto; label: string }>
> = {
  BUSINESS_OWNER: [
    { type: 'business_health', label: 'Business Health PDF' },
    { type: 'risk_intelligence', label: 'Risk Intelligence PDF' },
    { type: 'monthly_business_analysis', label: 'Monthly Analysis PDF' },
    { type: 'ai_forecast', label: 'AI Forecast PDF' },
    { type: 'financial_performance', label: 'Financial Report PDF' },
  ],
  INVESTOR: [
    { type: 'investor_research', label: 'Investor Research PDF' },
    { type: 'business_comparison', label: 'Business Comparison PDF' },
  ],
  ADMIN: [],
  CUSTOMER: [],
};

export function MasterAIAssistantDrawer({
  token,
  portalType,
  businessId,
  compareBusinessIds,
  financialYear = 'FY2026-27',
}: Props) {
  const { language } = useI18n();
  const [open, setOpen] = useState(false);
  const [conversations, setConversations] = useState<ConversationSummaryDto[]>([]);
  const [activeConv, setActiveConv] = useState<ConversationDetailDto | null>(null);
  const [input, setInput] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  const [sending, setSending] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuery, setLastFailedQuery] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, 'helpful' | 'not_helpful'>>({});
  const [renameDraft, setRenameDraft] = useState('');
  const [showRename, setShowRename] = useState(false);

  const loadConversations = useCallback(async () => {
    if (!token) return;
    setLoadingList(true);
    try {
      const res = await masterAiApi.listConversations(token, '?limit=20');
      setConversations(res.conversations);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load AI conversations.');
    } finally {
      setLoadingList(false);
    }
  }, [token]);

  useEffect(() => {
    if (open) {
      void loadConversations();
    }
  }, [open, loadConversations]);

  const startNewConversation = async (): Promise<ConversationDetailDto | null> => {
    setError(null);
    setStatusNote(null);
    try {
      const res = await masterAiApi.createConversation(token, {
        businessId: businessId || undefined,
        compareBusinessIds:
          compareBusinessIds && compareBusinessIds.length > 0 ? compareBusinessIds : undefined,
        financialYear,
      });
      setActiveConv(res.conversation);
      await loadConversations();
      return res.conversation;
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to create conversation.');
      return null;
    }
  };

  const selectConversation = async (conversationId: string) => {
    setError(null);
    setStatusNote(null);
    try {
      const res = await masterAiApi.getConversation(token, conversationId);
      setActiveConv(res.conversation);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to load conversation.');
    }
  };

  const sendQuery = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    setLastFailedQuery(null);
    setStatusNote(null);

    try {
      let targetConv = activeConv;
      if (!targetConv || targetConv.status === 'archived') {
        targetConv = await startNewConversation();
        if (!targetConv) {
          setSending(false);
          return;
        }
      }

      const result = await masterAiApi.sendConversationMessage(token, targetConv.conversationId, {
        query: trimmed,
        businessId: businessId || undefined,
        compareBusinessIds:
          compareBusinessIds && compareBusinessIds.length > 0 ? compareBusinessIds : undefined,
        financialYear,
        language,
      });

      const refreshed = await masterAiApi.getConversation(token, result.conversationId);
      setActiveConv(refreshed.conversation);
      setInput('');
      await loadConversations();
    } catch (err) {
      setLastFailedQuery(trimmed);
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to reach Master AI Assistant. Please retry.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendQuery(input);
  };

  const handleRename = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeConv || !renameDraft.trim()) return;
    try {
      const res = await masterAiApi.updateConversation(token, activeConv.conversationId, {
        title: renameDraft.trim(),
      });
      setActiveConv(res.conversation);
      setShowRename(false);
      await loadConversations();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to rename conversation.');
    }
  };

  const handleArchiveToggle = async () => {
    if (!activeConv) return;
    try {
      const nextStatus = activeConv.status === 'archived' ? 'active' : 'archived';
      const res = await masterAiApi.updateConversation(token, activeConv.conversationId, {
        status: nextStatus,
      });
      setActiveConv(res.conversation);
      await loadConversations();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to update conversation.');
    }
  };

  const handleDelete = async (conversationId: string) => {
    try {
      await masterAiApi.deleteConversation(token, conversationId);
      if (activeConv?.conversationId === conversationId) {
        setActiveConv(null);
      }
      await loadConversations();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to delete conversation.');
    }
  };

  const handleFeedback = async (msg: ConversationMessageDto, rating: 'helpful' | 'not_helpful') => {
    if (!activeConv) return;
    try {
      await masterAiApi.submitFeedback(token, {
        conversationId: activeConv.conversationId,
        messageId: msg.messageId,
        agentType: msg.agentNames[0] ?? 'Master AI Orchestrator',
        rating,
      });
      setFeedbackSent((prev) => ({ ...prev, [msg.messageId]: rating }));
      setStatusNote(
        rating === 'helpful'
          ? 'Thank you — feedback recorded as helpful.'
          : 'Feedback recorded for human review.',
      );
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to submit feedback.');
    }
  };

  const handleExportPdf = async (reportType: MasterAiExportReportTypeDto) => {
    setExporting(reportType);
    setError(null);
    setStatusNote(null);
    try {
      const { blob, fileName } = await masterAiApi.exportReportPdf(token, {
        reportType,
        businessId: businessId || activeConv?.businessContext?.businessId || undefined,
        compareBusinessIds:
          compareBusinessIds && compareBusinessIds.length >= 2
            ? compareBusinessIds
            : activeConv?.businessContext?.compareBusinessIds,
        financialYear,
        language,
      });
      if (typeof URL.createObjectURL === 'function') {
        const href = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = href;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(href);
      }
      setStatusNote(`Exported ${fileName} (${blob.size} bytes).`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to export PDF report.');
    } finally {
      setExporting(null);
    }
  };

  const exportOptions = PORTAL_EXPORT_OPTIONS[portalType];

  return (
    <>
      <button
        type="button"
        className="lbi-btn lbi-ai-fab"
        aria-label="Open Master AI Assistant"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? 'Close Master AI' : 'Master AI Assistant'}
      </button>

      {open && (
        <aside
          className="lbi-ai-drawer"
          role="dialog"
          aria-label="LBI Master AI Assistant"
        >
          <header className="lbi-ai-drawer-header">
            <div>
              <strong>LBI Master AI Assistant</strong>
              <div className="lbi-muted" style={{ fontSize: '0.8rem' }}>
                Portal: {portalType.replace('_', ' ')}
                {portalType === 'CUSTOMER' && ' (Public Businesses Only)'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                className="lbi-btn lbi-btn-secondary"
                onClick={() => void startNewConversation()}
              >
                New Chat
              </button>
              <button
                type="button"
                className="lbi-btn lbi-btn-secondary"
                aria-label="Close Master AI Assistant"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
            </div>
          </header>

          <div className="lbi-ai-drawer-body">
            {/* Conversation History Sidebar */}
            <div className="lbi-ai-history">
              <div className="lbi-muted" style={{ fontSize: '0.78rem', marginBottom: '0.35rem' }}>
                History ({conversations.length})
              </div>
              {loadingList ? (
                <p className="lbi-muted" style={{ fontSize: '0.8rem' }}>
                  Loading...
                </p>
              ) : conversations.length === 0 ? (
                <p className="lbi-muted" style={{ fontSize: '0.8rem' }}>
                  No saved chats yet.
                </p>
              ) : (
                <ul className="lbi-ai-history-list">
                  {conversations.map((c) => (
                    <li key={c.conversationId} className="lbi-ai-history-item">
                      <button
                        type="button"
                        className={`lbi-ai-history-btn ${
                          activeConv?.conversationId === c.conversationId ? 'is-active' : ''
                        }`}
                        onClick={() => void selectConversation(c.conversationId)}
                      >
                        <span>
                          {c.title} {c.status === 'archived' ? '(Archived)' : ''}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="lbi-ai-del-btn"
                        aria-label={`Delete conversation ${c.title}`}
                        onClick={() => void handleDelete(c.conversationId)}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Active Chat & Results Area */}
            <div className="lbi-ai-main">
              {activeConv && (
                <div className="lbi-status-row" style={{ marginBottom: '0.5rem' }}>
                  <strong style={{ fontSize: '0.9rem' }}>{activeConv.title}</strong>
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <button
                      type="button"
                      className="lbi-btn lbi-btn-secondary"
                      onClick={() => {
                        setRenameDraft(activeConv.title);
                        setShowRename((v) => !v);
                      }}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="lbi-btn lbi-btn-secondary"
                      onClick={() => void handleArchiveToggle()}
                    >
                      {activeConv.status === 'archived' ? 'Unarchive' : 'Archive'}
                    </button>
                  </div>
                </div>
              )}

              {showRename && activeConv && (
                <form
                  onSubmit={(e) => void handleRename(e)}
                  style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.5rem' }}
                >
                  <input
                    aria-label="Conversation title"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button type="submit" className="lbi-btn">
                    Save
                  </button>
                </form>
              )}

              {error && (
                <div className="lbi-alert lbi-alert-error" role="alert">
                  <span>{error}</span>
                  {lastFailedQuery && (
                    <button
                      type="button"
                      className="lbi-btn lbi-btn-secondary"
                      style={{ marginLeft: '0.5rem' }}
                      onClick={() => void sendQuery(lastFailedQuery)}
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}

              {statusNote && (
                <div className="lbi-alert lbi-alert-success" role="status">
                  {statusNote}
                </div>
              )}

              {/* Suggested Prompts */}
              <div className="lbi-ai-suggestions">
                {SUGGESTED_QUESTIONS[portalType].map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="lbi-ai-chip"
                    disabled={sending}
                    onClick={() => void sendQuery(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* PDF Export Bar (Business Owner & Investor Only) */}
              {exportOptions.length > 0 && (
                <div className="lbi-ai-export-row">
                  <span className="lbi-muted" style={{ fontSize: '0.78rem' }}>
                    Export PDF:
                  </span>
                  {exportOptions.map((opt) => (
                    <button
                      key={opt.type}
                      type="button"
                      className="lbi-ai-chip"
                      disabled={exporting !== null}
                      onClick={() => void handleExportPdf(opt.type)}
                    >
                      {exporting === opt.type ? 'Exporting...' : opt.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Message Feed */}
              <div className="lbi-ai-messages" aria-live="polite">
                {(!activeConv || activeConv.messages.length === 0) && !sending && (
                  <p className="lbi-muted" style={{ fontSize: '0.9rem' }}>
                    Ask a question or click a suggested prompt above to start an evidence-backed
                    multi-turn conversation.
                  </p>
                )}

                {activeConv?.messages.map((msg) => (
                  <article
                    key={msg.messageId}
                    className={`lbi-ai-bubble ${
                      msg.sender === 'user' ? 'lbi-ai-bubble-user' : 'lbi-ai-bubble-assistant'
                    }`}
                  >
                    <div className="lbi-ai-bubble-meta">
                      <strong>{msg.sender === 'user' ? 'You' : 'Master AI'}</strong>
                      {msg.sender === 'assistant' && msg.status && (
                        <span>
                          {' '}
                          • {msg.status}
                          {msg.provider ? ` • ${msg.provider}` : ''}
                          {msg.confidence
                            ? ` • Intent ${(msg.confidence.intentScore * 100).toFixed(0)}% (uncalibrated)`
                            : ''}
                        </span>
                      )}
                    </div>

                    <p style={{ whiteSpace: 'pre-wrap', margin: '0.35rem 0' }}>{msg.content}</p>

                    {msg.sender === 'assistant' && msg.agentNames.length > 0 && (
                      <div className="lbi-muted" style={{ fontSize: '0.78rem' }}>
                        Agents: {msg.agentNames.join(', ')}
                      </div>
                    )}

                    {msg.sender === 'assistant' && msg.metrics && msg.metrics.length > 0 && (
                      <div className="lbi-ai-metrics-grid">
                        {msg.metrics.slice(0, 6).map((m, idx) => (
                          <div key={idx} className="lbi-ai-metric-card">
                            <span className="lbi-muted" style={{ fontSize: '0.75rem' }}>
                              {m.label}
                            </span>
                            <strong>
                              {m.value ?? 'N/A'} {m.unit ?? ''}
                            </strong>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.sender === 'assistant' && msg.sourceRecordIds.length > 0 && (
                      <div className="lbi-muted" style={{ fontSize: '0.75rem', marginTop: '0.3rem' }}>
                        Sources: {msg.sourceRecordIds.length} verified record(s)
                      </div>
                    )}

                    {msg.sender === 'assistant' && (
                      <div className="lbi-ai-feedback-row">
                        <button
                          type="button"
                          className="lbi-ai-chip"
                          aria-label="Mark response helpful"
                          disabled={feedbackSent[msg.messageId] === 'helpful'}
                          onClick={() => void handleFeedback(msg, 'helpful')}
                        >
                          {feedbackSent[msg.messageId] === 'helpful' ? 'Helpful ✓' : 'Helpful'}
                        </button>
                        <button
                          type="button"
                          className="lbi-ai-chip"
                          aria-label="Mark response not helpful"
                          disabled={feedbackSent[msg.messageId] === 'not_helpful'}
                          onClick={() => void handleFeedback(msg, 'not_helpful')}
                        >
                          {feedbackSent[msg.messageId] === 'not_helpful'
                            ? 'Not Helpful ✓'
                            : 'Not Helpful'}
                        </button>
                      </div>
                    )}
                  </article>
                ))}

                {sending && (
                  <div className="lbi-alert lbi-alert-warning" role="status">
                    Master AI is coordinating authorized agents...
                  </div>
                )}
              </div>

              {/* Input Composer */}
              <form className="lbi-ai-composer" onSubmit={handleSubmit}>
                <input
                  aria-label="Ask LBI Master AI"
                  placeholder="Ask a follow-up question..."
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={sending}
                />
                <button type="submit" className="lbi-btn" disabled={sending || !input.trim()}>
                  {sending ? 'Sending...' : 'Send'}
                </button>
              </form>
            </div>
          </div>
        </aside>
      )}
    </>
  );
}
