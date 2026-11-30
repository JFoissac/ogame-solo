# Assets — stratégie de production

Version 2 — 28/11/2026. Quelles images générer, lesquelles faire en SVG, quels modèles 3D, quels spritesheets, et où trouver les références.

---

## 1. État actuel

- Les fonds et silhouettes SVG de base existent : `assets/svg/bg-starfield.svg`, `assets/svg/ships-silhouettes.svg`.
- Les prompts des six images raster sont prêts ci-dessous.
- La génération raster est reportée : aucun fichier raster n'est nécessaire pour la conception. Les prompts servent de référence pour plus tard.
- Les SVG couvrent l'interface et les fonds simples.
- Les modèles 3D et les spritesheets restent à produire.

---

## 2. Matrice : quelle technique pour quel asset

| Asset | Technique | Pourquoi |
|---|---|---|
| Icônes de ressources, actions, bâtiments, vaisseaux | SVG | Net à toutes les tailles, thémable, léger |
| Silhouettes de vaisseaux pour les menus | SVG | Lisible, pas de rendu 3D nécessaire |
| Emblèmes d'empires, badges, grades | SVG | Formes simples, couleur par faction |
| Logo, cadres, ornements d'interface | SVG + CSS | Contrôle total, pas de raster |
| Key art du menu, écran de chargement | Image générée | Ambiance, pas de fonction critique |
| Fonds de galaxie, de planète, de combat | Image générée ou NASA/ESO | Immersion, pas d'interaction |
| Vaisseaux en gros plan et en combat | Modèle 3D low-poly | Volume, caméra, animation |
| Planètes, lunes, astéroïdes | Modèle 3D + shader | Rotation, lumière, atmosphère |
| Explosions, moteurs, impacts, débris | Spritesheet | Rapide, many particles, pas de géométrie |
| Flottes très lointaines | Sprites ou impostors | Performance |
| Panneaux, boutons, barres | CSS + SVG | Accessibilité, responsive, pas de flou |

Règle : une image générée ne doit jamais contenir de texte, d'icône ou d'élément d'interface. Le texte et les icônes sont toujours en SVG/HTML.

---

## 3. Images raster à générer

Dossier cible : `assets/generated/`. Format attendu : PNG ou WebP, 16:9 pour les fonds, 3:2 pour les planches de concepts. Pas de texte, pas de logo, pas d'interface.

### 3.1 Key art du menu

Fichier : `keyart-main-menu.png`

```text
Cinematic sci-fi strategy game key art, an enormous orbital station above a ringed planet,
silhouettes of a small fleet in the foreground, deep navy and teal nebula, warm amber engine
lights, volumetric lighting, epic and dark, highly detailed, no text, no letters, no UI,
widescreen 16:9.
```

Usage : écran d'accueil, fond du menu principal, carte de partage.

### 3.2 Fond de galaxie

Fichier : `bg-galaxy-map.png`

```text
Top-down spiral galaxy star map background, dense star field, teal and amber nebula clouds,
dark space, subtle glowing grid and faint routes between stars, clean strategy game
background, no text, no letters, no UI, widescreen 16:9.
```

Usage : fond de la carte 3D, calque lointain, mode 2D.

### 3.3 Fond de planète

Fichier : `bg-planet-view.png`

```text
Close-up of a habitable planet with a thin blue atmosphere and a small moon, city lights on
the night side, dark space and distant stars, cinematic sci-fi strategy game background,
teal and amber palette, no text, no letters, no UI, widescreen 16:9.
```

Usage : panneau de planète, écran d'empire, chargement.

### 3.4 Fond de combat

Fichier : `bg-combat.png`

```text
Space battle above a planet, capital ships exchanging laser beams, shield impacts, bright
explosions, small fighters, dark nebula, cinematic sci-fi strategy game scene, teal and amber
accents, no text, no letters, no UI, widescreen 16:9.
```

Usage : arrière-plan du viewer de combat, rapports, écran de victoire.

### 3.5 Planche de concepts de vaisseaux

Fichier : `concept-ships.png`

```text
Orthographic concept sheet of six low-poly sci-fi spaceships in a single row, cargo ship,
light fighter, cruiser, battleship, bomber, huge dreadnought, consistent scale and style,
dark neutral background, cel-shaded, teal and amber accents, clean silhouettes, no text,
no labels, no UI, widescreen 16:9.
```

Usage : référence de modélisation 3D, choix de style, écran de collection.

### 3.6 Salle de guerre

Fichier : `bg-war-room.png`

```text
Dark sci-fi command war room with a large holographic galaxy map above a table, empty room,
no people, teal and amber holographic light, cinematic, moody, detailed, no text, no letters,
no UI, widescreen 16:9.
```

Usage : fond du dashboard, écran Aujourd'hui, transition.

### 3.7 Variantes à prévoir

- `bg-loading-01.png` à `bg-loading-03.png` : chargements.
- `bg-victory.png` : fin de campagne.
- `bg-defeat.png` : perte d'une flotte importante.
- `bg-archive.png` : musée, chronique.
- `bg-diplomacy.png` : salle de négociation.

---

## 4. SVG à produire

### 4.1 Existants

- `assets/svg/bg-starfield.svg` : fond étoilé 1920×1080, nébuleuses douces.
- `assets/svg/ships-silhouettes.svg` : six silhouettes (cargo, chasseur, croiseur, cuirassé, bombardier, dreadnought).

### 4.2 À produire

- **Icônes de ressources** : métal, cristal, deutérium, énergie, reliques.
- **Icônes d'action** : construire, rechercher, améliorer, annuler, attaquer, espionner, coloniser, recycler, expédier, défendre.
- **Icônes de bâtiments** : 18 icônes, style géométrique.
- **Icônes de vaisseaux** : 17 silhouettes, réutiliser la planche existante.
- **Icônes de défenses** : 8 icônes.
- **Emblèmes d'empires** : 10 emblèmes, formes distinctes, couleurs par faction.
- **Badges de rang et de série** : 3, 7, 14, 30, 60, 100, 180, 365.
- **Icônes d'objets** : 13 objets, cadre commun, couleur par rareté.
- **Marqueurs de carte** : planète, lune, flotte, combat, débris, nid pirate, expédition.
- **Logo** : un mot-symbole simple, pas de texte généré.
- **Ornements** :coins, séparateurs, cadres de panneaux.

### 4.3 Règles SVG

- `viewBox="0 0 24 24"` pour les icônes, `currentColor`.
- Trait 1,5 à 2, pas de dégradé lourd.
- Pas de texte dans l'icône.
- Optimisation SVGO.
- Sprite `<symbol>` pour les icônes répétées, composants React inline pour les icônes critiques.
- Nommage : `icon-metal.svg`, `icon-attack.svg`, `emblem-xenar.svg`, `badge-streak-30.svg`.

---

## 5. Modèles 3D

### 5.1 Vaisseaux

- 3 modèles de base au début : chasseur, croiseur, capital.
- 6 à 9 modèles à terme, variantes de couleur par faction.
- 1 000 à 5 000 triangles par vaisseau.
- Un matériau par modèle, textures atlasées.
- Orientation +Z, +Y haut.
- GLB + Draco.

### 5.2 Planètes et décors

- 5 archétypes : tellurique, océanique, désertique, glacée, gazeuse.
- Lunes, astéroïdes, stations orbitales, défenses.
- Textures procédurales pour les planètes, pas de téléchargement lourd.
- Sources CC0 : Kenney, Quaternius, Poly Pizza.
- Textures NASA/ESO pour les fonds, pas pour les planètes jouables.

### 5.3 Budget

- Moins de 15 Mo de modèles.
- Moins de 50 000 triangles visibles.
- Moins de 150 draw calls.

---

## 6. Spritesheets

### 6.1 Liste

- `fx-explosion-small` : 8 frames, 256×256.
- `fx-explosion-large` : 16 frames, 512×512.
- `fx-engine-blue` : 6 frames, 128×128.
- `fx-engine-amber` : 6 frames, 128×128.
- `fx-shield-impact` : 8 frames, 256×256.
- `fx-debris` : 6 frames, 128×128.
- `fx-missile-trail` : 8 frames, 128×128.

### 6.2 Méthodes

1. Procédural (Canvas/Sharp) : recommandé pour les explosions, moteurs, impacts. Cohérent et gratuit.
2. Rendu 3D (Blender headless) : pour les effets liés aux modèles.
3. Génération d'image : pour explorer un style, puis découper et packer. Risque d'incohérence entre frames.

### 6.3 Format

- Atlas PNG/WebP + JSON.
- 2 048×2 048 maximum.
- Padding 2 px.
- WebP pour le web, PNG pour les sources.

---

## 7. Pipeline

```text
assets/
  raw/
    icons/          SVG sources
    models/         GLB et sources Blender
    textures/       PNG sources
    fx/             planches ou frames
  svg/              SVG prêts à l'emploi
  generated/        images raster générées
  reference/        images de référence, non livrées
  LICENSES.md
scripts/
  optimize-assets.ts
  slice-sheet.ts
  pack-atlas.ts
public/
  assets/
```

Commandes prévues :

```bash
pnpm assets:svg      # SVGO + sprite
pnpm assets:models   # gltf-transform, Draco, WebP
pnpm assets:fx       # découpe + atlas
pnpm assets:manifest # hash + manifest
```

---

## 8. Sources et licences

### 8.1 Images d'espace

- NASA Image and Video Library : https://images.nasa.gov (domaine public, vérifier les exceptions).
- NASA Scientific Visualization Studio : https://svs.gsfc.nasa.gov (domaine public).
- ESO Public Images : https://www.eso.org/public/images/ (CC BY 4.0, attribution).
- ESA/Hubble : https://esahubble.org/images/ (CC BY 4.0, attribution).
- Webb Space Telescope : https://webbtelescope.org/images (NASA/STScI, vérifier).
- Solar System Scope : https://www.solarsystemscope.com/textures/ (CC BY 4.0).

### 8.2 Fonds libres

- Unsplash : https://unsplash.com/s/photos/space (licence Unsplash, attribution non obligatoire mais appréciée).
- Pexels : https://www.pexels.com/search/space/ (licence Pexels).
- OpenGameArt : https://opengameart.org (vérifier chaque asset, CC0/CC BY/GPL).
- Wikimedia Commons : https://commons.wikimedia.org (vérifier chaque fichier).

### 8.3 Modèles 3D

- Kenney Space Kit : https://kenney.nl/assets/space-kit (CC0).
- Quaternius : https://quaternius.com (CC0).
- Poly Pizza : https://poly.pizza (CC0 ou CC BY selon le modèle).

### 8.4 Icônes

- Lucide : https://lucide.dev (ISC).
- Tabler Icons : https://tabler.io/icons (MIT).
- Game-icons.net : https://game-icons.net (CC BY 3.0).

Règle : chaque asset externe est noté dans `assets/LICENSES.md` avec source, auteur, licence, URL et modifications. Pas de licence claire, pas d'asset.

---

## 9. Style

- Palette : bleu nuit, cyan, ambre, rouge alerte.
- Low-poly lisible, silhouettes nettes.
- Planètes saturées, atmosphère fine, anneaux discrets.
- Interface en verre fumé, lignes fines, pas de skeuomorphisme.
- Les images générées servent d'ambiance ; les SVG portent l'information.

---

## 9bis. Carte 3D du Sprint 7 (procédurale, sans asset externe)

- La phase 7 n'utilise **aucun modèle GLB, aucune texture raster, aucun
  spritesheet** : soleils, planètes, lunes, ceintures et flottes sont des
  géométries procédurales (sphères, points, lignes, octaèdres) colorées par
  empire.
- Les positions sont déterministes (spirale de systèmes, orbites locales) et
  calculées depuis `world` ; la carte ne lit aucun fichier d'asset.
- Dépendance : `three` 0.187.0 (MIT), chunk `GalaxyMap3D` séparé de **148,76 Ko
  gzip** au build de mesure, base JS **129,76 Ko gzip** ; `@types/three` en
  développement seulement. Aucune licence d'asset à ajouter.
- Le post-processing est un shader maison (vignette + légère aberration
  chromatique), pas un pack externe.
- Les modèles low-poly CC0 de Kenney/Quaternius restent pertinents pour la phase
  8 (combat 3D) et les silhouettes détaillées, pas pour cette carte.

## 9ter. Combat 3D du Sprint 8 (procédural, sans asset externe)

- La phase 8 n'ajoute **aucun GLB, aucune texture raster, aucun spritesheet** :
  les escadrons sont des `InstancedMesh` (cône, cylindre, boîte, octaèdre), les
  lasers des segments, les boucliers des sphères transparentes et les
  explosions des particules. Les silhouettes sont déduites des catégories du
  catalogue (`kind` civil/combat, `role` écran/ligne/capitale/siège) ; aucune
  unité ni règle n'est inventée.
- `three` 0.187.0 (MIT) est partagé avec la carte 3D dans un chunk à la demande
  (`three.module`, 136,47 Ko gzip au build de mesure). Le chunk `CombatScene`
  pèse 9,70 Ko gzip ; la base reste sous 130 Ko gzip. `@types/three` reste en
  développement seulement.
- Aucune licence d'asset à ajouter. Les modèles low-poly CC0 restent une
  possibilité pour une passe graphique ultérieure, pas une dépendance du
  Sprint 8.

## 10. Prochaines étapes

1. Débloquer la génération raster (crédits image) ou générer les six images sur un autre outil.
2. Déposer les fichiers dans `assets/generated/` et mettre à jour le manifest.
3. Produire les 24 icônes SVG de la première fournée.
4. Choisir 3 modèles CC0 et les optimiser.
5. Produire les spritesheets procédurales.
6. Remplir `assets/LICENSES.md`.
