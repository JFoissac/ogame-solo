# Refonte Galaxie — Table de Guerre Stellaire (3D & 2D)

**Statut** : Terminé, compilé, linté, testé (`60/60` fichiers, `498/498` tests) et vérifié visuellement en navigateur réel (`0` erreur console / réseau).

---

## 1. Problèmes résolus

| Avant | Après |
|---|---|
| 250 systèmes (96 % de vide) noyant les 10 empires | **80 systèmes** découpés en **4 secteurs débloquables** (compatibilité sauvegardes > 80 conservée) |
| Tempête de poussière blanche + bloom saturé | Rendu spatial sombre, seuil bloom `0.88`, plan radar polaire holographique + **tiges d'élévation 3D** |
| Carte muette sans noms ni portée | **Étiquettes HUD 3D → 2D** cliquables avec **anti-collision**, portée capteurs réelle et ligne de visée au survol |
| Carte 3D écrasée (`421 px`) par le panneau droit « Centre de contrôle » | Mode plein-largeur sur `Galaxie` (`685 px` de canvas 3D, barre d'outils 1 ligne) |
| Grille 2D de 250 cases illisible | **Répertoire Tactique 2D** par secteurs (`Empires rivaux`, `Mes planètes`, `Colonisation`, `Expéditions & Débris`) |
| Aucune action directe depuis la carte | **Espionnage 1-clic (`Espionner (1 sonde)`)** sans quitter la carte + ETA en direct (`Sonde / Chasseur / Cargo`) |
| Audit ouvert (Simulateur, Posture diplo, garde-fous imports) | Raccourci `Simulateur de combat` dans `Fleet.tsx`, posture IA dans `Diplomacy.tsx`, `no-restricted-imports` dans `eslint.config.mjs` |

---

## 2. Game Design : 4 Secteurs débloquables

| Secteur | Systèmes | Contenu initial | Condition de déblocage |
|---|---|---|---|
| **I. Noyau Solarien** | `1:1–1:20` | Capitale joueur (`1:1`) + 2 voisins (`1:8`, `1:15`) | Débloqué dès le départ |
| **II. Ceinture Intérieure** | `1:21–1:40` | 3 empires rivaux (`1:22`, `1:29`, `1:36`) | Ordinateur Niv. 1 *ou* Astrophysique Niv. 1 |
| **III. Bordure Extérieure** | `1:41–1:60` | 3 empires rivaux (`1:43`, `1:50`, `1:57`) | Ordinateur Niv. 3 *ou* Astrophysique Niv. 3 |
| **IV. Confins Inconnus** | `1:61–1:80` | 10e empire (`1:64`) + espace profond | Ordinateur Niv. 5 *ou* Astrophysique Niv. 5 |

```mermaid
flowchart LR
  Sim["@ogame/sim (World 80 systèmes)"] --> Sec["galaxy/sectors.ts<br/>4 secteurs · déblocage · portée · ETA"]
  Sec --> Adapter["render/simTo3DAdapter.ts<br/>Galaxy3DSnapshot / System3DSnapshot"]
  Adapter --> Engine["render/Engine3D.ts<br/>GalaxyScene + SystemScene"]
  Engine -->|"Projection 3D→2D (16 fps)"| VP["Viewport3D.tsx<br/>Anti-collision HUD + barre 1 ligne"]
  VP <--> UI["screens/Galaxy.tsx<br/>Ordre de mission + Sonde 1-clic + Répertoire 2D"]
```

### Flux d'espionnage 1-clic depuis la carte 3D

```mermaid
sequenceDiagram
  participant J as Joueur
  participant G as Galaxy.tsx
  participant S as Session / Sim
  participant E as Engine3D (GalaxyScene)
  J->>G: Clic étoile / étiquette (ex. 1:8)
  G->>G: Calcule ETA Sonde/Chasseur/Cargo (previewFlight)
  J->>G: Clic "Espionner (1 sonde)"
  G->>S: runCommand(launchFleet, espionageProbe: 1)
  S-->>G: OK + SoundEngine('fleetDepart') + Toast
  S-->>E: Nouveau snapshot avec flotte en vol
  E-->>J: Arc de flotte cyan animé en 3D
```

---

## 3. Captures en conditions réelles (`1440×900`, mid-game)

### Table de Guerre 3D Plein-Largeur
![Table de Guerre 3D](assets/galaxy-war-table/war-table-3d.png)

### Vue Système 3D (Orrery `1:15` avec anneau de débris & balises colonisables)
![Orrery Système 3D](assets/galaxy-war-table/system-orrery-3d.png)

### Répertoire Tactique 2D (Empires rivaux sur 3 secteurs débloqués)
![Répertoire Tactique 2D](assets/galaxy-war-table/directory-2d.png)

---

## 4. Fichiers clés modifiés

- **Simulation** : `packages/sim/src/state.ts`, `packages/sim/src/retention/events.ts`, `packages/sim/src/ai/ops.ts`
- **Modèle Secteurs (TDD)** : `apps/web/src/galaxy/sectors.ts`, `apps/web/test/galaxy-sectors.test.ts`
- **Moteur & Scènes 3D** : `apps/web/src/render/contracts.ts`, `apps/web/src/render/simTo3DAdapter.ts`, `apps/web/src/render/Engine3D.ts`, `apps/web/src/render/shaders.ts`, `apps/web/src/render/scenes/GalaxyScene.ts`, `apps/web/src/render/scenes/SystemScene.ts`
- **UI & Layout** : `apps/web/src/components/Viewport3D.tsx`, `apps/web/src/components/Shell.tsx`, `apps/web/src/screens/Galaxy.tsx`, `apps/web/src/screens/Fleet.tsx`, `apps/web/src/screens/Reports.tsx`, `apps/web/src/screens/Diplomacy.tsx`, `apps/web/src/styles/scenes.css`, `apps/web/src/styles/theme.css`
- **Qualité & Tests** : `eslint.config.mjs`, `apps/web/test/simTo3D.test.ts`, `apps/web/test/scenario-7d.test.ts`

---

## 5. Prochain chantier documenté : Refonte de l'écran Flotte (`Fleet.tsx`)

Objectif : aligner [Fleet.tsx](file:///c:/Bureau/Dev/ogame-solo-git/apps/web/src/screens/Fleet.tsx) sur la nouvelle Table de Guerre Galactique (voir aussi [RETRAVAIL-GALAXIE-FLOTTE.md](RETRAVAIL-GALAXIE-FLOTTE.md) §5).

1. **Ordre visuel et DOM unifié (1 → 2 → 3)** : Cible & Mission en premier, puis Composition, puis Résumé & Envoi (corrige l'inversion 2 → 1 → 3 sur mobile/colonne unique).
2. **Compteur live pendant la composition** : bandeau collant affichant en direct le total de vaisseaux, la capacité de soute restante, la vitesse limitante, le carburant deutérium et l'ETA aller/retour dès la sélection des unités.
3. **Modèles de flotte réutilisables (presets)** : boutons rapides (`Sonde éclair`, `Raid léger`, `Transport max`, `Expédition standard`, `Recyclage`) + 2–3 emplacements sauvegardés en local.
4. **Suivi tactique des flottes en vol** : regroupement par type (`Sortantes`, `Entrantes / Raids`, `Retours`) avec **barre de progression temps réel**, compte à rebours ETA et bouton `Rappeler` direct.
5. **Aller-retour fluide avec la Galaxie** : conserver la composition en cours dans l'état de session (`sessionStorage` / contexte) lors d'un clic sur « Choisir dans la galaxie ».

