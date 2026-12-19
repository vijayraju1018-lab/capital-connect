export type AiProviderName = 'openai' | 'grok' | 'none';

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
 * Injectable AI provider abstraction decoupling Business Owner Analyst services
 * from concrete OpenAI / Grok (xAI) HTTP transport details.
 */
export interface AiProviderContract {
  readonly providerName: AiProviderName;
  readonly modelName: string;
  isConfigured(): boolean;
  generateCompletion(request: AiCompletionRequest): Promise<AiCompletionResponse>;
}
