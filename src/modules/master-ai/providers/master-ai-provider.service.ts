import { env } from '../../../config';
import { logger } from '../../../core/utils';
import {
  AiChatMessage,
  AiCompletionResponse,
  AiProviderContract,
} from '../../business-owner/ai/ai-provider.interface';
import { GeminiAiProvider } from '../../business-owner/ai/gemini-ai.provider';
import {
  OpenAiCompatibleAiProvider,
  UnconfiguredAiProvider,
} from '../../business-owner/ai/openai-compatible-ai.provider';
import type { ZodSchema } from 'zod/v3';

export type MasterAiProviderName = 'gemini' | 'openai' | 'grok' | 'deterministic_fallback';

export interface ProviderExecutionOptions {
  messages: AiChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface ProviderExecutionResult<T = string> {
  usedExternalProvider: boolean;
  provider: MasterAiProviderName;
  model: string | null;
  data: T | null;
  rawText: string | null;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  latencyMs: number;
  attempts: number;
  fallbackUsed: boolean;
  fallbackReason?: string;
}

export interface ProviderAvailabilitySnapshot {
  configured: boolean;
  configuredPrimaryProvider: 'gemini' | 'openai' | 'grok' | 'none';
  primaryProvider: MasterAiProviderName;
  fallbackProvider: MasterAiProviderName | null;
  primaryModel: string | null;
  deterministicFallbackAvailable: true;
  configuredProviders: MasterAiProviderName[];
  timeoutMs: number;
  providers: {
    gemini: { status: 'CONFIGURED' | 'NOT_CONFIGURED'; model: string };
    openai: { status: 'CONFIGURED' | 'NOT_CONFIGURED'; model: string };
    grok: { status: 'CONFIGURED' | 'NOT_CONFIGURED'; model: string };
    deterministicFallback: { status: 'CONNECTED' };
  };
  healthStatus: 'EXTERNAL_READY' | 'DETERMINISTIC_FALLBACK_ONLY';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableProviderError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { statusCode?: number; code?: string; message?: string };
  if (err.code === 'AI_PROVIDER_RATE_LIMITED' || err.code === 'AI_PROVIDER_TIMEOUT') {
    return true;
  }
  if (err.statusCode === 429 || err.statusCode === 502 || err.statusCode === 503 || err.statusCode === 504) {
    return true;
  }
  return false;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('No JSON object found in AI provider response');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

/**
 * Centralized AI provider coordinator reusing the existing OpenAiCompatibleAiProvider
 * abstraction with controlled timeouts, bounded retries, secondary provider fallback,
 * strict schema validation, and guaranteed deterministic fallback.
 */
export class MasterAiProviderService {
  private readonly primary: AiProviderContract;
  private readonly secondary: AiProviderContract | null;
  private readonly defaultTimeoutMs: number;
  private readonly defaultMaxRetries: number;

  constructor(options?: {
    primary?: AiProviderContract;
    secondary?: AiProviderContract | null;
    timeoutMs?: number;
    maxRetries?: number;
  }) {
    this.defaultTimeoutMs = options?.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS;
    this.defaultMaxRetries = options?.maxRetries ?? 1;

    if (options?.primary) {
      this.primary = options.primary;
      this.secondary = options.secondary ?? null;
      return;
    }

    const built = MasterAiProviderService.buildProvidersFromEnv();
    this.primary = built.primary;
    this.secondary = built.secondary;
  }

  private static buildProvidersFromEnv(): {
    primary: AiProviderContract;
    secondary: AiProviderContract | null;
  } {
    const geminiProvider = env.GEMINI_API_KEY
      ? new GeminiAiProvider({
          apiKey: env.GEMINI_API_KEY,
          modelName: env.GEMINI_MODEL,
          defaultTimeoutMs: env.AI_REQUEST_TIMEOUT_MS,
          defaultMaxTokens: env.AI_MAX_OUTPUT_TOKENS,
        })
      : null;

    const openaiProvider = env.OPENAI_API_KEY
      ? new OpenAiCompatibleAiProvider({
          providerName: 'openai',
          apiKey: env.OPENAI_API_KEY,
          baseUrl: env.OPENAI_BASE_URL,
          modelName: env.OPENAI_MODEL,
          defaultTimeoutMs: env.AI_REQUEST_TIMEOUT_MS,
          defaultMaxTokens: env.AI_MAX_OUTPUT_TOKENS,
        })
      : null;

    const grokProvider = env.GROK_API_KEY
      ? new OpenAiCompatibleAiProvider({
          providerName: 'grok',
          apiKey: env.GROK_API_KEY,
          baseUrl: env.GROK_BASE_URL,
          modelName: env.GROK_MODEL,
          defaultTimeoutMs: env.AI_REQUEST_TIMEOUT_MS,
          defaultMaxTokens: env.AI_MAX_OUTPUT_TOKENS,
        })
      : null;

    if (env.AI_PROVIDER === 'none') {
      return { primary: new UnconfiguredAiProvider(), secondary: null };
    }
    if (env.AI_PROVIDER === 'gemini') {
      if (geminiProvider) {
        return { primary: geminiProvider, secondary: openaiProvider ?? grokProvider };
      }
      return {
        primary: openaiProvider ?? grokProvider ?? new UnconfiguredAiProvider(),
        secondary: openaiProvider && grokProvider ? grokProvider : null,
      };
    }
    if (env.AI_PROVIDER === 'openai') {
      if (openaiProvider) {
        return { primary: openaiProvider, secondary: geminiProvider ?? grokProvider };
      }
      return {
        primary: geminiProvider ?? grokProvider ?? new UnconfiguredAiProvider(),
        secondary: geminiProvider && grokProvider ? grokProvider : null,
      };
    }
    if (env.AI_PROVIDER === 'grok') {
      if (grokProvider) {
        return { primary: grokProvider, secondary: geminiProvider ?? openaiProvider };
      }
      return {
        primary: geminiProvider ?? openaiProvider ?? new UnconfiguredAiProvider(),
        secondary: geminiProvider && openaiProvider ? openaiProvider : null,
      };
    }
    return { primary: new UnconfiguredAiProvider(), secondary: null };
  }

  public getAvailability(): ProviderAvailabilitySnapshot {
    const primaryConfigured = this.primary.isConfigured();
    const secondaryConfigured = Boolean(this.secondary?.isConfigured());
    const configuredProviders: MasterAiProviderName[] = [];
    if (primaryConfigured && this.primary.providerName !== 'none') {
      configuredProviders.push(this.primary.providerName as MasterAiProviderName);
    }
    if (secondaryConfigured && this.secondary && this.secondary.providerName !== 'none') {
      configuredProviders.push(this.secondary.providerName as MasterAiProviderName);
    }
    return {
      configured: primaryConfigured || secondaryConfigured,
      configuredPrimaryProvider: env.AI_PROVIDER,
      primaryProvider: primaryConfigured
        ? (this.primary.providerName as MasterAiProviderName)
        : 'deterministic_fallback',
      fallbackProvider: secondaryConfigured
        ? (this.secondary!.providerName as MasterAiProviderName)
        : null,
      primaryModel: primaryConfigured ? this.primary.modelName : null,
      deterministicFallbackAvailable: true,
      configuredProviders,
      timeoutMs: this.defaultTimeoutMs,
      providers: {
        gemini: {
          status:
            configuredProviders.includes('gemini') || Boolean(env.GEMINI_API_KEY)
              ? 'CONFIGURED'
              : 'NOT_CONFIGURED',
          model: env.GEMINI_MODEL,
        },
        openai: {
          status:
            configuredProviders.includes('openai') || Boolean(env.OPENAI_API_KEY)
              ? 'CONFIGURED'
              : 'NOT_CONFIGURED',
          model: env.OPENAI_MODEL,
        },
        grok: {
          status:
            configuredProviders.includes('grok') || Boolean(env.GROK_API_KEY)
              ? 'CONFIGURED'
              : 'NOT_CONFIGURED',
          model: env.GROK_MODEL,
        },
        deterministicFallback: { status: 'CONNECTED' },
      },
      healthStatus:
        primaryConfigured || secondaryConfigured
          ? 'EXTERNAL_READY'
          : 'DETERMINISTIC_FALLBACK_ONLY',
    };
  }

  public isConfigured(): boolean {
    return this.primary.isConfigured() || Boolean(this.secondary?.isConfigured());
  }

  private async invokeProviderWithRetry(
    provider: AiProviderContract,
    options: ProviderExecutionOptions,
  ): Promise<{ response: AiCompletionResponse; attempts: number }> {
    const maxRetries = Math.max(0, Math.min(2, options.maxRetries ?? this.defaultMaxRetries));
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const response = await Promise.race<AiCompletionResponse>([
          provider.generateCompletion({
            messages: options.messages,
            maxTokens: options.maxTokens ?? env.AI_MAX_OUTPUT_TOKENS,
            temperature: options.temperature ?? 0.1,
            responseFormat: 'json_object',
            timeoutMs,
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              const timeoutErr = Object.assign(new Error('AI provider request timed out'), {
                code: 'AI_PROVIDER_TIMEOUT',
                statusCode: 504,
              });
              reject(timeoutErr);
            }, timeoutMs);
          }),
        ]);
        return { response, attempts: attempt };
      } catch (err) {
        lastError = err;
        if (attempt <= maxRetries && isRetryableProviderError(err)) {
          await sleep(150 * attempt);
          continue;
        }
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    throw lastError ?? new Error('AI provider invocation failed');
  }

  public async completeStructured<T>(
    options: ProviderExecutionOptions,
    schema: ZodSchema<T>,
  ): Promise<ProviderExecutionResult<T>> {
    const startedAt = Date.now();
    const candidates: AiProviderContract[] = [];
    if (this.primary.isConfigured()) {
      candidates.push(this.primary);
    }
    if (this.secondary?.isConfigured()) {
      candidates.push(this.secondary);
    }

    if (candidates.length === 0) {
      return {
        usedExternalProvider: false,
        provider: 'deterministic_fallback',
        model: null,
        data: null,
        rawText: null,
        latencyMs: Date.now() - startedAt,
        attempts: 0,
        fallbackUsed: true,
        fallbackReason:
          'No external AI provider API key is configured; deterministic analytics fallback used.',
      };
    }

    let totalAttempts = 0;
    let lastReason = 'External AI provider call failed';

    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      try {
        const { response, attempts } = await this.invokeProviderWithRetry(candidate, options);
        totalAttempts += attempts;

        const parsedJson = extractJsonObject(response.rawText);
        const validated = schema.safeParse(parsedJson);
        if (!validated.success) {
          lastReason = `AI provider returned invalid structured schema (${validated.error.issues
            .map((i) => i.path.join('.') || i.message)
            .slice(0, 3)
            .join(', ')})`;
          logger.warn('Master AI provider output failed schema validation', {
            provider: candidate.providerName,
            model: candidate.modelName,
            reason: lastReason,
          });
          continue;
        }

        return {
          usedExternalProvider: true,
          provider:
            response.provider === 'gemini' ||
            response.provider === 'openai' ||
            response.provider === 'grok'
              ? response.provider
              : 'deterministic_fallback',
          model: response.model,
          data: validated.data,
          rawText: response.rawText,
          usage: response.usage,
          latencyMs: Date.now() - startedAt,
          attempts: totalAttempts,
          fallbackUsed: index > 0,
          fallbackReason: index > 0 ? `Primary provider failed; succeeded via ${candidate.providerName}` : undefined,
        };
      } catch (err) {
        totalAttempts += 1;
        lastReason = err instanceof Error ? err.message : 'External AI provider unavailable';
        logger.warn('Master AI provider request failed; attempting fallback', {
          provider: candidate.providerName,
          reason: lastReason,
        });
      }
    }

    return {
      usedExternalProvider: false,
      provider: 'deterministic_fallback',
      model: null,
      data: null,
      rawText: null,
      latencyMs: Date.now() - startedAt,
      attempts: totalAttempts,
      fallbackUsed: true,
      fallbackReason: `${lastReason}; deterministic fallback applied.`,
    };
  }
}
