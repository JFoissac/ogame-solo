# Revue indépendante — Sprint 9 (LLM API, phase 9)

Date : 2026-11-30. Base auditée : `862ab33` (« S9 docs: référence du commit
livré »), diff `c8d52d9..862ab33`. Commits livrés : `f8a1968` (code) puis
`862ab33` (docs seules). Correctif de revue : **`74df4a4`**. Dépôt de travail :
`/opt/dev/ogame-solo` (Node 22.23.5, VPS partagé 4 cœurs, pas de GPU).
Production : `https://ogame.169-58-117-253.sslip.io`, conteneur
`ogame-solo-game-1`.

Chaque porte a été relancée. Les contrats et les chiffres du
`RAPPORT-SPRINT-9.md` ont été confrontés aux sorties réelles, puis remesurés
après correctif. **Aucun bloquant n'a été trouvé.** Trois défauts majeurs réels
et cinq mineurs sont documentés ci-dessous ; les majeurs et trois mineurs sont
corrigés avec un test rouge avant / vert après.

**Protection de la partie de Donwar.** `/api/world` a été lu avant toute
action : `started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, 10 empires,
10 planètes, `nextEntityId=11`, `nextCombatId=1`. Aucune remise à zéro, aucune
création de partie, aucune commande de jeu. La base n'a jamais été éditée
directement : sauvegarde à froid puis procédure documentée.

## 1. Portes relancées

### 1.1 Sur la base `862ab33`

| Porte | Annoncé Sprint 9 | Mesuré ici | Verdict |
|---|---|---|---|
| `pnpm verify` | 370 tests / 48 fichiers | **370 / 48** | conforme |
| `pnpm test:server` | 43 tests / 8 fichiers | **43 / 8** | conforme |
| `pnpm build` local | base 130,27 Ko gzip, CSS 6,20 Ko | **130,27 Ko** (Vite), CSS **6,20 Ko** | conforme |
| build serveur | `index-B5IzyHKC.js`, 106 731 octets gzip | **`index-B5IzyHKC.js`**, 355 060 octets, gzip 106 476 | conforme |
| `pnpm test:e2e` | 21 passés, 2 ignorés | **21 + 2** | conforme |
| `pnpm test:e2e:server` | 3/3 | **3/3** | conforme |
| `pnpm bench` | hash `9070083d1486b1a1` | **`9070083d1486b1a1`**, médiane 4 494 ms | conforme |
| `pnpm verify:long` | 18/18 | **18/18**, six hashes identiques | conforme |
| `pnpm verify:decade` | PASS | **PASS** (`c82c7d91d160fda5`, `ed738fca3febb10e`) | conforme |
| `pnpm verify:combat` | 10 000 OK, 0 tronqué | **10 000 OK, 0 tronqué** | conforme |
| `pnpm verify:moons` | PASS, `7a66bb523a19e436` | **PASS**, même hash | conforme |
| JSON invalide | 30,00 % → 0,00 % | **30,00 % → 0,00 %** | conforme (test renforcé, F9) |

La production servait bien le build de `862ab33` (`index-B5IzyHKC.js`,
`index-C3M2jH7E.css`), conteneur healthy, aucun chunk orphelin. Backup
`data/world.sqlite.bak-20261130-084038` (471 040 octets) présent.

### 1.2 Après correctif (`74df4a4`)

| Porte | Résultat final |
|---|---|
| `pnpm verify` | **378 tests / 49 fichiers**, vert |
| `pnpm test:server` | **51 tests / 9 fichiers**, vert |
| `pnpm build` local | base **130,27 Ko gzip** (Vite), `gzip -9` **128 506 octets**, CSS 6,20 Ko |
| build serveur | **`index-BLZnxQzj.js`** (355 048 octets, gzip `-9` 106 488), `index-C3M2jH7E.css` |
| chunks | `CombatScene-CQTEaTY4.js` 9,85 Ko gzip, `three.module-rG8aavqY.js` 136,47 Ko, séparés |
| `pnpm test:e2e` | **21 passés, 2 ignorés** |
| `pnpm test:e2e:server` | **3/3** |
| hashes simulation | `9070083d1486b1a1`, `c82c7d91d160fda5`, `ed738fca3febb10e`, `7a66bb523a19e436` inchangés |

Les hashes de simulation ne bougent pas : le correctif touche le worker, la
validation, la collecte et la rétention, jamais le moteur.

## 2. Vérification des contrats

- **Aucun réseau dans le tick.** `GameService.tick` n'appelle que
  `beforeTick`/`afterTick`, qui ne font que des lectures/écritures SQLite et
  des calculs purs. Le `fetch` vit dans le timer `setInterval` du
  `LlmWorker`. Le test « fournisseur lent 2 s » mesure un tick **< 250 ms** et
  un monde qui avance.
- **Le LLM ne touche pas l'état autoritaire.** Seuls `world.ai.llm` (drapeau
  de configuration) et `Empire.llmDirective` (option validée) sont écrits. Le
  worker ne fait qu'écrire en base. Une option hors liste, un `optionId`
  inconnu, une confiance basse ou une option non réalisable retombent sur le
  plan déterministe. Le monde LLM éteint garde le hash `9070083d1486b1a1` et
  `saveVersion=6`.
- **File SQLite.** `llm_job.decision_key` est clé primaire, `enqueue` utilise
  `INSERT OR IGNORE`, les clés `strategy:<empire>:<slot>`, `news:<jour>` et
  `diplo:<instant>:<empire>:<type>:<hash>` sont stables. `llm_message` a
  `decision_key` en clé primaire (`INSERT OR IGNORE`). Les jobs `inflight`
  repassent `pending` au démarrage et à l'arrêt. Un arrêt pendant un appel est
  testé : le job reste `pending` puis est rejoué.
- **Concurrence.** SQLite en WAL, `busy_timeout=5000`, écritures synchrones
  d'un seul processus. Le tick et le drain ne partagent jamais une attente :
  le worker n'attend que le `fetch`, le tick n'attend rien. Le test du
  fournisseur lent exerce réellement les deux sur la même base.
- **Retries / timeout.** Tentatives bornées (`maxAttempts`), backoff
  exponentiel `base × 2^(n-1)`, timeout **par fournisseur** avec
  `AbortController` propagé au `fetch` (F1), arrêt propre sans job perdu.
- **Validation stricte.** Clés exactes, `optionId` appartenant aux options,
  `confidence ∈ [0,1]`, message ≤ 200 **caractères Unicode**, 1 à 3 titres
  ≤ 160 caractères Unicode, repli déterministe si hors schéma. Les bornes
  comptaient auparavant des unités UTF-16 (F2).
- **Budget et clés.** Sans `DEEPSEEK_API_KEY`/`GEMINI_API_KEY`,
  `enabled=false`, aucun worker, aucune requête, aucun champ `llm` dans
  `/api/world`, aucune variable LLM dans le conteneur. Le plafond mensuel
  n'est actif qu'avec `LLM_MONTHLY_BUDGET_USD` **et** les deux prix ; sans ces
  variables, aucun prix n'est inventé et le coût en USD reste 0.
- **Secrets.** `grep` dédié : les clés ne sont lues que dans
  `apps/server/src/llm/config.ts`. Aucun en-tête `Authorization`, aucun prompt
  complet, aucune clé dans les logs JSON, le client ou les erreurs stockées.
  Les logs ne portent que `decisionKey`, `kind`, `provider`, latence, tokens,
  hash de prompt.
- **Cache.** Clé `(kind, promptHash)` et `promptHash` couvre version, type et
  prompt complet (empire, événements, options, jour). Deux empires ou deux
  jours différents donnent des hashes différents (test dédié). Rétention
  bornée (F3).
- **Prompt / injection.** Les textes du monde restent des données dans le
  prompt ; le schéma stratégie n'autorise qu'un `optionId` de la liste. Les
  messages sont rendus en texte React (aucun `dangerouslySetInnerHTML`) et
  bornés.
- **Snapshot et UI.** `broadcast` est protégé par `broadcasting` (pas de
  récursion infinie) et pousse un message LLM sans changement de hash. Le
  serveur omet `llm` quand le worker est éteint ; le client efface alors un
  éventuel état précédent (F6). Les panneaux LLM restent masqués LLM éteint.
- **UI-acquis Sprints 0–8.** Les E2E réexécutés couvrent les cinq points UX-3
  (minuteur réel, compteurs sans reload, un seul bouton animé, quatre menus
  puis déverrouillage), la visionneuse 3D, le mobile 390, l'accessibilité et le
  clavier, sans régression.

## 3. Findings

### F1 — Majeur : le fournisseur de secours était privé de sa chance après un timeout du principal

**Preuve rouge.** Le worker créait **un seul** `AbortController` avec un timer
`timeoutMs` pour tout le routage. Quand DeepSeek dépassait le délai, le signal
était déjà `aborted` ; `RoutingProvider` passait alors à Gemini avec ce même
signal, et un `fetch`/provider réel le rejette immédiatement. Le secours n'était
donc jamais appelé sur le mode de panne le plus courant (timeout). Le test de
bascule existant ne couvrait qu'un HTTP 503, jamais un timeout.

```text
$ pnpm exec vitest run apps/server/test/llm-review.test.ts
FAIL  … > le fournisseur de secours est essayé avec son propre timeout après un timeout du principal
AssertionError: expected 'Repli.' to be 'Gemini prend le relais.'
```

**Correctif.** `RoutingProvider` gère désormais un timeout **par fournisseur** :
chaque tentative a son propre `AbortController` (timer de `config.timeoutMs`)
tout en restant annulable par le signal d'arrêt du worker
(`managesTimeouts`). Le worker n'ajoute plus de délai global quand le routage
gère les timeouts. Le secours reçoit un signal neuf.

```text
$ pnpm exec vitest run apps/server/test/llm-review.test.ts
✓ … > le fournisseur de secours est essayé avec son propre timeout …
```

### F2 — Majeur : les bornes de message/titre comptaient des unités UTF-16, pas des caractères Unicode

**Preuve rouge.** `message.length > 200` et `headline.length > 160` comptent
les unités UTF-16 : un émoji vaut 2. Un message de **200 caractères** composés
d'émojis (400 unités) était rejeté et remplacé par le repli, alors qu'il
respecte la borne « 200 caractères » de la spec. Le repli tronquait aussi par
`.slice`, avec risque de couper une paire de substituts.

```text
AssertionError: expected 'fallback' to be 'llm'
```

**Correctif.** `charCount` compte les points de code (`Array.from`), utilisé
pour les messages et les titres ; `truncateChars` tronque sans couper une paire
de substituts dans le repli. Bornes vérifiées à 200/201 émojis et 160/161.

### F3 — Majeur : aucune purge des tables LLM, croissance non bornée

**Preuve rouge.** Aucune requête `DELETE` sur `llm_job`, `llm_usage`,
`llm_cache` ni `llm_message` ; aucune rétention documentée. Sur un serveur
24/7 avec clé, la file, le cache, l'usage et les messages croissent
indéfiniment. Le contrat de revue exige une purge ou une rétention documentée.
Le test de rétention échouait sur une méthode absente :

```text
TypeError: Cannot read properties of undefined (reading 'jobDays')
```

**Correctif.** `WorldStore.pruneLlm` supprime les jobs terminés (`done`,
`failed`, `skipped`) de plus de **30 j**, l'usage de plus de **90 j** (trois
mois, au-delà du mois budgétaire), le cache de plus de **30 j**, et ne garde
que les **1 000** messages les plus récents. La purge tourne dans le worker
toutes les 6 h, jamais dans le tick. Les jobs en attente et récents sont
conservés.

### F4 — Mineur : un hit de cache consommait le plafond quotidien d'appels

**Preuve rouge.** Chaque hit de cache insérait une ligne `llm_usage`, et
`llmCallsSince` comptait toutes les lignes : après quelques prompts répétés, le
plafond `LLM_MAX_CALLS_PER_DAY` était atteint sans aucun appel API, forçant des
replis inutiles.

```text
AssertionError: expected false to be true
```

**Correctif.** Un hit de cache ne crée plus de ligne d'usage (tokens et coût
nuls) ; le plafond ne compte que les vrais appels et les vrais échecs. Test :
4 jobs identiques, 1 appel API, 4 messages `llm`.

### F5 — Mineur : les événements diplomatiques au-delà de quatre par tick étaient perdus

**Preuve rouge.** `collectDiplomacy` s'arrêtait après 4 insertions puis écrivait
le curseur à `journal.length`, sautant définitivement les événements restants.

```text
AssertionError: expected null not to be null
```

**Correctif.** Le curseur n'avance que sur les entrées réellement traitées ; les
événements non traités sont repris au tick suivant. Test : 6 guerres, 2 ticks,
6 jobs.

### F6 — Mineur : les panneaux LLM pouvaient rester affichés après extinction du worker

`RemoteGameSession.applyState` ne mettait à jour `this.llm` que si `llm` était
présent, sans jamais l'effacer quand le serveur l'omettait. **Correctif.** Le
client remet l'état à `null` quand `llm` est absent, donc les panneaux
disparaissent si le worker est coupé.

### F7 — Mineur (documenté, non corrigé) : fenêtre de perte entre job `done` et insertion du message

`llmRecordSuccess` (UPDATE autocommit) puis `publish`/`llmInsertMessage`
(INSERT autocommit) sont deux écritures séparées. Un arrêt brutal entre les
deux terminerait le job sans jamais insérer le message ; comme le job est
`done`, il ne serait pas rejoué. Le message est perdu, sans doublon. Probabilité
très faible (fenêtre de quelques instructions), LLM désactivé en production.
Correction possible : transaction unique job+message. Non faite pour ne pas
élargir le périmètre de cette revue.

### F8 — Mineur (documenté, non corrigé) : une directive terminée mais non appliquée est datée à l'heure du redémarrage

`beforeTick` applique les jobs stratégiques `done` non appliqués avec
`at = world.nowMs` et `expiresAt = world.nowMs + 12 h`, sans comparer à
`job.atGameMs`. Après un arrêt, un job terminé juste avant l'arrêt est donc
traité comme une décision fraîche. Fenêtre très courte en pratique (le tick
applique sous la seconde) et sans effet sur l'état autoritaire hors directive.
Documenté ; une garde `atGameMs` est possible plus tard.

### F9 — Mineur (corrigé) : le test « JSON invalide après repli » ne comptait jamais d'invalide

Le test incrémentait `afterInvalid += 0` pour chaque cas : le taux « après
repli » valait 0 par construction, sans prouver que le repli repasse le schéma.
**Correctif.** Chaque repli est revalidé par `validateResponse` ; taux brut
30,00 %, taux après repli 0,00 %, avec preuve réelle.

### F10 — Constat (pas un défaut) : « 130,27 Ko » est l'estimation Vite

Le bundle local affiche **130,27 Ko** dans Vite, ce qui dépasse « 130 Ko » si on
lit ce chiffre comme des octets. La mesure `gzip -9` réelle est de
**128 506 octets** (125,5 Kio), donc sous le budget de 130 Ko. Le chiffre du
rapport est reproduit ; la nuance est précisée pour éviter une fausse alerte.

## 4. Déploiement et vérification publique

Sauvegarde à froid après `docker compose stop game`, conteneur arrêté et WAL
checkpointé :

```text
data/world.sqlite.bak-20261130-093900  471 040 octets
sha256 identique à data/world.sqlite
```

`rsync` du dépôt hors `data/`, `.env*`, `node_modules/`, `.git/`, `dist/`,
`out/`, `test-results/`, `playwright-report/`, puis
`docker compose build && docker compose up -d`.

Après démarrage :

| Contrôle | Résultat |
|---|---|
| Conteneur `ogame-solo-game-1` | **healthy**, running |
| `/api/health` | `ok=true`, `seq=36` |
| `/api/world` | `started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, **10 empires**, **10 planètes**, `nextEntityId=11`, `nextCombatId=1` |
| Champ `llm` public | **absent** (aucune clé) |
| Build servi | `assets/index-BLZnxQzj.js` (355 048 octets, gzip 106 488) ; `index-C3M2jH7E.css` |
| Chunks | `CombatScene-CQTEaTY4.js` (9,85 Ko gzip), `three.module-rG8aavqY.js` (136,47 Ko), séparés, aucun orphelin |
| Accueil `/` | **200** ; favicon SVG **200 image/svg+xml**, favicon.ico **200 image/x-icon** |
| Variables LLM conteneur | **aucune** (`DEEPSEEK`/`GEMINI`/`LLM_` absents) |
| Logs | aucun nom de clé, aucun secret, aucun prompt |
| Partie de Donwar | préservée avant/après (`seq=36`, mêmes compteurs) |

## 5. Limites

- **Aucun appel LLM réel/payant** : pas de clé de production, donc pas de
  preuve de qualité ni de latence réelle des fournisseurs (Q49–Q51).
- Les tests HTTP utilisent un faux serveur local ; les endpoints/modèles
  restent configurables.
- La rétention est testée unitairement ; son effet sur plusieurs mois réels
  n'est pas mesuré.
- F7 et F8 restent documentés, non corrigés.
- La phase 10 (contenu et rétention produit) **n'est pas commencée**.

## 6. Conclusion

Aucun bloquant. Trois défauts majeurs ont été trouvés et corrigés : la bascule
Gemini était inopérante après un timeout du principal (F1), les bornes de
validation comptaient des unités UTF-16 au lieu de caractères Unicode (F2), et
les tables LLM n'avaient aucune rétention (F3). Trois mineurs sont corrigés
(F4 cache/plafond, F5 perte d'événements diplomatiques, F6 panneaux LLM
périmés) et deux sont documentés (F7 fenêtre de durabilité job/message, F8
directive datée au redémarrage). Le test « après repli » a été rendu réel (F9).
Les contrats de non-blocage du tick, d'isolation de l'état autoritaire,
d'idempotence, de secrets, de cache et d'interface tiennent. Les portes
Sprints 0–8 ne régressent pas, les hashes de simulation sont inchangés, la
partie de Donwar est préservée et la production sert le build du correctif
`74df4a4`.
