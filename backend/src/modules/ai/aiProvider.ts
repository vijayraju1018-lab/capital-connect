import type { AppEnv } from '../../config/env';

export interface AnalystFacts {
  periodLabel: string;
  currency: 'INR';
  figuresInPaise: Record<string, number | string | null>;
  findings: string[];
  dataGaps: string[];
}

export interface ProviderResult {
  narrative: string;
  provider: 'openai' | 'grok';
  model: string;
}

export interface AiProvider {
  readonly name: 'openai' | 'grok';
  isConfigured(): boolean;
  explain(facts: AnalystFacts): Promise<ProviderResult>;
}

const SYSTEM_PROMPT =
  'You are a cautious business analyst for an Indian local business. Use ONLY the JSON facts ' +
  'provided. Never invent numbers, records, causes stated as certain, or forecasts. Amounts are ' +
  'in paise (100 paise = 1 INR). Where dataGaps exist, say what is unknown. Give plain-language ' +
  'explanations, possible (not certain) causes, and practical next steps. Not financial advice.';

class ChatCompletionsProvider implements AiProvider {
  constructor(
    readonly name: 'openai' | 'grok',
    private readonly baseUrl: string,
    private readonly apiKey: string | undefined,
    private readonly model: string,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async explain(facts: AnalystFacts): Promise<ProviderResult> {
    if (!this.apiKey) throw new Error('AI provider not configured');
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: JSON.stringify(facts) },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`AI provider HTTP ${res.status}`); // body never logged
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = json.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('AI provider returned empty response');
    return { narrative: text, provider: this.name, model: this.model };
  }
}

/** Provider selection is server-side config only; keys never reach clients or logs. */
export function createAiProvider(config: AppEnv): AiProvider | null {
  if (config.AI_PROVIDER === 'openai') {
    return new ChatCompletionsProvider(
      'openai',
      'https://api.openai.com/v1',
      config.OPENAI_API_KEY,
      config.OPENAI_MODEL,
    );
  }
  if (config.AI_PROVIDER === 'grok') {
    return new ChatCompletionsProvider(
      'grok',
      'https://api.x.ai/v1',
      config.GROK_API_KEY,
      config.GROK_MODEL,
    );
  }
  return null;
}
