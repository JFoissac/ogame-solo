# Audit — économie et production de ressources

Document d'audit du 1er décembre 2026. Référence : branche `patch-pre-playtest`, commit `dd39030`. Les chiffres des exemples ont été produits en exécutant le moteur, pas recopiés d'un document de conception.

> **Valeurs historiques.** Depuis D113 (`docs/EQUILIBRAGE-DEBUT.md`), la
> production de base est 120/90/40, le réacteur colonial fournit +80 E, le
> synthé consomme 15 E et les recherches 1–3 sont accélérées. Les chiffres
> ci-dessous restent la trace de l'audit d'origine, pas l'état courant.

## 1. Unités

- Une ressource est stockée en **milli-unités entières** : 60 métal = 60 000 milli.
- Un taux de production est en **milli-unités par heure**.
- Une énergie n'est jamais stockée : c'est un flux produit/consommé, recalculé à chaque accrual.
- Tous les arrondis sont des planchers exacts (`floor`), sauf les temps de vol (demi-supérieur).
- Aucune puissance, racine ou exponentielle flottante n'entre dans l'état : tout passe par `powRatFloorScaled` (`math.ts`) en `BigInt`.

## 2. Production d'une mine

Débit brut, avant énergie et bonus :

```text
métal    = floor(45 × L × (11/10)^L)
cristal  = floor(30 × L × (11/10)^L)
deutérium= floor(15 × L × (11/10)^L × (1440 − 4 × Tmax) / 1000)
```

`Tmax` est la température maximale de la planète, en °C. Le froid augmente le deutérium. La fraction de température est appliquée dans le même `floor`, sans arrondi intermédiaire.

### 2.1 Ordre exact des multiplicateurs

Dans `computeEconomyCore` (`packages/sim/src/economy.ts`), pour chaque mine :

1. Débit brut (avec température pour le deutérium).
2. Plasma : métal × `(100 + P)/100` ; cristal × `(10000 + 66P)/10000` ; deut × `(10000 + 33P)/10000`.
3. Crawlers : × `(10000 + bonusBp)/10000`, où `bonusBp = min(5000, 2 × actifs)` en points de base (2 bp = 0,02 % par crawler actif, plafond +50 %). Le bonus s'applique aux **trois** ressources.
4. Rendement énergétique : × `produites / consommées` si la consommation dépasse la production, sinon × 1.
5. Production de base : `+60` métal et `+30` cristal **après** le rendement, donc jamais coupée par le manque d'énergie.
6. Réacteur à fusion : la consommation de deutérium est soustraite du taux de deutérium ; le taux peut être négatif.

Chaque étape est un `floor` séparé, dans cet ordre. Changer l'ordre change les derniers chiffres.

## 3. Énergie

```text
Centrale solaire : floor(20 × L × (11/10)^L)
Réacteur fusion  : floor(30 × L × ((105 + Énergie) / 100)^L)     si L > 0 et deutérium > 0
Satellite solaire: floor((Tmax + 140) / 5) par satellite
```

- Chaque mine consomme `floor(base × L × (11/10)^L)` : base 10 pour métal et cristal, 20 pour le deutérium.
- Un crawler actif consomme 50 énergie.
- Un crawler est actif dans la limite de `8 × (niveaux des trois mines)`. Un crawler au-delà ne produit rien et ne consomme rien.
- Le réacteur à fusion s'arrête dès que le deutérium tombe à zéro : `accruePlanet` coupe l'intervalle à l'instant exact d'épuisement.

Rendement :

```text
si consommée > produite : rendement = produite / consommée
sinon                   : rendement = 1
```

Pas de batterie, pas de stockage d'énergie, pas de malus au-delà du prorata.

## 4. Accumulation, plafond, jeu hors ligne

`accruePlanet(cat, planet, research, toMs, bonusBp)` :

- Calcule le taux net à l'instant courant.
- Découpe l'intervalle si une ressource atteint son plafond, ou si le deutérium d'une fusion atteint zéro.
- Accumule avec un **reste entier** (`accrue` : `(rate × elapsed + remainder) / 3 600 000`), ce qui rend l'opération additive.
- Ce qui dépasse le plafond est perdu et compté dans `overflowLost` (diagnostic, non hashé).
- Une ressource ne devient jamais négative : le deutérium d'une fusion est arrêté à zéro, pas poursuivi.

Le plafond vient de la table `storageCapacity` (niveaux 0 à 40) :

```text
capacité(L) = floor(2,5 × e^(20L/33)) × 5000
```

La table est précalculée dans `packages/data/src/capacity.ts` ; l'état ne calcule aucune exponentielle.

Conséquence audit : un saut de 90 jours et 90 accruals quotidiens doivent donner le même état, y compris au plafond. C'est la propriété testée par `verify:long` et les tests d'économie.

## 5. Bonus de rétention

Deux fenêtres, cumulables :

| Source | Bonus | Durée |
|---|---|---|
| Décret `production` | +10 % (1000 bp) | 24 h |
| Balise de retour (pack long) | +10 % (1000 bp) | 48 h |

- Réservés aux planètes de l'empire **joueur** ; les planètes IA gardent le taux de base (les hashes des runs 100 % IA restent stables).
- Le bonus ne s'applique qu'aux taux **positifs** : il n'accélère pas la consommation de deutérium d'une fusion.
- L'intervalle est coupé aux bornes exactes des fenêtres. Un décret qui expire à 14:00 ne bonifie pas le segment 13:00–15:00 en entier.
- Cumul maximal : +20 %. Le bonus est un point de base entier, appliqué en `floor` sur le taux déjà calculé.

## 6. Coûts

```text
coût(L) = floor(base × (num/den)^(L−1))
```

| Bâtiment | Facteur | Recherche | Facteur |
|---|---|---|---|
| Mine métal, mine deut, solaire | 3/2 | Énergie, Laser, Ion, Hyperespace, Plasma, Armes, Bouclier, Blindage, Ordinateur, Espionnage, Moteurs | 2/1 |
| Réacteur à fusion | 9/5 | — | — |
| Mine cristal | 31/20 | Astrophysique | 3/2, arrondi au multiple de 100 |
| Stockages, robotique, chantier, labo, nanite, terraformeur, silo, lune, phalange, porte | 2/1 | Graviton | 3/1, coût 0/0/0 |

Le coût est payé **au démarrage de l'ordre** (immédiatement pour une commande directe, à son tour pour une recherche en file). Une annulation rembourse 100 % du coût payé, même si l'ordre a déjà avancé.

## 7. Temps

```text
Bâtiment : floor((métal + cristal) × 3 600 000 / (D × (1 + Robotique) × 2^Nanite))
           D = 12 000 si niveau cible < 8, sinon 4 000

Recherche : floor((métal + cristal) × 3 600 000 / (1 800 × (1 + Labo effectif)))
            Graviton : 1 000 ms (valeur plancher)

Unité     : floor(structure × 3 600 000 / (4 000 × (1 + Chantier) × 2^Nanite)), minimum 1 ms
```

- Le laboratoire effectif est la **somme des laboratoires éligibles** (niveau ≥ minimum requis), limitée à `1 + niveau du Réseau de recherche intergalactique` ; sans IRN, c'est le **maximum** des laboratoires de l'empire.
- Le décret `research` réduit la durée de 20 %.
- Le tutoriel (`assist`) plafonne une commande à 6 000 ms.
- Le temps de bâtiment ne dépend pas du deutérium, seulement du métal + cristal.
- `unitTimeMs` utilise la **structure** de l'unité, pas son coût.

## 8. Flottes : carburant et portée

Distance (`math.ts`) :

```text
même galaxie, système différent : 2 700 + 95 × |Δsystème|
même système, position différente : 1 000 + 5 × |Δposition|
galaxie différente : 20 000 × |Δgalaxie|
même coordonnée : 5
```

Temps de vol, avec `V` = vitesse du vaisseau le plus lent et `p = speedPercent / 100` :

```text
T = 10 000 + 3 500 / p × √(10 × D / V)     (ms, arrondi demi-supérieur)
```

Carburant, payé en deutérium au départ :

```text
coût = floor(Σ count × fuel × D × (p × √(V_flotte / V_vaisseau) + 1)² / 35 000) + 1 unité
```

Le décret `fuel` réduit ce coût de 20 %. Un rappel rembourse le carburant correspondant au trajet restant, proportionnellement, une seule fois.

## 9. Exemples chiffrés (moteur, Tmax = 0 sauf mention)

| Cas | Résultat |
|---|---|
| Mine métal L1 | 49/h, 11 énergie |
| Mine métal L10 | 1 167/h, 259 énergie |
| Mine métal L20 | 6 054/h, 1 345 énergie |
| Mine cristal L10 | 778/h, 259 énergie |
| Deut L10 à Tmax 0 | 560/h, 518 énergie |
| Deut L10 à Tmax −40 / +60 / +240 | 622 / 466 / 186 par heure |
| Centrale solaire L10 / L20 / L30 | 518 / 2 690 / 10 469 énergie |
| Satellite à Tmax 50 | 38 énergie |
| Fusion L1, Énergie 3 | 32 énergie, 11 deut/h |
| Coût mine métal L10 | 2 306 métal / 576 cristal |
| Coût mine métal L20 | 133 010 / 33 252 |
| Coût mine métal L30 | 7 670 042 / 1 917 510 |
| Stockage L10 / L20 | 5 355 000 / 2 296 600 000 |
| Temps mine métal L10 (Robotique 1) | 1 296 900 ms ≈ 21,6 min |
| Temps mine métal L20 (Robotique 1) | 74 817 900 ms ≈ 20,8 h |
| Capitale de départ type (mines 3/2/0, solaire 3, Tmax 50) | 239 métal/h, 102 cristal/h, 0 deut/h, énergie 79/63 |
| Vol 5 000 de vitesse, 1 position d'écart (D = 1 005) | 4 972 104 ms ≈ 1,38 h |
| Vol 5 000, système voisin (D = 2 795) | 8 285 113 ms ≈ 2,30 h |
| Vol 5 000, galaxie voisine (D = 20 000) | 22 145 943 ms ≈ 6,15 h |

## 10. Écarts documentaires constatés (pas des bugs de code)

1. `packages/data/src/catalog.ts` commente « 30 métal et 15 cristal » alors que les valeurs sont **60/30** et que `MECANIQUES-OGAME.md` §2.1 dit 60/30. Le commentaire est périmé ; le code est correct.
2. `packages/data/src/research.ts` commente « 300 000 énergie » pour Graviton, alors que `rules.ts` exige **100 000 énergie nette** et que `MECANIQUES-OGAME.md` §4 dit 100 000. Le commentaire est périmé.
3. L'annexe de `MECANIQUES-OGAME.md` (≈ ligne 889) donne le satellite en `/6`, alors que §2.3 et le code utilisent `/5`. La ligne d'annexe et `QUESTIONS.md` Q12 sont périmées ; la valeur de référence est `/5`.
4. `QUESTIONS.md` Q11 décrit le plafond crawler comme `(métal+cristal+deut)×8` ; le code et §2.7 utilisent `8 × (niveaux des trois mines)`. La formulation est ambiguë, pas le code.

Ces quatre points sont à corriger dans les documents de conception, pas dans le moteur : les tests dorés verrouillent les valeurs actuelles.

## 11. Ce qu'il faut vérifier en priorité

- **Conservation** : sur un intervalle sans dépense, `ressources finales = initiales + taux × durée` à l'unité près, reste compris.
- **Additivité** : couper un intervalle en 2, 3 ou 90 morceaux donne le même état.
- **Plafond** : aucune ressource ne dépasse sa capacité, le surplus est dans `overflowLost`, et un retrait ultérieur repart du plafond.
- **Énergie** : jamais de production négative, jamais de mine à taux négatif, deutérium de fusion arrêté à zéro.
- **Bonus** : un décret expiré ne bonifie plus rien ; deux bonus ne dépassent pas +20 % ; les planètes IA ne reçoivent aucun bonus.
- **Coûts** : le coût affiché et le coût débité sont identiques ; une annulation rembourse exactement le coût payé.
