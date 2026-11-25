import type { AssistantProviderId, Health } from '../shared/schema';
import { checkObsidianVault } from './obsidian';
import type { GraphHopperClient } from './graphhopper';

const ORS_CHECK_URL =
  'https://api.openrouteservice.org/v2/directions/driving-car?start=6.08,44.56&end=6.09,44.57';

/** Une panne réseau ne dit rien de la clé : seul un refus explicite la rend invalide. */
async function checkOrs(apiKey: string | undefined): Promise<Health['ors']> {
  if (!apiKey) return 'missing';
  try {
    const response = await fetch(ORS_CHECK_URL, {
      headers: { authorization: apiKey },
      signal: AbortSignal.timeout(5000),
    });
    return response.status === 401 || response.status === 403 ? 'invalid' : 'configured';
  } catch {
    return 'configured';
  }
}

/** V2 — GraphHopper local : 'missing' si pas d'URL, 'unreachable' si le serveur ne répond pas. */
async function checkGraphHopper(
  client: GraphHopperClient | undefined,
): Promise<NonNullable<Health['graphhopper']>> {
  if (!client) return 'missing';
  return (await client.isAvailable()) ? 'configured' : 'unreachable';
}

export async function checkKeys(
  orsApiKey: string | undefined,
  obsidianVaultDir: string | undefined,
  assistantProviders: AssistantProviderId[] = [],
  graphhopper?: GraphHopperClient,
): Promise<Health> {
  const [ors, obsidian, gh] = await Promise.all([
    checkOrs(orsApiKey),
    checkObsidianVault(obsidianVaultDir),
    checkGraphHopper(graphhopper),
  ]);
  return {
    ors,
    obsidian,
    assistant: assistantProviders.length > 0 ? 'configured' : 'missing',
    assistantProviders,
    graphhopper: gh,
  };
}
