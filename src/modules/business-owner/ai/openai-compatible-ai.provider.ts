import { env } from '../../../config';
import {
  BadGatewayError,
  GatewayTimeoutError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from '../../../core/errors';
import {
  AiCompletionRequest,
  AiCompletionResponse,
  AiProviderContract,
  AiProviderName,
} from './ai-provider.interface';
import { GeminiAiProvider } from './gemini-ai.provider';

export interface OpenAiCompatibleProviderConfig {
  providerName: 'openai' | 'grok';
  apiKey: string;
  baseUrl: string;
  modelName: string;
  defaultTimeoutMs?: number;
  defaultMaxTokens?: number;
}

interface ChatCompletionJsonPayload {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

/**
 * Fail-closed fallback provider used whenever AI_PROVIDER=none or credentials are absent.
 */
export class UnconfiguredAiProvider implements AiProviderContract {
  public readonly providerName: AiProviderName = 'none';
  public readonly modelName = 'unconfigured';

  isConfigured(): boolean {
    return false;
  }

  async generateCompletion(): Promise<AiCompletionResponse> {
    throw new ServiceUnavailableError(
      'AI provider is not configured. Configure AI_PROVIDER and provider API key in server environment.',
      'AI_PROVIDER_UNCONFIGURED'
    );
  }
}

/**
 * OpenAI-compatible HTTP client supporting both OpenAI and Grok (xAI) /chat/completions APIs
 * with strict AbortController timeouts, bounded tokens, and sanitized error mapping.
 */
export class OpenAiCompatibleAiProvider implements AiProviderContract {
  public readonly providerName: 'openai' | 'grok';
  public readonly modelName: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly defaultTimeoutMs: number;
  private readonly defaultMaxTokens: number;

  constructor(config: OpenAiCompatibleProviderConfig) {
    this.providerName = config.providerName;
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.modelName = config.modelName;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 15000;
    this.defaultMaxTokens = config.defaultMaxTokens ?? 1024;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async generateCompletion(request: AiCompletionRequest): Promise<AiCompletionResponse> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableError(
        'AI provider API key is missing',
        'AI_PROVIDER_UNCONFIGURED'
      );
    }

    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const maxTokens = request.maxTokens ?? this.defaultMaxTokens;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = Date.now();

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.modelName,
          messages: request.messages,
          max_tokens: maxTokens,
          temperature: request.temperature ?? 0.2,
          ...(request.responseFormat === 'json_object'
            ? { response_format: { type: 'json_object' } }
            : {}),
        }),
        signal: controller.signal,
      });

      const latencyMs = Date.now() - startedAt;

      if (response.status === 429) {
        throw new TooManyRequestsError(
          'AI provider rate limit exceeded; please retry shortly',
          'AI_PROVIDER_RATE_LIMITED'
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new ServiceUnavailableError(
          'AI provider authentication configuration error',
          'AI_PROVIDER_AUTH_ERROR'
        );
      }

      if (response.status >= 500) {
        throw new ServiceUnavailableError(
          'AI provider is temporarily unavailable',
          'AI_PROVIDER_UNAVAILABLE'
        );
      }

      if (!response.ok) {
        throw new BadGatewayError(
          `AI provider rejected request with HTTP ${response.status}`,
          'AI_PROVIDER_REQUEST_FAILED'
        );
      }

      let payload: ChatCompletionJsonPayload;
      try {
        payload = (await response.json()) as ChatCompletionJsonPayload;
      } catch {
        throw new BadGatewayError(
          'AI provider returned non-JSON response payload',
          'AI_PROVIDER_MALFORMED_RESPONSE'
        );
      }

      const rawText = payload.choices?.[0]?.message?.content;
      if (typeof rawText !== 'string' || rawText.trim().length === 0) {
        throw new BadGatewayError(
          'AI provider returned an empty or malformed response',
          'AI_PROVIDER_MALFORMED_RESPONSE'
        );
      }

      return {
        rawText,
        model: payload.model ?? this.modelName,
        provider: this.providerName,
        usage: payload.usage
          ? {
              promptTokens: payload.usage.prompt_tokens,
              completionTokens: payload.usage.completion_tokens,
              totalTokens: payload.usage.total_tokens,
            }
          : undefined,
        latencyMs,
      };
    } catch (err) {
      if (
        err instanceof BadGatewayError ||
        err instanceof GatewayTimeoutError ||
        err instanceof ServiceUnavailableError ||
        err instanceof TooManyRequestsError
      ) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new GatewayTimeoutError(
          'AI provider request timed out',
          'AI_PROVIDER_TIMEOUT'
        );
      }
      throw new ServiceUnavailableError(
        'AI provider network request failed',
        'AI_PROVIDER_UNAVAILABLE'
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Resolves the configured AI provider from validated environment configuration.
 * Never hardcodes credentials; fails closed to UnconfiguredAiProvider when unconfigured.
 */
export function createConfiguredAiProviderFromEnv(): AiProviderContract {
  if (env.AI_PROVIDER === 'gemini' && env.GEMINI_API_KEY) {
    return new GeminiAiProvider({
      apiKey: env.GEMINI_API_KEY,
      modelName: env.GEMINI_MODEL,
      defaultTimeoutMs: env.AI_REQUEST_TIMEOUT_MS,
      defaultMaxTokens: env.AI_MAX_OUTPUT_TOKENS,
    });
  }

  if (env.AI_PROVIDER === 'openai' && env.OPENAI_API_KEY) {
    return new OpenAiCompatibleAiProvider({
      providerName: 'openai',
      apiKey: env.OPENAI_API_KEY,
      baseUrl: env.OPENAI_BASE_URL,
      modelName: env.OPENAI_MODEL,
      defaultTimeoutMs: env.AI_REQUEST_TIMEOUT_MS,
      defaultMaxTokens: env.AI_MAX_OUTPUT_TOKENS,
    });
  }

  if (env.AI_PROVIDER === 'grok' && env.GROK_API_KEY) {
    return new OpenAiCompatibleAiProvider({
      providerName: 'grok',
      apiKey: env.GROK_API_KEY,
      baseUrl: env.GROK_BASE_URL,
      modelName: env.GROK_MODEL,
      defaultTimeoutMs: env.AI_REQUEST_TIMEOUT_MS,
      defaultMaxTokens: env.AI_MAX_OUTPUT_TOKENS,
    });
  }

  return new UnconfiguredAiProvider();
}
