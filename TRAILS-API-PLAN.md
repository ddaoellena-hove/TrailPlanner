# Trails API Integration Plan — Itinera

> Status: **phases 1 & 2 implemented** (2026-11-23, branch `feat/v5-journal`) · phases 3 & 4 proposed
> Branch: `feat/v5-journal` · Scope: bring external hiking-trail sources into the `/decouvrir`
> discovery engine, in four sequential phases. The discovery pipeline (`shared/discovery/`) stays unchanged.

## Implementation status

| Phase | Status | Delivered |
|---|---|---|
| 1 — OSM France-wide + live Overpass | ✅ | Multi-region Geofabrik config (`ITINERA_REGIONS`, default = France PBF, auto-download); `server/osm-live.ts` (Overpass `route hiking` live, 7-day disk cache); `CompositeCatalogSource`; `shared/discovery/dedupe.ts` (Hausdorff < 150 m + ±20 % length, priority official > Geotrek > OSM local > live > paid); `zoneAround()` bbox passed to `POST /api/discover`; **old generated loops (`generated_loop`, ex-step 4b, `shared/loop-generator.ts`) removed** |
| 2 — Geotrek API v2 | ✅ | `server/geotrek.ts` (paginated `/api/v2/trek/?bbox=` — **trailing slash obligatoire**, sinon 301 lente ; timeout 30 s/page car l'API admin est lente sur les grosses bbox, cache disque 6 h même vide, max 5 pages), `server/geotrek-instances.ts` (Écrins / Pilat / Haut-Jura + `GEOTREK_INSTANCES` env), pure mapping `shared/geotrek.ts` (**`difficulty` = id numérique sur l'API admin `geotrek-admin.*`, objet `{id,label}` sur l'API rando**), `GeotrekCatalogSource`, `provenance.sourceName` + source chips in UI. Vérifié 2026-11-24 : Écrins → 13 suggestions `geotrek` dans le top 30 (Vallon de la Buffe, Tour du Plateau d'Emparis…) |
| 3 — PDIPR (officiel) | ✅ | `server/pdipr.ts` (data.gouv.fr API `?q=PDIPR`, filtre par `spatial` vs bbox, ressources GeoJSON, cache 30 j), pure mapping `shared/pdipr.ts` (LineString + MultiLineString, `official: true`, `sourceType: 'pdipr'`), `PdiprCatalogSource`, "Officiel" badge in UI. **IGNrando' dropped**: ignrando.fr closed 2025-11-20 (app became WeTrek); `ignrando` sourceType kept in the schema for compatibility but unused |
| 4 — Outdooractive (paid) | ⬜ proposed | — |

Health (2026-11-24): lint ✅ · typecheck ✅ · **448 unit tests** ✅ (38 files) · e2e ✅ 8/8.

### Live verification (2026-11-24, dev server 5174)

- `/api/discover` Écrins (44.9, 6.3, 60 min, 2–40 km, `loopsOnly:false`) : **13 geotrek + 17 osm_relation** dans le top 30, ~5,5 s par requête (cache chaud). 1re requête d'une zone froide : lente (pages Geotrek jusqu'à 30 s), puis cache 6 h.
- `/api/discover` Caen : top 30 = **100 % `pdipr` officiel** (Calvados publié sur data.gouv.fr), 1655 matchings.
- `/api/discover` Rouen : uniquement `osm_relation` — normal : aucun portail Geotrek à proximité (Écrins/Pilat/Haut-Jura), PDIPR de Seine-Maritime (76) non publié, et Overpass est injoignable depuis ce sandbox (502 « at capacity » ; fonctionne depuis le réseau de David, cache négatif 15 min ici).

### Catalog build status (2026-11-24): ✅ **DONE — `france-2026-11-24`**

`npm run catalog:build` (France-wide PBF, 4.8 GB, auto-downloaded):

- Step 01 (OSM ingest, multi-PBF `UNION ALL BY NAME`): ✅ 563 s
- Step 02 (H3 grid + 5.5 M IGN elevation samples): ✅ 8874 s (network retries after an ECONNRESET)
- Step 03 (trail relations + elevations): ✅ 880 s on restart — processed in batches of 500 relations
  (avoids the Node 4 GB heap OOM), elevation requests batched globally with 6 parallel calls,
  sampled every 50 m, capped at 30 km per trail; ndjson files appended per batch (a single
  `join()` exceeded Node's max string length)
- Final catalog **`catalog_v0.duckdb` = 132 MB** (compacted by copying the 3 runtime tables into a
  fresh file — DuckDB does not shrink the file after `DROP`): **46 332 trails**, 420 460 places,
  786 860 H3 cells, snapshot `france-2026-11-24`. Lint ✅ typecheck ✅ 442 tests ✅.

## 1. Why

Itinera's discovery engine (`POST /api/discover`) currently only reads a local DuckDB
catalog built from a single OSM extract (Haute-Normandie pilot region, see
`data-pipeline/README.md`). To cover **all of France and Europe** with real, named,
officially described trails (GPX included), we need external sources.

Constraints (from `CLAUDE.md` / `SPEC.md`):

- No scraping of AllTrails or any site's internal API — GPX import by hand only.
- All mapping logic must be **pure functions in `shared/`**, unit-tested, no `any`, zod schemas.
- API keys never leave the server; server listens on 127.0.0.1 only.
- External calls always have a timeout + graceful fallback: a failing source must never
  break `/api/discover`.
- Atomic disk writes; disk cache for every external API.
- Lint + typecheck + unit tests green before each commit; one branch per phase.

## 2. Target architecture

All sources produce `CatalogTrail` objects (`shared/discovery/types.ts`) and feed the
**same** pipeline: hard filter → novelty → intent score → MMR diversification → explanation.

```
POST /api/discover
      │
      ▼
┌────────────────────────────────────────────────┐
│       CompositeCatalogSource (new)             │
│   merge + dedupe + source priority             │
├─────────────┬──────────────┬───────────────────┤
│ DuckDB OSM  │ Geotrek v2   │ Overpass live     │  ← Phase 1 + 2
│ (local)     │ (instances)  │ (bbox query)      │
├─────────────┴──────────────┼───────────────────┤
│ PDIPR data.gouv │ IGNrando' │ Outdooractive    │  ← Phase 3 + 4
│ (official FR)   │ (Cirkwi)   │ (world, paid)    │
└─────────────────────────────┴───────────────────┘
```

### Type extension

`CatalogTrail.sourceType` becomes:

```ts
'osm_relation' | 'generated_loop' | 'osm_live'
| 'geotrek' | 'pdipr' | 'ignrando' | 'outdooractive'
```

Plus two new optional fields on `SuggestionResult`:

```ts
official?: boolean;          // PDIPR / IGNrando' / official Geotrek
provenance.sourceName: string; // e.g. "Geotrek — Parc national des Écrins"
```

### Deduplication rule (shared/discovery/dedupe.ts)

Two trails are the **same** trail if Hausdorff distance < 150 m **and** distance within ±20 %.
Priority order when merging: `pdipr` / `ignrando` (official) > `geotrek` > `osm_relation` (local) > `osm_live` > `outdooractive` (paid, last).

## 3. Phase 1 — OSM: France-wide catalog + live Overpass

**Goal**: replace the single-region (Haute-Normandie) DuckDB catalog with a **France-wide**
OSM catalog, and add a **live Overpass** fallback for areas outside the local catalog
(this also prepares Europe coverage).

| # | Step | Files | Detail |
|---|------|-------|--------|
| 1.1 | Multi-region Geofabrik | `data-pipeline/config.ts`, `data-pipeline/build.ts`, `data-pipeline/01_ingest_osm.sql` | Replace the single `REGION` with a list of PBF extracts (French regions, or one France PBF ~1.5 GB). Ingest several PBFs into DuckDB. |
| 1.2 | Live Overpass client | `server/osm-live.ts` *(new)* | Query `nwr["route"~"^(hiking|foot|walking)$"](bbox)` around the query origin. Disk cache, 7-day TTL (same pattern as `server/poi.ts`). Convert Overpass relations to `CatalogTrail` with `sourceType: 'osm_live'`. |
| 1.3 | Composite source | `server/catalog-reader.ts` | `CompositeCatalogSource implements CatalogSource`: merges DuckDB local + live Overpass. Priority: local > live. |
| 1.4 | Dedup module | `shared/discovery/dedupe.ts` *(new)* + `dedupe.test.ts` | Pure Hausdorff-based dedup, unit-tested with fixtures. |
| 1.5 | Explain update | `shared/discovery/explain.ts` | Explanation text adapted per `sourceType` (e.g. "signed footpath in OpenStreetMap" vs "live OSM query"). |

**Validation**: `npm run catalog:build` produces a France-wide catalog; `/api/discover`
returns suggestions in Rouen, Marseille and Strasbourg; `npm run lint && npm run typecheck && npm run test` all green.

## 4. Phase 2 — Geotrek API v2 (rich France data)

**Goal**: plug in the ~100 Geotrek-rando portals (national parks, regional parks,
departments) — native GPX, descriptions, POIs, official difficulty.

| # | Step | Files | Detail |
|---|------|-------|--------|
| 2.1 | Geotrek HTTP client | `server/geotrek.ts` *(new)* | `GET /api/v2/trek?bbox=…`, `/api/v2/poi`, GPX via geometry. Timeout 8 s, retry with backoff, disk cache 24 h per instance+bbox. |
| 2.2 | Instance registry | `server/geotrek-instances.ts` *(new)* | Known instance URLs (Écrins, Haut-Jura, Pilat, PNRs…), extensible via `settings.json`. |
| 2.3 | Pure mapping | `shared/geotrek.ts` *(new)* + `shared/geotrek.test.ts` | Geotrek JSON → `CatalogTrail`: distance, elevation gain, duration, difficulty, dogs, coordinates parsed through the existing `shared/gpx.ts` so stats stay consistent. |
| 2.4 | Source + integration | `GeotrekCatalogSource implements CatalogSource` in `server/catalog-reader.ts` | Aggregates treks from instances covering the query bbox; merged in `CompositeCatalogSource` with dedup. |
| 2.5 | Provenance | `shared/schema.ts`, `shared/discovery/explain.ts` | `provenance.sourceName = "Geotrek — Parc national des Écrins"`; surfaced in the UI suggestion card. |

**Validation**: `/api/discover` around Les Écrins returns named treks with description
and Geotrek geometry, provenance shown in the UI.

## 5. Phase 3 — PDIPR (data.gouv.fr) + IGNrando' (official France)

**Goal**: official marked trails with an "official" badge.

| # | Step | Files | Detail |
|---|------|-------|--------|
| 3.1 | PDIPR fetcher | `server/pdipr.ts` *(new)* | Downloads GeoJSON datasets of the 24 departments that publish their PDIPR on data.gouv.fr (list hardcoded, verified). Cache 30 days. Maps to `CatalogTrail` with `sourceType: 'pdipr'`, `official: true`. |
| 3.2 | IGNrando' / Cirkwi flux | `server/ignrando.ts` *(new)* | Parses the IGN Cirkwi feed (XML/JSON) of hiking routes → `CatalogTrail` with `sourceType: 'ignrando'`, `official: true`. |
| 3.3 | Official badge in UI | `shared/schema.ts` (`official`, `officialSource`), `src/components/SuggestionCard.tsx` | "Official route" badge on the suggestion card. |
| 3.4 | Integration + dedup | `CompositeCatalogSource` | Official sources get **higher priority** than OSM/Geotrek in dedup (official > community). |

**Validation**: a PDIPR trail from Côtes-d'Armor shows up with an "official PDIPR" badge
and is not duplicated with its OSM twin.

## 6. Phase 4 — Outdooractive Data API (world, paid)

**Goal**: Europe/world coverage where OSM/Geotrek are sparse. **Disabled by default**,
enabled only when keys are set.

| # | Step | Files | Detail |
|---|------|-------|--------|
| 4.1 | Env keys | `server/env.ts`, `.env.example` | `OUTDOORACTIVE_API_KEY` + `OUTDOORACTIVE_PROJECT_KEY`. No keys → source silently disabled (same pattern as `ORS_API_KEY`). |
| 4.2 | API client | `server/outdooractive.ts` *(new)* | Data API v1: `/rest/tours?bbox=…&key=…&project=…`, GPX via `download.tour.gpx?i=…`. 24 h cache. **Request counter** (log + settings) to monitor cost. |
| 4.3 | Pure mapping | `shared/outdooractive.ts` *(new)* + test | Outdooractive JSON → `CatalogTrail`: difficulty, D+, duration, dogs, coordinates. |
| 4.4 | Source + integration | `OutdooractiveCatalogSource`, `CompositeCatalogSource` | Lowest priority (paid), deduped against everything else. |
| 4.5 | Settings UI | `src/components/SettingsDialog.tsx` | "Outdooractive key" field + usage indicator. |

**Validation**: with a test key, `/api/discover` in Spain returns Outdooractive tours with
GPX; without a key, zero external calls are made.

## 7. Source comparison (research, 2026-11-23)

| Source | Coverage | Access | GPX | Cost | Verdict for Itinera |
|---|---|---|---|---|---|
| **OpenStreetMap / Overpass + Geofabrik** | World | `overpass-api.de`, Geofabrik PBF extracts, ODbL | via relations `route=hiking` | Free | ⭐⭐⭐ Universal free base — already the backbone of `data-pipeline` |
| **Geotrek API v2** | ~100 FR portals (parks, departments) | Public REST per instance (`/api/v2/trek`) | ✅ native | Free, open licence | ⭐⭐⭐ Richest French source |
| **IGN Géoplateforme / IGNrando'** | France | API key, Cirkwi flux | ✅ | Free w/ key | ⭐⭐ Already used for routing |
| **data.gouv.fr PDIPR** | 24 of 101 departments | Open datasets | ✅ | Free | ⭐⭐⭐ Official French trails, partial coverage |
| **Apidae** | France tourism SIT | Pro account | ✅ | Contract | ⭐⭐ Redundant with Geotrek |
| **Outdooractive Data API** | World | API key + project key | ✅ `download.tour.gpx` | 💶 Commercial licence | ⭐⭐⭐ Only paid world-wide source with GPX |
| **EuroVelo** | 17 long-distance cycle routes EU | Official GPX, ODbL | ✅ | Free | ⭐⭐ Bike, not hiking — useful for the road-trip part |
| **E-paths (ERA)** | 12 European long-distance trails E1–E12 | `era-ewv-ferp.org`, data.europa.eu | ✅ | Free | ⭐⭐ Backed by OSM data |
| **opendata.swiss** | Switzerland | Federal portal | partial | Free | ⭐⭐ CH only |
| **Suricate** | France | API | ❌ | Free | ⭐ Trail condition reports, not routes — complementary |
| **Komoot** | World | ❌ **no public API** (confirmed 2026) | — | — | ❌ Excluded |
| **Wikiloc** | World | API restricted to own profile | ✅ own | Free | ❌ No queryable global base |
| **AllTrails** | World | ❌ no public API, scraping forbidden | — | — | ❌ Out of scope (manual GPX import only) |
| **TrailAPI / Hiking Project (RapidAPI)** | Mostly US | RapidAPI | ✅ | 💶 freemium | ⭐ Poor FR/EU coverage |

## 8. Delivery order & dependencies

```
Phase 1 (OSM France + live Overpass)  →  foundation everything builds on
Phase 2 (Geotrek v2)                    →  rich French data with GPX
Phase 3 (PDIPR + IGNrando')            →  official badge
Phase 4 (Outdooractive)                →  Europe/world, optional paid
```

Each phase is independently deliverable — we can stop after Phase 2 if the
Outdooractive budget is not justified.

## 9. Open questions for David

- [ ] **OQ1** · France-wide PBF (~1.5 GB, ~30 min build) vs. per-region PBFs downloaded on demand?
- [ ] **OQ2** · Which Geotrek instances to prioritize? (Écrins, Haut-Jura, Pilat first?)
- [ ] **OQ3** · Outdooractive: budget for a commercial API key, or skip Phase 4?
- [ ] **OQ4** · Should official (PDIPR/IGN) trails outrank community ones in the ranking score itself, or only in dedup priority?
