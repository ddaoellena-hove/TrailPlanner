import {
  type HuginnChatRequest,
  type HuginnChatResponse,
  type HuginnChatTurn,
  HuginnStreamEventSchema,
  type HuginnTool,
  huginnErrorCode,
  huginnUserMessage,
} from '../shared/huginn';
import {
  type AssistantConversation,
  type AssistantProvider,
  type ModelReply,
  SYSTEM_PROMPT,
  TOOLS,
  type ToolResult,
} from './assistant-provider';
import { type HuginnConfig, isTimeout, readHuginnToken } from './huginn';

/**
 * Assistant de voyage par Huginn (lot H3b, `HUGINN_MODE=huginn`).
 *
 * Huginn route `itinera:trip_assistant` vers Claude Opus 5.5 en `remote_only` : la clé Anthropic,
 * le modèle et le plafond mensuel vivent dans sa configuration, plus dans `.env`. Aucun repli sur
 * les fournisseurs directs : le choix de ce qui sort du Mac reste à Huginn.
 *
 * Rien du contenu (voyage, messages, réponses, message d'erreur de Huginn) n'est journalisé ni
 * placé dans une erreur : seulement des codes courts.
 */

/** Modèle nominal de l'enveloppe ; la route `trip_assistant` de Huginn choisit le modèle distant. */
const ENVELOPE_MODEL = 'qwen3-8b';
const FEATURE = 'trip_assistant';
const MAX_TOKENS = 16_000;
/** Un tour avec réflexion peut durer plusieurs minutes : même plafond que le SDK Anthropic. */
const TIMEOUT_MS = 10 * 60_000;

const HUGINN_TOOLS: HuginnTool[] = TOOLS.map(({ name, description, parameters }) => ({
  name,
  description,
  input_schema: parameters,
}));

/** Échec d'un appel à Huginn. `code` est sûr à journaliser : jamais de contenu. */
export class HuginnAssistantError extends Error {
  /** `userMessage` : phrase de Huginn (« Huginn : … », lot H5d), affichée telle quelle. */
  constructor(
    readonly code: string,
    readonly userMessage?: string,
  ) {
    super(`huginn:${code}`);
    this.name = 'HuginnAssistantError';
  }
}

/** Découpe un flux SSE en charges `data:` (une par événement). */
async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const flush = (block: string) =>
    block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const data = flush(block);
        if (data) yield data;
      }
    }
  } catch (error) {
    throw new HuginnAssistantError(isTimeout(error) ? 'timeout' : 'stream_interrupted');
  }
  const data = flush(buffer + decoder.decode());
  if (data) yield data;
}

/** Historique en blocs Huginn, en ajout seul : le tour renvoyé par Huginn n'est jamais retouché. */
export class HuginnConversation implements AssistantConversation {
  readonly history: HuginnChatTurn[] = [];

  constructor(private readonly config: HuginnConfig) {}

  addUserMessage(text: string): void {
    this.history.push({ role: 'user', content: text });
  }

  addToolResults(results: ToolResult[]): void {
    this.history.push({
      role: 'user',
      content: results.map(({ id, content, isError }) => ({
        type: 'tool_result',
        tool_use_id: id,
        content,
        is_error: isError,
      })),
    });
  }

  private request(): HuginnChatRequest {
    return {
      app: 'itinera',
      class: 'interactive',
      privacy: 'personal_consented',
      model: ENVELOPE_MODEL,
      input: {
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...this.history],
        tools: HUGINN_TOOLS,
        tool_choice: 'auto',
        effort: 'medium',
        cache: true,
        max_tokens: MAX_TOKENS,
        feature: FEATURE,
        stream: true,
      },
    };
  }

  async *complete(): AsyncGenerator<string, ModelReply> {
    const token = await readHuginnToken(this.config.tokenFile);
    if (!token) throw new HuginnAssistantError('token_missing');
    let response: Response;
    try {
      response = await fetch(`${this.config.baseUrl}/v1/llm`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(this.request()),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? TIMEOUT_MS),
      });
    } catch (error) {
      throw new HuginnAssistantError(isTimeout(error) ? 'timeout' : 'offline');
    }
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      throw new HuginnAssistantError(huginnErrorCode(body), huginnUserMessage(body));
    }
    if (!response.body) throw new HuginnAssistantError('invalid_response');

    let final: HuginnChatResponse | undefined;
    for await (const data of sseData(response.body)) {
      let json: unknown;
      try {
        json = JSON.parse(data);
      } catch {
        throw new HuginnAssistantError('invalid_response');
      }
      const event = HuginnStreamEventSchema.safeParse(json);
      if (!event.success) throw new HuginnAssistantError('invalid_response');
      if (event.data.type === 'delta') yield event.data.text;
      else if (event.data.type === 'error') {
        throw new HuginnAssistantError(
          huginnErrorCode(event.data.error),
          huginnUserMessage(event.data.error),
        );
      } else {
        final = event.data.response;
        break;
      }
    }
    if (!final) throw new HuginnAssistantError('stream_incomplete');

    const { output } = final;
    // Une liste de blocs vide serait refusée au tour suivant (`min_length=1` côté Huginn).
    if (output.content.length > 0) this.history.push({ role: 'assistant', content: output.content });

    const usage = {
      inputTokens: output.tokens_in + output.cache_read_tokens + output.cache_write_tokens,
      outputTokens: output.tokens_out,
      cacheReadTokens: output.cache_read_tokens,
      costUsd: output.cost_usd ?? null,
    };
    if (output.finish_reason === 'refusal') return { stop: 'refused', toolCalls: [], usage };
    if (output.finish_reason === 'max_tokens') return { stop: 'truncated', toolCalls: [], usage };
    // Comme le fournisseur Anthropic : la présence d'appels d'outils décide (`pause_turn` compris,
    // qui ne survient qu'avec des outils serveur, absents ici).
    const toolCalls = output.content.flatMap((block) =>
      block.type === 'tool_use' ? [{ id: block.id, name: block.name, input: block.input }] : [],
    );
    return { stop: toolCalls.length > 0 ? 'tools' : 'end', toolCalls, usage };
  }
}

const MESSAGES: Record<string, string> = {
  budget_cap_reached:
    'Plafond mensuel de l’assistant atteint dans Huginn : il reprendra le mois prochain, ou relevez le plafond dans la configuration de Huginn.',
  remote_unavailable:
    'Claude est injoignable via Huginn : clé absente du trousseau (huginn.anthropic) ou service Anthropic indisponible.',
  offline:
    'Huginn, le serveur d’inférence local, ne répond pas : vérifiez qu’il est lancé, puis réessayez.',
  timeout: 'Huginn n’a pas répondu à temps, réessayez.',
  stream_interrupted: 'La réponse de Huginn a été interrompue, réessayez.',
  token_missing: 'Jeton Huginn introuvable : créez-le avec « huginn token create itinera ».',
  unauthorized: 'Jeton Huginn refusé : régénérez-le avec « huginn token rotate itinera ».',
  privacy_violation:
    'Huginn refuse d’envoyer le voyage à Claude : l’assistant (trip_assistant) n’est pas autorisé dans sa configuration.',
  overloaded: 'Huginn est occupé, réessayez dans un instant.',
};

export function describeHuginnError(error: unknown): string {
  if (error instanceof HuginnAssistantError) {
    return (
      error.userMessage ?? MESSAGES[error.code] ?? `Assistant indisponible via Huginn (${error.code}).`
    );
  }
  return 'Assistant indisponible via Huginn.';
}

export function huginnProvider(config: HuginnConfig): AssistantProvider {
  return {
    id: 'huginn',
    start: () => new HuginnConversation(config),
    describeError: describeHuginnError,
  };
}

/**
 * Fournisseurs de l'assistant : Huginn seul en mode `huginn` (les fournisseurs directs ne sont
 * même pas construits), sinon les fournisseurs directs, exactement comme avant Huginn.
 */
export function selectAssistants(
  huginn: HuginnConfig | undefined,
  direct: () => AssistantProvider[],
): AssistantProvider[] {
  return huginn ? [huginnProvider(huginn)] : direct();
}
