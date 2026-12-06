# B9 — Élimination et défaite : note de design

- **Date** : 2026-12-06
- **Base** : `f416dcc`
- **Statut** : note seulement, aucun code, aucune décision.
- **Contraintes** : D13 (pas de capture de planète), D44 (aucun `alive = false` sans règle de propriété), `LONG-GAME.md` §7.

## 1. Ce que le code permet aujourd'hui

- `Empire.alive` existe (`types.ts:241`), vaut `true` à la création et est rempli à `true` par la migration (`migrate.ts:127`).
- Aucune règle de jeu ne le passe à `false` : seuls la console admin et l'affichage 3D le font.
- Les IA et les événements sautent déjà les empires `!alive` (`engine.ts`, `ai/index.ts`, `ai/ops.ts`, `ai/diplomacy.ts`, `ai/raidOps.ts`, `worldEvents.ts`), et `report.ts` compte `empiresAlive`.
- **Une planète ne peut pas être perdue** : le combat ne détruit pas les planètes, et D13 interdit la capture. Seules les lunes sont retirées (`moon.ts:182`). Le seul état de défaite réellement atteignable aujourd'hui est donc **0 flotte** ; « 0 planète » ne le sera qu'après une mécanique de perte de planète.
- `hashWorld` inclut `empires` (donc `alive`) et les planètes. Une élimination change le hash dès qu'elle se produit dans un run doré.

## 2. Règles candidates

### R1 — Défaite à 0 flotte : planètes rasées et libérées (recommandée)

**Déclencheur** : l'empire n'a plus aucun vaisseau (planètes et flottes) pendant un délai de grâce de 7 jours de jeu, avec un avertissement au premier jour. Variante sans grâce : immédiat.

- **Planètes** : bâtiments, défenses, files et pré-commandes remis à zéro ; ressources vidées ; lunes retirées ; la coordonnée redevient colonisable. Aucun transfert de propriété, donc D13 respecté.
- **Flottes** : aucune par définition. Les flottes en vol sont attendues avant le déclenchement (le délai de grâce les laisse rentrer ou périr).
- **Nom** : retiré de la galaxie, des classements de puissance et des cibles IA ; l'entrée `world.empires` reste avec `alive = false` pour l'historique et le rapport final. Journal : « Empire X éliminé au jour N ».
- **IA** : les filtres `alive` existent déjà ; purger l'intel de perception de la cible et ne plus la proposer comme cible de raid ou de diplomatie. Aucun butin à espérer : les planètes sont rasées.
- **Joueur éliminé** : écran de défaite (jour, puissance finale, cause, planètes perdues), boutons « Recommencer » (reset local / remplacement serveur avec sauvegarde) et « Exporter la sauvegarde ». Plus aucune action de jeu ; le monde continue pour les IA.
- **Technique** : `alive` suffit pour l'empire, mais « planète libérée » demande soit `ownerId` nullable, soit un drapeau `ruined` + migration 19, plus l'UI Galaxie, la colonisation et les tests. Hashes dorés à re-calculer si un run déclenche une élimination. Coût : **3 à 5 jours** (sim + UI + migration + tests), ou **2 à 3 jours** si les planètes rasées restent possédées par l'empire mort (pas de migration de propriété, mais des coordonnées bloquées).

### R2 — Fin différée à 0 planète et 0 flotte : aucune planète à transférer

**Déclencheur** : plus aucune planète **et** plus aucune flotte (y compris en vol). Une dernière flotte peut encore fonder une colonie : on attend son arrivée avant de conclure.

- **Planètes** : aucune par définition ; rien à transférer, donc aucun fantôme farmable.
- **Flottes** : retirées ou détruites au dernier point connu, avec débris sur place.
- **Nom** : même traitement que R1 (retiré des classements, conservé dans l'historique).
- **IA** : mêmes filtres `alive` ; aucune cible, aucun butin.
- **Joueur** : même écran de défaite que R1.
- **Technique** : uniquement `alive`, pas de migration ni de changement de propriété. Les hashes ne changent que si un run atteint réellement 0 planète. Coût : **1 à 2 jours** (écran de fin + tests), mais **aucun effet aujourd'hui** puisque les planètes ne peuvent pas être perdues.

### R3 — Reddition avec cession au vainqueur (non recommandée)

**Déclencheur** : 0 flotte ; l'empire capitule et ses planètes passent au dernier attaquant.

- **Planètes** : transférées avec bâtiments et ressources ; les lunes suivent.
- **Flottes** : détruites ou saisies.
- **Nom** : retiré ; le vainqueur absorbe la puissance.
- **IA** : boule de neige (le plus fort devient plus fort) ; les cibles faibles disparaissent, ce qui réduit la pression sur le joueur.
- **Joueur** : défaite immédiate, écran de fin.
- **Technique** : logique de capture, réattribution des planètes, des lunes, des files et des flottes ; migration ; hashes ; tests de propriété. **Viole D13** et rouvre la question de la conquête. Coût : **5 jours et plus**.

## 3. Recommandation

**R1 avec le délai de grâce de 7 jours**, parce que c'est la seule règle qui traite le cas réellement atteignable (0 flotte) sans laisser de planètes fantômes farmables : les planètes sont rasées puis libérées, pas cédées. Si l'utilisateur veut zéro changement de propriété, **R2** est la solution propre mais reste dormante tant qu'une planète ne peut pas être perdue. **R3** est écartée : elle viole D13 et crée un effet boule de neige.

## 4. Points à trancher par l'utilisateur

1. Déclencheur : 0 flotte immédiat, ou 0 flotte pendant 7 jours avec avertissement ?
2. Planètes : rasées et libérées (colonisables), ou rasées et conservées sous l'empire mort (moins de migration, coordonnées bloquées) ?
3. Écran de fin : nouvelle partie directe, ou retour à l'accueil avec export proposé ?
4. Les IA éliminées doivent-elles disparaître des rapports et de la diplomatie, ou rester visibles comme « disparues » ?
5. Faut-il une mécanique de perte de planète (pour rendre « 0 planète » atteignable) ou B9 reste-t-il centré sur 0 flotte ?
