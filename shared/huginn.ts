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
});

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
