# Itinera — Plan de réalisation par phases

Source : `Downloads/Specs/gemini-code-*.md` (architecture D) et ses annexes SQL/TS.
Point de départ : Itinera sur `main` (≈ 22 k lignes, Hono, stockage JSON dans `trips/`, routage ORS ou IGN, fonds IGN en ligne).

**Principe : valider les données avant de toucher l'application.** Le risque du projet n'est pas le code mais la qualité des boucles et des scores tirés d'OSM. La phase 0 est un test isolé avec un go / no-go ; tant qu’elle n’est pas concluante, l’application reste telle quelle.

Effort total estimé : **16 à 24 semaines** pour une personne à plein temps (moins avec agents, sauf la phase 0 qui dépend de l'évaluation humaine).

---

## Décisions provisoires (à confirmer, voir § Questions)

| Sujet | Spec d'origine | Choix provisoire | Raison |
| --- | --- | --- | --- |
| Serveur | Fastify | **Garder Hono** | Réécriture sans gain fonctionnel, 1–2 semaines économisées |
| Structure | `apps/` + `packages/` | **Garder `src/` `server/` `shared/`**, ajouter `data-pipeline/` | Le monorepo n'apporte rien tant qu'il n'y a qu'une app |
| Région pilote | non précisée | **Haute-Normandie** (Seine-Maritime + Eure) | Fixtures réelles déjà là (Vallée du Crevon), connue de David pour juger |
| MNT | SRTM / RGE ALTI | **IGN RGE ALTI 5 m** (ouvert), repli Copernicus GLO-30 | Précision et cohérence avec les fonds IGN |
| Fonds de carte | PMTiles local | **IGN en ligne conservé**, PMTiles OSM ajouté pour le hors-ligne | Les fonds IGN restent les meilleurs en ligne |
| Export Obsidian | absent | **Conservé** tel quel (remplace Notion depuis le 20 nov. 2026) | Rien dans la spec d'origine ne le remplace |
| Règles CLAUDE.md | — | **Toutes conservées** (pas de scraping AllTrails, GPX immuables, calculs purs dans `shared/`, une phase = une branche + une PR) | Compatibles avec la spec |

---

## Phase 0 — Test des données (2–3 semaines) · go / no-go

> **Verdict GO (20 novembre 2026) :** tous les benchmarks **B1 à B5 sont OK** — Rouen 207 ·
> Le Havre 31 · Évreux 160 boucles de 5–15 km ; **B2 = 100 % « J'irais » (60/60 avis)** ;
> D+ à −2 % (Voltaire) et −3 % (Crevon) ; construction 46 s / requête max 6 ms ; 0 violation B5
> sur 629 itinéraires (265 relations OSM + 364 boucles générées). Phase 0 validée → feu vert pour V1.

**But :** savoir si OSM + MNT donnent des suggestions de randos que David ferait vraiment.

Livrable : `data-pipeline/` autonome, sans toucher à l'application.

1. Extraction Geofabrik de la région → DuckDB Spatial (`01_ingest_osm.sql`) : sentiers, routes, surfaces, POI.
2. Table `places` (départs, points de vue, patrimoine, villages, eau) avec `dog_access`, `access_status`, attribution.
3. Grille H3 rés. 8 (extension DuckDB `h3`) : `scenic`, `isolation`, `heritage`, `roughness` — formules écrites et documentées, pas de boîte noire.
4. `reference_trails` en deux temps :
   - **a.** relations OSM `route=hiking` (GR, PR, boucles balisées) : simple et fiable ;
   - **b.** boucles générées depuis les départs (5–20 km), seulement si (a) ne couvre pas assez.
5. Distance, D+ (même lissage que `shared/gpx.ts`), durée Naismith/DIN, `paved_ratio`, moyennes de scores.
6. Page de revue : carte des 20 meilleures boucles pour 3 origines, notées par David (« j'irais » / « non, parce que… »).

**Benchmarks** (absents de la spec, définition proposée) :

| # | Mesure | Seuil de go |
| --- | --- | --- |
| B1 | Couverture : boucles de 5–15 km à moins de 45 min de voiture, par origine | ≥ 30 |
| B2 | Pertinence : part des 20 premières jugées « j'irais » par David | ≥ 60 % |
| B3 | Exactitude : distance et D+ comparés aux GPX AllTrails des fixtures | ± 5 % distance, ± 15 % D+ |
| B4 | Performance : construction du catalogue / requête de candidats | < 30 min / < 500 ms |
| B5 | Honnêteté : boucles dont l'accès chien ou le statut est inconnu signalées comme telles | 100 % |

**No-go** si B2 < 40 % après deux itérations sur les formules : on s'arrête là, ou on se limite aux relations OSM balisées.

---

## Phase 1 — Socle utilisateur SQLite (livrée le 20 novembre 2026, branche `feat/v1-sqlite`)

- Stockage JSON (`trips/`, `.library/`, `.activities/`, `settings.json`) migré vers **SQLite** (`better-sqlite3` + Kysely, `trips/itinera.db` en mode WAL, `server/db.ts`).
- Migration unique, atomique et idempotente depuis les fichiers JSON hérités, qui restent intacts sur disque comme sauvegarde (`server/db.test.ts`).
- Coffre GPX immuable (`trips/.gpx-vault/<sha256>.gpx` + table `gpx_vault`), alimenté par la migration et chaque import.
- Le nom **Itinera** (adopté le 20 novembre 2026) est conservé ; l'export Notion a été remplacé par Obsidian.
- **Démo de fin :** toutes les fonctions actuelles marchent sur SQLite ; tests unitaires et e2e verts.

## Phase 2 — Routage local GraphHopper (livrée, branche courante)

- `docker-compose.yml` + `graphhopper/config.yml` + `graphhopper/hike.json` : GraphHopper 10.2 en Docker, PBF région pilote monté depuis `data-pipeline/data/`, MNT SRTM auto-téléchargé. Profils `car` (fastest) et `hike` (custom model : bitume pénalisé, autoroutes exclues, 5 km/h). `npm run graphhopper` pour lancer.
- `server/graphhopper.ts` : client REST (route + isochrone + health), timeouts bornés, `GraphHopperUnavailableError`.
- `server/routing.ts` : chaîne **GraphHopper → ORS (si clé) → IGN → ligne droite** — seul le 1er qui répond est mis en cache. `GRAPHHOPPER_URL` dans `.env` (vide = désactivé).
- `POST /api/isochrone` : `{ origin, timeLimitMin, profile: car|hike, buckets }` → polygones GeoJSON.
- Health : `graphhopper: configured | missing | unreachable`.
- **Démo :** `npm run graphhopper` puis isochrone 45 min autour d'une origine ; trajets d'un voyage recalculés en local (source `graphhopper` dans les legs).

## Phase 3 — Moteur de découverte (livrée le 20 novembre 2026, branche `feat/v3-discovery-engine`)

- `DiscoveryQuerySchema`, `SuggestionResultSchema`, `DiscoveryResponseSchema` et `SuggestionFeedbackSchema` dans `shared/schema.ts`.
- Pipeline **pur et testé** dans `shared/discovery/` (`filter`, `novelty`, `score`, `mmr`, `explain`, `index`) : filtre dur (isochrone ou rayon estimé, chien sans filtrer sur `unknown`, D+, durée, bitume, boucles) → nouveauté déduite de « Mes sorties » et `suggestion_feedback` → score pondéré par l'intention → diversification MMR → explication factuelle et provenance.
- Lecture en cache du catalogue DuckDB (`server/catalog-reader.ts`, repli rayon si isochrone IGN hors ligne), table SQLite `suggestion_feedback` (`server/feedback-store.ts`), routes `POST /api/discover`, `GET /api/discover/feedback`, `POST /api/discover/feedback`.
- **Aucun LLM** dans ce chemin.
- **Démo de fin :** 10 suggestions expliquées et diversifiées pour Rouen depuis `catalog_v0.duckdb` (`server/discover.test.ts`).

## Phase 4 — Escapades, Découvrir et Préparer (livrée le 20 novembre 2026, branche `feat/v4-escapades-ui`)

- Assemblage pur (`shared/escapade.ts`, testé dans `shared/escapade.test.ts`) : origine → approche → ancre (boucle) → étape bonus (< 15 min de détour, piochée dans `places` du catalogue DuckDB) → retour, avec chronologie porte-à-porte déterministe et sérialisation GPX 1.1.
- Stockage SQLite dans la table `escapades` (`server/escapade-store.ts`), routes `GET /api/discover/bonus-stops`, CRUD `/api/escapades` et passerelle `POST /api/escapades/:id/add-to-trip` (copie GPX immuable dans le voyage + bibliothèque + ajout de l'étape bonus en POI).
- Espace **Découvrir & Préparer** (`/decouvrir`, `src/pages/DiscoverPage.tsx`) : carte MapLibre interactive, filtres d'intention et contraintes, bouton « Surprends-moi », avis `liked`/`dismissed`, fiche **Préparer** (chronologie porte-à-porte, étapes bonus < 15 min, variantes, incertitudes, provenance, notes, sauvegarde) et onglet **Mes escapades**.
- Mise en page adaptative : carte collée à droite sur ordinateur, carte en haut et panneaux empilés sur mobile.
- **Démo de fin :** escapade assemblée avec étape bonus, enregistrée dans SQLite et ajoutée à un voyage (`e2e/discover.spec.ts` + `server/escapades.test.ts`).

## Phase 5 — Journal (livrée le 21 novembre 2026, branche `feat/v5-journal`)

- « Mes sorties » devient **Journal** (`/journal`, `/sorties` conservé en alias) : les sorties enregistrées se lient manuellement à une **escapade** enregistrée (propositions automatiques par recouvrement ≥ 70 % via `suggestEscapades`, tableau **Prévu / Réalisé** et tracé d'escapade en pointillé sur la carte).
- Note (1–5 ★) et commentaire par sortie (`PUT /api/activities/:id/journal`), affichés dans la liste et la fiche : les notes faibles (1–2 ★) écartent la boucle en découverte, les coups de cœur (4–5 ★) adoucissent la pénalité de nouveauté, et les sorties liées à une escapade alimentent la comparaison et l'ajustement du rythme (`PaceCard` / `paceComparison`).
- **Démo de fin :** sortie liée à une escapade avec tableau prévu / réalisé, note et commentaire persistés (`e2e/discover.spec.ts` + `server/journal.test.ts` + `shared/journal.test.ts`).

## Phase 6 — Mode terrain hors-ligne (livrée, migrée sur `geodata`)

- Fond partagé `geodata` (`ECO_BASEMAP_DIR`, défaut `~/geodata/basemap`, ADR-0001) validé au démarrage (`server/basemap.ts`), servi en lecture seule avec **HTTP Range** (`GET|HEAD /basemap/:dataVersion/*` + `GET /api/basemap`) et rendu par `@protomaps/basemaps` (`base_world` z0–7 + `base_regional` z0–15).
- **PWA** : `public/manifest.webmanifest` (standalone) + `public/sw.js` (cache-first `/basemap/*`, network-first `/api/*`, stale-while-revalidate app shell, fallback SPA), enregistré en prod dans `main.tsx`.
- **Pack d'escapade en OPFS** : `shared/schema.ts` `OfflinePackSchema`, `src/lib/offline-pack.ts` (save/list/read/delete), bouton « Préparer hors-ligne » dans le panneau escapade.
- Espace **Go** (`/go`, lien dans le header) : `src/pages/GoPage.tsx` + `src/components/OfflineMap.tsx` — carte PMTiles (`pmtiles://` via lib `pmtiles`), trace de l'escapade, position GPS `watchPosition` avec suivi, export GPX un clic, indicateur en ligne/hors-ligne.
- **Démo :** build prod, iPhone / navigateur en mode avion sur `/go`, position suivie sur la boucle.

## Phase 7 — Adaptateur d'intention IA (livrée, branche courante)

- `shared/intent.ts` (pur, testé) : schéma zod `IntentToolResultSchema` (sous-ensemble de `DiscoveryQuery` + `summary`), prompt système, `mergeIntentQuery` (l'origine vient toujours de la requête, jamais du LLM).
- `server/intent.ts` : appel LLM en un coup (Mistral / Anthropic / OpenAI) avec l'outil `build_discovery_query`, validation zod de la réponse.
- Route `POST /api/discover/intent` dans `server/app.ts` : traduit la phrase, fusionne avec les filtres courants, lance le pipeline de découverte existant, renvoie `{ summary, query, suggestions… }`.
- UI : champ « Décris ta sortie idéale » dans `/decouvrir` (`DiscoverPage.tsx`), les filtres se synchronisent avec la query interprétée, le résumé s'affiche.
- **Mistral** ajouté comme 3ᵉ fournisseur de l'assistant (`server/assistant-mistral.ts`, `MISTRAL_API_KEY` + `MISTRAL_MODEL` dans `.env`), sélectionnable dans les Réglages.
- Interdits : coordonnées, routes, durées, règles d'accès générées par le LLM — il ne remplit que des champs numériques/booléens dans des plages bornées, validés par zod.

---

## Jalons

| # | Jalon | Durée | Démo de fin |
| --- | --- | --- | --- |
| V0 | Test des données | 2–3 sem ✅ livré | B1–B5 mesurés, décision go / no-go |
| V1 | SQLite | 2–3 sem ✅ livré | Tout Itinera marche sur SQLite |
| V2 | GraphHopper | 1–2 sem ✅ livré | Isochrone 45 min, trajets en local |
| V3 | Découverte | 2–3 sem ✅ livré | 10 suggestions expliquées pour une origine |
| V4 | Escapades + UI | 3–4 sem ✅ livré | Escapade assemblée, enregistrée, ajoutée à un voyage |
| V5 | Journal | 1 sem ✅ livré | Sortie liée à une escapade, prévu / réalisé |
| V6 | Hors-ligne | 2–3 sem ✅ livré | Escapade suivie en mode avion |
| V7 | Intention IA | < 1 sem ✅ livré | Phrase → requête → suggestions |

Chaque jalon : une branche, une PR, lint + typecheck + tests verts, README à jour. V2 et V3 peuvent avancer en parallèle une fois V0 validé.

---

## Questions à trancher par David

1. **Région pilote** : Haute-Normandie, ou une autre ?
2. **Hono ou Fastify** : garder Hono (provisoire) ?
3. **Monorepo** `apps/` + `packages/` maintenant, ou plus tard s'il y a une seconde app ?
4. **Voyages et escapades** : Les escapades visent la sortie d’une journée ; les voyages planifient des road trips de plusieurs jours. Les deux coexistent-ils (provisoire : oui, une escapade peut entrer dans un voyage) ?
5. **Tellus** (`tellus_specifications_…md`, données immobilières et territoriales normandes) : projet séparé, ou à fusionner ? Il partage SQLite + DuckDB.
6. **Hors France** : GraphHopper et OSM marchent partout, mais l'IGN (fonds, géocodage, MNT) non. La France suffit-elle ?
7. **Benchmarks** : les seuils B1–B5 proposés ci-dessus conviennent-ils ?
