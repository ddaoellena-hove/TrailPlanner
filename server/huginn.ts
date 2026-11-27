import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  HuginnLlmResponseSchema,
  huginnErrorCode,
  type HuginnLlmRequest,
  type HuginnLlmResponse,
} from '../shared/huginn';

/**
 * Transport vers Huginn, le serveur d'inférence local de la suite (spec Huginn §7-§9).
 *
 * `fetch` brut plutôt que `@suite/huginn-client` : le client exporte ses sources `.ts`
 * avec des imports en `.ts` et ne passe pas le `tsc` d'Itinera (`allowImportingTsExtensions`
 * absent, `noUncheckedIndexedAccess`). Le contrat lu est dans `shared/huginn.ts`.
 *
 * Aucun contenu (prompt, réponse, message d'erreur) n'est journalisé : seulement des codes.
 */

const DEFAULT_URL = 'http://127.0.0.1:8800';
const APP_ID = 'itinera';
/** Un chargement à froid de Qwen3-8B peut prendre quelques secondes de plus qu'un appel distant. */
const DEFAULT_TIMEOUT_MS = 30_000;

export type HuginnConfig = {
  baseUrl: string;
  /** Jeton client lu à chaque appel : Huginn peut être installé après le démarrage d'Itinera. */
  tokenFile: string;
  timeoutMs?: number;
};

/**
 * `HUGINN_MODE=huginn` active Huginn ; toute autre valeur (ou absence) = `inprocess`,
 * le comportement d'avant Huginn (spec Huginn §9, étape 1).
 */
export function resolveHuginnConfig(
  vars: Record<string, string | undefined>,
  homeDir: string = os.homedir(),
): HuginnConfig | undefined {
  if (vars.HUGINN_MODE !== 'huginn') return undefined;
  const huginnHome = vars.HUGINN_HOME || path.join(homeDir, 'Huginn');
  return {
    baseUrl: (vars.HUGINN_URL || DEFAULT_URL).replace(/\/+$/, ''),
    tokenFile: path.join(huginnHome, 'config', 'client-tokens', APP_ID),
  };
}

export type HuginnCallResult =
  | { ok: true; response: HuginnLlmResponse }
  /** `code` : identifiant court sûr à journaliser (`offline`, `timeout`, `http_503_overloaded`…). */
  | { ok: false; code: string };

/** Jeton client Huginn, ou undefined s'il manque (fichier absent ou vide). */
export async function readHuginnToken(tokenFile: string): Promise<string | undefined> {
  try {
    const token = (await readFile(tokenFile, 'utf8')).trim();
    return token || undefined;
  } catch {
    return undefined;
  }
}

export function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

/** `POST /v1/llm`. Ne lève jamais : un échec renvoie un code, à charge de l'appelant de se replier. */
export async function callHuginnLlm(
  config: HuginnConfig,
  request: HuginnLlmRequest,
): Promise<HuginnCallResult> {
  const token = await readHuginnToken(config.tokenFile);
  if (!token) return { ok: false, code: 'token_missing' };
  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/v1/llm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch (error) {
    // Connexion refusée ou délai dépassé : Huginn arrêté ou en redémarrage.
    return { ok: false, code: isTimeout(error) ? 'timeout' : 'offline' };
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch (error) {
    return { ok: false, code: isTimeout(error) ? 'timeout' : `http_${response.status}_unreadable` };
  }
  if (!response.ok) {
    return { ok: false, code: `http_${response.status}_${huginnErrorCode(data)}` };
  }
  const parsed = HuginnLlmResponseSchema.safeParse(data);
  return parsed.success ? { ok: true, response: parsed.data } : { ok: false, code: 'invalid_response' };
}
