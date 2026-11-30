# Revue indépendante — Sprint 10 (contenu et rétention)

Date : 2026-11-30. Base auditée : `d71ffd6` (« Revue S9 … »), diff
`d71ffd6..2bca8bf`. Le HEAD réel du dépôt est **`2bca8bf`**, un commit de
documentation au-dessus de `52e7f18` (note sur un timeout E2E transitoire) ; le
code livré est donc bien celui des commits `1249759`, `e052f71`, `1294132`,
`52e7f18`. Correctif de revue : **`40f5493`**. Dépôt de travail
`/opt/dev/ogame-solo` (Node 22.23.5), production
`https://ogame.169-58-117-253.sslip.io`, conteneur `ogame-solo-game-1`.

Chaque porte annoncée dans `RAPPORT-SPRINT-10.md` a été relancée, puis
remesurée après correctif. **Aucun bloquant n'a été trouvé.** Cinq défauts réels
majeurs et un défaut de porte mineur sont corrigés avec un test rouge avant /
vert après ; trois limites sont documentées sans être corrigées (hors du
périmètre de la revue).

## Protection de la partie de Donwar

`/api/world` a été lu avant toute action : `started=true`, `seq=36`, `seed=42`,
`humanEmpireId=0`, 10 empires, 10 planètes, 0 flotte, `nextEntityId=11`,
`nextCombatId=1`, `saveVersion=7`, aucun champ `llm`. Aucune remise à zéro,
aucune commande de jeu, aucune écriture directe sur `data/world.sqlite`.
Sauvegarde à froid après arrêt du conteneur, puis procédure documentée
(`rsync` hors `data/`, `.env*`, `node_modules/`, `.git/`, `dist/`, `out/`,
`test-results/`, `playwright-report/`, `docker compose build && up -d`).

## 1. Portes relancées

### 1.1 Base auditée (`2bca8bf`)

| Porte | Annoncé S10 | Mesuré ici | Verdict |
|---|---|---|---|
| `pnpm verify` | 397 tests / 50 fichiers | **397 / 50** | conforme |
| `pnpm test:server` | 53 / 9 | **53 / 9** | conforme |
| `pnpm test:e2e` | 21 passés, 2 ignorés | **20 passés, 1 échec, 2 ignorés** | **divergence (F6)** |
| `pnpm test:e2e:server` | 3/3 | **3/3** | conforme |
| build local (Vite) | 139,69 Ko gzip | **139,69 Ko** | conforme |
| bundle prod servi | `index-pMbcfrrq.js` 374 868 octets | **374 868 octets**, sha identique au conteneur | conforme |
| `pnpm verify:long` | 18/18 | **18/18**, `7717831ebda8a062` | conforme |
| `pnpm verify:decade` | PASS | **PASS** (`c5aca3045e01e438`, `33be47bd9d736a41`) | conforme |
| `pnpm verify:combat` | 10 000 OK, 0 tronqué | **10 000 OK, 0 tronqué** | conforme |
| `pnpm verify:moons` | PASS | **PASS** (`5fbf95752c47b079`) | conforme |
| migration v6→v7 sur copie prod | `stateIdentical:true` | **`stateIdentical:true`**, `seq 36`, aucun rétroactif | conforme |

Les hashes décennie/lunes diffèrent de `REVIEW-SPRINT-9.md` uniquement parce que
`saveVersion` est passé de 6 à 7 (champ hashé) ; deux exécutions de la même
graine restent identiques et le hash IA 365 j `7717831ebda8a062` est inchangé.

### 1.2 Après correctif (`40f5493`, déployé)

| Porte | Résultat final |
|---|---|
| `pnpm verify` | **404 tests / 50 fichiers**, vert (7 tests de régression ajoutés) |
| `pnpm test:server` | **53 tests / 9 fichiers**, vert |
| `pnpm build` local | vert, base **140,08 Ko gzip**, CSS `index-CB4GKnEO.css` 30 073 octets |
| build serveur | **`index-C-0X5IUP.js`**, **375 152 octets**, gzip `-9` ~111,7 Ko |
| `pnpm test:e2e` | **21 passés, 2 ignorés** (sélecteur corrigé, F6) |
| `pnpm test:e2e:server` | **3/3** |
| `pnpm verify:long` | **18/18**, hashes inchangés |
| `pnpm verify:decade` | **PASS**, `c5aca3045e01e438` / `33be47bd9d736a41` |
| `pnpm verify:combat` | **10 000 OK, 0 tronqué** |
| `pnpm verify:moons` | **PASS**, `5fbf95752c47b079` |
| hash doré IA 365 j / 10 empires | **`7717831ebda8a062`** (inchangé) |

## 2. Contrats vérifiés

- **Jour métier 04:00.** `businessDay` = `floor((now + 20 h) / 24 h)`, aucun
  `Date.now`/`new Date` dans `packages/sim/src` (test de balayage existant). Un
  test ajouté vérifie l'indépendance au fuseau (`Pacific/Kiritimati` vs
  `America/New_York`) et la frontière 04:00.
- **Migration v6→v7.** `scripts/verify-retention-migration.ts` exécuté sur une
  copie de `data/world.sqlite.bak-20261130-104711` (v6) :
  `stateIdentical:true`, `saveVersion 7`, `seq 36`, planètes/files/ressources/
  bâtiments/recherches/flottes identiques, `lastClaimedDay:null`,
  `totalClaims:0`, calendrier vide. Aucun champ rétroactif.
- **Idempotence.** Par état (`lastClaimedDay`, `ordersDay`, `packKeys`,
  `event.rewardClaimed`, `order.claimed`) et par `commandId` serveur
  (`INSERT` clé primaire, rejeu renvoyant le résultat mémorisé). Le test de
  rejeu et le second onglet sont couverts ; après redémarrage l'état est persisté
  dans `world.state_json` et rechargé.
- **Série / sceaux / calendrier.** Paliers 3/7/14/30/60/100/180/365, gel d'un
  jour manqué, max 2, calendrier 28 jours indépendant. Le sceau mensuel annoncé
  par D86 n'était pas implémenté (F2), corrigé.
- **Cadeau.** 30 min de production de la capitale plafonnées, 1 fragment garanti,
  10 % d'objet, refus si déjà réclamé.
- **Ordres.** Tirage `deriveRng(seed, 702±salt, jour)`, trois types distincts,
  progression sur les compteurs existants, remplacement une fois par jour,
  récompenses bornées, fragments à la place des points de commandement.
- **Décret.** Un seul actif, 24 h, expiration propre, effets recherche/carburant
  appliqués à la mise en file/départ. Le bonus de production était dépendant du
  découpage des ticks (F1), corrigé.
- **Secteur.** Système déterministe par graine + jour, +50 % de butin en
  expédition, aucune nouvelle règle de vol (la position 16 reste réservée à
  l'expédition).
- **Packs de retour.** Paliers/protections 2 h/6 h/12 h et 48 h/72 h/168 h,
  aucune perte de bâtiment ni recherche. Le palier grimpait pendant l'activité
  quotidienne (F4), corrigé.
- **Objets.** 13 objets de DATA-ITEMS §6, piles maximales, doublons en reliques,
  effets réels du sceau, des fragments (10 = blueprint) et de la balise. Les
  fragments perdus lors d'un gain multiple étaient convertis en reliques (F5),
  corrigé.
- **Succès / titres / chronique.** 55 succès data-driven (test
  seuil−1/seuil pour chacun), titres de série, chronique alimentée par le
  journal structuré sans LLM (test ajouté).
- **Événements et nids.** Déterministes graine + jour, raid par `resolveCombat`,
  directeur qui ne crédite aucune ressource. La tempête déposait ses débris en
  position 16, non recyclable (F3), corrigé.
- **UI.** Rituel uniquement dans `Today.tsx`, aucun nouveau menu de gauche, les
  quatre menus de départ et le déverrouillage progressif restent couverts par
  `onboarding.spec.ts`. Les cinq points UX-3 passent dans les E2E.

## 3. Findings

### F1 — Majeur : le bonus de production du décret dépendait du découpage des ticks

**Preuve rouge.** `Simulation.settle` calculait `activeProductionBonusBp` à
l'instant cible puis appliquait ce bonus constant à tout l'intervalle. Un même
décret de production donnait des ressources différentes selon qu'on avançait
heure par heure ou d'un seul saut, ce qui viole le contrat documenté
« appels répétés = un seul saut » et le rattrapage serveur.

```text
$ # sonde avant correctif (décret production à t=0, même graine)
hourly { metal: 5918700, crystal: 2656900, hash: 'f0889e4180026cbd' }
jump24 { metal: 5576000, crystal: 2512000, hash: 'd52e0adae466bb56' }
jump12 { metal: 5754800, crystal: 2587600, hash: 'f2f8443851177044' }
equal-h-j false
```

**Correctif.** `accruePlanetWithRetention` découpe l'intervalle aux bornes
exactes du décret (`chosenAt`/`expiresAt`) et de la balise, et applique le bon
taux par segment. Tous les appels d'accumulation du moteur passent par ce
helper ; les planètes IA sont accumulées au taux de base, donc les hashes dorés
IA sont inchangés. Test
`revue indépendante S10 — régressions > décret production : le résultat ne
dépend pas du découpage des appels` (rouge avant, vert après) :

```text
$ git stash push -- packages/sim/src && \
  pnpm exec vitest run packages/sim/test/retention.test.ts -t "découpage"
AssertionError: expected { metal: 5918700, … } to deeply equal { metal: 5576000, … }
```

### F2 — Majeur : le sceau mensuel de D86 n'était pas implémenté

**Preuve rouge.** `lastSealDay` était déclaré et initialisé mais jamais lu ni
écrit ; seul `STREAK_MILESTONES` accordait des sceaux aux jours 7 et 14. Le
rapport annonce pourtant « sceau au jour 14 puis un par mois ».

```text
$ git stash push -- packages/sim/src && \
  pnpm exec vitest run packages/sim/test/retention.test.ts -t "sceau mensuel"
AssertionError: expected +0 to be 1
```

**Correctif.** Après avoir atteint le palier 14, `lastSealDay` fixe la cadence
et un sceau est accordé tous les 30 jours de jeu, dans la limite de 2. D86 est
précisé. Test ajouté (jour 44, `seals` passe de 0 à 1).

### F3 — Majeur : la tempête de débris déposait un champ non recyclable

**Preuve rouge.** Le champ était créé à la position 16 du système du jour, mais
`launchFleet` en mission `recycle` refuse la position 16 (« réservée à
l'expédition »). Le rapport affirme pourtant que le champ est « recyclable par la
mission existante ».

```text
field at pos16: { galaxy: 1, system: 65, position: 16, … }
recycle rejected: coordonnée position invalide 16
```

Et dans le test de régression sur l'ancien code :

```text
AssertionError: expected 16 to be less than or equal to 15
```

**Correctif.** Le champ tombe à la position 8 du système du jour
(`STORM_DEBRIS_POSITION`), donc recyclable sans toucher aux règles de vol. Test
ajouté : trouve une tempête, vérifie `1 ≤ position ≤ 15` puis lance un recyclage
sans exception.

### F4 — Majeur : le pack de retour grimpait pendant une activité quotidienne

**Preuve rouge.** `packAnchorDay` n'avançait que si l'écart était < 3 jours.
Après une absence de 3 jours ou plus, l'ancre restait figée même en jouant
chaque jour : `daysAbsent` continuait de croître et le palier passait de court à
moyen puis long, offrant 72 h puis 168 h de protection sans nouvelle absence.

```text
$ git stash push -- packages/sim/src && \
  pnpm exec vitest run packages/sim/test/retention.test.ts -t "palier ne grimpe"
AssertionError: expected 'medium' to be 'short'
```

**Correctif.** À la première réclamation qui suit une absence ≥ 3 j, le palier
est figé dans `packKeys` (`ready:<ancre>:<jours>`), puis l'ancre avance chaque
jour. Une réclamation de cadeau ne détruit donc toujours pas le pack (D90), mais
le palier ne grimpe plus. Test : après 3 jours joués, 3 jours manqués puis 7
jours joués, le pack reste `short`, `daysAbsent=4`, `48 h`, puis se réclame.

### F5 — Majeur : un gain multiple de fragments en perdait une partie en reliques

**Preuve rouge.** `grantItem` remplissait la pile à 10 puis convertissait le
reste en reliques avant de transformer les 10 fragments en blueprint. Avec 8
fragments en stock, un gain de 5 donnait 0 fragment + 1 blueprint + 3 reliques au
lieu de 1 blueprint + 3 fragments.

```text
$ git stash push -- packages/sim/src && \
  pnpm exec vitest run packages/sim/test/retention.test.ts -t "fragments : 8"
AssertionError: expected +0 to be 3
```

**Correctif.** Les fragments s'accumulent puis se convertissent par paquets de
10, sans passer par la pile maximale ni perdre le reste. Test ajouté. D91 est
précisé.

### F6 — Mineur : l'E2E `fleet-report` échouait en mode strict sous charge

**Preuve.** Dans la suite complète, `getByText('Vainqueur')` trouvait deux
éléments (le panneau de détail et la visionneuse 2D chargée en différé), alors
que le test isolé passait.

```text
Error: strict mode violation: getByText('Vainqueur') resolved to 2 elements
1 failed, 2 skipped, 20 passed
```

**Correctif.** Le test cible `.first()` sur les deux libellés. La suite complète
repasse à **21 passés, 2 ignorés**. Le doublon d'affichage (résumé + visionneuse)
est normal, pas un défaut produit.

### F7 — Mineur (documenté, non corrigé) : sources d'objets de DATA-ITEMS non branchées

DATA-ITEMS §6.1 prévoit 35 % d'objet en expédition et 50 % sur épave pirate. En
Sprint 10, D91 borne les drops au cadeau, aux ordres, aux packs et aux
événements ; l'expédition et l'épave ne déposent pas d'objet. C'est une limite de
périmètre (les effets de combat des objets sont eux aussi hors sprint), pas une
contradiction avec D91. À brancher dans une phase ultérieure.

### F8 — Mineur (documenté, non corrigé) : `totalResourcesClaimed` compte avant plafonnement

`grantReward` ajoute la récompense au total avant `clampResources`. Le garde-fou
D94 est donc plus strict que la réalité (il surestime légèrement), sans risque
économique. Corrigeable en comptant le delta réellement crédité.

### F9 — Mineur (documenté, non corrigé) : libellés d'ordres « Lancer » mais progression à l'arrivée

Les ordres « Lancer une recherche / une flotte / une expédition » progressent sur
l'événement de fin ou d'arrivée (niveau terminé, rapport de mission), pas sur la
mise en file ou le départ. La progression reste branchée sur des événements
existants et bornée, mais le libellé est plus large que la condition. À aligner
si Donwar souhaite une validation au départ.

### F10 — Constat : le HEAD audité (`2bca8bf`) dépasse `52e7f18` d'un commit de docs

Aucun impact code. La mission citait `52e7f18` ; le commit supplémentaire ne
touche que `docs/RAPPORT-SPRINT-10.md`.

## 4. Déploiement et vérification publique

1. `/api/world` relu : `started=true`, `seq=36` (protection respectée).
2. `docker compose stop game`, puis sauvegarde à froid
   `data/world.sqlite.bak-20261130-114624` (471 040 octets, sha256 identique à
   `data/world.sqlite` au moment de l'arrêt).
3. `rsync` du code hors `data/`, `.env*`, `node_modules/`, `.git/`, `dist/`,
   `out/`, `test-results/`, `playwright-report/` ; `docker compose build &&
   docker compose up -d`.
4. Conteneur **healthy** ; logs sans erreur ; rattrapage de 263 254 ms appliqué.

| Contrôle | Résultat |
|---|---|
| `/api/health` | `ok=true`, `seq=36` |
| `/api/world` | `200`, `started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, **10 empires**, **10 planètes**, `nextEntityId=11`, `nextCombatId=1`, `saveVersion=7` |
| Champ `llm` public | **absent** |
| Rétention prod | `day=1`, `lastClaimedDay=null`, `totalClaims=0`, `seals=0` (aucun rétroactif) |
| `/` | **200** |
| `/favicon.ico` | **200 `image/x-icon`** |
| Build servi | `assets/index-C-0X5IUP.js` **375 152 octets**, sha256 identique au fichier du conteneur ; `assets/index-CB4GKnEO.css` 30 073 octets |
| Sauvegardes | `.bak-20261130-104711` (v6), `.bak-20261130-110016` (v7) et `.bak-20261130-114624` présentes |

La partie de Donwar est intacte : `seq=36`, mêmes compteurs, aucune commande
jouée. La nouvelle version ajoute uniquement le code de rétention corrigé ; la
base v7 déjà en place est revalidée au chargement sans migration destructive.

## 5. Limites

- Phase 11 (audio, accessibilité complète, soak test) non commencée.
- Effets des objets hors sceau/fragment/balise non implémentés (D91).
- Sources d'objets expédition/épave de DATA-ITEMS §6.1 non branchées (F7).
- Aucun appel LLM réel/payant ; la chronique reste autonome.
- Le temps humain du rituel (< 90 s) reste un objectif d'interface non mesuré
  automatiquement.
- F8 et F9 documentés, non corrigés.

## 6. Conclusion

Aucun bloquant. Cinq défauts majeurs ont été trouvés et corrigés : le bonus de
production dépendait du découpage des ticks (F1), le sceau mensuel de D86
manquait (F2), les débris de tempête étaient déposés en position 16 non
recyclable (F3), le pack de retour grimpait pendant l'activité quotidienne (F4)
et un gain multiple de fragments en perdait une partie (F5). Un défaut de porte
mineur (F6) est corrigé ; trois limites sont documentées (F7–F9). Les hashes
dorés IA sont inchangés (`7717831ebda8a062`), le schéma reste v7, la migration
v6→v7 sur copie de prod est identique, la partie de Donwar est préservée et la
production sert désormais `index-C-0X5IUP.js` (375 152 octets).
