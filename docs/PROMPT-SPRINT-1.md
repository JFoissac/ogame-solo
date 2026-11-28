# Prompt de sprint 1 — interface de gestion jouable (phase 6, mode local)

> À coller tel quel dans l'agent de dev (Claude Code, Codex, Gemini CLI), ouvert à la racine de `C:\Bureau\Dev\ogame-solo`. Le prompt est autoportant : l'agent n'a pas besoin de notre conversation. Il reprend à l'identique les règles dures, l'orchestration et la posture du prompt de lancement ; il ajoute les corrections du Sprint 0 et le périmètre UI.

---

Tu reprends **Héritage Stellaire** (nom de travail), le jeu de stratégie spatiale solo inspiré d'OGame, après le Sprint 0. Le moteur headless tourne : économie, files, flottes, combat, 10 empires IA, 365 jours simulés, déterminisme prouvé. Il n'y a **aucune interface**. Ton sprint consiste à rendre le jeu jouable au menu, en local, sans serveur, sans 3D et sans LLM, après avoir corrigé trois défauts du Sprint 0 qui bloqueraient l'UI ou la rendraient fausse.

## 0. État vérifié au départ

Dépôt : `C:\Bureau\Dev\ogame-solo`, branche `master`, point de code `dd0e7af`. Les docs de ce sprint (`VERIFICATION-SPRINT-0.md`, `BACKLOG.md`, `PROMPT-SPRINT-1.md`, et le lien dans `PROMPT-PHASES.md`) sont ajoutés au-dessus ; s'ils ne sont pas encore commités, commit-les avant le premier incrément de code. Node ≥ 22.18, pnpm 10.34.5. Lis dans cet ordre :

1. `docs/PROMPT-SPRINT-1.md` (ce prompt).
2. `docs/VERIFICATION-SPRINT-0.md` : les mesures indépendantes, dont les trois défauts à corriger.
3. `docs/RAPPORT-SPRINT-0.md` : le compte rendu du sprint précédent.
4. `docs/BACKLOG.md` : ce qui est reporté, avec preuves et sprints cibles.
5. `docs/DECISIONS.md`, `docs/QUESTIONS.md` : les choix et les valeurs non sourcées.
6. `docs/UI.md` : wireframes, écrans, composants, tokens. C'est la référence de structure, pas un code à copier.
7. `docs/GAME-DESIGN.md`, `docs/DATA-ITEMS.md`, `docs/DEV-PLAN.md` : piliers, données, phases.
8. Le code : `packages/data`, `packages/sim`, `apps/cli`.

Preuves de l'état, à reproduire avant de toucher au code :

```bash
pnpm test          # 12 fichiers, 149 tests, 0 échec sur le dernier run
pnpm typecheck     # 0 erreur
pnpm lint          # 0 erreur
pnpm sim --seed 42 --days 365 --empires 10 --out out/baseline-ai-42.json
# hash 6767a2edc04d8061, ~4,1-4,5 s, 1 575 combats, 14 101 vaisseaux détruits,
# 22 colonies, 56 guerres, 0 erreur IA, 0 ressource négative
pnpm sim --seed 7 --days 365 --empires 10 --out out/baseline-ai-7.json
# hash 0264bf1af931246e
```

Deux runs de la même graine doivent être identiques au byte. Le rattrapage 18/18 est prouvé sur cette machine par `out/verify-catchup-multi.ts` ; ce script est gitignoré et doit être repris dans un fichier suivi (voir C2). Ne casse pas ce comportement.

Le test 365 jours de `pnpm test` est **instable** : 4,02 s, 4,993 s (7 ms sous le seuil), 5,234 s sous charge, et un run intermédiaire a échoué. C'est l'objet de C2 ; ne conclus pas à une régression moteur sur un run rouge isolé.

**Ce qui n'existe pas encore** : aucun `apps/web`, aucun serveur, aucun `docs/BACKLOG.md` avant ce sprint (il est maintenant créé), aucune CI hébergée, aucun empire joueur. `pnpm build` ne fait que `tsc --noEmit`.

**Décision de périmètre assumée** : le sprint 1 fait la **phase 6 (UI) avant la phase 5 (serveur)** du `DEV-PLAN.md`. Raison : obtenir une tranche jouable et valider le menuing avant d'ajouter le réseau. La couture est un port `GameSession` ; le serveur remplacera l'adaptateur local sans réécrire les écrans. Tu journalises cette inversion dans `DECISIONS.md` (D26) et tu ne commences pas la phase 5.

## 1. Mission

Construire **l'interface de gestion jouable en local**, avec un vrai empire joueur, une sauvegarde locale fiable et un rattrapage hors ligne. À la fin :

- `pnpm install && pnpm dev` ouvre le jeu dans le navigateur, sans CLI.
- Le joueur crée une partie (graine + empire), construit, recherche, produit des vaisseaux et des défenses, compose une flotte, l'envoie en attaque/transport/colonisation, lit les rapports.
- Il ferme l'onglet, revient, retrouve son monde avancé du temps réel écoulé et un rapport « pendant votre absence ».
- Il sauvegarde, exporte, importe, reprend. Aucune donnée n'est perdue silencieusement.
- L'empire joueur n'est **jamais** piloté par l'IA.

**Hors périmètre, explicitement** :

- Phase 5 : serveur, WebSocket, SQLite/PostgreSQL, auth, déploiement, 24/7 serveur.
- Phases 7 et 8 : Three.js, carte 3D, viewer de combat 3D, canvas.
- Phase 9 : LLM, DeepSeek/Gemini, messages générés.
- Phase 10 : cadeau quotidien, série, ordres, décret, secteur, objets, reliques, blueprints, titres, nids pirates.
- Toute nouvelle mécanique de jeu : lune, expédition, recyclage, stationnement, rappel de flotte, capture de planète, élimination, paix joueur, rapport d'espionnage. Si l'UI en a besoin, tu l'écris dans `BACKLOG.md` et tu **n'affiches pas** de bouton mort.
- Toute image raster, tout asset externe, toute police web, tout kit UI (MUI, Chakra, shadcn, Tailwind), toute librairie de router, d'état, de dates ou de graphes.

Si tu croises un besoin hors périmètre : tu l'écris dans `BACKLOG.md` avec l'impact, tu ne le codes pas au passage.

## 2. Corrections du Sprint 0 (avant l'UI)

Chaque correction est un incrément séparé, testé et commité. Ne mélange pas C1 et C3 dans le même commit : C1 doit prouver que l'IA existante ne change pas de comportement, C3 doit prouver le contraire sur le deadlock.

### C1 — Empire joueur (bloquant)

Aujourd'hui `createWorld` planifie `aiOps`, `aiStrategy` et `aiDiplomacy` pour les 10 empires (`packages/sim/src/state.ts` lignes 243-253). Si l'UI laisse le joueur choisir un empire, l'IA le pilote toutes les 30 à 60 minutes.

Contrat :

- `World` gagne `humanEmpireId: number | null`, sérialisé et hashé. `SimConfig` et `SimulateOptions` gagnent le même champ optionnel. `DEFAULT_CONFIG.humanEmpireId = null`.
- `createWorld` valide `0 <= humanEmpireId < empireCount` et **ne planifie aucun événement IA** pour cet empire.
- `Simulation.dispatch` ignore tout événement IA destiné à l'empire joueur, sans le replanifier (défense en profondeur pour une sauvegarde antérieure).
- **Puissance du joueur** : `lastPower` n'est mis à jour que par `runStrategy`, réservé aux IA. Sans correctif, la diplomatie de l'IA voit le joueur à 0 et le juge faible. Après `settle`, recalcule `lastPower` et `peakPower` du **seul** empire joueur avec la même formule que `runStrategy` (`planetPowerMilli` + `fleetPowerMilli`, extraite en helper `empirePowerMilli`), sans toucher aux IA. L'AI-only (`humanEmpireId = null`) reste identique.
- La CLI gagne `--player <id>` (défaut `null`). `pnpm sim --player 0` fonctionne ; un id hors bornes échoue avec un message clair.
- `world.saveVersion` passe à **2**. Aucune migration : il n'existe aucune sauvegarde navigateur avant ce sprint. Le chargeur refuse une autre version avec un message explicite.
- Le nouvel écran de partie liste les 10 empires ; le joueur en choisit un ; les 9 autres restent IA. Le nom et la personnalité de l'empire joueur sont affichés, mais l'IA ne les utilise pas.

Preuves obligatoires :

1. **Test d'autonomie** : graine 42, 10 empires, `humanEmpireId = 0`, 30 jours sans commande. L'empire 0 a `stats.shipsBuilt = 0`, `stats.defensesBuilt = 0`, `stats.attacksLaunched = 0`, toutes ses recherches à 0, ses files vides. Ses ressources ont évolué par accumulation, éventuellement par pillage subi : l'important est qu'il n'ait rien construit ni recherché. Au moins un empire IA a changé (bâtiment, recherche ou vaisseau). Aucune entrée de journal `construction`/`research` avec `empireId = 0`. L'empire 0 peut subir une attaque : ses vaisseaux peuvent diminuer, mais il n'en construit pas.
2. **Hash** : même graine, `humanEmpireId = 0` vs `null` → hash différent ; `humanEmpireId` invalide → exception.
3. **Non-régression IA** : avant C1, capture `out/baseline-ai-42.json` ; après C1, relance `--out out/after-c1-ai-42.json` avec `--player` absent. Compare `signals`, `totals` et `empires` : **identiques**. Seuls `humanEmpireId` et `saveVersion` diffèrent dans `finalState`, et le hash change. Si un chiffre diffère, tu as cassé l'IA existante : corrige avant de continuer.
4. **Goldens** : les hashes 30/90/365 jours changent à cause du champ hashé. Tu relèves les nouveaux, tu les mets dans `report.test.ts` et `determinism.test.ts`, et tu écris dans `DECISIONS.md` : « hash doré mis à jour pour le schéma v2, comportement IA identique prouvé par diff des métriques ». Tu ne « corriges » jamais un golden pour faire passer un test sans cette preuve.
5. **Puissance du joueur** : même graine, deux états synthétiques (joueur sans vaisseau vs joueur avec 10 000 vaisseaux) → `lastPower` du joueur diffère et la diplomatie de l'IA réagit différemment. L'AI-only (`humanEmpireId = null`) reste identique au baseline. Le test ne doit pas dépendre d'une attaque aléatoire : il vérifie `lastPower` et une décision de diplomatie à un instant fixé.

### C2 — Test de perf isolé

Le même code donne **4,02 s**, **4,993 s** (7 ms sous le seuil) et **5,234 s** sous charge ; un run intermédiaire a échoué sur 1 test, le seul test à seuil temporel étant celui-ci (`determinism.test.ts` ligne 99, `elapsed < 5000`). Une porte qui dépend du run n'est pas une porte.

Contrat :

- Retire l'assertion de temps de `pnpm test`. Garde dans le test les assertions de correction : hash doré, signaux non nuls, `aiDecisionErrors = 0`, aucune ressource négative.
- Ajoute `pnpm bench` : un script `tsx` (ou un fichier dédié) qui fait un warm-up, puis **3 mesures** de `simulate({ seed: 42, days: 365, empires: 10, snapshots: false })`, affiche les 3 temps, la médiane, le hash, le modèle de CPU, le nombre de cœurs, la RAM et la version de Node. Échec si la médiane dépasse **6 s** ou si les hashes diffèrent. 6 s est un plafond anti-régression 2×, pas un objectif ; la cible reste ≤ 5 s sur cette machine.
- `pnpm verify` = `typecheck` + `lint` + `test`. C'est la porte locale. Pas de faux workflow GitHub : le dépôt n'a pas de remote. Tu documentes cette limite dans `README.md` et `DECISIONS.md`.
- Le script de preuve 18/18 (`out/verify-catchup-multi.ts`) est gitignoré : recrée-le dans un fichier **suivi** (`scripts/verify-catchup.ts` ou `packages/sim/test/catchup-multi.test.ts`) et branche-le sur `pnpm verify:long` (ou `pnpm test:catchup`). La preuve doit être reproductible depuis un clone. Ne le mets pas dans `pnpm test` par défaut : 18 runs de 365 jours font ~72 s.
- Le test de 365 jours reste dans `pnpm test` (4 s, acceptable) mais sans chronomètre. `pnpm bench` se lance seul, jamais en parallèle de `typecheck`/`lint`.

### C3 — Deadlock IA en déficit énergétique avec champs pleins

Sur 10 ans, l'IA gèle et les combats s'arrêtent vers le jour 1 095. Cause exacte :

- `runOps` : si une seule planète de l'empire est en déficit, il ne fait que `maybeBuild` et sort (`ai/ops.ts` lignes 675-685).
- `maybeBuild` : en déficit, seule la centrale solaire et le stockage sont autorisés (ligne 206). La centrale ne peut pas être construite quand `availableFields = 0`, et le terraformeur est interdit par la même ligne.
- Résultat : champs pleins + déficit = aucun bâtiment possible, aucune recherche, aucune colonie, aucun raid. Les capitales des empires bloqués finissent à 163/163 champs et 27/32 planètes en déficit. Sur l'état final, 9 des 10 empires sont dans ce cas : un appel `runOps` sur chacun ne produit aucune nouvelle file, aucun raid.
- Le 10e empire (Cercle de Taygeta, 145 548 vaisseaux, 0 déficit) ne lance pourtant aucune flotte : c'est une passivité distincte, à traiter en B1/B2. C3 ne corrige que le deadlock ; ne prétends pas avoir rendu le monde vivant si le 10e reste passif.

Contrat, volontairement borné :

- Autorise le **terraformeur** dans la branche déficit quand `availableFields(planet) < 1` (ou toujours, si le scoring le garde prioritaire après la centrale). Ne change ni les seuils de personnalité, ni les coûts, ni l'équilibrage général.
- Ajoute un test synthétique : planète à 0 champ libre, déficit énergétique, prérequis et ressources du terraformeur satisfaits ; après une décision `aiOps`, la file contient un terraformeur (ou une centrale après terraformage). Vérifie que `checkBuilding` accepte le terraformeur avec `extraField`.
- Preuve longue : relance `pnpm sim --seed 7 --days 3650 --empires 10`. Compare avant/après : nombre de combats après le jour 1 095, champs des capitales, déficits finaux. Si le monde se débloque, tant mieux ; si les combats s'arrêtent encore, tu écris la cause restante dans `BACKLOG.md` (B2) et tu ne prétends pas avoir corrigé l'équilibrage.
- Si les goldens 30/90/365 changent à cause de C3, tu les mets à jour séparément, avec la preuve du diff et la date. Ne mélange pas avec C1.

### C4 — Outillage, backlog, décisions

- `docs/BACKLOG.md` existe déjà : tu le maintiens, tu y ajoutes ce que tu découvres, tu ne supprimes pas un item sans preuve.
- `DECISIONS.md` : D26 (inversion UI avant serveur), D27 (empire joueur et schéma v2), D28 (port de session et persistance locale), D29 (temps, hors ligne, échelle de debug), D30 (stack UI, zéro kit, zéro dépendance runtime ajoutée au moteur), D31 (bench et porte locale).
- `QUESTIONS.md` : départ du joueur (choix de l'empire), plafond de rattrapage (10 ans), sens de l'échelle de temps (debug seulement, hors ligne toujours ×1), réinitialisation/suppression, absence d'espionnage/paix/rappel.
- `README.md` : commandes (`dev`, `build`, `verify`, `bench`, `test:e2e`), structure `apps/web`, où vit la sauvegarde, limites connues, prochaine étape.
- `apps/web/README.md` : architecture UI, port `GameSession`, magasins, format de sauvegarde, comment tester, comment remplacer le local par le serveur plus tard.

### C5 — Honnêteté de l'UI

- Aucune fonctionnalité inventée. Pas de cadeau, pas de série, pas de bouton « Proposer la paix », pas de « Rappeler », pas de « Expédition », pas de « Recycleur », pas de 3D, pas de LLM.
- Une fonction absente n'est pas un bouton désactivé : elle n'est pas rendue. Le `BACKLOG.md` suffit.
- Le rapport final liste explicitement ce qui n'est pas fait et ce qui est simulé (rapport de retour, vision complète de la galaxie sans brouillard, combat agrégé).

## 3. Règles d'orchestration et posture

Reprends **à l'identique** les sections 3 (règles dures), 4 (orchestration par subagents), 5 (posture ultra critique) et 9 (definition of done) de `docs/PROMPT-LANCEMENT.md`. Les non-négociables :

- **Déterminisme** : même graine + mêmes commandes = même état, au hash près. Pas de `Math.random()`, pas de `Date.now()` dans `packages/sim`, pas d'itération non ordonnée qui change le résultat. Le test d'absence d'horloge doit couvrir `Date.now(`, `new Date(`, `performance.now(` et `Math.random(`.
- **Moteur pur** : `packages/sim` et `packages/data` restent sans DOM, sans I/O, sans dépendance runtime. L'UI ne réécrit aucune formule.
- **Spec d'abord** : chaque incrément a un contrat fermé, des tests d'acceptation, des non-goals. Un subagent qui reçoit « améliore l'UI » produit de la bouillie.
- **3 subagents maximum en parallèle**, fichiers disjoints, un seul propriétaire par fichier. Le **critic n'est jamais l'auteur**. Le lead relit chaque diff, lance les tests, vérifie le contrat. Un subagent qui dit « terminé » n'est pas une preuve.
- **Boucle** : plan → implémentation → tests → critique → correction → porte → commit. Trois tours maximum sur le même point, ensuite tu documentes le blocage et tu passes.
- **Posture** : à chaque revue, réponds aux 7 questions (justesse aux bornes, déterminisme, perf mesurée, erreurs, tests qui échouent si on casse, dette, spec). Classe en bloquant/majeur/mineur. Une porte ne passe qu'avec 0 bloquant et 0 majeur non documenté.
- **Git local seulement** : un commit par incrément validé, messages clairs, aucun push, aucun remote, aucune réécriture d'historique. Pas de suppression de fichier existant hors fichiers générés par toi.
- **Aucune dépendance sans justification** : une ligne par package dans `DECISIONS.md`. Le moteur reste à zéro dépendance runtime.

## 4. Contrats de l'interface

### 4.1 Stack et dépôt

- `apps/web` (package `@ogame/web`) : Vite + React + TypeScript strict. Pas de SSR.
- Dépendances runtime : `react`, `react-dom`, `@ogame/data`, `@ogame/sim`. Rien d'autre.
- Dépendances de dev autorisées, chacune justifiée : `vite`, `@vitejs/plugin-react`, `@types/react`, `@types/react-dom`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `fake-indexeddb`, `@playwright/test`, `@axe-core/playwright`, `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`. Pas de router, pas de state manager, pas de librairie de dates, pas de graphes, pas de Tailwind.
- Le `tsconfig.json` racine exclut `apps/web` (pas de DOM, pas de JSX) ; `apps/web/tsconfig.json` ajoute `lib: ["ES2023","DOM","DOM.Iterable"]`, `jsx: "react-jsx"`, `types: ["vite/client"]`. `pnpm typecheck` vérifie les deux.
- ESLint : active `react-hooks` et `jsx-a11y` sur `apps/web/**/*.tsx`, garde `no-explicit-any` et `no-non-null-assertion` (sauf tests).
- Vitest : les tests node existants restent ; les tests web tournent en `jsdom`. `pnpm test` lance les deux.
- Scripts racine : `dev`, `build` (typecheck + build Vite, pas seulement `tsc --noEmit`), `preview`, `verify`, `bench`, `test:e2e`. `sim`, `test`, `typecheck`, `lint` restent.
- Alias Vite vers les sources `@ogame/data` et `@ogame/sim`, comme `vitest.config.ts`. Le build doit fonctionner sans publier les packages.

### 4.2 Port de session

L'UI ne parle jamais directement aux mutateurs du moteur. Un seul port, asynchrone, remplaçable par un adaptateur serveur.

```ts
export interface GameView {
  version: number;
  world: World;
  playerEmpireId: number;
  selectedPlanetId: number;
  saveStatus: 'saved' | 'dirty' | 'saving' | 'error';
}

export type PlayerCommand =
  | { type: 'selectPlanet'; planetId: number }
  | { type: 'enqueueBuilding'; planetId: number; buildingId: BuildingId }
  | { type: 'cancelBuilding'; planetId: number; orderId: number }
  | { type: 'enqueueResearch'; researchId: ResearchId }
  | { type: 'cancelResearch' }
  | { type: 'enqueueUnit'; planetId: number; unitId: UnitId; count: number }
  | { type: 'cancelUnit'; planetId: number; orderId: number }
  | { type: 'launchFleet'; planetId: number; mission: 'attack' | 'transport' | 'colonize';
      target: { planetId: number | null; coord: Coord };
      ships: Partial<Record<ShipId, number>>; cargo: ResourcesMilli; speedPercent: number };

export type CommandResult =
  | { ok: true; at: GameMs }
  | { ok: false; code: CommandErrorCode; message: string };

export interface GameSession {
  getView(): GameView;
  subscribe(listener: () => void): () => void;
  command(command: PlayerCommand): Promise<CommandResult>;
  refresh(): Promise<void>;
}

export interface LocalGameSession extends GameSession {
  newGame(options: { seed: number; empireId: number }): Promise<void>;
  load(): Promise<LoadResult>;
  saveNow(): Promise<void>;
  exportSave(): Promise<string>;
  importSave(json: string): Promise<void>;
  reset(): Promise<void>;
  advanceBy(gameMs: number): Promise<void>; // tests, debug, E2E
}
```

- `getView()` retourne un objet **stable mis en cache**, remplacé seulement après une avance ou une commande. Sinon `useSyncExternalStore` boucle sur « getSnapshot should be cached ». Les composants se mémoïsent sur `version`, pas sur la référence du monde, qui est muté sur place.
- `command` valide avant de muter, attrape les exceptions du moteur et les traduit en `{ ok: false, code, message }`. Aucune exception ne remonte à React. Les codes sont stables (`REQUIREMENTS`, `RESOURCES`, `FIELDS`, `QUEUE`, `FLEET_SLOTS`, `FUEL`, `CARGO`, `TARGET`, `UNKNOWN`).
- Une commande échouée ne doit pas laisser de mutation partielle. Le moteur accru les ressources jusqu'à `nowMs` avant de vérifier : c'est admis, ce n'est pas une mutation de la commande. Tout le reste doit être atomique ; test dédié.
- Les composants peuvent importer les aides de lecture vraiment pures (`computePlanetEconomy`, `planetCapacity`, `usedFields`, `availableFields`, `shipEffectiveStats`, `fleetSlowestSpeed`, `distance`, `fuelCostMilli`, `flightTimeMs`) et les types. Ils n'importent jamais les mutateurs (`enqueueBuilding`, `enqueueResearch`, `enqueueUnit`, `launchFleet`, `cancelBuilding`, `cancelResearch`, `cancelUnit`).
- **Attention** : `checkBuilding`, `checkResearch` et `checkUnit` ne sont **pas purs**. Ils appellent `accruePlanet` jusqu'à `world.nowMs` avant de vérifier : c'est une mutation idempotente, pas une lecture. Ne les appelle pas dans le rendu d'un composant. La session les exécute après `refresh` et expose des options précalculées (`BuildOption[]`, `TechOption[]`, `UnitOption[]`) ou des méthodes `previewBuilding`/`previewResearch`/`previewUnit` ; les cartes lisent ces données. Le rendu React reste pur.
- Aucun composant ne calcule un coût, une production, une énergie, un temps de vol ou un carburant à la main. Si un aperçu de flotte manque, ajoute une fonction pure `previewFlight` dans le moteur, utilisée par `launchFleet` et par l'UI, avec un test d'égalité sur 50 cas ; ne duplique pas la formule.
- `refresh()` en local avance jusqu'à l'horloge murale ; en serveur, il récupérera l'état. L'UI ne connaît que `refresh()`.

### 4.3 Temps et rattrapage hors ligne

- Le temps de jeu (`world.nowMs`) est la seule autorité. L'horloge murale sert uniquement à calculer le delta à avancer.
- Partie neuve : `gameEpochWallMs = Date.now()` (affichage seulement). Chaque `refresh()` à ×1 avance de `nowWall - lastRefreshWall` ; à l'échelle de debug ×N, avance de `delta × N` **seulement quand l'onglet est visible**. Dès que l'onglet est caché, le delta suivant est traité comme hors ligne, donc ×1 : quitter un onglet en ×3600 ne doit pas faire sauter le monde de 150 jours.
- Au chargement, le delta hors ligne est **toujours ×1**, calculé depuis `savedAtWallMs`. Découpe en morceaux de 7 jours maximum, avec `await` et une barre de progression ; le hash final doit être identique à un seul `advanceTo`. Test avec une horloge factice sur 30, 90 et 365 jours.
- Horloge système en arrière : delta 0 + avertissement. Delta > 10 ans : plafonne à 3 650 jours + avertissement (le serveur enlèvera ce plafond).
- Échelles de debug : ×1, ×60, ×600, ×3600. Stockées dans les préférences UI, jamais dans le monde. Un badge visible quand ≠ ×1. Le hors ligne reste ×1 ; c'est écrit dans Réglages.
- Aucun `Date.now()` dans `packages/sim`. Le seul `Date.now()` de l'UI est dans la couche session/temps.

### 4.4 Persistance

- IndexedDB, base `heritage-stellaire`, magasin `saves`, clés `autosave` et `manual`. Pas de `localStorage` : le monde fait ~3,9 MB à 365 jours, plus le journal.
- Enveloppe de sauvegarde :

```ts
interface SaveEnvelopeV1 {
  schemaVersion: 1;
  savedAtWallMs: number;
  gameEpochWallMs: number;
  world: World;                 // world.saveVersion = 2
  humanEmpireId: number;
  lastSeenAtGameMs: number;
  selectedPlanetId: number;
  timeScale: 1 | 60 | 600 | 3600;
  commandLog: { at: GameMs; command: PlayerCommand }[];
}
```

- Validation au chargement : `schemaVersion`, `world.saveVersion`, `catalogVersion`, `humanEmpireId` cohérent avec `world.humanEmpireId`, `world.nowMs` entier positif, planète sélectionnée existante. Une sauvegarde corrompue affiche un message clair et propose l'import/export ; elle n'est **jamais** réinitialisée en silence.
- Écriture single-flight : si une écriture est en cours, marque « dirty » et réécris après. Autosave sur chaque commande réussie (debounce 2 s), toutes les 60 s si dirty, et sur `pagehide`/`visibilitychange`. Sauvegarde manuelle explicite. Taille affichée dans Réglages.
- Export JSON téléchargeable (`heritage-stellaire-<seed>-j<jour>.json`). Import par fichier, validation, résumé (graine, jour, empire, version catalogue, taille), confirmation avant remplacement. Réinitialisation : confirmation explicite, export proposé d'abord, suppression du magasin local, retour à l'écran de partie.
- Deux onglets : prends un verrou `navigator.locks` si disponible ; sinon, avertis et empêche l'écriture du second onglet. Aucune corruption silencieuse.
- Le journal de commandes est conservé pour l'audit et le replay ; il ne remplace pas la sauvegarde.

### 4.5 Écrans

La structure de référence est `docs/UI.md` (§2 à §11). Les blocs de rétention (cadeau, série, ordres, décret, secteur) et la 3D sont **retirés**. Chaque écran est accessible au clavier, a un titre, un état vide et un état d'erreur.

1. **Shell** : barre haute (ressources et énergie de la planète sélectionnée, date de jeu, sélecteur de planète, badge d'alertes, réglages), navigation gauche, panneau de contexte (files, 3 prochains événements, sélection), ticker. Raccourcis 1-9, 0 (Diplomatie), `S` (Réglages), `?`, `Échap`. Route dans le hash de l'URL, sans librairie.
2. **Aujourd'hui** : rapport de retour depuis `lastSeenAtGameMs` (attaques subies et lancées, combats, colonies, recherches et jalons de construction, pénuries), files en cours, 3 prochains événements, résumé de l'empire, alertes (flotte ennemie entrante, stockage plein, déficit énergétique). Pas de cadeau, pas de série, pas d'ordres. Bouton « Marquer comme lu ».
3. **Empire** : liste des planètes (coord, champs, température, énergie, production, stockage, vaisseaux, files), sélection, capitale marquée.
4. **Ressources** : mines métal/cristal/deutérium, centrale solaire, fusion, stockages ; niveau, production/h, énergie, coût, temps, raison de refus, construire/annuler ; bilan énergétique ; remplissage du stockage.
5. **Bâtiments** : usine robotique, nanites, chantier, laboratoire, terraformeur, entrepôt d'alliance si le catalogue le contient ; mêmes cartes, mêmes contrôles. Ne pas inventer de bâtiment.
6. **Recherche** : les 16 technologies groupées (économie, combat, expansion), niveau, effet du catalogue, coût/temps, prérequis, file unique, annulation avec remboursement. Le laboratoire effectif est le **meilleur laboratoire de l'empire**, pas forcément celui de la capitale ; l'afficher, et rappeler que le coût est payé sur la capitale.
7. **Chantier** : onglets vaisseaux/défenses ; quantité, coût/temps du lot, prérequis, file FIFO, annulation ; statistiques de base et effectives (structure, bouclier, attaque, soute, vitesse, carburant, tirs rapides). Les dômes sont uniques : le refus du moteur est affiché tel quel.
8. **Flotte** : vaisseaux de la planète, mission attaque/transport/colonisation (pas d'espionnage tant qu'il n'a pas de rapport), cible depuis la Galaxie ou une coordonnée, vitesse 10-100 %, cargaison pour le transport, aperçu distance/carburant/ETA/retour/soute, raisons de refus, envoi. Liste des flottes du joueur en vol et des flottes entrantes vers le joueur, avec ETA. **Pas de rappel** (non implémenté).
9. **Galaxie** : liste/table des 250 systèmes et des positions habitées (10 planètes au départ, 32 après un an dans le run de référence), filtre « habités / libres / les miens », recherche de coordonnée, sélection → Flotte. Affiche propriétaire, relation, coordonnée, date de colonisation, puissance estimée ; **pas** les défenses ni les vaisseaux exacts (pas d'espionnage). Pas de canvas. Note « vision complète, brouillard phase 4 ».
10. **Rapports** : journal filtré par type (combat, raid, colonie, construction, recherche, pénurie, jalon) et par « mes événements » par défaut ; liste des combats du joueur avec détail (vainqueur, rounds, pertes par type, débris, butin). Le détail tir par tir n'existe pas : l'écrire, pas l'inventer. Le monde conserve au plus 2 000 combats et 30 000 entrées de journal : l'afficher dans l'écran, sans laisser croire à un historique infini.
11. **Diplomatie** : table des relations du joueur (état, score, rancune, guerres, dernière évolution). Lecture seule ; note « actions joueur : phase diplomatie ».
12. **Réglages** : graine, empire, date de jeu, hash, taille de sauvegarde, statut d'autosave, sauvegarde manuelle, export, import, réinitialisation, échelle de temps, mouvement réduit, densité, version. Avertissement « sauvegarde locale, vider les données du site la supprime ».

Règle des 3 clics : construire un bâtiment, lancer une recherche, produire un lot, envoyer une flotte et lire un rapport se font en 3 clics maximum depuis l'écran courant. Tu produis un tableau d'audit dans le rapport final.

### 4.6 Direction visuelle

- **Console de bord dense, pas un dashboard SaaS.** Fond bleu-nuit, lignes 1 px, panneaux à angles légers (4 à 8 px), en-têtes en petites capitales, chiffres tabulaires alignés à droite, une seule couleur d'accent (cyan), ambre pour l'alerte, rouge pour l'hostile, vert pour le gain.
- Pas de dégradés, pas de glassmorphism, pas d'ombres portées, pas d'emoji, pas de cartes géantes avec un chiffre et une icône. La hiérarchie vient de la typographie, de l'alignement et des lignes.
- Tokens de `UI.md` §13 : `--bg-950 #050a14`, `--bg-900 #08111f`, `--bg-800 #0d1a2e`, `--panel`, `--line`, `--text`, `--muted`, `--cyan`, `--amber`, `--red`, `--green`, espaces 4/8/12/16/24, rayon 10. Le fond étoilé `assets/svg/bg-starfield.svg` est une texture à 10-15 % d'opacité, pas un hero.
- Typographie système uniquement : `"Bahnschrift", "DIN Alternate", "Roboto Condensed", ui-monospace, monospace` pour les chiffres, `Inter, system-ui, sans-serif` pour le texte. Pas de police web, pas de CDN. `font-variant-numeric: tabular-nums`.
- Icônes SVG inline 20/24 px, trait 1,5, une seule famille géométrique, pas de librairie. Onze icônes de navigation, trois de ressources, les actions principales.
- Formatage : `formatResource` (milli-unités → k/M/Md, valeur exacte en `title`/`aria-label`), `formatRate` (+12,4 k/h), `formatDuration` (2 h 14), `formatGameDate` (J12 · 14:32), `formatPercent`. Tests aux bornes 999/1000/1,5 k/1 M.
- Transitions 120-180 ms, `prefers-reduced-motion` respecté. Pas de rebond, pas d'animation décorative.
- Composants partagés et testés : `ResourceBar`, `NavItem`, `Panel`, `Stat`, `ProgressBar`, `QueueItem`, `DataTable`, `Modal`, `Tabs`, `Slider`, `Toggle`, `Toast`, `Ticker`, `PlanetSelector`, `BuildCard`, `TechCard`, `ShipCard`, `FleetComposer`, `RelationTable`, `EmptyState`, `ErrorState`.

### 4.7 Erreurs, états vides, chargement

- Chaque refus du moteur est visible : raison courte en français, toast ou inline, jamais une console silencieuse. Le monde ne change pas.
- États vides utiles : aucune flotte, aucune file, aucune recherche, aucun rapport, aucune colonie. Une phrase et l'action suivante, pas de lorem, pas d'illustration.
- Chargement : nouvelle partie, chargement, rattrapage, sauvegarde. Barre de progression pour le rattrapage, squelette ou libellé pour le reste. Pas d'écran blanc.
- Aucune stack trace à l'écran. Les erreurs techniques vont dans la console en dev uniquement.

### 4.8 Accessibilité et responsive

- HTML sémantique, labels, focus visible, navigation clavier complète, skip link, contrastes 4,5:1, `aria-live` pour les toasts et la fin du rattrapage, couleurs jamais seules.
- Desktop 1440×900 prioritaire, tablette 1024, mobile 390 pour Aujourd'hui, Rapports, files et flotte simplifiée. Pas de scroll horizontal.
- `axe-core` : 0 violation critical/serious sur le shell et 5 écrans principaux. Test Playwright + test composant.

### 4.9 Performance et bundle

- Bundle JS initial < 400 KB gzip. Affiche la taille dans le rapport ; au-delà, justifie ou coupe.
- Aucune tâche longue > 200 ms au chargement hors rattrapage (qui est découpé). Les interactions répondent en < 100 ms.
- Pas de `JSON.stringify(world)` par rendu, pas de `structuredClone` par tick. Sélecteurs mémoïsés par `version`.
- Liste de journal paginée (50 par page) ou virtualisée ; ne rends pas 5 000 entrées.
- Aucun appel réseau à l'exécution (hors serveur de dev). Aucune police, image ou script externe.

### 4.10 Tests

- `packages/sim` : C1 (autonomie, hash, non-régression), C3 (deadlock), absence d'horloge (`Date.now`, `new Date`, `performance.now`, `Math.random`).
- `apps/web/test` (Node/jsdom) : `format`, `session` (nouvelle partie, commandes, refus atomique, save/load, catch-up au hash, horloge en arrière), `store` (fake-indexeddb, autosave/manual, sauvegarde corrompue), `scenario-7d` (boucle scriptée de 7 jours), composants critiques (`ResourceBar`, `BuildCard`, `FleetComposer`, `Reports`, `Shell` clavier), `App` smoke.
- `scenario-7d` : nouvelle partie graine 42, empire 0 ; construire une mine, une centrale, une recherche, 10 chasseurs légers, envoyer une attaque ou un transport, avancer 7 jours, lire le rapport, sauvegarder/recharger au jour 3 et continuer. Le hash final est identique avec et sans sauvegarde/rechargement ; les niveaux, vaisseaux et entrées de journal attendus sont assertés ; le hash est épinglé après vérification manuelle du scénario.
- Playwright : 3 specs (nouvelle partie + construction + reload ; flotte + rapport ; axe sur 5 écrans), avec un pont dev-only `window.__game` pour avancer le temps sans attendre. Vérifie que `__game` n'existe pas dans le build de production.
- Captures : 8 écrans en 1440×900 et 2 en 390×844 dans `out/preuves-sprint-1/` (gitignoré), référencées dans le rapport. Si l'installation du navigateur Playwright échoue, tu le dis et tu fournis la commande exacte ; tu ne fabriques pas de capture.

## 5. Ordre de travail

1. Capture la baseline `out/baseline-ai-42.json` et `out/baseline-ai-7.json` au commit de départ.
2. **C1** empire joueur, tests, diff de non-régression, goldens, commit.
3. **C3** deadlock IA, test synthétique, run 10 ans, commit séparé.
4. **C2** bench/verify, retrait de l'assertion de temps, commit.
5. **C4** docs (BACKLOG déjà là, DECISIONS, QUESTIONS, README), commit.
6. Scaffold `apps/web`, tsconfig, Vite, ESLint, Vitest jsdom, tokens, shell statique.
7. Session + magasin mémoire + IndexedDB + nouvelle partie + save/load + rattrapage ; tests.
8. Écrans dans l'ordre : Ressources, Bâtiments, Recherche, Chantier, Empire, Flotte, Galaxie, Rapports, Aujourd'hui, Diplomatie, Réglages. Chaque écran a ses tests et son commit.
9. Scénario 7 jours, E2E, axe, captures, audit des 3 clics.
10. Portes, rapport final, arrêt.

Ne commence pas l'UI avant que C1 soit prouvé : une UI sur un empire piloté par l'IA est un faux livrable.

Si le temps manque, la priorité est la boucle quotidienne : Shell, Aujourd'hui, Ressources, Recherche, Chantier, Flotte, Rapports, Réglages. Bâtiments peut être un onglet de Ressources, Galaxie une liste simple, Diplomatie une table lecture seule. Si un écran de la porte B manque, la porte n'est **pas** franchie : tu le dis dans le rapport, tu ne maquilles pas un écran vide.

## 6. Portes d'acceptation

### Porte A — corrections moteur

- `pnpm test` vert, 149 + nouveaux tests, aucun chronomètre dans la suite.
- C1 : test d'autonomie vert, hash différent, non-régression IA identique (diff des métriques à zéro), puissance du joueur mise à jour, goldens à jour et documentés.
- C3 : test du terraformeur en déficit vert, run 10 ans remesuré, cause restante documentée si stagnation.
- `pnpm bench` : 3 mesures + médiane, hash stable, médiane < 6 s.
- `pnpm verify` vert.
- `pnpm verify:long` vert : rattrapage 18/18 reproductible depuis le dépôt, pas depuis `out/`.
- `pnpm sim --player 0` fonctionne ; id invalide refusé.

### Porte B — UI jouable

- `pnpm build` produit `apps/web/dist` ; bundle initial < 400 KB gzip (taille affichée).
- `pnpm dev` sert le jeu ; nouvelle partie → 7 jours de jeu → sauvegarde → reload → monde avancé, sauvegarde intacte, aucun message d'erreur console.
- `scenario-7d` vert, hash identique avec/sans reload.
- Les 11 écrans et le shell existent et fonctionnent ; les actions critiques sont à ≤ 3 clics (tableau d'audit).
- L'empire joueur ne reçoit aucun ordre IA après une journée simulée sans commande.
- Les flottes attaque/transport/colonisation partent, arrivent, reviennent et produisent un rapport ; les refus sont lisibles.
- Aucune formule dupliquée dans `apps/web` (revue + grep sur `Math.pow`, `Math.exp`, `Math.sqrt`, `1.1 **`).
- `axe` : 0 critical/serious sur le shell et 5 écrans ; parcours clavier complet du rituel quotidien.
- Aucun appel réseau runtime, aucune 3D, aucun LLM, aucun bloc de rétention, aucun bouton mort.
- Export/import : hash identique après aller-retour ; taille mesurée.
- Playwright : 3 specs vertes ; captures produites ou échec d'installation documenté.

### Porte C — honnêteté et clôture

- `docs/RAPPORT-SPRINT-1.md` : verdict, preuves chiffrées (commandes + résultats), écarts, findings classés, suivant.
- `docs/BACKLOG.md`, `DECISIONS.md`, `QUESTIONS.md`, `README.md`, `apps/web/README.md` à jour.
- Les limites sont dites : sauvegarde locale seulement, pas de serveur, pas de 3D, pas de LLM, pas de rétention, espionnage sans rapport, pas de rappel, pas de paix joueur, combat agrégé, IA encore omnisciente.
- Aucun TODO caché, aucun test qui ne peut pas échouer, aucun golden « corrigé » sans preuve.

## 7. Pièges connus

- Laisser l'IA jouer l'empire du joueur. Teste-le explicitement, pas seulement par lecture.
- Appeler `checkBuilding`/`checkResearch`/`checkUnit` dans le rendu : ce ne sont pas des lectures pures, ils règlent l'accumulation jusqu'à `world.nowMs`. Centralise-les dans la session et expose des options précalculées.
- Recalculer un coût ou un temps dans l'UI. Utilise les options de la session et les aides pures `computePlanetEconomy`, `planetCapacity`, `shipEffectiveStats`, `fleetSlowestSpeed`, `distance`, `fuelCostMilli`, `flightTimeMs`.
- Sérialiser le monde à chaque rendu, ou cloner l'état pour « simplifier ». Sélecteurs + version.
- Écrire 4 MB dans IndexedDB à chaque tick. Autosave débouncé, single-flight, pagehide.
- Utiliser `localStorage` : 5 MB, le monde fait déjà ~3,9 MB à 365 jours.
- Avancer le monde par frame ou oublier le découpage du rattrapage : le hash doit rester identique au saut unique.
- Mettre l'état UI (planète sélectionnée, échelle, last seen) dans le monde ou dans le hash.
- Modifier le moteur pour simplifier l'UI : adapte la session et les sélecteurs.
- Ajouter un bouton « Rappeler », « Paix », « Expédition », « Cadeau » parce que le wireframe les montre. Ils n'existent pas.
- Confondre « la porte passe » et « les tests passent » : un test qui ne peut pas échouer ne prouve rien.
- Lancer `pnpm test` en parallèle de `typecheck`/`lint` puis conclure à une régression de perf. Utilise `pnpm bench` seul.
- « Corriger » la stagnation à 10 ans en changeant les seuils d'IA sans preuve. C3 ne touche qu'au terraformeur ; le reste va dans B2.

## 8. Rapport et arrêt

À chaque porte, un compte rendu court :

- **Verdict** : ce qui est fait, prouvé par quelle commande et quel résultat chiffré.
- **Écarts** : ce qui diverge des docs, la décision et le fichier de décision.
- **Findings** : bloquants/majeurs/mineurs, avec impact.
- **Suivant** : le prochain incrément, en une phrase.

La porte C clôt le sprint. Tu produis `docs/RAPPORT-SPRINT-1.md`, tu laisses le dépôt propre et testé, et tu t'arrêtes. Tu ne commences ni la phase 5 (serveur), ni la phase 7 (3D), ni la phase 9 (LLM) de ta propre initiative.

Tu t'arrêtes et tu demandes seulement si :

- une contradiction de spec change le modèle de jeu et aucune hypothèse raisonnable ne tient ;
- une action est destructive ou hors périmètre (push, achat, suppression de données, déploiement) ;
- une information externe manque et aucune hypothèse ne tient ;
- la porte C est franchie : c'est une fin de mission, pas un blocage.

Dans tous les autres cas : choisis l'hypothèse la plus simple, documente-la, avance, prouve.

Commence par lire les documents, reproduire les mesures de la section 0, capturer la baseline, puis attaque C1. Ne demande pas si tu dois commencer : commence.
