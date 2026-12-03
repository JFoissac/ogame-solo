# OGame solo 3D — dossier de conception

Version 1 — 28/11/2026. Recherche mécanique, formules, adaptation solo et architecture technique.

But : recréer OGame pour y jouer seul, avec des animations Three.js, sans serveur ni autre joueur.

---

## 0. Résumé exécutif

OGame est un jeu de gestion spatiale persistant en temps réel. La boucle est simple : produire des ressources, construire des mines et des laboratoires, rechercher des technologies, construire une flotte, puis attaquer, coloniser et explorer. Sa vraie particularité est le Temps : les files d'attente durent des heures ou des jours, et le monde continue quand on est déconnecté.

Pour un jeu solo, il faut garder cette boucle et ces formules, mais changer trois choses :

1. Compresser le temps (vitesse réglable, pause, avance rapide).
2. Remplacer les autres joueurs par des empires IA et des événements PvE.
3. Ajouter une campagne et des objectifs, sinon le jeu devient un tableur sans fin.

La 3D a un rôle précis : rendre lisibles et spectaculaires trois écrans — la galaxie, le système solaire et le combat. Le reste (bâtiments, recherche, flotte) reste une interface de gestion, pas de la 3D inutile.

Stack recommandée : Vite + TypeScript strict + React pour l'interface + Three.js pour la scène. La simulation est un moteur pur TypeScript, sans DOM, testable et déterministe. La sauvegarde est locale (IndexedDB + export JSON).

Périmètre du MVP : économie, bâtiments, 17 recherches, vaisseaux, défenses, flottes, combat, colonisation, expéditions, lunes, IA. Lifeforms est une extension après le MVP.

---

## 1. Comprendre OGame

### 1.1 La boucle

1. Les mines produisent du métal, du cristal et du deutérium en continu.
2. Les ressources paient des bâtiments, des recherches, des vaisseaux et des défenses.
3. Les bâtiments et recherches débloquent des vaisseaux plus gros.
4. La flotte permet de raid, transporter, coloniser, recycler et explorer.
5. Les colonies multiplient la production ; les lunes donnent la phalange et le saut.
6. Les combats produisent des débris, parfois une lune, et des ressources pillées.

Le jeu n'a pas de fin. La progression est exponentielle : chaque niveau de mine coûte 1,5× le précédent mais produit environ 1,1× plus par niveau, ce qui crée une courbe de croissance très forte sur la durée.

### 1.2 Les trois échelles

- Galaxie : 1 à 9 galaxies (selon l'univers), 499 systèmes par galaxie, 15 positions par système, plus la position 16 (espace profond) pour les expéditions.
- Système solaire : le soleil, les planètes, les lunes, les champs de débris.
- Planète : les bâtiments, les mines, le chantier, les défenses.

### 1.3 Ce qui rend OGame difficile à jouer seul

- Les timers sont réels : une recherche peut prendre 3 jours.
- Le PvP est le moteur principal : sans adversaires, le raid n'a plus de cible.
- La progression est infinie et sans scénario.
- Beaucoup de mécaniques (alliances, marché, dark matter, officiers) n'ont aucun sens en solo.

La section 11 propose une adaptation complète.

---

## 2. Économie

### 2.1 Ressources

Quatre valeurs :

- Métal : construction, vaisseaux, défenses.
- Cristal : construction, recherche, vaisseaux.
- Deutérium : carburant, recherche avancée, vaisseaux lourds.
- Énergie : ce n'est pas une ressource stockable ; c'est un flux produit et consommé en permanence. Une mine sans énergie ralentit.

Il existe aussi la production de base : 120 métal/h, 90 cristal/h et 40 deutérium/h même sans mine (univers redesign). Elle n'est pas coupée par le manque d'énergie.

### 2.2 Production des mines

Formules par heure, avant bonus :

```text
Métal    = 45 × L × 1,1^L
Cristal  = 30 × L × 1,1^L
Deut     = 15 × L × 1,1^L × (1,44 − 0,004 × Tmax)
```

`L` est le niveau de la mine, `Tmax` la température maximale de la planète en °C. Le facteur deutérium est la version redesign ; certains univers utilisent encore `1,28 − 0,002 × T`. Le froid augmente le deutérium.

Le résultat est arrondi à l'inférieur. Les bonus s'appliquent ensuite :

```text
Métal   × (1 + 0,01   × Plasma) × (1 + bonus_crawler) × bonus_classe × bonus_lifeform
Cristal × (1 + 0,0066 × Plasma) × (1 + bonus_crawler) × bonus_classe × bonus_lifeform
Deut    × (1 + 0,0033 × Plasma) × (1 + bonus_crawler) × bonus_classe × bonus_lifeform
```

La technologie Plasma donne +1 % métal, +0,66 % cristal et +0,33 % deutérium par niveau.

### 2.3 Énergie

Consommation des mines :

```text
Mine de métal    : 10 × L × 1,1^L
Mine de cristal  : 10 × L × 1,1^L
Synthétiseur deut: 15 × L × 1,1^L
```

Production :

```text
Réacteur colonial: 80 énergie fixe par planète
Centrale solaire : 20 × L × 1,1^L
Réacteur fusion  : 30 × L × (1,05 + 0,01 × Énergie)^L
Satellite solaire: floor((Tmax + 140) / 5)   // redesign
```

Le réacteur à fusion consomme aussi `10 × L × 1,1^L` deutérium par heure. S'il n'y a plus de deutérium, il s'arrête.

Si la production d'énergie est inférieure à la consommation, toutes les mines tournent au prorata :

```text
rendement = énergie_produite / énergie_consommée
production_mine = production_nominale × rendement
```

La production de base (120 métal, 90 cristal, 40 deutérium) n'est pas affectée. Les crawlers consomment 50 énergie chacun.

### 2.4 Coûts

Formule générale :

```text
coût(L) = floor(base × facteur^(L−1))
```

Facteurs :

- 1,5 : mine de métal, synthétiseur de deutérium, centrale solaire.
- 1,6 : mine de cristal.
- 1,8 : réacteur à fusion.
- 2,0 : la plupart des bâtiments, recherches, vaisseaux et défenses.
- 1,5 : astrophysique, arrondie au multiple de 100 le plus proche.
- 3,0 : graviton.

### 2.5 Temps de construction

```text
Bâtiment (heures) = (métal + cristal) / (2 500 × (1 + Robotique) × 2^Nanites) / vitesse_univers

Vaisseau/défense (heures) = structure / (4000 × (1 + Chantier) × 2^Nanites) / vitesse_univers

Recherche (heures) = (métal + cristal) / (1000 × (1 + niveau_labo_total)) / vitesse_univers
  Deutérium du coût ÷ 2 aux niveaux 1-3 (coût seulement).
```

Le deutérium ne compte pas dans le temps. Le réseau de laboratoires (IRN) ajoute les niveaux des labos reliés.

### 2.6 Stockage

```text
capacité(L) = floor(2,5 × e^(20 × L / 33)) × 5000
```

Niveau 0 : 10 000. Niveau 1 : 20 000. Niveau 10 : 5 355 000. Niveau 15 : environ 24,5 M. La capacité est la même pour les trois ressources. Quand le stockage est plein, la mine correspondante s'arrête.

### 2.7 Crawlers

Chaque crawler actif donne +0,02 % de production aux trois mines. Le nombre actif est plafonné à :

```text
actifs_max = (niveau mine métal + niveau mine cristal + niveau synthé deut) × 8
```

Le Collecteur augmente ce plafond de 50 % et le bonus par crawler à 0,03 %. Le bonus total est plafonné à +50 %. Chaque crawler actif consomme 50 énergie.

---

## 3. Bâtiments

Chaque niveau occupe un champ de la planète. La planète mère fait 163 champs ; les colonies varient selon la position.

| Bâtiment | Base M / C / D | Facteur | Prérequis | Effet |
|---|---:|---:|---|---|
| Mine de métal | 60 / 15 / 0 | 1,5 | — | Production métal |
| Mine de cristal | 48 / 24 / 0 | 1,6 | — | Production cristal |
| Synthé deutérium | 225 / 75 / 0 | 1,5 | — | Production deutérium |
| Centrale solaire | 75 / 30 / 0 | 1,5 | — | Énergie |
| Réacteur fusion | 900 / 360 / 180 | 1,8 | Synthé deut 5, Énergie 3 | Énergie, consomme du deut |
| Stockage métal | 1 000 / 0 / 0 | 2 | — | Capacité métal |
| Stockage cristal | 1 000 / 500 / 0 | 2 | — | Capacité cristal |
| Tank deutérium | 1 000 / 1 000 / 0 | 2 | — | Capacité deutérium |
| Usine robotique | 400 / 120 / 200 | 2 | — | Temps bâtiment / (1+R) |
| Chantier spatial | 400 / 200 / 100 | 2 | Robotique 2 | Temps vaisseaux / (1+S) |
| Laboratoire | 200 / 400 / 200 | 2 | — | Temps recherche / (1+L) |
| Usine nanites | 1 000 000 / 500 000 / 100 000 | 2 | Robotique 10, Ordinateur 10 | Temps / 2^N |
| Terraformer | 0 / 50 000 / 100 | 2 | Nanites 1, Énergie 12 | +5 champs |
| Silo à missiles | 20 000 / 20 000 / 1 000 | 2 | Chantier 1* | Stocke les missiles |
| Base lunaire | 20 000 / 40 000 / 20 000 | 2 | Lune | +3 champs, en occupe 1 |
| Phalange | 20 000 / 40 000 / 20 000 | 2 | Base lunaire 1 | Portée L²−1 systèmes |
| Porte spatiale | 2 000 000 / 4 000 000 / 2 000 000 | 2 | Base lunaire 1, Hyperespace 7 | Saut instantané, recharge 1 h |

\* Prérequis à revérifier dans le jeu actuel ; les valeurs de base et les facteurs sont stables.

Notes :

- Les missiles (interplanétaires et anti-ballistiques) ne servent qu'au PvP ; on peut les couper en solo.
- Le dépôt d'alliance a été retiré du catalogue solo : sans alliance jouable, il ne sert à rien.
- La phalange et la porte spatiale gardent un intérêt si les lunes et les IA existent.
- Les bâtiments Lifeform ne consomment pas de champs.

---

## 4. Recherche

16 technologies. Coût de base et prérequis :

| Technologie | Base M / C / D | Labo | Autres prérequis | Effet |
|---|---:|---:|---|---|
| Énergie | 0 / 800 / 400 | 1 | — | Bonus réacteur fusion |
| Laser | 200 / 100 / 0 | 1 | Énergie 2 | Déblocages |
| Ion | 1 000 / 300 / 100 | 4 | Laser 5, Énergie 4 | Déconstruction −4 %/niveau |
| Hyperespace | 0 / 4 000 / 2 000 | 7 | Énergie 5, Bouclier 5 | +5 % capacité de soute/niveau (selon version) |
| Plasma | 2 000 / 4 000 / 1 000 | 4 | Énergie 8, Laser 10, Ion 5 | +1 % métal, +0,66 % cristal, +0,33 % deut |
| Combustion | 400 / 0 / 600 | 1 | Énergie 1 | +10 % vitesse des vaisseaux combustion/niveau |
| Impulsion | 2 000 / 4 000 / 600 | 2 | Énergie 1 | +20 % vitesse des vaisseaux impulsion/niveau |
| Hyperdrive | 10 000 / 20 000 / 6 000 | 7 | Hyperespace 3 | +30 % vitesse des vaisseaux hyperespace/niveau |
| Espionnage | 200 / 1 000 / 200 | 3 | — | Rapport d'espionnage plus précis |
| Ordinateur | 0 / 400 / 600 | 1 | — | +1 slot de flotte/niveau |
| Astrophysique | 4 000 / 8 000 / 4 000 | 2 | Espionnage 4, Impulsion 3 | Colonies et expéditions |
| Réseau IRN | 240 000 / 400 000 / 160 000 | 10 | Ordinateur 8, Hyperespace 8 | Relie les labos |
| Graviton | 0 / 0 / 0 | 12 | 100 000 énergie nette | Débloque l'Étoile de la mort |
| Armes | 800 / 200 / 0 | 4 | — | +10 % attaque/niveau |
| Bouclier | 200 / 600 / 0 | 6 | Énergie 3 | +10 % bouclier/niveau |
| Blindage | 1 000 / 0 / 0 | 2 | — | +10 % coque/niveau |

Effets de combat :

```text
Attaque  = base × (1 + 0,10 × Armes)
Bouclier = base × (1 + 0,10 × Bouclier)
Coque    = (structure / 10) × (1 + 0,10 × Blindage)
```

Déblocages importants :

- Hyperespace 3 → hyperdrive et vaisseaux lourds.
- Laser 12 → croiseur de bataille.
- Graviton 1 → Étoile de la mort.
- Astrophysique → colonies et expéditions.

---

## 5. Vaisseaux

### 5.1 Civils

| Vaisseau | Coût M / C / D | Structure | Bouclier | Arme | Soute | Vitesse | Carburant | Prérequis |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Petit transporteur | 2 000 / 2 000 / 0 | 4 000 | 10 | 5 | 5 000 | 5 000 (10 000) | 10 (20) | Chantier 2, Combustion 2 |
| Grand transporteur | 6 000 / 6 000 / 0 | 12 000 | 25 | 5 | 25 000 | 7 500 | 50 | Chantier 4, Combustion 6 |
| Vaisseau colon | 10 000 / 20 000 / 10 000 | 30 000 | 100 | 50 | 7 500 | 2 500 | 1 000 | Chantier 4, Impulsion 3 |
| Recycleur | 10 000 / 6 000 / 2 000 | 16 000 | 10 | 1 | 20 000 | 2 000 (6 000) | 300 | Chantier 4, Combustion 6, Bouclier 2 |
| Sonde espionnage | 0 / 1 000 / 0 | 1 000 | 0,01 | 0,01 | 5 | 100 000 000 | 1 | Chantier 3, Combustion 3, Espionnage 2 |
| Satellite solaire | 0 / 2 000 / 500 | 2 000 | 1 | 1 | 0 | 0 | 0 | Chantier 1 |
| Crawler | 2 000 / 2 000 / 1 000 | 4 000 | 1 | 1 | 0 | 0 | 0 | Chantier 5, Combustion 4, Blindage 4, Laser 4 |
| Pathfinder | 8 000 / 15 000 / 8 000 | 23 000 | 100 | 200 | 10 000 | 12 000 | 300 | Chantier 5, Hyperdrive 2 |

### 5.2 Combat

| Vaisseau | Coût M / C / D | Structure | Bouclier | Arme | Soute | Vitesse | Carburant | Prérequis |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Chasseur léger | 3 000 / 1 000 / 0 | 4 000 | 10 | 50 | 50 | 12 500 | 20 | Chantier 1, Combustion 1 |
| Chasseur lourd | 6 000 / 4 000 / 0 | 10 000 | 25 | 150 | 100 | 10 000 | 75 | Chantier 3, Impulsion 2, Blindage 2 |
| Croiseur | 20 000 / 7 000 / 2 000 | 27 000 | 50 | 400 | 800 | 15 000 | 300 | Chantier 5, Impulsion 4, Ion 2 |
| Cuirassé | 45 000 / 15 000 / 0 | 60 000 | 200 | 1 000 | 1 500 | 10 000 | 500 | Chantier 7, Hyperdrive 4 |
| Croiseur de bataille | 30 000 / 40 000 / 15 000 | 70 000 | 400 | 700 | 750 | 10 000 | 250 | Chantier 8, Hyperdrive 5, Hyperespace 5, Laser 12 |
| Bombardier | 50 000 / 25 000 / 15 000 | 75 000 | 500 | 1 000 | 500 | 4 000 (5 000) | 700 | Chantier 8, Impulsion 6, Plasma 5 |
| Destructeur | 60 000 / 50 000 / 15 000 | 110 000 | 500 | 2 000 | 2 000 | 5 000 | 1 000 | Chantier 9, Hyperdrive 6, Hyperespace 5 |
| Étoile de la mort | 5 000 000 / 4 000 000 / 1 000 000 | 9 000 000 | 50 000 | 200 000 | 1 000 000 | 100 | 1 | Chantier 12, Hyperdrive 7, Hyperespace 6, Graviton 1 |
| Reaper | 85 000 / 55 000 / 20 000 | 140 000 | 700 | 2 800 | 7 000 | 7 000 | 900 | Chantier 10, Hyperdrive 7, Hyperespace 6, Bouclier 6 |

Variantes selon les sources : Pathfinder (soute 10 000 ou 12 000, vitesse 10 000 ou 12 000), Reaper (soute 7 000 ou 10 000, vitesse 7 000 ou 12 000, carburant 900 ou 1 100), carburant du Bombardier 700 ou 1 000. Centraliser ces valeurs dans un seul fichier de données et les valider sur le jeu live avant équilibrage.

### 5.3 Vitesse réelle

```text
vitesse = vitesse_base × (1 + 0,10 × Combustion)   // moteur combustion
vitesse = vitesse_base × (1 + 0,20 × Impulsion)    // moteur impulsion
vitesse = vitesse_base × (1 + 0,30 × Hyperdrive)   // moteur hyperespace
```

La flotte avance à la vitesse du vaisseau le plus lent. Certains vaisseaux changent de moteur à un seuil : petit transporteur à Impulsion 5, bombardier à Hyperdrive 8, recycleur à Impulsion 17 puis Hyperdrive 15.

---

## 6. Défenses

| Défense | Coût M / C / D | Structure | Bouclier | Arme | Prérequis |
|---|---:|---:|---:|---:|---|
| Lance-missiles | 2 000 / 0 / 0 | 2 000 | 20 | 80 | Chantier 1, Robotique 2 |
| Laser léger | 1 500 / 500 / 0 | 2 000 | 25 | 100 | Chantier 2, Énergie 2, Laser 3 |
| Laser lourd | 6 000 / 2 000 / 0 | 8 000 | 100 | 250 | Chantier 4, Énergie 3, Laser 6 |
| Canon ionique | 5 000 / 3 000 / 0 | 8 000 | 500 | 150 | Chantier 4, Énergie 4, Laser 5, Ion 4 |
| Canon Gauss | 20 000 / 15 000 / 2 000 | 35 000 | 200 | 1 100 | Chantier 6, Énergie 6, Armes 3, Bouclier 1 |
| Tourelle plasma | 50 000 / 50 000 / 30 000 | 100 000 | 300 | 3 000 | Chantier 8, Énergie 8, Laser 10, Ion 5, Plasma 7 |
| Petit dôme | 10 000 / 10 000 / 0 | 20 000 | 2 000 | 1 | Chantier 1, Bouclier 2 |
| Grand dôme | 50 000 / 50 000 / 0 | 100 000 | 10 000 | 1 | Chantier 6, Bouclier 6 |
| Sentinelle orbitale cinétique | 8 000 000 / 6 000 000 / 3 000 000 | 14 000 000 | 35 000 | 120 000 | Chantier 12, Nanites 2, Silo 6, Armes 12, Bouclier 10, Blindage 12, Ordinateur 10, Plasma 7, Hyperespace 6, Balistique Orbitale 5, Propulsion Cinétique Hypervéloce 3 |

Règles :

- Un seul petit dôme et un seul grand dôme par planète.
- Trois Sentinelles orbitales cinétiques au maximum par planète.
- Les défenses ne bougent pas et ne peuvent pas être recyclées.
- Après un combat, chaque défense détruite a 70 % de chances d'être reconstruite gratuitement. Les missiles interplanétaires empêchent cette reconstruction.
- Les défenses ne produisent pas de champ de débris.

Missiles :

- Anti-balistique : 8 000 métal, 0 cristal, 2 000 deut.
- Interplanétaire : 12 500 métal, 2 500 cristal, 10 000 deut, 12 000 dégâts aux défenses.

---

## 7. Combat

### 7.1 Déroulement

Un combat dure au maximum 6 rounds. Chaque unité vivante tire une fois par round sur une cible ennemie choisie au hasard. Les unités détruites pendant le round tirent quand même avant d'être retirées à la fin du round.

Pour chaque tir :

```text
W = attaque de l'attaquant
S = bouclier actuel de la cible
H = coque actuelle de la cible

si W < 0,01 × S        → ricochet, aucun dégât
sinon si W < S         → S = S − W, coque intacte
sinon                  → coque = coque − (W − S), S = 0
```

À la fin de chaque round, les boucliers reviennent à leur valeur maximale ; la coque ne se régénère pas.

### 7.2 Explosion

Dès que la coque passe sous 70 % de sa valeur initiale, chaque nouveau tir sur l'unité déclenche un jet d'explosion :

```text
probabilité = 1 − coque_actuelle / coque_max
```

Si le jet réussit, l'unité est détruite. Le jet a lieu à chaque tir, pas une fois par round. C'est ce qui rend les essaims de petits tirs dangereux pour les unités blessées.

### 7.3 Tir rapide

Certaines unités ont un facteur de tir rapide `RF` contre un type de cible. Après un tir, elles ont une chance de tirer à nouveau sur une nouvelle cible :

```text
probabilité = 1 − 1 / RF
```

Exemples :

- Croiseur contre chasseur léger : RF 6 → 83 % de re-tirer.
- Croiseur contre lance-missiles : RF 10 → 90 %.
- Étoile de la mort contre chasseur léger : RF 200 → 99,5 %.
- Étoile de la mort contre sonde : RF 1 250.

Table des tirs rapides non nuls (attaquant → cible) :

```text
Petit transporteur : sonde 5, satellite 5, crawler 5
Grand transporteur : sonde 5, satellite 5, crawler 5
Chasseur léger     : sonde 5, satellite 5, crawler 5
Chasseur lourd     : petit transporteur 3, sonde 5, satellite 5, crawler 5
Croiseur           : chasseur léger 6, sonde 5, satellite 5, crawler 5, lance-missiles 10
Cuirassé           : sonde 5, satellite 5, crawler 5, pathfinder 5
Croiseur de bataille: petit transporteur 3, grand transporteur 3, chasseur lourd 4,
                      croiseur 4, cuirassé 7, sonde 5, satellite 5, crawler 5
Bombardier         : lance-missiles 20, laser léger 20, laser lourd 10, canon ionique 10,
                      canon Gauss 5, plasma 5, sonde 5, satellite 5, crawler 5,
                      reaper 4, étoile de la mort 25
Destructeur        : croiseur de bataille 2, laser léger 10, sonde 5, satellite 5,
                      crawler 5, reaper 3, étoile de la mort 5
Étoile de la mort  : chasseur léger 200, chasseur lourd 100, croiseur 33, cuirassé 30,
                      croiseur de bataille 15, bombardier 25, destructeur 5, reaper 10,
                      pathfinder 30, petit transporteur 250, grand transporteur 250,
                      vaisseau colon 250, recycleur 250, sonde 1 250, satellite 1 250,
                      crawler 1 250, lance-missiles 200, laser léger 200, laser lourd 100,
                      canon ionique 100, canon Gauss 50, sentinelle orbitale 5
Reaper             : cuirassé 7, bombardier 4, destructeur 3, canon ionique 2,
                      sonde 5, satellite 5, crawler 5, étoile de la mort 10
Pathfinder         : chasseur léger 3, chasseur lourd 2, croiseur 3, sonde 5,
                      satellite 5, crawler 5
Sentinelle orbitale: sonde 250, satellite 250, chasseur léger 40, chasseur lourd 25,
                      croiseur 15, cuirassé 8, croiseur de bataille 8, bombardier 5,
                      destructeur 5
```

### 7.4 Résultat

- Attaquant victorieux : il pille les ressources de la planète.
- Défenseur victorieux : la flotte attaquante est détruite.
- Match nul après 6 rounds : la flotte attaquante rentre sans piller.

Butin :

1. Remplir jusqu'à 1/3 de la soute avec du métal.
2. Remplir jusqu'à la moitié du reste avec du cristal.
3. Remplir le reste avec du deutérium.
4. S'il reste de la place, la moitié avec du métal.
5. Le reste avec du cristal.

Le butin est plafonné à 50 % de chaque ressource (75 % ou 100 % selon le rang/honneur). En solo, on peut fixer 50 % partout, ou moduler selon la difficulté.

### 7.5 Débris et lune

- Les vaisseaux détruits laissent 30 % de leur coût en métal et 30 % en cristal (pourcentage d'univers standard).
- Les défenses ne laissent rien.
- Le deutérium n'est jamais dans les débris par défaut.
- Chance de lune : `min(débris / 100 000, 20) %`.
- Une lune fait au minimum 8 366 km si la chance de 20 % est atteinte ; sinon taille aléatoire.
- Une seule lune par planète.

### 7.6 Limite d'implémentation

Le combat officiel utilise un générateur aléatoire et n'est pas documenté au bit près. Les simulateurs communautaires reproduisent le comportement statistique. Pour un jeu solo, on implémente le modèle ci-dessus avec un RNG seedé, on enregistre chaque tir dans un journal, et on rejoue ce journal en 3D. Au-delà de 2 000 unités par camp, on bascule sur une résolution agrégée par type pour éviter de bloquer le navigateur.

---

## 8. Flottes

### 8.1 Distance

```text
Même galaxie, système différent : 2 700 + 95 × |Δ système|
Même système, position différente : 1 000 + 5 × |Δ position|
Même position (planète ↔ lune, débris) : 5
Galaxies différentes : 20 000 × |Δ galaxie|
```

### 8.2 Temps de vol

```text
T (secondes) = round((10 + (3 500 / p) × sqrt(D × 10 / V)) / vitesse_univers)
```

`p` est la fraction de vitesse (0,1 à 1,0), `D` la distance, `V` la vitesse du vaisseau le plus lent. Exemple : petit transporteur à 10 000, distance 1 005 (une position voisine), 100 % → 3 519 s, soit environ 59 minutes. À 10 %, dix fois plus.

### 8.3 Carburant

```text
coût = floor(Σ [n_i × carburant_i × D / 35 000 × (p × sqrt(V_flotte / V_i) + 1)²]) + 1
```

Le carburant est débité au départ, même en cas de rappel. Un stationnement récupère la moitié du carburant à l'arrivée.

### 8.4 Slots et missions

- Slots de flotte : 1 + niveau Ordinateur. Le Général en ajoute 2.
- Missions : attaque, transport, stationnement, espionnage, colonisation, recyclage, expédition, destruction de lune, ACS (hors solo).
- La flotte peut être rappelée ; le carburant est perdu.
- Une flotte en vol occupe un slot jusqu'à son retour.

---

## 9. Expansion

### 9.1 Astrophysique

```text
Colonies max = floor((Astrophysique + 1) / 2)
Slots d'expédition = floor(Astrophysique / 3) + 1
```

Prérequis par position :

```text
Positions 4 à 12 : Astrophysique 1
Positions 3 et 13 : Astrophysique 4
Positions 2 et 14 : Astrophysique 6
Positions 1 et 15 : Astrophysique 8
```

### 9.2 Planètes

- Planète mère : 163 champs.
- Les colonies ont des champs et des températures liés à leur position.
- Les positions 1 à 3 ont un bonus de cristal ; 6 à 10 un bonus de métal ; 13 à 15 le meilleur deutérium.
- Les plus grosses planètes sont autour des positions 7 à 9.
- Le Terraformer ajoute 5 champs par niveau mais en occupe 1.
- Chaque bâtiment occupe 1 champ.

Repères de champs :

```text
Position 1  : 96 à 172 champs, 220 à 260 °C
Position 8  : 156 à 252 champs, 30 à 70 °C
Position 15 : 90 à 164 champs, −130 à −90 °C
```

### 9.3 Lunes

- Chance : `min(débris / 100 000, 20) %`.
- Base lunaire : +3 champs par niveau, en occupe 1.
- Phalange : portée `L² − 1` systèmes, 5 000 deut par scan.
- Porte spatiale : saut instantané entre deux lunes, recharge 1 h.
- Destruction de lune : formule à base d'étoiles de la mort et du diamètre ; optionnelle en solo.

### 9.4 Expéditions

- Cible : position 16 d'un système.
- Durée de maintien : au moins 1 h, jusqu'à Astrophysique heures.
- Résultats : ressources, vaisseaux, matière noire (dark matter), marchand, pirates, aliens, perte totale, retard/avance.
- Les pirates ont des technologies 3 niveaux en dessous des vôtres ; les aliens 3 niveaux au-dessus.
- Les gains dépendent de la valeur d'expédition de la flotte et du score du premier joueur.
- En solo, on remplace le score du premier joueur par un plafond lié au score du joueur ou au niveau de difficulté.

---

## 10. Classes et Lifeforms

### 10.1 Classes

| Classe | Bonus principal | Style |
|---|---|---|
| Collecteur | +25 % production, +10 % énergie, +100 % vitesse transporteurs, +25 % soute | Mineur |
| Général | +100 % vitesse vaisseaux de combat, −50 % carburant, +2 recherches de combat, +2 slots | Raider |
| Découvreur | +2 slots d'expédition, +50 % récompenses d'expédition, −25 % temps de recherche, +10 % champs | Explorateur |

En solo, on peut choisir une classe au départ et la changer avec un coût, ou supprimer le coût.

### 10.2 Lifeforms

Extension majeure introduite avec la version 9. Quatre espèces : Humains, Rock'tal, Mecha, Kaelesh. Chaque espèce a 18 technologies réparties en 3 tiers, des bâtiments dédiés, de la population et des artefacts.

Règles clés :

- Les bâtiments Lifeform ne consomment pas de champs.
- La population débloque les tiers ; ce n'est pas une monnaie.
- Les bonus des bâtiments sont planétaires ; ceux des recherches sont impériaux.
- Les humains sont la première espèce disponible ; les autres se découvrent par exploration.
- Les artefacts permettent de choisir un emplacement de recherche.
- Changement d'espèce : cooldown de 48 h, population à reconstruire.

Pour le MVP : ne pas implémenter Lifeforms. Prévoir les points d'extension dans le modèle de données ( `lifeform`, `population`, `artefacts` ) et ajouter l'extension quand l'économie de base est stable.

---

## 11. Mode simulation persistante

### 11.1 Le principe

On ne fait pas une campagne accélérée. On garde le rythme OGame :

- Temps réel ×1 par défaut.
- Une partie dure des mois ou des années.
- Le joueur se connecte quelques minutes par jour.
- Le monde continue quand le jeu est fermé.
- Les IA se développent, se battent entre elles et peuvent attaquer le joueur hors ligne.
- Les menus restent le cœur du jeu ; la 3D sert à lire la carte et les combats.

Le détail technique est dans [IA-ET-SIMULATION-PERSISTANTE.md](IA-ET-SIMULATION-PERSISTANTE.md).

### 11.2 Le temps

- Horloge en secondes de jeu, vitesse ×1 par défaut.
- Une option ×2 ou ×5 peut exister pour les tests, mais ce n'est pas le mode normal.
- Pas de pause permanente : le monde doit vivre. Le mode vacances met le monde en pause pour le joueur, avec un cooldown.
- Quand le joueur est absent, le serveur continue de tourner 24/7. Les attaques sont résolues normalement. Au retour, un écran « Pendant votre absence » donne la chronologie, les combats, les pertes et les gains.
  - V1 (D114) : popup « Rapport de retour » après 4 h d'inactivité (onglet ouvert) ou 4 jours après fermeture de l'onglet (ressources nettes, files terminées, unités, combats, améliorations finançables). La chronologie complète reste à faire.
- Au redémarrage du serveur, on rattrape par événements, pas par ticks : production analytique jusqu'au prochain événement, puis application.
- Le joueur peut protéger sa flotte avant de fermer (fleetsave), comme dans OGame.

### 11.3 Les IA

- 10 empires, 5 personnalités : mineur, raider, explorateur, bâtisseur, opportuniste.
- Architecture en couches : perception, stratégie, opérations, tactique, diplomatie, mémoire, personnalité.
- Mêmes formules que le joueur ; pas de triche de ressources en difficulté normale.
- Fog of war : les IA estiment, elles ne voient pas tout.
- Les IA se battent entre elles, déclarent la guerre, font la paix, forment des coalitions.
- Un directeur discret régule la difficulté et évite les mondes morts.
- Détail complet dans [IA-ET-SIMULATION-PERSISTANTE.md](IA-ET-SIMULATION-PERSISTANTE.md).

### 11.4 Le monde

- 1 galaxie, 250 systèmes, 15 positions.
- 10 empires IA, 3 à 5 nids pirates.
- Le joueur commence avec 2 à 3 voisins dans un rayon de 20 systèmes.
- Pas de frontières dures : on affiche la portée des flottes, les zones de guerre et les planètes colonisées.
- Un flux d'actualités raconte les guerres IA, les raids et les événements.
- Pas de fin imposée. Des jalons donnent un cap : première colonie, première lune, premier croiseur, destruction d'un nid pirate, domination d'un secteur.

### 11.5 Ce qu'on garde, ce qu'on coupe

On garde :

- Les 3 ressources, l'énergie, les formules de coût et de production.
- Les 17 recherches, les 17 vaisseaux, les 8 défenses.
- Les files d'attente, les flottes, les distances, le carburant.
- Le combat en 6 rounds, les débris, les lunes.
- La colonisation, les expéditions, les classes.
- L'espionnage, la phalange, la porte spatiale.
- Le menuing, les rapports, les messages.

On coupe :

- Le dark matter, le marché, les officiers, les boosters.
- Les alliances de joueurs, l'ACS, les missiles.
- Le classement mondial et la boutique.
- Les événements saisonniers.

On ajoute :

- Les IA qui vivent hors ligne.
- Le rapport de retour.
- La diplomatie IA.
- La carte de force en 3D.
- Un mode vacances.

### 11.6 Équilibrage

Le risque principal est l'explosion exponentielle : à haut niveau, les mines produisent assez pour tout acheter, et le jeu perd sa tension. Trois garde-fous :

- Coûts de flotte et de carburant réels (ils augmentent avec la taille).
- IA qui progressent au même rythme, avec un léger rubber-band.
- Jalons et événements qui imposent des dépenses (défense, colonisation, vaisseaux).

Le risque second, c'est l'absence : un joueur qui revient après une semaine ne doit pas avoir tout perdu. Les garde-fous sont la protection de début, le mode vacances, le fleetsave, des IA qui n'attaquent que si le profit est réel, et un rapport clair. Il ne faut pas non plus surprotéger : une attaque qui arrive est le sel du jeu.

Ne pas ajouter d'impôt ou d'entretien de flotte : OGame n'en a pas, et cela changerait l'équilibre des formules. Le carburant et les pertes suffisent.

---

## 12. Architecture technique

### 12.1 Stack

- Serveur : Node + TypeScript strict, simulation autoritaire 24/7 sur le VPS.
- Client : React pour l'interface, Three.js pour la scène 3D, WebSocket pour le temps réel.
- Zustand pour l'état d'interface léger.
- SQLite ou PostgreSQL côté serveur pour la sauvegarde, backups réguliers.
- IndexedDB côté client pour les préférences et le cache d'assets seulement.
- LLM via API (DeepSeek / Gemini Flash), contexte compact, fallback déterministe, jamais dans la boucle de tick.
- Vitest pour les tests de formules et de combat.
- Playwright pour un smoke test navigateur.
- ESLint + Prettier.

Pourquoi React : les écrans OGame sont des formulaires et des tableaux complexes. Pourquoi Three.js brut plutôt que React Three Fiber : la boucle de rendu et l'instancing sont plus faciles à contrôler, et on évite les re-renders React à 60 fps.

### 12.2 Découpage

```text
ogame-solo/
  apps/web/
    src/
      sim/                 # moteur pur, aucun DOM
        data/              # bâtiments, recherches, vaisseaux, défenses, rapide feu
        formulas.ts        # coûts, production, énergie, temps
        flight.ts          # distance, temps, carburant
        combat.ts          # résolution + journal
        economy.ts         # production et consommation
        ai/                # perception, economy, military, diplomacy, director
        offline.ts         # rattrapage par événements
        reports.ts         # rapports de retour et journal
        state.ts           # types et état initial
        rng.ts             # PRNG seedé
        tick.ts            # horloge, files, événements
      render/
        renderer.ts        # scène, caméra, post-processing
        galaxy.ts          # vue galaxie
        system.ts          # système solaire
        planet.ts          # planète proche
        fleets.ts          # courbes et traînées
        combatFx.ts        # lasers, boucliers, explosions
        materials/         # shaders atmosphere, sun, shield
      ui/
        components/
        panels/            # bâtiments, recherche, chantier, flotte, galaxie
      store/
      persistence/
      main.tsx
  assets/
    raw/               # SVG, GLB, textures, planches
    LICENSES.md        # source, auteur, licence, modifications
  public/
    assets/            # fichiers optimisés servis par le jeu
  docs/
```

### 12.3 Boucle de simulation

Le serveur tourne en continu sur le VPS :

- En marche normale : pas fixe de 1 à 5 secondes ; production, énergie, files, flottes, décisions IA.
- Au redémarrage : saut d'événement en événement, avec calcul analytique de la production ; détail dans [IA-ET-SIMULATION-PERSISTANTE.md](IA-ET-SIMULATION-PERSISTANTE.md).

Le client ne simule rien : il affiche l'état reçu par WebSocket et envoie des commandes datées. Le rendu interpole entre deux états pour les flottes.

### 12.4 Déterminisme

- PRNG seedé (mulberry32 ou xoshiro128**).
- Chaque combat a sa propre graine, dérivée de l'état + un compteur.
- Le journal de combat contient les tirs, les dégâts, les explosions et les tirs rapides.
- On peut rejouer un combat à l'identique, ce qui permet la animation 3D et les tests de non-régression.

### 12.5 Sauvegarde

- Base SQLite ou PostgreSQL sur le VPS, schéma versionné (`saveVersion`).
- Migrations explicites à chaque changement de structure.
- Écriture transactionnelle à chaque événement important, snapshot régulier.
- Backups quotidiens et export JSON pour tester.
- Ne jamais sauvegarder l'état du rendu (caméra, particules) : seulement la simulation.

### 12.6 Tests

- Coûts : niveaux 1, 2, 10, 20 pour chaque bâtiment/recherche.
- Production : planète chaude/froide, énergie suffisante/insuffisante.
- Temps de vol : distances 5, 1 005, 2 795, 20 000 ; vitesses 100 %, 50 %, 10 %.
- Carburant : flotte hétérogène, vérifier la somme et l'arrondi.
- Combat : petits cas reproductibles (1 croiseur vs 2 lance-missiles + 1 laser lourd), vérifier le journal.
- Économie : 24 h de simulation, vérifier qu'aucune ressource ne devient négative.
- Rattrapage : 30 jours simulés d'un coup, vérifier la cohérence des ressources et la stabilité.
- IA : 6 mois headless, vérifier qu'au moins une guerre IA-IA éclate et qu'aucun empire ne reste bloqué.
- Sauvegarde : save → load → même état.

---

## 13. Direction artistique 3D

### 13.1 Écrans

1. Carte stratégique : galaxie en 3D, systèmes cliquables, empires colorés, flottes en mouvement, zones de menace, rapport de force.
2. Système solaire : soleil, orbites, planètes, lunes, ceinture d'astéroïdes, défenses, flottes entrantes et sortantes.
3. Planète : gros plan, atmosphère, nuages, anneaux, lumières nocturnes, icônes de bâtiments en orbite.
4. Combat : diorama au-dessus de la planète, escadrons, lasers, boucliers, explosions, caméra dynamique.
5. Positions de force : jauges de puissance par camp, réserves, cibles prioritaires, évolution round par round.
6. Journal : actualités du monde, rapports de combat, chronologie de l'absence.

### 13.2 Techniques Three.js

- `WebGLRenderer` avec `antialias`, `ACESFilmicToneMapping`, `outputColorSpace = SRGBColorSpace`.
- `EffectComposer` + `UnrealBloomPass` léger + `SMAA` ou `FXAA`.
- Planètes : `SphereGeometry(1, 64, 64)` + `ShaderMaterial` procédural (bruit simplex, Fresnel pour l'atmosphère, nuages en couche séparée).
- Soleil : shader de bruit + sprite de corona + éventuel lens flare.
- Flottes : `InstancedMesh` pour les escadrons, courbes `QuadraticBezierCurve3` ou `CatmullRomCurve3`, orientation sur la tangente, traînée en `Line2` ou particules.
- Astéroïdes : `InstancedMesh` avec 500 à 2 000 instances, rotation aléatoire.
- Combat : lasers en cylindres étirés entre deux points, boucliers en sphères transparentes avec Fresnel, explosions en particules GPU, secousse de caméra.
- Picking : `Raycaster` sur les planètes et les flottes, pas sur les particules.
- Caméra : `OrbitControls` limité, transitions `easeInOutCubic`, focus sur un objet.

### 13.3 Échelle

Les distances réelles rendent tout invisible. Utiliser une échelle stylisée :

- Rayon des planètes : 0,3 à 1,2 unité, avec un facteur d'exagération.
- Orbites : espacement non linéaire (les positions 1 à 15 restent toutes visibles).
- Soleil : 3 à 4 unités.
- Lunes : orbite rapprochée, taille 0,15 à 0,3.
- Flottes : modèles de 0,05 à 0,3 unité, mais rendus à taille minimale écran pour rester cliquables.

### 13.4 Performance

- 60 fps à 1080p, 30 fps minimum sur un laptop intégré.
- DPR plafonné à 2 (1,5 sur mobile).
- Moins de 150 draw calls, moins de 300 000 triangles.
- Instancing pour tout ce qui est répété.
- Pas d'ombres dynamiques par défaut ; une seule lumière directionnelle.
- Pause du rendu quand l'onglet est caché.
- Textures procédurales au démarrage, pas de téléchargement réseau.
- Si le combat dépasse 2 000 unités, regrouper par escadrons de 10 ou 50.

### 13.5 Accessibilité

- Mode mouvement réduit (pas de secousse, transitions courtes).
- Contraste suffisant sur les panneaux.
- Navigation clavier pour les panneaux.
- Couleurs de ressources différenciées aussi par une icône, pas seulement par la teinte.
- Textes redimensionnables.

### 13.6 Positions de force

- En vue galaxie : heatmap de puissance, portée des flottes, zones de guerre récentes.
- En vue système : flottes alliées, ennemies et neutres, jauges de puissance, temps d'arrivée.
- En combat : barres de force par camp et par round, réserves, unités vulnérables, cibles à fort impact.
- Mode analyse : pause, avance round par round, sélection d'une unité, caméra libre.

### 13.7 Pipeline d'assets

- SVG pour l'interface, les icônes, les silhouettes de vaisseaux et la mini-carte.
- Modèles 3D low-poly (GLB, Draco) pour les vaisseaux, planètes et défenses.
- Spritesheets pour les explosions, moteurs, impacts, débris et flottes lointaines.
- Sources libres vérifiées (Kenney CC0, Quaternius CC0, NASA, Solar System Scope CC BY) ou assets maison.
- Pipeline local : `assets/raw` → scripts d'optimisation → `public/assets`, avec `assets/LICENSES.md`.
- Détail dans [ASSETS.md](ASSETS.md).

---

## 14. MVP et planning

| Phase | Contenu | Estimation |
|---|---|---|
| A. Simulation headless | Moteur, IA 3 couches, diplomatie, rattrapage, CLI 1 an | 2 à 3 sessions |
| B. Menus | Économie, bâtiments, recherche, chantier, flotte, rapports, sauvegarde | 2 à 3 sessions |
| C. 3D carte | Galaxie, système, flottes, menaces, territoires | 2 sessions |
| D. 3D combat | Replay, caméra, lasers, boucliers, positions de force | 2 sessions |
| E. Finition | Équilibrage long terme, événements, directeur, Lifeforms | 2 à 3 sessions |

Une session = 2 à 3 heures de travail assisté. Total réaliste : 10 à 13 sessions pour un jeu jouable de bout en bout, hors Lifeforms. La phase A est la plus importante : si le monde ne produit pas d'histoires intéressantes sans interface, la 3D ne sauvera rien.

### 14.1 Définition du MVP

Le MVP est terminé quand :

- Une simulation headless de 6 mois produit des empires qui grandissent, se font la guerre et ne stagnent pas.
- On peut construire les mines, gérer l'énergie, construire les bâtiments et rechercher les 16 technologies.
- On peut construire les vaisseaux et les défenses, envoyer une flotte, la voir voler en 3D, et la faire revenir.
- Un combat contre une IA se résout, s'affiche en 3D et produit butin/débris.
- Une attaque hors ligne est résolue et apparaît dans le rapport de retour.
- On peut coloniser une deuxième planète et lancer une expédition.
- La sauvegarde survit à un rechargement.
- Les formules et le rattrapage sont couverts par des tests.

---

## 15. Pièges et décisions

### 15.1 Propriété intellectuelle

Les mécaniques de jeu ne sont pas protégées, mais le nom OGame, les visuels, les textes et les assets appartiennent à Gameforge. Pour un usage personnel, un clone est sans risque pratique. Pour une diffusion publique, il faut un autre nom, des visuels originaux et ne pas reprendre les assets. Ce dossier utilise « OGame » comme référence technique, pas comme nom de produit.

### 15.2 Dérive des données

Les valeurs OGame changent avec les patchs et les univers. Centraliser toutes les valeurs dans `data/` avec un champ `ruleset` et une date. Ne jamais coder une valeur en dur dans un composant.

### 15.3 Complexité du combat

Le combat officiel est probabiliste et mal documenté. Ne pas chercher une fidélité au bit près : chercher une fidélité statistique et un journal rejouable. C'est suffisant pour un jeu solo.

### 15.4 Scope

Le plus gros risque est de vouloir tout faire (Lifeforms, marché, alliances, PvP) avant d'avoir un jeu jouable. Le MVP doit tenir en simulation headless + menus + 3D carte + combat. L'IA et le rattrapage hors ligne passent avant la 3D.

### 15.5 Performance 3D

Les planètes procédurales, les nuages et les shaders peuvent coûter cher. Prévoir un mode « basse qualité » dès le début : pas de nuages, pas de bloom, DPR 1.

### 15.6 Décisions à prendre

1. Attaques hors ligne complètes (recommandé) ou mode tranquille ?
2. 8, 10 ou 12 empires IA ?
3. Diplomatie simple (paix/guerre) ou avec alliances ?
4. Style visuel : low-poly stylisé ou réaliste ?

---

## 16. Sources

- OWiki, formules de production, coûts, temps de vol, carburant, stockage, crawler, satellite : https://www.owiki.de/
- OWiki, combat : https://www.owiki.de/index.php/Kampf
- OWiki, expéditions : https://www.owiki.de/index.php/Expedition
- OWiki, recherche : https://www.owiki.de/index.php/Forschung
- OGame Wiki (Fandom), formules : https://ogame.fandom.com/wiki/Formulas
- OGame Wiki (Fandom), vaisseaux : https://ogame.fandom.com/wiki/Ships
- OGame Wiki (Fandom), défenses : https://ogame.fandom.com/wiki/Defense
- OGame Wiki (Fandom), combat : https://ogame.fandom.com/wiki/Combat
- OGame Wiki (Fandom), technologies : https://ogame.fandom.com/wiki/Technology
- Sidian OGame Wiki, bâtiments, classes, Lifeforms, missions, planètes : https://sidian.app/s/ogame-wiki
- Sidian, mécaniques de combat : https://sidian.app/s/ogame-wiki/guides/combat-mechanics
- Sidian, expéditions : https://sidian.app/s/ogame-wiki/guides/expeditions
- Sidian, Lifeforms : https://sidian.app/s/ogame-wiki/lifeforms/overview

Points confirmés par plusieurs sources : facteurs de coût, production 1,1^L, formules de temps, distance, temps de vol, carburant, combat en 6 rounds, reconstruction des défenses, chance de lune, astrophysique.

Points variables selon l'univers ou la version : facteur deutérium 1,36/1,44, satellite solaire redesign/rétro, soute du Pathfinder, vitesse du Reaper, carburant du Bombardier, plafond exact des crawlers, formule de combat au bit près.

---

## 17. Formules prêtes à porter

```ts
// Coût d'un niveau
export const cost = (base: number, factor: number, level: number) =>
  Math.floor(base * Math.pow(factor, level - 1));

// Production d'une mine (avant bonus)
export const mineOutput = (base: number, level: number, tempFactor = 1) =>
  Math.floor(base * level * Math.pow(1.1, level) * tempFactor);

// Deutérium : tempFactor = 1.44 - 0.004 * maxTemp
export const deutTempFactor = (maxTemp: number) =>
  1.44 - 0.004 * maxTemp;

// Énergie
export const solarEnergy = (level: number) =>
  Math.floor(20 * level * Math.pow(1.1, level));

export const fusionEnergy = (level: number, energyTech: number) =>
  Math.floor(30 * level * Math.pow(1.05 + 0.01 * energyTech, level));

export const satelliteEnergy = (maxTemp: number) =>
  Math.floor((maxTemp + 140) / 5);

// Stockage
export const storageCapacity = (level: number) =>
  Math.floor(2.5 * Math.exp((20 * level) / 33)) * 5000;

// Distance
export function distance(a: Coord, b: Coord): number {
  if (a.galaxy !== b.galaxy) return 20000 * Math.abs(a.galaxy - b.galaxy);
  if (a.system !== b.system) return 2700 + 95 * Math.abs(a.system - b.system);
  if (a.position !== b.position) return 1000 + 5 * Math.abs(a.position - b.position);
  return 5;
}

// Temps de vol, p = 0.1 à 1.0
export function flightSeconds(d: number, speed: number, p: number, universeSpeed = 1): number {
  return Math.round((10 + (3500 / p) * Math.sqrt((d * 10) / speed)) / universeSpeed);
}

// Carburant
export function fuelCost(
  ships: { count: number; fuel: number; speed: number }[],
  fleetSpeed: number,
  d: number,
  p: number,
): number {
  const sum = ships.reduce((acc, s) => {
    const ratio = Math.sqrt(fleetSpeed / s.speed);
    return acc + s.count * s.fuel * (d / 35000) * Math.pow(p * ratio + 1, 2);
  }, 0);
  return Math.floor(sum) + 1;
}
```

```ts
// Structure d'un journal de combat, rejouable en 3D
export type CombatEvent =
  | { round: number; type: 'shot'; from: string; to: string; damage: number; shield: number; hull: number }
  | { round: number; type: 'explode'; unit: string }
  | { round: number; type: 'rapidfire'; from: string; to: string }
  | { round: number; type: 'roundEnd'; attackerAlive: number; defenderAlive: number }
  | { type: 'result'; winner: 'attacker' | 'defender' | 'draw'; loot: Resources; debris: Resources };
```

---

## 18. Prochaine étape recommandée

Commencer par la phase A : la simulation headless. C'est elle qui dira si le monde est vivant. Les menus et la 3D viennent après.

Ordre concret :

1. Créer le projet TypeScript avec un moteur de simulation pur, sans interface.
2. Écrire `data/` avec les 18 bâtiments, 17 recherches, 17 vaisseaux, 8 défenses.
3. Écrire `formulas.ts`, `economy.ts`, `flight.ts`, `combat.ts`.
4. Écrire l'IA : perception, économie, militaire, diplomatie, personnalité.
5. Écrire `offline.ts` et la CLI de rattrapage (1 an en quelques secondes).
6. Ajouter les tests et les métriques de simulation.
7. Construire les menus (économie, bâtiments, recherche, chantier, flotte, rapports).
8. Ajouter la carte 3D et le replay de combat.
9. Ajouter la campagne de jalons et le directeur.

## Annexe — patch pré-playtest (D111)

- **Ordres du jour** : 30 min de production par ordre (plancher 1 500/750/250),
  bonus 3/3 à 60 min (plancher 3 000/1 500/500) + 1 objet commun, une fois par
  jour (`ordersBonusDay`).
- **Expéditions (position 16)** : ressources 34 %, vaisseaux 22 %, objet 14 %,
  embuscade pirate/alien 12 %, retard ou avance 10 %, vide 7 %, trou noir 1 %
  (désactivé sous 50 000 de structure de flotte). Points plafonnés par la
  progression du joueur.
- **Laboratoire effectif** : avec le Réseau de recherche intergalactique, la
  somme des laboratoires éligibles (niveau ≥ minimum requis) est limitée à
  `1 + niveau IRN` ; sans IRN, le meilleur laboratoire compte seul.
- **Combat** : une explosion ne peut être tirée que si le tir a entamé la coque.
