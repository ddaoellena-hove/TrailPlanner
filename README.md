# Itinera

Outil local et mono-utilisateur pour préparer un road trip de plusieurs jours mêlant voiture et randonnées, à partir de GPX AllTrails. Il calcule la charge de chaque journée, signale ce qui ne tient pas et exporte carnets de voyage et sorties dans le Life OS Obsidian.

- [SPEC.md](SPEC.md) : spec fonctionnelle, source de vérité. Son §12 liste les décisions prises et les questions ouvertes.
- [CLAUDE.md](CLAUDE.md) : règles de développement.

## Démarrer

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run dev
```

Le front est sur http://127.0.0.1:5175 et l'API sur le port 5174. L'app fonctionne sans aucune clé ni vault configuré : l'aperçu d'export reste disponible et l'écriture vers Obsidian s'active dès qu'un dossier de vault est renseigné.

| Variable | Rôle |
| --- | --- |
| `OBSIDIAN_VAULT_DIR` | optionnelle : chemin absolu du vault Obsidian (aussi réglable dans Réglages) |
| `ORS_API_KEY` | optionnelle : remplace l'IGN pour le routage |
| `ANTHROPIC_API_KEY` | optionnelle : active l'assistant avec Claude, payant à l'usage |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | optionnelles : active l'assistant avec ChatGPT ; les deux sont nécessaires |
| `OPENCHARGEMAP_API_KEY` | optionnelle : ajoute les bornes Electra |
| `TRIPS_DIR` | dossier des voyages, `./trips` par défaut |
| `SETTINGS_FILE` | fichier des réglages, `./settings.json` par défaut |

`.env`, `trips/` et `settings.json` sont ignorés par Git.

## Commandes

| Commande | Rôle |
| --- | --- |
| `npm run dev` | front + API |
| `npm run test` | tests unitaires et API (Vitest) |
| `npm run e2e` | parcours Playwright, sur les ports 5183 et 5184 ; la première fois : `npx playwright install chromium` |
| `npm run lint` / `npm run typecheck` | contrôles statiques |
| `npm run build` | build du front |

L'e2e écrit dans `.e2e-trips/` et neutralise `OBSIDIAN_VAULT_DIR`, `ORS_API_KEY`, `OPENCHARGEMAP_API_KEY`, `ANTHROPIC_API_KEY` et `OPENAI_API_KEY` : il peut tourner à côté de `npm run dev` et ne touche jamais aux vrais services ou au vrai vault. Il passe en revanche par l'IGN pour les trajets, donc il demande du réseau.

## Fonctionnalités

- **Découvrir & Préparer (`/decouvrir`) :** recherche de boucles autour d'un point de départ (adresse, raccourcis ou clic sur la carte) selon la route max, la distance, le chien, le bitume, le D+ et l'intention (paysage, calme, patrimoine, nouveauté), bouton « Surprends-moi », explications factuelles et incertitudes, assemblage d'une escapade avec étape bonus (< 15 min de détour) et chronologie porte-à-porte, sauvegarde dans SQLite (« Mes escapades ») et ajout en un clic dans un voyage existant (GPX immuable + bibliothèque + étape bonus).
- **Voyages :** création, duplication, corbeille dans `trips/.trash`. Nom, dates, chien, voiture électrique, départ et arrivée se modifient directement dans la page.
- **Randos :** import de plusieurs GPX, fiche complète, remplacement du tracé sans perdre le planning. Le GPX original n'est jamais modifié.
- **Mes randos :** bibliothèque commune aux voyages, alimentée par les imports : recherche, filtres, carte, notes, sorties réalisées, comparaison du prévu au réel et ajustement du rythme en un clic. Une rando s'ajoute à un voyage par copie.
- **Journal (`/journal`, alias `/sorties`) :** historique des sorties enregistrées (AllTrails ou GPX), distinct des randos prévues : import avec aperçu et confirmation, doublons refusés ou soumis à un choix, synchronisation depuis un dossier d'exports GPX, liste, carte, fiche avec trace complète et profil. Lien manuel vers une **escapade** enregistrée ou une rando de « Mes randos » (propositions par recouvrement ≥ 70 %, jamais de lien automatique), tableau **Prévu / Réalisé** et tracé prévu en pointillé ; note (1–5 ★) et commentaire par sortie, qui alimentent la nouveauté dans « Découvrir » et la comparaison/ajustement du rythme (`PaceCard`). Export Obsidian (`Sport/`) et contrat JSON versionné (`version: 1`) par sortie ou en lot.
- **Planning :** étapes glissées dans un jour ou entre jours, trajets calculés dans la timeline, nuits, replis, notes, totaux et charge par jour. Annuler/rétablir sur 50 niveaux, `Ctrl/Cmd+S`.
- **Étapes :** avec trail, ou de séjour avec autocomplétion d'adresse. Chacune a un départ, par défaut le séjour précédent, et un séjour avec lien.
- **Carte :** fond Plan IGN, photos aériennes ou OpenStreetMap, atténuable, couches de terrain à superposer (relief, pentes, courbes, eau, routes, traces hivernales), éléments du voyage masquables, tracés colorés par jour, filtre par jour, trajet du trail à l'hôtel en violet, légende de ce qui est affiché, profil altimétrique synchronisé, ajout d'un lieu au clic droit.
- **Lieux :** séjour, recharge, ravitaillement, parking, point d'intérêt. Ajout par adresse, par clic sur la carte ou par lien Google Maps.
- **Voiture électrique :** bornes le long des trajets et autour des étapes, réseaux favoris mis en avant, bornes favorites communes à tous les voyages, insérées dans le planning avec leur pause, lien vers leurs avis Google Maps pour juger de leur état. Avec la batterie, le niveau au départ et la consommation, le planning estime le niveau trajet par trajet.
- **Lumière et météo :** lever et coucher du soleil, heure de départ par rando, prévisions à 16 jours.
- **Points utiles :** eau, refuges, campings et parkings autour des randos.
- **Préparation :** budget par poste et checklist adaptée au voyage.
- **Alertes A1 à A10 :** panneau filtrable, badges par jour, correction en un clic des traversées, politique chiens modifiable en lot.
- **Assistant IA (optionnel) :** discussion sur le voyage, qui simule et propose des changements avec leur effet avant/après. Rien ne s'applique sans clic.
- **Export Obsidian (remplace Notion) :**
  - **Voyages → `Projects/`** : création d'un projet (`Area: Travel & Outdoors`) ou lien à un projet existant sans jamais modifier sa note manuelle ; seul le sous-fichier `Projects/<Projet>/🗺️ Carnet d’itinéraire — généré par Itinera.md` est écrit/remplacé (les anciens carnets `Trailplan` / `TrailPlanner` sont repris sans doublon).
  - **Sorties → `Sport/`** : note conforme à `Bases/Sport.base` (comme les séances Garmin) avec lien optionnel vers un Projet ; ré-export idempotent préservant `## Ressenti`, sans jamais écraser une note tierce. Contrat JSON versionné (`version: 1`) toujours disponible par sortie ou en lot.

## Structure

```
src/        front React : pages/, components/ (HeroUI v3), lib/ (api, hooks, libellés)
server/     API Hono, seule couche qui touche le disque et les services externes
shared/     schémas zod et fonctions de calcul pures, testées unitairement
e2e/        parcours Playwright
fixtures/   GPX de référence : une sortie AllTrails réelle (recordings/) ; les itinéraires d'US1 restent à fournir
trips/      données utilisateur
```

| Sujet | Fichiers |
| --- | --- |
| Logo et favicon web | `src/assets/itinera.svg` |
| Icône du Dock macOS pour la future version Electron | `electron/resources/icon.png` |
| Modèle de données | `shared/schema.ts` |
| Stockage | `server/db.ts` (SQLite `better-sqlite3` + Kysely), `server/trip-store.ts`, `server/settings-store.ts` |
| Routes | `server/app.ts` |
| Trajets | `shared/itinerary.ts`, `server/routing.ts` |
| Bibliothèque | `shared/library.ts`, `server/library-store.ts`, `src/pages/LibraryPage.tsx` |
| Activités enregistrées | `shared/activity.ts`, `shared/lifeos-export.ts`, `server/activity-store.ts`, `server/gpx.ts` (`parseRecordedGpx`), `src/pages/ActivitiesPage.tsx` |
| Horaires et soleil | `shared/schedule.ts`, `shared/sun.ts`, `shared/totals.ts` |
| Alertes | `shared/alerts.ts` |
| Carnet et export | `shared/carnet.ts`, `shared/obsidian.ts`, `server/obsidian.ts` |
| Découverte & escapades (V3–V4) | `shared/discovery/`, `shared/escapade.ts`, `server/catalog-reader.ts`, `server/feedback-store.ts`, `server/escapade-store.ts`, `src/pages/DiscoverPage.tsx` |
| Vue voyage | `src/pages/TripPage.tsx` |
| Assistant | `shared/assistant-ops.ts`, `shared/plan-impact.ts`, `server/assistant.ts`, et par fournisseur `server/assistant-anthropic.ts`, `server/assistant-openai.ts` |

Les données utilisateur (voyages, caches trajets/POI, bibliothèque, sorties enregistrées, registre de synchronisation et réglages) sont stockées dans SQLite (`trips/itinera.db`, mode WAL, via `better-sqlite3` + Kysely). Les fichiers GPX originaux restent intacts sur disque et indexés par empreinte SHA-256 dans le coffre immuable `trips/.gpx-vault/`. Au premier démarrage sur un ancien dossier JSON, une migration unique importe automatiquement les données existantes sans modifier ni supprimer les fichiers JSON d'origine (conservés en sauvegarde).

### Activités enregistrées : API, unités et règles

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | `/api/activities` | liste |
| POST | `/api/activities/preview` | multipart `file` : lit et calcule, n'écrit rien ; renvoie `{ draft, duplicate }` |
| POST | `/api/activities` | multipart `file`, `title?`, `confirmProbableDuplicate?` : importe ; 409 sur doublon |
| GET | `/api/activities/:id` | une activité |
| PUT | `/api/activities/:id/link` | `{ routeId: uuid \| null }` : lie la sortie à une rando de la bibliothèque, ou retire le lien |
| GET | `/api/activities/:id/route-suggestions` | randos prévues dont la trace recouvre celle de la sortie (≥ 70 % dans les deux sens) ; une proposition, jamais un lien |
| PUT | `/api/activities/:id/escapade-link` | `{ escapadeId: uuid \| null }` : lie la sortie à une escapade enregistrée, ou retire le lien |
| GET | `/api/activities/:id/escapade-suggestions` | escapades enregistrées dont la boucle recouvre la sortie (≥ 70 %) ; proposition uniquement |
| PUT | `/api/activities/:id/journal` | `{ rating: 1..5 \| null, notes: string \| null }` : note et commentaire du Journal (alimentent nouveauté et suivi) |
| GET | `/api/activities/:id/track` | trace complète en GeoJSON `MultiLineString`, un tracé par segment |
| GET | `/api/activities/export` | lot JSON versionné (`version: 1`, cible Obsidian) de toutes les sorties (lecture seule) |
| GET | `/api/activities/:id/export` | contrat JSON versionné (`version: 1`, cible Obsidian) d'une sortie (lecture seule) |
| POST | `/api/activities/:id/obsidian/preview` | aperçu de la note `Sport/` pour une sortie (`{ projectName? }`) |
| POST | `/api/activities/:id/obsidian/export` | écrit ou met à jour la note de sortie dans `Sport/` du vault Obsidian |
| GET | `/api/obsidian/projects?q=` | liste les projets de `Projects/` du vault (`Travel & Outdoors` en tête) |
| POST | `/api/trips/:slug/obsidian/preview` | aperçu Markdown du carnet de voyage |
| POST | `/api/trips/:slug/obsidian/export` | crée ou lie un projet dans `Projects/` et écrit le sous-fichier carnet |
| POST | `/api/discover` | 1 à 30 suggestions de boucles expliquées et diversifiées (MMR, sans LLM) depuis le catalogue DuckDB |
| GET | `/api/discover/bonus-stops` | étapes bonus (< 15 min de détour) issues de la table `places` du catalogue autour d'une boucle |
| GET/POST | `/api/discover/feedback` | liste ou enregistre un avis (`saved`, `liked`, `dismissed`) dans `suggestion_feedback` |
| GET/POST/PUT/DELETE | `/api/escapades` (`/:id`) | liste, crée, met à jour ou supprime une escapade assemblée dans SQLite |
| POST | `/api/escapades/:id/add-to-trip` | importe la boucle GPX (et l'étape bonus éventuelle) dans un jour d'un voyage existant |
| GET | `/api/activities/sync` | dossier surveillé, dernier passage, fichiers en attente d'un choix |
| POST | `/api/activities/sync` | importe les nouveaux GPX du dossier ; renvoie importés, doublons, en attente, échecs |
| POST | `/api/activities/sync/decisions` | `{ hash, action: "import" \| "ignore" }` pour un doublon probable en attente |

- **Unités :** mètres et secondes, contrairement aux randos (km, minutes). Heures ISO 8601 recopiées telles qu'écrites dans le fichier, fuseau compris.
- **Mesures, toutes calculées (`metricsOrigin`) :** distance haversine cumulée segment par segment, sans relier deux segments ; durée **écoulée** entre la première et la dernière heure, pauses comprises, jamais un temps en mouvement ; D+/D− par segment, avec la moyenne sur 50 m des randos mais un seuil de 2 m au lieu de 5 m (`RECORDED_HYSTERESIS_M`), choisi sur une sortie AllTrails réelle.
- **Inconnu = null :** pas d'heure sur chaque point ou heures qui reculent → durée null ; une altitude manquante → dénivelé null. La date reste la première heure lisible. Rien n'est lu dans `<metadata><time>`, qui peut être la date d'export.
- **Provenance :** `alltrails` seulement si l'attribut `creator` du GPX le dit, sinon `gpx`.
- **Doublons :** même SHA-256 → refusé. Doublon probable (départ à 10 min près, distance à 5 % près, 80 % des points à moins de 50 m de l'autre trace, dans les deux sens) → refusé sauf confirmation. Sans heure d'un côté, la géométrie décide seule. Jamais de fusion.
- **Sécurité :** GPX de 10 Mo au plus (aussi pour les randos d'un voyage), DTD et entités refusées, coordonnées hors bornes refusées.
- **Atomicité :** le GPX est écrit, puis l'index ; si l'index échoue, le GPX est retiré.
- **Dossier surveillé (`activityImportFolder`, chemin absolu) :** seuls les `.gpx` du premier niveau sont lus, jamais modifiés, déplacés ni supprimés ; un fichier modifié depuis moins de 5 s attend le passage suivant. `trips/.activities/sync.json` retient chaque fichier par son SHA-256 : importé, doublon ou écarté n'est plus relu, un doublon probable attend un choix, un échec est retenté. Un fichier inchangé (même taille, même date) et déjà traité n'est pas relu. Avec `activityAutoSync`, le serveur fait un passage 10 s après son démarrage puis toutes les 5 minutes ; un passage impossible est retenu (`lastError`) sans arrêter les suivants.

## Services externes

| Service | Usage | Clé | Limite |
| --- | --- | --- | --- |
| Géoplateforme IGN | fond de carte, géocodage, routage | non | France uniquement |
| OpenRouteService | routage, si `ORS_API_KEY` existe | oui | jamais essayé avec une vraie clé |
| Base nationale IRVE (data.gouv.fr) | bornes de recharge | non | France, données déclarées par les opérateurs, pas de disponibilité en temps réel |
| Open Charge Map | bornes Electra | oui | une seule requête, gardée 6 h ; Plug Inn n'y figure pas |
| Open-Meteo | météo | non | 16 jours |
| Overpass (OpenStreetMap) | points utiles | non | serveurs publics souvent saturés |
| Notion | *(retiré le 20 novembre 2026)* | — | remplacé par l'export local vers le vault Obsidian |
| API Anthropic ou OpenAI | assistant | oui | payante, reçoit le contenu du voyage à chaque message |

Si le routage échoue, le trajet est estimé en ligne droite (× 1,3 à 70 km/h) et signalé par l'alerte A7.

## Décisions à connaître

- **Pas de scraping AllTrails**, confirmé deux fois. Le lien d'itinéraire vient du premier point du GPX, et la politique chiens se saisit à la main.
- **Lien Google Maps :** la position se lit dans l'adresse, et un lien court est suivi par sa redirection, uniquement vers des domaines Google. Aucune page n'est lue.
- **Départ d'une étape :** s'il diffère du séjour précédent, l'itinéraire repart de ce lieu, sans trajet compté pour le rejoindre.
- **Nuit d'un jour :** le sélecteur s'il est rempli, sinon le dernier séjour du jour.
- **Aller-retour converti :** D+ et D− valent chacun D+ + D− de la traversée.
- **Recharge :** les bornes se choisissent à la main, sans calcul selon l'autonomie.
- **Bibliothèque :** un voyage garde sa copie de la fiche et du GPX, et l'empreinte SHA-256 du GPX fait le lien. Une rando renommée dans un voyage ne change donc pas la bibliothèque, et l'inverse non plus. Les voyages existants sont repris une seule fois, à la création de `trips/.library/` : une rando retirée ne revient que si on réimporte son GPX.
- **Rythme réel :** la médiane durée réelle / durée estimée ajuste `breakFactor`, à partir de 3 sorties chronométrées et seulement sur clic.
- **Batterie :** une estimation à consommation fixe, sans dénivelé ni froid. Une borne du planning remet à 80 % au moins, un hébergement coché à 100 % la nuit. A10 signale le premier trajet sous 15 %, sans choisir de borne.
- **Avis des bornes :** un simple lien de recherche Google Maps, aucun avis n'est lu ni affiché dans l'app. Chargemap n'est pas proposé : sa carte ignore les coordonnées de l'adresse.
- **Sauvegarde :** immédiate, ou à la sortie du champ pour le texte, à la place du délai d'une seconde de la SPEC.
- **Obsidian :** le contenu d'une note projet existante dans `Projects/` n'est jamais modifié. Seul le sous-fichier `Projects/<Projet>/🗺️ Carnet d’itinéraire — généré par Itinera.md` est remplacé, et le lien Obsidian ne passe pas par les sauvegardes du front, pour survivre à un « annuler ». Pour `Sport/`, la section `## Ressenti` est préservée au ré-export et aucune note tierce n'est écrasée.
- **État front : TanStack Query.** L'état vit côté serveur ; la mise à jour est optimiste et les sauvegardes sont sérialisées.
- **Assistant :** il n'a aucun outil d'écriture. Il simule et propose des opérations limitées, revalidées à l'application et annulables. Les données du voyage lui sont présentées comme des informations, jamais comme des consignes.
- **Protection de l'API :** en plus de l'écoute sur 127.0.0.1, le serveur refuse les requêtes dont `Host` ou `Origin` n'est pas local, car un site ouvert dans le navigateur peut viser cette adresse.

## Pièges

- **Identifiant IRVE :** data.gouv.fr remplace le fichier national. Il faut partir de la fiche du jeu de données et ne jamais écrire l'identifiant du fichier en dur (`server/charging.ts`).
- **Services simulés :** les tests ne voient pas les changements réels d'un service. Après une modification, vérifier sur de vraies données, avec une copie de `trips/` et `TRIPS_DIR` sur une autre instance.
- **MapLibre :** il doit rester exclu du pré-bundling Vite (`vite.config.ts`), sinon son worker ne se charge pas.
- **Simulations de routes dans l'e2e :** cibler `**/api/trips/*/…`. Un motif trop large intercepte les modules source du même nom, comme `shared/charging.ts`, et donne une page blanche.
- **`next-themes` :** affiche en dev une erreur console « Encountered a script tag… », sans effet sur l'app.

## Avancement

- [x] M0 — Socle
- [ ] M1 — GPX & carte (reste : validation sur 3 GPX de référence dans `fixtures/`)
- [x] M2 — Planning
- [x] M3 — Routage
- [x] M4 — Logistique & alertes
- [x] M5 — Export Obsidian (remplace Notion : carnets dans `Projects/` + séances dans `Sport/`, testé unitairement et en e2e sur vault temporaire)

**Ajouts hors jalons :** mode électrique, bornes, liens Google Maps, soleil et horaires, météo, points utiles, budget, checklist, assistant IA.

**Reste à vérifier :** les points utiles sur de vraies données Overpass, les liens courts Google Maps réels, ORS avec une vraie clé, l'assistant avec une vraie clé, pour chaque fournisseur.

**Git :** pas encore de dépôt distant. Le travail est sur la branche locale `rattrapage-m0-m5`, ce qui déroge à la règle « une PR par jalon » de CLAUDE.md.
