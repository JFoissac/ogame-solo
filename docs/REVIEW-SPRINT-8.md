# Revue indépendante — Sprint 8 (combat 3D, phase 8, GN-10)

Date : 2026-11-30. Base auditée : `b22dddf` (« S8 docs: rapport, statut,
UI, assets, backlog, D82 et Q48 »), diff `c06bf84..b22dddf`. Correctif :
commit local `90124cf`. Dépôt de travail : `/opt/dev/ogame-solo` sur VPS
partagé (Node 22.23.5, 4 cœurs AMD EPYC, pas de GPU). Production :
`https://ogame.169-58-117-253.sslip.io`, conteneur `ogame-solo-game-1`.

Chaque porte a été relancée. Les contrats et les chiffres du
`RAPPORT-SPRINT-8.md` ont été confrontés aux sorties réelles, puis mesurés à
nouveau après correctif. Aucune remise à zéro : la partie de Donwar est
restée `started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, 10 planètes,
10 empires, `nextCombatId=1` avant et après l'intervention.

## 1. Portes relancées

### 1.1 Sur la base `b22dddf`

| Porte | Annoncé Sprint 8 | Mesuré ici | Verdict |
|---|---|---|---|
| `pnpm verify` | 341 tests / 42 fichiers | **341 / 42** | conforme |
| `pnpm build` local | base 129,83 Ko gzip, CSS 6,20 Ko | **129,83 Ko**, CSS **6,20 Ko** | conforme |
| build serveur | base 107,64 Ko gzip | **107,64 Ko** | conforme |
| `pnpm bench` | médiane 3 157 ms, hash `9070083d1486b1a1` | **3 637 ms** (`4512, 3637, 3632`), même hash | conforme à la variance |
| `pnpm verify:long` | 18/18 | **18/18**, six hashes identiques | conforme |
| `pnpm verify:decade` | PASS, 2 570 / 2 414 | **PASS**, mêmes hashes et combats | conforme |
| `pnpm verify:combat` | 10 000 OK, 0 tronqué | **10 000 OK, 0 tronqué** (2 717 ms) | conforme |
| `pnpm verify:moons` | PASS, `7a66bb523a19e436` | **PASS**, même hash | conforme |
| `pnpm test:e2e` | 21 passés, 2 ignorés | **21 passés, 2 ignorés** (2ᵉ exécution) | conforme, 1 flake transitoire (F4) |
| `pnpm test:e2e:server` | 3/3 | **3/3** | conforme |
| Perf SwiftShader | 23 fps / 17 fps | **20 fps / 16 fps** puis **28 fps / 12 fps** | variance, 60/30 non prouvés (F3) |
| Draw calls / triangles | 17 / 7 880 et 13 014 | **17 / 7 880 et 13 014** | conforme |
| Montages successifs | 15 géom., 1 texture, heap stable | **15 / 1**, heap 11,35–12,11 Mo stable | conforme |
| Build public | `index-BLwRzWfJ.js` | **`index-BLwRzWfJ.js`**, `Reports-CTK8SMMw.js`, `CombatScene-C_icessL.js`, `three.module-rG8aavqY.js` | conforme au commit `b22dddf` |

### 1.2 Après correctif (`90124cf`)

| Porte | Résultat final |
|---|---|
| `pnpm verify` | **343 tests / 43 fichiers**, vert |
| `pnpm build` local | base **129,83 Ko gzip**, CSS **6,20 Ko** |
| build serveur | base **107,63 Ko gzip** |
| chunk combat | **CombatScene 9,85 Ko gzip**, `three.module` 136,47 Ko gzip, séparés |
| `pnpm bench` | médiane **4 391 ms** (`4391, 3173, 5577`), hash `9070083d1486b1a1` |
| `pnpm verify:long` | **18/18**, six hashes identiques |
| `pnpm verify:decade` | **PASS**, seed 7 `c82c7d91d160fda5` 2 570, seed 42 `ed738fca3febb10e` 2 414 |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 tronqué (2 215 ms) |
| `pnpm verify:moons` | **PASS**, hash `7a66bb523a19e436` |
| `pnpm test:e2e` | **21 passés, 2 ignorés** (23 tests) |
| `pnpm test:e2e:server` | **3/3** |
| `pnpm exec vitest run apps/web/test/combat3d-*` | **14 tests** (9 reel, 2 layout, 2 dispose, 1 mount) |

Le hash du bench, du long game, de la décennie, du combat et des lunes est
inchangé : le correctif est une couche de présentation et ne touche pas la
simulation.

## 2. Vérification des contrats

### 2.1 Lecture seule

- `apps/web/src/combat3d/reel.ts` ne contient aucune mutation du monde, aucun
  `applyCommand` et aucune dépendance à l'état de session.
- **Défaut de preuve trouvé** : le rapport et D82 annonçaient un « test dédié »
  qui vérifie que le visionneur ne change pas `hashWorld`. Aucun test
  `hashWorld` n'existait dans `combat3d-*` (`grep` vide, voir F2). Le test a
  été ajouté.
- Le seul état persistant du visionneur est `sessionStorage` (index, vitesse,
  mode par combat). Il ne contient aucune donnée de simulation.
- Aucun bouton du visionneur n'appelle une commande : les actions sont
  lecture/pause, vitesse, rounds, analyse, fermeture.

### 2.2 Synchronisation sur le journal

- `combat3d-reel.test.ts` compare **événement par événement** les survivants
  du reel à `replayCombatJournal` sur un journal préfixe, pour trois
  scénarios (croiseur vs défenses, flotte mixte, destroyers/reapers contre
  étoiles de la mort). Les pertes finales sont lues dans le `CombatRecord`.
- Le test « journal tronqué » utilise 2 000 vs 2 000 unités : le journal
  dépasse `MAX_JOURNAL_EVENTS = 6 000`, `truncated = true`, le reel s'arrête au
  dernier événement, `stepForward()` renvoie `null`, et les totaux affichés
  restent ceux du rapport.
- Les boucliers repartent au maximum à chaque round ; les coques ne remontent
  jamais. Les coques/boucliers par exemplaire restent une convention
  d'affichage déterministe (D82/Q48), jamais présentée comme une règle OGame.
- Aucun type ni catégorie inventé : `layout.ts` ne lit que `kind`/`role` du
  catalogue existant ; `reel.ts` ne lit que le journal, le rapport et le
  catalogue.

### 2.3 Chunks et dépendances

- Build local : la base ne contient ni « Visionneuse de combat 3D », ni
  « WebGLRenderer » ; `CombatScene` et `three.module` sont des chunks séparés,
  importés en `lazy` depuis `Reports.tsx`.
- Base **129,83 Ko gzip** en local (< 130 Ko) et **107,63 Ko gzip** en build
  serveur. `@types/three` reste en développement ; aucune dépendance ajoutée
  par le Sprint 8 (`git diff c06bf84..b22dddf -- package.json pnpm-lock.yaml`
  vide).

### 2.4 Cycle de vie WebGL

- `disposeCombatObject` libère géométries, matériaux, textures et buffers
  d'instances. `combat3d-dispose.test.ts` le vérifie (dispose appelé sur
  chaque ressource).
- `ResizeObserver`, redimensionnement fenêtre, `webglcontextlost` et repli 2D
  sont couverts par l'E2E. Le perf script mesure trois montages successifs :
  géométries **15 → 15**, textures **1 → 1**, heap stable, aucun montage ne
  grossit.

### 2.5 Mobile, axe, clavier, mouvement réduit

- E2E 390 px : `scrollWidth === innerWidth`, axe 0 critical/serious.
- E2E clavier : `Espace`, `←`/`→`, `Maj+←`/`Maj+→` en analyse, `Échap`.
- E2E `prefers-reduced-motion` : démarre en pause, particules coupées.
- E2E perte de contexte : alerte puis repli sur « Journal détaillé (2D) ».
- Ces assertions passent après correctif.

### 2.6 UX-3

Aucun écran UX-3 n'a été modifié. Les E2E existants passent : minuteur réel
d'une amélioration (`onboarding.spec.ts`), compteurs serveur sans rechargement
(`server.spec.ts`), quatre menus au départ puis déblocage progressif,
ticker sans recouvrement en 1440 et 390. Pas de régression constatée.

### 2.7 Build public et docs

- Avant intervention, la production servait exactement le build serveur de
  `b22dddf` : `index-BLwRzWfJ.js` (354 053 octets), `Reports-CTK8SMMw.js`,
  `CombatScene-C_icessL.js`, `three.module-rG8aavqY.js`, CSS
  `index-C3M2jH7E.css`. Aucun chunk orphelin intermédiaire.
- Après déploiement du correctif, la production sert le nouveau build
  `index-Co5CVV-g.js`, `Reports-CjmBrOT1.js`, `CombatScene-Wva2CtHa.js` et le
  même `three.module-rG8aavqY.js`.

## 3. Findings

### F1 — Majeur : la scène 3D était reconstruite à chaque rafraîchissement serveur

**Preuve rouge.** En mode serveur, `RemoteGameSession.applyState`
(`apps/web/src/session/remoteSession.ts:382`) remplace `this.world` par le
snapshot de `/api/world` chaque seconde. `Reports.tsx` relit alors
`view.world.combats` et transmet au visionneur de nouveaux objets `journal` et
`record`, au contenu identique mais à l'identité différente. `CombatScene`
mémoïsait le reel sur ces références (`[journal, record]`) et l'effet de scène
dépendait de `reel` : le renderer WebGL était détruit et reconstruit à chaque
tick. Le build local/perf ne le voyait pas (monde muté en place) ; la
production est en mode serveur.

Test ajouté `apps/web/test/combat3d-mount.test.tsx`, exécuté contre le code
`b22dddf` :

```text
$ pnpm exec vitest run apps/web/test/combat3d-mount.test.tsx
AssertionError: expected "spy" to be called 1 times, but got 2 times
```

(jsdom n'a pas de WebGL ; chaque exécution de l'effet échoue et appelle
`onFallback`. Deux appels = deux constructions de scène pour un contenu
identique.)

**Correctif.** `CombatScene` calcule une signature de **contenu**
(`combatContentKey` : id, graine, issue, pertes, débris, nombre d'événements,
premier/dernier tir, troncature, reconstructions) et ne reconstruit le reel que
si cette signature change. Le test passe : **1** appel après un snapshot
identique.

```text
$ pnpm exec vitest run apps/web/test/combat3d-mount.test.tsx
✓ 1 test passed
```

### F2 — Majeur (contrat non prouvé) : aucun test `hashWorld` pour le visionneur

**Constat.** `RAPPORT-SPRINT-8.md` §3.1 et D82 affirment qu'un test dédié
vérifie que le visionneur ne change pas `hashWorld`. Aucun test ne le faisait :

```text
$ grep -rn "hashWorld" apps/web/src/combat3d apps/web/test/combat3d-*
(no output)
```

Le code était déjà pur, mais le contrat annoncé n'était pas prouvé.

**Correctif.** Test ajouté dans `combat3d-reel.test.ts` : un monde est créé,
`hashWorld` est relevé, le reel est construit puis parcouru (seek, frames,
sélection), et le hash est comparé. Le test est vert immédiatement — c'est un
test de non-régression sur un comportement déjà correct, pas un correctif de
code.

### F3 — Mineur : les FPS annoncés ne sont pas reproductibles au chiffre près

Les 17 draw calls, 7 880 / 13 014 triangles et l'absence de fuite sont
reproductibles. En revanche, les médianes FPS varient fortement sur ce VPS
partagé sans GPU (SwiftShader) :

| Mesure | 500 unités | 1 000 unités |
|---|---:|---:|
| Rapport initial | 23 | 17 |
| Revue, run 1 | 20 | 16 |
| Revue, run 2 | 28 | 12 |

**Conclusion inchangée** : le 60 fps à 500 unités et le 30 fps à 1 000 ne sont
**pas prouvés** ici. La méthode desktop (`COMBAT3D_FPS_SECONDS=12 ...`, même
script, JSON avec mode/viewport/médianes/p95) reste la seule façon de
trancher. Les docs sont corrigées pour donner une plage mesurée, pas un chiffre
unique.

### F4 — Mineur : E2E instable une fois sous 2 workers

La première exécution complète a échoué sur `ticker.spec.ts` 1440 px :
`newGame` a expiré après 30 s en attendant « Tableau de bord ». Le test isolé
et la seconde exécution complète passent (21 + 2). Aucune régression produit
n'est en cause : c'est la charge du serveur de dev partagé par deux workers
pendant les E2E 3D. Documenté, non masqué ; le gate final est vert.

### F5 — Mineur : le JSON de perf annonçait 10 s / 3 montages en dur

Le champ `command` de `out/combat3d-perf.json` était figé à
`COMBAT3D_FPS_SECONDS=10` même quand la mesure tournait avec 8 s. Corrigé :
le JSON reflète désormais `FPS_SECONDS` et `--mounts` réellement utilisés.

### F6 — Mineur : clé `sessionStorage` par `combatId` seulement

`hs-combat3d-${combatId}` ne distingue pas les parties. Une nouvelle partie
dans le même onglet réutilise les identifiants de combat à partir de 1 : un
combat #1 neuf peut reprendre l'index sauvegardé d'un combat #1 d'une ancienne
partie. Effet borné (index borné à `eventCount`), documenté ; non corrigé pour
ne pas changer le format de reprise dans ce sprint.

### F7 — Mineur : le bouclier affiché pour « exemplaire N » est une moyenne de type

`reel.ts` expose `unitHull` exact pour l'exemplaire sélectionné, mais
`unitShield` vaut `type.shield / type.alive` (moyenne du type), alors que la
fiche parle d'un « exemplaire ». C'est cohérent avec la convention D82/Q48
(le journal ne nomme pas l'exemplaire touché) et le code parle de valeur
« estimée », mais l'interface ne le rappelle pas. Documenté ; aucune règle de
combat n'est inventée.

### F8 — Mineur : `prefers-reduced-motion` lu une seule fois

Comme au Sprint 7 (F9), la préférence est lue au montage. Un changement en
direct nécessite de rouvrir la visionneuse. Le contrat « démarre en pause » est
tenu.

## 4. Déploiement et vérification publique

**Protection de la partie de Donwar.** Contrôle avant action :
`/api/world` → `started=true, seq=36, saveVersion=6, seed=42,
humanEmpireId=0, 10 planètes, 10 empires, nextCombatId=1, nextEntityId=11`.
Aucune remise à zéro, aucune création de partie, aucune commande envoyée.

Sauvegarde à froid après `docker compose stop game` :

```text
data/world.sqlite.bak-20261130-074134  471 040 octets
```

Puis rsync hors `data/`, `.env*`, `node_modules/`, `.git/`, `dist/`, `out/`,
`test-results/`, `playwright-report/`, `docker compose build && up -d`.

Après démarrage :

```text
conteneur ogame-solo-game-1 -> healthy
/api/health -> {"ok":true,"seq":36,...}
bundle      -> /assets/index-Co5CVV-g.js
chunks      -> Reports-CjmBrOT1.js (11 814 o), CombatScene-Wva2CtHa.js
               (28 016 o), three.module-rG8aavqY.js (549 922 o),
               index-C3M2jH7E.css (29 162 o)
```

Monde préservé avant/après, mêmes valeurs :

```text
started=true, seq=36, seed=42, humanEmpireId=0,
planètes=10, empires=10, nextCombatId=1, nextEntityId=11
```

**Lecture seule sur l'URL publique.** Accueil réel chargé à 1440 et 390 px,
sans snapshot :

```text
out/review-public-home-final.json
favicon          : 200 image/svg+xml
1440 : overflow 0 (1440 = 1440), axe critical/serious 0
390  : overflow 0 (390 = 390), axe critical/serious 0
requêtes non-GET vers /api : 0
startedBefore=true, seqBefore=36 ; startedAfter=true, seqAfter=36
worldPreserved=true
```

**Rejeu 3D du build réellement déployé, avec un combat de test en mémoire**
(`out/review-public-combat3d.mjs`, snapshot servi à `/api/world`, WebSocket
neutralisé, aucune commande) :

```text
out/review-public-combat3d.json
startedBefore=true, seqBefore=36
startedAfter=true,  seqAfter=36
worldPreserved=true
1440 : overflow 0, axe critical/serious 0, 3D rendue (82 unités,
       16 draw calls, 224 événements), lecture en cours (eventIndex 21)
390  : overflow 0, axe critical/serious 0, mouvement réduit -> pause
requêtes non-GET vers /api : 0
```

Captures : `out/review-public-combat3d-1440.png`,
`out/review-public-combat3d-390.png`. La production ne contient encore aucun
combat (`combats=0`, `nextCombatId=1`) : le rapport ouvert et rejoué est un
combat de test injecté uniquement dans le snapshot mémoire. `data/world.sqlite`
de production n'a pas été modifié.

## 5. Performance finale (après correctif)

Commande :
`COMBAT3D_FPS_SECONDS=8 pnpm exec tsx scripts/verify-combat3d.ts --mounts 3`
(Chromium headless SwiftShader, 1440×900, VPS partagé sans GPU).

| Combat | Unités | Événements | Draw calls | Triangles | FPS médian | FPS p95 |
|---|---:|---:|---:|---:|---:|---:|
| 500 | 500 | 1 374 | 17 | 7 880 | **28** | 40 |
| 1 000 | 1 000 | 2 725 | 17 | 13 014 | **12** | 21 |

Sur deux exécutions de la revue, les médianes vont de **20 à 28 fps** à 500
unités et de **12 à 17 fps** à 1 000. Le budget de draw calls (< 150), les
triangles et la mémoire sont tenus ; **le 60 fps à 500 et le 30 fps à 1 000 ne
sont pas prouvés ici**. La même commande sur un desktop avec GPU tranche.

Montages successifs : géométries **15 → 15**, textures **1 → 1**, heap
**12,11 Mo stable** sur 3 montages. Aucune croissance.

## 6. Conclusion

Un défaut majeur réel a été trouvé et corrigé : en mode serveur, la scène 3D
se reconstruisait à chaque snapshot (F1), avec un test rouge avant et vert
après. Un contrat annoncé n'était pas prouvé (F2) et a reçu son test
`hashWorld`. Les autres constats sont mineurs et documentés (variance FPS,
flake E2E transitoire, métadonnées de perf, clé de session, bouclier moyen,
préférence de mouvement réduit lue au montage).

Les contrats de lecture seule, de synchronisation événement par événement, de
journal tronqué sans invention, de pertes issues du rapport, de chunk séparé,
de budget de draw calls, de cycle de vie WebGL, de mobile 390, d'accessibilité,
de clavier et de repli 2D sont conformes. Les cinq points UX-3 ne régressent
pas. Les hashes de simulation sont inchangés. Le 60/30 fps reste **non prouvé**
sur ce VPS sans GPU et est présenté comme tel. La partie de Donwar est
préservée. La phase 9 n'a pas été commencée.
