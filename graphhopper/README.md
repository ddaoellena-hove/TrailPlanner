# GraphHopper local — Itinera V2

Routage local (voiture + rando) et isochrones, sans clé API ni connexion.

## Démarrage

```bash
docker compose up -d graphhopper
```

Le graphe se construit au premier lancement (quelques minutes pour la
Haute-Normandie). L'API REST répond sur **http://127.0.0.1:8989**.

Dans `.env` :

```bash
GRAPHHOPPER_URL=http://127.0.0.1:8989
```

Itinera appelle alors GraphHopper **en premier** pour chaque trajet
(chaîne : GraphHopper → ORS si clé → IGN → ligne droite), et expose
`POST /api/isochrone` pour les budgets temps.

## Changer de région

1. Télécharger le PBF (ex. Geofabrik) dans `data-pipeline/data/`.
2. Modifier `datareader.file` dans `graphhopper/config.yml`.
3. Supprimer le cache du graphe et relancer :

```bash
docker compose down
rm -rf graphhopper/cache/* graphhopper/elevation-cache/*
docker compose up -d graphhopper
```

## Profils

| Profil | Usage | Config |
|---|---|---|
| `car` | Trajets voiture entre étapes | `weighting: fastest` |
| `hike` | Isochrone rando depuis un parking | custom model `hike.json` (pénalise bitume, autoroute exclue, vitesse 5 km/h) |

## Fichiers

- `config.yml` — config GraphHopper (données, profils, élévation SRTM auto)
- `hike.json` — custom model du profil rando
- `cache/` — graphe compilé (gitignoré, plusieurs Go)
- `elevation-cache/` — tuiles MNT téléchargées (gitignoré)
