# Rapport — Refonte UX/UI (B0)

Date : 29/11/2026. Base : `62be649` (revue Sprint 3), avant Sprint 4.
Objectif : un joueur qui n'a jamais vu le jeu comprend en moins de 10 secondes ce qu'il
voit, quoi faire et où cliquer, et peut jouer la première heure sans documentation.

## Verdict

La refonte est livrée : accueil plein écran illustré, un seul bouton principal, tutoriel
interactif de 8 étapes, objectif conseillé sur chaque écran, glossaire, déblocage
progressif explicite, 58 illustrations SVG locales et favicon. Le parcours E2E complet
(accueil → tutoriel → mine → recherche → vaisseau → mission → rapport) passe.

Aucune règle de jeu n'a été inventée : seuls des libellés, de l'aide, des visuels et un
conseiller qui lit l'état existant ont été ajoutés.

## Ce qui a changé

### 1. Premier lancement

- `NewGame` devient un écran d'accueil plein écran : bannière illustrée, deux phrases
  (« Construisez des mines et des vaisseaux, recherchez des technologies et explorez la
  galaxie… »), et une seule action dominante : **Fonder mon empire**.
- Graine et empire ne sont plus imposés au premier regard : les options sont derrière
  « Choisir un autre monde ou un autre empire » (défaut graine 42, empire 0). L'import
  de sauvegarde reste secondaire.
- Le tableau de bord simplifié affiche les ressources, un objectif, l'action recommandée
  et les alertes. Les panneaux « Empire », « Rapports récents » et « Actions rapides »
  restent disponibles mais ne prennent plus la place de l'action principale.

### 2. Tutoriel interactif (8 étapes)

| # | Étape | Action réelle | Validation |
|---|---|---|---|
| 1 | Votre empire démarre ici | lire l'objectif | bouton « Suivant » |
| 2 | Construisez une mine | améliorer la mine de métal | file de construction non vide |
| 3 | Lancez une recherche | lancer Énergie/Combustion | `researchOrder` non nul |
| 4 | Construisez un vaisseau | construire dans le chantier | file ou vaisseau présent |
| 5 | Envoyez une mission | lancer une flotte | flotte du joueur en vol |
| 6 | Explorez la galaxie | ouvrir Galaxie | bouton « Suivant » |
| 7 | Lisez un rapport | ouvrir Rapports | bouton « Suivant » |
| 8 | Aide et glossaire | ouvrir l'aide | bouton « J'ai compris, terminer » |

- L'élément à cliquer est entouré (`tour__spotlight`) et la carte donne deux phrases
  maximum.
- « Passer le tutoriel » est toujours visible.
- « Revoir le tutoriel » est dans Aide et glossaire (touche `?`).
- Progression stockée par `(graine, empire)` dans `localStorage` : elle survit au
  rechargement, n'entre pas dans le hash du monde et ne rejoue pas les étapes validées.
  Une étape validée ne redevient jamais active si la file se termine (test E2E).

### 3. Une action principale, un conseiller

`apps/web/src/advisor.ts` calcule « Prochaine étape conseillée » à partir de l'état et
des aperçus : énergie, champs, file, chantier, recherche, vaisseaux, flottes. Le bouton
principal est mis en avant (`btn--primary`, `.objective`, `.next-step`). Les écrans
secondaires n'ont pas de bouton mort.

### 4. Vocabulaire et glossaire

- 27 entrées dans `glossary.ts` (métal, cristal, deutérium, énergie, champs, file,
  emplacement de flotte, carburant, soute, mission, débris, expédition, stationnement,
  rappel, astrophysique, ordinateur, laboratoire, chantier, nanites, stockage,
  production, puissance, alliance, renseignement, graine, hash, déterminisme).
- Chaque terme affiché de façon technique est un bouton focusable avec une infobulle
  d'une phrase (`.glossary-term`). L'aide liste le glossaire complet.
- Les sigles visibles ont été remplacés : « prod/cons » → « énergie », « M/C/D » →
  icônes et noms accessibles, « slots » → « emplacements de flotte ».

### 5. Déblocage progressif

- Les cartes verrouillées restent visibles mais portent « Verrouillé — » et le
  prérequis exact (`Prérequis : Usine robotique niveau 10, Technologie Ordinateur
  niveau 10`), au lieu d'un « Prérequis manquants » générique.
- Les bâtiments, recherches et unités non débloqués restent consultables ; leur bouton
  est désactivé et la raison est lisible.
- Aucune règle de déblocage n'a été ajoutée : les prérequis viennent du catalogue.

### 6. Illustrations et favicon

- **58 SVG** locaux dans `apps/web/public/assets/illustrations/` :
  - 4 ressources, 18 bâtiments (dont stockages distincts et silo), 17 vaisseaux,
    8 défenses, 8 missions, 7 bannières/états vides/emblèmes ;
  - générés par `scripts/generate-illustrations.mjs`, palette alignée sur
    `styles.css`, `<title>` accessible dans chaque fichier ;
  - aucun appel réseau, aucune dépendance, aucun raster.
- Intégrés dans : barre de ressources, cartes de bâtiment, cartes de recherche, cartes
  de vaisseau/défense, bannières Accueil/Galaxie/Empire/Rapports/Flotte, états vides.
- `favicon.svg` est lié dans `index.html` (+ `apple-touch-icon`). Le serveur répond
  `200 image/svg+xml` et une ressource absente répond `404` au lieu du fallback HTML
  (test unitaire serveur + test E2E).

### 7. Lisibilité et responsive

- Hiérarchie titres/corps, espacements, cartes avec illustration, conseiller lisible.
- Le test E2E vérifie l'absence de débordement horizontal à 390 px sur huit écrans.
- Axe (WCAG A/AA) : aucune violation critical/serious sur six écrans, l'accueil et le
  tutoriel.

## Preuves

| Commande / test | Résultat |
|---|---|
| `pnpm verify` | 249 tests / 28 fichiers, 0 échec |
| `pnpm build` | JS **124,60 Ko gzip** (< 130 Ko), CSS 4,70 Ko gzip |
| `pnpm test:e2e` | **10/10** + 2 captures ignorées hors `SCREENSHOTS` |
| `pnpm test:e2e:server` | 1/1 |
| Favicon (E2E) | 200, `image/svg+xml`, contenu `<svg>` |
| Favicon (unitaire serveur) | 200 + type correct + fallback SPA conservé pour les routes |
| Débordement 390 px | `scrollWidth <= innerWidth + 1` sur today/empire/buildings/research/shipyard/fleet/reports/galaxy |
| Axe accueil + tutoriel | 0 violation critical/serious |
| Axe six écrans | 0 violation critical/serious |

Captures avant/après, 1440 px et 390 px :
`out/preuves-ux/avant/` et `out/preuves-ux/apres/` pour Accueil, Tableau de bord,
Empire, Bâtiments, Recherche, Chantier, Flotte, Rapports.

Commande de régénération des captures :

```bash
SCREENSHOTS=apres pnpm exec playwright test apps/web/e2e/screenshots.spec.ts
```

## Tests ajoutés / adaptés

- `apps/web/e2e/onboarding.spec.ts` : favicon, absence de débordement à 390 px,
  parcours complet avec tutoriel, « Revoir le tutoriel » depuis l'aide.
- `apps/web/e2e/a11y.spec.ts` : accueil et tutoriel ajoutés au scan Axe.
- `apps/web/test/app.test.tsx` et `components.test.tsx` : nouveaux libellés
  (Fonder mon empire, Tableau de bord, Aide et glossaire).
- `apps/server/test/http.test.ts` : favicon SVG + fallback SPA.
- `apps/web/e2e/helpers.ts` : saut de tutoriel par `localStorage` pour les tests
  existants ; le tutoriel reste testé explicitement par le parcours complet.

## Choix et limites

- **Progression du tutoriel en `localStorage`**, pas dans `World` : c'est de l'état
  d'interface. Le mettre dans le monde aurait changé le hash et le déterminisme pour
  une préoccupation non simulée. Conséquence : la progression suit le navigateur, pas
  l'export JSON. C'est documenté dans D59.
- Les missions affichées restent `attack`, `transport`, `colonize` dans cette phase ;
  recyclage, expédition et stationnement arrivent au Sprint 4, avec leurs illustrations
  déjà présentes.
- Les captures sont des PNG de preuve, pas des assets du jeu ; les assets du jeu sont
  uniquement les SVG locaux.
- Le tutoriel ne force pas la navigation : si l'écran de l'étape n'est pas ouvert, la
  carte propose « Aller à l'écran ».
- Le glossaire est volontairement court et une phrase par terme ; il ne remplace pas
  une doc de game design.
