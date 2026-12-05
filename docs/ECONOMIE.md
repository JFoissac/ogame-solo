# Économie complète — Héritage Stellaire

État au **5 décembre 2026**, arbre `mcp-live` (`157f05d`, `ruleset-5`). Tous les chiffres
ci-dessous sont **lus dans le code** (`packages/sim/src/formulas.ts`, `economy.ts`,
`retention/`, `data/src/`) ou produits par le moteur sur une partie neuve. Quand un
document de conception diverge, c'est signalé.

Sommaire : [unités](#1-unités-et-arrondis) · [boucle](#2-la-boucle-économique) ·
[départ](#3-démarrage) · [production](#4-production) · [énergie](#5-énergie) ·
[stockage](#6-stockage-et-accumulation) · [coûts](#7-coûts) · [temps](#8-temps) ·
[flottes](#9-flottes-distance-temps-carburant) · [tokens](#10-tokens) ·
[pré-commandes](#11-pré-commandes-bâtiment) · [combat](#12-butin-débris-lunes) ·
[expéditions](#13-expéditions) · [rétention](#14-rétention-et-récompenses) ·
[objets](#15-objets-et-reliques) · [liveops](#16-liveops-et-tuning) ·
[sources/puits](#17-tableau-sources--puits) · [écarts](#18-écarts-constatés)

## 1. Unités et arrondis

| Grandeur | Unité interne | Affichage |
|---|---|---|
| Ressources | **milli-unité entière** (`60 métal = 60_000`) | ÷ 1 000 |
| Débit | milli-unités / heure | unités / h |
| Tokens | milli-Tokens | ÷ 1 000 |
| Temps | millisecondes entières, époque 0 | h/min/s |
| Énergie | flux entier / heure, jamais stocké | unités |

- Tous les arrondis sont des `floor` exacts, sauf les temps de vol (demi-supérieur).
- Aucun `Math.pow`/`sqrt` décisif : `powRatFloorScaled` et `sqrtScaled` en `BigInt`
  (`packages/sim/src/math.ts`).
- Les ressources ne deviennent jamais négatives ; le surplus au plafond est perdu et
  compté dans `overflowLost` (diagnostic, non hashé).

## 2. La boucle économique

```text
        ┌──────── production des mines + base + bonus ────────┐
        v                                                     │
   RESSOURCES (M/C/D) ──► coûts bâtiments / recherches / unités
        │                                                     │
        ├──► carburant des flottes ──► missions ──► butin, débris, lunes
        │                                   │
        │                                   └──► Tokens (combat, expédition, ordres…)
        ├──► stockage (plafond, surplus perdu)
        └──► rétention : cadeau, ordres, décret, pack de retour, événements

   TOKENS ──► pré-commandes bâtiment (1 Token ≈ 1 minute d'attente)
        └──► plafonnés par la recherche IA (aiInference)
```

Deux monnaies seulement : **ressources** (M/C/D, stockées) et **Tokens** (stockés,
plafonnés). Les **reliques** et **fragments** sont des monnaies de collection (forge,
blueprints), pas des ressources de construction.

## 3. Démarrage

`DEFAULT_CONFIG` (`packages/sim/src/state.ts`) :

| Élément | Valeur |
|---|---|
| Ressources | 5 000 métal / 3 000 cristal / 1 000 deutérium |
| Bâtiments | mine métal 3, mine cristal 2, centrale solaire 3, robotique 1 |
| Champs | 163 sur la capitale |
| Galaxie | 80 systèmes, 15 positions, 10 empires (dont le joueur) |
| Stockage initial | 10 000 par ressource (niveau 0) |

Exemple moteur (graine 42, capitale à 31 °C, aucune recherche) :

| Sortie | Valeur |
|---|---|
| Débit | **299 métal/h · 162 cristal/h · 40 deut/h** |
| Énergie | **159 produite / 63 consommée** |
| Plafonds | 10 000 / 10 000 / 10 000 |

Les 40 deut/h incluent la **production de base** (voir §4), pas le synthétiseur (niveau 0).

## 4. Production

### 4.1 Mines

Débit brut, avant énergie et bonus (`formulas.ts`, `mineRatePerHour`) :

```text
métal     = floor(45 × L × (11/10)^L)
cristal   = floor(30 × L × (11/10)^L)
deutérium = floor(15 × L × (11/10)^L × (1440 − 4 × Tmax) / 1000)
```

`Tmax` = température maximale de la planète. Le froid augmente le deutérium ; la fraction
est appliquée dans le même `floor`.

### 4.2 Production de base (D113)

Chaque planète habitée produit en plus, **hors mines et jamais coupée par l'énergie** :

```text
+120 métal/h · +90 cristal/h · +40 deutérium/h
```

(`catalog.baseProductionPerHour`, ajouté après le rendement énergétique dans
`computeEconomyCore`.) C'est ce qui rend une capitale neuve jouable : 120/90/40 même sans
mine.

### 4.3 Ordre exact des multiplicateurs

Pour chaque mine, dans cet ordre (`economy.ts`) :

1. débit brut (température comprise pour le deutérium) ;
2. **plasma** : métal × `(100 + P)/100` ; cristal × `(10 000 + 66P)/10 000` ;
   deut × `(10 000 + 33P)/10 000` ;
3. **crawlers** : × `(10 000 + bonusBp)/10 000`, `bonusBp = min(5 000, 2 × actifs)`
   (0,02 % par crawler, plafond +50 %) ;
4. **rendement énergétique** : × `produite / consommée` si déficit, sinon × 1 ;
5. **tuning admin** `economyPct` (× pct/100) ;
6. **événements LiveOps** (`metalBoost`, `crystalBoost`, `deuteriumBoost`) ;
7. **production de base** ajoutée après (donc jamais rationnée) ;
8. **fusion** : consommation de deutérium soustraite (le taux peut être négatif).

Chaque étape est un `floor` séparé : changer l'ordre change les derniers chiffres.

S'y ajoute, à l'**accrual** seulement, le bonus de rétention (+10 % décret, +10 % balise
de retour, cumul +20 %) : il ne s'applique qu'aux taux positifs et jamais à la
consommation de deutérium d'une fusion (voir §14.3).

### 4.4 Bâtiments à exemplaires multiples

Depuis le lot « multi-bâtiments », une planète peut porter plusieurs exemplaires d'un même
bâtiment (`exemplars.ts`). Seuls les **exemplaires actifs** produisent et consomment ; un
exemplaire en modernisation est exclu jusqu'à sa fin. Les niveaux actifs s'additionnent
avant les multiplicateurs. `copyBuilding` duplique, `modernizeBuilding` améliore un
exemplaire précis.

## 5. Énergie

### 5.1 Production

```text
Centrale solaire   : floor(20 × L × (11/10)^L)
Réacteur à fusion  : floor(30 × L × ((105 + Énergie) / 100)^L)   si L > 0 et deut > 0
Satellite solaire  : floor((Tmax + 140) / 5) par satellite
Réacteur colonial  : +80 énergie fixe par planète habitée (D113)
```

La fusion consomme du deutérium (`fusionDeuteriumUsePerHour`, base catalogue ×
`(11/10)^L`) ; dès que le deutérium tombe à zéro, l'intervalle est coupé à l'instant exact
et la fusion s'arrête. Un satellite ne consomme rien mais peut être détruit au combat.

### 5.2 Consommation

```text
Mine métal / cristal : floor(10 × L × (11/10)^L)
Synthétiseur deut    : floor(15 × L × (11/10)^L)
Crawler actif        : 50 énergie
LLM (llmCore)        : floor(35 × L × (3/2)^L)
```

Un crawler n'est actif que dans la limite de `8 × (niveaux des trois mines)` ; au-delà il
ne produit rien et ne consomme rien.

### 5.3 Rationnement

```text
si consommée > produite : rendement = produite / consommée
sinon                   : rendement = 1
```

Pas de batterie, pas de stockage d'énergie, pas de malus fixe : les mines tournent au
prorata. La production de base (120/90/40) et l'énergie coloniale de 80 ne sont jamais
rationnées.

## 6. Stockage et accumulation

### 6.1 Capacité

Table précalculée de 41 niveaux (`packages/data/src/capacity.ts`) :

```text
capacité(L) = floor(2,5 × e^(20L/33)) × 5 000
```

| Niveau | Capacité par ressource |
|---|---|
| 0 | 10 000 |
| 10 | 5 355 000 |
| 20 | 2 296 600 000 |

Le plafond s'applique séparément à chaque ressource. Un retrait repart du plafond ; le
surplus perdu est compté dans `overflowLost`.

### 6.2 Accumulation analytique

`accruePlanet` calcule le taux net à l'instant courant, découpe l'intervalle si une
ressource atteint son plafond (ou si le deutérium de fusion atteint zéro), et accumule avec
un **reste entier** :

```text
gain = floor((taux × durée + reste) / 3 600 000)
```

Propriétés : additivité (découper un intervalle ne change pas l'état), conservation,
plafond respecté. C'est ce qui permet un rattrapage de 90 jours en un seul saut.

## 7. Coûts

```text
coût(L) = floor(base × (num/den)^(L−1))
```

| Catégorie | Facteur |
|---|---|
| Mine métal, mine deut, centrale solaire | 3/2 |
| Mine cristal | 31/20 |
| Réacteur à fusion | 9/5 |
| Stockages, robotique, chantier, labo, nanite, terraformeur, silo, lune, phalange, porte | 2/1 |
| Recherches (énergie, laser, ion, hyperespace, plasma, armes, bouclier, blindage, ordinateur, espionnage, moteurs) | 2/1 |
| Astrophysique | 3/2, arrondi au multiple de 100 |
| Graviton | 3/1, coût 0/0/0 |

Valeurs de base : `packages/data/src/buildings.ts`, `research.ts`, `ships.ts`,
`defenses.ts` (source de vérité `docs/DATA-ITEMS.md`, D14).

Règles de paiement :

- le coût est débité **au démarrage de l'ordre** (immédiat pour une commande directe, à
  son tour pour une recherche en file) ;
- une annulation rembourse **100 %** du coût payé, même si l'ordre a avancé ;
- une unité est payée à la mise en file du chantier ;
- les pré-commandes ne débitent **aucune** ressource avant leur démarrage réel (§11).

## 8. Temps

```text
Bâtiment : floor((M + C) × 3 600 000 / (2 500 × (1 + Robotique) × 2^Nanite))
Recherche: floor((M + C) × 3 600 000 / (1 000 × (1 + Labo effectif)))
Unité    : floor(structure × 3 600 000 / (4 000 × (1 + Chantier) × 2^Nanite)), min 1 ms
```

- Le laboratoire effectif est la **somme des labos éligibles** (niveau ≥ prérequis),
  limitée à `1 + niveau IRN` ; sans IRN, c'est le **maximum** des labos de l'empire.
- Cas spéciaux : `llmCore` et `aiInference` suivent `aiGateTimeMs` ; `diplomaticOutpost` a
  une durée fixe ; Graviton a un plancher de 1 000 ms.
- Le décret `research` réduit la durée de 20 % ; le tutoriel (`assist`) plafonne une
  commande à 6 000 ms.
- Le temps de bâtiment ne dépend que de M + C (pas du deutérium) ; le temps d'unité dépend
  de la **structure**, pas du coût.

Exemples (moteur, robotique 1) :

| Cas | Résultat |
|---|---|
| Mine métal L10 | 2 306 M / 576 C, 2 075 040 ms ≈ 34,6 min |
| Mine cristal L10 | 2 478 M / 1 239 C |
| Recherche Énergie L1 | 800 C / 200 D |

## 9. Flottes : distance, temps, carburant

### 9.1 Distance

```text
galaxie différente          : 20 000 × |Δgalaxie|
même galaxie, système ≠     : 2 700 + 95 × |Δsystème|
même système, position ≠    : 1 000 + 5 × |Δposition|
même coordonnée             : 5
```

### 9.2 Temps de vol

Avec `V` = vitesse du vaisseau le plus lent et `p = speedPercent / 100` (10–100) :

```text
T = 10 000 + 3 500 / p × √(10 × D / V)     (ms, demi-supérieur)
```

### 9.3 Carburant

Payé en deutérium au départ :

```text
coût = floor(Σ count × fuel × D × (p × √(V_flotte / V_vaisseau) + 1)² / 35 000) + 1 unité
```

Le décret `fuel` réduit de 20 % ; la cellule de carburant a un effet **actif** différent
(voir §15). Un rappel rembourse le carburant du trajet restant, une seule fois.

### 9.4 Soute et slots

La capacité de soute vient des vaisseaux (`cargo` du catalogue, bonus hyperspace) ; les
slots de flotte viennent de l'ordinateur (`+1 par niveau`). Une flotte rappelée revient
avec sa cargaison ; le butin n'est compté qu'au retour, après plafonnement au stockage.

## 10. Tokens

Ressource du **joueur uniquement** (les IA n'en produisent ni n'en dépensent).

### 10.1 Production

`llmCore` sur la **capitale** (plus petite planète hors lune) :

```text
débit = floor(6 × L × (6/5)^L) Tokens/h × tokenProdPct / 100
plafond = 300 + 250 × niveau(aiInference) Tokens
```

Le bâtiment consomme `floor(35 × L × (3/2)^L)` énergie/h ; sans énergie, il produit au
prorata, comme une mine. Accumulation séparée (`tokenAccrualAtMs`) : les autres accruals
peuvent avancer sans perdre l'intervalle.

### 10.2 Sources ponctuelles (vérifiées dans le code)

| Source | Montant |
|---|---|
| Ordre du jour réclamé | `15 + 10 × (colonies)` Tokens |
| Combat gagné | `clamp(floor(structure détruite / 4 000), 15, 600)` |
| Expédition revenue (ressources, vaisseaux ou objet) | `25 + 15×Astro + floor(min(soute, 500 000)/5 000)×5`, ×1,5 avec Pathfinder |
| Paix signée | 50 |
| Alliance scellée | 50 |
| Événement / nid pirate | selon la récompense (même formule combat) |
| Cadeau admin | montant fixé par l'admin |

### 10.3 Emplois

- **Pré-commandes bâtiment** : `ceil(attente totale / 60 s)`, minimum 1 Token
  (1 Token ≈ 1 minute d'attente).
- Aucun autre emploi à ce jour : les Tokens ne s'achètent pas, ne se troquent pas.

## 11. Pré-commandes bâtiment

`preorders.ts` — file par planète, payée en Tokens, **sans débit de ressources**.

```text
coût Tokens = max(1, ceil((attente production + attente file) / 60 000 ms))
slots       = 1 + (aiInference ≥ 1) + (aiInference ≥ 4) + (aiInference ≥ 7)   → 1 à 4
```

- Les ressources ne sont débitées qu'au **démarrage réel** du chantier.
- Une pré-commande n'est **jamais refacturée en Tokens**, même après un raid.
- Si le niveau visé a été atteint autrement, l'entrée est retirée et les Tokens
  remboursés.
- Un seul événement `buildingPreorderCheck` armé par planète ; toute fin de chantier,
  arrivée de flotte ou récompense le réévalue. Pas de polling.
- Refus explicites : file pleine, stockage trop petit, production insuffisante, Tokens
  insuffisants, capitale uniquement, prérequis, champs.

## 12. Butin, débris, lunes

### 12.1 Butin

Une attaque gagnante embarque jusqu'à la **capacité de soute** de la flotte dans les
ressources de la planète (`lootPlanet`). Le butin est compté au retour, après plafonnement.
Le défenseur perd ces ressources (`resourcesLost`).

### 12.2 Débris

Chaque unité détruite (vaisseau ou défense) laisse **30 % de son coût M + C** en débris,
au plancher, par type (`combat.ts`, `debrisOf`). Les débris sont recyclables par un
recycleur ; ils peuvent aussi créer une lune.

### 12.3 Lunes

```text
chance (%) = min((débris M + C) / 100 000, 20)
```

Une seule lune par coordonnée, diamètre tiré au sort (minimum 8 366 km si la chance
atteint 20 %). Destruction par étoiles de la mort :
`min(100, round((100 − √diamètre) × √étoiles))` (D70/Q41). Les flottes en vol sont
redirigées vers la planète parente ; les flottes stationnées sur la lune sont détruites.

## 13. Expéditions

`expeditions.ts`. Points = `min(floor(structure flotte / 1 000), maxPoints)` ;
`maxPoints = clamp(score de progression × 20, 2 500, 25 000)`.

Tirage (déterministe par flotte) :

| Résultat | Probabilité | Gain |
|---|---|---|
| Ressources | 34 % | 10–20× points (ou 25–50, ou 60–100) selon le tirage, divisé par 1 (M), 2 (C) ou 3 (D), plafonné à la soute |
| Vaisseaux | 22 % | valeur `points × (8–25) × 1 000`, convertie en vaisseaux |
| Objet | 14 % | tirage de rareté 60/30/9/1 %, converti en reliques si pile pleine |
| Embuscade | 12 % | combat contre une flotte pirate ou alien |
| Retard | 10 % | retour ×0,5–0,7 (30 %) ou ×1,3–2,0 (70 %) |
| Vide | 7 % | rien |
| Trou noir | 1 % | perte de la flotte, seulement si structure ≥ 50 000 (sinon vide) |

Bonus : `expeditionRelic` (+20 % de butin, objet), `expeditionLootBoost` (événement
admin). Retour : Tokens selon §10.2, butin ajouté à la soute.

## 14. Rétention et récompenses

Tout est **réservé au joueur** ; les IA n'en bénéficient pas (hashes IA stables).

### 14.1 Cadeau quotidien

```text
base = 30 minutes de production de la capitale
plancher = 1 500 M / 1 000 C / 500 D
+ 1 fragment de blueprint
+ 10 % de chance d'un objet aléatoire
```

La série (`streak`) augmente d'un jour par réclamation consécutive ; un jour manqué
consomme un **sceau de continuité** s'il y en a, sinon la série retombe à zéro.

Paliers de série : J3 +2 fragments · J7 et J14 sceau · J30 +5 fragments · J60 +3 reliques ·
J100 +5 · J180 +7 · J365 +10. Après J14, un sceau tous les 30 jours (max 2).

### 14.2 Ordres du jour

3 ordres tirés parmi 8 types (construire, rechercher, vaisseau, espionner, mission,
combat, expédition, recyclage). Chaque ordre :

```text
30 min de production, planchers 1 500 M / 750 C / 250 D, +1 fragment
10 % de chance d'une relique
+ 15 Tokens + 10 par colonie
10 % de chance d'une cellule d'accélération
```

Bonus **3/3** (une fois par jour) : 60 min de production, planchers 3 000 M / 1 500 C /
500 D, +1 objet commun. Réarmement au reset 04:00 (jour métier).

### 14.3 Décret quotidien

Un seul décret actif à la fois, 24 h :

| Décret | Effet |
|---|---|
| `production` | +10 % de production (planètes du joueur) |
| `research` | −20 % de durée de recherche |
| `fuel` | −20 % de carburant |

Le bonus de production ne s'applique qu'aux taux positifs, est coupé aux bornes exactes
de la fenêtre, et se cumule avec la balise de retour (+10 %) → **+20 % maximum**.

### 14.4 Pack de retour

| Absence | Récompense | Protection raids | Objet |
|---|---|---|---|
| 3–6 jours | 2 h de production + 1 fragment | 48 h | cellule de carburant |
| 7–29 jours | 6 h de production + 2 fragments | 72 h | 2 kits de réparation |
| ≥ 30 jours | 12 h de production + 5 fragments | 168 h | balise de retour (+10 % production 48 h) |

Le palier est figé au retour (pas de croissance pendant une activité quotidienne). La
protection bloque les raids IA sur l'empire joueur pendant la durée indiquée.

### 14.5 Événements de rétention

Quatre types : convoi marchand (1 h de production), réfugiés (+2 fragments, +1 relique),
percée scientifique (+3 fragments), tempête de débris (½ h M + C). Un événement « calme »
ne donne rien. Le nid pirate quotidien donne un butin et des Tokens de combat.

## 15. Objets et reliques

14 objets (`packages/data/src/items.ts`, `retention/items.ts`). **Ce qui est réellement
activable aujourd'hui** (commande `useItem`) :

| Objet | Effet réel dans le code |
|---|---|
| `terraformSeed` | +3 champs sur une planète (hors lune) |
| `fuelCell` | +50 000 000 deutérium, plafonné au stockage |
| `colonyPack` | +25 000 M / +15 000 C / +5 000 D, plafonnés |
| `repairKit` | +5 lance-missiles, +3 lasers légers |
| `researchCatalyst` | −25 % de la durée restante de la recherche en cours |
| `boostCell` | −30 min sur l'élément actif (recherche, construction ou chantier) |
| `continuitySeal` | protège la série quotidienne (consommé automatiquement) |
| `blueprintFragment` | 10 fragments → 1 blueprint cosmétique (conversion automatique) |
| `returnBeacon` | +10 % de production 48 h après une absence (octroi, pas activation) |

**Objets sans effet branché** à ce jour : `stealthProbe`, `mercenaryContract`,
`expeditionRelic`, `jumpCell`, `decryptionKey`. Ils restent des butins/reliques.

**Forge à reliques** (`forgeRelic`) : 3 reliques → 1 catalyseur de recherche ; 5 reliques →
1 graine terraformée. Les reliques viennent des doublons d'objets, des paliers de série,
des événements et des ordres (10 %).

> **Écart à trancher** : le catalogue annonce pour `terraformSeed` « +5 champs, max 3 par
> planète », `colonyPack` « +10 champs », `fuelCell` « −20 % de carburant » et `repairKit`
> « reconstruit 25 % des défenses ». Ces textes ne correspondent pas aux effets ci-dessus.
> Le code est la référence actuelle ; la fiche objet doit être alignée (ou l'effet codé)
> avant de la montrer au joueur.

## 16. LiveOps et tuning

`GameTuning` (`packages/sim/src/tuning.ts`), 15 réglages entiers, bornés, stockés dans le
monde ; à 100 % chaque branchement est l'identité.

| Réglage | Défaut | Bornes |
|---|---|---|
| Production des mines (`economyPct`) | 100 | 50–500 |
| Vitesse de construction | 100 | 50–400 |
| Vitesse de recherche | 100 | 50–400 |
| Vitesse du chantier | 100 | 50–400 |
| Vitesse des flottes | 100 | 50–300 |
| Production de Tokens | 100 | 50–300 |
| Délai entre raids IA | 100 | 25–300 |
| Fréquence d'espionnage IA | 100 | 25–300 |
| Soute des raids IA | 100 | 25–300 |
| Délai entre incidents du Directeur | 5 j | 2–14 j |
| Tolérance au bluff IA | 35 | 0–100 |
| Journée calme | 12 % | 0–60 — **non branché** |
| Embuscade en expédition | 13 % | 0–40 — **non branché** |
| Butin rare | 10 % | 5–50 — **non branché** |
| Récompense quotidienne | 100 | 50–300 — **non branché** |

Les quatre derniers sont affichés grisés dans l'admin (D131) : les brancher change la
distribution des récompenses et demande un arbitrage.

**Événements LiveOps** : modificateurs temporaires (`metalBoost`, `crystalBoost`,
`deuteriumBoost`, `energyBoost`, `expeditionLootBoost`) avec début, durée, journal,
coordonnée éventuelle. **Cadeau admin** : ressources (unités de jeu), heures de production,
Tokens, objets, reliques, fragments — crédités au maximum du stockage, réclamés une seule
fois par le joueur (carte « Colis spécial reçu »).

## 17. Tableau sources / puits

| Flux | Source | Puits |
|---|---|---|
| Métal / cristal / deut | mines, base 120/90/40, crawlers, plasma, satellites, butin, expéditions, cadeaux, ordres, événements | bâtiments, recherches, unités, carburant, pertes au combat, plafond |
| Tokens | `llmCore`, ordres, combats, expéditions, diplomatie, admin | pré-commandes |
| Reliques | doublons d'objets, paliers de série, événements, ordres | forge (3 ou 5) |
| Fragments | cadeau quotidien, ordres, événements, admin | 10 → blueprint |
| Sceaux | paliers J7/J14, mensuel | jour manqué |
| Champs | terraformeur, graine, pack colonial | bâtiments (1 champ/niveau) |

## 18. Écarts constatés

1. **Fiches objets vs `useItem`** : voir §15 (5 objets). À corriger avant de les exposer.
2. `docs/AUDIT-ECONOMIE.md` est un audit daté (production de base 60/30, avant D113) ;
   ses exemples de débit restent justes pour les mines, pas pour la production totale.
3. `docs/MECANIQUES-OGAME.md` contient encore des valeurs historiques (satellite `/6`,
   Graviton 300 000). Le code et `docs/AUDIT-ECONOMIE.md` §10 font foi : `/5`, 100 000.
4. `terraformSeed` : +3 champs dans le code, +5 dans le catalogue.

Ces écarts sont documentaires ou de branchement, pas des bugs de formule : les tests
dorés verrouillent les valeurs actuelles du moteur.
