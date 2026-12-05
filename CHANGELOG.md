# Changelog — Héritage Stellaire (OgameSolo)

Toutes les évolutions notables consolidées sur `master` (`79160e4` → `684a1f7`).

## [2026-12-06] — Consolidation Évolution UI, 3D Actionnable, Responsive 2K/Mobile & Admin

### Gameplay & Simulation
- **Cascade multi-exemplaires D129** (`cf23623`) : support du mode `wave` (`exemplars.ts`, `rules.ts`, `commands.ts`, `previews.ts`) permettant de moderniser en cascade l'ensemble des exemplaires d'un bâtiment.
- **Drones de masse** (`cf23623`) : ajout des unités `miningDrone` et `combatDrone` dans `packages/data`, `formulas.ts`, `economy.ts` et `migrate.ts`.
- **Overclock 6 %** (`cf23623`) : bonus ponctuel déterministe (RNG isolé) avec retour visuel et sonore dans `AudioBridge.tsx`.
- **Micro-modules instantanés en 1 clic** (`cf23623`) : logique `modules.ts` et barre dédiée `MicroModulesBar.tsx` sur Bâtiments et Recherche.
- **Réglages admin & expéditions** (`48c6c1e`, `e64e45b`) : branchement des 4 réglages admin (D135) dans le simulateur, libellés français des commandes (`commandLabels.ts`) et réconciliation d'`expeditions.ts` (`rarityForRoll`, `scanBonusPct`, `cargoBonusPct`) avec le scénario 7 jours (`scenario-7d.test.ts`).

### Interface Jeu, Animations & Responsive (2K / Mobile)
- **Cartes `BuildingCard` & HUD spatial** (`6465370`) : cartes à 4 zones (`BuildingCard.tsx/.css`), Cœur Planétaire 3D SVG interactif (`PlanetaryCore.tsx`), nombres flottants (`FloatingNumbers.tsx`) et synthèse sonore combo/cascade (`SoundEngine.ts`).
- **Passe Animations UI** (`834a6d1`) : courbes `--ease-out` / `--ease-in-out` / `--ease-drawer`, entrées/sorties symétriques (Toast, drawer mobile, jalons `.milestone-banner`), popovers ancrés, modale, capsule orbitale 3D dans `DailyGiftModal.tsx`, burst radial pour les colis (`Ritual.tsx`), avec respect complet de `prefers-reduced-motion: reduce`.
- **Correctifs UI/UX Lots 1–5 & `ui-ux-corrections`** (`6465370`, `e9c99bb`, `8bb011f`) :
  - Portail React (`createPortal` sur `document.body`) pour `Modal` (corrige la modale `i` des bâtiments).
  - Label mobile unique `ACCUEIL` dans la barre basse et décalage `.nav`/`.context` sous la `topbar` 2 lignes à `1280px`.
  - Coordonnées de clic précises + compteur `data-pings` sur `PlanetaryCore`.
  - État `En modernisation` désactivé (TUTO-12), `TUTORIAL_ASSIST_MS` (TUTO-07), `ParisClock` dans Réglages et masquage de `.dash-band--queues` sur grand écran (DASH-06).
- **Cadrage 2K (`2560×1440`) & Mobile (`390×844`)** (`ca5d38e`) :
  - Cadrage centré du shell (`.layout` `max-width: 1720px`, `.layout--wide` `1840px`, `.topbar` et `.ticker` alignés).
  - Refonte d'agencement du Tableau de bord (`Today.tsx`) : `PlanetaryCore` côte à côte avec les 4 KPIs `2×2` et `À faire maintenant` (`.hs-today-hero`), plus `En attente` et `Ritual` en grille `50/50` (`.hs-today-secondary`).
  - Chips micro-modules en grille équilibrée, grilles bâtiments à 3 colonnes, écrans verrouillés centrés (`LockedScreen.tsx`), `Réglages` (`Échelle de temps` + `Zone dangereuse`) en grille `6 + 6`, et cellule `Énergie` sur 1 ligne nette.
  - Correction de `.layout.layout--wide` sur mobile/tablette et ancrage fixe en bas de la barre `.nav` (`0` débordement horizontal).

### Scènes 3D & Galaxie actionnable
- **Rendu 3D v2 & Passe 2** (`9e685c9`, `8764c0c`) : étoiles rondes, planètes texturées, anti-chevauchement des étiquettes (`labelLayout.ts`), sélection et actions en ≤ 2 clics sur Galaxie, Système et Combat (modes Cinématique / Analyse / Tactique, HUD compact, repli 2D si WebGL2 absent).
- **Galaxie 3D opérationnelle** (`5414836`) :
  - **Surbrillance joueur** : double anneau pulsant cyan/or + halo additif dans `GalaxyScene.ts`, étiquette `★ 1:X · … | Ma planète` accentuée dans `scenes.css` et bouton rapide `★ Ma planète (1:X)` dans `Galaxy.tsx`.
  - **Envoi de flotte & suivi** : actions directes depuis la vue Galaxie 3D (`Explorer`, `Espionner`, `Attaquer`, `Transporter`, `Stationner`, `Recycler`, `Coloniser`, `Expédition`) et panneau `Mes flottes & explorations` avec ETA et suivi caméra.
  - **Radar de détection réel** (`hasHostileDetection` / `isFleetDetectedByPlayer` dans `simTo3DAdapter.ts`) : flottes ennemies visibles uniquement avec `Technologie Espionnage ≥ 1` (effectif dès niv. `2`) ou une `Phalange de capteur` lunaire à portée.
  - **Diplomatie directe** (`Galaxy.tsx`) : déclaration de guerre, proposition d'alliance/paix et réponse aux propositions depuis le panneau Galaxie (avec rappel des prérequis si `Diplomatie artificielle` / `Comptoir diplomatique` manquent).

### Console d'administration (`admin.html`)
- **Refonte UX/UI** (`684a1f7`) : nouvelle architecture avec navigation latérale structurée (*Serveur* / *Monde actif*), traductions françaises IA/LLM (`aiLabels.ts`), amélioration des onglets `Ops`, `Mondes`, `LLM`, `IA` et `LiveOps`, icônes dédiées (`components/icons.tsx`) et conformité sémantique (`<nav className="adm-sidebar">`).

### Qualité, Tests & Build
- **Revue de code & React 19 Lint** (`9b52a86`, `2569494`) : suppression des assertions non-nulles `!` dans les tests et mise en conformité ESLint React 19 sur `Viewport3D.tsx` et `Galaxy.tsx`.
- **Couverture ajoutée** : `phase3-4b.test.ts`, `evolution.test.tsx`, `labelLayout.test.ts`, `galaxy-detection.test.ts`, `tuning-wiring.test.ts` et extension d'`admin.test.tsx`.
- **État vérifié (`76/76` fichiers · `727/727` tests Vitest PASS sur `apps/web`, `packages/sim`, `packages/data` ; `pnpm typecheck`, `pnpm lint` et `pnpm build` verts)**.
