# SUIVI — Itinera

> État au **21 novembre 2026**, branche `feat/v5-journal`.
> Sources : `SPEC.md` (§11 jalons, §12 questions), `VAGARI-PLAN.md`, `ALLTRAILS-AUDIT.md`, historique git, et vérification du code.
> Santé du dépôt au moment de la rédaction : **lint ✅ · typecheck ✅ · tests ✅ (34 fichiers, 431 tests)** ; e2e non relancés.

Légende : ✅ fait · 🟡 en cours / partiel · ⬜ à faire · ❓ décision attendue de David

---

## 1. Vue d'ensemble

| Chantier | Statut | Branche / PR |
| --- | --- | --- |
| Socle road trip (M0 → M5) | ✅ | `main` (commit `c7d3a34` + évolutions) |
| Intégration AllTrails, phases 1 → 5 | ✅ | PR #1 à #8, `feat/activities-lifeos-export` |
| Remplacement Notion → Obsidian | ✅ | `feat/activities-lifeos-export` |
| Renommage TrailPlanner → Itinera | ✅ | `rename-itinera` |
| Vagari V0 — Test des données (verdict GO) | ✅ | `feat/v0-data-pipeline` |
| Vagari V1 — SQLite + coffre GPX | ✅ | `feat/v1-sqlite` |
| Vagari V2 — Routage local GraphHopper | ⬜ | — |
| Vagari V3 — Moteur de découverte | ✅ | `feat/v3-discovery-engine` |
| Vagari V4 — Escapades, Découvrir & Préparer | ✅ | `feat/v4-escapades-ui` |
| Vagari V5 — Journal | 🟡 livré, **non fusionné dans `main`** | `feat/v5-journal` |
| Vagari V6 — Mode terrain hors-ligne | ⬜ | — |
| Vagari V7 — Adaptateur d'intention IA | ⬜ | — |

---

## 2. Tâches faites

### 2.1 Socle road trip (SPEC §11)
- ✅ **M0 Socle** : Vite + React + shadcn + Tailwind, Hono sur 127.0.0.1, zod partagé, `npm run dev`, CRUD voyage, E1/E2, duplication et corbeille.
- ✅ **M1 GPX & carte** : import GPX, stats avec lissage D+, carte IGN / OSM, bibliothèque, fiche rando, profil synchronisé (12 ms médiane, 27 ms max, US2).
- ✅ **M2 Planning** : jours générés depuis les dates, étapes, dnd-kit, totaux, DIN 33466, réglages, annuler/rétablir.
- ✅ **M3 Routage** : ORS si clé, sinon IGN Géoplateforme, repli ligne droite (A7), cache, géocodage IGN.
- ✅ **M4 Logistique & alertes** : lieux, nuits, politique chiens, alertes A1 → A10, panneau alertes, actions A5.
- ✅ **M5 Export** : Obsidian (carnet dans `Projects/<Projet>/`, séances dans `Sport/`), testé unitairement et en e2e sur vault temporaire.

### 2.2 Évolutions hors spec initiale (demandées par David)
- ✅ Recharge VE : bornes IRVE + Open Charge Map (Electra), réseaux et bornes favoris, ajout par lien Google Maps.
- ✅ Autonomie VE et alerte A10.
- ✅ Météo Open-Meteo par jour, POI Overpass (eau, refuges, campings, parkings).
- ✅ Assistant de voyage (Anthropic, OpenAI en option) avec opérations limitées et annulables.
- ✅ Couches de carte IGN superposables, logo, favicon, légende.
- ✅ Bibliothèque de randos globale (`/randos`), réutilisation dans les voyages.
- ✅ Budget (péages, recharge saisis à la main), départ / arrivée du voyage.

### 2.3 Intégration AllTrails (`ALLTRAILS-AUDIT.md`)
- ✅ Phase 1 : audit, décisions D1–D8 validées.
- ✅ Phase 2 : pipeline d'import des sorties enregistrées, doublons, limite 10 Mo, durcissement XML (PR #1, #2).
- ✅ Phase 3 : page « Mes sorties » (PR #3).
- ✅ Synchronisation par dossier surveillé + panneau (PR #4, #5, #6).
- ✅ Phase 4 : lien sortie ↔ rando prévue, tableau Prévu / Réalisé (PR #8).
- ✅ Phase 5 : contrat JSON v1 + export Obsidian `Sport/`.
- ✅ Fixtures réelles : Voltaire, Vallée du Crevon (PR #7).

### 2.4 Vagari (`VAGARI-PLAN.md`)
- ✅ **V0** : `data-pipeline/` DuckDB, scores H3, boucles OSM ; B1–B5 tous OK, B2 = 60/60. Verdict GO.
- ✅ **V1** : migration vers SQLite (`trips/itinera.db`, WAL), migration idempotente, coffre GPX par SHA-256.
- ✅ **V3** : `shared/discovery/` pur (filtre, nouveauté, score, MMR, explications), `POST /api/discover`, avis.
- ✅ **V4** : `shared/escapade.ts`, table `escapades`, espace `/decouvrir`, passerelle vers un voyage.
- ✅ **V5** : Journal (`/journal`), lien sortie ↔ escapade, notes 1–5 ★ et commentaires, effet sur la découverte et le rythme.

---

## 3. Tâches à faire

### 3.1 Immédiat
- ⬜ **Fusionner `feat/v5-journal` dans `main`** (ouvrir la PR ; lint, typecheck et tests déjà verts, relancer `npm run e2e` avant).
- ⬜ **Mettre `SPEC.md` à jour** : §1, §2, §3 (stack, variables `.env`), E1, E5, E6, US9 et M5 parlent encore de Notion alors que §8 et le code sont passés à Obsidian.
- ⬜ **Cocher les critères d'acceptation de SPEC §10** : tous sont encore `[ ]` alors que la plupart sont implémentés et testés (A3/A4, A5, US8, US4…). À revoir critère par critère.
- ⬜ Mettre à jour le tableau « Jalons » de `VAGARI-PLAN.md` (statut de V0, V1, V3, V4, V5).

### 3.2 Vagari — phases restantes
- ⬜ **V2 — GraphHopper local** (1–2 sem.) : Docker, profils voiture / rando, isochrones, branché derrière `server/routing.ts` avec ORS puis IGN en repli. Démo : isochrone 45 min + trajets d'un voyage recalculés en local.
- ⬜ **V6 — Hors-ligne** (2–3 sem.) : fond OSM en PMTiles, PWA (service worker, pack d'escapade dans l'OPFS), export GPX en un clic, espace **Go** (position, trace, profil). Démo : iPhone en mode avion.
- ⬜ **V7 — Intention IA** (< 1 sem.) : phrase libre → `DiscoveryQuery` validée par zod + résumé ; aucune coordonnée, route, durée ou règle d'accès générée par le LLM.

### 3.3 Données et tests
- ⬜ **3 GPX d'itinéraires AllTrails** + valeurs affichées pour `fixtures/` (SPEC Q2, US1 : distance ±2 %, D+ ±10 %). Bloquant pour cocher US1.
- ⬜ **Une sortie enregistrée en montagne** pour valider le seuil de 2 m des enregistrements (seules deux sorties de plaine aujourd'hui).
- ⬜ Tests unitaires dédiés pour les modules de `shared/` qui n'en ont pas (vérifier d'abord la couverture indirecte) : `budget`, `charging`, `charging-networks`, `schedule`, `totals`, `sun`, `weather`, `profile`, `plan-impact`, `history`, `checklist`, `map-link`, `assistant-ops`, `assistant-context`.
- ⬜ Nettoyage éventuel du champ hérité `notion` (`shared/schema.ts`, `server/trip-store.ts`) une fois les anciens voyages migrés — conservé volontairement pour la lecture.

### 3.4 V2 de la SPEC (non commencée)
- ⬜ Export GPX par jour / fusionné.
- ⬜ Roadbook PDF.

---

## 4. Décisions attendues de David

### SPEC §12 — questions ouvertes (choix provisoire appliqué)
| # | Sujet | Provisoire |
| --- | --- | --- |
| ❓ 2 | Fournir 3 GPX d'itinéraires AllTrails de référence | — (bloquant US1) |
| ❓ 3 | Relier les randos à `Resources` du Life OS | Non |
| ❓ 4 | Départ retiré de E2 | Saisi dans la page du voyage |
| ❓ 5 | Route de duplication | `POST /api/trips/:slug/duplicate` |
| ❓ 6 | Altitudes `nullable` | Oui |
| ❓ 8 | Emplacement de `settings.json` | Racine, gitignoré (`SETTINGS_FILE`) — à revoir depuis SQLite |
| ❓ 10 | Étape sans GPX | GPX obligatoire |
| ❓ 11 | Ordre `out-and-back` / `loop` | Aller-retour testé en premier |
| ❓ 12 | Géocodage sans clé | IGN, France seulement |
| ❓ 13 | `stayPlaceId` vs `nightPlaceId` | Sélecteur « Nuit » prioritaire |
| ❓ 14 | Itinéraire global | `POST /api/trips/:slug/itinerary` |
| ❓ 15 | Routage sans clé | ORS → IGN → ligne droite |
| ❓ 17 | Layout E3 : 3 zones ou 2 colonnes | 2 colonnes |
| ❓ 18 | Debounce de sauvegarde | Enregistrement immédiat |
| ❓ 21 | A3/A4 sur la bibliothèque | Non |
| ❓ 22 | Couleur du trajet vers l'hébergement | Violet |
| ❓ 24 | Seuils météo | Aucun |
| ❓ 26 | Conserver les conversations de l'assistant | Non |
| ❓ 28 | Couches de carte par voyage | Non (globales) |
| ❓ 30 | « Le Plein » = « Le Plein Tarnais » ? | À confirmer |
| ❓ 32 | Autonomie : tenir compte de la pause et de la puissance | Non |
| ❓ 33 | Synchroniser bibliothèque ↔ voyage | Non |
| ❓ 34 | Affiner le rythme réel (vitesse, D+ séparés) | Non |

### VAGARI-PLAN — questions
| # | Sujet | Provisoire |
| --- | --- | --- |
| ❓ 1 | Région pilote | Haute-Normandie (utilisée en V0–V5) |
| ❓ 2 | Hono ou Fastify | Hono |
| ❓ 3 | Monorepo `apps/` + `packages/` | Plus tard |
| ❓ 4 | Coexistence voyages / escapades | Oui (passerelle livrée en V4) |
| ❓ 5 | Tellus : séparé ou fusionné | — |
| ❓ 6 | Hors France | France seulement |
| ❓ 7 | Seuils B1–B5 | Appliqués, tous atteints |

---

## 5. Questions tranchées (rappel)
SPEC Q1 (nom Itinera), Q9 (pas de scraping « Get directions »), Q16 (`departurePlaceId`), Q19 (état des clés), Q20 (D+ d'une traversée convertie), Q23 (VE sans planification d'autonomie), Q35–Q40 (entité `Activity`, lien vers la bibliothèque, critères de doublon, Obsidian à la place de Notion, dossier surveillé).
