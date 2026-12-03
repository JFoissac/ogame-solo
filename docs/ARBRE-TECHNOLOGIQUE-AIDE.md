# Aide & Arbre technologique

Ce document décrit l’écran `#/help`, son onglet « Arbre technologique » et la
façon de le maintenir quand le catalogue change.

## 1. Route et architecture

- `apps/web/src/screens/Help.tsx` : écran plein-cadre, onglets `tree`, `guide`,
  `glossary`. L’onglet est porté par `#/help?tab=tree|guide|glossary` et par
  défaut par l’arbre.
- `apps/web/src/components/TechTree.tsx` : plateau SVG + cartes HTML, zoom,
  déplacement, filtres, recherche, surbrillance amont/aval et panneau
  « Plan de déblocage ».
- `apps/web/src/techTree.ts` : moteur pur du graphe. Il ne dépend ni de React
  ni du stockage local ; il reçoit `World`, l’empire, la planète sélectionnée
  et éventuellement un catalogue.
- `apps/web/src/styles/help.css` : direction artistique de l’écran et du
  plateau.

Le bouton latéral « Aide et glossaire » et le raccourci `?` naviguent vers
`#/help`. Depuis `#/help`, `?` revient à l’écran précédent. L’ancienne modale
`<Modal>` a été supprimée de `Shell.tsx`.

## 2. Source de données unique

Le graphe est dérivé de `@ogame/data` :

| Famille | Source | Nombre |
| --- | --- | --- |
| Bâtiments | `catalog.buildings` | 18 (dont `llmCore`) |
| Recherches | `catalog.research` | 17 (dont `aiInference`) |
| Vaisseaux | `catalog.ships` | 17 |
| Défenses | `catalog.defenses` | 8 |

Aucun nœud, nom, coût ou prérequis n’est codé en dur. Les illustrations
passent par `illustration.ts` ; `building-llmCore` et
`research-aiInference` ont été ajoutées pour couvrir les deux entités qui
n’avaient pas encore d’asset.

### Liens

Pour chaque entité, les prérequis sont lus dans `prerequisites`, puis
complétés par les seuils implicites du jeu :

- recherche : `laboratory` du catalogue, comparé au niveau de laboratoire
  effectif de l’empire (réseau intergalactique compris) ;
- vaisseau ou défense : `shipyard`, comparé au chantier de la planète de
  contexte ;
- bâtiment lunaire : prérequis `{ kind: 'moon' }`, représenté par une étape
  « Lune » et non par un nœud.

Les doublons sont fusionnés en gardant le niveau le plus élevé. Le lien porte
ce niveau (`Niv. 4`).

## 3. Paliers I à VII

Le palier est calculé, pas saisi :

1. `depth` = plus long chemin depuis les racines sans prérequis (DSF mémoïsé,
   avec détection de cycle).
2. Les nœuds de profondeur 1 à 6 remplissent les paliers I à VI.
3. Le palier VII « Couronne » regroupe les fins de branche terminales :
   `jumpGate`, `deathstar` et `reaper`. Un nœud promu n’a aucun dépendant,
   donc aucune arête ne remonte vers la gauche.
4. Un garde-fou vérifie que `tier(from) <= tier(to)` pour chaque arête ; une
   promotion qui casserait la lecture gauche → droite est annulée.

Un test unitaire vérifie les 7 paliers non vides, l’absence de cycle et la
monotonie des arêtes.

## 4. États et plan de déblocage

Pour chaque nœud :

- **Acquis** : tous les prérequis sont remplis et le niveau/stock est > 0.
- **Déblocable** : tous les prérequis sont remplis, niveau/stock à 0.
- **Verrouillé** : au moins un prérequis direct manque ; la carte affiche le
  nombre de prérequis directs manquants.

`unlockingPlan(graph, key)` remonte récursivement les prérequis manquants
(directs et transitifs), déduplique par entité en gardant le niveau maximum,
puis trie par profondeur, palier et famille. Chaque étape affiche
`actuel / requis`, une barre de progression et un bouton vers l’écran où agir
(Bâtiments, Recherche, Chantier ou Flotte pour la Lune).

`descendantsOf` alimente la section « Débloque ensuite » ; `ancestorsOf`
alimente la surbrillance amont. Les deux sont calculés à la volée, sans table
parallèle à maintenir.

## 5. Interface

- Recherche instantanée, insensible aux accents et à la casse (« etoile »
  trouve « Étoile de la mort »), avec résultats cliquables et centrage.
- Filtres de catégorie : les entités exclues restent visibles en fantôme pour
  ne pas casser la lecture des prérequis.
- Filtres d’état : débloqués, prochains déblocables, verrouillés.
- Zoom molette, boutons `−`, `%`, `+`, « Tout ajuster », déplacement au
  glisser.
- Survol ou focus : chaîne amont en ambre, déblocages aval en émeraude, reste
  estompé.
- Navigation clavier : chaque carte est un bouton ; les flèches passent au
  nœud le plus proche dans la direction demandée.
- Panneau latéral : fiche, coût, état, plan de déblocage et déblocages
  suivants. Il est `sticky` en desktop et repasse sous le plateau en dessous
  de 1180 px.
- Légende et hint intégrés ; animations désactivées avec
  `prefers-reduced-motion` ou `html[data-motion='reduced']`.

## 6. Tests et vérifications

- `apps/web/test/techTree.test.ts` : 63 nœuds, 18/19/17/9, clés uniques,
  0 cycle, 7 paliers, monotonie des arêtes, plan `llmCore` (Labo + Ordinateur
  + Inférence IA), porte lunaire, disposition et recherche accentuée.
- `apps/web/e2e/help-tech-tree.spec.ts` : `#/help`, 60 cartes, assets
  `llmCore`/`aiInference` servis, recherche « etoile de la mort », plan de
  déblocage (Graviton, Chantier, Hyperespace), filtres fantômes, navigation
  vers Recherche et 0 erreur console.
- `apps/web/e2e/help-empty.spec.ts` et `keyboard.spec.ts` : ouverture
  plein-cadre, onglets, glossaire filtrable, retour avec `?`.
- `pnpm verify` (typecheck + lint + tests) et `pnpm build` doivent rester
  verts.

## 7. Entretien

Quand le catalogue change :

1. Ajouter l’entité dans `packages/data/src` et, si besoin, son illustration
   dans `assets/illustrations` + `illustration.ts`.
2. Vérifier `techTree.test.ts` : le nombre attendu et les paliers peuvent
   changer si une nouvelle chaîne est ajoutée.
3. Si un nouveau nœud terminal dépasse la profondeur 6, décider s’il rejoint
   la Couronne (aucun dépendant) ou décaler la règle de palier.
4. Relancer `pnpm verify` et le test E2E dédié.

Aucun secret, aucune donnée de sauvegarde et aucune règle de simulation ne
sont modifiés par cet écran.
