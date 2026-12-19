import { CurrencyCode } from '../../../core/types';
import { BiReportingPeriodDto } from '../utils/chart-response.util';
export interface MasterAiFinancialAnalysisRequest {
  businessId: string;
  reportingPeriod: BiReportingPeriodDto;
  currency: CurrencyCode;
  authorizedContextJson: string;
  missingInformation: string[];
}

/**
 * Internal adapter boundary for Srinu's Master AI Agent.
 * The repository does not define its external transport or wire contract. The
 * implementation belongs to Srinu's agent module and should reuse its existing
 * OpenAI/Grok provider; Business Owner code must not call a provider directly.
 */
export interface MasterAiAgentAdapter {
  timeoutMs?: number;
  isAvailable(): boolean;
  analyzeFinancialFindings(
    request: MasterAiFinancialAnalysisRequest,
    options: { signal: AbortSignal }
  ): Promise<unknown>;
}
