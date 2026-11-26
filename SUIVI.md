# SUIVI — Itinera

> État au **21 novembre 2026**, branche `feat/v5-journal`.
> Sources : `SPEC.md` (§11 jalons, §12 questions), `PLAN.md`, `ALLTRAILS-AUDIT.md`, historique git, et vérification du code.
> Santé du dépôt au moment de la rédaction : **lint ✅ · typecheck ✅ · tests ✅ (34 fichiers, 431 tests)** ; e2e non relancés.

Légende : `[x]` fait · `[ ]` à faire ; dans le tableau d'ensemble, ✅ fait · 🟡 en cours / partiel · ⬜ à faire. Les décisions attendues de David sont des cases à cocher une fois tranchées.

---

## 1. Vue d'ensemble

| Chantier | Statut | Branche / PR |
| --- | --- | --- |
| Socle road trip (M0 → M5) | ✅ | `main` (commit `c7d3a34` + évolutions) |
| Intégration AllTrails, phases 1 → 5 | ✅ | PR #1 à #8, `feat/activities-lifeos-export` |
| Remplacement Notion → Obsidian | ✅ | `feat/activities-lifeos-export` |
| Renommage en Itinera | ✅ | `rename-itinera` |
| Itinera V0 — Test des données (verdict GO) | ✅ | `feat/v0-data-pipeline` |
| Itinera V1 — SQLite + coffre GPX | ✅ | `feat/v1-sqlite` |
| Itinera V2 — Routage local GraphHopper | ✅ livré | `main` (branche courante) |
| Itinera V3 — Moteur de découverte | ✅ | `feat/v3-discovery-engine` |
| Itinera V4 — Escapades, Découvrir & Préparer | ✅ | `feat/v4-escapades-ui` |
| Itinera V5 — Journal | 🟡 livré, **non fusionné dans `main`** | `feat/v5-journal` |
| Itinera V6 — Mode terrain hors-ligne | ✅ livré | `main` (branche courante) |
| Itinera V7 — Adaptateur d'intention IA | ✅ livré | `main` (branche courante) |

---

## 2. Tâches faites

### 2.1 Socle road trip (SPEC §11)
- [x] **M0 Socle** : Vite + React + shadcn + Tailwind, Hono sur 127.0.0.1, zod partagé, `npm run dev`, CRUD voyage, E1/E2, duplication et corbeille.
- [x] **M1 GPX & carte** : import GPX, stats avec lissage D+, carte IGN / OSM, bibliothèque, fiche rando, profil synchronisé (12 ms médiane, 27 ms max, US2).
- [x] **M2 Planning** : jours générés depuis les dates, étapes, dnd-kit, totaux, DIN 33466, réglages, annuler/rétablir.
- [x] **M3 Routage** : ORS si clé, sinon IGN Géoplateforme, repli ligne droite (A7), cache, géocodage IGN.
- [x] **M4 Logistique & alertes** : lieux, nuits, politique chiens, alertes A1 → A10, panneau alertes, actions A5.
- [x] **M5 Export** : Obsidian (carnet dans `Projects/<Projet>/`, séances dans `Sport/`), testé unitairement et en e2e sur vault temporaire.

### 2.2 Évolutions hors spec initiale (demandées par David)
- [x] Recharge VE : bornes IRVE + Open Charge Map (Electra), réseaux et bornes favoris, ajout par lien Google Maps.
- [x] Autonomie VE et alerte A10.
- [x] Météo Open-Meteo par jour, POI Overpass (eau, refuges, campings, parkings).
- [x] Assistant de voyage (Anthropic, OpenAI en option) avec opérations limitées et annulables.
- [x] Couches de carte IGN superposables, logo, favicon, légende.
- [x] Bibliothèque de randos globale (`/randos`), réutilisation dans les voyages.
- [x] Budget (péages, recharge saisis à la main), départ / arrivée du voyage.

### 2.3 Intégration AllTrails (`ALLTRAILS-AUDIT.md`)
- [x] Phase 1 : audit, décisions D1–D8 validées.
- [x] Phase 2 : pipeline d'import des sorties enregistrées, doublons, limite 10 Mo, durcissement XML (PR #1, #2).
- [x] Phase 3 : page « Mes sorties » (PR #3).
- [x] Synchronisation par dossier surveillé + panneau (PR #4, #5, #6).
- [x] Phase 4 : lien sortie ↔ rando prévue, tableau Prévu / Réalisé (PR #8).
- [x] Phase 5 : contrat JSON v1 + export Obsidian `Sport/`.
- [x] Fixtures réelles : Voltaire, Vallée du Crevon (PR #7).

### 2.4 Plan Itinera (`PLAN.md`)
- [x] **V0** : `data-pipeline/` DuckDB, scores H3, boucles OSM ; B1–B5 tous OK, B2 = 60/60. Verdict GO.
- [x] **V1** : migration vers SQLite (`trips/itinera.db`, WAL), migration idempotente, coffre GPX par SHA-256.
- [x] **V3** : `shared/discovery/` pur (filtre, nouveauté, score, MMR, explications), `POST /api/discover`, avis.
- [x] **V4** : `shared/escapade.ts`, table `escapades`, espace `/decouvrir`, passerelle vers un voyage.
- [x] **V5** : Journal (`/journal`), lien sortie ↔ escapade, notes 1–5 ★ et commentaires, effet sur la découverte et le rythme.
- [x] **V7** : `shared/intent.ts` (phrase → `DiscoveryQuery` zod, pur et testé), route `POST /api/discover/intent`, champ « Décris ta sortie idéale » dans `/decouvrir`, fournisseur **Mistral** (`MISTRAL_API_KEY`/`MISTRAL_MODEL`) branché comme 3ᵉ fournisseur de l'assistant.
- [x] **V2** : `server/graphhopper.ts` (client REST route/isochrone), `docker-compose.yml` + `graphhopper/` (profils `car` + `hike`), chaîne de routage **GraphHopper → ORS → IGN → ligne droite** dans `server/routing.ts`, `POST /api/isochrone`, health `graphhopper`, `GRAPHHOPPER_URL` dans `.env`, scripts npm `graphhopper`/`graphhopper:logs`/`graphhopper:down`.
- [x] **V6** : PMTiles hors-ligne migré sur le fond partagé `geodata` (ADR-0001 : `ECO_BASEMAP_DIR` / `~/geodata/basemap`, validation du manifeste sur schéma vendored, service HTTP Range `GET|HEAD /basemap/:dataVersion/*` + `GET /api/basemap`, style MapLibre deux sources `base_world` + `base_regional` via `@protomaps/basemaps`), PWA (`manifest.webmanifest` + `public/sw.js` cache-first `/basemap/*` / network-first API), packs d'escapade en OPFS (`OfflinePackSchema` + `src/lib/offline-pack.ts`), espace **Go** `/go` (carte hors-ligne, GPS `watchPosition`, export GPX, indicateur réseau), bouton « Préparer hors-ligne » dans le panneau escapade.

---

## 3. Tâches à faire

### 3.1 Immédiat
- [ ] **Fusionner `feat/v5-journal` dans `main`** (ouvrir la PR ; lint, typecheck et tests déjà verts, relancer `npm run e2e` avant).
- [ ] **Mettre `SPEC.md` à jour** : §1, §2, §3 (stack, variables `.env`), E1, E5, E6, US9 et M5 parlent encore de Notion alors que §8 et le code sont passés à Obsidian.
- [ ] **Cocher les critères d'acceptation de SPEC §10** : tous sont encore `[ ]` alors que la plupart sont implémentés et testés (A3/A4, A5, US8, US4…). À revoir critère par critère.
- [ ] Mettre à jour le tableau « Jalons » de `PLAN.md` (statut de V0, V1, V3, V4, V5).

### 3.2 Plan Itinera — phases restantes
- ✅ Toutes les phases V0–V7 sont livrées. Voir §3.3 (données/tests) et §3.4 (V2 de la SPEC) pour la suite.
- [ ] **V7 — Intention IA** (< 1 sem.) : phrase libre → `DiscoveryQuery` validée par zod + résumé ; aucune coordonnée, route, durée ou règle d'accès générée par le LLM.

### 3.3 Données et tests
- [ ] **3 GPX d'itinéraires AllTrails** + valeurs affichées pour `fixtures/` (SPEC Q2, US1 : distance ±2 %, D+ ±10 %). Bloquant pour cocher US1.
- [ ] **Une sortie enregistrée en montagne** pour valider le seuil de 2 m des enregistrements (seules deux sorties de plaine aujourd'hui).
- [ ] Tests unitaires dédiés pour les modules de `shared/` qui n'en ont pas (vérifier d'abord la couverture indirecte) : `budget`, `charging`, `charging-networks`, `schedule`, `totals`, `sun`, `weather`, `profile`, `plan-impact`, `history`, `checklist`, `map-link`, `assistant-ops`, `assistant-context`.
- [ ] Nettoyage éventuel du champ hérité `notion` (`shared/schema.ts`, `server/trip-store.ts`) une fois les anciens voyages migrés — conservé volontairement pour la lecture.

### 3.4 V2 de la SPEC (non commencée)
- [ ] Export GPX par jour / fusionné.
- [ ] Roadbook PDF.

---

## 4. Décisions attendues de David

### SPEC §12 — questions ouvertes (choix provisoire appliqué)
- [ ] **Q2** · Fournir 3 GPX d'itinéraires AllTrails de référence — provisoire : — (bloquant US1)
- [ ] **Q3** · Relier les randos à `Resources` du Life OS — provisoire : Non
- [ ] **Q4** · Départ retiré de E2 — provisoire : Saisi dans la page du voyage
- [ ] **Q5** · Route de duplication — provisoire : `POST /api/trips/:slug/duplicate`
- [ ] **Q6** · Altitudes `nullable` — provisoire : Oui
- [ ] **Q8** · Emplacement de `settings.json` — provisoire : Racine, gitignoré (`SETTINGS_FILE`) — à revoir depuis SQLite
- [ ] **Q10** · Étape sans GPX — provisoire : GPX obligatoire
- [ ] **Q11** · Ordre `out-and-back` / `loop` — provisoire : Aller-retour testé en premier
- [ ] **Q12** · Géocodage sans clé — provisoire : IGN, France seulement
- [ ] **Q13** · `stayPlaceId` vs `nightPlaceId` — provisoire : Sélecteur « Nuit » prioritaire
- [ ] **Q14** · Itinéraire global — provisoire : `POST /api/trips/:slug/itinerary`
- [ ] **Q15** · Routage sans clé — provisoire : ORS → IGN → ligne droite
- [ ] **Q17** · Layout E3 : 3 zones ou 2 colonnes — provisoire : 2 colonnes
- [ ] **Q18** · Debounce de sauvegarde — provisoire : Enregistrement immédiat
- [ ] **Q21** · A3/A4 sur la bibliothèque — provisoire : Non
- [ ] **Q22** · Couleur du trajet vers l'hébergement — provisoire : Violet
- [ ] **Q24** · Seuils météo — provisoire : Aucun
- [ ] **Q26** · Conserver les conversations de l'assistant — provisoire : Non
- [ ] **Q28** · Couches de carte par voyage — provisoire : Non (globales)
- [ ] **Q30** · « Le Plein » = « Le Plein Tarnais » ? — provisoire : À confirmer
- [ ] **Q32** · Autonomie : tenir compte de la pause et de la puissance — provisoire : Non
- [ ] **Q33** · Synchroniser bibliothèque ↔ voyage — provisoire : Non
- [ ] **Q34** · Affiner le rythme réel (vitesse, D+ séparés) — provisoire : Non

### PLAN — questions
- [ ] **Q1** · Région pilote — provisoire : Haute-Normandie (utilisée en V0–V5)
- [ ] **Q2** · Hono ou Fastify — provisoire : Hono
- [ ] **Q3** · Monorepo `apps/` + `packages/` — provisoire : Plus tard
- [ ] **Q4** · Coexistence voyages / escapades — provisoire : Oui (passerelle livrée en V4)
- [ ] **Q5** · Tellus : séparé ou fusionné — provisoire : —
- [ ] **Q6** · Hors France — provisoire : France seulement
- [ ] **Q7** · Seuils B1–B5 — provisoire : Appliqués, tous atteints

---

## 5. Questions tranchées (rappel)
SPEC Q1 (nom Itinera), Q9 (pas de scraping « Get directions »), Q16 (`departurePlaceId`), Q19 (état des clés), Q20 (D+ d'une traversée convertie), Q23 (VE sans planification d'autonomie), Q35–Q40 (entité `Activity`, lien vers la bibliothèque, critères de doublon, Obsidian à la place de Notion, dossier surveillé).
