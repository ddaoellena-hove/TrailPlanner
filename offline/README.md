# Mode hors-ligne — Itinera V6

## Prérequis

```bash
npm run offline:fetch        # télécharge offline/tiles.pmtiles (PMTiles France, ~400 Mo)
npm run build                # build de production (le service worker n'est enregistré qu'en prod)
```

Servir le build (le service worker exige HTTPS ou localhost) :

```bash
npx serve dist               # ou tout autre serveur statique + proxy /api vers 5174
```

## Architecture

| Couche | Rôle |
|---|---|
| `offline/tiles.pmtiles` | Fond vectoriel Protomaps (France), servi par l'API Hono avec **HTTP Range** (`GET /offline/tiles.pmtiles`, `server/offline.ts`) |
| `public/sw.js` | Service worker : cache-first pour le PMTiles, network-first pour `/api/*`, stale-while-revalidate pour l'app shell, fallback SPA hors-ligne |
| `public/manifest.webmanifest` | PWA installable (standalone) |
| `src/lib/offline-pack.ts` | Packs d'escapade dans l'**OPFS** (`navigator.storage.getDirectory()`) : GPX + suggestion + origine, persistés hors-ligne |
| `src/pages/GoPage.tsx` + `src/components/OfflineMap.tsx` | Espace **Go** (`/go`) : carte PMTiles (`pmtiles://` via la lib `pmtiles`), trace, position GPS (`watchPosition`), export GPX |

## Utilisation

1. Depuis une escapade (onglet Découvrir → Préparer), cliquez **« Préparer hors-ligne »** : le GPX est écrit dans l'OPFS.
2. Ouvrez **Go** dans le header : la carte PMTiles fonctionne sans réseau, la position GPS est suivie en direct.
3. Coupez le réseau (mode avion) : l'app reste utilisable, les données lues restent en cache.

## Changer de région

```bash
npm run offline:fetch -- --url https://.../ma-region.pmtiles
```
