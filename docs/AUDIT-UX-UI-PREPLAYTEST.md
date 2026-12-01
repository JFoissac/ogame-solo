# Audit UX/UI Professionnel & Wireframes — Héritage Stellaire

**Date :** 1er décembre 2026  
**Build audité :** `staging-c7881f8` (branche `patch-pre-playtest`)  
**Résolutions analysées :** Desktop `1440 × 900` (18 écrans) & Mobile `390 × 844` (3 écrans)  
**Profil de jeu cible :** OGame solo punitif, **2 à 3 sessions courtes (5–15 min) par jour**, forte rétention quotidienne.  
**Rôle :** Lead UX/UI Designer — Jeux vidéo web & gestion/4X.

---

## 1. Synthèse exécutive

Sur le plan esthétique, **Héritage Stellaire** a franchi un vrai cap : la direction artistique space opera (bleu nuit, cyan, ambre, illustrations isométriques) est cohérente et immédiatement identifiable.

En revanche, sur le plan **UX (architecture d'information, clarté décisionnelle et confort mobile)**, l'interface génère encore trop de friction pour un jeu pensé autour de connexions rapides :
* **Des bugs bloquants** cassent la boucle principale (*Cibler* depuis la Galaxie perd la cible, *Carte 3D* noire, échelle ×1 000 dans la Heatmap, conseil qui pousse au déficit énergétique).
* **Une redondance massive** surcharge le Tableau de bord (4 blocs en doublon avec la sidebar ou eux-mêmes) et le bandeau de conseil écrase la hiérarchie de tous les écrans.
* **Des résidus de développement** cassent l'immersion (`5 fps · 6 draw calls`, `lastPower`, fautes d'accord, pluriels `(s)`).
* **La version mobile (390 px) est non exploitable** en l'état (bouton `CIBLER` tronqué hors écran, aucun sélecteur de planète, barre de navigation sur 3 étages).

| Critère UX | Note | Constat principal |
| :--- | :---: | :--- |
| **Direction artistique & lisibilité** | **8 / 10** | Très belle identité visuelle, bonne palette, cartes isométriques réussies. |
| **Hiérarchie & architecture d'info** | **5 / 10** | Doublons sur l'accueil, bandeau conseil envahissant, ordre inversé dans Flotte. |
| **Clarté décisionnelle (5–15 min/j)** | **5,5 / 10** | Filtre *Disponibles* trompeur, coûts manquants non colorés, Satellite sans stat énergie. |
| **Finition produit (Polish)** | **5 / 10** | Métriques de debug visibles, fautes d'orthographe, bugs de routage/affichage. |
| **Expérience Mobile (390 px)** | **3 / 10** | Nav énorme, tableau Galaxie coupé, pas de changement de colonie, images vides. |

---

## 2. Inventaire des problèmes par priorité

### P0 — Bloquants (à corriger avant tout playtest)
1. **Routage `CIBLER` cassé (Galaxie → Flotte) :** le clic écrit `#/fleet?target=…` mais `navigate('fleet')` écrase le hash en `#/fleet` et perd la destination.
2. **Canvas noir sur `CARTE 3D` (Galaxie) :** l'onglet par défaut de la Galaxie n'affiche rien (0 étoile, 0 système), alors que `3D CINÉMA` et `VUE SYSTÈME` fonctionnent.
3. **Bug d'échelle ×1 000 dans la Heatmap :** affiche `432 000` (milli-unités brutes) au lieu de `432` comme sur le Tableau de bord et la Liste 2D.
4. **Moteur de conseil contre-productif :** recommande *« Améliorer la mine de métal »* (`-36 énergie`) alors que le surplus n'est que de `+20` (`161/141`), poussant le joueur dans le déficit dès le tutoriel.
5. **Stat vitale absente sur le Satellite solaire :** affiche 5 stats de combat à `0` ou `1`, mais n'indique pas la **production d'énergie sur cette planète** (ex. `+34 énergie`).
6. **Grille `SYSTÈMES 1 À 250` tronquée à 170 :** en Liste 2D, les systèmes 171 à 250 sont inaccessibles sans ascenseur ni pagination.

### P1 — Architecture d'information & Ergonomie Desktop
7. **Bandeau `PROCHAINE ÉTAPE CONSEILLÉE` omniprésent :** placé *au-dessus* du `H1` sur chaque page (~90 px perdus partout). Doit être réservé au Tableau de bord (ou réduit à une pilule discrète et masquable).
8. **Tableau de bord surchargé (4 doublons) :**
   * `PENDANT VOTRE ABSENCE` affiché 2 fois (Rituel du jour + bas de page).
   * `PROCHAINS ÉVÉNEMENTS` affiché 2 fois simultanément (centre + sidebar droite).
   * `FILES EN COURS` répète la sidebar droite (*Centre de contrôle*).
   * `ACTIONS RAPIDES` fait doublon avec la navigation latérale gauche.
   * *Collection* étire toute la rangée et crée deux grands vides sous *Secteur* et *Événement*.
9. **Filtre `DISPONIBLES` mensonger :** actif sur *Recherche* et *Chantier*, mais affiche toujours des éléments verrouillés.
10. **Flux inversé dans `FLOTTE` :** colonne gauche = `2. COMPOSITION`, colonne droite = `MISSION` (non numérotée) → `1. CIBLE` → `3. RÉSUMÉ` → bloc redondant `SÉLECTION` sous le CTA. En *Transport*, il manque les boutons `MAX` et une jauge de soute (`0 / 50`).
11. **Incohérences sur les cartes de production :**
    * Ressources manquantes non colorées en rouge dans la ligne de coût.
    * Pas de `PRÊT DANS X H` sur le *Chantier* (contrairement à *Bâtiments* et *Recherche*).
    * Bouton `AMÉLIORER` cyan vif identique même si la mine met en déficit énergétique (devrait être ambre/avertissement).
    * Bouton `AJOUTER À LA FILE` affiché sur *Recherche* même quand aucune recherche n'est en cours.
12. **Navigation Galaxie redondante :** 3 onglets (`CARTE 3D`, `3D CINÉMA`, `LISTE 2D`) + un bouton `VUE 2D` dans le canvas ; filtres incohérents entre les vues (`Économique` en checkbox vs `Économie` en pilule) et laissés visibles en *Vue Système*.
13. **Onglet `RAPPORTS > MISSIONS` pollué :** affiche le bloc `COMBATS DU JOUEUR` alors qu'un onglet `COMBATS` dédié existe.
14. **Tutoriel Étape 1 mal ancré :** la modale flotte au milieu de l'écran, masque les *Ordres du jour*, et place le texte *« utilisez le bouton ci-dessous »* **sous** les boutons.

### P2 — Fuites de développement & Polish UI
15. **Métriques techniques visibles :** `5 fps · 6 draw calls · 7 géom.` et jargon de code (`somme des lastPower`, *« pas une règle de jeu »*).
16. **Faux positif visuel sur les Ordres :** bouton `RÉCLAMER` jaune vif sur un ordre à `0/1`.
17. **Écrans verrouillés (`Lune`, `Diplomatie`) :** fautes d'accord (`verrouillé`), accents manquants (`Etat`, `A remplir`, `ecran`), illustration de chantier recyclée, consigne erronée sur *Lune* (*« à faire dans Rapports »* au lieu de *Flotte*, aussi présente dans *Aide*).
18. **Hiérarchie inversée dans `RÉGLAGES` :** les métadonnées serveur/debug (`Graine`, `Hash`, `Taille de sauvegarde : 0 o` qui contredit `sauvegardée`) passent avant les réglages joueur (*Sons*, *Volume*, *Animations*).
19. **Micro-finitions :** `+21/h · 0/min` inutile sur le deutérium ; nom de planète tronqué dans le sélecteur ; pluriels bruts (`1 RAPPORTS`, `1 PLANÈTE(S)`, `0 LOT(S)`) ; `Distance : 3365` sans séparateur de milliers.

### P3 — Mobile (`390 × 844`)
20. **Barre de navigation sur 3 étages** (10 entrées empilées) mangeant ~17 % de l'écran.
21. **Tableau Galaxie coupé à droite** : impossible d'atteindre le bouton `CIBLER`.
22. **Aucun sélecteur de planète** visible sur mobile (impossible de gérer des colonies).
23. **Images noires/vides** sur les 6 dernières cartes de *Bâtiments* (lazy-loading défaillant).

---

## 3. Wireframes & Spécifications de refonte

### 3.1 Tableau de bord (Desktop `1440 × 900`) — « Tout tenir en 1 écran utile »

**Objectif UX :** sur une session de 5 minutes, le joueur doit pouvoir faire son *Rituel du jour*, lire l'état de son empire et lancer sa prochaine action **sans scroller 2 fois ni lire la même info à 2 endroits**.

```text
+---------------------------------------------------------------------------------------------------+
| [M] 3 834 (+422/h)   [C] 1 570 (+149/h)   [D] 605 (+21/h)   [E] 161/141 (+20)        J0 · 22:43 * |
+-----------------+-------------------------------------------------------+-------------------------+
| [LOGO]          | TABLEAU DE BORD                     [MARQUER COMME LU]| CENTRE DE CONTRÔLE      |
| HÉRITAGE        | Dominion Aldébaran · Jour 0                           |                         |
|                 |                                                       | FILE DE CONSTRUCTION    |
| [Capitale 1:1:9]| +---------------------------------------------------+ | [Aucune construction]   |
|  v              | | [!] PROCHAINE ÉTAPE CONSEILLÉE (énergie vérifiée) | |                         |
|                 | | AUGMENTER L'ÉNERGIE (+51 E)   [CENTRALE SOLAIRE]  | | RECHERCHE               |
| > TABLEAU    [1]| +---------------------------------------------------+ | [Aucune recherche]      |
|   EMPIRE     [2]|                                                       |                         |
|   BÂTIMENTS  [3]| +- RITUEL DU JOUR (Série 1j · Sceaux 0/2) ----------+ | CHANTIER                |
|   RECHERCHE  [4]| | [CADEAU DU JOUR]     | [DÉCRET DU JOUR (24h)]     | | [Aucun lot]             |
|   CHANTIER   [5]| | ✓ Réclamé aujourd'hui| ( ) Production +10%        | |                         |
|   FLOTTE     [6]| |                      | ( ) Recherche -20%         | | PROCHAINS ÉVÉNEMENTS    |
|   GALAXIE    [7]| |                      | ( ) Carburant -20%         | | Rien de planifié.       |
|   RAPPORTS   [8]| +----------------------+----------------------------+ |                         |
|   RÉGLAGES   [S]| | ORDRES DU JOUR                       [REMPLACER]  | | SÉLECTION               |
|                 | | • Construire un bâtiment  0/1  [ En cours (gris) ]| | Capitale · 1:1:9        |
|   AIDE       [?]| | • Ramener une expédition  1/1  [ ★ RÉCLAMER (or) ]| | 18/163 champs · 31 °C   |
|                 | | • Terminer une recherche  0/1  [ En cours (gris) ]| |                         |
|                 | +---------------------------------------------------+ |                         |
|                 | | SECTEUR DU JOUR   | GAZETTE / ÉVÉN. | COLLECTION  | |                         |
|                 | | 1:117:16 (+50%)   | Journée calme   | [img 48px]  | |                         |
|                 | | Jusqu'à 04:00     |                 | 1/10 frag.  | |                         |
|                 | +-------------------+-----------------+-------------+ |                         |
|                 |                                                       |                         |
|                 | [Planètes: 1] [Flottes: 0/1] [Énergie: 161/141] [432] |                         |
|                 |                                                       |                         |
|                 | +- ACTIVITÉ RÉCENTE ------+ +- RAPPORTS RÉCENTS ----+ |                         |
|                 | | J0 00:06 Flotte 1:1:9   | | Aucun combat récent.  | |                         |
|                 | | J0 00:01 Combustion 1   | | [TOUS LES RAPPORTS]   | |                         |
|                 | +-------------------------+ +-----------------------+ |                         |
+-----------------+-------------------------------------------------------+-------------------------+
```

**Modifications clés :**
1. **Suppression des 4 doublons :** retrait de `ACTIONS RAPIDES`, `FILES EN COURS`, `PROCHAINS ÉVÉNEMENTS` (central) et du second `PENDANT VOTRE ABSENCE`.
2. **Compactage de *Collection* :** réduire la vignette du blueprint à `48×48 px` en ligne pour aligner la hauteur des 3 cartes (*Secteur*, *Événement/Gazette*, *Collection*) et éliminer les trous noirs.
3. **État des boutons *Ordres* :** un ordre à `0/1` est **grisé/désactivé** ; seul un ordre complété (`1/1`) passe en **ambre/or lumineux**.
4. **Bandeau conseil intelligent :** uniquement sur le Tableau de bord, et vérifie le solde énergétique avant de recommander une mine.

---

### 3.2 Écran Flotte (Desktop) — « Flux naturel 1 → 2 → 3 »

**Objectif UX :** supprimer la lecture en zigzag (`2` à gauche, `MISSION` puis `1` à droite) et rendre le chargement de cargaison instantané.

```text
+-----------------------------------------------------------------------------+
| FLOTTE                                  Emplacements : 0/1  [GALAXIE ->]    |
| Dominion Aldébaran — Capitale (1:1:9)                                       |
+------------------------------------+----------------------------------------+
| 1. COMPOSITION DE LA FLOTTE        | 2. MISSION & CIBLE                     |
|                                    |                                        |
| Chasseur léger (2 dispo)           | [Transport] [Attaque] [Espionnage]     |
| [ - ] [  1  ] [ + ] [MAX]          | [Station.]  [Colonis.][Recyclage]      |
|                                    | [Expédition]                           |
| Petit transporteur (0 dispo)       |                                        |
| ...                                | Cible : [ 1:8:9 · Consortium Véga  v ] |
|                                    | Vitesse : [=========o] 100 %           |
| [TOUT SÉLECTIONNER] [VIDER]        |                                        |
|                                    | CARGAISON (Soute : 0 / 50)             |
|                                    | [===-------------------------------]   |
|                                    | Métal     [      0 ] [MAX]             |
|                                    | Cristal   [      0 ] [MAX]             |
|                                    | Deutérium [      0 ] [MAX]             |
+------------------------------------+----------------------------------------+
| FLOTTES EN VOL (0/1)               | 3. RÉSUMÉ & ENVOI                      |
|                                    | Mission : Transport  | Dist. : 3 365   |
| Aucune flotte en vol.              | Aller/Retour : 1h31 / 1h31             |
|                                    | Carburant : [D] 8    | Soute : 0 / 50  |
|                                    |                                        |
|                                    | [       ENVOYER LA FLOTTE (cyan)     ] |
+------------------------------------+----------------------------------------+
```

**Modifications clés :**
1. **Numérotation linéaire gauche → droite :** `1. COMPOSITION` → `2. MISSION & CIBLE` → `3. RÉSUMÉ & ENVOI`.
2. **Suppression du bloc redondant `SÉLECTION`** sous le bouton d'envoi.
3. **Ergonomie *Transport* :** ajout d'une barre de soute (`0 / 50`) et d'un bouton `[MAX]` par ressource.
4. **Routage corrigé :** `#/fleet?target=1:8:9` pré-remplit automatiquement le sélecteur `Cible`.

---

### 3.3 Cartes de Production (Bâtiments, Recherche, Chantier)

**Objectif UX :** permettre au joueur de scanner 12 cartes en **2 secondes** pour savoir quoi cliquer, ce qui bloque et quand ce sera prêt.

```text
+--------------------------+  +--------------------------+  +--------------------------+
| [img]           Niv. 5>6 |  | [img]           Niv. 0>1 |  | [img]          [Vaisseau]|
| MINE DE MÉTAL            |  | USINE ROBOTIQUE          |  | SATELLITE SOLAIRE        |
|                          |  |                          |  |                          |
| +88 métal/h (432 -> 520) |  | Vitesse : ×3 -> ×4       |  | Énergie : +34 E (31 °C)  |
| [!] -36 énergie (déficit)|  | -15 % temps              |  | Coque : 2 000 | Boucl. 1 |
|                          |  |                          |  |                          |
| [M] 455  [C] 113         |  | [M] 1,6k [C] 400 [D] 800 |  | [-][ 1 ][+] [+10] [MAX]  |
| Temps : < 1 min          |  |     (D en ROUGE si <800) |  | [C] 2,0k (ROUGE) [D] 500 |
|                          |  |                          |  |                          |
| [ AMÉLIORER (AMBRE [!]) ]|  | [   PRÊT DANS 9 H 15   ] |  | [   PRÊT DANS 2 H 55   ] |
+--------------------------+  +--------------------------+  +--------------------------+
```

**Modifications clés :**
1. **Ressource manquante en rouge** (`#ff5c72`) directement sur la ligne de coût.
2. **Bouton d'avertissement ambre** (au lieu de cyan) quand une mine fait passer l'énergie en négatif.
3. **Parité `PRÊT DANS X H`** sur le *Chantier* comme sur *Bâtiments* et *Recherche*.
4. **Stat énergie visible en premier** sur le *Satellite solaire* (`+34 E` calculé selon `Tmax` de la planète active).
5. **Vrai filtre `DISPONIBLES` :** masque réellement toutes les cartes dont les prérequis ne sont pas remplis (uniquement visibles via `TOUT AFFICHER`).

---

### 3.4 Mobile (`390 × 844`) — Galaxie & Navigation fixe

**Objectif UX :** rendre le jeu parfaitement jouable à une main dans les transports (changer de colonie, lancer un raid, améliorer une mine).

```text
+-----------------------------------+
| [M] 3 848  [C] 1 575  [D] 606     |  <-- Barre ressources compacte (1 ligne)
| [E] 161/141    [Capitale 1:1:9 v] |  <-- Sélecteur de planète TOUJOURS visible
+-----------------------------------+
| GALAXIE                           |
| [ CARTE 3D ]  [ LISTE 2D (actif) ]|  <-- 2 modes clairs (fusion 3D / Cinéma)
|                                   |
| [ Recherche coord. (ex. 1:45)   ] |
| [ Filtre : Tous les systèmes  v ] |
|                                   |
| +-------------------------------+ |  <-- Tableau remplacé par des CARTES
| | 1:8:9 · Consortium de Véga    | |      sur mobile (zéro troncature)
| | Neutre · 21 °C · Puiss. 0     | |
| | Rens. : Jamais observée       | |
| |            [ ★ CIBLER (cyan) ]| |  <-- Bouton CIBLER 100% accessible
| +-------------------------------+ |
|                                   |
| +-------------------------------+ |
| | 1:15:9 · Ligue de Proxima     | |
| | Neutre · 26 °C · Puiss. 0     | |
| | Rens. : Jamais observée       | |
| |            [ ★ CIBLER (cyan) ]| |
| +-------------------------------+ |
|                                   |
+-----------------------------------+
| [Acc.] [Bât.] [Flotte] [Gal.] [≡] |  <-- Bottom bar 1 SEULE LIGNE (56 px max)
+-----------------------------------+      ([≡] ouvre Empire, Rech., Chantier,
                                            Rapports, Réglages, Aide)
```

**Modifications clés :**
1. **Bottom bar fixe sur 1 ligne (56 px)** : 4 écrans critiques (*Accueil*, *Bâtiments*, *Flotte*, *Galaxie*) + un tiroir `≡ Menu` pour les écrans secondaires.
2. **Sélecteur de planète dans le header mobile** pour basculer de colonie en 1 tap.
3. **Cartes empilées sur Galaxie mobile** à la place du tableau 8 colonnes tronqué.
4. **Fix lazy-loading** sur *Bâtiments* mobile pour éliminer les vignettes noires.

---

## 4. Plan d'action priorisé (prêt pour tickets de dev)

| Lot | Périmètre | Critère d'acceptation (DoD) |
| :--- | :--- | :--- |
| **Lot 1 — P0 Bloquants** | Routage `?target=`, Canvas `CARTE 3D` (ou fusion avec `3D CINÉMA`), division ×1 000 Heatmap, logique énergie du conseil, stat énergie Satellite solaire, accès systèmes 171–250 en Liste 2D. | Cliquer `CIBLER` en Galaxie pré-remplit *Flotte* ; la vue 3D affiche la galaxie au 1er rendu ; la Heatmap affiche `432` ; le conseil recommande la *Centrale solaire* si énergie insuffisante. |
| **Lot 2 — P1 UX Desktop** | Bandeau conseil uniquement sur Accueil, purge des 4 doublons du Tableau de bord, vrai filtre `DISPONIBLES`, réordonnancement `FLOTTE` (`1→2→3` + `MAX`), coûts manquants en rouge + `PRÊT DANS X H` Chantier, cloisonnement *Rapports*. | L'accueil tient sur ~1 écran 1440×900 sans doublon ; `DISPONIBLES` masque 100 % des éléments verrouillés ; *Flotte* se lit de gauche à droite. |
| **Lot 3 — P2 Polish & P3 Mobile** | Masquage compteurs `fps/draw calls` et jargon `lastPower`, correction fautes/pluriels/écrans verrouillés, réorganisation *Réglages*, nav mobile 1 ligne + sélecteur planète + cartes Galaxie mobile. | Zéro texte de debug visible par défaut ; `CIBLER` utilisable en 390 px ; changement de colonie possible sur mobile. |