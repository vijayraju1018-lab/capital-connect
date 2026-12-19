export type AiProviderName = 'gemini' | 'openai' | 'grok' | 'none';

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiCompletionRequest {
  messages: AiChatMessage[];
  maxTokens?: number;
  timeoutMs?: number;
  temperature?: number;
  responseFormat?: 'json_object';
  responseJsonSchema?: Record<string, unknown>;
}

export interface AiCompletionResponse {
  rawText: string;
  model: string;
  provider: AiProviderName;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  latencyMs: number;
}

/**
 * Injectable AI provider abstraction decoupling Business Owner, Master AI, Investor, and Admin
 * services from concrete Gemini / OpenAI / Grok HTTP or SDK transport details.
 */
export interface AiProviderContract {
  readonly providerName: AiProviderName;
  readonly modelName: string;
  isConfigured(): boolean;
  generateCompletion(request: AiCompletionRequest): Promise<AiCompletionResponse>;
}
