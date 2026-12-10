# Décisions d'architecture et de simulation

Journal des choix. Une décision = un fait daté, l'alternative écartée, l'impact.
Les contradictions de spec sont dans [QUESTIONS.md](QUESTIONS.md) ; ici on tranche.

Version 1.0 — Sprint 1 (interface locale), décisions D1–D35.

---

## 1. Les cinq choix structurants

### D1 — Horloge : millisecondes entières, époque 0, aucune horloge système dans le moteur

- Unité de temps du moteur : `GameMs`, entier de millisecondes depuis l'époque 0 du monde (début de partie).
- `Date.now()`, `performance.now()` et `new Date()` sont interdits dans `packages/sim` et `packages/data`. Seul le CLI lit l'horloge réelle (pour horodater un run), jamais pour avancer le monde.
- Toute date cible vient de l'appelant : `advanceTo(endMs)`, `runFor(durationMs)`.

Alternative écartée : secondes entières (docs `IA-ET-SIMULATION-PERSISTANTE.md` §2.1 « Tout est daté en secondes de jeu »).
Raison : le sprint impose les ms ; les journaux de combat et le futur replay 3D ont besoin d'une granularité inférieure à la seconde, et l'arrondi des temps de vol se fait déjà en secondes entières côté OGame — le stocker en ms ne perd rien.
Impact : tous les événements, files et flottes sont datés en ms ; l'affichage convertit. Aucun calcul ne mélange secondes et ms.

### D2 — Ressources : milli-unités entières, accumulation analytique avec reste

- `Resources = { metal, crystal, deuterium }` en **milli-unités** (×1000). Un coût de 60 métal se paie 60 000 milli-unités.
- Les taux de production sont des **milli-unités par heure**, entiers.
- Accumulation entre deux instants, par planète et par ressource :
  `gain = floor((rateMilli × elapsedMs + reste) / 3_600_000)`, puis `reste = (rateMilli × elapsedMs + reste) mod 3_600_000`.
  Le reste est stocké dans l'état (`accrualRemainder`), ce qui rend l'accumulation **additive** : découper un intervalle en morceaux donne exactement le même total.
- Aucun flottant n'entre dans l'état ni dans le calcul des ressources.

Alternatives écartées :
- Flottants : dérive, non-additivité, hash instable.
- Entiers d'unités avec `floor` à chaque événement : `floor(a)+floor(b) ≠ floor(a+b)` ; le rattrapage jour par jour divergerait du rattrapage en un saut. C'est précisément le critère d'acceptation du sprint.

Impact : les coûts du catalogue sont en unités entières et convertis en milli-unités au paiement ; tous les affichages divisent par 1000 et tronquent.

### D3 — Événements : file de priorité `(temps, séquence)`, avance par saut

- File binaire min-heap d'événements sérialisables `{ at, seq, kind, payload }`, ordonnés par `at` puis `seq` (compteur strictement croissant à la planification). Deux événements au même instant s'exécutent dans l'ordre où ils ont été planifiés. Aucune décision ne dépend de l'itération d'un `Map`/`Set`.
- `advanceTo(t)` : dépile et applique tous les événements `at <= t`, puis « règle » l'accumulation de toutes les planètes à `t`. Pas de tick global.
- Les événements planifiés à l'avance : fin de bâtiment, fin de recherche, fin de chantier, arrivée de flotte, retour de flotte, décision IA (ops, stratégie, diplomatie).

Alternative écartée : boucle à pas fixe (1 s), mentionnée dans `MECANIQUES-OGAME.md` §12.3 pour le serveur en ligne. 30 jours = 2,6 M d'itérations, contraire à l'exigence « un rattrapage coûte le nombre d'événements ».
Impact : le coût d'un rattrapage est proportionnel au nombre d'événements, pas à la durée. La « règle » finale (settle) garantit un état identique quel que soit le découpage des appels.

### D4 — Arithmétique : rationnels exacts, racine entière, arrondis fixés

- Les facteurs de coût sont des rationnels `[num, den]` (`1,5 = 3/2`, `1,6 = 8/5`, `1,8 = 9/5`, `2 = 2/1`, `1,75 = 7/4`, `3 = 3/1`).
- `coût(L) = floor(base × num^(L−1) / den^(L−1))` calculé en `BigInt` : exact, indépendant du moteur JS.
- Production et énergie : `floor(base × L × 11^L / 10^L)` (idem `1,1^L`), `BigInt`. Fusion : `floor(30 × L × (105 + Énergie)^L / 100^L)`.
- Temps de vol : `T_ms = round_half_up((10 000 + (3 500 000 × isqrt(D×10×S²/V) / (p × S)) / vitesse)` avec `S = 10^6` et `p` en pourcentage entier (10 à 100). `isqrt` = racine carrée entière exacte (Newton sur `BigInt`), pas `Math.sqrt`.
- Carburant : formule du doc en rationnels exacts, `floor(...) + 1`.
- Stockage : table d'entiers précalculée niveaux 0 à 40 à partir de `floor(2,5 × e^(20L/33)) × 5000`, figée dans le catalogue et vérifiée par tests. Aucun `Math.exp` à l'exécution.
- Arrondis : `floor` pour coûts, production, énergie, capacité, butin, débris ; `round_half_up` uniquement pour les temps de vol ; les temps de construction/recherche sont des divisions entières tronquées (ms).

Alternatives écartées : `Math.pow`, `Math.sqrt`, `Math.exp` dans le moteur. Les ULP peuvent différer entre moteurs JS et faire basculer un `floor` d'une unité ; le déterminisme « au hash près » ne le tolère pas. Coût : quelques `BigInt` par calcul, négligeable.
Impact : les formules sont plus verbeuses, mais reproductibles sur toute plateforme. Les valeurs dorées du catalogue figent le résultat.

### D5 — Files : un bâtiment par planète, une recherche par empire, chantier FIFO, remboursement total

- Bâtiments : **une** commande active par planète. La commande suivante démarre à la fin de la précédente (coût payé à l'enfilage).
- Recherche : **une** commande active par empire (le labo est impérial).
- Chantier : file FIFO par planète ; une commande = un lot `(type, id, quantité)`. Le lot est crédité **entier à la fin** (voir D8).
- Défenses : même file que les vaisseaux (chantier), une défense par lot.
- Annulation : rembourse **100 %** du coût payé pour la partie non terminée. Le pourcentage n'est pas documenté dans les docs du projet → `TODO(source)` dans QUESTIONS.md ; 100 % est la règle OGame usuelle et la plus simple.
- Ordre des opérations à un instant donné : événements triés par `(at, seq)` ; à l'intérieur d'un événement, les opérations sont explicites (paiement → application → replanification), jamais dépendantes de l'ordre d'un objet.

Impact : pas de course entre files, pas d'oscillation. Un joueur (ou une IA) peut annuler sans perte autre que le temps.

---

## 2. Décisions complémentaires

### D6 — Structure du dépôt

```
packages/data   catalogue et types de données (aucune logique de temps)
packages/sim    moteur pur, sans DOM, sans I/O, sans dépendance runtime
apps/cli        harnais de simulation (I/O fichier uniquement ici)
```

`apps/web` n'existe pas encore : la phase 6 du DEV-PLAN l'introduira. Un monorepo pnpm est déjà en place pour l'accueillir.

### D7 — Dépendances

Aucune dépendance runtime. Le CLI s'exécute avec `tsx` (dev) ; le moteur est du TypeScript pur.

| Paquet | Rôle | Justification |
|---|---|---|
| typescript | compilation/vérification | exigence TS strict |
| vitest | tests | rapide, TS natif, snapshots |
| tsx | exécution du CLI en TS | évite une étape de build pour un harnais |
| eslint + typescript-eslint + @eslint/js | lint | exigence du sprint |
| prettier | format | cohérence des diffs |
| @types/node | types Node | CLI uniquement |

Aucun `zod` : la validation du catalogue est écrite à la main (ids uniques, prérequis existants, coûts positifs, cycles). Une dépendance de validation pour 60 entrées n'est pas justifiée.

### D8 — Chantier : lot crédité à la fin

OGame crédite chaque vaisseau à sa fin individuelle. Ici, un lot de N vaisseaux est crédité en une fois à `finishAt`. Raison : diviser le nombre d'événements par N (les IA commandent des lots), sans effet mesurable sur une simulation où les décisions sont espacées de 30 à 60 minutes.
Conséquence assumée : une flotte ne peut pas partir avec un lot partiel. Documenté comme écart mineur.

### D9 — Stockage plein : clamp analytique, pas d'événement de saturation

Quand l'accumulation dépasse la capacité, la ressource est plafonnée et le reste de production est perdu (la mine s'arrête). Aucun événement « stockage plein » n'est planifié : le clamp est une fonction pure du temps écoulé, donc identique quel que soit le découpage. Les IA détectent la saturation à leurs décisions (indicateur `storageFull`).
Écart assumé vs `IA-ET-SIMULATION-PERSISTANTE.md` §2.2 qui liste « stockage plein » parmi les événements. Le résultat est identique, le coût est inférieur.

### D10 — RNG

`mulberry32` (32 bits) pour toutes les décisions. Flux séparés, dérivés par `(seed, streamId, counter)` via un mélange entier déterministe : monde, chaque empire, chaque combat. Aucun `Math.random()`. L'état des flux est dans l'état sauvegardé et dans le hash.
Les combats utilisent une graine dérivée de `(seed, combatCounter)` : rejouer un combat isolé donne le même journal.

### D11 — Hash d'état

Sérialisation canonique (clés d'objet triées, entités triées par id, tableaux dans l'ordre) puis FNV-1a 64 bits sur les unités de code UTF-16, rendu en hexadécimal. Les caches dérivés (production, énergie, score) sont exclus : ils sont recalculés. Deux états identiques ont le même hash ; deux états différents ont un hash différent avec une probabilité d'erreur négligeable pour des tests (64 bits).

### D12 — Combat en milli-unités

Attaque, bouclier et coque sont convertis en milli-unités entières avant le combat (`structure/10` puis blindage, boucliers à 0,01). Les dégâts, ricochets et explosions sont des comparaisons entières. Le journal de combat est sérialisable et rejouable. 6 rounds maximum, ciblage aléatoire pondéré par les effectifs, tirs rapides selon la table du doc.

### D13 — Pas de capture de planète

OGame ne permet pas de conquérir une planète par combat : on pille, on détruit, on colonise. Le sprint demande « quelles planètes changées de main » ; le rapport expose donc les **colonisations** et la propriété dans le temps, et signale explicitement qu'aucun transfert par combat n'existe. Toute règle de conquête serait une invention de mécanique, hors spec. Voir QUESTIONS.md.

### D14 — Source de vérité des données

En cas de divergence entre `DATA-ITEMS.md` et `MECANIQUES-OGAME.md` : `DATA-ITEMS.md` fait foi pour les **coûts et statistiques**, `MECANIQUES-OGAME.md` pour les **prérequis et la table de tirs rapides**. Les variantes signalées (Pathfinder, Reaper, Bombardier) prennent la valeur de `DATA-ITEMS.md`. Contradictions détaillées dans QUESTIONS.md.

### D15 — Démarrage d'une partie

Les docs ne fixent pas l'état initial (ressources, niveaux de départ). Valeur retenue, marquée `TODO(source)` :
planète mère 163 champs, mines métal 3 / cristal 2 / deutérium 0, centrale solaire 3, usine robotique 0, labo 0, chantier 0 ; ressources 2 000 métal / 1 000 cristal / 500 deutérium ; toutes recherches à 0 ; aucune flotte, aucune défense.
Justification : permet la première construction immédiate (mine de métal niveau 4 ≈ 202 métal) et une énergie positive (production 79, consommation 63). Aucune source ne donne ces valeurs.

### D16 — Mondes et positions

1 galaxie, 250 systèmes, 15 positions (`IA-ET-SIMULATION-PERSISTANTE.md` §4.1). Les empires reçoivent des positions déterministes tirées du RNG du monde. Champs et températures par position : ancrages documentés (position 1 : 96–172 champs, 220–260 °C ; 8 : 156–252, 30–70 °C ; 15 : 90–164, −130 à −90 °C), interpolation linéaire entre ancrages, tirage dans l'intervalle. L'interpolation est une hypothèse, marquée `TODO(source)`.

### D17 — Portée du Sprint 0

Inclus : économie, files, stockage, flottes (attaque, transport, colonisation, espionnage), combat, IA à 10 empires / 5 personnalités, diplomatie simple (guerre/paix), journal, métriques, CLI, déterminisme.
Exclus : 3D, UI, serveur, LLM, lunes, expéditions, objets, rétention, nids pirates. Ils arrivent aux phases suivantes du DEV-PLAN.

---

## 3. Invariants appris en construction (à ne pas casser)

### D18 — Un changement de taux règle l'accumulation avant de s'appliquer

Tout événement qui modifie la production d'une planète (fin de bâtiment, fin de chantier avec satellites/crawlers, fin de recherche Plasma pour tout l'empire) **accrue d'abord** les planètes concernées à l'instant de l'événement, puis applique le changement. Toute lecture par l'IA des ressources d'une **autre** planète (ciblage de raid) l'accrue d'abord à l'instant de la décision.

Sans ces règles, un rattrapage en un saut applique rétroactivement un taux futur au passé, et le hash diverge du rattrapage jour par jour. C'est le défaut le plus coûteux à diagnostiquer : il n'apparaît qu'au bout de plusieurs mois simulés, dans les champs `accrualRemainder` puis dans les décisions IA. Les tests de `determinism.test.ts` (30, 90, 365 jours, découpages irréguliers) verrouillent cet invariant.

### D19 — Paramètres d'IA : hypothèses de simulation, pas des règles OGame

Les poids des personnalités viennent de `IA-ET-SIMULATION-PERSISTANTE.md` §3.7. Les seuils suivants sont des **hypothèses**, marquées `TODO(source)`, réglées pour produire un monde vivant en un an :

- cadence ops : 30 min (raider) à 60 min (mineur/bâtisseur), jitter 0–15 min ; stratégie et diplomatie toutes les 6–12 h ;
- ciblage : butin minimum 5 000 unités, portée 6 000 (systèmes voisins), sur-estimation de la défense ennemie de 0 à 12 % ;
- attaque acceptée si la puissance du raid dépasse `estimate × (0,55 − 0,2 × risque)` ; un raider peut piller sans déclaration de guerre, au plus un raid toutes les 6 h et pas deux fois la même planète en 3 jours ;
- priorité énergie : en déficit, l'IA ne construit que la centrale solaire et met la recherche/militaire en pause ; réserve de métal pour le prochain bâtiment avant tout achat d'unité ;
- diplomatie : guerre si puissance > 1,35×, rancune ≥ 20 ou risque ≥ 0,5 ; paix après 14 jours si puissance < 0,3×, ou après 30–45 jours si les forces s'équilibrent ; cooldown de 10 jours après une paix ;
- économie : une seule file de bâtiment, une recherche, un lot de chantier ; posture stratégie (`expand`/`defend`/`raid`/`consolidate`) utilisée pour choisir le tour bâtiment ou militaire ; recherche prioritaire hors crise ;
- cibles de recherche par personnalité (voir `ai/ops.ts`), bornées pour éviter la recherche infinie d'une seule technologie.

Ces valeurs seront à recalibrer en phase UI avec un joueur réel. Elles ne prétendent pas reproduire l'équilibrage OGame.

### D20 — Caches de calcul

`powRatFloorScaled`, `buildingCost`, `researchCost`, `mineRatePerHour`, `mineEnergyUsage` et les productions d'énergie sont mémoïsées. Les clés incluent toutes les entrées (base, facteur, niveau, température). Les caches sont hors état, ne changent aucun résultat et ne sont pas hashés. Gain mesuré : 365 jours de 5,4 s à ~3 s ; sans cache, `powRatFloorScaled` représentait 49 % du temps CPU.

### D21 — Rapport : unités et propriété

La puissance est affichée en unités (milli-unités divisées par 1000). Les « planètes changées de main » se limitent aux **colonies fondées** : OGame ne permet pas la conquête par combat (D13). Le rapport expose donc les colonisations, la propriété finale et le dit explicitement plutôt que d'inventer une mécanique de capture.

### D22 — Fusion et débordement : découpage analytique, compteur hors hash

Le taux de deutérium peut être négatif (réacteur à fusion). `accruePlanet` découpe l'intervalle à l'instant exact où le deutérium atteint zéro, puis recalcule l'économie : un saut de N jours reste additif, fusion comprise. Test dédié (10 jours fusion, saut vs journalier).

`overflowLost` (production jetée au plafond) est un compteur de diagnostic : il ne influence pas le futur et n'entre pas dans le hash, car son découpage dépend des instants d'appel. Le rapport l'expose ; les ressources, files et restes d'accumulation restent, eux, hashés.

### D23 — Règles de bord appliquées par le moteur, pas seulement par l'IA

Corrigé après revue critique : `launchFleet` valide la cargaison (entiers ≥ 0, transport uniquement), l'astrophysique requise par position (§9.1), la limite de colonies, et les slots de flotte (1 + Ordinateur). `checkUnit` applique l'unicité des dômes. L'annulation d'une commande ne rechaîne que les ordres situés après elle. Le retour d'une flotte conserve le pourcentage de vitesse et la vitesse du plus lent figés au départ.

### D24 — Journal de combat structuré et rejouable

Chaque combat produit un `CombatRecord` : graine, instant, camps, effectifs et recherches initiaux, vainqueur, rounds, pertes par type, débris, butin et butin crédité. `replayCombatRecord` rejoue le combat à l'identique. Le butin n'est compté dans les statistiques qu'au retour, après clamp de stockage ; `overflowLost` porte le surplus détruit. Les 2 000 derniers combats sont conservés (purge par blocs de 500).

### D25 — Limites assumées du Sprint 0

- IA **omnisciente** : pas de perception, mémoire ni brouillard (phase 4). Aucune prétention de fog dans le rapport.
- **Pas d'élimination** ni de capture : un empire à zéro flotte survit ; conséquence directe de D13 et d'une spec sans condition de défaite.
- **Pas de logistique inter-planétaire** ni de directeur, pas d'expéditions : phases 4/10.
- **Équilibrage long terme non traité** : à 10 ans, les stockages saturent (le rapport expose les pertes au plafond) et les guerres restent nombreuses. À recalibrer en phase E avec un joueur réel.

---

## 4. Sprint 1 — interface locale

### D26 — Inversion assumée : UI (phase 6) avant serveur (phase 5)

Le `DEV-PLAN.md` place le serveur en phase 5 et l'interface en phase 6. Le Sprint 1 construit l'interface locale d'abord : elle rend la boucle quotidienne jouable et fait valider le menuing avant d'ajouter le réseau. La couture est le port `GameSession` (`apps/web/src/session/types.ts`) ; un adaptateur serveur remplacera `LocalGameSession` sans réécrire les écrans. Aucun serveur, WebSocket, SQLite/PostgreSQL, auth ni déploiement n'est commencé dans ce sprint.

### D27 — Empire joueur et schéma de monde v2

`World.humanEmpireId: number | null` est hashé et sérialisé ; `createWorld` ne planifie aucun `aiOps`/`aiStrategy`/`aiDiplomacy` pour cet empire et `Simulation.dispatch` ignore un événement IA hérité qui le viserait. Le joueur choisit l'un des 10 empires ; les 9 autres restent IA.

La puissance du joueur (`lastPower`, `peakPower`) est recalculée après chaque `settle` avec la même formule que `runStrategy` (`planetPowerMilli + fleetPowerMilli`), car l'IA ne la met plus à jour pour lui. Sans ce correctif, toutes les IA le verraient à 0.

`world.saveVersion` passe de 1 à 2. Aucune migration : il n'existe aucune sauvegarde navigateur antérieure. Le chargeur refuse toute autre version avec un message explicite. Les hashes 30/90/365 changent de schéma ; le comportement IA est prouvé identique par diff des métriques `signals`, `totals` et `empires` (C1).

### D28 — Port de session et persistance locale

L'UI ne touche jamais directement les mutateurs du moteur. Elle envoie des `PlayerCommand` à `GameSession.command`, qui valide, exécute et traduit les exceptions en `{ ok: false, code, message }` ; aucune exception ne remonte à React. Les lectures pures passent par `getView()` (cache par version) et `getPreviews()` (options précalculées après refresh), jamais par `checkBuilding`/`checkUnit` dans le rendu.

Persistance : IndexedDB, base `heritage-stellaire`, magasin `saves`, clés `autosave` et `manual`. Pas de `localStorage` pour le monde (le monde fait ~3,9 Mo à 365 jours ; quota 5 Mo). L'enveloppe `SaveEnvelopeV1` contient le monde v2, l'empire joueur, `savedAtWallMs`, `gameEpochWallMs`, `lastSeenAtGameMs`, la planète sélectionnée, l'échelle et le journal de commandes. Écriture single-flight, debounce 2 s après commande, intervalle 60 s si dirty, `pagehide`/`visibilitychange`. Export/import JSON validé avec résumé avant remplacement. Une sauvegarde corrompue n'est jamais effacée en silence.

### D29 — Temps : autorité du monde, hors ligne ×1, échelle de debug

`world.nowMs` (millisecondes entières) est la seule autorité ; l'horloge murale ne sert qu'à calculer un delta. Partie neuve : `gameEpochWallMs = Date.now()` pour l'affichage. Refresh à ×1 avance du delta mural ; à ×60/×600/×3600, uniquement quand l'onglet est visible. Onglet caché ou rechargement : delta hors ligne toujours ×1.

Au chargement, le delta est calculé depuis `savedAtWallMs`, découpé en tranches de 7 jours avec progression et `await`, puis comparé au hash d'un saut unique (30/90/365 j). Plafond local de 10 ans avec avertissement, que le serveur enlèvera. Horloge système en arrière : delta 0 et avertissement. Aucun `Date.now()`, `performance.now()`, `new Date()` ni `Math.random()` dans `packages/sim` et `packages/data`.

### D30 — Stack UI : React + Vite, zéro kit et zéro dépendance moteur

`apps/web` = Vite 8 + React 19 + TypeScript strict, routeur maison par hash, aucun routeur/state manager/date/graphe/Tailwind/kit UI. Dépendances runtime : `react`, `react-dom`, `@ogame/data`, `@ogame/sim` uniquement. Les alias Vite pointent vers les sources des paquets ; le build n'exige aucune publication. Les devDependencies sont limitées aux outils listés dans le prompt (Vite, React plugin, Testing Library, jsdom, fake-indexeddb, Playwright, axe, eslint react-hooks/jsx-a11y). Chacune est justifiée par le besoin de test ou de build, pas par un confort de framework.

### D31 — Bench isolé et porte locale

L'assertion temporelle de `determinism.test.ts` est retirée : un test de correction ne doit pas dépendre d'une machine chargée. `pnpm bench` fait un warm-up puis 3 mesures de 365 jours, affiche les temps, la médiane, le hash, CPU/cœurs/RAM/Node et échoue si la médiane dépasse 6 s ou si les hashes diffèrent. Cible : ≤ 5 s sur la machine de développement (médiane mesurée 4 359 ms le 28/11/2026). `pnpm verify` = typecheck + lint + test ; `pnpm verify:long` = rattrapage 18/18 reproductible depuis le dépôt. Aucun workflow GitHub factice : le dépôt est local sans remote (B10).

### D32 — Scénario 7 jours : fixture explicite, pas une mécanique

Le test `scenario-7d` crédite des ressources et des stockages au départ pour rendre la boucle de 7 jours reproductible : l'économie réelle ne permet pas de produire 10 chasseurs légers en 7 jours avec les valeurs de départ du Sprint 0 (mines 3/2, 2 000 métal). Cette fixture est un **outil de test**, pas une fonctionnalité du jeu ; elle est commentée dans le test et le rapport. Toutes les actions testées passent ensuite par `GameSession.command`, et le hash avec/sans sauvegarde-rechargement est comparé. Toute personne qui change la fixture doit mettre à jour le hash épinglé avec la preuve du diff.

### D33 — Libellés : le moteur expose des ids, l'UI traduit

Le catalogue reste la source des noms. L'UI ne réaffiche jamais un id brut (`metalMine`, `attacker`, `miner`, `war`) : `labels.ts` traduit bâtiments, recherches, unités, personnalités et relations. Les ids restent dans le state et les sauvegardes ; seuls les écrans sont francisés.

### D34 — Multi-onglets : verrou navigateur et repli

Si `navigator.locks` existe, un verrou exclusif `heritage-stellaire-ecriture` est tenu par l'onglet actif ; le second passe en lecture seule (bandeau visible, commandes refusées). Sans Web Locks, un bail `localStorage` avec heartbeat de 5 s et péremption de 15 s remplace le verrou ; si le stockage est bloqué, l'écriture est refusée plutôt que risquer deux écrivains. Aucune sauvegarde n'est écrasée en silence.

### D35 — Périmètre UI : ce qui n'est pas affiché

Pas de cadeau, série, ordres, décret, secteur, objets, reliques, blueprints, titres, nids pirates. Pas de lune, expédition, recyclage, stationnement, rappel, capture, élimination, paix joueur, espionnage avec rapport. Ces fonctions sont dans `BACKLOG.md` (B3, B4, B5, B8, B9, B13) ; aucun bouton mort n'est rendu. La galaxie est en vision joueur complète ; les IA estiment leurs rivaux (D37), le brouillard joueur reste B15, le combat est agrégé (pas de tir par tir, B6) et le rapport de retour est calculé depuis le journal (pas de rejeu 3D).


### D36 — Schéma v3 et migration v2 → v3

`World.saveVersion` passe à 3. Le monde gagne `ai.perception` (`estimated` par défaut, `full` en debug), `ai.director`, `director` (dernier run, dernier incident, compteur), et chaque empire gagne `intel`, `memory`, `plan`, `foundedAt`, `lastFleetAt`, `lastCombatAt`, `lastColonyAt`, `lastTransportAt`. Chaque relation gagne `lastBetrayalAt`. Tous ces champs sont hashés et sérialisés.

La migration `migrateWorld` est pure, sans I/O, dans `packages/sim/src/migrate.ts`. Une v2 reçoit les valeurs par défaut : intel vide, mémoire vide, plan nul, `foundedAt = 0`, timestamps nuls, `lastBetrayalAt = null`. Les planètes, files, flottes, recherches, relations et le journal sont conservés ; la mémoire IA commence vide parce qu'elle n'existait pas. Une v2 migrée passe en perception `estimated` : changement de comportement voulu, documenté. Une version 1 ou 99 est refusée. L'enveloppe UI reste `schemaVersion: 1`.

### D37 — Perception, intel et estimation

Une IA lit toujours ses propres planètes et flottes, les coordonnées, le propriétaire, le nombre de planètes et `lastPower` public. Elle ne lit plus les défenses, vaisseaux ou ressources d'une planète étrangère dans une décision : `maybeRaid` utilise `estimatePlanetPower` et `estimateLoot`, et le mode `full` est réservé au debug A/B.

L'intel d'une planète est enregistrée **uniquement sur arrivée de flotte** (attaque ou espionnage), avec `observedAt`. Une sonde d'espionnage doit accroître sa cible avant de l'observer : sans cet accrual, 90 accruals quotidiens et un saut unique ne lisaient pas les mêmes ressources et le hash divergeait. C'était un bug de déterminisme, pas un choix de game design.

Bornes : 12 planètes par rival, éviction du plus ancien `observedAt` (égalité par `planetId`). Les ressources observées sont arrondies à 1 000 unités pour ne pas dépendre des fractions perdues au plafond entre deux découpages. Coefficients : intel < 2 j ×1,15 ; 2–7 j ×(1,15 + 0,05 × jours) ; plus vieux ×1,5 ; sans intel `power / max(1, planètes) × 1,2`. Butin estimé : `min(capacité × 1000, max(5 000, ressources × 0,5))` avec intel, sinon 25 % de la capacité. Ce sont des hypothèses de simulation (D19), pas des règles OGame.

Protection de début : aucune attaque IA contre un empire dont `foundedAt` a moins de 7 jours, joueur compris. Portée de raid : `6 000 + 300 × computerTechnology`, plafond 12 000.

### D38 — Mémoire bornée

Chaque empire garde 5 souvenirs `{ at, kind, otherId, planetId, magnitude }`, sans texte libre. `betrayal` bloque la paix 30 jours et la ré-alliance 60 jours (la règle des 60 jours lit `Relation.lastBetrayalAt`, durable, pas la mémoire bornée). `raidLost` de moins de 14 jours écarte une cible si `powerRatio < 1,5`. `attackedBy` de moins de 7 jours augmente les représailles. La mémoire explique la rancune ; elle ne la remplace pas.

### D39 — Plan économique, réserves de champs et énergie

`runOps` ne retourne plus globalement sur un déficit : une planète en déficit ne gèle plus la recherche, la colonisation et les raids de tout l'empire. `runStrategy` tient un plan persistant (`fields`, `energy`, `economy`, `military`, `expand`) qui change au plus une fois par jour sauf urgence.

Réserve : 3 champs libres tant que Nanite 0 (Robotique 10 + Nanite + Terraformeur), 1 champ après Nanite avant Terraformeur. La chaîne de prérequis et la centrale solaire sont toujours autorisées, même sous la réserve ; les autres bâtiments consommateurs de champs sont bloqués. Ordinateur 10 et Énergie 12 sont dans les plans de toutes les personnalités.

Le réacteur à fusion est candidat et prioritaire si ratio < 1,1, Énergie ≥ 3 et deutérium suffisant ; sinon centrale solaire. Après les objectifs de personnalité, la recherche choisit une technologie répétable de plus bas niveau, cible `8 + floor(année / 2)` plafonnée à 20. Stockage à 80 %, pas 85 %.

### D40 — Directeur anti-stagnation

Événement `director` à J7 puis tous les 7 jours. Il détecte : aucun combat depuis 14 jours, au moins 3 empires sans flotte depuis 30 jours, ou une capitale pleine sans Nanite. Il crée au plus un incident par 14 jours entre les deux IA stagnantes les plus proches et non alliées (relation −25, rancune fixée à 60 des deux côtés, journal `incident`), applique une coalition si le joueur dépasse 2× le deuxième, une mercy s'il est sous 0,5× la médiane. Il ne donne **jamais** de ressources, vaisseaux, bâtiments ou technologies, et ne choisit jamais l'empire joueur pour un incident. Le journal ne dit jamais « le directeur ».

Mesure A/B décennale : graine 7 delta −276 combats, graine 42 delta +160 sur les années 4–10. Le directeur n'est pas un accélérateur fiable ; il est conservé parce qu'un incident peut produire une guerre réelle dans les 30 jours (test synthétique), pas pour un effet moyen positif. Voir D47 et le rapport de correction.

### D41 — Alliances (supersède D17 sur ce point)

Une alliance se forme entre deux empires en `peace`/`neutral`, score ≥ 50 des deux côtés, `lastBetrayalAt` nul ou > 60 jours, distance ≤ 12 000, pas de guerre, et une seule alliance par empire. Le joueur ne peut pas être allié : la formation l'exclut (B4). Une IA alliée à une autre peut entrer en guerre contre le joueur si celui-ci attaque son allié.

Effets : pas de raid ni de guerre entre alliés ; appel aux armes si un allié est attaqué (guerre si puissance ≥ 0,5× l'attaquant, sinon rupture) ; rupture si score < 0 ou rancune > 50, avec `lastBetrayalAt` et mémoire `betrayal`. Aucun partage de ressources, de vision ou de cibles. Les scores montent en `neutral`/`peace` sans rancune (+1, +2 si ennemi commun), plafond 100.

### D42 — Logistique inter-planétaire

Une seule flotte de transport interne par empire, cooldown 6 h par origine. Origine > 80 %, destination < 60 % ou capitale avec file < 80 % ; cargaison = `min(capacité × 0,8 × 1000, surplus au-dessus de 60 %)` en milli-unités, réserve 20 %. Si aucune destination n'existe, rien n'est envoyé. Aucun transfert entre empires, même alliés. `chooseUnit` peut construire jusqu'à 8 smallCargo si la logistique est bloquée.

### D43 — Critères de la porte décennale

`pnpm verify:decade` lance les graines 7 et 42 sur 3 650 jours et vérifie : ≥ 20 combats par an de l'année 4 à 10, aucune fenêtre de 180 jours sans combat après J365, chaque empire lance une flotte par an après l'année 1, aucune capitale `availableFields < 1 && nanite === 0` aux snapshots annuels, ≥ 5/10 empires avec Nanite ou Terraformeur à l'année 5 et 7/10 à l'année 10, déficits finaux < 20 % et 0 critique, `overflowLost` ≤ 50 % du baseline, aucune ressource négative, `aiDecisionErrors = 0`, ≤ 90 s par graine, une alliance durable (≥ 30 jours) dans une graine, ≥ 1 guerre et 1 paix par an en moyenne, et hash identique sur deux runs de la graine 7.

Résultats : PASS sur les deux graines, 40 228 ms et 39 578 ms, gaspillage −78,9 % et −82,8 % vs baseline. Détail dans `docs/LONG-GAME.md`.

### D44 — B9 (élimination) différé

Aucune capture de planète (D13). Une « élimination » sans transfert de propriété créerait des planètes fantômes farmables ; ce sprint ne code pas une fausse élimination. B9 reste ouvert : il faut une règle de propriété ou de reddition, puis un écran de fin. Aucun `alive = false` sans design.

### D45 — Flags debug `full` et `no-director`

`--ai-perception estimated|full` (défaut `estimated`) et `--no-director` existent au CLI uniquement pour l'A/B et le diagnostic. `full` restaure la lecture omnisciente (y compris l'accrual des cibles) et ne doit jamais être exposé dans l'UI. `--no-director` désactive l'événement directeur. Les valeurs par défaut du jeu sont `estimated` et directeur actif. Aucun flag n'est ajouté à `SimConfig` pour l'UI : l'UI utilise les défauts.


### D46 — Disposition des capitales dans 1..64 (correction F1)

Les dix capitales sont placées aux systèmes `1 + 7 × i`, soit 1, 8, 15, …, 64. Cette disposition remplace `1 + ((i × 23 + bruit) % (galaxie − 10))`, qui éparpillait cinq capitales au-delà de 12 000 de la capitale joueuse. Aucune formule de `distance()` ni aucune portée D37/D41 n'est modifiée.

Pourquoi 7 et non 10 : à Ordinateur 10, la portée réelle est `6 000 + 300 × 10 = 9 000`, pas 12 000. Un espacement de 10 donnait 11 250 pour la paire extrême et laissait cinq rivaux inatteignables au niveau 10. Avec 7, la paire la plus éloignée vaut 8 685, toutes les paires sont ≤ 9 000, et chaque capitale atteint quatre rivales à Ordinateur 0 (6 000). Les systèmes 65 à 250 restent libres pour l'expansion.

Cette disposition ne s'applique qu'aux nouvelles parties. Les sauvegardes v3 existantes conservent leurs coordonnées sérialisées et se chargent sans migration ; aucun bump de `saveVersion` n'est nécessaire. Tests `galaxy.test.ts` sur les graines 1, 7, 42 et 123 (45 paires, portées 6 000 et 9 000). Le monde reste vivant : 166 combats sur 365 jours, 2 570 / 2 414 combats décennaux.

### D47 — Incident du directeur : rancune au seuil de guerre (correction F3)

Un incident du directeur fixe désormais `grudge = 60` des deux côtés (au lieu de `+20`), en plus de `score −25`. La déclaration de guerre reste celle de `runDiplomacy` : le directeur ne crée jamais une guerre de journal, n'offre ni ressource, ni vaisseau, ni bâtiment, ni technologie. Un test synthétique prouve qu'un incident dans un monde stagnant peut produire une guerre réelle dans les 30 jours.

L'A/B décennal reste mitigé : années 4–10, graine 7 = 1 908 combats avec directeur contre 2 184 sans (delta −276), graine 42 = 1 813 contre 1 653 (delta +160). Le directeur n'est donc pas un accélérateur fiable de combats ; il est conservé parce que l'escalade d'incident est réelle et testée, pas parce qu'il aurait un effet positif moyen. Cette limite est dans le rapport de correction.

### D48 — Retouches UI ciblées (corrections F5-F10)

Le ticker place la date dans un élément non rétrécissable et les entrées dans un viewport `overflow: hidden` séparé ; la date et les entrées ne peuvent plus se recouvrir, à 1440 px comme à 390 px. Le libellé est francisé (« Fil d’actualité »). Les cartes de bâtiment et de recherche exposent un nom accessible contextualisé (`Améliorer Mine de métal, niveau 4`, `Rechercher Technologie Énergie`) sans changer le libellé visible. Les compteurs de rapports sont libellés (`N / 2 000 combats`, `N / 30 000 entrées de journal`), la production de base des mines est affichée, un temps de recherche n'est plus affiché quand le laboratoire manque, la réduction énergétique est expliquée, et les raccourcis de navigation portent `title`/`aria-label` et un style de touche, pas de badge.


### D51 — SQLite `node:sqlite`, WAL, mono-écrivain

Le serveur utilise `node:sqlite` (`DatabaseSync`), module intégré à Node ≥ 22.18, plutôt qu'une dépendance native (`better-sqlite3`). Avantages : zéro dépendance runtime, pas de compilation native Windows/Linux, même binaire dans Docker. Le module est encore marqué expérimental par Node ; la version cible est Node 22.18+ et le build Docker utilise la même version. La base est un seul fichier `DATA_DIR/world.sqlite`, `journal_mode=WAL`, `busy_timeout=5000`, `synchronous=NORMAL`, accès sérialisé par le processus Node unique (aucun second écrivain).

Les tables `world` et `command` sont créées au démarrage. `world` contient une seule ligne (`id=1`) avec `state_json`, le hash, la séquence et l'horloge murale de sauvegarde ; `command` stocke l'identifiant client, la séquence, la commande et le résultat. Les secrets ne sont jamais stockés en base.

### D52 — Serveur autoritaire, commit avant réponse, idempotence

Le serveur possède l'horloge et le monde. Une commande valide est appliquée en mémoire, puis `world` et `command` sont écrits dans **la même transaction SQLite** avant que la réponse HTTP ne soit envoyée. Si le commit échoue, le monde mémoire est rechargé depuis SQLite et la réponse est une erreur. Une commande invalide ne consomme pas de séquence et recharge l'état précédent.

`commandId` est la clé primaire de `command` : un doublon renvoie le `result_json` mémorisé sans réappliquer la commande. Un `baseSeq` périmé renvoie `409 STALE_SEQ` et le client doit faire `GET /api/world`. `selectPlanet` est refusé par le serveur : c'est un état d'interface local.

### D53 — Authentification single-user

`GAME_PASSWORD` est obligatoire et lu uniquement dans l'environnement. Le serveur dérive un hash `scrypt` avec un sel aléatoire au démarrage et compare les candidats en temps constant. Une session est un token aléatoire de 32 octets, stocké **haché** en mémoire, valable 30 jours, transmis dans un cookie `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` en production. Aucun token dans le localStorage, l'URL ou le bundle. Rate limit login : 5 tentatives/minute/IP puis verrouillage temporaire ; limite commande : 120/minute/IP.

### D54 — Temps serveur et rattrapage

Une boucle de 1 s appelle `Simulation.advanceTo(world.nowMs + deltaWall × GAME_TIME_SCALE)`. Le client ne peut pas avancer le temps ; `RemoteGameSession.advanceBy` rejette et l'échelle debug est masquée en mode serveur. Le serveur sauvegarde à chaque commande et au plus toutes les 15 s pour les ticks ; `SIGTERM`/`SIGINT` déclenchent une sauvegarde finale. Au démarrage, il recharge `game_ms` et rattrape `(now - updated_at) × scale`, borné à 10 ans et journalisé.

### D55 — Client `RemoteGameSession` et mode explicite

`VITE_GAME_MODE=local|server` choisit le mode ; défaut `local`. Le port `GameSession` reste inchangé ; `ClientSession` ajoute les méthodes d'écran (chargement, login, sauvegarde locale) et `RemoteGameSession` les implémente sans réécrire les écrans. En mode serveur, `selectPlanet` reste local, les previews restent des calculs purs du client, la WebSocket se reconnecte en backoff 1/2/4/8/16/30 s, et une coupure affiche « Reconnexion au serveur… » avec actions bloquées. Aucune bascule automatique vers IndexedDB.

### D56 — Empaquetage Docker et procédure

Le `Dockerfile` multi-étapes construit le client avec `VITE_GAME_MODE=server`, monte `/data`, tourne en utilisateur `node`, publie uniquement `127.0.0.1:8787` via compose et expose `/api/health` en healthcheck. `.env.example` documente les variables ; `.env` est ignoré. `docs/DEPLOIEMENT-SERVEUR.md` décrit Caddy, sauvegarde `VACUUM INTO`, restauration et rollback avec des placeholders VPS ; aucun déploiement réel n'est effectué.

### D57 — Nouvelle partie explicite côté serveur

Le serveur ne fait plus semblant d'avoir une partie. Au premier démarrage il crée un monde d'attente (graine 42, empire 0) pour que `/api/world` réponde, mais écrit `meta.started = 0` : le client affiche alors l'écran de nouvelle partie au lieu du jeu.

`POST /api/newgame {seed, empireId}` est authentifié, limité à 120 requêtes/minute/IP, et valide les entrées avec `packages/sim/src/newgame.ts` — la même liste d'empires que l'écran, pour qu'un choix affiché ne soit jamais refusé ensuite. La création est transactionnelle : purge de la table `command`, écriture du monde, `started = 1`, puis **séquence + 1** pour que les clients ignorent les snapshots de l'ancien monde, et broadcast WebSocket forcé (le throttle d'1 s ne doit pas retarder la bascule).

Le drapeau est en base : un redémarrage ne redemande pas de partie, et une base antérieure à D57 (sans clé `started`) est considérée comme jouée. Le remplacement explicite est désormais exposé par D67.

### D58 — Garde-fous serveur issus de la revue Sprint 3

- `GameService.newGame` refuse de remplacer un monde déjà fondé sans `replace: true` ; la route HTTP répond `409 GAME_EXISTS`. Le remplacement passe par la route dédiée `POST /api/replace` (D67), pas par `newgame`.
- Avant d'appliquer une commande, le service persiste le tick courant. Une commande refusée recharge SQLite sans faire reculer `world.nowMs` ; coût assumé d'une écriture supplémentaire par commande.
- Une ressource statique manquante (chemin avec extension) répond `404` et ne retombe plus sur `index.html`.
- La porte E2E serveur utilise `E2E_SERVER_PORT` (défaut 8790) et `E2E_WEB_PORT` (défaut 5174), avec `VITE_PROXY_TARGET`. Le port 8787 reste celui de la production et n'est pas touché.
- Les timeouts de tests sont portés à 90 s pour les gros rattrapages sous charge ; les assertions de performance restent dans `pnpm bench` et `pnpm verify:decade`, qui rapportent leurs mesures réelles.

## 5. Sprint UX — refonte d'accueil et d'apprentissage

### D59 — Accueil, tutoriel et illustrations

- L'accueil est un écran plein illustré avec une seule action principale, « Fonder mon empire ». Les options (graine, empire, import) sont secondaires et repliées derrière « Choisir un autre monde ou un autre empire ». Par défaut : graine 42, empire 0.
- Le tutoriel compte 8 étapes, dont 5 validées par une action réelle (mine, recherche, vaisseau, mission) et 3 étapes d'observation avec bouton « Suivant ». Il se passe avec « Passer le tutoriel » et se revoit depuis l'aide. La progression est stockée par `(graine, empire)` dans `localStorage`, pas dans `World` : c'est de l'état d'interface, il ne doit ni entrer dans le hash ni changer le déterminisme. Un rechargement ne rejoue pas les étapes déjà validées ; une étape validée ne redevient jamais active si la file se termine.
- Le conseiller « Prochaine étape conseillée » est une fonction pure de l'état et des aperçus (`advisor.ts`). Il ne crée aucune règle de jeu et ne recommande que des actions dont les prérequis sont satisfaits.
- Le glossaire couvre les termes affichés ; chaque terme sensible est un bouton focusable avec une infobulle d'une phrase. L'aide contient le glossaire, les raccourcis et « Revoir le tutoriel ».
- 58 illustrations SVG originales et le favicon vivent dans `apps/web/public/assets/illustrations` et `apps/web/public/favicon.svg`, générées par `scripts/generate-illustrations.mjs`. Aucune dépendance ni appel réseau ; elles comptent hors budget JS (build < 130 Ko gzip pour le JS).
- Une ressource statique absente répond désormais 404 au lieu du fallback `index.html` (voir D58), pour que le favicon ne soit jamais remplacé par la SPA.

## 6. Sprint 4 — univers et flottes

### D60 — Rappel : remboursement de la portion non parcourue, une seule fois

Une flotte en vol a payé son carburant aller au départ. Au rappel à l'instant `t` :
`progression = (t − departAt) / (arriveAt − departAt)` ; le remboursement est
`floor(fuelMilli × (arriveAt − t) / (arriveAt − departAt))`, crédité sur la planète
d'origine (clamp au stockage, surplus dans `overflowLost`). Le retour dure le temps déjà
parcouru (`returnAt = t + (t − departAt)`), car la distance restante est proportionnelle.
`fuelRefunded` interdit un second remboursement ; un second rappel sur une flotte déjà en
retour est refusé. À `t = departAt`, le remboursement est total et le retour immédiat ; à
`t = arriveAt`, le rappel est refusé (la flotte est arrivée). Une flotte stationnée n'a
pas de carburant à rembourser : son rappel revient sans nouveau débit.

Contradiction assumée : `MECANIQUES-OGAME.md` §8.3–8.4 dit « le carburant est perdu » en
cas de rappel. Le contrat du Sprint 4 impose le remboursement de la portion non
parcourue ; il fait foi et la contradiction est consignée en Q35.

### D61 — Stationnement : orbite alliée ou personnelle, slot occupé

Une flotte `station` peut rester en orbite d'une planète du joueur ou d'un empire allié
(`Relation.state = alliance`). À l'arrivée, elle passe en `status = 'stationed'`,
`stationedAt`, sans événement de retour : elle occupe un slot jusqu'à un rappel. Le
rappel d'une flotte stationnée la fait revenir à son origine, sans remboursement de
carburant. Un stationnement vers une planète non alliée est refusé au départ et
revérifié à l'arrivée (alliance rompue) ; en cas de refus, la flotte revient et un rapport
`failure` est écrit.

### D62 — Recyclage : capacité d'abord, champ réduit, retour avec cargaison

Un champ de débris est stocké par coordonnée dans `World.debrisFields` (unités entières).
Un combat y ajoute `result.debris`. Une mission `recycle` exige au moins un recycleur et
un champ non vide au départ ; à l'arrivée, elle prélève le métal puis le cristal dans la
limite de la soute (`cargoCapacity × 1000` milli-unités), réduit le champ, le supprime
s'il est vide, met la cargaison dans la flotte et revient. Le rapport expose la cargaison
et l'issue (`success` ou `nothing` si le champ a été vidé entre-temps). Aucune
décroissance temporelle des débris n'est inventée (Q38).

### D63 — Expédition : position 16, résultat déterministe

Une expédition cible obligatoirement la position 16 (`targetPlanetId = null`). Le
résultat est tiré par un flux RNG dédié `deriveRng(seed, 600 + empireId, fleetId)` :
- 0–39 : ressources, `total = floor(capacité × U(20,80) / 100)`, réparties 50 % métal,
  30 % cristal, le reste deutérium ;
- 40–69 : 1 à 3 vaisseaux parmi chasseur léger, sonde, petit transporteur ;
- 70–99 : rien.
La cargaison et les vaisseaux gagnés restent sur la flotte jusqu'au retour. Ces
probabilités sont une hypothèse de simulation (`TODO(source)`, Q36), pas une règle OGame.

### D64 — Rapports de mission structurés

Chaque mission écrit un `MissionReport` dans `World.missionReports` : id, instant,
empire, flotte, mission (`recall` inclus), origine, coordonnée cible, issue
(`success`/`partial`/`failure`/`nothing`), titre, texte, ressources, vaisseaux perdus et
gagnés. Les 500 derniers sont conservés. Ils sont sérialisés, hashés et affichés dans
l'onglet Missions de l'écran Rapports. Le texte est un résumé ; les champs numériques
restent la source pour les tests.

### D65 — Sauvegarde v4 et migration v2/v3 → v4

`World.saveVersion` passe à 4. Le monde gagne `nextReportId`, `debrisFields` et
`missionReports`. `migrateWorld` accepte 2, 3 et 4 ; une v2 passe par les champs IA v3
puis reçoit les champs v4, une v3 reçoit les champs v4 vides, une v4 tolère les champs
manquants. Les planètes, files, flottes, recherches, relations et le journal sont
conservés. Les hashes changent uniquement par le schéma (`saveVersion`, `nextReportId`,
listes vides) : les combats, colonies et métriques restent identiques (166 combats,
22 colonies, 55 guerres sur 365 j, graine 42).

### D66 — Cache d'économie par planète

`computePlanetEconomy` mémoïse le cœur du calcul par planète (`WeakMap`), avec une clé
qui couvre les niveaux des bâtiments concernés, la température, les satellites, les
crawlers, la présence de deutérium (fusion), l'énergie et le plasma. `storageFull` est
recalculé à chaque appel car il dépend des ressources exactes. Le cache est hors état,
n'entre pas dans le hash et ne change aucun résultat : hashes 30/90/365 j inchangés.
Gain mesuré sur ce VPS : médiane `pnpm bench` de 6 396 ms à **4 492 ms** (365 j,
10 empires), ce qui repasse sous la cible de 5 s ; décennie 113 s → 57,6 s (graine 7).

### D67 — Remplacer une partie existante (B7)

`POST /api/replace { confirm: "replace" }` est la seule voie de remplacement d'un monde fondé.
Le service appelle d'abord `WorldStore.backup()` : `VACUUM INTO` écrit une copie cohérente
(WAL inclus) dans `world.sqlite.bak-<horodatage>`, à côté de la base. Puis il purge le journal
de commandes, écrit un monde d'attente neuf (`started=false`, graine 42, empire 0), incrémente
la séquence et diffuse l'état. Un corps sans `confirm:"replace"` répond `400 CONFIRM_REQUIRED`
et ne touche à rien. `GET /api/export` renvoie l'enveloppe `SaveEnvelopeV1` du monde serveur ;
le client Réglages propose donc l'export avant la confirmation, puis revient à l'accueil.

Côté client, `ClientSession.replaceGame()` est optionnel et implémenté par
`RemoteGameSession` ; le mode local conserve `reset()`. Le bouton « Remplacer la partie » et sa
modale ne sont affichés qu'en mode serveur.

## 7. Sprint 5 — combat détaillé et lunes

### D68 — Journal de combat borné, rejouable depuis les événements

`resolveCombat` accepte un `CombatJournal` optionnel. Chaque tir produit un
`CombatEvent` : round, camp, type du tireur, type de la cible, attaque effective,
dégâts absorbés par le bouclier, dégâts de coque, destruction, explosion et tir
rapide. Le journal est rempli sans consommer de RNG supplémentaire : il ne change
jamais le résultat du combat.

Le journal est borné à `MAX_JOURNAL_EVENTS = 6 000` événements. Au-delà, le combat
continue, `totalShots` reste exact et `truncated = true` interdit le rejeu. Le
monde ne conserve que les **20 derniers journaux de combats du joueur** (jamais
les combats IA), pour ne pas faire grossir la sauvegarde ni le snapshot serveur.

`replayCombatJournal(cat, journal)` reconstruit les survivants à partir des seuls
événements « killed » et des effectifs initiaux du journal ; `combatOutcomeHash`
compare ce rejeu au résultat. Un journal non tronqué doit produire le même hash.
Preuve : `packages/sim/test/combat-journal.test.ts` (10 000 batailles rejouées) et
`pnpm verify:combat`.

### D69 — Lune : chance, taille et champs (hypothèse)

La seule formule fournie par `MECANIQUES-OGAME.md` §7.5/9.3 est la chance
`min(débris / 100 000, 20) %` et le minimum de 8 366 km lorsque 20 % est atteint.
Les autres valeurs sont des hypothèses nommées :

- diamètre : tirage uniforme 2 000–8 944 km, puis `max(diamètre, 8 366)` si la
  chance vaut 20 % ;
- champs initiaux : `max(1, floor(diamètre / 100))` ;
- une seule lune par coordonnée ; une lune ne produit pas de ressources ;
- flux RNG dédié `deriveRng(seed, 700 + planetId, combatId)`, donc aucune
  perturbation du flux du monde ni des autres combats.

La base lunaire ajoute 3 champs par niveau et en occupe 1 (`totalFields`). Ce
point est testé. Ces valeurs sont marquées `TODO(source)` en Q42.

### D70 — Destruction de lune : formule hypothèse

La doc ne donne pas la formule (« à base d'étoiles de la mort et du diamètre »).
Hypothèse D70, consignée en Q41 :

```text
chance % = min(100, round((100 − √diamètre_km) × √étoiles_de_la_mort_survivantes))
```

Le jet n'a lieu qu'après une attaque gagnante contre une lune, avec au moins une
étoile de la mort survivante. En cas de succès, la lune est retirée :
les flottes en vol dont l'origine ou la cible est la lune sont redirigées vers la
planète parente ; les flottes stationnées sur la lune sont détruites avec elle.
Aucun événement de file ne référence alors une lune disparue. Ce n'est pas une
règle OGame vérifiée.

### D71 — Phalange et porte spatiale : coûts et recharge

- Phalange : niveau ≥ 1, portée `L² − 1` systèmes, galaxie de la lune uniquement,
  5 000 deutérium par scan. Le rapport est borné à 50 entrées et liste les
  flottes en vol dont l'origine ou la cible est dans la portée.
- Porte spatiale : niveau ≥ 1 sur les deux lunes, même propriétaire, flotte non
  vide, transfert instantané, recharge d'une heure sur les deux lunes.
- Aucune de ces actions ne modifie le déterminisme : elles sont des commandes
  serveur comme les autres, et la recharge est stockée dans `jumpGateReadyAt`.

### D72 — Sauvegarde v5 et migration v2/v3/v4 → v5

`World.saveVersion` passe à 5. Le monde gagne `combatJournals`,
`phalanxReports`, `moonDiameter`, `jumpGateReadyAt` et les compteurs
`moonsCreated` / `moonsDestroyed`. `migrateWorld` accepte 2, 3, 4 et 5 :
une v2 traverse les étapes IA puis v4 puis v5, une v3 reçoit les champs v4 puis
v5, une v4 reçoit les listes vides et les champs de lune sans toucher aux
planètes, files, flottes, combats ni rapports. Aucune partie n'est remise à
zéro par la migration.

## 8. Sprint 6 — brouillard joueur, espionnage et diplomatie

### D73 — Brouillard joueur : projection depuis les rapports du joueur, jamais depuis l'intel IA

Le brouillard joueur (B15) est une **projection en lecture seule** des rapports
d'espionnage du joueur (`World.missionReports`, `empireId = joueur`,
`mission = espionage`). `playerObservationForPlanet` / `playerObservationForCoord`
prennent le rapport le plus récent et renvoient son âge ; `null` signifie « jamais
observée ». Aucune fonction d'UI ne lit `empire.intel`, l'estimation des IA, pour
afficher une planète étrangère.

Conséquences :

- une planète non observée n'affiche ni flotte, ni défenses, ni ressources ;
- une observation est datée (`observedAt`) et son âge est affiché ;
- une nouvelle sonde crée un nouveau rapport et remplace l'ancien pour l'affichage ;
- les planètes du joueur, ses flottes et les rapports de phalange restent visibles ;
- la projection ne mute pas le monde : le hash de simulation ne change pas quand on
  l'appelle (test dédié). Les rapports eux-mêmes sont déjà hashés comme les autres
  rapports de mission ; c'est inévitable et souhaitable, mais le filtrage d'affichage
  n'entre dans aucune décision de simulation.

### D74 — Espionnage détaillé : capture statique au moment du scan

`EspionageDetail` (v6) contient `planetId`, `ownerId`, coordonnée, `observedAt`,
`source = 'espionage'`, `fleetId`, les vaisseaux et défenses **non nuls** par type,
et les ressources en milli-unités au moment exact du scan. Il ne contient aucune
flotte en vol, aucun mouvement futur, aucune estimation. L'UI dédiée vit dans le
chunk `Reports` (aucun nouvel écran de base).

### D75 — Diplomatie joueur : évaluateur déterministe, propositions persistées

Le joueur peut déclarer la guerre, proposer la paix, proposer une alliance, accepter
ou refuser une proposition. L'IA évalue avec une fonction pure
(`evaluateProposal`) qui lit uniquement l'état de relation (score, rancune, état),
la mémoire bornée (`betrayal` récente), la puissance publique et la distance. Aucun
LLM, aucun tirage aléatoire : même état ⇒ même réponse.

Seuils nommés (hypothèses de simulation, TODO(source) Q44) :

- paix acceptée si pas de trahison < 60 j, rancune < 50, et soit puissance de l'IA
  < 0,55× celle du joueur, soit score ≥ −20 avec rapport de force < 1,2 ;
- alliance acceptée si état ni guerre ni hostile, score ≥ 50 des deux côtés,
  rancune ≤ 20, pas de trahison < 60 j, aucune alliance active, distance ≤ 12 000,
  et puissance de l'IA ≤ 1,6× celle du joueur.

Une proposition d'IA au joueur reste `pending` jusqu'à sa réponse ; une proposition
du joueur est évaluée immédiatement et conserve `accepted`/`refused` avec une raison
lisible. Un refus bloque une nouvelle proposition d'IA pendant 7 jours. Une guerre
déclarée après une paix ou une alliance marque `lastBetrayalAt` et la mémoire de la
cible. Ces règles remplacent D41 « le joueur ne peut pas être allié ».

### D76 — Sauvegarde v6, migration v5 → v6 et validation stricte

`World.saveVersion` passe à 6. Chaque relation gagne `proposal` (null par défaut) ;
les rapports d'espionnage passent d'un texte à un `espionage` structuré optionnel,
sans réécrire les anciens rapports. `migrateWorld` accepte 2 à 6 et ajoute les
propositions nulles aux v5. Un monde déjà en v5 ou v6 est validé structurellement
(`validateWorldV6`) : ids uniques, propriétaires et coordonnées existants, relations
complètes, propositions valides, rapports datés. Les migrations v2–v4 restent
tolérantes aux champs optionnels absents. Aucune planète, flotte, file, recherche,
relation, combat ou rapport n'est supprimé ; un monde v5 réel de production
(10 planètes, `seq=30`, `started=false`) a été migré et validé sans perte.

### D77 — Hash de `humanEmpireId` (correction de revue)

`hashWorld` inclut `humanEmpireId` lorsqu'il n'est pas `null`. Ce champ influence le
futur (l'empire joueur ne reçoit pas d'IA). L'omettre quand il vaut `null` conserve
les hashes historiques des runs 100 % IA (bench, décennie, `verify:long`,
`verify:moons`). Le hash du scénario 7 jours, qui a un joueur, change volontairement.

### D78 — Coûts mémoïsés sans clé de chaîne (correction de revue)

`buildingCost` et `researchCost` utilisent une `WeakMap<Catalog, Map<id, Cost[]>>`
au lieu d'une clé `"metal|crystal|deuterium|facteur"` reconstruite à chaque appel.
`computePlanetEconomy` compare ses entrées champ par champ. Les valeurs, arrondis et
l'ordre des opérations sont identiques ; seul le coût CPU baisse (médiane bench de
~5,8 s à ~3,2–3,5 s sur le VPS, hash inchangé avant le bump v6).

### D79 — Destruction de lune : pertes des flottes stationnées comptées

Quand une lune est détruite, les flottes stationnées sont supprimées **et** leurs
vaisseaux sont ajoutés à `empire.stats.shipsLost` de leur propriétaire, avec une
ligne de journal. Les flottes en vol sont toujours redirigées vers la planète
parente. Aucun événement de file ne pointe une lune disparue.

## 9. Sprint 7 — carte 3D (phase 7, GN-09)

### D80 — three.js pour la carte 3D, chargé dans un chunk séparé

La carte 3D utilise **three.js 0.187.0** (licence MIT), avec `OrbitControls`
(module `three/addons`) et un post-processing maison (vignette + aberration
chromatique, un seul quad plein écran) plutôt qu'`EffectComposer`/`UnrealBloomPass`
pour éviter d'ajouter les modules de post-processing au chunk.

Justification :

- trois.js fournit un renderer WebGL testé, des instanced meshes, un raycaster
  et des contrôles orbitaux ; réécrire ces briques à la main augmentait le
  risque de bugs de contexte et de picking pour un gain de poids incertain ;
- le chunk `GalaxyMap3D` est **séparé et chargé à la demande** : 593,9 Ko min /
  **148,76 Ko gzip** dans le build de mesure. La base JS reste à **129,76 Ko
  gzip** (< 130 Ko), inchangée par l'ajout ;
- `@types/three` est une dépendance de développement uniquement ;
- aucune autre dépendance graphique (pas de loader GLTF, pas de spritesheets,
  pas de post-processing externe).

Une solution sans dépendance (WebGL brut) reste possible ; elle n'a pas été
retenue pour ce sprint car elle n'apportait pas de gain mesuré sous la cible de
draw calls (5 à 7 dans les deux vues) et aurait allongé le chemin critique.

### D81 — La 3D est une projection en lecture seule, avec des règles de présentation nommées

La carte 3D (`apps/web/src/map3d/model.ts` + `GalaxyMap3D.tsx`) ne contient
aucune commande et n'écrit jamais dans le monde. Un test vérifie que projeter
systèmes, planètes, flottes, heatmap et relations ne change pas `hashWorld`.

Règles de présentation (hypothèses nommées, pas des règles OGame) :

- **Systèmes** : la carte dessine les 250 systèmes du modèle (`DEFAULT_CONFIG.
  galaxySystems`) et seulement les planètes présentes dans `world.planets` ;
  aucun système hors modèle n'est inventé.
- **Brouillard** : le panneau d'une planète passe par
  `playerObservationForPlanet` (D73). Une planète étrangère jamais sondée
  n'affiche ni vaisseau, ni défense, ni ressource. Les marqueurs de défense ne
  sont dessinés que si le joueur connaît la planète.
- **Flottes** : seules les flottes du joueur et celles qui ciblent une de ses
  planètes sont dessinées ; une flotte IA vers une autre IA reste invisible
  (Q46). Les positions sont interpolées depuis `departAt`/`arriveAt`/`returnAt`
  et l'horloge, bornées à [0,1] : un retour d'onglet ne projette jamais une
  flotte au-delà de sa destination.
- **Heatmap** : la puissance est la somme des `lastPower` publiques des
  propriétaires d'un système ; le « contrôle » est le **nombre de planètes**
  par propriétaire (Q47). Ce sont des visualisations, pas des scores officiels.
- **Filtres** : militaire (flottes d'attaque/station/espionnage, défenses),
  économique (flottes de transport/recyclage/colonisation et échelle de
  puissance), relations (liens depuis le joueur), activité (toutes les flottes
  visibles). Aucun filtre n'écrit dans le monde.
- **Qualité** : haute = post-processing, étoiles denses, pas de sous-échantillon;
  basse = pas de post, 1 800 étoiles, pixel ratio 0,5, géométries allégées.
  Sur mobile 390 px, la vue 2D est le défaut ; la 3D reste activable en basse
  qualité. `prefers-reduced-motion` coupe l'auto-rotation.
- **Performance** : 5 à 7 draw calls par vue mesurés via `renderer.info` ;
  le 60 fps n'a pas pu être prouvé sur ce VPS sans GPU (rendu logiciel
  SwiftShader), voir `AUDIT-CONTROLES.md` §5.

### D82 — La visionneuse de combat 3D est une présentation en lecture seule du journal

La visionneuse (`apps/web/src/combat3d/`) lit le `CombatJournal`, le
`CombatRecord` et le catalogue. Elle n'importe aucun `applyCommand`, ne mute ni
le journal ni le rapport, et ne change pas `hashWorld`. Le test
`combat3d-reel.test.ts` compare le journal et le rapport avant/après.

Règles de présentation (hypothèses nommées, pas des règles OGame) :

- **Événements** : chaque événement du journal est rejoué dans l'ordre. Un
  événement de round supérieur recharge les boucliers, comme le moteur. Aucun
  événement n'est inventé ; un journal `truncated` s'arrête au dernier
  événement conservé.
- **Effectifs et pertes** : les survivants suivent strictement les événements
  `killed` et sont comparés au rejeu de référence `replayCombatJournal`. Les
  pertes finales affichées viennent du rapport (vaisseaux, défenses,
  reconstructions), jamais d'un recalcul de la présentation.
- **Coques et boucliers** : les statistiques maximales viennent du catalogue et
  des recherches du rapport (mêmes formules que le moteur : bouclier
  `round(base × 100) × (10 + boucliers)`, coque `structure × (10 + blindage) ×
  10`). Le journal ne nomme pas l'exemplaire touché ; la répartition des dégâts
  sur un exemplaire est donc une convention d'affichage déterministe. Elle ne
  prétend pas reconstruire l'exemplaire exact du moteur. Voir Q48.
- **Catégories et silhouettes** : `kind` (civil/combat) et `role` du catalogue
  existant déterminent la forme ; aucune unité, aucun type ni aucune règle de
  combat n'est ajouté.
- **Modes** : cinématique = lecture automatique à caméra fixe ; analyse =
  pause, pas-à-pas, sélection d'une unité. `prefers-reduced-motion` démarre en
  pause et coupe les particules.
- **Repli** : si WebGL échoue ou si le contexte est perdu, le journal 2D
  existant est affiché et une alerte explique le repli.

### D83 — LLM asynchrone, hors tick, choix borné parmi des options chiffrées

Le Sprint 9 ajoute une couche LLM **optionnelle** sans changer le moteur
autoritaire.

- **Aucun appel réseau dans le tick.** Le tick avance le monde et enfile des
  jobs ; un worker séparé (timer 1 s) appelle DeepSeek puis Gemini Flash. Un
  fournisseur lent ou indisponible ne retarde jamais `advanceTo`.
- **Le LLM ne touche pas l'état.** Il reçoit un résumé compact (≤ 800 tokens
  estimés) et 4 à 6 options déjà chiffrées par la simulation. Il renvoie un
  `optionId` de cette liste, une confiance et un court message. Une option hors
  liste, un schéma non exact, un message trop long ou une confiance < 0,4 sont
  rejetés et remplacés par le plan déterministe existant.
- **Un seul point d'entrée dans le sim : `world.ai.llm` + `Empire.llmDirective`.**
  Ces champs sont optionnels et absents par défaut. Quand le LLM est éteint, ni
  le monde ni le hash ne changent : la porte de déterminisme 9070083d1486b1a1
  reste identique. Aucune migration de sauvegarde n'est nécessaire ; un monde
  v6 existant reste lisible tel quel.
- **Idempotence par clé de décision.** `strategy:<empire>:<slot 8 h>`,
  `news:<jour>` et `diplo:<instant>:<empire>:<type>:<hash>`. La table SQLite
  `llm_job` a une clé primaire unique ; un job terminé n'est jamais rejoué. La
  file survit au redémarrage ; les jobs `inflight` repassent en `pending`.
- **Messages persistés séparément.** Les textes diplomatiques et les actualités
  vivent dans `llm_message`, pas dans `World`, pour ne pas modifier la
  sauvegarde autoritaire ni le hash. L'UI les lit dans le snapshot serveur.
- **Providers.** `fetch` natif, clés uniquement en variables d'environnement
  (`DEEPSEEK_API_KEY`, `GEMINI_API_KEY`), jamais dans le dépôt, les logs ou le
  client. Sans clé, `config.enabled=false` : aucun worker, aucune requête.
- **Budget.** Les compteurs de tokens et de coût sont stockés. Le plafond
  mensuel n'est actif que si `LLM_MONTHLY_BUDGET_USD` **et** les deux prix
  (`LLM_INPUT_USD_PER_MTOK`, `LLM_OUTPUT_USD_PER_MTOK`) sont fournis. Sinon il
  reste désactivé : voir Q49, aucun prix officiel n'est inventé.
- **Cadence.** Une décision stratégique par empire toutes les 8 h (créneaux
  décalés), uniquement sur un vrai point de décision (guerre, paix récente,
  colonie récente, menace, déficit, stockage plein, colonisation possible).
  Actualités groupées une fois par jour de jeu. Aucun appel par tick ni par
  combat.
- **Messages du joueur.** Ils ne sont pas un canal d'instruction et ne sont
  envoyés au modèle ni au début ni dans cette phase.
- **Timeout par fournisseur.** Chaque tentative du routage principal/secours a
  son propre timeout : un timeout de DeepSeek ne consomme pas le délai de
  Gemini. L'arrêt du serveur reste propagé à la tentative en cours.
- **Rétention.** Les tables LLM sont bornées par une purge hors tick : jobs
  terminés 30 j, usage 90 j (au-delà du mois budgétaire), cache 30 j, et les
  1 000 messages les plus récents. Aucune décision due n'est supprimée.
- **Bornes de texte.** Les limites (message 200, titre 160) sont comptées en
  caractères Unicode (points de code), pas en octets ni en unités UTF-16.


## 10. Sprint 10 — contenu et rétention (phase 10)

### D84 — Jour métier à 04:00 sur l'horloge de jeu

Le jour métier est `floor((nowMs + 20 h) / 24 h)` : la frontière tombe à
04:00 de l'horloge de jeu, jamais sur `Date.now()`. Les tests injectent
`nowMs`. Aucun fuseau système ni changement d'heure n'entre dans la
simulation : l'horloge de jeu est absolue, donc un passage à l'heure d'été ne
peut pas décaler une réclamation. `DAY_START_OFFSET_MS` est nommé et exporté.

### D85 — Rétention additive, sauvegarde v7, migration sans rétroactif

`World.retention` est un record clé = id d'empire, rempli uniquement pour
l'empire joueur. `saveVersion` passe à 7. La migration v2→v7 conserve
planètes, files, flottes, ressources, bâtiments et recherches ; elle initialise
`lastClaimedDay = null`, `packAnchorDay = jour courant`, calendrier vide et
compteurs à zéro. Aucun cadeau ni pack d'absence rétroactif. Les champs
narratifs (chronique) et cosmétiques (titres, succès) sont exclus du hash comme
le journal ; les récompenses qui changent les ressources restent hashées.

### D86 — Série, sceaux et calendrier

Paliers 3/7/14/30/60/100/180/365. Récompenses : fragments aux paliers 3 et 30,
sceau au jour 7 et au jour 14, reliques ensuite, titres aux seuils 7/14/30/100/
365. Un sceau couvre un jour manqué ; maximum 2 en stock, un par mois après le
jour 14. « Un par mois » est précisé ainsi à la revue S10 : dès que la série a
atteint le palier 14, `lastSealDay` est fixé, puis un sceau est accordé tous les
30 jours de jeu, dans la limite de 2. Le calendrier de 28 cases est indépendant :
il marque les jours réclamés et ne se réinitialise pas quand la série tombe.
Aucun bonus de production permanent. `TODO(source)` sur le contenu exact des
paliers.

### D87 — Trois ordres du jour, sans points de commandement

Trois ordres distincts tirés par `deriveRng(seed, 702, jour)`, progression
calculée par différence sur les compteurs existants. Récompense de base :
10 min de production de la capitale réparties sur les trois ordres, 1 à 2
fragments, 10 % de relique. Remplacement une fois par jour. Les « points de
commandement » de GAME-DESIGN §10.3 n'ont aucun puits défini : ils sont
remplacés par des fragments, hypothèse nommée Q55. `TODO(source)`.

### D88 — Décret du jour : trois buffs de 24 h, sans cumul

- production : +10 % de production au règlement du moteur ;
- recherche : −20 % de durée à la mise en file ;
- carburant : −20 % de carburant au départ d'une flotte.
Un seul décret actif ; un second choix est refusé avant expiration. Les
valeurs, absentes des docs, sont des hypothèses Q56. Le bonus de production est
intégré à l'accumulation par `accruePlanetWithRetention` : l'intervalle est
découpé aux bornes exactes du décret et de la balise. Le résultat ne dépend donc
plus du découpage des appels à `advanceTo` (un saut = des appels répétés), y
compris pendant un rattrapage serveur. La revue S10 a corrigé l'ancien écart où
le bonus dépendait de la granularité des ticks.

### D89 — Secteur du jour : bonus d'expédition seul

Un système est désigné par graine + jour ; une expédition du joueur dans ce
système (position 16) reçoit +50 % de butin. Aucune nouvelle règle de vol, de
position ou de combat. Le bonus est une hypothèse Q57.

### D90 — Packs de retour et protection

Paliers 3–6 j, 7–29 j, 30 j+ avec 2 h / 6 h / 12 h de production, 1 / 2 / 1
objet et 48 h / 72 h / 168 h de protection. Le pack est ancré sur
`packAnchorDay`. À la première réclamation de cadeau qui suit une absence de
3 jours ou plus, le palier est figé dans `packKeys` (`ready:<ancre>:<jours>`)
puis l'ancre avance chaque jour : réclamer le cadeau ne détruit pas le pack, et
le palier ne grimpe plus pendant une activité quotidienne (corrigé en revue
S10). La protection bloque les raids IA contre le joueur en annulant l'attaque à
l'arrivée, sans toucher aux autres règles. Le pack long accorde une balise de
retour (+10 % de production 48 h). `TODO(source)` sur les objets exacts par
palier.

### D91 — Objets, piles, drops et reliques

Catalogue DATA-ITEMS §6 : 13 objets, piles maximales, valeurs de reliques.
Drops bornés : 10 % d'objet complet au cadeau, raretés 60/30/9/1, fragments
garantis. Doublons convertis en reliques. Les fragments sont une monnaie de
collection : ils s'accumulent puis se convertissent par paquets de 10 en
blueprint, sans passer par la pile maximale ni perdre le reste (revue S10).
Aucune caisse, aucun paiement. Les effets réels sont limités au sceau, aux
fragments (10 = blueprint cosmétique) et à la balise ; les autres objets restent
des données sans effet de combat.

### D92 — Succès, titres et chronique

55 succès data-driven, chacun défini par une métrique et un seuil, testé au
déverrouillage. Les succès ne sont jamais retirés. Les titres viennent de la
série. La chronique reprend les entrées structurées existantes (`war`, `peace`,
`combat`, `colony`, `milestone`, `incident`, `alliance`) et reste autonome,
sans appel LLM.

### D93 — Événements et nids pirates déterministes

Catalogue `graine + jour` : calme, convoi, réfugiés, tempête de débris, percée,
nid pirate. Le nid fournit une flotte et un butin ; le raid utilise
`resolveCombat` et les pertes normales. Le directeur peut transformer une
journée calme en nid pirate en cas de stagnation, sans créditer de ressource
et sans apparaître dans l'interface. Aucune triche sur les ressources IA. La
tempête de débris dépose son champ à la position 8 du système du jour, jamais
en position 16 : la mission Recycler refuse la position 16 (réservée à
l'expédition), donc un dépôt en 16 n'aurait pas été recyclable (corrigé en revue
S10). `TODO(source)` sur la composition et les taux.

### D94 — Seuil économique des récompenses

La simulation de 30 jours vérifie que les ressources réclamées restent sous
**10 %** de la production de 30 jours de la capitale. C'est un garde-fou de
test, pas une règle affichée. Les récompenses restent modestes et plafonnées au
stockage.

### D95 — Rituel dans le Tableau de bord, pas de nouveau menu

Le rituel vit dans le Tableau de bord. Les quatre menus visibles d'une partie
neuve (Tableau de bord, Empire, Bâtiments, Recherche) restent la règle ; aucun
menu de gauche n'est ajouté. Les actions sont des boutons natifs accessibles au
clavier, avec états vides et verrouillés lisibles.

## 11. Phase 11 — finition et QA

### D96 — Audio synthétisé, sans fichier ni réseau

L'audio est produit uniquement par WebAudio (oscillateurs et enveloppes). Aucun
fichier audio, aucun asset raster, aucune requête réseau, aucune licence
externe. Aucun `AudioContext` n'existe avant un geste utilisateur ; le premier
`pointerdown` ou `keydown` déverrouille le contexte. L'onglet caché suspend le
contexte, le retour le reprend. La coupure et le volume sont persistés dans
`localStorage` (`hs-sound-muted`, `hs-sound-volume`) et exposés dans le panneau
« Affichage » des Réglages, sans nouveau menu de gauche.

Hypothèses nommées Q63 : volume par défaut 50 %, cinq sons (`build`,
`research`, `combat`, `reward`, `error`) de moins de 300 ms, aucun son continu,
aucune musique. Ces valeurs ne sont pas présentées comme officielles.

### D97 — Effets visuels et `prefers-reduced-motion`

La seule secousse ajoutée est celle du toast d'erreur. Les transitions et
animations existantes restent globalement neutralisées par
`prefers-reduced-motion: reduce` et par le réglage « Réduire les animations ».
Aucun bouton n'est animé en boucle : le seul état animé d'un bouton reste son
passage local à « Envoi… » pendant l'appel, conformément à UX-3.

### D98 — Mesure de performance reproductible

Le chargement initial est mesuré sur le build de production (pas le serveur de
développement), cache froid, réseau 4G bridé par le protocole DevTools
(1,6 Mbps descendant, 750 kbps montant, 150 ms RTT) et CPU ×4. La mesure
s'arrête quand l'écran jouable est visible (titre du Tableau de bord). Le
script `pnpm verify:perf` imprime les chiffres et applique le seuil de 5 s.
C'est une hypothèse Q64, pas une garantie matérielle universelle.

### D99 — Budget mémoire et soak

Le script de fuite navigue 30 minutes entre écrans, carte 3D et visionneuse de
combat, force les ramasse-miettes quand le navigateur l'expose et compare la
mémoire JS après stabilisation. Le seuil de croissance est de 64 Mo. Le soak
accéléré simule 7 jours avec un joueur scripté et un redémarrage serveur ; il
est toujours présenté comme **7 jours simulés**, jamais comme 7 jours réels. Un
soak temps réel de 2 h tourne en parallèle avec surveillance mémoire et erreurs
console. Hypothèse Q65.

### D100 — Contraste : corriger les tokens, pas de thème parallèle

Les tokens de `UI.md` §13 dépassent déjà 4,5:1 sur les trois fonds ; la
vérification est automatisée (`pnpm verify:contrast`). Les états désactivés ne
réduisent plus l'opacité du texte (l'ancien `opacity: 0.4` tombait sous le
seuil) et ajoutent un repère non coloré (bordure pointillée). Un bloc
`prefers-contrast: more` renforce `--muted` et les lignes sans changer
l'identité. Aucun nouveau menu ni thème séparé. Hypothèse Q66.

### D101 — États vides actionnables, aide sans navigation

Chaque état vide d'un écran principal offre une action vers l'écran qui le
débloque (Chantier, Flotte, Rapports, réinitialisation de filtre). Les écrans
d'aide et le glossaire restent accessibles depuis la navigation sans quitter
l'écran courant ; le glossaire couvre les mots réellement affichés. Aucune
règle de jeu n'est ajoutée, aucun menu de gauche n'est créé. Les quatre menus
d'une partie neuve restent Tableau de bord, Empire, Bâtiments et Recherche.

### D102 — F8 et F9 corrigés localement

F8 : `grantReward` ne compte plus la récompense demandée mais le delta
réellement crédité après `clampResources`, donc `totalResourcesClaimed` ne
surestime plus le garde-fou D94. F9 : les ordres qui progressent à la fin ou à
l'arrivée sont nommés en conséquence (« Terminer une recherche », « Obtenir un
rapport de mission », « Ramener une expédition ») au lieu de « Lancer… ». Les
conditions de progression et les récompenses ne changent pas. F7 (sources
expédition/épave de DATA-ITEMS §6.1) reste documenté hors périmètre.

## 10. Phase 12 — déploiement et exploitation

### D103 — Sauvegardes à chaud, rétention, restauration isolée

La sauvegarde quotidienne utilise `VACUUM INTO` sur la base ouverte : le WAL
est inclus et le fichier produit est unique, contrairement à une copie brute à
chaud. Chaque sauvegarde est contrôlée par `PRAGMA integrity_check` avant
d'être conservée ; un fichier corrompu ou sans ligne `world` est supprimé et
n'entre jamais dans la rétention. Les fichiers vivent dans
`data/backups/world-<horodatage>.sqlite` et la rétention est de **14
sauvegardes** (rotation par date de fichier). Un `backup` à froid daté
`data/world.sqlite.bak-<horodatage>` reste créé avant chaque déploiement, par
`VACUUM INTO` exécuté avec l'utilisateur du conteneur pour ne pas laisser de
sidecars SQLite appartenant à un autre utilisateur. Le `seq` et `started` de la
sauvegarde froide sont comparés à l'état lu avant l'arrêt. La restauration
n'est jamais testée sur la production : `pnpm verify:restore -- <fichier>`
copie la sauvegarde (et ses éventuels sidecars WAL), démarre le vrai serveur à
horloge figée sur `updated_at`, compare `started`, `seq`, `hash`, `gameMs` et
`saveVersion` via `/api/world` et `/api/health`, puis détruit la copie.

### D104 — Supervision locale sans service externe

Le watchdog systemd tourne toutes les 2 minutes. Il vérifie l'état du
conteneur (`running`/`healthy`), puis `/api/health`. Un conteneur arrêté ou
`unhealthy` alerte immédiatement ; une santé en échec doit échouer **deux fois
de suite**. Les alertes vont dans `logs/watchdog.log` (rotation à 5 Mo), avec
anti-spam de 15 minutes par cause. Si `ALERT_WEBHOOK_URL` (ou `WEBHOOK_URL`)
est déjà présent dans `.env`, il est appelé en JSON ; aucun compte ni service
payant n'est créé.

### D105 — Métriques sans nouvel écran

`GET /api/metrics` expose durée des ticks (dernière, max, moyenne), taille de
la base, nombre de commandes acceptées/refusées, erreurs et état du monde. Il
est **désactivé** si `OPS_TOKEN` est absent, et exige l'en-tête `x-ops-token`
sinon. Il n'est donc jamais public en accès libre. Les logs serveur sont des
lignes JSON (`ts`, `level`, `event`, champs bornés), les clés sensibles sont
masquées, aucune IP brute n'est écrite (empreinte courte), et la rotation est
assurée par Docker (`json-file`, 10 Mo × 5).

### D106 — Déploiement unique, retour arrière et staging

`scripts/ops/deploy.sh` enchaîne : lecture de `/api/world`, rsync hors
`data/`, `.env`, logs et builds, copie de l'image courante en `:previous`,
sauvegarde froide contrôlée, build, `up -d`, puis vérifications (conteneur,
HTTP, favicon, asset identique au build du conteneur, monde intact). Le `seq`
peut augmenter (une action joueur juste avant l'arrêt) mais ne doit jamais
reculer ; `started`, `seed` et `humanEmpireId` sont identiques, les compteurs
ne diminuent pas et la présence du champ `llm` correspond à l'avant. Si une
vérification échoue, l'image `:previous` est remise et le conteneur redémarré ;
un piège relance l'ancien conteneur sur toute erreur entre l'arrêt et le
redémarrage. `scripts/ops/rollback.sh` fait la même bascule sans reconstruire et
contrôle les mêmes invariants du monde. Le staging
(`docker-compose.staging.yml`, projet `ogame-solo-staging`, port 8891, volume
`data-staging`) rejoue le build et des vérifications de parité (favicon,
content-type, asset JS, monde) sans jamais partager `data/` ni `world.sqlite`.

### D107 — Sécurité d'exploitation

Limite générale de **300 requêtes `/api` par minute et par IP** (en plus de la
limite de 5 connexions/minute et du verrouillage d'une minute sur l'auth et des
120 commandes/minute). `X-Forwarded-For` n'est lu que si la connexion vient
d'un proxy local : loopback, plage privée `10/8`, `172.16/12`, `192.168/16`,
`169.254/16` ou adresse IPv6 locale. C'est nécessaire derrière Docker (Caddy
arrive depuis le pont) et sans risque puisque le port n'est publié que sur
`127.0.0.1` côté hôte. Les compteurs de limite sont purgés périodiquement.
Corps limité à 32 Ko, en-têtes CSP, `nosniff`, `DENY`, `no-referrer`,
`Permissions-Policy`, `Cross-Origin-Resource-Policy` et HSTS. Cookies
`HttpOnly; SameSite=Strict; Secure` en production HTTPS. `.env` en `0600`,
`.env.example` sans valeur, aucun secret dans le dépôt.

### D108 — Accès libre maintenu

`GAME_OPEN_ACCESS=1` reste actif à la demande de Donwar : le jeu est accessible
sans mot de passe tant qu'il n'est pas terminé. Risque assumé : toute personne
connaissant l'URL peut lire et jouer le monde unique. La réactivation de
l'authentification est une décision de Donwar et se fait par la seule variable
`GAME_OPEN_ACCESS=0` (redémarrage du conteneur), sans changement de code.

### D109 — Protection CSRF et IP réelle derrière le proxy

Toute requête mutante sous `/api` (sauf `/api/logout`, sans corps) est refusée
si `Origin` ou, à défaut, `Referer` n'est pas une origine autorisée, ou si
`Sec-Fetch-Site` vaut `cross-site`/`same-site`. Les routes qui lisent un corps
(`/api/login`, `/api/command`, `/api/newgame`, `/api/replace`) exigent en plus
`Content-Type: application/json`. Cela bloque un POST cross-site « simple »
(formulaire, `text/plain`, `sendBeacon`) qui ne déclenche pas de préflight CORS,
donc le vecteur qui pouvait appeler `/api/replace` depuis un site tiers en
accès libre. Le client normal envoie déjà du JSON et une origine autorisée.

`clientIp()` fait désormais confiance à `X-Forwarded-For` depuis les plages de
proxy privées (loopback et ponts Docker), pas seulement la loopback : c'est
l'adresse réelle du client qui est limitée et journalisée (empreinte), sans
permettre à un client Internet de forger l'en-tête puisque le port 8787 n'est
pas exposé publiquement.

### D110 — Assistance du tutoriel : gratuité et plafond de 6 s

Tant que le tutoriel guide le joueur (`setTutorialAssist(true)`), les
constructions, recherches et commandes de chantier sont **gratuites** et leur
durée est **plafonnée à 6 s** (`TUTORIAL_ASSIST_MS`). Le coût enregistré dans
l'ordre est `{ metal: 0, crystal: 0, deuterium: 0 }`, les ressources ne sont pas
débitées, et les aperçus ne signalent plus « ressources insuffisantes ».
L'accrual de ressources, les prérequis, les champs, les laboratoires et les
plafonds de file restent inchangés.

Motif : Donwar veut un tutoriel qui montre le geste sans attendre ni bloquer un
débutant sans ressources. C'est de l'aide d'interface, pas une règle de jeu :
le drapeau est porté par la commande (`assist`), jamais déduit du monde, et il
n'entre ni dans `World` ni dans le hash. Hors tutoriel et pour l'IA, le
comportement normal (coût et durée réels) est strictement identique. Les textes
des étapes annoncent « gratuit et immédiat » pour ne pas mentir au joueur.

### D111 — Patch pré-playtest : ordres, expéditions, IRN, robustesse combat

Applique le plan de patch pré-playtest (branche `patch-pre-playtest`) :

- **Explosion (BUG #1)** : le jet d'explosion n'a lieu que si le tir a
  réellement entamé la coque (`hullDamage > 0`) ; un tir absorbé par le
  bouclier ou un ricochet ne peut plus détruire une unité entamée.
- **Ordres du jour (BUG #2)** : 30 min de production de la capitale par ordre,
  plancher 1 500 / 750 / 250 unités ; bonus 3/3 = 60 min (plancher 3 000 /
  1 500 / 500) + 1 objet commun, crédité une seule fois par jour via
  `ordersBonusDay` (saveVersion 9, migration : null = jamais crédité).
- **Expéditions (F7)** : table déterministe 34/22/14/12/10/7/1 %, embuscades
  pirates/aliens résolues par `resolveCombat` synthétique (aucun empire ni
  planète créés), objets par rareté avec conversion en reliques si pile pleine,
  retards/avances sur le retour, trou noir interdit sous 50 000 de structure.
  Points = structure de flotte / 1000, plafond `clamp(2 500..25 000, score×20)`
  où `score` = valeur de structure des flottes du joueur + 500×somme des
  recherches + 100×somme des niveaux de bâtiments (aucun champ persistant).
- **IRN (correctif #4)** : laboratoire effectif = somme des laboratoires dont le
  niveau atteint le minimum requis, limitée à `1 + niveau IRN` ; sinon meilleur
  laboratoire (comportement v3).
- **ResourceBar** : format adaptatif et interpolation 250 ms (web uniquement),
  documentés dans le code (`liveResources.ts`).
- **Hashes dorés** : régénérés après vérification que deux exécutions de la même
  graine donnent le même hash (30/90/365 jours stables).

### D112 — Audit post-Gemini, saveVersion 10 et rejeu à la demande

- **Correctifs moteur (Lot 1)** : bonus Plasma séparé (métal +1 %/niv.,
  cristal/deutérium par `plasmaBp`), `accruePlanet` en BigInt et découpage sur
  `segmentEnd`, expéditions (soute additive, `droppable`, objets réservés au
  joueur), phalange (système strict, sans lune), ricochet sur `shieldMax`,
  `researchTimeMs >= 1`, budget de tirs partagé à parts égales entre les camps.
- **saveVersion 10** : le hash couvre la version ; toutes les références dorées
  sont régénérées (30 j `69ddcf9360ce6c77`, 90 j `7370d74bc02b8de7`, scénario
  joueur 7 j `99540a70fb89df6c`). Migration 9→10 sans changement de schéma.
- **Snapshot serveur** : les `replayLog` 3D ne sont plus poussés à chaque état ;
  `GET /api/combats/:id/replay` les sert à la demande, le panneau Rapports les
  récupère au clic sur « Rejouer en 3D ».
- **Sessions SQLite** : la table `session` conserve les jetons hachés 30 jours,
  donc un redéploiement ne déconnecte plus les navigateurs.
- **IA vivante** : `galacticTension()` (0–100) oriente le directeur dès 3 jours
  sans combat en solo ; capitulation d'un empire brisé (`vassal`, tribut 20 %
  de la capitale, 30 jours), mémoire diplomatique affichée dans l'écran
  Diplomatie.
- **Découpage** : `retention/items.ts`, `flight/reports.ts`, `ai/raidOps.ts`,
  `ai/combatShips.ts` et les six feuilles CSS sous `apps/web/src/styles/`
  remplacent les god files ; les anciennes stacks `map3d/` et `combat3d/` sont
  supprimées.

### D113 — Équilibrage du début de partie par bonus plats

- **Production de base** : 120 M / 90 C / 40 D par heure, non rationnée par
  l'énergie. Elle s'ajoute aux mines et devient négligeable à haut niveau.
- **Réacteur colonial** : +80 énergie fixe par planète, avant centrale,
  fusion et satellites. Il évite le déficit structurel des premiers niveaux
  sans changer la courbe de consommation.
- **Recherches 1–3** : durée ÷ 3 et deutérium du coût ÷ 2 ; niveau 4+ nominal.
- **Cadeau quotidien** : plancher 1 500 M / 1 000 C / 500 D. Les ordres du jour
  conservent leur plancher 1 500 / 750 / 250.
- **Synthétiseur** : consommation d'énergie 15 E × L × 1,1^L (au lieu de 20).
- **Construction** : diviseur 12 000 jusqu’au niveau 9, puis décroissance linéaire jusqu’à 4 000 au niveau 15 ; la mine
  de métal niveaux 8–10 passe de 6,4/9,6/14,4 min à 2,1/3,2/5,4 min à
  robotique 2.
- **Hashes** : 30 j `69ddcf9360ce6c77`, 90 j `7370d74bc02b8de7`, scénario
  joueur 7 j `99540a70fb89df6c`, 365 j `2302377e8bf846ea`, après vérification
  de deux exécutions identiques par graine. `CATALOG_VERSION` reste
  `ruleset-2` pour que les sauvegardes de production continuent de charger ;
  les nouvelles cadences s'appliquent au tick suivant.
- **Budget overflow** : graine 7 recalibré à 20 Md (marge 5,6 % sur 18,94 Md) pour absorber la nouvelle économie, sans toucher aux seuils planètes/déficits/combats.
- **Porte décennale** : graine 7 `f2f24fb8ede0ddb4` (2 581 combats, 32 planètes, 0 déficit final), graine 42 `733044b1fd39a765` (2 983 combats, 32 planètes, 0 déficit). PASS.

### D114 - Rapport de retour côté client

- **Déclencheur** : au retour (`visibilitychange` visible, `focus`, `pageshow` avec bfcache) ou toutes les minutes pour une fenêtre restée au premier plan sans geste. Seuil : **4 h d'inactivité** si l'onglet est resté ouvert, **4 jours** s'il a été fermé puis rouvert (`sessionStorage` absent au chargement). Le temps de jeu doit avoir avancé d'au moins 30 s.
- **Référence** : instantané local dans `localStorage` (clé `hs-presence-v1-<graine>-<empire>`) des ressources des planètes et cargaisons de flottes, niveaux de bâtiments et de recherche, commandes de chantier et production perdue. Il est posé à la sortie (fenêtre inactive, onglet caché, fermeture), après fermeture du rapport, et en mémoire au fil des interactions (au plus toutes les 10 s) pour mesurer l'inactivité depuis le dernier geste réel.
- **Contenu** : variation nette métal/cristal/deutérium, débordement de stockage, constructions, recherches et unités terminées, nouvelles colonies, combats et pertes, puis options finançables immédiatement sur la planète sélectionnée.
- **Priorité** : le rapport passe avant le cadeau quotidien ; le cadeau reste bloqué tant que le rapport est ouvert.
- **Limites** : l'instantané vit dans le navigateur. Sur un autre appareil ou après effacement du stockage, aucun récap n'est possible. Le serveur reste seul autoritaire et produit 24/7 (tick d'une seconde, sauvegarde toutes les 15 s, rattrapage au redémarrage) ; le client ne fait que raconter l'écart.

### D115 — Flotte : récapitulatif, aide aux missions et vaisseaux immobilisés

- **Popup avant envoi** : « Envoyer la flotte » ouvre un récapitulatif (mission, cible, vaisseaux, cargaison, carburant, ETA aller/retour, emplacements) avec Annuler / Envoyer.
- **Panneau droit** : section « Flottes » avec mission, cible, nombre de vaisseaux, statut, temps restant et bouton Rappeler. Les flottes stationnées restent visibles, les retours affichent leur ETA.
- **Aide `!`** : bouton dans le panneau Mission qui ouvre l'explication des sept missions (cible, vaisseaux à envoyer, conseil).
- **Vaisseaux immobilisés** : `solarSatellite` et `crawler` (vitesse 0) ne sont plus proposés dans la composition ; `fleetPreview` les refuse avec « … reste sur la planète » et `previewFlight`/`launchFleet` renvoient « Flotte immobilisée » au lieu de `vitesse nulle`.
- **État vide** : si la planète n'a aucun vaisseau mobile mais que des flottes sont en vol ou des vaisseaux sont sur une autre planète, l'écran le dit et propose « Voir les flottes en vol » ou « Voir mes planètes » ; « Construire mon premier vaisseau » ne s'affiche que pour une vraie première flotte.
- **Aide compacte** : modale large (980 px), grille de missions en deux colonnes, en-tête fixe et corps défilable.
- **Tests** : `fleetPreview` (satellite refusé, chasseur accepté) et ouverture de l'aide des missions.

### D116 — Durées OGame 1× : fin des accélérateurs de départ

- **Contexte** : Solo-100 (D113) accélérait les constructions (diviseur 12 000, puis 4 000) et les recherches (1 800, durées ÷ 3 aux niveaux 1–3). Les files se vidaient en 1 à 5 min alors qu'un achat demande 50 min à 1 h 30 de ressources : le jeu tournait à vide.
- **Décision** : formule OGame 1× classique. Bâtiment : `D = 2 500` unique, sans palier de niveau. Recherche : `1 000` × (1 + Labo effectif), sans multiplicateur de début de partie. Chantier spatial (`4 000`), graviton (1 000 ms), décret recherche (−20 %) et économie 45 / 30 / 15 sont inchangés.
- **Repères** : mine de métal 1→2 ≈ 2 min 40 (Robotique 0), Énergie 1 ≈ 24 min (Labo 1), mine de métal 9→10 ≈ 35 min (Robotique 1) / 17 min (Robotique 3).
- **Hashes** : régénérés et verrouillés — 30 j `812f03c7b63a20a3`, 90 j `986ea932fa4ebade`, 365 j `d4a9af10f443739c`, scénario joueur 7 j `dd0e73f7bf0c4153`.
- **Docs** : `DATA-ITEMS.md` (formules et colonnes de temps), `AUDIT-ECONOMIE.md` §7, `MECANIQUES-OGAME.md` §2.5 recalculés. `EQUILIBRAGE-DEBUT.md` garde ses tableaux historiques avec renvoi vers cette décision.

### D117 - Tokens, Inférence IA, Large Language Model et pré-commande bâtiment

- **Ressource Tokens** : stockée sur l'empire en milli-Tokens (1 Token = 1 000). Le joueur commence avec 180 Tokens ; les IA restent à 0 et ne construisent ni `aiInference` ni `llmCore`. Fenêtre de contexte = `300 + 250 × Inférence IA` Tokens.
- **Recherche `aiInference`** : coût 0/1 000/600, facteur ×2,5, labo 2, prérequis Labo 2 + Ordinateur 2. Elle débloque le LLM et ouvre un slot de pré-commande aux niveaux 1, 4 et 7 (1 de base, 4 au maximum).
- **Bâtiment `llmCore`** : capitale uniquement, coût 1 200/1 500/600, facteur ×3, prérequis `aiInference` 1. Consommation `⌊35·L·1,5^L⌋` énergie/h, production `⌊6·L·1,2^L⌋` Tokens/h, les deux soumises au rendement énergétique de la capitale. Ni Plasma, ni crawlers, ni décret n'affectent les Tokens.
- **Nommage de la file** : la spécification parlait de `planet.buildingQueue` pour les pré-commandes, mais `buildingQueue` désigne déjà les constructions payées en cours. Les pré-commandes vivent donc dans **`planet.buildingPreorders`**, à côté de `buildingQueue` et `preorderCheckAtMs`. La « capitale » est la planète non-lunaire de plus petit id de l'empire (pas de champ `isCapital`).
- **Pré-commande** : réservée sur une planète, elle ne débite jamais M/C/D à la mise en file. Le coût en Tokens vaut `max(1, ceil(attente_estimée / 60 s))`, l'attente partant du maximum entre ressources projetées et fin de la file payée. Le démarrage réel débite les ressources et ne refacture aucun Token. Annulation : 50 % des Tokens remboursés (plafonnés à la fenêtre), cascade sur les niveaux supérieurs du même bâtiment, aucune ressource touchée. Une entrée devenue redondante est remboursée à 100 %.
- **Zéro polling** : un seul événement daté `buildingPreorderCheck` est armé par planète, recalculé à la fin d'un chantier et à chaque commande ou événement qui change les ressources. Le moteur réconcilie les entrées sans contrôle armé à chaque `settle`, sans événement récurrent.
- **Sources actives** : expéditions non hostiles (`25 + 15·astro + ⌊min(soute,500 000)/5 000⌋·5`, ×1,5 avec un Pathfinder), combats gagnés et nid pirate (`clamp(⌊structure détruite/4 000⌋, 15, 600)`), ordre du jour (`15 + 10·colonies`), PNA/alliance signés (+50), revenu quotidien (`+30` par PNA, `+60` par alliance).
- **Persistance** : sauvegarde **v11**, migration idempotente depuis v2-v10 (180 Tokens au joueur, 0 aux IA, files vides, ancre d'accumulation posée à `nowMs` pour éviter tout rétroactif). `CATALOG_VERSION` passe à `ruleset-3`.
- **Hashes** : recalculés après fusion avec D116 — 365 j `9601da5b4e8ae8ff`, 30 j `c67f28b1fcda37cd`, 90 j `4b07d89496b29cf0`, scénario 7 j `85ee6c70e14b1ddc`, décennie graine 7 `624a2ff7778e0253` (3 089 combats) et graine 42 `21f715c229a94f56` (2 964 combats).
- **UI** : cellule Tokens dans la barre (valeur/cap, taux, interpolation comme les ressources), bouton **Programmer (X Tokens)** à la place du bouton désactivé quand les prérequis sont remplis mais la construction impossible, refus explicites (« Stockage insuffisant », « X Tokens requis », « File de pré-commande pleine »), panneau Pré-commandes dans le centre de contrôle avec niveau, badge file/ressources, compte à rebours et Annuler.
- **Tests** : `packages/sim/test/tokens-preorder.test.ts` (formules, additivité, déficit énergétique, devis, démarrage exact, raid, refus, annulation, sources, migration) et mise à jour des hashes dorés.

### D119 — Sentinelle Orbitale Cinétique (défense endgame)

- **Nouvelles technologies** : `orbitalBallistics` (labo 10, Armes 10 / Ordinateur 8 / Espionnage 8, coût 400 000 / 300 000 / 200 000, facteur ×2) et `hypervelocityKinetics` (labo 12, Balistique 4 / Plasma 7 / Hyperespace 6 / Énergie 10, coût 1 000 000 / 1 200 000 / 800 000). Toutes deux purs verrous technologiques : aucun bonus d'attaque n'est promis ni appliqué, `combat.ts` reste intact.
- **Défense `orbitalSentinel`** : coût 8 000 000 / 6 000 000 / 3 000 000, structure 14 000 000, bouclier 35 000, attaque 120 000, chantier 12. Prérequis : Chantier 12, Nanites 2, Silo 6, Armes 12, Bouclier 10, Blindage 12, Ordinateur 10, Plasma 7, Hyperespace 6, Balistique 5, Propulsion Cinétique 3. Plafond **3 par planète**, tirs rapides sonde/satellite 250, chasseur léger 40, chasseur lourd 25, croiseur 15, cuirassé 8, croiseur de bataille 8, bombardier 5, destructeur 5 ; l'Étoile de la mort n'a **aucun** tir rapide contre elle.
- **Plafond générique** : `DefenseDef.maxPerPlanet` remplace le cas particulier des dômes dans `checkUnit` et `previews.ts` (dômes 1, Sentinelle 3), en comptant unités possédées et file de chantier.
- **Persistance** : sauvegarde **v12** (migration idempotente : deux recherches et la défense initialisées à 0), `CATALOG_VERSION` passe à `ruleset-4`.
- **Hashes** : recalculés après bump de version — 30 j `0f5846bfc6443ea3`, 90 j `fe0a5950f3bbc494`, 365 j `477818b27031c5fe`, scénario 7 j `d67da012821c74a6`.
- **UI** : carte Défenses en fin de liste, badge `LIMITE ORBITALE : X / 3`, quantité bornée par le plafond restant, illustration `defense-orbital-sentinel.webp` (304×228) avec cache `?v=20261203c`.
### D120 — Nouveautés / changelog

- **Source** : `apps/web/src/changelog.ts` liste des entrées `{ version, date, title, sections }` triées du plus récent au plus ancien ; `LATEST_CHANGELOG` sert de référence au popup. Règle : **chaque merge sur `master` ajoute une entrée en tête**, avec sa version `AAAA-MM-JJ`.
- **« Lu » par compte** : clé `changelog_seen` dans les métadonnées du monde (SQLite). `POST /api/changelog/seen` (cookie joueur obligatoire, JSON `{ version }`, format `^\d{4}-\d{2}-\d{2}(\.\d+)?$`, ≤ 40 caractères) écrit la valeur dans le monde du cookie ; `/api/player/enter` et `/api/world` renvoient `changelogSeen`. En local, `hs-changelog-seen` dans `localStorage`.
- **Popup** : affiché au chargement seulement si la version lue diffère de `LATEST_CHANGELOG.version` **et** que le monde existait déjà (`existing: true` / sauvegarde locale chargée). Jamais sur le tutoriel d'un nouveau compte. Modal existante, contenu scrollable, bouton « J'ai lu » qui enregistre puis ferme, sans fermeture automatique.
- **Onglet permanent** : 4e onglet « Nouveautés » de l'aide (`#/help?tab=news`) qui liste toutes les entrées sans modifier le « vu ». Le hint de l'onglet Arbre utilise désormais `graph.nodes.length` (63 entités).

### D121 — Retour de flotte garanti, rapports et récap (lot A)

- **Rapport de mission enrichi** : `MissionReport` gagne `returnedAt` (instant d'atterrissage, null tant que la flotte n'est pas rentrée), `shipsReturned` (vaisseaux réellement rentrés), `lootCredited` (butin effectivement crédité, plafonné au stockage) et `overflowLost` (cargaison restée au sol à l'atterrissage, calculée par le moteur — jamais déduite de `resources`, qui peut être une livraison ou un remboursement). À l'atterrissage, `handleFleetReturn` complète le dernier rapport de la flotte (`fleetId`) et écrit une entrée de journal `raid` « Retour de flotte de X : N vaisseaux, M ressources créditées ».
- **Flotte anéantie** : `startReturn` avec zéro vaisseau ne supprime plus la flotte en silence ; il enregistre un rapport `outcome: 'destroyed'` (« Flotte détruite en g:c:p : aucun vaisseau ne revient »), avec `returnedAt`, `shipsReturned = 0` et le butin perdu. `MissionOutcome` accepte `'destroyed'`, libellé « Détruite ».
- **Invariant** : `fleetInvariantViolations` / `assertFleetInvariants` (`packages/sim/src/invariants.ts`) vérifient qu'aucune flotte avec au moins un vaisseau ne reste sans suite — `outbound` avec événement `fleetArrive`, `returning` avec heure de retour et événement `fleetReturn`, `stationed` avec instant de stationnement. Contrôle en lecture seule, branché dans `verify:long` (`scripts/verify-catchup.ts`) et couvert par `packages/sim/test/fleetReturn.test.ts`.
- **Persistance** : sauvegarde **v13** (migration idempotente : `returnedAt = null`, `shipsReturned = 0`, `lootCredited = 0`, `overflowLost = 0` sur les rapports existants). Les quatre champs de rentrée sont **exclus du hash** : descriptifs, ils n'influencent pas le futur, et `verify:long` reste identique d'un mode de rattrapage à l'autre. Les hashes dorés changent en revanche, uniquement parce qu'un rapport « détruite » est une entrée réelle de plus dans `missionReports` (voir la ligne Hashes).
- **UI** : `MissionRecapGate` (à côté de `ChangelogGate`) affiche une popup agrégée au chargement dès qu'un rapport a `returnedAt` postérieur à `hs-mission-recap-<seed>-<empire>` ; première visite = historique ignoré et ancre posée. Le texte distingue les vraies rentrées des flottes détruites (intro et ligne « Détruite le … · 0 vaisseau rentré », pas de phrase de retour gratuit s'il n'y a aucune rentrée). Boutons « Voir le rapport » (route `reports`, `?tab=missions&report=<id>`, carte `#report-<id>`, réactif au `hashchange` quand on est déjà sur Rapports) et « Fermer ». Jamais pendant le tutoriel. `Reports.tsx` affiche le badge « Rentrée » (jamais sur un rapport détruit, l'issue porte « Détruite ») et la ligne de retour avec le débordement réel.
- **Hashes** : les champs de rentrée sont hors du hash, mais un rapport `destroyed` est une entrée réelle dans `missionReports` : les hashes dorés changent. Recalculés — 30 j `2d2a348ee2bb8c1a`, 90 j `8430de8b99d3588f`, 365 j 10 empires `fcad693064b30024`, scénario 7 j `cd223eafd453cf53`. `verify:long` reste 18/18 identique (quotidien / saut / blocs).
- **Tests** : attaque gagnée (rapport complété, butin crédité, flotte supprimée), attaque perdue (rapport détruite), rappel (rentrée enregistrée), invariant vide après chaque étape.

### D122 — Énergie : consommée / produite, détail par source et satellites

- **Lecture OGame** : la cellule d'entête affiche **consommée / produite** (63 / 159) et la barre mesure la couverture `consommée / produite`, plafonnée à 100 %, avec un repère à 100 %. Tons : < 85 % vert, 85–99 % ambre, ≥ 100 % rouge (déficit inclus). Sous-titre compact dans l'entête (« déficit −96 E/h (39 %) » ou « marge +8 E/h », deux lignes autorisées, jamais tronqué) ; le popover garde la formule complète « déficit −96 E/h · rendement 39 % ». L'entête tient sur une seule rangée à 1440 et 1280 (boost réduit à « ⚡ N », cellules resserrées sous 1400 px). Aucun calcul ne repose plus sur le solde 598 / 606 qui restait vert en déficit.
- **Popover par source** : centrale solaire, satellites solaires, réacteur à fusion, réacteur colonial (80 E/h), total de production, consommation, déficit. Fermeture au clic extérieur et à Échap, focus rendu au bouton. Bouton « Produire N satellites » avec `N = ⌈déficit / satelliteEnergy(maxTemp)⌉`, qui ouvre le Chantier prérempli (`#/shipyard?unit=solarSatellite&count=N`).
- **Mêmes raccourcis** sur la carte d'amélioration en déficit et dans le bandeau de déficit de Bâtiments. Le Satellite solaire passe en tête du groupe « Énergie » du Chantier, avec son rendement à la température de la planète ; il n'occupe **aucun champ** et la file accepte +10 / +100 / Max.
- **Pas de centrale solaire multiple** : le modèle reste niveau de centrale + satellites, comme OGame. `energy.ts` centralise couverture, tons, sous-titre et conversion en satellites, testés dans `apps/web/test/energy.test.ts`.

### D123 — Cellules d'accélération rares et files alignées

- **Compteur** : cellule `⚡ N` dans l'entête, après les Tokens, avec un `title` qui explique l'usage (« retirer 30 min sur un chantier ») et les sources.
- **Bouton d'accélération** : affiché uniquement si `N ≥ 1`, libellé « ⚡ −30 min » ; plus de « ⚡ 0 » cliquable ou grisé.
- **Sources** : cadeau du jour (tirage 10 % existant) et réclamation d'un ordre du jour (`orderGrantsCell`, 10 % déterministe). `boostCell` n'est plus `droppable` (donc absent des expéditions, testé sur 10 000 tirages) et n'est plus une recette de la forge à reliques.
- **Files** : composant unique `QueueActions` (une rangée de 36 px, `flex-wrap: nowrap`, aucun `min-width`) — ⚡ à gauche seulement avec du stock, « Annuler » ghost à droite sur la même largeur, sinon statut non cliquable (« PRÊT DANS 39 MIN »). Utilisé par construction, pré-commande, recherche active, chantier et défense.

### D125 — Diplomatie derrière le Comptoir diplomatique

- **Recherche `artificialDiplomacy`** : « Diplomatie artificielle », laboratoire 10, prérequis Inférence IA 4 et Large Language Model 3, coût 4 M / 4 M / 2 M (facteur ×2 / ×1), durée **fixe de 48 h** quel que soit le laboratoire. Elle débloque le Comptoir diplomatique.
- **Bâtiment `diplomaticOutpost`** : « Comptoir diplomatique », coût 8 M / 6 M / 4 M (facteur ×2 / ×1), 1 champ, durée **fixe de 80 h**, niveau 1 unique. L’empire doit être fondé depuis **au moins 10 jours** ; une nouvelle tentative au niveau 2 est refusée.
- **Porte IA** : `aiGateTimeMs` fixe les durées d’Inférence IA et du Large Language Model de **8 h au niveau 1 à 100 h au niveau 10** (interpolation géométrique), sans diviseur de laboratoire, d’usine robotique ou de nanites.
- **Navigation** : `routeLock('diplomacy')` ne dépend plus d’une première rencontre. La route disparaît du menu tant qu’aucune planète de l’empire ne possède un Comptoir niveau 1, puis revient automatiquement. L’écran verrouillé énumère les trois conditions : empire de 10 jours, recherche Diplomatie artificielle (labo 10), puis Comptoir diplomatique ; le bouton mène à Recherche si la recherche manque, sinon à Bâtiments.
- **Persistance** : sauvegarde **v14** (migration idempotente : `artificialDiplomacy`, `diplomaticOutpost` et `radar` initialisés à 0 sur les anciennes parties). `CATALOG_VERSION` passe à **`ruleset-5`**.
- **Hashes dorés recalculés** : 30 j `8c2382245905f6e8`, 90 j `690e9d3533a7de21`, 365 j 10 empires `a372a6a8e36be2fc`, scénario joueur 7 j `21e4141d11125b89`. `verify:long` reste 18/18.

### D126 — Radar de défense, seule source d’alerte des raids IA

- **Défense `radar`** : « Radar de détection », niveaux **1 à 5** par planète, prérequis Chantier spatial 4 et Espionnage 4, coût 20 k / 20 k / 5 k, structure 2 000, bouclier 200, **attaque 0**. Aucun tir, aucun bonus offensif.
- **Détection** : `detectedRaids(world, empireId)` reprend le filtre des raids entrants (attaquant ≠ empire, mission `attack`, statut `outbound`, cible possédée) puis ne garde que les flottes détectées par le radar de **la planète ciblée** : même galaxie et `|système cible − système d’origine| ≤ niveau du radar`. Un radar sur une autre planète ne voit rien.
- **Conséquence UI** : sans radar sur la planète visée, **aucune ligne d’alerte et aucun bandeau de raid** avant l’impact. Avec un radar suffisant, la ligne « Attaque de X vers Y · impact dans … » et le bandeau réapparaissent. La carte du Chantier affiche la portée du niveau construit.
- **IA** : les empires IA ne construisent pas le Radar ; ses choix de défense restent limités à Lanceur de missiles, Laser léger et Laser lourd.

### D127 — Panneau d’administration & serveur MCP (spec admin-mcp)

- **Portée** : un seul opérateur, pas de comptes ni de rôles ; un secret admin (`ADMIN_PASSWORD`, jamais `GAME_PASSWORD`), une session cookie `ogame_admin`, un journal d’audit avec acteur et IP hachée. La V1 est en lecture (Ops, Mondes, LLM, IA, LiveOps) ; les écritures arrivent phase par phase, chacune testée.
- **Surface** : `ADMIN_ENABLED=0` par défaut. Désactivé, `/api/admin/*` répond 404 et `/admin` ne sert que l’écran « administration désactivée ». Activé, les routes exigent le cookie ou `X-Admin-Token` (comparaison constante, jamais loggé). `noindex`, `Cache-Control: no-store` sur toutes les réponses.
- **Page séparée** : `apps/web/admin.html` + `src/admin/main.tsx`, second point d’entrée Vite. Aucun code admin dans le bundle joueur ; le serveur mappe `/admin` et `/admin/` vers `dist/admin.html`.
- **Multi-mondes** : toute route métier prend `?world=<pseudo>` validé par `normalizePseudo` ; un pseudo inconnu est un 404, jamais une création. La liste lit les fichiers sans ouvrir 50 bases ; l’admin vérifie `manager.has` avant `get` (une ouverture rattrape le temps et peut évincer le cache LRU).
- **Base admin séparée** `data/admin.sqlite` (WAL) : `admin_session`, `admin_audit`, `admin_flags`. Supprimer ou réinitialiser un monde ne déconnecte pas l’admin.
- **Audit** : toute écriture insère une ligne *avant* de répondre (action, monde, payload expurgé des secrets, résultat, acteur, IP hachée). Une écriture sans audit est un bug.
- **Actions admin hors du joueur** : `AdminAction` + `applyAdminAction` dans `packages/sim/src/admin.ts`, jamais acceptées par `/api/command` ni ajoutées à `PlayerCommand`.
- **Prod** : tuning, événements et cadeaux autorisés (audités) ; `grant`, avance de temps et time scale refusés (`403`, sauf `ALLOW_TIME_WARP=true` explicite). MCP **sandbox par défaut** ; le mode live refuse de démarrer si `/api/admin/health` annonce la production.
- **Référence** : `spec-admin-mcp-2026-12-03.md` et `plan-admin-mcp-2026-12-03.md` (8 phases, une PR par phase).
- **Correctifs (2026-12-05, code livré)** :
  - le monde est un segment de chemin `/api/admin/worlds/:slug/…`, pas un paramètre `?world=` (qui ne sert qu’au filtre de `GET audit`) ;
  - la V1 n’est plus en lecture seule : les écritures (tuning, LiveOps, grant, commandes, reset, suppression, sauvegarde) sont livrées et auditées ;
  - les drapeaux valent `1`, pas `true` (`ALLOW_TIME_WARP=1`), et chaque famille a le sien (D133) ;
  - les gardes serveur lisent `NODE_ENV=production` ; seul le MCP live lit `appEnv` (D132).

### D128 — Tuning à chaud : entiers, identité à 100, pas de rétroactif

- **Unité** : `GameTuning` est plat, **entier**, stocké dans `world.tuning` ; `TUNING_SPECS` porte min/max/pas/unité et sert à l’UI. `100` = comportement actuel, à l’identique. Aucun flottant dans `World`, aucun paramètre global de module : la même sauvegarde rejoue le même monde.
- **Champs de la phase 1** : `economyPct` 50–500, `buildSpeedPct` 50–400, `researchSpeedPct` 50–400, `shipyardSpeedPct` 50–400, `fleetSpeedPct` 50–300, `tokenProdPct` 50–300, `aiRaidCooldownPct` 25–300, `aiScoutRatePct` 25–300, `aiRaidCargoPct` 25–300, `directorIncidentCooldownDays` 2–14 (défaut 5, monde solo), `aiBluffTolerancePct` 0–100 (défaut 35, injecté dans le prompt stratégique, sans effet moteur). Les champs de probabilité (calme, embuscade, rareté, récompenses) sont spécifiés pour la phase 2 et ne sont pas branchés ici.
- **Branchement** : production M/C/D (`computePlanetEconomy`), tokens (`llmCore`), durées bâtiment/recherche/unité, temps de vol, cooldown de raid, soute de raid, intervalle d’espionnage, cooldown d’incident du Directeur. Chaque branchement est un `mulFloor` ou un `floorDiv` : à 100, la valeur est bit pour bit celle d’avant.
- **Pas de rétroactif** : un changement s’applique depuis `world.nowMs`. Côté serveur, la mutation fait `tick(wallNow)` → application → `saveNow` → broadcast → audit ; `accruePlanet` a déjà avancé chaque planète jusqu’à cet instant. Aucun recalcul des ressources passées.
- **Persistance** : sauvegarde **v16** (migration idempotente `world.tuning ??= DEFAULT_GAME_TUNING`, sans toucher `lastAccrualMs`, files ni ressources). `hashWorld` inclut `tuning` : les hashes dorés sont re-verrouillés **une seule fois**, et l’identité **numérique** à 100 est prouvée séparément sur 30/90/365 jours (ressources, seq, files), indépendamment des hashes.
- **Hashes dorés re-verrouillés** (valeurs provisoires de la phase 1 ; le verrou définitif est en D131) : 30 j `ec928551641b23dd`, 90 j `29207c7805505ddc`, 365 j 10 empires `1052472a79a68a6e`, scénario joueur 7 j `6ec826da17f5e63e`. `verify:long` reste 18/18. L'identité numérique est prouvée autrement : un même run de 30, 90 et 365 jours, en mode 100 % IA et avec un empire joueur, produit un état complet identique champ pour champ à la v15, à la seule exception de `saveVersion` (15 → 16).
- **Correctif (2026-12-05)** : l’ordre livré côté serveur est `tick` → `applyAdminAction` → `saveNow` → ligne d’audit → réponse HTTP ; la route admin n’émet pas de broadcast WebSocket elle-même.
- **Bâtiments multi-exemplaires** : à 100, les exemplaires (`buildingsExtra`), leur production cumulée et la modernisation à l’arrêt (`modernizeBuilding`) sont inchangés ; aucun branchement de tuning ne touche une commande de bâtiment. La sauvegarde v16 vient **après** la v15 du lot multi-bâtiments, et les décisions D129/D130 restent valables telles quelles.

### D129 — Bâtiments multi-exemplaires

- **Types** : `metalMine`, `crystalMine`, `deuteriumSynthesizer`, `solarPlant`. Les autres bâtiments restent uniques.
- **Modèle** : l'exemplaire 1 reste `planet.buildings[id]` (aucun niveau perdu à la migration) ; les exemplaires 2..N vivent dans `planet.buildingsExtra[id]` (niveaux, 14 entrées au plus). Plafond **15 exemplaires** par type.
- **Coût d'un nouvel exemplaire N** : coût du niveau 1 × `1,25^(N−1)`, ressource par ressource, arrondi au plancher. Un exemplaire neuf arrive au **niveau 1** et produit comme tel.
- **Production et énergie** : somme des exemplaires actifs, mêmes formules qu'aujourd'hui ; les bonus (plasma, foreuses, rationnement énergétique) s'appliquent une fois à la somme. Un monde sans exemplaire supplémentaire produit exactement comme avant.
- **Champs** : un champ par exemplaire supplémentaire, quel que soit son niveau ; une modernisation coûte **0 champ**. La file réserve le champ dès l'enqueue d'une copie. Divergence assumée avec le barème historique (un champ par niveau) : c'est la règle du brief pour que moderniser un exemplaire ne consomme pas le champ d'un autre.
- **Commandes** : `copyBuilding { planetId, buildingId, count }` (1 à 5, plafonnée par la cap, les champs et les ressources) et `modernizeBuilding { planetId, buildingId }`. `enqueueBuilding` reste l'amélioration de l'exemplaire 1, utilisée par l'IA, le tutoriel et les pré-commande.
- **Persistance** : sauvegarde **v15** (`buildingsExtra` vide sur l'existant, validation serveur et client). `hashWorld` inclut `buildingsExtra` ; hashes dorés recalculés une fois (30 j `39b9365d6f058f11`, 90 j `5bc3067835e95594`, 365 j `5568016832ab8bf4`, scénario 7 j `35dd6c144dcfd0c0`). L'identité **numérique** est prouvée séparément sur 30/90/365 jours.

### D130 — Modernisation d'un exemplaire à l'arrêt

- **Cible** : l'exemplaire au **niveau le plus bas** (exemplaire 1 compris) ; coût et durée du niveau suivant, sans multiplicateur de copie.
- **Arrêt** : pendant l'ordre, l'exemplaire ciblé a une production et une consommation d'énergie **nulles** ; les autres exemplaires continuent. L'arrêt commence au début réel de l'ordre (file décalée comprise) et cesse à la fin, quand son niveau augmente de 1.
- **File** : une construction ou modernisation active à la fois par planète, plusieurs ordres peuvent attendre ; l'annulation rembourse l'ordre concerné.
- **Compatibilité** : l'amélioration historique (`enqueueBuilding`, IA, tutoriel, pré-commande) reste une montée de niveau de l'exemplaire 1 sans arrêt de production. Cette distinction préserve l'identité numérique des simulations 100 % IA et des parties existantes ; le joueur qui choisit « Moderniser » accepte l'arrêt. L'UI des bâtiments multi propose « Moderniser » (cible le plus bas) et « Construire +1/+5/MAX ».

### D131 — LiveOps : événements admin et cadeaux (phase 2)

- **Portée** : moteur seulement (`packages/sim`). Aucune route, aucune authentification, aucune interface, aucun serveur MCP : les phases 3 à 8 restent à faire.
- **État** : `World.adminEvents` (20 événements **actifs** au plus, 40 conservés, tableau trié par `startsAtMs` puis id) et `RetentionState.adminGifts` (20 non réclamés au plus, non réclamés d'abord, puis `createdAtMs`). Les ids `evt-<n>` et `gift-<n>` sont alloués par le moteur (jamais par le client) ; pas de `targetEmpireId`, un monde n'a qu'un joueur humain.
- **Événements** : `globalModifier`, `sectorDebris`, `sectorPirateNest`, `sectorConvoy`. Validation : `endsAtMs > startsAtMs`, `startsAtMs >= world.nowMs` (aucun rétroactif), titre ≤ 80, description ≤ 400, `modifierPct` entier 1..500. `cancelEvent` retire l'effet futur sans défaire ce qui est acquis (segments accrus, débris déjà créés).
- **Modificateurs globaux** : `metalBoost`/`crystalBoost`/`deuteriumBoost` multiplient la production des mines après `economyPct` ; `energyBoost` multiplie l'énergie produite avant le rationnement ; `expeditionLootBoost` multiplie le butin de ressources d'expédition ; `buildSpeedBoost` raccourcit les durées de bâtiment par `floor(d × 100 / (100 + pct))`. Les événements actifs d'un même modificateur s'additionnent (borne 5000). Sans événement actif, aucune multiplication n'est appelée : identité stricte.
- **Découpage** : `accruePlanet` coupe l'intervalle à chaque borne d'événement à modificateur et `computePlanetEconomy` lit les modificateurs de l'instant du segment ; le cache d'économie indexe la signature des modificateurs actifs (`modifierSignatureAt`), sinon le second segment réutiliserait le cœur du premier. Le garde-fou anti-boucle passe de 64 à `64 + 2 × événements`.
- **Lecture à instant fixe** : les récompenses calculées automatiquement au changement de jour (`generateOrders`, butin du nid du jour) lisent la production au **début du jour ouvré** (`businessDayStart`), pas à `lastAccrualMs` : sinon le montant dépendrait du découpage des ticks et « 1 saut = N petits sauts » casserait dès qu'un boost est actif.
- **Spawns** : `sectorDebris` ajoute un champ de débris (`flight/debris.ts`) calibré à la création sur 2 h de production de la capitale. `sectorPirateNest` crée un nid calibré (composition dérivée de `planetPowerMilli`, butin de 2 h) attaquable par la commande existante `raidPirateNest` quand aucun nid du jour n'est disponible (graine `deriveRng(seed, 731, n)`), sans nouvelle commande. La matérialisation est faite une seule fois dans `Simulation.settle` et marquée par un booléen `spawned`, pour ne pas dépendre du découpage des ticks.
- **`sectorConvoy` reporté** : aucun modèle de convoi n'existe dans le moteur (seule une chaîne d'événement de rétention) ; `createEvent` refuse ce type avec un motif explicite plutôt que d'inventer une flotte marchande.
- **Cadeaux** : `sendGift` valide et borne le payload (ressources 0..1e9 unités par ressource, `hoursOfProduction` 1..168, tokens ≤ 1e6, ≤ 20 lignes d'objets, `count` ≤ 1000, reliques ≤ 1000, fragments ≤ 10 000) et ne crédite rien à la création. `claimAdminGift { giftId }` est la **seule** addition à `PlayerCommand` : accrue la capitale, crédite via `grantReward`/`grantItem` (plafonds de stockage respectés), convertit `hoursOfProduction` avec la production **tunée** de la capitale, marque `claimedAtMs`, écrit la chronique ; un second appel ne crédite rien. Pas d'expiration : un cadeau reste réclamable jusqu'à ouverture (aucun champ de date limite dans la spec).
- **Tuning de phase 2 non branché** : `calmDayProbPct` 12, `expeditionAmbushPct` 13, `rareDropChancePct` 10, `dailyRewardMultPct` 100 entrent dans `GameTuning` et `TUNING_SPECS` (donc dans l'UI et la validation) avec un `TODO` explicite, mais **aucun code ne les lit** : ils redistribuent les tirages et demandent leur propre passe `verify:long`/`verify:combat`.
- **Persistance** : sauvegarde **v17**. Migration idempotente : `world.tuning = clampTuning(world.tuning ?? {}, DEFAULT_GAME_TUNING)` (les 4 champs de phase 2 prennent leur défaut, les clés inconnues sont ignorées), `world.adminEvents ??= []`, `retention.adminGifts ??= []` ; ni `lastAccrualMs`, ni files, ni ressources ne changent. `validateWorldV9` exige `adminEvents` et `adminGifts`. Migration testée sur une copie de la sauvegarde de staging v16 (10 planètes, seq 31) : v17, un seul avertissement, rechargement identique sans re-migration, hash stable `44cf4c74602646b8`.
- **Hashes dorés — verrou définitif** (à cause de `saveVersion`, de `tuning`, de `adminEvents` et de `adminGifts` dans le hash) : 30 j `7a5eea094c311a75`, 90 j `5eba4458aad0a9ec`, 365 j 10 empires `ceb9552056182c64`, scénario joueur 7 j `79c96428e474125c`. `verify:long` reste 18/18, `verify:combat` 10 000 batailles OK. Les valeurs de D128 (phase 1) restent comme historique : ce sont les valeurs provisoires.
- **Identité numérique à défauts** : sans événement ni cadeau, un run de 30, 90 et 365 jours, en mode 100 % IA et avec empire joueur, en avance quotidienne et en saut unique, produit un état **identique champ pour champ** à la v16 (seuls `saveVersion`, `tuning` complété et les deux tableaux vides diffèrent). Douze cas comparés, tous identiques.

### D132 — Serveur MCP (sandbox et live)

- **Transport** : `apps/mcp`, stdio uniquement ; stdout réservé au protocole, journaux sur stderr. `MCP_MODE=sandbox` par défaut.
- **Sandbox** : monde en RAM (`createWorld` + `Simulation`), aucun fichier, port ni réseau ; checkpoints en mémoire (10 au plus) ; 12 outils (`sim_*`, `game_*`, `admin_*`), validés par zod.
- **Live** : les mêmes outils appellent l’API admin HTTP avec `X-Admin-Token` (acteur `token` dans l’audit), sans cookie ; `sim_checkpoint` et `sim_auto_play` y sont refusés. Exige `MCP_SERVER_URL`, `MCP_ADMIN_TOKEN`, `MCP_WORLD` et `MCP_LIVE_CONFIRM=1`.
- **Garde de démarrage** : `GET /api/admin/health` d’abord ; `appEnv=production` ou `appEnv` absent → refus et sortie 1, avant même de lister les mondes ; puis `MCP_WORLD` doit exister. La garde lit `appEnv`, pas `NODE_ENV` : un staging Docker a `NODE_ENV=production` et `APP_ENV=staging`.
- **Erreurs** : JSON court `{ ok: false, error }`, sans pile ; le jeton est masqué de tout message relayé. Les refus serveur (403) sont relayés tels quels.

### D133 — Durcissement admin

- **Deux axes distincts** : les gardes serveur lisent `NODE_ENV=production` (production et staging Docker) ; `appEnv` (`APP_ENV`) n’est qu’une étiquette côté serveur, mais il est la garde du MCP live (refus de `appEnv=production`).
- **Drapeaux par famille**, tous à `0` par défaut et lus comme `=== '1'` : `ALLOW_TIME_WARP` (avance, time scale, `ai/trigger`), `ALLOW_DEV_GRANT` (`grant`), `ALLOW_WORLD_DELETE` (reset, suppression), `ALLOW_ADMIN_COMMANDS` (`command`, `command/batch`). Recommandé en staging : `ALLOW_TIME_WARP=1` seul.
- **Refusé en production** sans drapeau : tout ce qui précède (`403 FORBIDDEN_IN_PRODUCTION`). Toujours refusé : supprimer le monde par défaut (`403 FORBIDDEN`). Toujours permis : lectures, sauvegarde, tuning, événements, cadeaux, interrupteur LLM.
- **Audit systématique** : toute écriture, y compris login, refus, erreur et téléchargement de sauvegarde, écrit sa ligne avant la réponse ; payload expurgé (`redact`), IP hachée. Sessions et audit vivent dans `data/admin.sqlite` et survivent à un redémarrage (testé).
- **Aucun secret exposé** : ni mot de passe, ni jeton, ni cookie, ni hash de session dans l’audit ou les réponses. Défaut corrigé à cette étape : `GET /api/admin/sessions` renvoyait `tokenHash` (clé de session admin) et `key` (clé de session joueur) ; ils sont retirés de la réponse, l’UI ne les lisait pas.
- **Surface** : cookie `HttpOnly; SameSite=Strict; Path=/` (+ `Secure` si `secureCookie`) ; `no-store` et `noindex` sur toute réponse `/api/admin/*`, 401 et 404 comprises ; écritures limitées à `application/json` (415) et aux origines autorisées (403), le jeton sans cookie restant accepté ; téléchargement de sauvegarde par liste blanche des fichiers listés ; rate limit de login (5 échecs / 15 min par IP) appliqué avant toute vérification du mot de passe ; `ADMIN_ENABLED` absent = 404 partout et aucun `admin.sqlite` créé.
- **Preuves** : `apps/server/test/admin-security.test.ts`, `pnpm verify:admin:load` (50 req/s, p95, RSS, `-wal` ouverts), `pnpm verify:admin:restore` (sauvegarde API → `integrity_check` → réouverture, `seq`/`hash` identiques).

### D134 — Monde vivant : événements physiques à choix, narration LLM et carte

- **Dix types** : `wreck`, `meteorShower`, `pirateNest`, `solarStorm`, `warpRift`, `confederationRaid`, `warSalvage`, `refugees`, `convoy`, `distressCall`. Tirage par graine sur `deriveRng(seed, flux, seq)`, cadence 6–12 h puis 2–5 jours à partir du jour 2, un seul événement en attente, expiration 24 h (l'option par défaut s'applique), historique de 20.
- **Effet local, jamais de crédit à la capitale** : chaque événement porte un `site` ; épave et météores déposent des débris au site ; tempête solaire détruit réellement des vaisseaux au sol (et parfois un niveau de bâtiment, exemplaires et files respectés) avec débris sur place ; anomalie warp endommage une flotte en vol (cargaison partagée entre débris et perte, flotte anéantie retirée avec son `fleetArrive`) ; confédération lance une **vraie** `launchFleet` contre la planète la plus faible, combat et rapport réels ; `warSalvage` **pointe** le champ de débris d'un combat récent sans en ajouter, et le site survit à l'expiration de l'événement. Le choix du joueur ouvre ou révèle le site ; le butin se récupère avec la mission Recycler existante.
- **Commande idempotente** : `resolveWorldEvent { eventId, optionId }`, validée côté protocole, refusée si l'événement est déjà résolu ; `applyOption` lève avant toute mutation si le coût n'est pas couvert.
- **Narration LLM** : job `world_event_text`, faits réels seulement (site, pertes, débris estimés, options chiffrées), schéma JSON strict, repli gabarit, un appel par événement, exposé dans `snapshot().llm.worldEvents`. Sans clé ou budget, le jeu reste complet.
- **UI** : `WorldEventCard` au Centre de contrôle (site G:S:P, pertes réelles, débris estimés, compte à rebours, options chiffrées **avant** le choix, boutons « Cibler » / « Envoyer un recycleur ») ; la Galaxie liste les sites connus (débris, tempête, nid) avec âge et contenu estimé.
- **Persistance** : sauvegarde **v18**, migration 17→18 idempotente (`worldEvents`, `nextWorldEventSeq`, `nextEventSeq` de file recalculé) ; `hashWorld` inclut `worldEvents`.
- **Correctif de déterminisme (2026-12-05)** : la tempête de débris de rétention poussait un champ **seulement si aucun n'existait** à la coordonnée, donc selon que le règlement du jour tombait avant ou après une épave, le dépôt apparaissait ou disparaissait (90 j : `299/162` d'écart à `(1,3,8)`). Le dépôt passe par `addDebris` : deux tempêtes s'additionnent et l'ordre des règlements ne change plus rien. Test de non-régression dans `retention.test.ts`, `session.test.ts` « rattrapage hors ligne » repasse à 30/90/365 j.
- **Hashes dorés re-verrouillés** (sauvegarde v18 et `worldEvents` dans le hash, méthode : `createSimulation({ seed: 42, empires: 10, days })`, 100 % IA, avance quotidienne = saut unique) : 30 j `fe054083f58328ff`, 90 j `a69567064b8de32a`, 365 j 10 empires `00f7647c0353a250` ; scénario joueur 7 j `c5522881f0d355e5`. `verify:long` 18/18, `pnpm verify` 850/850. Les valeurs de D131 décrivaient la v17 : elles restent comme historique.

### D135 — Tuning branché : journée calme, embuscade, butin rare et cadeau quotidien

- **Portée** : les quatre clés que D131 décrivait comme « non branchées » sont désormais lues par le moteur. `GameTuning`, `TUNING_SPECS` et `clampTuning` sont inchangés ; aucune migration, aucun champ de sauvegarde nouveau.
- **`calmDayProbPct` (12, 0–60)** : `generateEvent` tire `nextInt(rng, 100)` sur `deriveRng(world.seed, 720, day)` ; `quiet` si `roll < pct`, sinon tirage pondéré des cinq types actifs via `weightedIndex` (convoi 2, réfugiés 1, tempête de débris 1, percée 1, nid pirate 2). `forceKind` court-circuite encore le tirage. Au défaut, la journée calme passe de 12,5 % (1/8) à 12 %.
- **`expeditionAmbushPct` (13, 0–40)** : `expeditionKind(roll, structure, pct = 13)` réserve exactement `pct` % à l'embuscade et répartit les `100 − pct` restants au prorata des poids 34/22/14/10/7/1 (plus grands restes, somme exacte 100). Au défaut : ressources 33, vaisseaux 22, objet 14, embuscade 13, retard 10, vide 7, trou noir 1. La protection trou noir sous 50 000 de structure est inchangée.
- **`rareDropChancePct` (10, 5–50)** : `pct` est la chance d'un butin épique ou légendaire ; légendaire = `max(1, round(pct/10))`, épique = `pct − légendaire`, commun = `min(60, 100 − pct)`, rare = le reste. À 10 : 60/30/9/1, identique au bit près. À 50 (borne haute) : 50/0/45/5 — le commun rétrécit, sinon 60 + 50 dépasserait 100 ; écart assumé, la borne 50 est conservée.
- **`dailyRewardMultPct` (100, 50–300)** : multiplie métal/cristal/deutérium du cadeau quotidien par `pct/100`, arrondi plancher, plancher d'amorçage compris. Fragments, objets et jalons de série inchangés ; identité exacte à 100.
- **UI** : `LiveOpsTab` n'affiche plus le badge « non branché » ; les 15 curseurs sont actifs et envoyés.
- **Faits mesurés sur une copie de la sauvegarde staging v18** : chargement sans migration (0 avertissement, `saveVersion` 18) ; tuning 30 % / 40 % appliqué par l'API admin, persisté ; la séquence d'événements du serveur correspond au moteur à 30 % et diffère de celle à 12 % sur 3 jours (11, 16 et 24) ; sur 4 000 flottes seedées, 533 embuscades à 13 % et 1 610 à 40 %.
- **Hashes dorés** : 30 j `fe054083f58328ff`, 90 j `a69567064b8de32a`, 365 j 10 empires `00f7647c0353a250` **inchangés** — les runs 100 % IA ne génèrent ni événement de rétention (aucun empire humain) ni expédition (aucune IA ne lance cette mission), donc les deux tirages modifiés n'y sont pas exercés. Le scénario joueur 7 j passe de `c5522881f0d355e5` à `231bc90066a32d7c` (un événement de rétention est tiré chaque jour). `verify:long` 18/18, `verify:combat` 10 000 batailles OK, `pnpm verify` 866/866, serveur 133/133, build vert.
- **D131** : sa mention « tuning de phase 2 non branché » est périmée ; les quatre clés sont branchées depuis cette décision.


### D136 — B9 : élimination après 7 jours sans vaisseau, planètes libérées

- **Déclencheur** : contrôle quotidien à 04:00 (événement `eliminationCheck`). Un empire vivant sans aucun vaisseau au sol ni en vol reçoit `fleetlessSince` au premier contrôle et un avertissement au journal. Le compteur repart à zéro dès qu'un vaisseau apparaît. À `fleetlessSince + 7 jours`, l'empire est éliminé. Aucune mécanique de perte de planète n'est ajoutée : le déclencheur réel est « 0 flotte ».
- **Planètes** : bâtiments, défenses, files, pré-commandes, ressources, restes d'accumulation et modules remis à zéro ; lunes retirées ; la planète porte `ruined = true`, garde son profil et devient colonisable. Une colonisation réutilise la même planète (même id, `ruined` repassé à `false`), au lieu d'en créer une seconde.
- **Empire** : `alive = false`, `eliminatedAtMs`, `defeatPlanets`, ordre et file de recherche vidés, Tokens à zéro. Les autres empires perdent son intel et sa mémoire ; la diplomatie, les classements de puissance, les cibles IA et l'espionnage l'ignorent. Il reste dans `world.empires` et dans l'historique (`journal`, `milestones`) comme « disparu ».
- **Joueur** : bandeau d'avertissement avec le temps restant ; après élimination, `DefeatScreen` (jour, puissance finale, cause, planètes perdues, date) avec export de sauvegarde et « Recommencer ». Toute commande de jeu renvoie `ELIMINATED` ; `selectPlanet` reste local. Le monde continue pour les IA.
- **Robustesse** : `eliminationCheck` est replacé au prochain 04:00 à la construction d'une `Simulation` si son heure est passée (monde créé à 0 puis chargé à l'heure réelle). La rétention du joueur est réglée jusqu'à l'instant d'élimination avant `alive = false`, et la puissance du joueur est rafraîchie à chaque événement pour que rattrapage quotidien et saut unique restent identiques. `chronicleAt` est exclu du hash, comme la chronique.
- **Persistance** : sauvegarde **v19**, migration 18→19 idempotente : champs optionnels absents, contrôle quotidien planifié une seule fois, aucune planète modifiée sur une vieille partie.
- **Preuves** : `elimination.test.ts` (avertissement, élimination à 7 j, non-déclenchement avec un vaisseau au sol/en vol, colonisation de la planète libérée, cible IA retirée, migration, hash de `alive`/`ruined`) ; `pnpm test` 101 fichiers / 903 tests ; `pnpm verify:long` 18/18 ; hashes 30 j `ee6d659e0e6a16ea`, 90 j `b23963c3f897f30f`, 365 j 10 empires `0ce778a9d7a7829d`, scénario joueur 7 j `939fe5e18211b81d`.

### D137 — RGPD : bandeau, export de compte et suppression totale

- **Bandeau** : affiché une fois par navigateur via `localStorage` (`hs-privacy-ack`), en bas, non bloquant, sans cookie supplémentaire. Texte factuel : cookies strictement nécessaires (`ogame_player`, et `ogame_session` seulement pour l'admin), aucun traceur publicitaire/analytique, aucune ressource tierce. « J'ai compris » acquitte ; « En savoir plus » ouvre l'onglet confidentialité de l'aide. Absent de l'admin et de l'écran de défaite.
- **Export complet** : `GET /api/account/export`, cookie joueur obligatoire. Un seul JSON : `player`, `exportedAtWallMs`, `save` (même enveloppe que `/api/export`), `commands` (toutes les commandes connues), `llm.messages` (tous les messages du monde, vides si LLM éteint) et `llm.usage`. `/api/export` reste inchangé pour les sauvegardes.
- **Suppression** : `POST /api/account/delete`, cookie joueur, rate limit des commandes, `confirm` exactement `SUPPRIMER` sinon `400 CONFIRM_REQUIRED`. Ferme les WebSockets du joueur, supprime sa base SQLite (monde, commandes et tables LLM), efface le cookie joueur et le stockage local `hs-*` côté client. Le pseudo par défaut n'est pas supprimable (`403 DEFAULT_WORLD`) : le cookie n'est pas une preuve d'identité et ce monde est la base historique ; son effacement RGPD passe par l'exploitation. Les autres joueurs, les sessions admin et les fichiers de sauvegarde d'exploitation ne sont pas touchés.
- **Réglages** : zone « Données et confidentialité » avec « Exporter toutes mes données (JSON) », distinct de « Exporter la sauvegarde (JSON) », et « Supprimer mon compte » avec dialogue irréversible, export préalable proposé et saisie de `SUPPRIMER`.
- **Aide** : onglet « Données et confidentialité » détaillant cookies, données, finalité, conservation jusqu'à suppression, export, suppression, absence de traceur et contact (administrateur du serveur). Aucune durée légale, DPO ou hébergeur inventés.
- **Persistance** : inchangée, `saveVersion` 19 ; aucun cookie ni table nouvelle. Aucun analytics.
- **Preuves** : `apps/server/test/account.test.ts` (export, confirmation obligatoire, suppression du monde A, monde B intact et encore jouable, ré-entrée neuve, refus sans cookie) ; `apps/web/test/privacy.test.tsx` (bandeau une fois, lien aide).

### D138 — Flotte : modèles rapides, brouillon et suivi groupé

- **Modèles rapides** : cinq compositions (sonde, raid léger, transport max, expédition standard, recyclage) appliquées en un clic ; la cible se choisit ensuite.
- **Emplacements sauvegardés** : trois modèles locaux (`localStorage`, par graine et empire) reprenant mission, vaisseaux, vitesse et cargaison ; aucune règle de jeu, aucune cible.
- **Brouillon de composition** : `sessionStorage` conserve mission, cible, vaisseaux, vitesse et cargaison quand on passe par la Galaxie ; une cible `?target=` reste prioritaire. Le brouillon est effacé après un envoi réussi.
- **Suivi** : les flottes sont groupées Sortantes / Entrantes-Raids / Retours / Stationnées, avec progression, ETA et Rappeler.
- Aucun changement de simulation, serveur ou schéma de sauvegarde.

