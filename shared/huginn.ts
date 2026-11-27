import { z } from 'zod';

/**
 * Huginn — serveur d'inférence local de la suite (127.0.0.1:8800, spec Huginn §7).
 *
 * Contrat minimal de `POST /v1/llm` utilisé par Itinera, recopié du client
 * `@suite/huginn-client` (lui-même généré depuis `huginn/schemas.py`). La réponse
 * est validée en mode tolérant (champs inconnus ignorés) : une évolution mineure
 * de Huginn ne doit pas casser Itinera, seul `output` est réellement lu.
 */

export const HuginnPrioritySchema = z.enum(['interactive', 'daily', 'background']);

/** `local_only` : la requête ne quitte jamais le Mac (spec Huginn §8). */
export const HuginnPrivacySchema = z.enum(['local_only', 'public_ok', 'personal_consented']);

export const HuginnChatMessageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.string(),
});
export type HuginnChatMessage = z.infer<typeof HuginnChatMessageSchema>;

export const HuginnLlmRequestSchema = z.object({
  app: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),
  class: HuginnPrioritySchema,
  privacy: HuginnPrivacySchema,
  model: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
  input: z.object({
    messages: z.array(HuginnChatMessageSchema).min(1),
    /** Sortie contrainte par grammaire quand un schéma JSON est donné. */
    json_schema: z.record(z.string(), z.unknown()).nullable(),
    max_tokens: z.number().int().min(1).max(16_000),
    temperature: z.number().min(0).max(2),
    feature: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),
  }),
});
export type HuginnLlmRequest = z.infer<typeof HuginnLlmRequestSchema>;

export const HuginnLlmResponseSchema = z.object({
  model: z.string(),
  revision: z.string(),
  backend: z.string(),
  licence_class: z.string(),
  /** `local` ou nom du fournisseur distant. */
  routed: z.string(),
  queued_ms: z.number(),
  run_ms: z.number(),
  output: z.object({
    text: z.string(),
    parsed: z.unknown().optional(),
    finish_reason: z.string(),
    tokens_in: z.number().int(),
    tokens_out: z.number().int(),
    provider_model: z.string().nullable().optional(),
    cost_usd: z.number().optional(),
  }),
});
export type HuginnLlmResponse = z.infer<typeof HuginnLlmResponseSchema>;

/** Corps d'erreur Huginn (HTTP 4xx/5xx) : `code` lisible par machine. */
export const HuginnErrorBodySchema = z.object({
  code: z.string(),
  message: z.string(),
  /** Phrase française prête à afficher, « Huginn : … » (lot Huginn H5d). */
  user_message: z.string().optional(),
});

/** Phrase de Huginn pour l'utilisateur (« Huginn : … »), si la réponse en contient une. */
export function huginnUserMessage(body: unknown): string | undefined {
  const parsed = HuginnErrorBodySchema.safeParse(body);
  const message = parsed.success ? parsed.data.user_message : undefined;
  return message?.startsWith('Huginn :') ? message : undefined;
}

/**
 * Code d'erreur Huginn sûr à journaliser : seulement un identifiant `snake_case`
 * court, jamais un texte libre qui pourrait reprendre une partie de la requête.
 */
export function huginnErrorCode(body: unknown): string {
  const parsed = HuginnErrorBodySchema.safeParse(body);
  if (!parsed.success) return 'unknown';
  return /^[a-z][a-z0-9_]{0,39}$/.test(parsed.data.code) ? parsed.data.code : 'unknown';
}

/**
 * JSON produit par le modèle : `output.parsed` si Huginn l'a décodé, sinon
 * `JSON.parse(output.text)`. Retourne `null` si aucun des deux n'est exploitable.
 */
export function huginnOutputJson(output: HuginnLlmResponse['output']): unknown {
  if (output.parsed !== undefined && output.parsed !== null) return output.parsed;
  try {
    return JSON.parse(output.text) as unknown;
  } catch {
    return null;
  }
}

// --- Assistant de voyage (lot H3b) -------------------------------------------------------------
//
// Tours de chat avec outils : blocs au format Anthropic Messages, relayés par Huginn un tour à la
// fois (Itinera garde sa boucle et exécute ses outils). Huginn valide les blocs en strict : un
// champ en trop = 400. Les schémas zod ci-dessous retirent les champs inconnus de la réponse, si
// bien que l'historique renvoyé ne contient que des champs acceptés.

const HuginnToolUseIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

export const HuginnContentBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({
    type: z.literal('image'),
    media_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
    data: z.string().min(1),
  }),
  z.object({
    type: z.literal('tool_use'),
    id: HuginnToolUseIdSchema,
    name: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    input: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal('tool_result'),
    tool_use_id: HuginnToolUseIdSchema,
    content: z.string(),
    is_error: z.boolean().optional(),
  }),
  /** Opaques : renvoyés tels quels au modèle qui les a écrits. */
  z.object({ type: z.literal('thinking'), thinking: z.string(), signature: z.string() }),
  z.object({ type: z.literal('redacted_thinking'), data: z.string() }),
]);
export type HuginnContentBlock = z.infer<typeof HuginnContentBlockSchema>;

export type HuginnChatTurn = {
  role: 'system' | 'user' | 'assistant';
  content: string | HuginnContentBlock[];
};

/** Exactement ces trois champs : Huginn refuse tout autre (`eager_input_streaming`…). */
export type HuginnTool = { name: string; description: string; input_schema: Record<string, unknown> };

export type HuginnChatRequest = {
  app: string;
  class: z.infer<typeof HuginnPrioritySchema>;
  privacy: z.infer<typeof HuginnPrivacySchema>;
  model: string;
  input: {
    messages: HuginnChatTurn[];
    tools: HuginnTool[];
    tool_choice: 'auto' | 'none';
    effort: 'low' | 'medium' | 'high';
    cache: boolean;
    max_tokens: number;
    feature: string;
    stream: boolean;
  };
};

export const HuginnFinishReasonSchema = z.enum([
  'end_turn',
  'tool_use',
  'max_tokens',
  'refusal',
  'pause_turn',
  'stop_sequence',
]);

export const HuginnChatResponseSchema = z.object({
  routed: z.string(),
  output: z.object({
    text: z.string(),
    /** Le tour de l'assistant, à ajouter tel quel à l'historique (réflexion comprise). */
    content: z.array(HuginnContentBlockSchema),
    finish_reason: HuginnFinishReasonSchema,
    tokens_in: z.number().int(),
    tokens_out: z.number().int(),
    cache_read_tokens: z.number().int().default(0),
    cache_write_tokens: z.number().int().default(0),
    provider_model: z.string().nullable().optional(),
    cost_usd: z.number().optional(),
  }),
});
export type HuginnChatResponse = z.infer<typeof HuginnChatResponseSchema>;

/** Événements SSE de `POST /v1/llm` avec `stream: true` ; les appels d'outils n'arrivent qu'avec `done`. */
export const HuginnStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('done'), response: HuginnChatResponseSchema }),
  z.object({ type: z.literal('error'), error: z.unknown() }),
]);
