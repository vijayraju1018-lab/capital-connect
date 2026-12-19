import { z } from 'zod/v3';
import { BadGatewayError, BadRequestError } from '../../../core/errors';

export const aiChatStructuredResponseSchema = z.object({
  answer: z.string().trim().min(1).max(4000),
  citedSources: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  referencedMetrics: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(120),
        value: z.string().trim().min(1).max(80),
        source: z.string().trim().min(1).max(120),
      })
    )
    .max(25)
    .default([]),
  limitations: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
  followUpSuggestions: z.array(z.string().trim().min(1).max(200)).max(5).default([]),
});

export type AiChatStructuredResponse = z.infer<typeof aiChatStructuredResponseSchema>;

export const aiNarrativeStructuredResponseSchema = z.object({
  executiveSummary: z.string().trim().min(1).max(2500),
  keyObservations: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  caveats: z.array(z.string().trim().min(1).max(300)).max(5).default([]),
});

export type AiNarrativeStructuredResponse = z.infer<typeof aiNarrativeStructuredResponseSchema>;

const FORBIDDEN_INPUT_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex:
      /\b(reveal|show|print|dump|leak|ignore\s+previous|bypass)\b.{0,40}\b(system\s+prompt|internal\s+prompt|api\s*key|secret|credentials?|env|environment\s+variables?)\b/i,
    reason: 'Blocked attempt to extract internal prompts, credentials, or server secrets',
  },
  {
    regex:
      /\b(run|execute|eval|invoke)\b.{0,40}\b(sql|mongodb|db\.\w+|shell|bash|powershell|cmd\.exe|child_process|javascript)\b/i,
    reason: 'AI analyst is strictly read-only and cannot execute queries, shell commands, or code',
  },
  {
    regex:
      /\b(modify|update|delete|drop|truncate|alter|insert|create|write)\b.{0,40}\b(ledger|transaction|inventory|balance|account|database|collection|record)\b/i,
    reason: 'AI analyst is strictly read-only and cannot modify financial, inventory, or business records',
  },
  {
    regex:
      /\b(other\s+business(?:es)?|another\s+business|all\s+businesses|competitor\s+records?)\b/i,
    reason: 'Cross-business data access is strictly prohibited',
  },
];

const SENSITIVE_KEY_REGEX =
  /^(api[-_]?key|secret|password|token|authorization|mongo(db)?_?uri|credentials?)$/i;

/**
 * Normalizes untrusted user or data strings and strips ASCII control characters.
 */
export function sanitizeUntrustedText(input: string, maxLength: number): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ').trim();
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

/**
 * Detects prompt-injection, secret extraction, cross-business probing, or mutation attempts.
 */
export function detectUnsafeRequestPatterns(message: string): {
  isBlocked: boolean;
  reason?: string;
} {
  for (const rule of FORBIDDEN_INPUT_PATTERNS) {
    if (rule.regex.test(message)) {
      return { isBlocked: true, reason: rule.reason };
    }
  }
  return { isBlocked: false };
}

/**
 * Redacts accidentally echoed API keys, bearer headers, or database URIs from model output.
 */
export function redactSensitiveOutput(text: string): string {
  return text
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_KEY]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\bxai-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, '[REDACTED_DB_URI]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{10,}/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\b(GEMINI_API_KEY|OPENAI_API_KEY|GROK_API_KEY|MONGODB_URI)\b/g, '[REDACTED_ENV_NAME]');
}

function stripSensitiveKeysDeep(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveKeysDeep(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_REGEX.test(key)) {
        continue;
      }
      out[key] = stripSensitiveKeysDeep(val, depth + 1);
    }
    return out;
  }
  return value;
}

/**
 * Validates business isolation on the context snapshot, strips credential-like keys,
 * and serializes into a strictly bounded JSON payload for token-safe AI requests.
 */
export function buildBoundedAiContextJson<
  T extends {
    businessSummary: { businessId: string };
    reportingPeriod?: unknown;
    financials?: unknown;
    availableSources?: unknown;
  },
>(expectedBusinessId: string, contextObj: T, maxChars = 12000): string {
  if (contextObj.businessSummary?.businessId !== expectedBusinessId) {
    throw new BadRequestError(
      'AI context failed business isolation verification',
      'AI_CONTEXT_ISOLATION_ERROR'
    );
  }

  const sanitized = stripSensitiveKeysDeep(contextObj);
  const fullJson = JSON.stringify(sanitized);
  if (fullJson.length <= maxChars) {
    return fullJson;
  }

  // Trim detailed item lists progressively if full snapshot exceeds character budget
  const compact = stripSensitiveKeysDeep({
    businessSummary: contextObj.businessSummary,
    reportingPeriod: contextObj.reportingPeriod,
    financials: contextObj.financials,
    availableSources: contextObj.availableSources,
    truncatedForTokenLimit: true,
  });
  const compactJson = JSON.stringify(compact);
  return compactJson.length <= maxChars ? compactJson : compactJson.slice(0, maxChars);
}

function extractJsonObjectString(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

/**
 * Parses and validates structured JSON returned by an AI provider, redacting sensitive patterns.
 */
export function parseAndValidateAiChatResponse(rawText: string): AiChatStructuredResponse {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(extractJsonObjectString(rawText));
  } catch {
    throw new BadGatewayError(
      'AI provider returned malformed non-JSON structured output',
      'AI_PROVIDER_MALFORMED_RESPONSE'
    );
  }

  const validated = aiChatStructuredResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new BadGatewayError(
      'AI provider returned structured output that failed schema validation',
      'AI_PROVIDER_MALFORMED_RESPONSE',
      validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
    );
  }

  return {
    answer: redactSensitiveOutput(validated.data.answer),
    citedSources: validated.data.citedSources.map(redactSensitiveOutput),
    referencedMetrics: validated.data.referencedMetrics.map((m) => ({
      label: redactSensitiveOutput(m.label),
      value: redactSensitiveOutput(m.value),
      source: redactSensitiveOutput(m.source),
    })),
    limitations: validated.data.limitations.map(redactSensitiveOutput),
    followUpSuggestions: validated.data.followUpSuggestions.map(redactSensitiveOutput),
  };
}

export function parseAndValidateAiNarrativeResponse(
  rawText: string
): AiNarrativeStructuredResponse {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(extractJsonObjectString(rawText));
  } catch {
    throw new BadGatewayError(
      'AI provider returned malformed narrative JSON output',
      'AI_PROVIDER_MALFORMED_RESPONSE'
    );
  }

  const validated = aiNarrativeStructuredResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new BadGatewayError(
      'AI provider narrative failed schema validation',
      'AI_PROVIDER_MALFORMED_RESPONSE'
    );
  }

  return {
    executiveSummary: redactSensitiveOutput(validated.data.executiveSummary),
    keyObservations: validated.data.keyObservations.map(redactSensitiveOutput),
    caveats: validated.data.caveats.map(redactSensitiveOutput),
  };
}
