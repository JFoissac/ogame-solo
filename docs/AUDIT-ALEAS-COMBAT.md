# Audit — aléas et combat

Document d'audit du 1er décembre 2026. Référence : branche `patch-pre-playtest`, commit `6c9c77e`. Toutes les probabilités ci-dessous sont celles du code ; elles ont été relues dans `rng.ts`, `combat.ts`, `expeditions.ts`, `flight.ts`, `moon.ts` et `retention.ts`.

## 1. Générateur

- Algorithme : `mulberry32` (`nextU32`), état 32 bits, aucune source système.
- Dérivation : `deriveRng(seed, streamId, counter)` passe les trois entiers dans `mix32`. Même triplet = même flux, indépendamment de l'ordre des appels.
- `nextInt(rng, n)` : uniforme sur `[0, n)` par `floor(u32 / 2^32 × n)`.
- `chance(rng, p)` : vrai si `u32 / 2^32 < p`.
- `weightedIndex(rng, poids)` : tirage proportionnel, `-1` si tous les poids sont nuls.

Conséquence : aucun aléa n'est « consommé » globalement. Un combat, une expédition et un cadeau quotidien ont chacun leur flux ; en ajouter un ne décale pas les autres.

Le champ `world.rng` existe et entre dans le hash, mais **aucun code ne l'avance** : tout passe par des flux dérivés. C'est un vestige sans effet de jeu.

## 2. Table des flux

| Flux (`streamId`, compteur) | Usage | Fichier |
|---|---|---|
| `1, i` | système de la capitale de l'empire `i` | `state.ts` |
| `2, i` | température de la capitale | `state.ts` |
| `3/4/5, i` | délais IA initiaux (ops, stratégie, diplomatie) | `state.ts` |
| `500 + empireId, fleetId` | colonisation : champs et température | `flight.ts` |
| `611 + empireId, fleetId` | expédition : tirage 0..99, ressource, rareté, embuscade | `expeditions.ts` |
| `613 + empireId, fleetId` | expédition : graine du combat d'embuscade | `expeditions.ts` |
| `700 + planetId, combatId` | création de lune | `moon.ts` |
| `800 + moonId, combatId` | destruction de lune | `moon.ts` |
| `701, jour` | objet du cadeau quotidien | `retention.ts` |
| `702 + sel, jour` | ordres du jour (`sel = 0` auto, `1` remplacement) | `retention.ts` |
| `720, jour` | type d'événement quotidien et secteur | `retention.ts` |
| `730, jour` | combat du nid pirate | `retention.ts` |
| `mix32(seed, 1000, nextCombatId)` | combat : graine du combat | `flight.ts` |

Les délais IA utilisent `mix32` directement (pas de flux consommé) : le jitter est reconstructible à partir de `(seed, empireId, heure)`.

## 3. Combat

### 3.1 Conversion des statistiques

Tout est en milli-unités entières avant le premier tir :

```text
attaque  = round(attaque × 100) × (10 + Armes)
bouclier = round(bouclier × 100) × (10 + Boucliers)
coque    = structure × (10 + Blindage) × 10
```

### 3.2 Déroulement

- **6 rounds maximum**. L'attaquant tire en premier à chaque round.
- Chaque exemplaire vivant **au début du round** tire une fois, même s'il meurt pendant le round.
- Ciblage : type tiré au hasard, pondéré par le nombre d'exemplaires vivants de chaque type ; puis exemplaire tiré uniformément dans ce type.
- Bouclier **rempli au maximum au début de chaque round** ; la coque ne se régénère pas.
- Un tir dont l'attaque est inférieure à 1 % du bouclier est **absorbé sans dégât** (`attack × 100 < shield`).
- Sinon : le bouclier absorbe jusqu'à son montant, le reste entame la coque.
- **Explosion** : le jet n'a lieu que si le tir vient d'entamer la coque (`hullDamage > 0`) ; si la coque restante est sous 70 % du maximum, l'exemplaire meurt avec `p = 1 − coque/coqueMax`.
- **Tirs rapides** : après un tir, le tireur recommence avec `p = 1 − 1/rf` (rf = facteur de tir rapide de la cible), sur une nouvelle cible. Chaîne plafonnée à 1 000 tirs, combat plafonné à 1 000 000 de tirs.
- Vainqueur : le camp à 0 exemplaire perd ; 0/0 = match nul ; après 6 rounds avec les deux camps vivants = match nul.
- **Reconstruction des défenses** : chaque défense détruite revient avec 70 % de chance après le combat.
- **Débris** : 30 % du coût métal et cristal des **vaisseaux** détruits (les défenses ne produisent pas de débris), arrondi au plancher.
- **Butin** : 50 % de chaque ressource de la planète, limité par la soute. Répartition : métal jusqu'à 1/3 de la capacité, cristal jusqu'à 1/2 du reste, deutérium le reste, puis excédent vers métal et cristal.
- Une attaque sur un empire protégé par son pack de retour est annulée avant le combat.

### 3.3 Point subtil

Le jet d'explosion n'est évalué qu'après un tir qui a réellement entamé la coque. Un tir absorbé par le bouclier, un ricochet ou un tir qui ne retire que du bouclier ne peut plus détruire une unité déjà entamée — c'est le correctif BUG #1 du patch pré-playtest (D111). Le journal enregistre `shieldAbsorbed`, `hullDamage` et `exploded`, ce qui permet de rejouer et de distinguer les deux cas.

## 4. Lunes

- Chance : `min(débris / 100 000, 20)` **pour cent**, où `débris = métal + cristal` en unités.
- Une seule lune par coordonnée ; si elle existe déjà, aucun tirage.
- Diamètre : uniforme 2 000–8 944. Si la chance atteint 20 %, le diamètre est forcé à au moins 8 366.
- Champs : `floor(diamètre / 100)`.
- Destruction : `min(100, round((100 − √diamètre) × √étoiles_de_la_mort))` pour cent, après un combat gagné sur la lune. Une lune de 8 000 avec 1 Étoile de la mort donne 11 %.
- Les flottes stationnées sur la lune sont détruites avec elle ; les flottes en vol vers la lune sont redirigées vers la planète mère.

## 5. Missions et aléas

### Expédition (position 16)

Un seul tirage `0..99` sur `deriveRng(seed, 611 + empireId, fleetId)` :

| Tirage | Résultat |
|---|---|
| 0–33 (34 %) | Ressources : une seule ressource (50 % métal, 35 % cristal, 15 % deutérium), montant = points d'expédition × multiplicateur (10–20 % dans 80 % des cas, 25–50 % dans 18 %, 60–100 % dans 2 %), limité par la soute. |
| 34–55 (22 %) | Vaisseaux : valeur = points × (8 à 25) × 1 000, convertie en un vaisseau tiré au hasard (tous sauf Étoile de la mort et vaisseau de colonisation). |
| 56–69 (14 %) | Objet : rareté 60 / 30 / 9 / 1 %, puis tirage uniforme dans la pool ; si la pile est pleine, l'objet est converti en reliques. |
| 70–81 (12 %) | Embuscade : pirate (70 %, 35 % de la flotte, recherche −3) ou alien (30 %, 45 % de la flotte, recherche +3). Combat synthétique via `resolveCombat`, sans empire ni planète créés, avec `deriveRng(seed, 613 + empireId, fleetId)`. Aucun butin ; flotte anéantie = perdue. |
| 82–91 (10 %) | Retard ou avance : 30 % en avance (×0,50 à 0,70), sinon retard (×1,30 à 2,00) sur le retour. |
| 92–98 (7 %) | Rien. |
| 99 (1 %) | Trou noir : flotte perdue. Si la structure de la flotte est sous 50 000, le tirage retombe sur « rien ». |

Points d'expédition : structure de la flotte / 1 000, plafonnés à `clamp(2 500, 25 000, score × 20)`, où `score` = valeur de structure des flottes du joueur + 500 × somme des recherches + 100 × somme des niveaux de bâtiments. Aucun champ persistant n'est ajouté (formule D111).

### Colonisation

À l'arrivée : champs et température tirés uniformément dans la plage de la position (tables `capacity.ts`). La température minimale est `Tmax − 40`. La coordonnée doit être libre, l'astrophysique suffisante et la limite de colonies non atteinte.

### Espionnage

Aucun jet : le rapport est une **capture exacte** de la planète à l'instant du scan (vaisseaux, défenses, ressources). Aucune flotte en vol n'y figure. C'est volontaire : le brouillard vient de l'absence de scan, pas d'une imprécision.

### Recyclage

Pas de hasard : la soute prend le métal puis le cristal du champ, dans la limite de la capacité.

## 6. Rétention

### Cadeau quotidien

- Production de **30 minutes** de la capitale + 1 fragment de blueprint.
- 10 % de chance d'objet ; rareté 60 % commun, 30 % rare, 9 % épique, 1 % légendaire, puis tirage uniforme dans la pool.
- Série : +1 par jour consécutif ; un sceau de continuité couvre un jour manqué.
- Jalons : 3 j → 2 fragments ; 7 et 14 j → 1 sceau ; 30 j → 5 fragments ; 60/100/180/365 j → 3/5/7/10 reliques.
- Après 14 jours de meilleure série, un sceau tous les 30 jours, plafond 2.

### Ordres du jour

- 3 ordres distincts parmi 8 : bâtiment, recherche, construire 5 vaisseaux, espionnage, rapport de mission, combat gagné, expédition, recyclage.
- Récompense par ordre : 30 min de production de la capitale, plancher 1 500 / 750 / 250 unités, + 1 fragment ; 10 % de chance d'1 relique.
- Bonus de complétion 3/3, une seule fois par jour : 60 min de production (plancher 3 000 / 1 500 / 500) + 1 objet commun. Le drapeau `ordersBonusDay` (v9) empêche un double crédit ; il est réarmé au reset de 04:00.
- Remplacement possible une fois par jour ; la progression repart de la génération.

### Événement quotidien

8 types, dont 3 « journée calme » : calme 37,5 %, chaque autre type 12,5 %.

| Type | Récompense |
|---|---|
| Convoi marchand | 1 heure de production |
| Réfugiés | 2 fragments + 1 relique |
| Tempête de débris | 1/2 heure de production + champ de débris (position 8) |
| Percée théorique | 3 fragments |
| Nid pirate | butin au raid, pas de réclamation directe |

Nid pirate : `3 + jour%5` chasseurs légers, `1 + jour%3` croiseurs, +1 cuirassé si `jour%4 == 0` ; butin = 2× production horaire métal et cristal, 1× deutérium. Le combat utilise le moteur normal avec le flux `730, jour`.

### Pack de retour

| Absence | Palier | Récompense | Protection |
|---|---|---|---|
| 3–6 j | court | 2 h de production + cellule carburant + 1 fragment | 48 h |
| 7–29 j | moyen | 6 h + 2 kits de réparation + 2 fragments | 72 h |
| 30 j et + | long | 12 h + balise de retour + 5 fragments | 168 h |

Le palier est **figé au retour** ; il ne grandit plus pendant une activité quotidienne. Le palier long ajoute la balise : +10 % de production pendant 48 h. La protection bloque les attaques mais pas l'espionnage.

## 7. IA et directeur

- Cadence des opérations : 120 min (raider, opportuniste), 150 (explorateur), 180 (mineur, bâtisseur) + 0–15 min de jitter déterministe.
- Stratégie et diplomatie : 6 h + 0–6 h de jitter.
- Directeur : toutes les 7 jours ; il n'agit que si stagnation : aucun combat depuis 14 jours, ou 3 empires sans flotte depuis 30 jours, ou une capitale saturée sans nanite.
- Le directeur ne touche ni ressources, ni vaisseaux, ni bâtiments : uniquement relations, rancunes et journal.
- Protection de départ des IA : 7 jours après `foundedAt`.

## 8. Propriétés de sûreté

1. **Même graine + mêmes commandes = même état**, y compris les combats.
2. **Flux isolés** : une expédition ne décale pas un combat, un cadeau ne décale pas une lune.
3. **Aucune lecture d'horloge** dans le moteur.
4. **Rejeu** : un `CombatRecord` contient `seed` et les états d'entrée ; `resolveCombat` rejoué avec cette graine redonne le même résultat.
5. **Bornes** : 6 rounds, 1 000 tirs par chaîne, 1 000 000 de tirs par combat, journal de 6 000 événements. Au-delà, le résultat est marqué `truncated` et n'est plus garanti rejouable à l'identique.

Limite : le hash est un FNV-1a 64 bits, pas cryptographique. Le RNG est prévisible depuis la graine. C'est adapté à un jeu solo déterministe, pas à un usage secret.

## 9. Comment vérifier

```bash
pnpm verify:combat    # cohérence attaquant/défenseur, rejeu
pnpm verify:moons     # chances et destruction de lune
pnpm test             # suites combat, rng, retention, expedition
```

Pour un contrôle manuel : prendre un `CombatRecord`, rejouer `resolveCombat` avec `record.seed` et les mêmes flottes/recherches, comparer survivants, pertes, débris et butin. Un écart signifie qu'un paramètre d'entrée a changé ou qu'un jet a été ajouté hors journal.

## 10. Écarts et points ouverts

- `world.rng` est hashé mais jamais avancé : vestige, sans effet. Le retirer changerait les hashes de toutes les sauvegardes, donc il reste.
- Le jet d'explosion est désormais conditionné aux dégâts de coque (D111) : c'est une règle de conception assumée, plus une conséquence de l'ordre des appels. À surveiller en équilibrage si les combats deviennent trop longs.
- L'embuscade d'expédition ne rend aucun butin : le plan ne le spécifiait pas. À trancher si un playtest la juge trop punitive.
- Les proportions de la table d'expédition ne sont vérifiées que par le fuzz et les tests (1 000 tirages), pas mesurées sur une partie réelle.
- Le playtest externe n'a pas eu lieu ; les probabilités ci-dessus sont justes par rapport au code, pas validées par des joueurs.
