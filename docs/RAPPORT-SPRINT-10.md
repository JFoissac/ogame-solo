# Rapport Sprint 10 — Contenu et rétention

Date : 30/11/2026. Base : `d71ffd6`. Code livré : `1249759`, `e052f71`,
`1294132`, `52e7f18` (HEAD de travail `2bca8bf`, docs seules). Correctif de la
revue indépendante : `40f5493` ; détail dans `docs/REVIEW-SPRINT-10.md`.
Production : `https://ogame.169-58-117-253.sslip.io`, conteneur
`ogame-solo-game-1`.

## 1. Livré

### Lot A — socle persistant

- `World.retention` additif, `saveVersion = 7`, migration pure v2→v7 et
  validation stricte v7.
- Jour métier défini sur l'horloge de jeu, frontière à **04:00** (D84). Aucun
  `Date.now()` dans la simulation ; les tests injectent l'instant.
- Idempotence par état de jour (`lastClaimedDay`, `ordersDay`, `packs`) et par
  `commandId` serveur. Un rejeu ou un second onglet ne double jamais une
  récompense.
- Migration sur une copie de la base de production : `stateIdentical: true`,
  `saveVersion 6 → 7`, `seq 36`, aucun cadeau ni pack rétroactif.

### Lot B — rituel quotidien

- Cadeau : 30 min de production de la capitale, 1 fragment garanti, 10 %
  d'objet complet, plafonné au stockage.
- Série : paliers 3/7/14/30/60/100/180/365, objet au jour 7, sceau au jour 14
  puis un par mois (D86). Maximum 2 sceaux ; un sceau couvre un jour manqué.
- Calendrier de 28 jours indépendant de la série : une série tombée ne réinitialise
  pas les cases déjà marquées.
- Trois ordres du jour tirés par graine et par jour, progression branchée sur
  les compteurs existants (bâtiments, recherche, vaisseaux, espionnage, flotte,
  combats gagnés, expédition, recyclage). Remplacement une fois par jour.
  Les « points de commandement » sont remplacés par des fragments, faute de
  puits défini (D87 / Q55).
- Décret : production, recherche ou carburant, 24 h, un seul actif (D88).
- Secteur du jour : système déterministe, +50 % de butin d'expédition, sans
  nouvelle règle de vol (D89).
- Rapport de retour et packs 3–6 j / 7–29 j / 30 j+, protections 48 h / 72 h /
  7 j (D90). Aucun bâtiment ni recherche perdu.
- UI dans le Tableau de bord uniquement ; aucun nouveau menu de gauche.

### Lot C — objets et collection

- Catalogue des 13 objets de DATA-ITEMS §6 avec piles et raretés. Doublons
  convertis en reliques.
- Effets minimaux réels : sceau de continuité, fragments (10 = blueprint
  cosmétique), balise de retour (+10 % de production 48 h). Les autres objets
  sont livrés en données/drops sans nouvel effet de combat.
- 55 succès data-driven, chacun avec son test de seuil ; titres de série ;
  chronique alimentée par le journal structuré, sans dépendance LLM.
- Aucune caisse, paiement, monnaie premium ou notification culpabilisante.

### Lot D — événements et nids pirates

- Catalogue déterministe par graine + jour : journée calme, convoi marchand,
  réfugiés, tempête de débris, percée théorique, nid pirate (D93).
- Nid pirate avec flotte, butin et raid résolu par `resolveCombat`, le moteur
  existant. Aucune nouvelle règle de combat.
- Le directeur peut orienter une journée calme vers un nid pirate en cas de
  stagnation ; il ne crédite aucune ressource et reste invisible.
- Tempête de débris dépose un champ dans le secteur du jour, recyclable par la
  mission existante.

### Lot E — tests et portes

- 17 tests de rétention : jour métier, migration v6→v7, idempotence, série,
  sceau, calendrier, décret, ordres, objets, packs, protection, absence longue,
  événements, nid pirate, 55 succès, 30 jours scriptés.
- Simulation de 30 jours : récompenses cumulées **< 10 %** de la production de
  30 jours (seuil D94).
- Aucune punition double : série tombée mais calendrier conservé ; absence
  longue sans perte de bâtiment ni de recherche.

## 2. Hypothèses nommées

Toutes les valeurs non fournies par les documents sont dans `QUESTIONS.md`
(Q52–Q62) et `DECISIONS.md` (D84–D95). Elles ne sont pas présentées comme
officielles.

## 3. Portes mesurées

Chiffres après correctif de revue (`40f5493`, déployé) :

| Commande | Résultat |
|---|---|
| `pnpm verify` | **404 tests / 50 fichiers**, vert (7 tests de régression) |
| `pnpm test:server` | **53 tests / 9 fichiers**, vert |
| `pnpm build` | vert, base locale **140,08 Ko gzip** (Vite) |
| `pnpm test:e2e` | **21 passés, 2 ignorés** |
| `pnpm test:e2e:server` | **3/3** |
| `pnpm verify:long` | **18/18** rattrapages identiques |
| `pnpm verify:decade` | **PASS** (seeds 7 et 42, `c5aca3045e01e438` / `33be47bd9d736a41`) |
| `pnpm verify:combat` | **10 000 batailles OK**, 0 journal tronqué |
| `pnpm verify:moons` | **PASS** (`5fbf95752c47b079`) |
| Migration sur copie prod | `stateIdentical: true`, v6 → v7, seq 36 |

Avant correctif, la base auditée annonçait 397 tests / 50 fichiers et
139,69 Ko gzip. La revue ajoute 7 tests de régression (404) et la base locale
passe à 140,08 Ko gzip. Le build servi en production pèse **375 152 octets**
(`index-C-0X5IUP.js`, gzip `-9` ~111,7 Ko), CSS `index-CB4GKnEO.css`
30 073 octets. Le hash doré IA 365 j / 10 empires reste `7717831ebda8a062`.

## 4. Déploiement

Déploiement du correctif de revue (`40f5493`) :

1. Sauvegarde à froid : `data/world.sqlite.bak-20261130-114624`
   (471 040 octets, sha256 identique à `world.sqlite` conteneur arrêté).
   Les sauvegardes `.bak-20261130-104711` (v6) et `.bak-20261130-110016` (v7)
   restent présentes.
2. Migration v6→v7 rejouée sur une copie de `.bak-20261130-104711` :
   `stateIdentical: true`, `seq 36`, aucun rétroactif.
3. `rsync` hors `data/`, `.env*`, `node_modules/`, `.git/`, `dist/`, `out/`,
   `test-results/`, `playwright-report/`, puis
   `docker compose build && docker compose up -d`.
4. Vérifications : conteneur **healthy** ; `/` 200 ; `/api/world` 200 ;
   `/favicon.ico` 200 `image/x-icon` ; JS servi cohérent avec le conteneur
   (`sha256` identique) ; `started=true`, `seq=36`, `seed=42`,
   `humanEmpireId=0`, **10 empires**, **10 planètes**, `nextEntityId=11`,
   `nextCombatId=1`, `saveVersion=7` ; aucun champ `llm`.
5. La partie de Donwar n'a pas été remise à zéro : `seq=36`, rétention
   `lastClaimedDay=null`, `totalClaims=0`, aucun cadeau ni pack rétroactif.

### 4.1 Note de porte E2E

Une première exécution E2E après l'ajout de la chronique a produit un timeout
transitoire dans `espionage.spec.ts` (helper de nouvelle partie), alors que le
test isolé passait. La revue S10 a en outre trouvé un échec en mode strict dans
`fleet-report.spec.ts` (`Vainqueur` présent deux fois, panneau + visionneuse) :
sélecteur corrigé. La suite complète donne désormais **21 passés, 2 ignorés**
de façon stable.

## 5. Limites

- Le bonus de production du décret et de la balise est intégré à l'accumulation
  par segments, indépendamment du découpage des appels (D88, corrigé en revue).
- Les objets autres que sceau, fragment et balise n'ont pas d'effet de combat.
- Les sources d'objets expédition/épave de DATA-ITEMS §6.1 ne sont pas branchées
  (D91, finding F7) ; les drops du sprint sont le cadeau, les ordres, les packs
  et les événements.
- `totalResourcesClaimed` compte avant plafonnement (F8), ce qui rend le
  garde-fou D94 plus strict que la réalité.
- Les libellés d'ordres « Lancer » progressent à la fin/arrivée (F9).
- La chronique ne reprend pas les messages LLM de la table serveur ; elle reste
  autonome et sans dépendance réseau.
- Les tests de rétention ne cliquent pas la production réelle en 30 jours : ils
  vérifient les récompenses, l'idempotence et l'économie, pas le temps humain
  au clic.
- Aucun test de charge ni de soak (phase 11).
