import {
  type AssistantConversation,
  type AssistantProvider,
  type ModelReply,
  SYSTEM_PROMPT,
  TOOLS,
  type ToolCall,
  type ToolResult,
} from './assistant-provider';

/**
 * Fournisseur Mistral via l'API chat completions (compatible OpenAI).
 * Appelée par fetch pour éviter une dépendance SDK supplémentaire.
 */

const MISTRAL_API_URL = 'https://api.mistral.ai/v1/chat/completions';
const MAX_TOKENS = 16_000;

/** Tarifs indicatifs Mistral ($ / million de tokens) — coût null si modèle inconnu. */
const MISTRAL_PRICES: Record<string, { input: number; output: number }> = {
  'mistral-large-latest': { input: 2, output: 6 },
  'mistral-medium-latest': { input: 0.4, output: 2 },
  'mistral-small-latest': { input: 0.1, output: 0.3 },
  'mistral-large-2411': { input: 2, output: 6 },
  'mistral-medium-2505': { input: 0.4, output: 2 },
  'mistral-small-2503': { input: 0.1, output: 0.3 },
  'codestral-latest': { input: 0.3, output: 0.9 },
  'ministral-8b-latest': { input: 0.1, output: 0.1 },
  'ministral-3b-latest': { input: 0.04, output: 0.04 },
};

function toUsage(model: string, usage: { prompt_tokens: number; completion_tokens: number }): {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: number | null;
} {
  const prices = MISTRAL_PRICES[model];
  const cost = prices
    ? (usage.prompt_tokens * prices.input + usage.completion_tokens * prices.output) / 1_000_000
    : null;
  return {
    inputTokens: usage.prompt_tokens,
    outputTokens: usage.completion_tokens,
    cacheReadTokens: 0,
    costUsd: cost,
  };
}

const MISTRAL_TOOLS = TOOLS.map(({ name, description, parameters }) => ({
  type: 'function' as const,
  function: { name, description, parameters },
}));

type MistralMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: unknown[] }
  | { role: 'tool'; tool_call_id: string; content: string };

function parseArguments(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export class MistralConversation implements AssistantConversation {
  readonly history: MistralMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }];

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
  ) {}

  addUserMessage(text: string): void {
    this.history.push({ role: 'user', content: text });
  }

  addToolResults(results: ToolResult[]): void {
    for (const { id, content, isError } of results) {
      this.history.push({
        role: 'tool',
        tool_call_id: id,
        content: isError ? `ERREUR : ${content}` : content,
      });
    }
  }

  async *complete(): AsyncGenerator<string, ModelReply> {
    const response = await fetch(MISTRAL_API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: MAX_TOKENS,
        messages: this.history,
        tools: MISTRAL_TOOLS,
      }),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new MistralApiError(response.status, body);
    }
    const data = (await response.json()) as {
      choices: Array<{
        message: {
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            function: { name: string; arguments: string };
          }>;
        };
        finish_reason: string | null;
      }>;
      usage: { prompt_tokens: number; completion_tokens: number };
    };
    const choice = data.choices[0];
    const usage = toUsage(this.model, data.usage);
    if (!choice) return { stop: 'end', toolCalls: [], usage };

    const text = choice.message.content ?? '';
    if (text) yield text;

    if (choice.finish_reason === 'length') return { stop: 'truncated', toolCalls: [], usage };

    const toolCalls: ToolCall[] = (choice.message.tool_calls ?? []).map((call) => ({
      id: call.id,
      name: call.function.name,
      input: parseArguments(call.function.arguments),
    }));

    this.history.push({
      role: 'assistant',
      content: text || null,
      ...(toolCalls.length > 0
        ? {
            tool_calls: (choice.message.tool_calls ?? []).map((c) => ({
              id: c.id,
              type: 'function',
              function: { name: c.function.name, arguments: c.function.arguments },
            })),
          }
        : {}),
    });

    return { stop: toolCalls.length > 0 ? 'tools' : 'end', toolCalls, usage };
  }
}

export class MistralApiError extends Error {
  constructor(
    readonly status: number,
    body: string,
  ) {
    super(`Mistral API ${status}: ${body.slice(0, 200)}`);
    this.name = 'MistralApiError';
  }
}

export function mistralProvider(apiKey: string, model: string): AssistantProvider {
  return {
    id: 'mistral',
    start: () => new MistralConversation(apiKey, model),
    describeError(error) {
      if (error instanceof MistralApiError) {
        if (error.status === 401) return 'Clé MISTRAL_API_KEY refusée.';
        if (error.status === 429) return 'Trop de demandes pour le moment, réessayez dans un instant.';
        if (error.status === 404) return 'Modèle MISTRAL_MODEL introuvable.';
        return `Service indisponible (${error.status}).`;
      }
      return 'Assistant indisponible.';
    },
  };
}
