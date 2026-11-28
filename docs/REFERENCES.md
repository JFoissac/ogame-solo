# Références visuelles et fonds

Version 1 — 28/11/2026. Sources d'images, de fonds, de modèles et d'icônes, avec licences et usages.

Objectif : trouver vite des visuels de qualité, sans risque juridique, et savoir lesquels utiliser comme fond, comme référence ou comme asset final.

---

## 1. Règle de base

- Une image de référence ne se livre pas : elle sert à comprendre un style.
- Un asset final a une licence claire, une source et une attribution.
- Pas de Pinterest, Google Images, captures de film ou artwork OGame.
- Pas de logo, pas de texte, pas de visage identifiable sans autorisation.
- Chaque fichier entre dans `assets/LICENSES.md`.

---

## 2. Fonds d'espace

### 2.1 NASA

- **NASA Image and Video Library** : https://images.nasa.gov
- **NASA Scientific Visualization Studio** : https://svs.gsfc.nasa.gov
- **NASA Visible Earth** : https://visibleearth.nasa.gov
- Licence : domaine public américain, sauf exceptions (logo NASA, personnes identifiables, œuvres tierces).
- Usage : fonds de galaxies, nébuleuses, planètes, textures de référence.
- Requêtes utiles : `galaxy`, `nebula`, `deep field`, `Earth at night`, `Jupiter`, `Saturn rings`.

### 2.2 ESO

- **ESO Public Images** : https://www.eso.org/public/images/
- Licence : CC BY 4.0, attribution obligatoire.
- Usage : nébuleuses, voies lactées, champs d'étoiles.
- Qualité : très haute résolution, idéale pour des fonds 4K.

### 2.3 ESA / Hubble / Webb

- **ESA/Hubble** : https://esahubble.org/images/
- **Webb** : https://webbtelescope.org/images
- Licence : CC BY 4.0 pour ESA/Hubble ; NASA/STScI pour Webb, vérifier chaque image.
- Usage : fonds spectaculaires, références de nébuleuses.

### 2.4 Solar System Scope

- **Textures** : https://www.solarsystemscope.com/textures/
- Licence : CC BY 4.0.
- Usage : textures de planètes, étoiles, ciel.
- Attention : vérifier la résolution et l'équirectangularité pour les sphères 3D.

### 2.5 Banques généralistes

- **Unsplash** : https://unsplash.com/s/photos/space
- **Pexels** : https://www.pexels.com/search/space/
- Licence : usage gratuit, conditions à lire ; ne pas revendre l'image non modifiée.
- Usage : fonds d'ambiance, textures de poussière, lumières.
- Qualité variable : préférer les images sombres, peu chargées, sans watermark.

### 2.6 OpenGameArt et Wikimedia

- **OpenGameArt** : https://opengameart.org
- **Wikimedia Commons** : https://commons.wikimedia.org/wiki/Category:Outer_space
- Licence : variable, vérifier fichier par fichier.
- Usage : sprites, tuiles, fonds de jeu, images historiques.

---

## 3. Modèles 3D

- **Kenney Space Kit** : https://kenney.nl/assets/space-kit (CC0). Vaisseaux, stations, astéroïdes low-poly.
- **Quaternius** : https://quaternius.com (CC0). Vaisseaux, planètes, props.
- **Poly Pizza** : https://poly.pizza (CC0 ou CC BY selon le modèle). Recherche par mot-clé.
- **NASA 3D Resources** : https://nasa3d.arc.nasa.gov (domaine public, vérifier). Modèles de vaisseaux et de sondes.

Usage :

- Prototype : Kenney ou Quaternius, recoloration par faction.
- Style final : modèles maison ou retravaillés, pour éviter le look « kit ».
- Les modèles NASA sont réalistes ; les low-poly sont plus cohérents avec le style.

---

## 4. Icônes

- **Lucide** : https://lucide.dev (ISC). Icônes d'interface, 24×24.
- **Tabler Icons** : https://tabler.io/icons (MIT). Variété d'actions.
- **Game-icons.net** : https://game-icons.net (CC BY 3.0). Icônes de jeu, fantasy/sci-fi.
- **Font Awesome Free** : https://fontawesome.com (CC BY 4.0 pour les icônes, MIT pour le code). Vérifier les packs.

Usage :

- Les icônes de ressources et de vaisseaux sont dessinées maison pour être uniques.
- Les icônes d'action peuvent venir de Lucide/Tabler, puis être harmonisées.
- Toujours adapter le trait et la couleur au style.

---

## 5. Typographie

- **Space Grotesk** : https://fonts.google.com/specimen/Space+Grotesk (OFL). Titres, chiffres.
- **Rajdhani** : https://fonts.google.com/specimen/Rajdhani (OFL). Interface technique, chiffres.
- **IBM Plex Sans** : https://fonts.google.com/specimen/IBM+Plex+Sans (OFL). Texte long.
- **JetBrains Mono** : https://fonts.google.com/specimen/JetBrains+Mono (OFL). Nombres, logs.

Recommandation : Rajdhani ou Space Grotesk pour les chiffres, IBM Plex Sans pour le texte.

---

## 6. Inspirations d'interface

- **EVE Online** : densité d'information, fenêtres, cartes, sons.
- **Stellaris** : carte galactique, diplomatie, tooltips.
- **FTL** : lisibilité des systèmes, gestion de l'énergie.
- **OGame** : menus, files, rapports, architecture des ressources (mécaniques uniquement, pas les assets).
- **Dokkan Battle** : rituel quotidien, cadeaux, série, calendrier.

À ne pas copier : les visuels, les logos, les textes, les icônes et les layouts exacts.

---

## 7. Fonds à produire ou à acheter

### 7.1 Fonds générés (prompts dans ASSETS.md)

1. Key art du menu.
2. Galaxie.
3. Planète.
4. Combat.
5. Salle de guerre.
6. Planche de vaisseaux.

### 7.2 Fonds NASA/ESO à retravailler

- Nébuleuse bleu-vert pour le menu.
- Galaxie spirale pour la carte.
- Anneaux de Saturne pour l'écran planète.
- Champ d'étoiles pour les transitions.
- Voie lactée pour l'écran de fond.

Traitement recommandé :

```text
original → recadrage 16:9 → réduction de bruit → étalonnage bleu/cyan
→ vignettage → export WebP 2560×1440 → hash → LICENSES.md
```

Ne pas surcharger : un fond doit rester sombre pour que le texte et les icônes ressortent.

---

## 8. Procédure d'ajout d'un asset

1. Télécharger l'original.
2. Vérifier la licence sur la page source.
3. Noter : fichier, source, auteur, licence, URL, modifications.
4. Renommer selon la convention (`bg-*`, `icon-*`, `fx-*`, `ship-*`).
5. Optimiser (WebP, AVIF, SVG, GLB Draco).
6. Calculer un hash et l'ajouter au manifest.
7. Copier dans `public/assets/` seulement si la licence le permet.
8. Mettre à jour `assets/LICENSES.md`.

---

## 9. Requêtes de recherche utiles

```text
site:images.nasa.gov galaxy nebula
site:eso.org public images nebula
site:esahubble.org images galaxy
"CC0" space background nebula
"CC0" sci-fi spaceship low poly
site:kenney.nl space kit
site:quaternius.com spaceship
site:poly.pizza spaceship
site:opengameart.org space background
site:game-icons.net spaceship
```

---

## 10. Ce qu'il ne faut pas faire

- Prendre une image sur Google Images sans licence.
- Utiliser un artwork OGame ou Gameforge.
- Utiliser une capture d'EVE, Stellaris, FTL ou Dokkan.
- Garder un watermark.
- Utiliser un visage identifiable sans autorisation.
- Oublier l'attribution CC BY.
- Mélanger des styles incompatibles sans direction artistique.

---

## 11. Priorités

1. Débloquer la génération raster et produire les six images clés.
2. Choisir 3 fonds NASA/ESO et les retravailler.
3. Produire les icônes SVG de ressources et d'actions.
4. Choisir 3 modèles 3D CC0.
5. Produire les spritesheets d'effets.
6. Remplir `assets/LICENSES.md`.
