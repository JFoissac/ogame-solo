# Rapport phase 11 — finition et QA (release candidate)

Date : 2026-11-30. Dépôt : `/opt/dev/ogame-solo`, branche `master`.
Base de départ : `b41ea63` (revue S10 terminée et déployée).
Production : `https://ogame.169-58-117-253.sslip.io`, conteneur
`ogame-solo-game-1`, dépôt `/opt/apps/ogame-solo`.

Ce run couvre la phase 11 uniquement. La phase 12 (ops, monitoring,
multi-utilisateur) n'est pas commencée.

## 0. Protection de la partie de Donwar

Avant chaque déploiement, `/api/world` a été relu : `started=true`, `seq=36`,
`seed=42`, `humanEmpireId=0`, 10 empires, 10 planètes, `nextEntityId=11`,
`nextCombatId=1`, `saveVersion=7`, aucun champ `llm`. Aucune remise à zéro,
aucune commande de jeu, aucune écriture directe sur `data/world.sqlite` n'a eu
lieu. Les tests E2E, les mesures et le soak ont tourné localement sur des
parties neuves ; la production n'a reçu que des lectures `/api/*` et le
déploiement documenté. Après déploiement, la rétention reste sans rétroactif :
`day=1`, `lastClaimedDay=null`, `totalClaims=0`, `seals=0`.

## 1. Livré par lot

### Lot A — audio, effets et transitions

- `apps/web/src/audio.ts` : cinq sons WebAudio synthétisés (`build`,
  `research`, `combat`, `reward`, `error`), aucun fichier, aucune requête
  réseau, aucune licence externe.
- Aucun `AudioContext` avant un geste utilisateur ; `pointerdown` ou `keydown`
  déverrouille une seule fois. `visibilitychange` suspend l'onglet caché et
  reprend au retour.
- Coupure et volume persistés (`hs-sound-muted`, `hs-sound-volume`) et exposés
  dans « Affichage » des Réglages, sans nouveau menu.
- `AudioBridge` joue les fins de construction/recherche, les nouveaux combats
  et les récompenses ; le toast d'erreur joue le son d'erreur. Le premier rendu
  ne joue rien.
- La secousse du toast est neutralisée par `prefers-reduced-motion` et par le
  réglage « Réduire les animations ».
- Tests : `audio.test.ts` (5), `audio.spec.ts` (aucun contexte avant geste,
  déverrouillage, coupure persistée après rechargement, aucun réseau audio).

### Lot B — accessibilité complète

- Lien d'évitement réparé : il focalise `main` sans changer la route (l'ancien
  `#main` aurait renvoyé vers le Tableau de bord).
- Piège de focus dans les dialogues, restitution du focus au déclencheur,
  `Échap` ferme. `Tab` reste dans la fenêtre d'aide (E2E 20 tabulations).
- Raccourcis `1`–`9`, `0`, `s`, `?` ignorés dans les champs, les zones
  éditables, avec modificateur, et derrière un dialogue.
- Tableaux avec `scope="col"` ; onglets avec navigation `←/→/Home/End` et
  `tabIndex` mobile.
- Minuteries non annoncées chaque seconde : une région `aria-live="polite"`
  annonce les fins de construction/recherche, les nouveaux combats et les
  récompenses.
- États vides et verrouillés annoncés (`role="status"`), actions explicites.
- Tokens vérifiés : `pnpm verify:contrast` (module `contrast.ts` + test).
  L'ancien `opacity: 0.4` des boutons désactivés tombait sous 4,5:1 ; il est
  remplacé par un texte `--muted` contrasté et une bordure pointillée. Un bloc
  `prefers-contrast: more` renforce gris et lignes.
- Tests : `keyboard.spec.ts` (lien d'évitement, dialogue, cinq parcours
  critiques au clavier), `help-empty.spec.ts`, `contrast.test.ts` (3).

### Lot C — performance, mémoire, chargement

- `pnpm verify:perf` : build de production local, cache froid, réseau DevTools
  4G (1,6 Mbps descendant / 750 kbps montant, 150 ms RTT), CPU ×4, assets
  servis gzip comme Caddy. Mesure jusqu'à l'écran jouable.
- `pnpm verify:memory` : session de 30 minutes, navigation répétée, carte 3D et
  visionneuse de combat, GC forcé, seuil de croissance 64 Mo.
- `pnpm verify:soak` : 7 jours simulés côté serveur avec joueur scripté,
  redémarrage au milieu, vérification d'idempotence et de double récompense.
- `pnpm verify:soak:realtime` : 2 h temps réel en local, surveillance mémoire,
  erreurs et promesses rejetées.
- Aucun chunk 3D au démarrage : `GalaxyMap3D`, `CombatScene` et `three.module`
  restent chargés à la demande.
- Tests de libération : `map3d-dispose.test.ts`, `combat3d-dispose.test.ts`,
  plus 176 montages carte 3D pendant la session mémoire sans croissance.

### Lot D — onboarding, aide et états vides

- Aide et glossaire accessibles depuis tous les écrans ; ajout du terme
  « Verrouillage ». Énergie, champs, file, carburant et verrouillage sont
  couverts.
- Chaque état vide principal propose une action : Flotte → Chantier,
  Rapports → Flotte, Lune → Rapports, Galaxie → réinitialiser les filtres,
  Diplomatie → Flotte, missions/combats → composer une flotte.
- Les quatre menus d'une partie neuve restent seuls au départ (vérifié).
- Mobile : rituel réclamable et rapports sans débordement à 390 px.
- Tests : `help-empty.spec.ts` (3) et `onboarding.spec.ts` existants.

### Lot E — QA, soak et release candidate

- E2E des cinq parcours critiques au clavier : construction, recherche,
  flotte, rituel, rapports.
- Les cinq points UX-3 restent couverts : minuteur réel et niveau seulement à
  la fin, compteurs sans rechargement, un seul bouton animé, quatre menus au
  départ, déverrouillage progressif.
- Soak accéléré et soak temps réel décrits ci-dessous.
- Playtest externe préparé mais **non réalisé** (voir
  `docs/PLAYTEST-PHASE-11.md`).
- F8 et F9 corrigés ; F7 reste hors périmètre et documenté.

## 2. Portes et chiffres mesurés

| Commande | Résultat |
|---|---|
| `pnpm verify` | **414 tests / 52 fichiers**, vert |
| `pnpm test:server` | **53 tests / 9 fichiers**, vert |
| `pnpm test:e2e` | **27 passés, 2 ignorés** |
| `pnpm test:e2e:server` | **3/3** |
| `pnpm verify:long` | **18/18**, hash IA `7717831ebda8a062` inchangé |
| `pnpm verify:decade` | **PASS**, `c5aca3045e01e438` / `33be47bd9d736a41` |
| `pnpm verify:combat` | **10 000 OK**, 0 tronqué |
| `pnpm verify:moons` | **PASS**, `5fbf95752c47b079` |
| `pnpm verify:contrast` | **PASS**, toutes les paires ≥ 4,5:1 |
| `pnpm build` | vert ; entrée **478,29 Ko minifiée / 142,06 Ko gzip** |

Le hash doré IA de référence reste `7717831ebda8a062` (365 j, 10 empires).
Les hashes décennie/lunes restent ceux de la revue S10.

### 2.1 Chargement initial (reproductible)

Méthode : `pnpm verify:perf` construit le client de production puis le sert en
local avec gzip, cache désactivé, réseau et CPU bridés comme ci-dessus. La
mesure s'arrête quand le Tableau de bord est visible après la fondation d'un
empire. La production publique exige un mot de passe et une action de jeu ;
elle n'est donc pas utilisée pour cette mesure (et n'a reçu aucune action).

```text
Entrée index-*.js: 478298 octets, gzip -9 140495 octets (budget 165000)
Accueil visible: 2296 ms
Écran jouable: 3366 ms (budget 5000 ms)
Requêtes initiales: 13
Chunks 3D chargés au démarrage: aucun
Erreurs console/réseau: aucune
Warnings console: aucun
PASS: chargement sous 5 s, entrée dans le budget, aucune erreur, 3D paresseuse.
```

Ces chiffres dépendent du VPS, du navigateur headless et du profil réseau ; ils
ne sont pas une garantie sur un mobile bas de gamme. Le seuil et le profil sont
l'hypothèse D98 / Q64.

### 2.2 Mémoire — 30 minutes

```text
Échantillons: 174
Mémoire médiane début: 9.0 Mo
Mémoire médiane fin: 9.8 Mo
Croissance: 0.8 Mo (budget 64 Mo)
Géométries carte 3D: 7..7 (176 montages)
Problèmes console/réseau: aucun
Warnings console (hors pilote GL headless): aucun
PASS: pas de croissance monotone au-delà du budget, aucune erreur console.
```

Les 4 avertissements `GL Driver Message / GPU stall` viennent du pilote OpenGL
headless, pas de l'application ; ils sont comptés séparément.

### 2.3 Soak accéléré — 7 jours simulés

```text
Refus: aucun
Commandes acceptées: 7, refusées: 0
Redémarrage au jour 4: hash c344124790fa8f9b → c344124790fa8f9b, seq 5
Idempotence du rejeu: OK
totalClaims=2, réclamations acceptées=2
Hash final: e251b16f311a572b, seq=8, jour=7.00
Corruption détectée: aucune
Flotte lancée: oui ; flottes restantes: aucune
PASS: 7 jours simulés, redémarrage propre, aucune double récompense, état sain.
```

Il s'agit de **7 jours simulés**, pas de 7 jours réels. Le joueur scripté
recherche, construit un chasseur, lance une flotte, revient après trois jours
d'absence, réclame cadeau et pack, et le serveur redémarre au jour 4 avec un
hash et une séquence identiques.

### 2.4 Soak temps réel — 2 heures

```text
Cycles: 120, échantillons: 120
Mémoire médiane début: 7.4 Mo
Mémoire médiane fin: 8.1 Mo
Croissance: 0.7 Mo (budget 64 Mo)
Problèmes console/réseau: aucun
Warnings applicatifs: aucun
Warnings pilote GL headless ignorés: 4
PASS: soak temps réel 2 h sans erreur ni croissance anormale.
```

Deux heures réelles, navigation toutes les 60 s, carte 3D et visionneuse de
combat toutes les dix minutes. Aucun jeu n'a été lancé sur la production.

## 3. Findings

- **F8 corrigé** : `totalResourcesClaimed` comptait la récompense demandée avant
  plafonnement. Il compte désormais le delta réellement crédité ; test
  `F8 — totalResourcesClaimed après plafonnement`.
- **F9 corrigé** : les ordres qui progressent à la fin ou à l'arrivée sont
  renommés (« Terminer une recherche », « Obtenir un rapport de mission »,
  « Ramener une expédition ») sans changer la condition ni la récompense ;
  test `F9 — libellés`.
- **F7 reste hors périmètre** : les sources d'objets expédition/épave de
  DATA-ITEMS §6.1 ne sont pas branchées. Aucune règle de combat ajoutée.
- **Observation transitoire** : pendant le premier `pnpm verify` lancé en
  parallèle du soak mémoire de 30 min, le test serveur « rattrape 30 jours en
  moins de 2 s » a mesuré 2,39 s et échoué. Relancé sans cette charge, il passe
  (53/53) et la porte complète repasse à 414/52. C'est une contention CPU du
  VPS, pas une régression fonctionnelle ; le seuil n'a pas été modifié.
- **Warning de build connu** : Vite signale `three.module` > 500 Ko. Ce chunk
  est paresseux (vérifié au démarrage) et n'est pas chargé sur l'écran jouable.
  Aucun warning console en production.
- **E2E serveur** : Vite journalise des `ECONNRESET` de proxy WebSocket à
  l'arrêt du serveur de test ; les 3 tests passent, ce n'est pas une erreur de
  l'application.

## 4. Release candidate

- **Version** : `0.1.0-rc.1` (identifiant technique existant `0.1.0`).
- **Périmètre** : phases 1 à 11, sans paiement, sans LLM payant, sans
  multi-utilisateur, sans phase 12.
- **Notes de version** : audio synthétisé et réglable ; clavier, contrastes et
  annonces accessibles ; chargement mesuré sous 5 s sur le profil documenté ;
  aide et états vides actionnables ; F8/F9 corrigés ; scripts de perf, mémoire
  et soak reproductibles.
- **Sauvegarde** : à froid, conteneur arrêté, `data/world.sqlite` copié en
  `data/world.sqlite.bak-<horodatage>` avec `sha256` vérifié. Sauvegardes S10
  conservées. La restauration se fait conteneur arrêté, en remplaçant
  `data/world.sqlite` par la sauvegarde, puis `docker compose up -d` et
  vérification `/api/health` + `/api/world`.
- **Retour arrière** : `docker compose down`, restaurer la sauvegarde froide,
  remettre l'image/le commit précédent, `docker compose up -d`, vérifier
  `seq`, `hash`, `started` et le jour. Ne pas rejouer de commande avant
  resynchronisation du client.
- **État de production après déploiement** (30/11/2026 15:42) : conteneur
  healthy, `/` 200, `/api/world` 200, favicon 200 `image/x-icon`,
  `started=true`, `seq=36`, `seed=42`, `humanEmpireId=0`, 10 empires,
  10 planètes, `nextEntityId=11`, `nextCombatId=1`, `saveVersion=7`, aucun
  champ `llm`, rétention sans rétroactif (`day=1`, `lastClaimedDay=null`,
  `totalClaims=0`, `seals=0`). JS servi : `assets/index-DqpDGykk.js`,
  **380 910 octets**, sha256
  `7bf234fd5688a7b2536e9de4ccdcad0be4cd582c6324167ef9910666281e9404`,
  identique au fichier du conteneur.
- **Sauvegardes froides de la phase 11** :
  `.bak-20261130-122049` (lot A), `.bak-20261130-123933` (lot B),
  `.bak-20261130-135143` (lots C/D + F8/F9),
  `.bak-20261130-154252` (release candidate) et
  `.bak-20261130-154804` (déploiement de clôture), toutes avec `sha256`
  vérifié à l'arrêt. Les sauvegardes S10 restent présentes.

## 5. Limites et reste à faire

- **Playtest externe non réalisé** : checklist et recueil dans
  `docs/PLAYTEST-PHASE-11.md`. C'est le principal reste de la phase 11.
- Le temps humain du rituel (< 90 s) reste un objectif d'interface ; il n'est
  pas chronométré automatiquement.
- Les mesures de perf/mémoire dépendent de la machine ; elles sont
  reproductibles par script, pas universelles.
- F7 (sources d'objets expédition/épave) reste documenté hors périmètre.
- Les effets des objets hors sceau/fragment/balise restent non implémentés
  (D91), sans changement en phase 11.
- Aucun appel LLM réel ou payant, aucun paiement, aucun multi-utilisateur.
- Le soak accéléré ne remplace pas un soak réel de 7 jours ; le soak temps réel
  demandé est de 2 h.

## 6. Décisions et questions ajoutées

- D96 (audio synthétisé), D97 (effets et reduced-motion), D98 (mesure de
  performance), D99 (budget mémoire et soak), D100 (contraste), D101 (états
  vides et aide), D102 (F8/F9).
- Q63 (volume et durée des sons), Q64 (profil de performance), Q65 (budget
  mémoire et durée de soak), Q66 (mode contraste élevé), Q67 (playtest externe).
  Toutes les valeurs non fournies restent des hypothèses nommées.
