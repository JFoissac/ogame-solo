# Équilibrage du début de partie

Date : 2 décembre 2026. Branche `equilibrage-debut`, base `master 32e2139`.
Aucune migration : les sauvegardes `ruleset-2` gardent leurs constructions en
cours et reçoivent les nouveaux taux au tick suivant.

> Mise à jour du 3 décembre 2026 : les temps de construction et de recherche
> ne suivent plus les leviers ci-dessous. Voir D116 — diviseur unique 2 500
> (bâtiments) et 1 000 (recherches), sans accélérateur de début de partie.
> Les tableaux de temps de ce document restent historiques.

## Leviers retenus (bonus plats, courbe long terme conservée)

| Levier | Avant | Après |
|---|---|---|
| Production de base (hors mines) | 60 M / 30 C / 0 D par heure | **120 M / 90 C / 40 D** |
| Réacteur colonial | 0 énergie | **+80 énergie fixe par planète** |
| Cadeau quotidien | 30 min de production, sans plancher | plancher **1 500 M / 1 000 C / 500 D** |
| Recherches niveaux 1–3 | durée nominale | **durée ÷ 3** |
| Deutérium des recherches niveaux 1–3 | coût nominal | **coût ÷ 2** |
| Synthétiseur de deutérium | 20 E × L × 1,1^L | **15 E × L × 1,1^L** |
| Temps de construction | 12 000 sous le niveau 8, puis 4 000 | **12 000 ≤ 9, puis décroissance linéaire 12 000 → 4 000 du niveau 9 au 15, 4 000 au-delà** |

Le rapport de temps L9/L8 est **1,500** (coût ×1,5, diviseur inchangé 12 000), puis la décroissance reste progressive jusqu’au niveau 15.

Les ordres du jour gardent leur plancher 1 500 / 750 / 250, déjà plus généreux
que le cadeau ; il n'a pas été abaissé.

## Coûts, temps, production et énergie — niveaux 1 à 15

Température 40 °C, robotique 2. Les coûts et productions de mines sont
inchangés ; seuls les temps et l'énergie du synthé changent. La centrale gagne
+80 E fixes par planète (colonne « énergie produite »).

### Mine de métal

| Niv | Coût M/C/D | Temps av→ap | Métal/h | Énergie av→ap |
|---|---|---|---|---|
| 1 | 60/15/0 | 0.1 min | 49 | 11 |
| 2 | 90/22/0 | 0.2 min | 108 | 24 |
| 3 | 135/33/0 | 0.3 min | 179 | 39 |
| 4 | 202/50/0 | 0.4 min | 263 | 58 |
| 5 | 303/75/0 | 0.6 min | 362 | 80 |
| 6 | 455/113/0 | 0.9 min | 478 | 106 |
| 7 | 683/170/0 | 1.4 min | 613 | 136 |
| 8 | 1025/256/0 | 6.4 → **2.1 min** | 771 | 171 |
| 9 | 1537/384/0 | 9.6 → **3.2 min** | 954 | 212 |
| 10 | 2306/576/0 | 14.4 → **5.4 min** | 1167 | 259 |
| 11 | 3459/864/0 | 21.6 → **9.3 min** | 1412 | 313 |
| 12 | 5189/1297/0 | 32.4 → **16.2 min** | 1694 | 376 |
| 13 | 7784/1946/0 | 48.65 → **29.2 min** | 2019 | 448 |
| 14 | 11677/2919/0 | 72.98 → **54.7 min** | 2392 | 531 |
| 15 | 17515/4378/0 | 109.5 min | 2819 | 626 |

### Mine de cristal

| Niv | Coût M/C/D | Temps av→ap | Cristal/h | Énergie av→ap |
|---|---|---|---|---|
| 1 | 48/24/0 | 0.1 min | 33 | 11 |
| 2 | 74/37/0 | 0.2 min | 72 | 24 |
| 3 | 115/57/0 | 0.3 min | 119 | 39 |
| 4 | 178/89/0 | 0.4 min | 175 | 58 |
| 5 | 277/138/0 | 0.7 min | 241 | 80 |
| 6 | 429/214/0 | 1.1 min | 318 | 106 |
| 7 | 665/332/0 | 1.7 min | 409 | 136 |
| 8 | 1031/515/0 | 7.7 → **2.6 min** | 514 | 171 |
| 9 | 1599/799/0 | 12 → **4 min** | 636 | 212 |
| 10 | 2478/1239/0 | 18.6 → **7 min** | 778 | 259 |
| 11 | 3842/1921/0 | 28.8 → **12.3 min** | 941 | 313 |
| 12 | 5955/2977/0 | 44.7 → **22.3 min** | 1129 | 376 |
| 13 | 9230/4615/0 | 69.225 → **41.5 min** | 1346 | 448 |
| 14 | 14307/7153/0 | 107.3 → **80.5 min** | 1594 | 531 |
| 15 | 22176/11088/0 | 166.3 min | 1879 | 626 |

### Synthétiseur de deutérium

| Niv | Coût M/C/D | Temps av→ap | Deut/h (T=40) | Énergie av→ap |
|---|---|---|---|---|
| 1 | 225/75/0 | 0.5 min | 21 | 22 → **16** |
| 2 | 337/112/0 | 0.7 min | 46 | 48 → **36** |
| 3 | 506/168/0 | 1.1 min | 76 | 79 → **59** |
| 4 | 759/253/0 | 1.7 min | 112 | 117 → **87** |
| 5 | 1139/379/0 | 2.5 min | 154 | 161 → **120** |
| 6 | 1708/569/0 | 3.8 min | 204 | 212 → **159** |
| 7 | 2562/854/0 | 5.7 min | 261 | 272 → **204** |
| 8 | 3844/1281/0 | 25.6 → **8.5 min** | 329 | 342 → **257** |
| 9 | 5766/1922/0 | 38.4 → **12.8 min** | 407 | 424 → **318** |
| 10 | 8649/2883/0 | 57.7 → **21.6 min** | 497 | 518 → **389** |
| 11 | 12974/4324/0 | 86.5 → **37.1 min** | 602 | 627 → **470** |
| 12 | 19461/6487/0 | 129.7 → **64.9 min** | 723 | 753 → **564** |
| 13 | 29192/9730/0 | 194.61 → **116.8 min** | 861 | 897 → **673** |
| 14 | 43789/14596/0 | 291.925 → **218.9 min** | 1020 | 1063 → **797** |
| 15 | 65684/21894/0 | 437.9 min | 1203 | 1253 → **939** |

### Centrale solaire

| Niv | Coût M/C/D | Temps av→ap | Énergie produite av→ap | Énergie av→ap |
|---|---|---|---|---|
| 1 | 75/30/0 | 0.2 min | -58 → **102** | 0 |
| 2 | 112/45/0 | 0.3 min | -32 → **128** | 0 |
| 3 | 168/67/0 | 0.4 min | -1 → **159** | 0 |
| 4 | 253/101/0 | 0.6 min | 37 → **197** | 0 |
| 5 | 379/151/0 | 0.9 min | 81 → **241** | 0 |
| 6 | 569/227/0 | 1.3 min | 132 → **292** | 0 |
| 7 | 854/341/0 | 2 min | 192 → **352** | 0 |
| 8 | 1281/512/0 | 9 → **3 min** | 262 → **422** | 0 |
| 9 | 1922/768/0 | 13.4 → **4.5 min** | 344 → **504** | 0 |
| 10 | 2883/1153/0 | 20.2 → **7.6 min** | 438 → **598** | 0 |
| 11 | 4324/1729/0 | 30.3 → **13 min** | 547 → **707** | 0 |
| 12 | 6487/2594/0 | 45.4 → **22.7 min** | 673 → **833** | 0 |
| 13 | 9730/3892/0 | 68.11 → **40.9 min** | 817 → **977** | 0 |
| 14 | 14596/5838/0 | 102.17 → **76.6 min** | 983 → **1143** | 0 |
| 15 | 21894/8757/0 | 153.3 min | 1173 → **1333** | 0 |

### Recherches de bas niveau

| Techno | Niv | Coût M/C/D av→ap | Durée labo 1 av→ap |
|---|---|---|---|
| Énergie | 1 | 0/800/400 → 0/800/**200** | 13,3 → **4,4 min** |
| Énergie | 2 | 0/1600/800 → 0/1600/**400** | 26,7 → **8,9 min** |
| Énergie | 3 | 0/3200/1600 → 0/3200/**800** | 53,3 → **17,8 min** |
| Énergie | 4 | inchangé 0/6400/3200 | 106,7 min |
| Combustion | 1 | 400/0/600 → 400/0/**300** | 6,7 → **2,2 min** |
| Combustion | 2 | 800/0/1200 → 800/0/**600** | 13,3 → **4,4 min** |
| Combustion | 3 | 1600/0/2400 → 1600/0/**1200** | 26,7 → **8,9 min** |
| Ordinateur | 1 | 0/400/600 → 0/400/**300** | 6,7 → **2,2 min** |
| Ordinateur | 2 | 0/800/1200 → 0/800/**600** | 13,3 → **4,4 min** |
| Ordinateur | 3 | 0/1600/2400 → 0/1600/**1200** | 26,7 → **8,9 min** |

Le niveau 4 reprend le coût et la durée nominaux.

## Frise mesurée (monde neuf, sans cadeau quotidien)

Ordre guidé : métal 4/5, cristal 3, solaire 4/5, laboratoire 1, puis Énergie 1,
Combustion 1, Ordinateur 1, puis métal 6, cristal 4, solaire 6, deut 1/2,
métal 7/8, cristal 5.

| Instant | Étape | Attente ressources |
|---|---|---|
| 0,6–5,7 min | métal 5, cristal 3, solaire 5, laboratoire 1 | 0 |
| 5,7 min | Énergie 1 **lancée** | 0 |
| 10,2 min | Énergie 1 terminée | 0 |
| 12,4 min | Combustion 1 terminée | 0 |
| 14,6 min | Ordinateur 1 terminée | 0 |
| 16,0–20,6 min | métal 6, cristal 4, solaire 6, deut 1/2 | 0 |
| 22,7 min | métal 7 | 0 |
| 36,7 min | métal 8 | 10,8 min |
| 53,8 min | cristal 5 | 16,0 min |

Résultat : **Énergie 1 lancée à 5,7 min**, les trois premières recherches
terminées à 14,6 min, **14 niveaux de bâtiment** et 3 recherches en moins de
55 min, attente maximale **16,0 min** (≤ 30), **aucun déficit énergétique**
après chaque étape. Le cadeau quotidien (plancher 1 500/1 000/500) ne peut
qu'accélérer cette frise ; il n'est pas compté ici.

## Porte décennale

`pnpm verify:decade` : **PASS** sur les deux graines.

| Graine | Hash | Combats 10 ans | Planètes an 10 | Déficit final |
|---|---|---:|---:|---:|
| 7 | `f2f24fb8ede0ddb4` | 2 581 (avant 1 814) | 32 | 0 |
| 42 | `733044b1fd39a765` | 2 983 (avant 2 119) | 32 | 0 |

Combats par an (années 4–10) : graine 7 `258/263/264/260/258/253/256`,
graine 42 `313/310/300/258/260/261/237`. L'A/B directeur donne −728 combats
sur la graine 7 et 0 sur la 42 (il reste neutre à négatif, sans régression des
seuils).

## Risques / non couverts

- Le synthétiseur de deutérium reste plus lent que la cible 10 min aux niveaux
  9–12 à cause de son coût ; c'est documenté, pas masqué.
- La production de base au deutérium impose un cas de fusion à deutérium nul :
  le taux effectif (base − consommation fusion) est appliqué pour qu'un saut
  de 10 jours reste identique à 10 sauts quotidiens.
- Les hashes 30 j / 90 j / 7 j et le scénario joueur sont régénérés ; les
  audits qui les citent sont mis à jour dans le même commit.
