import { ApiError, GenerateContentResponse } from '@google/genai';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v3';
import {
  BadGatewayError,
  GatewayTimeoutError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from '../../../src/core/errors';
import { redactLogMeta } from '../../../src/core/utils/logger';
import { redactSensitiveOutput } from '../../../src/modules/business-owner/ai/ai-safety.util';
import {
  GeminiAiProvider,
  GeminiModelsClient,
} from '../../../src/modules/business-owner/ai/gemini-ai.provider';
import { MasterAiProviderService } from '../../../src/modules/master-ai/providers/master-ai-provider.service';

const summarySchema = z.object({
  summary: z.string().min(1),
  answer: z.string().min(1),
});

function createMockGeminiResponse(
  text: string | undefined,
  modelVersion = 'gemini-3.8-flash',
): GenerateContentResponse {
  return {
    text,
    modelVersion,
    usageMetadata: {
      promptTokenCount: 120,
      candidatesTokenCount: 45,
      totalTokenCount: 165,
    },
  } as unknown as GenerateContentResponse;
}

describe('GeminiAiProvider & MasterAiProviderService integration', () => {
  it('normalizes Gemini SDK responses, systemInstruction, multi-turn roles, and JSON responseMimeType', async () => {
    const generateContent = vi.fn().mockResolvedValue(
      createMockGeminiResponse(
        JSON.stringify({
          summary: 'Deccan Industrial revenue rose cleanly.',
          answer: 'Verified FY25 revenue is ₹1.42 Cr with healthy gross margin.',
        }),
        'gemini-3.8-flash-001',
      ),
    );
    const modelsClient: GeminiModelsClient = { generateContent };

    const provider = new GeminiAiProvider({
      apiKey: 'AIzaSyFakeUnitTestKeyNotARealCredential0001',
      modelName: 'gemini-3.8-flash',
      modelsClient,
    });

    expect(provider.isConfigured()).toBe(true);
    expect(provider.providerName).toBe('gemini');
    expect(provider.modelName).toBe('gemini-3.8-flash');

    const result = await provider.generateCompletion({
      messages: [
        { role: 'system', content: 'Cite only verified metrics.' },
        { role: 'user', content: 'Analyze FY25 revenue.' },
        { role: 'assistant', content: 'Revenue was ₹1.42 Cr.' },
        { role: 'user', content: 'Summarize in JSON.' },
      ],
      temperature: 0.1,
      maxTokens: 512,
      responseFormat: 'json_object',
    });

    expect(generateContent).toHaveBeenCalledTimes(1);
    const callArgs = generateContent.mock.calls[0][0];
    expect(callArgs.model).toBe('gemini-3.8-flash');
    expect(callArgs.config.systemInstruction).toBe('Cite only verified metrics.');
    expect(callArgs.config.responseMimeType).toBe('application/json');
    expect(callArgs.config.maxOutputTokens).toBe(512);
    expect(callArgs.config.temperature).toBe(0.1);
    expect(callArgs.contents).toEqual([
      { role: 'user', parts: [{ text: 'Analyze FY25 revenue.' }] },
      { role: 'model', parts: [{ text: 'Revenue was ₹1.42 Cr.' }] },
      { role: 'user', parts: [{ text: 'Summarize in JSON.' }] },
    ]);

    expect(result.provider).toBe('gemini');
    expect(result.model).toBe('gemini-3.8-flash-001');
    expect(result.usage).toEqual({
      promptTokens: 120,
      completionTokens: 45,
      totalTokens: 165,
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(JSON.parse(result.rawText)).toMatchObject({
      summary: 'Deccan Industrial revenue rose cleanly.',
    });
  });

  it('fails closed when API key is missing', async () => {
    const provider = new GeminiAiProvider({
      apiKey: '   ',
      modelName: 'gemini-3.8-flash',
    });

    expect(provider.isConfigured()).toBe(false);
    await expect(
      provider.generateCompletion({ messages: [{ role: 'user', content: 'Hello' }] }),
    ).rejects.toMatchObject({
      code: 'AI_PROVIDER_UNCONFIGURED',
    });
  });

  it('classifies 429, 401/403, 404, 503, empty text, and timeout errors without leaking keys', async () => {
    const fakeKey = 'AIzaSyFakeSecretShouldNeverLeakInError9999';

    // 429 rate limit
    const rateLimited = new GeminiAiProvider({
      apiKey: fakeKey,
      modelName: 'gemini-3.8-flash',
      modelsClient: {
        generateContent: vi.fn().mockRejectedValue(
          new ApiError({ message: `RESOURCE_EXHAUSTED for ${fakeKey}`, status: 429 }),
        ),
      },
    });
    await expect(
      rateLimited.generateCompletion({ messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof TooManyRequestsError &&
        err.code === 'AI_PROVIDER_RATE_LIMITED' &&
        !err.message.includes(fakeKey)
      );
    });

    // 403 auth error
    const authError = new GeminiAiProvider({
      apiKey: fakeKey,
      modelName: 'gemini-3.8-flash',
      modelsClient: {
        generateContent: vi.fn().mockRejectedValue(
          new ApiError({ message: `API_KEY_INVALID: ${fakeKey}`, status: 403 }),
        ),
      },
    });
    await expect(
      authError.generateCompletion({ messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ServiceUnavailableError &&
        err.code === 'AI_PROVIDER_AUTH_ERROR' &&
        !err.message.includes(fakeKey)
      );
    });

    // 404 model unavailable
    const missingModel = new GeminiAiProvider({
      apiKey: fakeKey,
      modelName: 'gemini-nonexistent',
      modelsClient: {
        generateContent: vi.fn().mockRejectedValue(
          new ApiError({ message: 'Model NOT_FOUND', status: 404 }),
        ),
      },
    });
    await expect(
      missingModel.generateCompletion({ messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toSatisfy((err: unknown) => {
      return err instanceof BadGatewayError && err.code === 'AI_PROVIDER_MODEL_UNAVAILABLE';
    });

    // 503 upstream error
    const serverError = new GeminiAiProvider({
      apiKey: fakeKey,
      modelName: 'gemini-3.8-flash',
      modelsClient: {
        generateContent: vi.fn().mockRejectedValue(
          new ApiError({ message: 'Service temporarily unavailable', status: 503 }),
        ),
      },
    });
    await expect(
      serverError.generateCompletion({ messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toSatisfy((err: unknown) => {
      return err instanceof ServiceUnavailableError && err.code === 'AI_PROVIDER_UNAVAILABLE';
    });

    // Empty response text
    const emptyText = new GeminiAiProvider({
      apiKey: fakeKey,
      modelName: 'gemini-3.8-flash',
      modelsClient: {
        generateContent: vi.fn().mockResolvedValue(createMockGeminiResponse('   ')),
      },
    });
    await expect(
      emptyText.generateCompletion({ messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toSatisfy((err: unknown) => {
      return err instanceof BadGatewayError && err.code === 'AI_PROVIDER_MALFORMED_RESPONSE';
    });

    // Timeout enforcement
    const slowProvider = new GeminiAiProvider({
      apiKey: fakeKey,
      modelName: 'gemini-3.8-flash',
      defaultTimeoutMs: 40,
      modelsClient: {
        generateContent: vi.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              setTimeout(() => resolve(createMockGeminiResponse('too late')), 500);
            }),
        ),
      },
    });
    await expect(
      slowProvider.generateCompletion({ messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toSatisfy((err: unknown) => {
      return err instanceof GatewayTimeoutError && err.code === 'AI_PROVIDER_TIMEOUT';
    });
  });

  it('integrates Gemini as primary in MasterAiProviderService with retry and deterministic fallback', async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(new ApiError({ message: 'RESOURCE_EXHAUSTED', status: 429 }))
      .mockResolvedValueOnce(
        createMockGeminiResponse(
          JSON.stringify({
            summary: 'Gemini synthesis complete.',
            answer: 'Verified cash flow remains positive.',
          }),
        ),
      );

    const geminiPrimary = new GeminiAiProvider({
      apiKey: 'AIzaSyFakeUnitTestKeyNotARealCredential0002',
      modelName: 'gemini-3.8-flash',
      modelsClient: { generateContent },
    });

    const service = new MasterAiProviderService({
      primary: geminiPrimary,
      maxRetries: 1,
    });

    expect(service.getAvailability()).toMatchObject({
      configured: true,
      primaryProvider: 'gemini',
      primaryModel: 'gemini-3.8-flash',
      deterministicFallbackAvailable: true,
      configuredProviders: ['gemini'],
      healthStatus: 'EXTERNAL_READY',
    });

    const structured = await service.completeStructured(
      {
        messages: [
          { role: 'system', content: 'Return JSON.' },
          { role: 'user', content: 'Summarize.' },
        ],
      },
      summarySchema,
    );

    expect(structured.usedExternalProvider).toBe(true);
    expect(structured.provider).toBe('gemini');
    expect(structured.model).toBe('gemini-3.8-flash');
    expect(structured.attempts).toBe(2);
    expect(structured.fallbackUsed).toBe(false);
    expect(structured.data).toEqual({
      summary: 'Gemini synthesis complete.',
      answer: 'Verified cash flow remains positive.',
    });

    // When Gemini fails permanently, MasterAiProviderService degrades honestly to deterministic_fallback
    const failingGemini = new GeminiAiProvider({
      apiKey: 'AIzaSyFakeUnitTestKeyNotARealCredential0003',
      modelName: 'gemini-3.8-flash',
      modelsClient: {
        generateContent: vi.fn().mockRejectedValue(
          new ApiError({ message: 'API_KEY_INVALID', status: 403 }),
        ),
      },
    });
    const fallbackService = new MasterAiProviderService({
      primary: failingGemini,
      maxRetries: 0,
    });

    const fallbackOutcome = await fallbackService.completeStructured(
      {
        messages: [{ role: 'user', content: 'Summarize.' }],
      },
      summarySchema,
    );

    expect(fallbackOutcome.usedExternalProvider).toBe(false);
    expect(fallbackOutcome.provider).toBe('deterministic_fallback');
    expect(fallbackOutcome.data).toBeNull();
    expect(fallbackOutcome.fallbackUsed).toBe(true);
    expect(fallbackOutcome.fallbackReason).toContain('deterministic fallback');
  });

  it('redacts Google/Gemini API keys and GEMINI_API_KEY env names in logs and AI output', () => {
    const fakeKey = 'AIzaSyFakeSecretKey1234567890abcdefghijk';
    const redactedMeta = redactLogMeta({
      geminiApiKey: fakeKey,
      GEMINI_API_KEY: fakeKey,
      note: `Upstream call failed with key ${fakeKey}`,
    });

    expect(redactedMeta.geminiApiKey).toBe('[REDACTED]');
    expect(redactedMeta.GEMINI_API_KEY).toBe('[REDACTED]');
    expect(String(redactedMeta.note)).not.toContain(fakeKey);
    expect(String(redactedMeta.note)).toContain('[REDACTED]');

    const redactedOutput = redactSensitiveOutput(
      `Do not expose GEMINI_API_KEY or ${fakeKey} in responses.`,
    );
    expect(redactedOutput).not.toContain(fakeKey);
    expect(redactedOutput).not.toContain('GEMINI_API_KEY');
    expect(redactedOutput).toContain('[REDACTED_KEY]');
    expect(redactedOutput).toContain('[REDACTED_ENV_NAME]');
  });
});
