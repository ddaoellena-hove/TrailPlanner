import { z } from 'zod';
import type { LegEnds } from '../shared/itinerary';
import type {
  DriveLeg,
  IsochroneRequest,
  IsochroneResponse,
  LatLng,
} from '../shared/schema';

/**
 * V2 — Client GraphHopper local (Docker, API REST sur GRAPHHOPPER_URL).
 *
 * Profils : `car` (voiture) et `hike` (rando : foot + pondération relief/revêtement,
 * voir graphhopper/config.yml). Toutes les requêtes sont bornées en temps ;
 * en cas d'indisponibilité, l'appelant retombe sur ORS → IGN → ligne droite.
 */

const ROUTE_TIMEOUT_MS = 10_000;
const ISOCHRONE_TIMEOUT_MS = 20_000;

/** Profil GraphHopper interne pour une étape de voyage (toujours en voiture). */
export const GH_PROFILE_CAR = 'car';
/** Profil rando pour les isochrones « à pied depuis le parking ». */
export const GH_PROFILE_HIKE = 'hike';

const GhRouteResponseSchema = z.object({
  paths: z
    .array(
      z.object({
        distance: z.number(), // mètres
        time: z.number(), // millisecondes
        points: z.object({
          coordinates: z.array(z.tuple([z.number(), z.number()])), // [lng, lat]
        }),
      }),
    )
    .min(1),
});

const GhIsochroneResponseSchema = z.object({
  polygons: z.array(
    z.object({
      geometry: z.object({
        type: z.literal('Polygon'),
        /** GeoJSON Polygon : array de rings, chaque ring = array de positions [lng, lat]. */
        coordinates: z.array(z.array(z.tuple([z.number(), z.number()]))),
      }),
      properties: z.object({
        bucket: z.number().int().nonnegative(),
      }),
    }),
  ),
});

export class GraphHopperUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GraphHopperUnavailableError';
  }
}

/** Client GraphHopper local. Toutes les méthodes lèvent GraphHopperUnavailableError si le serveur ne répond pas. */
export class GraphHopperClient {
  constructor(private readonly baseUrl: string) {}

  /** true si le serveur GraphHopper répond (GET /info ou /health). */
  async isAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/info`, {
        signal: AbortSignal.timeout(3000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  /** Calcule un trajet voiture entre deux points via GraphHopper. */
  async route({ from, to }: LegEnds): Promise<DriveLeg> {
    const response = await fetch(`${this.baseUrl}/route`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        points: [
          [from.lng, from.lat],
          [to.lng, to.lat],
        ],
        profile: GH_PROFILE_CAR,
        locale: 'fr',
        points_encoded: false,
        elevation: false,
        instructions: false,
      }),
      signal: AbortSignal.timeout(ROUTE_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new GraphHopperUnavailableError(`GraphHopper /route : ${response.status}`);
    }
    const data = GhRouteResponseSchema.parse(await response.json());
    const path = data.paths[0]!;
    return {
      from,
      to,
      distanceKm: path.distance / 1000,
      durationMin: path.time / 60_000,
      geometry: {
        type: 'LineString',
        coordinates: path.points.coordinates,
      },
      source: 'graphhopper',
    };
  }

  /** Isochrone autour d'un point : jusqu'où peut-on aller en `timeLimitMin` minutes. */
  async isochrone(request: IsochroneRequest): Promise<IsochroneResponse> {
    const profile = request.profile === 'hike' ? GH_PROFILE_HIKE : GH_PROFILE_CAR;
    const response = await fetch(`${this.baseUrl}/isochrone`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        point: [request.origin.lng, request.origin.lat],
        time_limit: request.timeLimitMin * 60, // secondes
        profile,
        buckets: request.buckets,
        points_encoded: false,
      }),
      signal: AbortSignal.timeout(ISOCHRONE_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new GraphHopperUnavailableError(`GraphHopper /isochrone : ${response.status}`);
    }
    const data = GhIsochroneResponseSchema.parse(await response.json());
    return {
      source: 'graphhopper',
      profile: request.profile,
      timeLimitMin: request.timeLimitMin,
      polygons: data.polygons.map((polygon) => ({
        type: 'Polygon' as const,
        coordinates: polygon.geometry.coordinates,
        bucket: polygon.properties.bucket,
      })),
    };
  }
}

/** Construit un client GraphHopper si l'URL est configurée, sinon undefined. */
export function graphhopperFromUrl(url: string | undefined): GraphHopperClient | undefined {
  return url ? new GraphHopperClient(url.replace(/\/$/, '')) : undefined;
}

/** Type utilitaire pour les tests. */
export type { LatLng };
