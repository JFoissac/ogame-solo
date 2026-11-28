Tu reprends **Héritage Stellaire** (nom de travail), le jeu de stratégie spatiale solo inspiré d'OGame : temps réel ×1, campagne de plusieurs mois, 10 empires, économie, files de construction, flottes, combat, diplomatie. Le moteur headless et l'interface locale React sont livrés. Le monde tient 1 an, mais il **meurt lentement** : à 10 ans, les combats s'arrêtent vers le jour 855, 9 capitales sur 10 sont à 163/163 champs avec Nanites 0, et 27 planètes sur 32 sont en déficit énergétique. L'IA est encore **omnisciente**, sans mémoire, sans directeur et sans logistique.

Ton sprint consiste à livrer **l'IA v1 et le long game** : perception filtrée, mémoire bornée, planification économique qui ne se bloque pas, directeur anti-stagnation, alliances, logistique inter-planétaire, métriques par année et preuve sur 10 ans. L'interface doit continuer à fonctionner, les sauvegardes v2 doivent se migrer, mais tu n'ajoutes **aucun écran**, **aucun serveur**, **aucune 3D**, **aucun LLM**.

Ordre de grandeur : 3 à 5 semaines à temps partiel, 2 à 3 semaines à plein temps, selon le temps passé sur l'équilibrage du long game. Le code peut être écrit par des subagents ; la revue, les mesures et la décision restent au lead.

## 0. État vérifié au départ

Dépôt : `C:\Bureau\Dev\ogame-solo`, branche `master`, point de code `52869e5` (docs), code `874581e`, dépôt propre, aucun remote, aucun push. Node ≥ 22.18, pnpm 10.34.5.

Lis dans cet ordre :

1. `docs/PROMPT-SPRINT-2.md` (ce prompt).
2. `docs/RAPPORT-SPRINT-1.md` : le compte rendu du sprint précédent, avec les preuves.
3. `docs/RAPPORT-SPRINT-0.md` et `docs/VERIFICATION-SPRINT-0.md` : l'état du moteur.
4. `docs/BACKLOG.md` : B1 (IA v1), B2 (long game), B9 (élimination), B11 (migration), B14 (multi-onglets).
5. `docs/DECISIONS.md`, `docs/QUESTIONS.md` : D13 (pas de capture), D17 (pas d'alliance au Sprint 0), D19 (paramètres d'IA = hypothèses), D25 (limites du Sprint 0), D26-D35 (UI et sauvegarde).
6. `docs/DEV-PLAN.md` §Phase 4 et `docs/IA-ET-SIMULATION-PERSISTANTE.md` §3 (couches, mémoire, brouillard, directeur, performance).
7. `docs/GAME-DESIGN.md`, `docs/DATA-ITEMS.md`, `docs/UI.md` : piliers, données, écrans.
8. Le code : `packages/data`, `packages/sim`, `apps/cli`, `apps/web`.

### 0.1 Preuves à reproduire avant de toucher au code

```bash
pnpm install
pnpm verify
pnpm bench
pnpm sim --seed 42 --days 365 --empires 10 --out out/s2-baseline-365-42.json
pnpm sim --seed 7 --days 3650 --empires 10 --out out/s2-baseline-3650-7.json
pnpm sim --seed 42 --days 3650 --empires 10 --out out/s2-baseline-3650-42.json
pnpm verify:long
pnpm test:e2e
```

Résultats attendus au point de départ, d'après le rapport Sprint 1 :

- `pnpm test` : 186 tests, 19 fichiers, 0 échec.
- `pnpm typecheck` et `pnpm lint` : 0 erreur.
- `pnpm bench` : 4 151 / 4 540 / 4 359 ms, médiane 4 359 ms, hash `9d94eb5c441c73f0`.
- 365 j / graine 42 : ~4,2 s, 1 575 combats, 14 101 vaisseaux détruits, 22 colonies, 56 guerres, 0 erreur IA, hash `9d94eb5c441c73f0`.
- `pnpm verify:long` : 18/18 rattrapages identiques.
- `pnpm build` : 113,70 Ko gzip, `window.__game` absent du bundle.
- `pnpm test:e2e` : 3/3 specs.
- 7 jours UI : hash épinglé `8aec328832b0b46c`.
- 10 ans / graine 7 (rapport Sprint 1, C3 partiel) : ~42,9 s, 1 814 combats, dernier combat J855, 27/32 planètes en déficit, 9 capitales à 163/163 champs, `overflowLost` ~18,9 milliards d'unités, 810 guerres.

Si un chiffre diffère, tu le notes et tu cherches pourquoi avant de conclure à une régression. Ne « corrige » pas un golden pour faire passer un test.

### 0.2 Ce qui est réellement cassé

1. **B2 — stagnation à 10 ans, cause structurelle.** `runOps` retourne dès qu'**une** planète de l'empire est en déficit énergétique : plus de recherche, plus de colonie, plus de raid pour tout l'empire. Les plans de recherche plafonnent `computerTechnology` à 6-7 et `energyTechnology` à 6 (ou l'omettent) ; or la Nanite exige Ordinateur 10 et le Terraformeur exige Nanite 1 + Énergie 12. **Aucun plan de l'IA n'atteint ces prérequis.** Les capitales remplissent leurs 163 champs avant d'avoir la Nanite, et le Terraformeur devient inconstructible. Ce n'est pas un problème de seuils : c'est une impasse de planification.
2. **B2 — dominant passif.** Le 10e empire (Cercle de Taygeta, 169 k vaisseaux, 0 déficit) ne lance aucune flotte. La cause n'est pas prouvée : cible hors de portée de 6 000, personnalité prudente sans guerre, carburant, ou autre. Tu la diagnostiques avant de la corriger.
3. **B1 — IA omnisciente.** `maybeRaid` lit `planetPowerMilli` et `target.resources` de la cible réelle ; `runDiplomacy` lit `other.lastPower` sans mémoire. L'IA connaît les défenses, la flotte et les ressources du joueur. Aucune mémoire bornée, aucun directeur, aucune logistique.
4. **B1 — diplomatie sans alliances ni mémoire.** `RelationState` contient `alliance` mais aucun code ne l'utilise. Les scores ne montent pas durablement : la diplomatie applique surtout des baisses (guerre, attaques) et aucune dérive positive ne permet d'atteindre 50 ; une alliance est donc pratiquement impossible. Les retournements reposent sur des seuils, pas sur une mémoire.
5. **B9 — élimination bloquée par D13.** Aucune capture de planète ; un empire à zéro flotte survit. Une « élimination » sans transfert de planètes crée des planètes fantômes farmables. Ce sprint ne code pas une fausse élimination : il documente la question.
6. **Sauvegarde v2.** L'ajout d'état IA (intel, mémoire, plan, directeur) change le schéma. Sans migration, la partie locale du joueur casse. La migration v2 → v3 est dans ce sprint.

### 0.3 Ce qui n'existe pas encore

Aucun serveur, WebSocket, SQLite/PostgreSQL, auth, déploiement. Aucune 3D, aucun canvas, aucun asset raster, aucun LLM, aucun DeepSeek/Gemini. Aucun cadeau, série, ordre, décret, secteur, objet, relique, blueprint, titre, nid pirate. Aucune capture de planète, aucun rappel de flotte, aucun stationnement, aucun recyclage, aucune expédition, aucune lune, aucun rapport d'espionnage, aucune paix joueur. Aucune CI hébergée, aucun remote.

### 0.4 Décisions de périmètre

- **Phase 4 avant phase 5.** Le sprint complète l'IA et le long game avant le serveur. La couture `GameSession` reste intacte ; le serveur remplacera `LocalGameSession` au sprint suivant sans réécrire les écrans.
- **UI conservée.** Aucun nouvel écran, aucun redesign. Seules exceptions : migration de sauvegarde, filtres « Incident » et « Alliance » dans Rapports, avertissement de soft-lock des champs dans Ressources, note de la Galaxie sur la vision joueur. Chacune est testée.
- **Brouillard joueur hors périmètre.** Le joueur garde la vision complète de la galaxie. Le brouillard de ce sprint est celui des **IA** : elles n'ont que ce qu'elles ont observé. Le brouillard joueur (rapports, mémoire, vision partielle) est un item séparé, B15.
- **Élimination hors périmètre.** B9 reste ouvert ; voir §0.2 et C7 (`DECISIONS.md`, `QUESTIONS.md`). Pas d'écran de fin, pas de planète fantôme, pas de `alive = false` sans design de propriété.
- **Pas de nouvelle dépendance runtime.** Le moteur reste à zéro dépendance. Une dépendance de dev doit être justifiée en une ligne dans `DECISIONS.md`.
- **Git local seulement.** Un commit par incrément validé, aucun push, aucun remote, aucune réécriture d'historique.

## 1. Mission

À la fin du sprint :

- 10 empires IA perçoivent le monde avec leurs propres observations, se souviennent de ce qui leur est arrivé, et ne lisent plus l'état complet de leurs rivaux.
- L'économie ne se bloque plus : les empires réservent des champs pour la Nanite, atteignent Ordinateur 10 et Énergie 12, construisent le Terraformeur, gèrent l'énergie (solaire, fusion), le stockage et la pression des ressources.
- Un directeur déterministe empêche le monde de s'endormir sans offrir de ressources ni de flottes gratuites.
- Les IA forment des alliances, les rompent, se souviennent des trahisons, et se battent entre elles.
- Les colonies sont ravitaillées par transport interne ; les ressources ne saturent plus en silence.
- 10 ans simulés restent vivants sur au moins deux graines : combats après l'année 3, aucune impasse de champs, aucun empire figé, déficits énergétiques sous contrôle.
- Les sauvegardes v2 se chargent et se migrent sans perte ; l'interface, l'E2E, axe et le build passent toujours.
- Les preuves sont chiffrées, reproductibles, et les limites sont dites.

### Non-goals explicites

- Phase 5 : serveur, WebSocket, base, auth, 24/7, déploiement.
- Phases 7-8 : Three.js, carte 3D, viewer de combat, canvas.
- Phase 9 : LLM, API DeepSeek/Gemini, messages générés.
- Phase 10 : rétention, cadeaux, série, ordres, décret, secteur, objets, reliques, blueprints, titres, nids pirates.
- B3 rapport d'espionnage, B4 diplomatie joueur, B5 rappel/stationnement/recyclage/expédition/lune, B6 journal tir par tir, B9 élimination, B14 multi-onglets.
- Toute nouvelle mécanique de jeu non citée : tu l'écris dans `BACKLOG.md`, tu ne la codes pas au passage.

## 2. Travaux et contrats

Chaque incrément est séparé, testé, commité. Ne mélange pas un changement de schéma et un changement de comportement dans le même commit : on doit pouvoir attribuer chaque hash qui bouge.

### C0 — Baseline, diagnostic et explicabilité des raids

Objectif : prouver l'état et la cause exacte du dominant passif avant de corriger.

- Capture les runs de la §0.1 dans `out/` (gitignoré). Note les temps, hash, métriques par année, taille de sauvegarde.
- Ajoute un script **suivi** `scripts/diagnose-long.ts` ou une option `--diagnose` au CLI qui, sur un état final ou un run, affiche par empire : planètes, champs utilisés/disponibles, Nanite, Terraformeur, Énergie, Ordinateur, Robotique, ratio énergétique minimum, planètes en déficit, remplissage des stockages, vaisseaux, flottes, guerres, dernière flotte/dernier combat/dernière colonie, raisons de non-raid, cibles valides à portée.
- Si tu dois instrumenter `maybeRaid`, extrais une fonction **pure** `evaluateRaid(world, cat, empire): RaidDecision` qui renvoie la cible, les vaisseaux et une raison (`ok`, `no-origin`, `no-target`, `no-war-risk`, `too-strong`, `fuel`, `loot`, `cooldown`, `slots`, `ally`). `maybeRaid` l'appelle et agit si `ok`. Le script de diagnostic appelle la même fonction : une seule source de vérité, pas de prédicats dupliqués. Si l'extraction change le hash ou les métriques, tu l'isoles et tu le prouves identique.
- Diagnostic précis du dominant : combien de cibles dans 6 000, 12 000, 25 000 ; quelles relations ; quel risque de personnalité ; quel carburant ; quelle puissance estimée. Écris la cause dans le rapport.
- Aucun changement d'équilibrage dans C0. Commit du script/diagnostic seul.

Preuve : le tableau de diagnostic dans `docs/RAPPORT-SPRINT-2.md` nomme la cause du dominant (pas « probablement »), et les runs de base sont reproductibles.

### C1 — Schéma v3 et migration, IA inchangée

Objectif : ajouter tout l'état nécessaire sans changer une seule décision.

Contrat :

- `World.saveVersion` passe à **3**. `World` gagne :
  - `ai: { perception: 'estimated' | 'full'; director: boolean }` (hashé, sérialisé), défaut `estimated` + `true`.
  - `director: { lastRunAt: GameMs; lastIncidentAt: GameMs | null; incidents: number }`.
- `Empire` gagne :
  - `intel: Record<string, EmpireIntel>` (vide au départ, rempli par la perception en C2).
  - `memory: MemoryEntry[]` (vide, borné à 5).
  - `plan: EmpirePlan | null`.
  - `foundedAt: GameMs` (0 à la création, conservé par la migration) : sert à la protection de début, distinct de `colonizedAt` des planètes.
  - `lastFleetAt`, `lastCombatAt`, `lastColonyAt`, `lastTransportAt: GameMs | null`.
- `Relation` gagne `lastBetrayalAt: GameMs | null` (hashé, sauvegardé, `null` par migration). La règle « pas d'alliance pendant 60 jours » ne doit pas dépendre d'une entrée de mémoire bornée à 5, qui peut être évincée ; elle lit ce champ durable.
- Types proposés (adapte les noms si le code l'exige, pas la sémantique) :

```ts
export interface PlanetIntel {
  planetId: PlanetId;
  observedAt: GameMs;
  militaryPower: number; // planetPowerMilli au moment de l'observation
  resources: number;     // totalResourceValue au moment de l'observation
}

export interface EmpireIntel {
  empireId: EmpireId;
  power: number;   // score militaire public, rafraîchi à la stratégie
  planets: number; // nombre de planètes public
  updatedAt: GameMs;
  planetsIntel: Record<string, PlanetIntel>; // max 12, éviction du plus ancien
}

export type MemoryKind =
  | 'attacked'
  | 'attackedBy'
  | 'war'
  | 'peace'
  | 'betrayal'
  | 'raidWon'
  | 'raidLost';

export interface MemoryEntry {
  at: GameMs;
  kind: MemoryKind;
  otherId: EmpireId | null;
  planetId: PlanetId | null;
  magnitude: number;
}

export type PlanGoal = 'fields' | 'energy' | 'economy' | 'military' | 'expand';

export interface EmpirePlan {
  goal: PlanGoal;
  since: GameMs;
}
```

- `createWorld` initialise `intel` pour tous les rivaux (puissance 0, 1 planète, `updatedAt = 0`), `memory = []`, `plan = null`, `foundedAt = 0`, timestamps à `null`, `lastBetrayalAt = null` dans chaque relation, `ai` depuis `SimConfig`, et `director` à `{ lastRunAt: 0, lastIncidentAt: null, incidents: 0 }`.
- `SimConfig` gagne `aiPerception?: 'estimated' | 'full'` et `aiDirector?: boolean` ; `DEFAULT_CONFIG` = `estimated`, `true`. `createWorld` les copie dans `World.ai`.
- Le CLI gagne `--ai-perception estimated|full` (défaut `estimated`) et `--no-director`. `--ai-perception full` est un mode **debug/A-B uniquement**, jamais exposé dans l'UI ; il restaure l'ancienne lecture omnisciente pour comparer.
- Migration `packages/sim/src/migrate.ts` : `migrateWorld(raw: unknown): { world: World; warnings: string[] }`. v2 → v3 ajoute les champs avec les défauts ci-dessus. Refuse toute autre version avec un message clair. Aucune perte de partie : planètes, files, flottes, recherches, relations et journal restent intacts ; la mémoire IA commence vide (elle n'existait pas). Une sauvegarde v2 migrée passe l'IA en mode `estimated` : c'est un changement de comportement voulu, pas une perte de données ; documente-le.
- L'UI (`apps/web/src/session/save.ts`) accepte `world.saveVersion` **2** (migre) et **3** ; refuse 1 et 99 avec un message explicite. Le schéma d'enveloppe reste `schemaVersion: 1`.
- Aucune décision IA ne lit encore `intel`, `memory`, `plan`, `ai` ou `director`. Les métriques `signals`, `totals` et `empires` doivent être **identiques** au baseline sur 30/90/365 jours ; seuls les champs de schéma et le hash changent.
- Goldens : tu relèves les nouveaux hashes 30/90/365 et le hash UI 7 jours, tu les mets à jour avec la preuve « schéma v3, comportement IA identique par diff des métriques ». Tu ne touches pas aux valeurs de jeu.

Preuves :

1. Un monde v2 synthétique (construit dans le test en retirant les champs v3 d'un monde 30 jours) se migre et se recharge ; hash stable après migration + reload ; aucune planète, file ou flotte perdue.
2. Un monde `saveVersion: 1` et un `saveVersion: 99` sont refusés.
3. `pnpm sim --seed 42 --days 365 --empires 10` : métriques identiques au baseline, hash différent uniquement par le schéma.
4. `pnpm test`, `typecheck`, `lint`, `test:e2e` verts.
5. Commit séparé : `C1: schéma v3, migration v2→v3, IA inchangée`.

### C2 — Perception, mémoire et raids non omniscients

Objectif : l'IA ne voit plus l'état complet ; elle estime, se souvient et apprend par les combats.

Contrat :

- **Perception** : une IA peut toujours lire ses propres planètes, ses propres flottes et les informations publiques (coordonnées, propriétaire, nombre de planètes, score militaire `lastPower`). Elle ne lit **jamais** les défenses, les vaisseaux ou les ressources d'une planète étrangère pour décider. Les seules sources d'intel sur une planète étrangère sont :
  - une attaque arrivée sur cette planète (avant et après le combat),
  - une mission d'espionnage arrivée (l'IA n'en envoie pas encore ; le joueur non plus n'a pas de rapport, B3),
  - une observation directe déjà stockée, qui vieillit.
- `runStrategy` rafraîchit `intel[other].power` depuis `other.lastPower` (score public) et `planets` depuis le nombre de planètes, à chaque décision de stratégie. Pas de lecture de défenses.
- `handleFleetArrival` met à jour l'intel :
  - avant le combat d'attaque, l'attaquant enregistre `militaryPower` et `resources` de la cible ;
  - le défenseur enregistre une mémoire `attackedBy` avec la puissance de la flotte attaquante ;
  - après le combat, l'attaquant réenregistre la cible (survivants, ressources restantes) et les deux camps ajoutent `raidWon`/`raidLost` ;
  - une sonde d'espionnage met à jour l'intel de l'envoyeur, sans changer le journal du joueur (B3 non traité).
- **Bornes** : `planetsIntel` max **12** entrées par rival, éviction du plus ancien `observedAt` (égalité départagée par `planetId`) ; `memory` max **5** entrées par empire, éviction de la plus ancienne. Aucun tableau non borné.
- **Estimation de puissance d'une planète** (`estimatePlanetPower`) :
  - intel de moins de 2 jours : `militaryPower × 1,15` ;
  - intel de 2 à 7 jours : `militaryPower × (1,15 + 0,05 × âgeEnJours)` ;
  - intel plus vieux : `militaryPower × 1,5` ;
  - aucune intel : `intel.power / max(1, intel.planets) × 1,2`.
  - Ces coefficients sont des **hypothèses de simulation** (D19), pas des règles OGame. Documente-les.
- **Estimation de butin** : si l'intel existe, `min(capacité × 1000, max(5 000, resources × 0,5))` ; sinon `capacité × 1000 × 0,25`. Le butin réel n'est connu qu'après le raid. Documente.
- `maybeRaid` :
  - n'appelle plus `accruePlanet` ni `planetPowerMilli` sur une planète étrangère ;
  - utilise `estimatePlanetPower` et `estimateLoot` ;
  - ignore les alliances (`relation.state === 'alliance'`) ;
  - applique une **protection de début** : aucune attaque IA contre un empire dont `world.nowMs - foundedAt < 7 jours` (tous empires, y compris le joueur). C'est une hypothèse de game design, documentée ; elle s'applique à toute attaque IA, guerre comprise. Le joueur peut attaquer quand il veut.
  - conserve les règles de portée, de carburant, de slots et de cooldown, mais rend la portée dépendante de la technologie Ordinateur : `6 000 + 300 × computerTechnology` (plafond 12 000). Hypothèse à documenter.
- **Mémoire utilisée, pas décorative** :
  - `runDiplomacy` refuse la paix pendant 30 jours après une `betrayal` impliquant l'autre empire ;
  - une `raidLost` de moins de 14 jours contre un empire rend les nouvelles déclarations de guerre contre lui moins probables tant que `powerRatio < 1,5` ;
  - une `attackedBy` de moins de 7 jours augmente la probabilité de guerre/raid de représailles (deterministe, `mix32`).
- `runDiplomacy` utilise `intel.power` (score public mémorisé) au lieu de `other.lastPower` pour le ratio de puissance. Le score public peut être vieux de 6 à 12 h : c'est voulu.
- **A/B obligatoire** : `--ai-perception full` doit reproduire l'ancien comportement (lecture réelle) pour comparer. En mode `estimated`, aucune lecture réelle ne doit subsister. Un test/grep doit le prouver.
- Goldens : le comportement change volontairement ; tu relèves les nouveaux hashes 30/90/365 et tu écris un tableau des métriques avant/après. Le 365 jours doit encore produire au moins **1 guerre et 20 combats** ; si la perception tue toutes les guerres, tu ajustes les marges, tu ne supprimes pas le brouillard.

Preuves :

1. Test « pas de lecture réelle » : intel enregistrée, puis défenses/ressources de la cible modifiées ; la décision de raid reste celle de l'intel (même résultat), et `estimatePlanetPower` ne change pas. Après une attaque, l'intel est mise à jour.
2. Test mémoire : 6 entrées → 5 conservées, la plus ancienne évincée ; une trahison bloque la paix 30 jours ; une `raidLost` écarte une cible récente.
3. Test protection : aucune attaque IA sur un empire de 2 jours ; attaque possible à 8 jours.
4. Test A/B : `full` et `estimated` donnent des histoires différentes, mais `estimated` produit encore des guerres et des raids.
5. `pnpm verify:long` 18/18 ; hash stable au reload.

### C3 — Planification économique long terme (B2)

Objectif : casser l'impasse champs/Nanite/Terraformeur et empêcher le monde de se figer.

Contrat :

- **Plus de retour global en déficit.** `runOps` ne retourne plus dès qu'une planète est en déficit. Le déficit est traité **par planète** : `maybeBuild` priorise l'énergie sur la planète concernée, mais la recherche, la colonisation et les raids de l'empire continuent selon les règles ci-dessous. C'est la cause principale de la stagnation : une seule planète en déficit gelait tout l'empire.
- **Plan persistant** : `runStrategy` choisit `EmpirePlan.goal` :
  - `fields` si `availableFields(planète) <= 12` ou `usedFields / champs >= 0,85` sur la capitale ;
  - `energy` si le ratio énergétique est < 1 sur au moins une planète ;
  - `military` si la posture est `raid`/`defend` ;
  - `expand` si une colonie est possible et les champs sont sains ;
  - `economy` sinon.
  Le plan ne change pas plus d'une fois par jour, sauf urgence (`availableFields < 1`, déficit critique, attaque). Il influence le scoring, il ne le remplace pas.
- **Réserve de champs** : tant que `naniteFactory < 1`, réserve **3 champs libres** (Robotique 10 + Nanite + Terraformeur) ; tant que `terraformer < 1`, réserve **1 champ** après la Nanite. `scoreBuilding` ne propose plus de bâtiment qui consomme un champ quand `availableFields <= réserve`, sauf la **chaîne de prérequis** (Robotique 10, Laboratoire si Ordinateur 10 manque, Nanite, Terraformeur) et la centrale solaire **si** elle ne fait pas passer sous la réserve (sinon, la centrale attend le Terraformeur). Le but : ne jamais atteindre 163/163 avec Nanite 0.
- **Chaîne de prérequis** : quand le plan est `fields`, l'IA priorise dans l'ordre :
  1. `roboticsFactory` 10 (bâtiment) ;
  2. `computerTechnology` 10 (recherche) ;
  3. `energyTechnology` 12 (recherche) ;
  4. `naniteFactory` 1 (bâtiment) ;
  5. `terraformer` 1+ (bâtiment).
  Les plans de recherche existants doivent inclure ces cibles : `computerTechnology` 10 et `energyTechnology` 12 pour **toutes** les personnalités, pas seulement le mineur. Le plan `fields` les place en tête ; sinon elles restent dans l'ordre normal.
- **Énergie** : ajoute `fusionReactor` aux candidats de construction et au scoring. Il est prioritaire quand le ratio est < 1,1, que `energyTechnology >= 3`, que le deutérium est suffisant et que la production de deutérium couvre la consommation. Sinon, centrale solaire. En déficit, la recherche `energyTechnology` reste autorisée : c'est elle qui débloque la fusion et le Terraformeur.
- **Recherche continue** : quand tous les objectifs du plan de personnalité sont atteints, `selectResearch` choisit une technologie répétable (énergie, armes, blindage, bouclier, combustion, impulsion, hyperespace) avec une cible qui monte d'un niveau tous les 2 ans, plafonnée à 20. Sans ce fallback, l'IA arrête toute recherche après 2 à 3 ans. Hypothèse à documenter.
- **Stockage et pression** : construis les stockages à 80 % de remplissage, pas 85 %. Si les champs sont pleins et le stockage sature, priorise Terraformeur/Nanite ; si aucune construction ne peut absorber, autorise un raid de pression même si `risk < 0,5`, à condition qu'une cible valide existe, que le carburant est là et que le dernier raid date de plus de 24 h. Documente.
- **Dominant passif** : corrige la cause exacte trouvée en C0. Si c'est la portée, la règle de portée de C2 s'applique. Si c'est `risk < 0,5` sans guerre, le directeur (C4) ou la diplomatie doit créer une occasion. Si c'est le carburant, l'économie doit produire/économiser du deutérium. Ne change pas les seuils de personnalité sans preuve.
- **Goldens** : chaque sous-incrément (champs, énergie, recherche) a son commit et son re-pin de hash avec diff de métriques. Ne mélange pas « réserve de champs » et « fusion » dans le même commit.

Preuves :

1. Test synthétique : planète à 161/163 champs, Robotique 10, Ordinateur 10, ressources suffisantes, Nanite absente → `maybeBuild` met la Nanite en file, pas une mine. Même test à 160/163 avec Robotique 9 : la Robotique 10 passe avant la mine, puis la Nanite, puis le Terraformeur ; la réserve de 3 empêche de consommer le dernier champ avant la chaîne.
2. Test synthétique : planète à 0 champ, déficit, Nanite 0, Énergie 12 non atteinte → l'IA ne se contente pas d'attendre ; elle construit la centrale si possible ou recherche l'énergie, et ne gèle pas les autres planètes.
3. Test fusion : déficit, Énergie 3, deutérium disponible → fusion proposée/construite ; sinon centrale.
4. Test fallback : tous les objectifs du plan atteints → une recherche répétable est choisie, pas `null`.
5. Test 10 ans graine 7 et 42 : aucune capitale avec `availableFields < 1 && naniteFactory === 0` à un snapshot annuel ; au moins 5/10 empires ont Nanite 1 ou Terraformeur 1 à l'année 5 ; au moins 7/10 à l'année 10 ; déficits finaux < 20 % des planètes, 0 critique ; `overflowLost` réduit d'au moins 50 % vs baseline.
6. 365 jours : au moins 1 guerre et 20 combats ; hash re-pin documenté.

### C4 — Directeur, diplomatie mémorisée et alliances

Objectif : un monde qui ne s'endort pas, des retournements crédibles, des alliances qui existent et se brisent.

Contrat directeur :

- Nouvel événement `director` planifié à J7 puis tous les 7 jours. `World.director` est hashé et sauvegardé. Il tourne pour le monde entier, jamais pour décider à la place du joueur.
- Détection de stagnation : aucun combat global depuis 14 jours, ou au moins 3 empires sans flotte lancée depuis 30 jours (`lastFleetAt`), ou une capitale pleine sans Nanite. Le directeur peut :
  - créer un **incident** entre les deux empires IA stagnants les plus proches et non alliés (jamais l'empire joueur) : relation -25, rancune +20, entrée de journal `incident` (nouveau `JournalKind`), maximum 1 incident par 14 jours ;
  - si le joueur domine (puissance > 2× le deuxième) : toutes les relations IA → joueur -10, les alliances contre le joueur deviennent possibles ; aucun cadeau de ressources ;
  - si le joueur souffre (puissance < 0,5× la médiane) : relations IA → joueur +10 ; pas de ressources, pas de flotte gratuite, pas de paix automatique (B4).
- Le directeur ne donne **jamais** de ressources, de vaisseaux, de bâtiments, ni de technologie. Il ne modifie que des relations, des rancunes et le journal. Il doit rester invisible : pas de texte « le directeur » dans le journal.
- Cooldown : un incident max par 14 jours, un run max par 7 jours. Déterministe : même graine, même incident, même hash.

Contrat diplomatie :

- Les scores de relation peuvent **monter** : en `neutral`/`peace`, sans rancune, +1 par décision de diplomatie (plafond 100) ; +2 supplémentaires si les deux empires sont en guerre contre le même ennemi. Sans cette dérive positive, une alliance est impossible.
- **Alliance** : deux empires en `peace`/`neutral`, score >= 50 des deux côtés, `lastBetrayalAt` nul ou vieux de plus de 60 jours, distance <= 12 000, pas déjà en guerre → `alliance`. Maximum **1 alliance par empire** pour éviter les blocs complets. Journal : ajoute `alliance` à `JournalKind` et un filtre « Alliance » dans Rapports, comme `incident`. Aucun texte libre.
- Effets : pas de raid ni de guerre entre alliés ; `maybeRaid` et `runDiplomacy` les ignorent. Si un allié est attaqué par un troisième empire, l'autre déclare la guerre à l'attaquant dans les 24 h si sa puissance est au moins 0,5× celle de l'attaquant ; sinon, il rompt l'alliance (relations -30, mémoire `betrayal`).
- Rupture : score < 0 ou rancune > 50 → `neutral`, `lastBetrayalAt = now`, mémoire `betrayal`, pas de ré-alliance pendant 60 jours. Le directeur ne rompt pas une alliance : ses incidents ne visent que des empires non alliés.
- Le joueur ne peut pas former d'alliance (B4) : la formation exclut l'empire joueur, qui ne peut pas accepter. Une IA peut être alliée à une autre IA et entrer en guerre contre le joueur si le joueur attaque son allié. C'est autorisé et doit être testé.
- Les alliances ne partagent ni ressources ni vision ; c'est une non-agression avec appel aux armes. Documente.

Preuves :

1. Test directeur : monde synthétique sans combat depuis 60 jours, 3 empires stagnants → un incident est créé, relations modifiées, journal `incident`, aucune ressource modifiée ; deux runs même graine → même hash ; deux runs à 1 jour d'intervalle → un seul incident.
2. Test coalition : joueur à 2,5× la puissance du deuxième → relations IA → joueur -10, pas de ressources.
3. Test alliance : scores >= 50, paix, pas de trahison → alliance ; un raid entre alliés est refusé/ignoré ; appel aux armes ; rupture et mémoire.
4. Test dérive positive : 10 décisions de diplomatie en paix → score > 0.
5. 10 ans : au moins une alliance durable (>= 30 jours) dans au moins une des deux graines ; au moins 1 guerre et 1 paix par an en moyenne ; aucune alliance ne gèle les combats.
6. A/B `--no-director` : le directeur par défaut produit plus de combats dans les années 4-10 sur au moins une graine, ou tu documentes qu'il n'a pas d'effet mesurable et tu ne prétends pas le contraire.

### C5 — Logistique inter-planétaire

Objectif : les colonies ne saturent pas pendant que la capitale manque de ressources.

Contrat :

- Nouvelle décision `maybeLogistics`, appelée à chaque `runOps` avant la militaire. Une seule flotte de transport interne par empire à la fois, cooldown 6 h par origine (`lastTransportAt`).
- Choisis la planète la plus remplie (> 80 %) et la destination : le capital s'il a une recherche ou un bâtiment en file et un remplissage < 80 %, sinon la planète de l'empire la moins remplie (< 60 %), différente de l'origine. Envoie un transport avec les cargos disponibles (smallCargo/largeCargo), cargaison = `min(capacité × 0,8 × 1000, surplus au-dessus de 60 % du stockage)` en milli-unités, en gardant 20 % de réserve. Si aucune destination valide n'existe, ne fais rien.
- Si l'empire n'a pas assez de cargos, `chooseUnit` peut en construire jusqu'à 8 smallCargo (au lieu de 4), avec la même réserve de métal. Ne sacrifie pas la production de combat si la logistique n'est pas bloquée.
- Le transport utilise la mission `transport` existante ; l'arrivée crédite la destination et clampe au stockage (déjà codé). Aucun transfert entre empires, même alliés.
- Test : deux planètes, une pleine, une vide, cargo disponible → un transport part, arrive, crédite, pas d'overflow ; une seule flotte à la fois ; cooldown ; déterminisme.
- Preuve 10 ans : `lastFleetAt` de chaque empire avance au moins une fois par an ; `overflowLost` baisse ; aucune ressource négative.

### C6 — Métriques par année, rapport et porte décennale

Objectif : rendre le long game mesurable et reproductible.

Contrat :

- `SimulationReport` gagne `yearly: YearMetrics[]` :
  `year`, `combats`, `warsDeclared`, `peacesSigned`, `coloniesFounded`, `planets`, `empiresAlive`, `shipsBuilt`, `shipsLost`, `resourcesLooted`, `storageFullEvents`, `energyCrises`, `energyDeficitsFinal`, `frozenEmpires`, `averagePower`.
  `frozenEmpires` = nombre d'empires dont `lastFleetAt` est `null` ou vieux de plus de 180 jours au dernier jour de l'année. `averagePower` = moyenne des `lastPower` à la fin de l'année.
- `DaySnapshot` et `EmpireSnapshot` sont enrichis des compteurs cumulés nécessaires (paix, stockage plein, crises énergétiques, butin, vaisseaux construits/perdus, déficits énergétiques, champs disponibles et Nanite, `alive`, `lastFleetAt`). Ce sont des données de **rapport**, pas de décision : aucun impact sur le hash ni sur le comportement. Calcule `yearly` depuis `series` (snapshots quotidiens) ; pas de nouvelle boucle par tick.
- Le CLI écrit `yearly` dans le JSON et l'affiche dans le rapport texte. `--out` reste compatible.
- Ajoute `scripts/verify-decade.ts` et `pnpm verify:decade` : lance les graines **7** et **42** sur 3 650 jours, vérifie les critères de la porte B, écrit `out/decade-<seed>.json` et un résumé. Échoue avec un code non nul si un critère casse. Il ne fait pas partie de `pnpm test` (trop long).
- Le script vérifie aussi le déterminisme : graine 7 lancée deux fois → même hash ; une seule redondance suffit.
- Pour les alliances durables, le script lit `world.empires[].relations` à chaque frontière de jour et mesure la durée ; pas besoin de les ajouter à `YearMetrics`.
- `docs/LONG-GAME.md` : méthodologie, commandes exactes, tableau par année pour les deux graines, tableau A/B (`estimated` vs `full`, `director` vs `--no-director`), diagnostic du dominant, taille de sauvegarde, limites.
- Aucun changement de comportement dans C6 : hashes stables, seul le rapport s'enrichit.

Preuves : `pnpm verify:decade` vert ; `docs/LONG-GAME.md` contient les chiffres, pas des impressions.

### C7 — Compatibilité UI, docs et clôture

Contrat UI minimal :

- `apps/web/src/session/save.ts` : migration v2 → v3 via `@ogame/sim`, message clair, aucune sauvegarde effacée en silence. Tests `store` et `session` avec un monde v2.
- `apps/web/src/screens/Reports.tsx` : filtres `incident` et `alliance`, libellés français, aucune régression axe. Ce sont les seuls ajouts de filtre.
- `apps/web/src/screens/Galaxy.tsx` : la note « vision complète, brouillard phase 4 » devient « vision joueur complète ; les IA estiment leurs rivaux ».
- `apps/web/src/screens/Resources.tsx` (ou Bâtiments) : avertissement préventif si `availableFields <= 3 && naniteFactory === 0` : « Il reste N champs : construisez la Nanite avant la saturation, sinon le Terraformeur sera bloqué. » Si `availableFields < 1` et Nanite 0, le message dit que la partie est bloquée et renvoie vers l'import/export (pas de bouton de triche). C'est un avertissement, pas un nouveau bouton. Test composant.
- Aucun autre écran, aucun redesign, aucune nouvelle dépendance runtime, aucun `Date.now()` dans le moteur, aucun appel réseau.
- `window.__game` reste absent du build de production.
- Captures des écrans modifiés (Rapports, Ressources, Galaxie) en 1440×900 et 390×844 dans `out/preuves-sprint-2/` (gitignoré), ou échec d'installation Playwright documenté avec la commande exacte. Aucune capture inventée.

Docs :

- `docs/RAPPORT-SPRINT-2.md` : verdict, preuves chiffrées, écarts, findings classés, suivant.
- `docs/LONG-GAME.md` : le dossier de preuve du long game.
- `docs/DECISIONS.md` : D36 schéma v3 et migration ; D37 perception/intel ; D38 mémoire ; D39 plan économique et réserves de champs ; D40 directeur ; D41 alliances (supersède D17 sur ce point) ; D42 logistique ; D43 critères du long game ; D44 B9 différé (D13) ; D45 flags debug `full`/`no-director`.
- `docs/QUESTIONS.md` : brouillard joueur (B15), élimination/reddition (B9), alliance joueur (B4), visibilité du directeur, coefficients d'estimation, équilibrage 10 ans.
- `docs/BACKLOG.md` : B1 et B2 passent à « fait » avec preuves ou restent partiels avec la cause exacte ; B9 reste ouvert avec le blocage D13 ; B11 migration v2→v3 faite, migration publique plus tard ; B14 inchangé ; ajoute B15 brouillard joueur.
- `README.md` : commandes `verify:decade`, `sim` avec flags, note « IA estimée, pas omnisciente », migration.
- `apps/web/README.md` : sauvegarde v3, migration, aucun nouvel écran.
- `PROMPT-PHASES.md` : phase 4 franchie ; prochain prompt = phase 5 (serveur), à rédiger depuis `RAPPORT-SPRINT-2.md`.

## 3. Orchestration et posture

Reprends **à l'identique** les sections 3 (règles dures), 4 (orchestration par subagents), 5 (posture ultra critique) et 9 (definition of done) de `docs/PROMPT-LANCEMENT.md`. Les non-négociables :

- **Déterminisme** : même graine + mêmes commandes = même état, au hash près. Pas de `Math.random()`, pas de `Date.now()`, pas de `new Date()`, pas de `performance.now()` dans `packages/sim` et `packages/data`. Le test d'absence d'horloge couvre les quatre.
- **Moteur pur** : `packages/sim` et `packages/data` restent sans DOM, sans I/O, sans dépendance runtime. L'UI ne réécrit aucune formule.
- **Spec d'abord** : chaque incrément a un contrat fermé, des tests d'acceptation, des non-goals. Un subagent qui reçoit « améliore l'IA » produit de la bouillie.
- **3 subagents maximum en parallèle**, fichiers disjoints, un seul propriétaire par fichier. Le **critic n'est jamais l'auteur**. Le lead relit chaque diff, lance les tests, vérifie le contrat. Un subagent qui dit « terminé » n'est pas une preuve.
- **Boucle** : plan → implémentation → tests → critique → correction → porte → commit. Trois tours maximum sur le même point, ensuite tu documentes le blocage et tu passes.
- **Posture** : à chaque revue, réponds aux 7 questions (justesse aux bornes, déterminisme, perf mesurée, erreurs, tests qui échouent si on casse, dette, spec), plus les questions IA ci-dessous. Classe en bloquant/majeur/mineur. Une porte ne passe qu'avec 0 bloquant et 0 majeur non documenté.
- **Git local seulement** : un commit par incrément validé, messages clairs, aucun push, aucun remote, aucune réécriture d'historique. Pas de suppression de fichier existant hors fichiers générés par toi.
- **Aucune dépendance sans justification** : une ligne par package dans `DECISIONS.md`. Le moteur reste à zéro dépendance runtime.

Questions de revue spécifiques à ce sprint :

1. L'IA lit-elle encore un état étranger en direct quelque part (défenses, vaisseaux, ressources, puissance planète) ? Grep et test, pas lecture de code seulement.
2. La décision change-t-elle selon le découpage du rattrapage (journalier, un saut, morceaux irréguliers) ? 18/18 obligatoire.
3. Chaque nouveau coefficient est-il documenté comme hypothèse de simulation, pas comme règle OGame ?
4. La correction fonctionne-t-elle sur les graines 7 **et** 42, ou seulement sur celle qui a servi à la mise au point ?
5. Le monde est-il vivant après l'année 3, ou seulement la première année ?
6. Le directeur triche-t-il (ressources, flottes, bâtiments) ? Non.
7. La migration v2 → v3 préserve-t-elle une partie de plusieurs mois ? Test.
8. L'UI passe-t-elle toujours axe, E2E, build et la règle des 3 clics ? Oui.

## 4. Détails techniques

### 4.1 Schéma, hash et migration

- `hashWorld` hashe `world.ai`, `world.director`, et `empires` (qui contient intel, mémoire, plan, timestamps). Le journal reste exclu ; `overflowLost` reste exclu.
- `saveVersion = 3`. La migration v2 → v3 est pure, sans I/O, dans `packages/sim/src/migrate.ts`, exportée par `@ogame/sim`.
- L'enveloppe UI reste `schemaVersion: 1`. Le validateur accepte 2 et 3, migre 2, refuse le reste.
- Toute nouvelle donnée qui influence une décision future doit être hashée et sauvegardée. Aucun cache non hashé qui change le futur.
- Les compteurs de diagnostic (`raidBlockReason`, `overflowLost`) ne doivent pas influencer les décisions ; s'ils sont stockés, précise s'ils sont hashés ou non.

### 4.2 Perception : règles exactes

- **Public** : coordonnées, propriétaire, nombre de planètes, score militaire `lastPower`, état de relation, dates de colonisation. Ces informations peuvent être lues à chaque stratégie.
- **Privé observé** : défenses, vaisseaux, ressources d'une planète étrangère, uniquement via une observation stockée (attaque, espionnage) avec `observedAt`.
- **Interdit** : `planetPowerMilli` sur une planète étrangère dans une décision ; `target.resources` ; `accruePlanet` sur une planète étrangère dans `maybeRaid` ; lire `other.research` pour estimer sa défense (le score public suffit).
- Une IA peut lire ses propres planètes sans restriction. Le joueur n'est pas une IA : son empire reste exclu des décisions, mais il est une cible valide.
- `estimatePlanetPower` et `estimateLoot` sont des fonctions pures, testées aux bornes (intel absente, 0 jour, 7 jours, 8 jours, planète unique, 0 planète).
- Les coefficients sont dans un seul module (`ai/perception.ts`) et documentés ; ne les duplique pas dans `ops.ts`.

### 4.3 Mémoire : règles exactes

- 5 entrées max, ordre chronologique, éviction de la plus ancienne. Une entrée = `{ at, kind, otherId, planetId, magnitude }`, pas de texte libre (pas de dérive de taille).
- `betrayal` : paix rompue par une attaque dans les 30 jours, ou alliance rompue. Effet : paix refusée 30 jours, ré-alliance refusée 60 jours. La règle des 60 jours lit `Relation.lastBetrayalAt` (durable), pas la mémoire bornée ; l'entrée `betrayal` sert au récit et aux tests.
- `raidLost` : le raid a échoué (défenseur gagne). Effet : cible évitée 14 jours si `powerRatio < 1,5`.
- `attackedBy` : le défenseur se souvient. Effet : représailles plus probables 7 jours.
- `war`/`peace` : journal diplomatique, utilisé pour les retournements.
- La mémoire ne remplace pas `Relation.grudge` ; elle l'explique. Ne duplique pas les mêmes effets dans les deux sans test.

### 4.4 Économie : règles exactes

- **Réserve de champs** : `availableFields(planet)` = `fields + 5 × terraformer - usedFields`. La réserve est une règle de scoring, pas une règle du moteur : le joueur peut saturer, l'IA non. Réserve 3 avant Nanite (Robotique 10 + Nanite + Terraformeur), 1 après Nanite avant Terraformeur. Les bâtiments de la chaîne de prérequis sont toujours autorisés, même sous la réserve ; sinon la réserve empêche de construire la Nanite.
- **Nanite** : prérequis Robotique 10 + Ordinateur 10. La cible Ordinateur 10 doit être dans `RESEARCH_PLANS` de toutes les personnalités ; la cible Énergie 12 aussi.
- **Terraformeur** : prérequis Nanite 1 + Énergie 12. Effet +5 champs, occupe 1 champ, net +4. `rules.ts` utilise déjà `extraField = 4` pour la file ; ne change pas la formule sans test.
- **Fusion** : ajoute `fusionReactor` à `BUILD_CANDIDATES` et au `switch` de scoring. Vérifie les prérequis (Énergie 3) et le coût en deutérium. Si le deutérium est insuffisant, ne la propose pas.
- **Déficit** : `runOps` ne retourne plus globalement. `maybeBuild` priorise l'énergie sur la planète en déficit ; `maybeResearch` peut choisir l'Énergie ; la colonisation et le raid restent possibles si le ratio n'est pas critique. Si le ratio est < 0,5, tu peux suspendre le raid/colonie pour ne pas gaspiller ; documente.
- **Recherche fallback** : après les objectifs de personnalité, choisir la tech répétable de plus bas niveau parmi la liste, cible `8 + floor(année / 2)` plafonnée à 20. Ne fais pas de recherche aléatoire.
- **Stockage** : seuil 80 %. Si les champs sont pleins, Terraformeur/Nanite avant le stockage. Si aucun bâtiment ne peut être construit et que le stockage est > 95 %, autorise un raid de pression (C2/C3) ou des vaisseaux/défenses, pas un overflow silencieux.
- **Plan** : `runStrategy` met à jour `plan.goal` ; `runOps` lit le plan pour booster les candidats, sans bloquer une solution meilleure. Le plan change au plus une fois par jour, sauf urgence.

### 4.5 Directeur : règles exactes

- Événement `director` planifié à J7 puis tous les 7 jours ; `World.director.lastRunAt` mis à jour ; `lastIncidentAt` et `incidents` pour le cooldown.
- Stagnation : aucun combat depuis 14 jours, ou 3 empires avec `lastFleetAt` > 30 jours, ou une capitale pleine sans Nanite.
- Incident : deux empires **IA** non alliés, les plus proches, relation -25, rancune +20, journal `incident`, max 1/14 jours. L'empire joueur n'est jamais choisi pour un incident. Pas de ressources.
- Coalition : joueur > 2× le deuxième → relations IA → joueur -10 ; pas de cadeau.
- Mercy : joueur < 0,5× la médiane → relations IA → joueur +10 ; pas de paix automatique.
- Aucun texte « directeur » dans le journal ; l'incident est une nouvelle du monde.
- Test de non-triche : ressources, vaisseaux, bâtiments et technologies identiques avant/après un run de directeur ; seules les relations, rancunes et le journal changent.

### 4.6 Alliances : règles exactes

- Formation : `peace`/`neutral`, score >= 50 des deux côtés, `lastBetrayalAt` nul ou > 60 jours, distance <= 12 000, pas de guerre, max 1 alliance par empire. Déterministe : ordre des empires par id.
- Effets : pas de raid/guerre entre alliés ; appel aux armes si un allié est attaqué ; rupture si score < 0 ou rancune > 50 ; mémoire `betrayal`.
- Le joueur ne peut pas être allié (B4) : la formation exclut l'empire joueur ; il peut être la cible d'une coalition ou d'une déclaration de guerre via un appel aux armes.
- Ne partage pas les ressources, la vision ou les cibles. Une alliance est une non-agression avec appel aux armes, pas un bloc économique.
- Test : formation, appel aux armes, rupture, non-agression, max 1, déterminisme.

### 4.7 Logistique : règles exactes

- Une seule flotte de transport interne par empire, cooldown 6 h par origine.
- Origine > 80 %, destination < 60 % (ou le capital avec recherche/file < 80 %), différentes ; cargaison = `min(capacité × 0,8 × 1000, surplus au-dessus de 60 %)` en milli-unités, réserve 20 %. Attention aux unités : `cargoCapacity` est en unités, les ressources sont en milli-unités.
- Cargos : smallCargo/largeCargo disponibles ; `chooseUnit` peut en construire jusqu'à 8 si nécessaire.
- Aucun transfert entre empires, même alliés.
- Test : lancement, arrivée, crédit, overflow, cooldown, une seule flotte, déterminisme.

### 4.8 Métriques et rapport

- `YearMetrics` calculé depuis `series` enrichie ; si `snapshots === false`, `yearly` est vide et le rapport le dit. Les champs ajoutés à `DaySnapshot`/`EmpireSnapshot` sont des données de rapport, pas des décisions : hash inchangé.
- Le CLI écrit `yearly` dans le JSON ; le rapport texte garde les totaux.
- `verify-decade.ts` vérifie :
  - au moins 20 combats pour chaque année 4 à 10 ;
  - aucune fenêtre de 180 jours sans combat après J365 ;
  - chaque empire lance au moins une flotte par an après l'année 1 ;
  - aucune capitale avec `availableFields < 1 && naniteFactory === 0` à un snapshot annuel ;
  - au moins 5/10 empires avec Nanite 1 ou Terraformeur 1 à l'année 5, 7/10 à l'année 10 ;
  - planètes en déficit final < 20 %, 0 critique ;
  - `overflowLost` <= 50 % du baseline ;
  - aucune ressource négative dans les snapshots ;
  - `aiDecisionErrors === 0` ;
  - 10 ans <= 90 s de simulation par graine ;
  - au moins une alliance durable (>= 30 jours) dans l'une des deux graines, et au moins 1 guerre + 1 paix par an en moyenne sur les deux ;
  - hash identique sur deux runs de la graine 7.
- Le script écrit un résumé lisible et un JSON ; il échoue avec un code non nul si un critère casse.

### 4.9 Performance

- `pnpm bench` reste la porte de perf 365 jours : médiane < 6 s, hash stable. Cible ≤ 5 s.
- 10 ans : ≤ 90 s par graine, snapshots inclus. Si tu dépasses, profile avant d'optimiser ; ne supprime pas les snapshots pour faire passer la porte.
- 30 jours : < 2 s. 90 jours : < 4 s.
- Pas de boucle par tick ; pas de `JSON.stringify(world)` par décision ; intel mise à jour uniquement sur événement ; logistique bornée à une flotte.
- Mesure la taille de sauvegarde à 365 jours et 10 ans ; si > 25 Mo, borne l'intel (12 planètes) et le journal, pas les données de jeu.
- Le test 365 jours de `pnpm test` reste sans chronomètre ; `pnpm bench` se lance seul.

### 4.10 Tests

- `packages/sim/test` :
  - migration v2 → v3, validation, hash stable après reload ;
  - perception : pas de lecture réelle, estimation aux bornes, mise à jour après combat, borne 12 ;
  - mémoire : borne 5, trahison, raid perdu, représailles ;
  - économie : réserve de champs, Nanite, Terraformeur, fusion, déficit sans gel, fallback recherche, stockage ;
  - directeur : incident, cooldown, non-triche, coalition ;
  - alliances : formation, appel aux armes, rupture, non-agression ;
  - logistique : transport, crédit, cooldown ;
  - déterminisme : absence d'horloge, hash 30/90/365, catch-up 18/18 ;
  - 10 ans : script séparé, pas dans `pnpm test`.
- `apps/web/test` :
  - `store` : v2 accepté et migré, v1/99 refusés ;
  - `session` : v2 chargé, hash stable après reload ;
  - `scenario-7d` : hash re-pin, save/reload identique ;
  - composants : avertissement champs, filtres incident et alliance ;
  - `App` smoke.
- Playwright : 3 specs existantes + axe sur les écrans modifiés ; build < 400 Ko gzip ; `window.__game` absent.
- Test qui échoue si on casse : pour chaque correction, réintroduis temporairement l'ancien comportement (patch local), constate le test rouge, remets. Note-le dans le rapport.

## 5. Ordre de travail

1. Lis les docs, reproduis les mesures, capture les baselines 365 j et 10 ans graines 7/42.
2. **C0** diagnostic : extrais `evaluateRaid` si nécessaire, prouve le hash identique, nomme la cause du dominant. Commit.
3. **C1** schéma v3 + migration + UI v2, IA inchangée. Commit.
4. **C2** perception + mémoire + protection début + A/B `full`. Commit.
5. **C3** économie : réserve de champs et chaîne Nanite (commit), énergie/fusion (commit), recherche fallback et stockage (commit), dominant (commit). Re-pin à chaque fois.
6. **C4** directeur (commit), dérive positive + alliances (commit), coalition (commit).
7. **C5** logistique. Commit.
8. **C6** métriques, `verify:decade`, `LONG-GAME.md`. Commit.
9. **C7** UI, docs, rapport, portes. Commit.
10. Arrêt après la porte C.

Ne commence pas par l'UI, le serveur, la 3D ou le LLM. Ne touche pas aux formules de combat, d'économie, de temps de vol ou de carburant pour « équilibrer » : le long game se règle par la planification et la perception, pas en changeant les règles du jeu.

Si le temps manque, la priorité est : C1 (migration), C2 (perception), C3 (champs/Nanite/énergie), C4 (directeur/alliances), C5 (logistique), C6 (preuves). Un sprint sans preuve décennale n'est pas terminé : tu le dis, tu ne maquilles pas.

## 6. Portes d'acceptation

### Porte A — schéma, perception, mémoire

- `pnpm test` vert, `typecheck` et `lint` à 0.
- Migration v2 → v3 : monde v2 chargé, migré, hash stable après reload, aucune perte.
- Aucune lecture réelle d'une planète étrangère dans une décision ; test et grep.
- Intel bornée à 12, mémoire à 5, mise à jour après combat, estimation aux bornes.
- Protection de début : aucune attaque IA sur un empire de moins de 7 jours.
- `pnpm verify:long` 18/18 ; absence d'horloge.
- 365 jours : au moins 1 guerre et 20 combats ; `aiDecisionErrors = 0` ; ressources non négatives.
- A/B `full` vs `estimated` produit des histoires différentes, sans effondrement des guerres.
- Goldens 30/90/365 et 7 j UI re-pinés avec diff de métriques.

### Porte B — long game

- `pnpm verify:decade` vert sur les graines 7 et 42.
- Combats après l'année 3 : au moins 20 par an, années 4 à 10 ; aucune fenêtre de 180 jours sans combat après J365.
- Aucune capitale `availableFields < 1 && naniteFactory === 0` à un snapshot annuel.
- Au moins 5/10 empires avec Nanite 1 ou Terraformeur 1 à l'année 5 ; 7/10 à l'année 10.
- Déficits finaux < 20 % des planètes, 0 critique ; `overflowLost` <= 50 % du baseline.
- Chaque empire lance au moins une flotte par an après l'année 1.
- Au moins une alliance durable (>= 30 jours) dans au moins une graine ; au moins 1 guerre et 1 paix par an en moyenne.
- A/B directeur : plus de combats dans les années 4-10 sur au moins une graine, ou effet nul documenté sans prétention.
- 10 ans <= 90 s par graine ; 365 j bench médiane < 6 s ; 30 j < 2 s.
- Aucune ressource négative, `aiDecisionErrors = 0`, déterminisme prouvé.

### Porte C — compatibilité et clôture

- `pnpm build` < 400 Ko gzip ; `window.__game` absent.
- `pnpm test:e2e` 3/3 ; axe 0 critical/serious sur les écrans modifiés ; parcours clavier.
- Aucun nouvel écran, aucune dépendance runtime, aucun appel réseau, aucune 3D, aucun LLM.
- Avertissement de soft-lock des champs visible et testé ; filtres incident et alliance visibles et testés ; note Galaxie à jour.
- `docs/RAPPORT-SPRINT-2.md`, `docs/LONG-GAME.md`, `DECISIONS.md`, `QUESTIONS.md`, `BACKLOG.md`, `README.md`, `apps/web/README.md`, `PROMPT-PHASES.md` à jour.
- Les limites sont dites : brouillard joueur absent, élimination absente, espionnage joueur absent, pas de rappel/stationnement/recyclage/expédition/lune, pas de serveur, pas de 3D, pas de LLM, pas de rétention.
- Aucun TODO caché, aucun test qui ne peut pas échouer, aucun golden « corrigé » sans preuve.
- Dépôt propre, commits locaux, aucun push.

## 7. Pièges connus

- Lire `planetPowerMilli` ou `target.resources` dans `maybeRaid` : c'est l'omniscience. Utilise l'intel.
- Appeler `accruePlanet` sur une planète étrangère dans une décision : mutation cachée et divergence de rattrapage.
- Mettre à jour l'intel dans `settle` ou à chaque tick : le hash dépendra du découpage. Uniquement sur événement.
- Intel ou mémoire non bornées : la sauvegarde grossit et les décisions divergent.
- Oublier `computerTechnology` 10 et `energyTechnology` 12 dans les plans : la boucle Nanite/Terraformeur reste bloquée même avec la réserve de champs.
- Remplir les 3 derniers champs avec une mine parce que son score est plus élevé : la réserve doit être une contrainte dure de scoring.
- Laisser le retour global en déficit dans `runOps` : une planète gèle tout l'empire.
- Ajouter la fusion sans vérifier le deutérium : elle vide la réserve de carburant et affame les raids.
- Faire monter les relations sans bornes : une dérive positive non bornée finit en alliances partout. Plafond 100, max 1 alliance par empire.
- Faire du directeur un donneur de ressources : interdit.
- Corriger le dominant en changeant les seuils de personnalité sans diagnostic : c'est de l'équilibrage à l'aveugle.
- Re-piner un golden sans diff de métriques : tu ne sais pas ce que tu as cassé.
- Casser une sauvegarde v2 : la partie du joueur est réelle. Test de migration obligatoire.
- Ajouter un écran ou un bouton mort pour « l'élimination », « l'espionnage » ou « la paix joueur » : non.
- Lancer `pnpm test` en parallèle de `typecheck`/`lint` puis conclure à une régression de perf : utilise `pnpm bench` seul.
- Croire qu'un test 365 j vert prouve le long game : la porte est `verify:decade`.
- Confondre « le monde a des guerres » et « le monde est vivant » : les combats après l'année 3 et les champs/Nanite sont les vrais signaux.

## 8. Rapport et arrêt

À chaque porte, un compte rendu court :

- **Verdict** : ce qui est fait, prouvé par quelle commande et quel résultat chiffré.
- **Écarts** : ce qui diverge des docs, la décision et le fichier de décision.
- **Findings** : bloquants/majeurs/mineurs, avec impact.
- **Suivant** : le prochain incrément, en une phrase.

La porte C clôt le sprint. Tu produis `docs/RAPPORT-SPRINT-2.md`, tu laisses le dépôt propre et testé, et tu t'arrêtes. Tu ne commences ni la phase 5 (serveur), ni la phase 7 (3D), ni la phase 9 (LLM) de ta propre initiative.

Tu t'arrêtes et tu demandes seulement si :

- une contradiction de spec change le modèle de jeu et aucune hypothèse raisonnable ne tient ;
- une action est destructive ou hors périmètre (push, achat, suppression de données, déploiement) ;
- une information externe manque et aucune hypothèse ne tient ;
- la porte C est franchie : c'est une fin de mission, pas un blocage.

Dans tous les autres cas : choisis l'hypothèse la plus simple, documente-la, avance, prouve. Ne demande pas si tu dois commencer : commence par lire les documents, reproduire les mesures et capturer les baselines.

Le prochain sprint sera le **serveur** (phase 5) : monde 24/7, persistance, WebSocket, remplacement de `LocalGameSession` sans réécrire les écrans. Il sera rédigé depuis `docs/RAPPORT-SPRINT-2.md`, pas à l'avance.
