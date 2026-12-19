import dns from 'node:dns';
import net from 'node:net';
import { ApiError, Content, GenerateContentConfig, GenerateContentResponse, GoogleGenAI } from '@google/genai';

// Prefer IPv4 on hosts where IPv6 routes to generativelanguage.googleapis.com black-hole
try {
  dns.setDefaultResultOrder('ipv4first');
  net.setDefaultAutoSelectFamily(false);
} catch {
  // Ignore on runtimes that disallow mutating DNS/socket defaults
}
import {
  BadGatewayError,
  GatewayTimeoutError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from '../../../core/errors';
import {
  AiChatMessage,
  AiCompletionRequest,
  AiCompletionResponse,
  AiProviderContract,
} from './ai-provider.interface';

export interface GeminiModelsClient {
  generateContent(params: {
    model: string;
    contents: Content[];
    config?: GenerateContentConfig;
  }): Promise<GenerateContentResponse>;
}

export interface GeminiAiProviderConfig {
  apiKey: string;
  modelName: string;
  defaultTimeoutMs?: number;
  defaultMaxTokens?: number;
  /** Optional injectable SDK models client for isolated unit testing. */
  modelsClient?: GeminiModelsClient;
}

function mapMessagesToGeminiPayload(messages: AiChatMessage[]): {
  systemInstruction?: string;
  contents: Content[];
} {
  const systemParts: string[] = [];
  const contents: Content[] = [];

  for (const message of messages) {
    const text = message.content?.trim();
    if (!text) {
      continue;
    }
    if (message.role === 'system') {
      systemParts.push(text);
    } else {
      contents.push({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text }],
      });
    }
  }

  if (contents.length === 0) {
    contents.push({
      role: 'user',
      parts: [{ text: 'Proceed strictly according to the system instructions.' }],
    });
  }

  return {
    systemInstruction: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
    contents,
  };
}

function extractHttpStatus(err: unknown): number | undefined {
  if (err instanceof ApiError && typeof err.status === 'number') {
    return err.status;
  }
  if (err && typeof err === 'object') {
    const candidate = err as { status?: unknown; statusCode?: unknown };
    if (typeof candidate.status === 'number') {
      return candidate.status;
    }
    if (typeof candidate.statusCode === 'number') {
      return candidate.statusCode;
    }
  }
  return undefined;
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return typeof err === 'string' ? err : '';
}

/**
 * Official Google Gen AI SDK (@google/genai) server-side provider adapter for Gemini.
 * Reads credentials strictly from backend configuration, enforces bounded timeouts,
 * normalizes responses to LBI's AiProviderContract, and classifies upstream failures safely.
 */
export class GeminiAiProvider implements AiProviderContract {
  public readonly providerName = 'gemini' as const;
  public readonly modelName: string;
  private readonly apiKey: string;
  private readonly defaultTimeoutMs: number;
  private readonly defaultMaxTokens: number;
  private readonly modelsClient: GeminiModelsClient | null;

  constructor(config: GeminiAiProviderConfig) {
    this.apiKey = config.apiKey;
    this.modelName = config.modelName;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 15000;
    this.defaultMaxTokens = config.defaultMaxTokens ?? 1024;
    if (config.modelsClient) {
      this.modelsClient = config.modelsClient;
    } else if (this.isConfigured()) {
      const sdk = new GoogleGenAI({ apiKey: this.apiKey });
      this.modelsClient = sdk.models as unknown as GeminiModelsClient;
    } else {
      this.modelsClient = null;
    }
  }

  isConfigured(): boolean {
    return Boolean(
      this.apiKey && this.apiKey.trim().length > 0 && this.modelName && this.modelName.trim().length > 0
    );
  }

  async generateCompletion(request: AiCompletionRequest): Promise<AiCompletionResponse> {
    if (!this.isConfigured() || !this.modelsClient) {
      throw new ServiceUnavailableError(
        'Gemini AI provider API key is missing',
        'AI_PROVIDER_UNCONFIGURED'
      );
    }

    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const maxTokens = request.maxTokens ?? this.defaultMaxTokens;
    const { systemInstruction, contents } = mapMessagesToGeminiPayload(request.messages);

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();

    const config: GenerateContentConfig = {
      ...(systemInstruction ? { systemInstruction } : {}),
      temperature: request.temperature ?? 0.2,
      maxOutputTokens: maxTokens,
      abortSignal: controller.signal,
      ...(request.responseFormat === 'json_object'
        ? { responseMimeType: 'application/json' }
        : {}),
      ...(request.responseJsonSchema
        ? {
            responseMimeType: 'application/json',
            responseJsonSchema: request.responseJsonSchema,
          }
        : {}),
    };

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(
            new GatewayTimeoutError(
              'Gemini AI provider request timed out',
              'AI_PROVIDER_TIMEOUT'
            )
          );
        }, timeoutMs);
      });

      const response = await Promise.race([
        this.modelsClient.generateContent({
          model: this.modelName,
          contents,
          config,
        }),
        timeoutPromise,
      ]);

      const latencyMs = Date.now() - startedAt;
      const rawText = typeof response?.text === 'string' ? response.text.trim() : '';

      if (!rawText) {
        throw new BadGatewayError(
          'Gemini AI provider returned an empty or malformed response',
          'AI_PROVIDER_MALFORMED_RESPONSE'
        );
      }

      const usageMeta = response.usageMetadata;
      return {
        rawText,
        model: response.modelVersion ?? this.modelName,
        provider: this.providerName,
        usage: usageMeta
          ? {
              promptTokens: usageMeta.promptTokenCount,
              completionTokens: usageMeta.candidatesTokenCount,
              totalTokens: usageMeta.totalTokenCount,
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
          'Gemini AI provider request timed out',
          'AI_PROVIDER_TIMEOUT'
        );
      }

      const status = extractHttpStatus(err);
      const msg = extractErrorMessage(err);

      if (status === 429 || /RESOURCE_EXHAUSTED|RATE_LIMIT/i.test(msg)) {
        throw new TooManyRequestsError(
          'Gemini AI provider rate limit exceeded; please retry shortly',
          'AI_PROVIDER_RATE_LIMITED'
        );
      }

      if (
        status === 401 ||
        status === 403 ||
        /API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED/i.test(msg)
      ) {
        throw new ServiceUnavailableError(
          'Gemini AI provider authentication configuration error',
          'AI_PROVIDER_AUTH_ERROR'
        );
      }

      if (status === 404 || /NOT_FOUND/i.test(msg)) {
        throw new BadGatewayError(
          'Configured Gemini model is unavailable or unsupported',
          'AI_PROVIDER_MODEL_UNAVAILABLE'
        );
      }

      if (typeof status === 'number' && status >= 500) {
        throw new ServiceUnavailableError(
          'Gemini AI provider is temporarily unavailable',
          'AI_PROVIDER_UNAVAILABLE'
        );
      }

      if (typeof status === 'number' && status >= 400) {
        throw new BadGatewayError(
          `Gemini AI provider rejected request with HTTP ${status}`,
          'AI_PROVIDER_REQUEST_FAILED'
        );
      }

      throw new ServiceUnavailableError(
        'Gemini AI provider network request failed',
        'AI_PROVIDER_UNAVAILABLE'
      );
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
}
