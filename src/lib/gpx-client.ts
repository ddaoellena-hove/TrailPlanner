import type { TrackPoint } from '../../shared/gpx';

/**
 * Extrait les points de trace `<trkpt lat="..." lon="..."><ele>...</ele></trkpt>`
 * d'un fichier GPX côté navigateur via `DOMParser`.
 * Retourne `[]` si le contenu est vide ou mal formé.
 */
export function parseGpxTrackPoints(gpxXml: string): TrackPoint[] {
  if (!gpxXml.trim()) return [];
  try {
    const doc = new DOMParser().parseFromString(gpxXml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) {
      return [];
    }

    const trkpts = doc.getElementsByTagName('trkpt');
    const points: TrackPoint[] = [];

    for (const node of Array.from(trkpts)) {
      const latAttr = node.getAttribute('lat');
      const lonAttr = node.getAttribute('lon');
      if (latAttr === null || lonAttr === null || !latAttr.trim() || !lonAttr.trim()) {
        continue;
      }
      const lat = Number(latAttr);
      const lng = Number(lonAttr);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        continue;
      }

      const eleRaw = node.getElementsByTagName('ele')[0]?.textContent?.trim();
      const eleNum = eleRaw ? Number(eleRaw) : Number.NaN;
      const altM = Number.isFinite(eleNum) ? eleNum : null;

      points.push({ lat, lng, altM });
    }

    return points;
  } catch {
    return [];
  }
}
