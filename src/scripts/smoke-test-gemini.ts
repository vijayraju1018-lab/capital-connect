import { GoogleGenAI } from '@google/genai';
import { env } from '../config';
import { GeminiAiProvider } from '../modules/business-owner/ai/gemini-ai.provider';

async function main(): Promise<void> {
  const summary = {
    aiProvider: env.AI_PROVIDER,
    configuredModel: env.GEMINI_MODEL,
    geminiApiKeyConfigured: Boolean(env.GEMINI_API_KEY),
  };

  if (!env.GEMINI_API_KEY) {
    console.log(
      JSON.stringify(
        {
          status: 'BLOCKED_MISSING_API_KEY',
          ...summary,
          message:
            'GEMINI_API_KEY is not set in backend .env. Add a valid Google AI Studio key to backend .env (gitignored) and re-run: npx tsx src/scripts/smoke-test-gemini.ts',
        },
        null,
        2,
      ),
    );
    return;
  }

  const sdk = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const discoveredModels: string[] = [];
  try {
    const pager = await sdk.models.list({ config: { pageSize: 20 } });
    for await (const model of pager) {
      if (model.name) {
        discoveredModels.push(model.name);
      }
      if (discoveredModels.length >= 15) {
        break;
      }
    }
  } catch (err) {
    console.warn(
      JSON.stringify({
        warning: 'Could not list Gemini models',
        reason: err instanceof Error ? err.message : 'Unknown error',
      }),
    );
  }

  const provider = new GeminiAiProvider({
    apiKey: env.GEMINI_API_KEY,
    modelName: env.GEMINI_MODEL,
    defaultTimeoutMs: env.AI_REQUEST_TIMEOUT_MS,
    defaultMaxTokens: 128,
  });

  const completion = await provider.generateCompletion({
    messages: [
      {
        role: 'system',
        content: 'Return strict JSON: {"status":"ok","note":"brief confirmation"}',
      },
      {
        role: 'user',
        content: 'Confirm Gemini Developer API connectivity for LBI.',
      },
    ],
    responseFormat: 'json_object',
    temperature: 0,
    maxTokens: 128,
  });

  console.log(
    JSON.stringify(
      {
        status: 'LIVE_PASS',
        ...summary,
        discoveredModelsSample: discoveredModels.slice(0, 10),
        provider: completion.provider,
        modelReturned: completion.model,
        latencyMs: completion.latencyMs,
        usage: completion.usage,
        rawText: completion.rawText,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(
    JSON.stringify(
      {
        status: 'LIVE_FAIL',
        code: (err as { code?: string })?.code ?? 'UNKNOWN_ERROR',
        message: err instanceof Error ? err.message : 'Gemini smoke test failed',
      },
      null,
      2,
    ),
  );
  process.exit(1);
});
