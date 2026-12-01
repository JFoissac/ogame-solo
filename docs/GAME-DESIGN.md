# Game design — Héritage Stellaire

Nom de travail : **Héritage Stellaire**. Nom provisoire, à remplacer si besoin.

Version 1 — 28/11/2026. Document de référence du jeu : boucle, économie, progression, combat, rétention, interface et 3D.

---

## 1. Fiche projet

| Élément | Choix |
|---|---|
| Genre | Gestion spatiale persistante, 4X lent, solo |
| Plateforme | Web, serveur 24/7 sur VPS, client navigateur |
| Session | 3 à 15 minutes par jour, parfois 30 à 60 minutes |
| Campagne | Des mois ou des années, sans fin imposée |
| Ton | Empire naissant, guerre froide, choix lourds, pas d'héroïsme |
| Références | OGame, EVE Online pour la carte, FTL pour la lisibilité, Dokkan pour le rituel quotidien |

### 1.1 Pitch

Tu hérites d'une colonie isolée dans une galaxie déjà découpée par dix empires. Tu ne gagneras pas en cliquant plus vite : tu gagneras en choisissant où investir, quand espionner, quand attaquer et quand disparaître. Le monde tourne même quand tu fermes le navigateur. Les autres empires se développent, se battent entre eux, signent des paix et préparent des raids. Ton empire est petit, mais il est à toi.

### 1.2 Fantasme du joueur

Être le commandant d'une puissance spatiale, avec une salle de guerre holographique, des rapports, des flottes, des rivalités, et la sensation que chaque décision compte encore le lendemain.

### 1.3 Public

Adulte occupé, 25-45 ans, amateur de gestion et de science-fiction, nostalgique d'OGame, qui ne veut pas subir le rythme et la pression d'un serveur PvP live. Il accepte de revenir quelques minutes par jour et de temps en temps pour une grosse session.

---

## 2. Piliers

1. **Le monde tourne sans toi.** Les IA vivent, se battent et progressent hors ligne. Ton absence a des conséquences, mais elle ne doit pas tout détruire.
2. **Le menu est le cockpit.** L'information dense, les files, les rapports et les choix rapides sont le cœur. La 3D ne remplace pas les menus.
3. **La guerre se lit.** La carte et le combat en 3D servent à comprendre les rapports de force, pas à faire du spectacle gratuit.
4. **Des rivaux, pas des bots.** Les empires IA ont une personnalité, une mémoire, des rancunes et des alliances.
5. **La patrie se construit lentement.** La progression est cumulative, sans reset. Les jalons donnent un cap, pas une fin.

---

## 3. Boucle de jeu

### 3.1 Boucle quotidienne

```mermaid
flowchart LR
  A[Ouvrir le jeu] --> B[Lire le rapport de la nuit]
  B --> C[Réclamer le cadeau et la série]
  C --> D[Lancer les files: mines, recherche, chantier]
  D --> E[Vérifier les flottes et les alertes]
  E --> F[Choisir une action: espionner, raid, expédition, coloniser]
  F --> G[Lancer la flotte]
  G --> H[Fermer]
  H --> I[Le monde continue]
  I --> A
```

### 3.2 Trois échelles

- **Micro (30 à 90 s)** : réclamer le cadeau, lire les alertes, relancer une file.
- **Session (5 à 15 min)** : choisir une cible, composer une flotte, lancer une expédition, ajuster la défense.
- **Long terme (semaines/mois)** : coloniser, construire une lune, gagner une guerre, atteindre un jalon.

### 3.3 Boucle de décision

```text
Produire → Investir → Débloquer → Explorer/Espionner → Décider → Attaquer/Défendre → Butin/Débris/Pertes → Réinvestir
```

Chaque boucle doit produire une histoire : une attaque évitée, une flotte interceptée, une colonie sauvée, une paix refusée.

---

## 4. Économie

### 4.1 Ressources

- **Métal** : construction, vaisseaux, défenses.
- **Cristal** : construction, recherche, vaisseaux.
- **Deutérium** : carburant, recherche avancée, vaisseaux lourds.
- **Énergie** : flux, pas de stock. Une mine sans énergie ralentit.
- **Reliques** : monnaie rare d'expédition et de collection, pour les objets et les blueprints. Pas de paiement réel.

### 4.2 Sources

- Mines (production continue).
- Cadeau quotidien et ordres (rétention).
- Raids et pillage.
- Expéditions.
- Débris recyclés.
- Jalons et événements.

### 4.3 Puits

- Bâtiments et recherches.
- Vaisseaux et défenses.
- Carburant.
- Pertes au combat.
- Colonisation et terraformation.
- Objets consommables.
- Réparations de défenses (partielles).

### 4.4 Contrôle de l'inflation

- Coûts exponentiels (1,5 à 2 par niveau).
- Carburant et pertes réels.
- Plafond de stockage.
- IA qui progressent et consomment.
- Aucun marché infini ; pas de vente automatique de ressources.

### 4.5 Le temps comme ressource

Les files sont la vraie limite. Le joueur ne clique pas pour accélérer : il choisit ce qui produit pendant son absence. C'est ce qui rend le retour quotidien intéressant.

---

## 5. Progression

| Phase | Durée indicative | Objectifs | Déblocages |
|---|---|---|---|
| I. La colonie | Jours 1 à 14 | Mines 10, énergie stable, labo 3 | Transporteurs, sonde, premières défenses |
| II. Le voisinage | Semaines 3 à 8 | 3 planètes, croiseurs, première lune | Expéditions, phalange, diplomatie |
| III. La puissance | Mois 2 à 4 | Cuirassés, croiseur de bataille, guerre IA | Ravitaillement, opérations coordonnées |
| IV. L'hégémonie | Mois 5 et plus | Étoile de la mort, domination, nid pirate | Fin de campagne optionnelle |

### 5.1 Jalons

- Première colonie.
- Premier croiseur.
- Première lune.
- Première expédition réussie.
- Premier raid réussi.
- Destruction d'un nid pirate.
- Première guerre gagnée contre une IA.
- Construction d'une étoile de la mort.
- Domination d'un secteur.

Chaque jalon donne une récompense, un titre ou un blueprint. Aucun jalon ne force une fin.

---

## 6. Combat

### 6.1 Principes

- 6 rounds maximum.
- Chaque unité tire une fois par round sur une cible aléatoire.
- Bouclier, coque, explosion sous 70 %, tirs rapides.
- La reconnaissance compte : sans espionnage, on attaque à l'aveugle.
- Les pertes sont définitives pour les vaisseaux ; les défenses sont reconstruites à 70 %.
- Les débris et les lunes créent des opportunités.

### 6.2 Rôles

| Rôle | Vaisseaux | Force | Faiblesse |
|---|---|---|---|
| Écran | Chasseur léger, chasseur lourd | Absorbe, nombre | Croiseur, étoile |
| Anti-écran | Croiseur | Tirs rapides sur chasseurs | Cuirassé, croiseur de bataille |
| Ligne | Cuirassé | Polyvalent, coque | Croiseur de bataille, bombardier |
| Anti-capitale | Croiseur de bataille, reaper | Tirs rapides sur lourds | Destructeur, étoile |
| Siège | Bombardier, destructeur | Détruit les défenses | Chasseurs, croiseur |
| Ultime | Étoile de la mort | Tout détruit | Lent, ciblable, coûteux |
| Logistique | Transporteur, recycleur, pathfinder | Soute, recyclage, expédition | Faible en combat |

### 6.3 Contre-jeu

- Écran de chasseurs contre bombardiers.
- Croiseurs contre écrans.
- Cuirassés contre croiseurs.
- Croiseurs de bataille contre cuirassés.
- Bombardiers et destructeurs contre défenses.
- Étoile de la mort contre tout, mais lente et vulnérable à une flotte préparée.

### 6.4 Défenses

- Tourelles et dômes.
- Les dômes absorbent, les tourelles punissent.
- La défense est une dissuasion, pas une victoire.
- 70 % de reconstruction après combat.

### 6.5 Information

- Sonde : rapport partiel selon le niveau d'espionnage.
- Phalange : voit les flottes, pas les lunes.
- Les rapports vieillissent ; une flotte vue il y a deux jours n'est plus une information fiable.
- Les IA raisonnent sur des estimations, pas sur la vérité.

---

## 7. Expansion

- Colonisation liée à l'astrophysique.
- Positions chaudes : cristal. Positions froides : deutérium. Positions moyennes : champs.
- Lunes : phalange, porte spatiale, base lunaire.
- Expéditions : ressources, vaisseaux, reliques, pirates, aliens, pertes.
- Terraformation : +5 champs par niveau, mais coûteuse.

---

## 8. IA et diplomatie

- 10 empires, 5 personnalités : mineur, raider, explorateur, bâtisseur, opportuniste.
- Architecture : perception, stratégie, opérations, tactique, diplomatie, mémoire, directeur.
- Les IA se battent entre elles, font la paix, forment des coalitions.
- Le joueur peut négocier : paix, non-agression, alliance temporaire.
- Le directeur ajuste la difficulté sans tricher sur les ressources.
- LLM via API pour la personnalité, les messages et les choix stratégiques, jamais pour les ticks.

Détail : [IA-ET-SIMULATION-PERSISTANTE.md](IA-ET-SIMULATION-PERSISTANTE.md).

---

## 9. Objets et butin

- Pas de boutique, pas d'achat réel, pas de loot box payante.
- Les objets tombent en expédition, sur des épaves, en récompense de jalon ou d'ordre quotidien.
- Effets limités, durée courte, piles plafonnées.
- Les doublons peuvent être convertis en reliques.
- Les blueprints sont cosmétiques ou débloquent des variantes de vaisseaux, pas des puissance cachées.

Liste et valeurs : [DATA-ITEMS.md](DATA-ITEMS.md).

---

## 10. Rétention et récompenses

Objectif : donner une raison de revenir 30 à 90 secondes par jour, sans que l'absence détruise la partie. Le modèle est celui de Dokkan Battle : cadeau quotidien, série, missions, calendrier, mais adapté à un jeu lent et sans paiement.

### 10.1 Le rituel quotidien

À l'ouverture, l'écran **Aujourd'hui** propose :

1. **Cadeau du jour** : un clic. Ressources équivalentes à 30 minutes de production + 1 fragment d'objet.
2. **Série** : jour 1 à 7, puis paliers. La récompense du jour 7 est un objet ; le jour 14 un gel de série.
3. **Trois ordres du jour** : des tâches courtes, réalisables en 2 à 5 minutes.
4. **Secteur du jour** : une expédition bonus dans un système précis.
5. **Décret du jour** : choisir 1 des 3 buffs pour 24 h (production, recherche, carburant).
6. **Rapport de la nuit** : ce qui s'est passé pendant l'absence, avec un bouton « tout réclamer ».

Le rituel ne doit pas obliger à jouer longtemps : si le joueur se contente de réclamer et de relancer les files, il progresse quand même.

### 10.2 La série

- Jours consécutifs, remise à zéro à 04:00 heure du serveur.
- Paliers : 3, 7, 14, 30, 60, 100, 180, 365.
- Récompenses : objets, reliques, blueprints, titres, skins.
- **Sceau de continuité** : un objet qui protège la série pendant une journée manquée. Maximum 2 en stock. Obtenu au jour 14, puis un par mois.
- La série ne donne pas de bonus de production permanent supérieur à +5 %. Elle donne surtout de la collection et des objets.
- Le calendrier de 28 jours continue même si la série tombe : on ne punit pas deux fois.

### 10.3 Les ordres du jour

Trois ordres parmi :

- Construire ou améliorer un bâtiment.
- Lancer une recherche.
- Construire un vaisseau.
- Espionner une planète.
- Lancer une flotte.
- Gagner un combat.
- Lancer une expédition.
- Recycler un champ de débris.

Récompenses : ressources, fragments, reliques, points de commandement. Un ordre peut être remplacé une fois par jour.

### 10.4 Le retour

| Absence | Récompense | Protection |
|---|---|---|
| 3 à 6 jours | Pack retour : 2 h de production, 1 objet | 48 h de raids IA réduits |
| 7 à 29 jours | Pack retour : 6 h de production, 2 objets | 72 h de protection |
| 30 jours et plus | Pack « Retour du commandant » : 12 h de production, choix entre 3 bonus | 7 jours de protection |

Le rapport de retour explique ce qui s'est passé, ce qui a été perdu et ce qui aurait pu l'éviter. Aucun bâtiment ni recherche n'est perdu.

### 10.5 Collection long terme

- **Blueprints** : variantes cosmétiques de vaisseaux, titres de planètes.
- **Reliques** : objets de lore, musée de l'empire.
- **Titres** : « Défenseur de Sol », « Fléau des pirates », « Patient ».
- **Succès** : 50 à 100 objectifs.
- **Chronique** : les grands événements de la partie, générés par le directeur et le LLM.

### 10.6 Éthique

- Pas de paiement réel, pas de caisse, pas de monnaie premium.
- Pas de « connecte-toi ou perds tout » : l'empire continue, seules les occasions passent.
- Pas de culpabilisation dans les notifications.
- Le mode vacances gèle la série et le monde.
- Les récompenses sont modestes : la progression reste économique.
- Le jeu doit rester agréable si le joueur s'absente une semaine.

### 10.7 Indicateurs

- Rétention J1, J7, J30.
- Longueur moyenne de série.
- Taux de réclamation du cadeau.
- Durée moyenne de session.
- Taux de retour après 7 jours d'absence.
- Utilisation des objets.
- Nombre de guerres IA-IA par semaine.

---

## 11. Interface

- Menu-first : barre de ressources, navigation latérale, panneau central, contexte, ticker.
- 3D dans un onglet ou en arrière-plan, jamais à la place des menus.
- Densité contrôlée : une information importante par écran.
- Actions en un clic : construire, rechercher, lancer, réclamer.
- Filtres et tri dans toutes les listes.
- Accessibilité : clavier, contraste, réduction des animations.

Schémas : [UI.md](UI.md).

---

## 12. 3D

### 12.1 Carte stratégique

- Galaxie en 3D, empires colorés, flottes, menaces, portée.
- Heatmap de puissance et de contrôle.
- Filtres : militaire, économique, relations, activité.

### 12.2 Système

- Soleil, planètes, lunes, ceinture, défenses, flottes entrantes et sortantes.
- Trajectoires et temps d'arrivée.
- Clic sur une planète : panneau latéral.

### 12.3 Combat

- Replay depuis le journal.
- Escadrons, lasers, boucliers, explosions.
- Barres de force, rounds, pertes.
- Modes cinématique et analyse.

### 12.4 Style

- Low-poly lisible, palette bleu nuit / cyan / ambre.
- Planètes procédurales, vaisseaux à silhouettes distinctes.
- Interface en verre fumé, icônes SVG.

---

## 13. Onboarding

### 13.1 Premières 10 minutes

- Une seule planète, quelques bâtiments.
- Objectif guidé : mine de métal 2, centrale solaire 1, labo 1, énergie 1.
- Premier cadeau quotidien expliqué.
- Premier ordre : construire une mine.
- Première sonde et premier rapport.

### 13.2 Premier jour

- Premier transporteur.
- Premier voisin IA présenté par un message.
- Premier ordre de flotte.
- Explication du rapport de la nuit.

### 13.3 Première semaine

- Première colonie.
- Premier croiseur.
- Premier raid ou première défense.
- Premier choix diplomatique.

Pas de tutoriel forcé de 30 minutes. Des cartes contextuelles, une aide consultable, et des objectifs qui se déclenchent au bon moment.

---

## 14. Absence et équité

- Les attaques hors ligne existent.
- Protection de début tant que le joueur n'a pas de défense minimale.
- Mode vacances.
- Flottesave possible.
- Les IA n'attaquent que si le profit est réel.
- Rapport de retour détaillé.
- Aucune perte de bâtiment ou de recherche.

---

## 15. Fin de campagne

Pas de fin imposée. Des victoires optionnelles :

- Détruire l'armada pirate.
- Contrôler trois systèmes majeurs.
- Construire un ouvrage monumental (anneau orbital, étoile de la mort).
- Être premier au score avec 2× le deuxième.

Après une victoire, le monde continue en bac à sable, ou une nouvelle galaxie peut être lancée avec un titre meta. Pas de reset forcé.

---

## 16. Direction artistique

- Palette : bleu nuit, cyan, ambre, touches de rouge pour les alertes.
- Formes : low-poly, silhouettes nettes, pas de détail inutile.
- Textures : procédurales pour les planètes, atlas pour les effets.
- Typographie : sans-serif condensée pour les chiffres, lisible en petit.
- Pas de reprise des visuels OGame.

Assets : [ASSETS.md](ASSETS.md). Références : [REFERENCES.md](REFERENCES.md).

---

## 17. Périmètre

### 17.1 MVP

- Économie, bâtiments, recherches, chantier, défenses.
- Flottes, combats, débris, lunes.
- Colonisation, expéditions.
- IA 10 empires, diplomatie simple.
- Menus, sauvegarde serveur, rapport de retour.
- Carte 3D et replay de combat.
- Rétention : cadeau, série, 3 ordres, retour.

### 17.2 V1

- Objets complets, blueprints, musée.
- Directeur IA, événements, chronique.
- LLM pour les messages et la diplomatie.
- Mode basse qualité, audio, accessibilité.

### 17.3 Après

- Lifeforms.
- Deuxième galaxie.
- Modules de vaisseaux.
- Multijoueur LAN optionnel.

---

## 18. Risques

- **Scope** : trop de mécaniques avant un jeu jouable.
- **Équilibrage** : explosion exponentielle, IA trop forte ou trop passive.
- **Rétention** : transformer le rituel en obligation.
- **3D** : performance et lisibilité.
- **API** : dépendance, coût, incohérence.
- **Juridique** : nom et visuels originaux.

---

## 19. Sources

- Mécaniques : [MECANIQUES-OGAME.md](MECANIQUES-OGAME.md)
- IA et serveur : [IA-ET-SIMULATION-PERSISTANTE.md](IA-ET-SIMULATION-PERSISTANTE.md)
- Données : [DATA-ITEMS.md](DATA-ITEMS.md)
- Interface : [UI.md](UI.md)
- Plan de dev : [DEV-PLAN.md](DEV-PLAN.md)

## Boucle quotidienne et expéditions (patch pré-playtest)

Les trois ordres du jour rapportent désormais 30 minutes de production chacun
et un bonus de 60 minutes + un objet commun quand les trois sont réclamés (une
fois par jour). Les expéditions en position 16 suivent une table de risques et
de gains (ressources, vaisseaux, objets, embuscades, retards, trou noir), avec
une protection des flottes de moins de 50 000 de structure.
