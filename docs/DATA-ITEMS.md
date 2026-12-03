# Données de jeu — bâtiments, recherches, vaisseaux, défenses, objets

Version 1 — 28/11/2026. Toutes les valeurs sont en métal / cristal / deutérium, sauf indication.

Les prix sont les coûts de base au niveau 1. Le coût du niveau `L` suit `floor(base × facteur^(L−1))`. Les temps sont donnés à vitesse ×1, sans nanites, avec les hypothèses précisées. En jeu, la vitesse du serveur et les nanites divisent ces temps.

---

## 1. Hypothèses de temps

```text
Bâtiment   : (métal + cristal) / (D × (1 + Robotique) × 2^Nanites) / vitesse
             D = 12000 jusqu’au niveau 9, puis décroissance linéaire jusqu’à 4000 au niveau 15, 4000 au-delà
Vaisseau   : structure / (4000 × (1 + Chantier) × 2^Nanites) / vitesse
Défense    : structure / (4000 × (1 + Chantier) × 2^Nanites) / vitesse
Recherche  : (métal + cristal) / (1800 × (1 + Labo)) / vitesse
             Niveaux 1–3 : durée ÷ 3, deutérium du coût ÷ 2
```

Références utilisées dans les tableaux :

- Bâtiments : Robotique 5, Nanites 0 (12000 jusqu’au niveau 9, puis décroissance linéaire jusqu’à 4000 au niveau 15, 4000 au-delà).
- Vaisseaux et défenses : Chantier au niveau minimum requis, Nanites 0.
- Recherches : Labo 5.
- Vitesse : ×1.

Ces temps servent de repère de balancing, pas de promesse d'affichage en jeu.

---

## 2. Bâtiments

| Bâtiment | Base M / C / D | Facteur | Prérequis | Temps niv. 1 | Temps niv. 10 | Effet |
|---|---:|---:|---|---:|---:|---|
| Mine de métal | 60 / 15 / 0 | 1,5 | — | 4 s | 7,2 min | +45·L·1,1^L métal/h |
| Mine de cristal | 48 / 24 / 0 | 1,55 | — | 4 s | 9,3 min | +30·L·1,1^L cristal/h |
| Synthé deutérium | 225 / 75 / 0 | 1,5 | — | 15 s | 28,8 min | +15·L·1,1^L·(1,44−0,004T) deut/h |
| Centrale solaire | 75 / 30 / 0 | 1,5 | — | 5 s | 10,1 min | +20·L·1,1^L énergie |
| Réacteur fusion | 900 / 360 / 180 | 1,8 | Synthé deut 5, Énergie 3 | 1,1 min | 10,4 h | +30·L·(1,05+0,01E)^L énergie |
| Stockage métal | 1 000 / 0 / 0 | 2 | — | 50 s | 21,3 h | Capacité métal |
| Stockage cristal | 1 000 / 500 / 0 | 2 | — | 1,3 min | 1,3 j | Capacité cristal |
| Tank deutérium | 1 000 / 1 000 / 0 | 2 | — | 1,7 min | 1,8 j | Capacité deutérium |
| Usine robotique | 400 / 120 / 200 | 2 | — | 26 s | 11,1 h | Temps bâtiment / (1+R) |
| Chantier spatial | 400 / 200 / 100 | 2 | Robotique 2 | 30 s | 12,8 h | Temps vaisseaux / (1+S) |
| Laboratoire | 200 / 400 / 200 | 2 | — | 30 s | 12,8 h | Temps recherche / (1+L) |
| Usine nanites | 1 000 000 / 500 000 / 100 000 | 2 | Robotique 10, Ordinateur 10 | 20,8 h | 1333,3 j | Temps / 2^N |
| Terraformer | 0 / 50 000 / 100 | 2 | Nanites 1, Énergie 12 | 41,7 min | 44,4 j | +5 champs |
| Silo à missiles | 20 000 / 20 000 / 1 000 | 2 | Chantier 1 | 33,3 min | 35,6 j | Stocke les missiles |
| Base lunaire | 20 000 / 40 000 / 20 000 | 2 | Lune | 50,0 min | 53,3 j | +3 champs, en occupe 1 |
| Phalange | 20 000 / 40 000 / 20 000 | 2 | Base lunaire 1 | 4,0 h | 85,3 j | Portée L²−1 systèmes |
| Porte spatiale | 2 000 000 / 4 000 000 / 2 000 000 | 2 | Base lunaire 1, Hyperespace 7 | 16,7 j | — | Saut instantané, recharge 1 h |
| Large Language Model | 1 200 / 1 500 / 600 | 3 | Inférence IA 1, capitale | — | — | +6·L·1,2^L Tokens/h, −35·L·1,5^L énergie |

Notes :

- Chaque niveau occupe un champ.
- La capacité de stockage suit `floor(2,5 × e^(20L/33)) × 5000`.
- Les bâtiments Lifeform ne consomment pas de champs et ne sont pas dans ce tableau.

---

## 3. Recherches

| Technologie | Base M / C / D | Facteur | Labo | Prérequis | Temps niv. 1 (Labo 5) | Effet |
|---|---:|---:|---:|---|---:|---|
| Énergie | 0 / 800 / 400 | 2 | 1 | — | 4,4 min | Bonus réacteur fusion |
| Laser | 200 / 100 / 0 | 2 | 1 | Énergie 2 | 1,7 min | Déblocages |
| Ion | 1 000 / 300 / 100 | 2 | 4 | Laser 5, Énergie 4 | 7,2 min | Déconstruction −4 %/niveau |
| Hyperespace | 0 / 4 000 / 2 000 | 2 | 7 | Énergie 5, Bouclier 5 | 22,2 min | +5 % soute/niveau (selon version) |
| Plasma | 2 000 / 4 000 / 1 000 | 2 | 4 | Énergie 8, Laser 10, Ion 5 | 33,3 min | +1 % métal, +0,66 % cristal, +0,33 % deut |
| Combustion | 400 / 0 / 600 | 2 | 1 | Énergie 1 | 2,2 min | +10 % vitesse combustion/niveau |
| Impulsion | 2 000 / 4 000 / 600 | 2 | 2 | Énergie 1 | 33,3 min | +20 % vitesse impulsion/niveau |
| Hyperdrive | 10 000 / 20 000 / 6 000 | 2 | 7 | Hyperespace 3 | 2,8 h | +30 % vitesse hyperespace/niveau |
| Espionnage | 200 / 1 000 / 200 | 2 | 3 | — | 6,7 min | Rapports plus précis |
| Ordinateur | 0 / 400 / 600 | 2 | 1 | — | 2,2 min | +1 slot de flotte/niveau |
| Astrophysique | 4 000 / 8 000 / 4 000 | 1,5 | 3 | Espionnage 4, Impulsion 3 | 1,1 h | Colonies et expéditions |

Les colonnes ci-dessus sont les valeurs nominales (niveau 4+). Pour les
**niveaux 1 à 3**, le deutérium du coût est divisé par deux et la durée est
divisée par trois par `researchCost` / `researchTimeMs`.
| Réseau IRN | 240 000 / 400 000 / 160 000 | 2 | 10 | Ordinateur 8, Hyperespace 8 | 2,5 j | Relie les labos |
| Graviton | 0 / 0 / 0 | 3 | 12 | 100 000 énergie nette | spécial | Débloque l'Étoile de la mort |
| Armes | 800 / 200 / 0 | 2 | 4 | — | 5,6 min | +10 % attaque/niveau |
| Bouclier | 200 / 600 / 0 | 2 | 6 | Énergie 3 | 4,4 min | +10 % bouclier/niveau |
| Blindage | 1 000 / 0 / 0 | 2 | 2 | — | 5,6 min | +10 % coque/niveau |
| Inférence IA | 0 / 1 000 / 600 | 2,5 | 2 | Labo 2, Ordinateur 2 | — | Débloque le LLM, +250 Tokens et slots 1/4/7 |

L'astrophysique arrondit ses coûts au multiple de 100 le plus proche. Le graviton ne coûte pas de ressources mais exige 100 000 énergie produite NETTE (production moins consommation).

---

## 4. Vaisseaux

### 4.1 Civils

| Vaisseau | Coût M / C / D | Structure | Bouclier | Arme | Soute | Vitesse | Carburant | Chantier | Temps min. | Rôle |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Petit transporteur | 2 000 / 2 000 / 0 | 4 000 | 10 | 5 | 5 000 | 5 000 (10 000) | 10 (20) | 2 | 32 min | Transport, raid |
| Grand transporteur | 6 000 / 6 000 / 0 | 12 000 | 25 | 5 | 25 000 | 7 500 | 50 | 4 | 58 min | Transport lourd |
| Vaisseau colon | 10 000 / 20 000 / 10 000 | 30 000 | 100 | 50 | 7 500 | 2 500 | 1 000 | 4 | 2 h 24 | Colonisation |
| Recycleur | 10 000 / 6 000 / 2 000 | 16 000 | 10 | 1 | 20 000 | 2 000 (6 000) | 300 | 4 | 1 h 17 | Débris |
| Sonde espionnage | 0 / 1 000 / 0 | 1 000 | 0,01 | 0,01 | 5 | 100 000 000 | 1 | 3 | 6 min | Espionnage |
| Satellite solaire | 0 / 2 000 / 500 | 2 000 | 1 | 1 | 0 | 0 | 0 | 1 | 24 min | Énergie |
| Crawler | 2 000 / 2 000 / 1 000 | 4 000 | 1 | 1 | 0 | 0 | 0 | 5 | 16 min | +0,02 % production |
| Pathfinder | 8 000 / 15 000 / 8 000 | 23 000 | 100 | 200 | 10 000 | 12 000 | 300 | 5 | 1 h 32 | Expédition, raid |

### 4.2 Combat

| Vaisseau | Coût M / C / D | Structure | Bouclier | Arme | Soute | Vitesse | Carburant | Chantier | Temps min. | Rôle |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Chasseur léger | 3 000 / 1 000 / 0 | 4 000 | 10 | 50 | 50 | 12 500 | 20 | 1 | 48 min | Écran |
| Chasseur lourd | 6 000 / 4 000 / 0 | 10 000 | 25 | 150 | 100 | 10 000 | 75 | 3 | 1 h | Écran |
| Croiseur | 20 000 / 7 000 / 2 000 | 27 000 | 50 | 400 | 800 | 15 000 | 300 | 5 | 1 h 48 | Anti-écran |
| Cuirassé | 45 000 / 15 000 / 0 | 60 000 | 200 | 1 000 | 1 500 | 10 000 | 500 | 7 | 3 h | Ligne |
| Croiseur de bataille | 30 000 / 40 000 / 15 000 | 70 000 | 400 | 700 | 750 | 10 000 | 250 | 8 | 3 h 07 | Anti-capitale |
| Bombardier | 50 000 / 25 000 / 15 000 | 75 000 | 500 | 1 000 | 500 | 4 000 (5 000) | 700 | 8 | 3 h 20 | Siège |
| Destructeur | 60 000 / 50 000 / 15 000 | 110 000 | 500 | 2 000 | 2 000 | 5 000 | 1 000 | 9 | 4 h 24 | Siège lourd |
| Étoile de la mort | 5 000 000 / 4 000 000 / 1 000 000 | 9 000 000 | 50 000 | 200 000 | 1 000 000 | 100 | 1 | 12 | 11,5 j | Ultime |
| Reaper | 85 000 / 55 000 / 20 000 | 140 000 | 700 | 2 800 | 7 000 | 7 000 | 900 | 10 | 5 h 05 | Anti-capitale, débris |

Le temps minimum est calculé au niveau de chantier requis, pas au niveau 12. Les nanites divisent ensuite par `2^N`. Les variantes de stats (Pathfinder, Reaper, Bombardier) sont signalées dans le dossier mécanique.

---

## 5. Défenses

| Défense | Coût M / C / D | Structure | Bouclier | Arme | Chantier | Temps min. | Rôle |
|---|---:|---:|---:|---:|---:|---:|---|
| Lance-missiles | 2 000 / 0 / 0 | 2 000 | 20 | 80 | 1 | 24 min | Écran |
| Laser léger | 1 500 / 500 / 0 | 2 000 | 25 | 100 | 2 | 24 min | Anti-chasseur |
| Laser lourd | 6 000 / 2 000 / 0 | 8 000 | 100 | 250 | 4 | 38 min | Polyvalent |
| Canon ionique | 5 000 / 3 000 / 0 | 8 000 | 500 | 150 | 4 | 38 min | Bouclier |
| Canon Gauss | 20 000 / 15 000 / 2 000 | 35 000 | 200 | 1 100 | 6 | 2 h | Anti-lourd |
| Plasma | 50 000 / 50 000 / 30 000 | 100 000 | 300 | 3 000 | 8 | 4 h 27 | Anti-capitale |
| Petit dôme | 10 000 / 10 000 / 0 | 20 000 | 2 000 | 1 | 1 | 4 h | Absorbe |
| Grand dôme | 50 000 / 50 000 / 0 | 100 000 | 10 000 | 1 | 6 | 5 h 43 | Absorbe |

Un seul dôme de chaque type par planète. Les défenses détruites sont reconstruites à 70 % après un combat, sauf si elles ont été touchées par un missile interplanétaire.

---

## 6. Objets

Les objets ne s'achètent pas avec des ressources et ne s'achètent pas avec de l'argent réel. Ils tombent en expédition, sur des épaves, en récompense d'ordre, de série ou de jalon. Les doublons se convertissent en reliques.

| Objet | Effet | Durée | Pile max | Source | Valeur reliques |
|---|---|---|---:|---|---:|
| Cellule de carburant | −20 % de carburant sur la prochaine mission | 1 mission | 5 | Expédition | 1 |
| Kit de réparation | Reconstruit 25 % des défenses détruites au dernier combat | 1 combat | 3 | Épave pirate | 2 |
| Sonde furtive | Rapport d'espionnage instantané, sans sonde | instant | 10 | Expédition | 1 |
| Graine terraformée | +5 champs sur une planète, max 3 par planète | permanent | 3 | Expédition | 5 |
| Catalyseur de recherche | −25 % de temps sur une recherche | 1 recherche | 2 | Expédition | 3 |
| Contrat mercenaire | Un escadron pirate attaque une cible choisie | 1 attaque | 1 | Nid pirate, diplomatie | 8 |
| Relique d'expédition | +20 % de butin sur une expédition | 1 expédition | 3 | Expédition | 2 |
| Cellule de saut | Réinitialise la recharge de la porte spatiale | instant | 2 | Expédition lunaire | 2 |
| Pack colonial | +10 champs sur une colonie qui vient d'être fondée | permanent | 1 | Jalon | 4 |
| Clé de déchiffrement | Composition exacte de la flotte dans le prochain rapport | 1 rapport | 5 | Espionnage 8 | 1 |
| Sceau de continuité | Protège la série pendant un jour manqué | 1 jour | 2 | Série jour 14, mensuel | — |
| Fragment de blueprint | 10 fragments débloquent un blueprint cosmétique | permanent | 10 | Quotidien, ordres | 1 |
| Balise de retour | +10 % de production pendant 48 h après une absence | 48 h | 1 | Retour | — |

### 6.1 Taux de drop indicatifs

- Expédition : 35 % d'objet, sinon ressources/vaisseaux/rien.
- Épave pirate : 50 % d'objet.
- Cadeau quotidien : 1 fragment garanti, 10 % d'objet complet.
- Ordre quotidien : 1 à 3 fragments.
- Série : objet au jour 7, sceau au jour 14, blueprint au jour 30.
- Jalons : objet garanti.

### 6.2 Rareté

| Rareté | Exemples | Poids |
|---|---|---:|
| Commun | Cellule de carburant, sonde furtive, clé | 60 % |
| Rare | Kit de réparation, catalyseur, relique | 30 % |
| Épique | Graine terraformée, pack colonial, cellule de saut | 9 % |
| Légendaire | Contrat mercenaire, blueprint unique | 1 % |

---

## 7. Valeurs de référence pour l'équilibrage

### 7.1 Production de base

```text
Métal   : 45 × L × 1,1^L
Cristal : 30 × L × 1,1^L
Deut    : 15 × L × 1,1^L × (1,44 − 0,004 × T)
Énergie : 80 (réacteur colonial fixe) + 20 × L × 1,1^L (solaire)
Base hors mines : 120 métal, 90 cristal, 40 deutérium par heure
```

### 7.2 Puissance indicative

```text
Puissance = attaque + 0,6 × bouclier + 0,4 × coque
```

Cette formule sert à l'IA et aux jauges de force, pas au calcul des dégâts.

### 7.3 Coût d'un raid

```text
carburant + pertes probables + temps d'immobilisation des flottes
```

Un raid n'est rentable que si le butin dépasse ces trois coûts.

---

## 8. Notes de balancing

- Les temps de vaisseaux sont volontairement longs : une étoile de la mort doit être un projet, pas un achat impulsif.
- Les défenses sont rentables en dissuasion, pas en victoire.
- Les objets ne doivent jamais donner un avantage décisif en combat ; ils réduisent un coût ou révèlent une information.
- Les récompenses de rétention sont calibrées sur 30 minutes de production, pas sur des heures.
- Les valeurs OGame restent la base ; les variantes sont centralisées dans un fichier de données versionné.
