# Revue indépendante — Sprint 6

Date : 2026-11-30. Base relue : `cb034f5` (après `e8e2a9f`). Dépôt de travail :
`/opt/dev/ogame-solo` sur VPS partagé (Node 22.23.5, 4 cœurs AMD EPYC).
Chaque porte a été relancée ; les chiffres du `RAPPORT-SPRINT-6.md` ont été
confrontés aux sorties réelles, jamais recopiés.

## 1. Portes relancées

| Porte | Annoncé Sprint 6 | Mesuré ici | Verdict |
|---|---|---|---|
| `pnpm verify` | 314 tests / 37 fichiers | **314 / 37** avant correctif, **315 / 37** après | conforme |
| `pnpm build` | 129,63 Ko gzip | **129,63 Ko** avant, **129,69 Ko** après (base), CSS 5,23 Ko | conforme, marge faible |
| `pnpm bench` | médiane 3 046 ms | **3 332 ms** (`4697, 3065, 3332`), hash `9070083d1486b1a1` | conforme (< 5 s), variance VPS F3 |
| `pnpm verify:long` | 18/18 | **18/18**, six hashes identiques | conforme |
| `pnpm verify:decade` | PASS, 2 570 / 2 414 combats | **PASS**, seed 7 `c82c7d91d160fda5` 2 570, seed 42 `ed738fca3febb10e` 2 414, A/B −276 / +160 | conforme |
| `pnpm verify:combat` | 10 000 OK, 0 tronqué | **réf. OK**, 10 000 OK, 0 tronqué, 1 953 ms | conforme |
| `pnpm verify:moons` | PASS, `7a66bb523a19e436` | **PASS**, même hash, 3 combats, 5 lunes, 0 slot perdu | conforme |
| `pnpm test:e2e` | 12 passés, 2 ignorés | **12 passés, 2 ignorés** | conforme |
| `pnpm test:e2e:server` | 3/3 | **3/3** | conforme |

Chunks vérifiés dans le build : `Galaxy` 1,88 Ko, `Diplomacy` 1,55 Ko,
`Reports` 3,06 Ko, `CombatViewer` 1,23 Ko gzip. La base ne les contient pas.

## 2. Vérification des contrats du Sprint 6

### 2.1 Brouillard joueur (B15)

- `playerObservationForPlanet` / `playerObservationForCoord` ne lisent que
  `world.missionReports` filtrés par `empireId === joueur` et `mission ===
  'espionage'` (`packages/sim/src/espionage.ts:84-144`). Aucun accès à
  `empire.intel`.
- `espionage.test.ts` couvre : planète jamais observée ⇒ `null` ; intel IA
  remplie à la main ignorée ; projection sans changement de `hashWorld` ;
  rapport figé sans champ de flotte future ; seconde sonde et vieillissement.
- L'écran Galaxie n'affiche vaisseaux/défenses/ressources que depuis
  l'observation (`Galaxy.tsx:162-180`), et « Jamais observée » sinon.

### 2.2 Espionnage détaillé (B3)

`captureEspionage` copie vaisseaux et défenses non nuls, les ressources du
moment, `observedAt`, `fleetId` et la source. Aucun mouvement futur. Le rejeu
est identique (même graine, même JSON) et testé. L'UI du chunk `Reports`
affiche source, date, âge, listes par type et la mention « aucun mouvement
futur ».

### 2.3 Diplomatie joueur (B4)

`evaluateProposal` est pure : score, rancune, état, mémoire `betrayal`,
puissance et distance. Guerre, paix et alliance acceptées/refusées, réponse à
une proposition d'IA et déterminisme sont couverts par `diplomacy.test.ts`.
L'E2E `diplomacy.spec.ts` couvre les quatre actions et les trois états lisibles.

**Défaut trouvé et corrigé** : F1 ci-dessous.

### 2.4 Sauvegarde v6 et migration

`migrateWorld` accepte 2 à 6, initialise `proposal` à `null`, conserve les
rapports d'espionnage existants et applique `validateWorldV6` aux v5/v6. Les
tests v5 → v6 vérifient planètes, rapports et propositions. Une v6 incohérente
(planète dupliquée) est refusée. Aucun chunk lourd n'est revenu dans la base :
la mesure de build ci-dessus le prouve.

### 2.5 Cinq points UX-3

| Point | Preuve |
|---|---|
| Minuteur réel | `queues.test.ts`, `session.test.ts`, E2E onboarding (largeur de barre) |
| Compteurs sans reload | `pnpm test:e2e:server` (métal et file avancent sur 3,5 s) |
| Un seul bouton animé | `apps/web/test/components.test.tsx:127-129` (`aria-busy` local) |
| Quatre menus au départ | `onboarding.spec.ts`, `unlocks.test.ts` |
| Déblocage progressif | `unlocks.test.ts` (11 tests), E2E onboarding |

Aucune régression constatée sur ces cinq points.

## 3. Findings

### F1 — Majeur : bouton « Proposer une alliance » mort en état hostile

**Gravité** : majeur (contrat « sans bouton mort »).

**Preuve reproductible.** En état `hostile`, l'écran Diplomatie rendait le
bouton `Proposer une alliance à …`, alors que la commande lève :

```text
Diplomatie : signez d’abord la paix
```

L'état `hostile` est produit par l'IA (`packages/sim/src/ai/diplomacy.ts`,
transitions `hostile → neutral`), donc le cas est atteignable en jeu. Le test
rouge ajouté avant correctif :

```text
FAIL packages/sim/test/diplomacy.test.ts > n’affiche jamais une action que la commande refuserait
TypeError: (0 , availableDiplomacyActions) is not a function
```

**Correctif.**

- `packages/sim/src/playerDiplomacy.ts` expose `availableDiplomacyActions(state)`,
  source unique de vérité : guerre si pas déjà en guerre ; paix si guerre ou
  hostilité ; alliance seulement hors guerre, hostilité et alliance.
- `apps/web/src/screens/Diplomacy.tsx` rend les boutons à partir de ce helper.
- Un test couvre les cinq états et vérifie que `proposeAlliance` lève bien en
  hostile, ce qui justifie de ne pas l'afficher.

**Preuve après.** `pnpm vitest run packages/sim/test/diplomacy.test.ts` :
**7/7 verts**. Le build et le test E2E diplomatie restent verts.

### F2 — Mineur : une proposition pendante pouvait survivre à une guerre IA

Quand une IA déclarait la guerre au joueur, elle ne vidait pas une proposition
de paix/alliance déjà `pending`. Le joueur pouvait alors accepter une alliance
en pleine guerre, ce qui court-circuitait l'état `war`.

**Correctif.** La déclaration de guerre IA remet les deux `proposal` à `null`
(`ai/diplomacy.ts`). Aucun monde 100 % IA n'est affecté : ces propositions y
sont toujours nulles, donc aucun hash de décennie/bench ne change.

**Preuve.** `verify:long` 18/18, `verify:decade` PASS et `verify:moons` PASS
après correctif.

### F3 — Mineur : médiane bench au-dessus du chiffre annoncé

Mesuré **3 332 ms** contre **3 046 ms** annoncés, sur la même machine mais
sous charge partagée. Le hash est identique (`9070083d1486b1a1`), la cible
< 5 s est tenue. Écart de variance, pas de régression fonctionnelle. Documenté,
non corrigé.

### F4 — Mineur : métadonnées publiques hors observation

L'écran Galaxie affiche la température maximale et la `lastPower` d'un empire
même si la planète n'a jamais été sondée. Ce ne sont ni des flottes, ni des
défenses, ni des ressources, et OGame expose classiquement température et rang.
Le brouillard demandé (composition, défenses, ressources) reste strict.
Hypothèse de présentation documentée, non bloquante. Si Donwar veut un
brouillard total, il faudra aussi masquer ces colonnes.

### F5 — Mineur : `validateWorldV6` n'est pas appliqué aux migrations v2–v4

C'est volontaire et documenté (D76) : les très vieilles sauvegardes peuvent
avoir des champs optionnels absents. Une v5/v6, elle, doit passer la validation
stricte. Aucun défaut constaté sur la v5 → v6 réelle.

## 4. État public (lecture seule)

`GET /api/health` : `{"ok":true,"seq":32,...}`.
`GET /api/world` : `saveVersion=6, seq=32, started=false, seed=42`,
`humanEmpireId=0`, `relation["1"].proposal = null`. Aucune partie en cours :
la protection de la partie de Donwar n'est pas déclenchée.

Les vérifications interactives publiques ont été refaites après déploiement du
correctif F1/F2, en créant une partie temporaire **uniquement parce que
`started=false`**, puis en remettant le monde à zéro. Résultat mesuré :

```text
startedBefore = false
1440 px : nav = [Tableau de bord, Empire, Bâtiments, Recherche, Aide et glossaire]
          tutoriel = « ÉTAPE 1 / 10 », scrollWidth 1440 = innerWidth 1440
          axe critical/serious = 0
390 px  : mêmes quatre menus, tutoriel « ÉTAPE 1 / 10 »
          scrollWidth 390 = innerWidth 390, axe critical/serious = 0
reset   : POST /api/replace -> ok, backup world.sqlite.bak-20261130-012818-701
          startedAfter = false
```

Captures : `out/public-1440.png`, `out/public-390.png` (non versionnées).
La partie de Donwar n'a jamais été écrasée : le contrôle `started=false` a été
fait juste avant la création et la remise à zéro serveur a produit sa propre
sauvegarde.

## 5. Conclusion

Un défaut majeur (bouton mort en état hostile) et un défaut mineur de cohérence
(proposition pendante après déclaration de guerre IA) sont corrigés avec test
rouge → vert et preuves de porte. Les autres constats sont documentés. Les
contrats B15, B3, B4, sauvegarde v6 et les cinq points UX-3 sont conformes.
