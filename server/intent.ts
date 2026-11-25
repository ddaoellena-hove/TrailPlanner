import {
  INTENT_SYSTEM_PROMPT,
  INTENT_TOOL,
  buildIntentUserPrompt,
  parseIntentToolResult,
  type IntentToolResult,
} from '../shared/intent';
import type { LatLng } from '../shared/schema';

/**
 * V7 — Traduction d'une phrase libre en filtres de découverte via un LLM.
 * Un seul appel, un seul outil : le modèle ne peut rien faire d'autre que
 * remplir des champs numériques/booléens validés par zod.
 */

const MISTRAL_API_URL = 'https://api.mistral.ai/v1/chat/completions';
const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';
const TIMEOUT_MS = 20_000;

export type IntentProviderId = 'anthropic' | 'openai' | 'mistral';

export type IntentProviderConfig = {
  id: IntentProviderId;
  apiKey: string;
  model: string;
};

export type IntentTranslationResult =
  | { ok: true; result: IntentToolResult }
  | { ok: false; error: string };

type ChatMessage = { role: string; content: string };

async function callMistral(
  config: IntentProviderConfig,
  messages: ChatMessage[],
): Promise<unknown> {
  const response = await fetch(MISTRAL_API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 1024,
      messages: [
        { role: 'system', content: INTENT_SYSTEM_PROMPT },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
      tools: [
        {
          type: 'function',
          function: {
            name: INTENT_TOOL.name,
            description: INTENT_TOOL.description,
            parameters: INTENT_TOOL.parameters,
          },
        },
      ],
      tool_choice: { type: 'function', function: { name: INTENT_TOOL.name } },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Mistral ${response.status}`);
  }
  const data = (await response.json()) as {
    choices: Array<{
      message: { tool_calls?: Array<{ function: { arguments: string } }> };
    }>;
  };
  const args = data.choices[0]?.message.tool_calls?.[0]?.function.arguments;
  return args ? JSON.parse(args) : null;
}

async function callOpenai(
  config: IntentProviderConfig,
  messages: ChatMessage[],
): Promise<unknown> {
  const response = await fetch(OPENAI_API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      max_completion_tokens: 1024,
      messages: [
        { role: 'system', content: INTENT_SYSTEM_PROMPT },
        ...messages,
      ],
      tools: [
        {
          type: 'function',
          function: {
            name: INTENT_TOOL.name,
            description: INTENT_TOOL.description,
            parameters: INTENT_TOOL.parameters,
          },
        },
      ],
      tool_choice: { type: 'function', function: { name: INTENT_TOOL.name } },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`OpenAI ${response.status}`);
  }
  const data = (await response.json()) as {
    choices: Array<{
      message: { tool_calls?: Array<{ function: { arguments: string } }> };
    }>;
  };
  const args = data.choices[0]?.message.tool_calls?.[0]?.function.arguments;
  return args ? JSON.parse(args) : null;
}

async function callAnthropic(
  config: IntentProviderConfig,
  messages: ChatMessage[],
): Promise<unknown> {
  const response = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'tools-2025-05-19',
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 1024,
      system: INTENT_SYSTEM_PROMPT,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      tools: [
        {
          name: INTENT_TOOL.name,
          description: INTENT_TOOL.description,
          input_schema: INTENT_TOOL.parameters,
        },
      ],
      tool_choice: { type: 'tool', name: INTENT_TOOL.name },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Anthropic ${response.status}`);
  }
  const data = (await response.json()) as {
    content: Array<{ type: string; input?: unknown }>;
  };
  const toolUse = data.content.find((block) => block.type === 'tool_use');
  return toolUse?.input ?? null;
}

const DEFAULT_MODELS: Record<IntentProviderId, string> = {
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-4.1',
  mistral: 'mistral-medium-latest',
};

/**
 * Appelle le fournisseur LLM configuré et traduit la phrase en filtres.
 * Retourne une erreur lisible si le LLM est indisponible ou renvoie du JSON invalide.
 */
export async function translateIntent(
  provider: IntentProviderConfig | undefined,
  message: string,
  origin: LatLng,
  originName?: string,
): Promise<IntentTranslationResult> {
  if (!provider) {
    return { ok: false, error: 'Aucun fournisseur LLM configuré (clé API manquante dans .env)' };
  }
  const config = { ...provider, model: provider.model || DEFAULT_MODELS[provider.id] };
  const userPrompt = buildIntentUserPrompt(message, origin, originName);
  try {
    const raw =
      config.id === 'mistral'
        ? await callMistral(config, [{ role: 'user', content: userPrompt }])
        : config.id === 'openai'
          ? await callOpenai(config, [{ role: 'user', content: userPrompt }])
          : await callAnthropic(config, [{ role: 'user', content: userPrompt }]);
    const parsed = parseIntentToolResult(raw);
    if (!parsed) {
      return { ok: false, error: 'Le modèle a renvoyé une réponse invalide — reformulez la demande.' };
    }
    return { ok: true, result: parsed };
  } catch (error) {
    console.warn('Intention IA indisponible :', error);
    return { ok: false, error: `Service ${config.id} indisponible (${(error as Error).message})` };
  }
}
