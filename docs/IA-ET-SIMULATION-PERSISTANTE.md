# IA et simulation persistante — conception

Version 1 — 28/11/2026. Complément au dossier [MECANIQUES-OGAME.md](MECANIQUES-OGAME.md).

Direction retenue : simulation persistante lente, rythme OGame réel, partie qui dure des mois, menuing au centre, 3D pour lire la guerre, IA complexes qui vivent et se battent entre elles.

---

## 1. Le contrat de jeu

- Le monde tourne en temps réel, à vitesse ×1 par défaut.
- Le joueur se connecte quelques minutes par jour ; le monde continue quand le jeu est fermé.
- Les IA se développent, colonisent, se battent entre elles et attaquent le joueur.
- Une attaque peut arriver hors ligne. Le joueur la découvre dans un rapport de retour.
- La partie n'a pas de fin imposée. Des jalons donnent un cap, mais le monde peut durer des années.
- La 3D ne remplace pas les menus : elle montre la carte, les flottes, les rapports de force et les combats.

Conséquence technique : le jeu doit pouvoir avancer de plusieurs jours ou semaines en quelques secondes au chargement, sans perdre en cohérence. C'est le problème central, avant la 3D.

---

## 2. Le temps et le hors-ligne

Note : si le jeu tourne sur le VPS, le monde ne s'arrête pas quand le joueur ferme son navigateur. Le serveur tourne 24/7. Le rattrapage décrit ici sert au redémarrage du serveur et à la reconnexion du client ; il reste utile si on veut aussi une version locale.

### 2.1 Horloge

Tout est daté en secondes de jeu depuis une époque fixe. L'état sauvegarde :

```text
worldTime          temps de jeu courant
lastSimulatedAt    horodatage réel de la dernière simulation
eventQueue         événements datés (files, flottes, décisions IA)
```

En ligne, la simulation avance par pas de 1 à 5 secondes. En hors-ligne, on ne simule pas seconde par seconde : on saute d'événement en événement.

### 2.2 Rattrapage hors ligne

Principe : la production et les files peuvent être calculées analytiquement entre deux événements. On traite donc la liste chronologique des événements, pas une boucle de ticks.

```text
au chargement :
  elapsed = now - lastSimulatedAt
  si elapsed <= 0 : rien
  si elapsed > 30 jours : plafonner à 30 jours
  tant que worldTime < now :
    calculer le prochain événement :
      - fin de construction / recherche / vaisseau
      - arrivée ou retour de flotte
      - décision IA planifiée
      - stockage plein
      - batterie d'énergie qui change (mine construite, satellite détruit)
      - événement de monde (raid pirate, tempête, épave)
    avancer les ressources jusqu'à cet instant
    appliquer l'événement
    journaliser si important
```

La production entre deux événements est une fonction du temps. Avec un rendement énergétique constant, elle est linéaire ; quand le stockage se remplit, on calcule l'instant de saturation et on coupe. Quand l'énergie change, on recalcule le rendement. C'est ce qui permet de simuler un mois en quelques secondes.

### 2.3 Décisions IA hors ligne

Les IA ne décident pas à chaque seconde. Chaque empire a un calendrier :

```text
stratégie   : toutes les 6 à 12 heures de jeu
opérations  : toutes les 30 à 60 minutes de jeu
tactique    : à chaque événement (attaque entrante, arrivée de flotte, rapport)
diplomatie  : toutes les 6 à 12 heures de jeu
```

En rattrapage, on exécute ces décisions aux instants prévus. Une IA qui a passé 30 jours hors ligne aura pris environ 60 à 120 décisions stratégiques et 700 à 1 400 décisions opérationnelles : c'est suffisant pour qu'elle ait vécu, et assez léger pour le processeur.

### 2.4 Rapport de retour

Au chargement, un écran « Pendant votre absence » présente une chronologie :

- attaques subies et lancées, avec rapport de combat ;
- ressources produites, files terminées, niveaux gagnés ;
- mouvements IA visibles : guerres, colonies, flottes repérées ;
- pertes et butins ;
- événements de monde.

Chaque combat est rejouable en 3D. On peut filtrer par importance : un raid raté contre une sonde ne doit pas noyer un raid réussi contre la capitale.

> **V1 implémentée (D114)** : popup « Rapport de retour » après 4 h d'inactivité (onglet resté ouvert) ou 4 jours après fermeture de l'onglet. Elle affiche la variation nette des ressources, les constructions/recherches/unités terminées, les nouvelles colonies, les combats et les améliorations finançables. L'instantané de comparaison est local au navigateur ; la chronologie complète et le rejeu de chaque combat restent à faire.

### 2.5 Équité hors ligne

Le joueur doit pouvoir s'absenter sans que la partie soit perdue d'avance, mais sans supprimer la tension.

Règles proposées :

- Les IA n'attaquent que si elles ont une chance raisonnable de gagner et un butin intéressant. Pas de suicide.
- Les IA ne connaissent pas les flottes du joueur sans espionnage ou phalange.
- Protection de début tant que le joueur n'a pas une défense minimale et un premier transporteur.
- Mode vacances : le monde se met en pause pour le joueur (c'est un solo, la pause est juste). Cooldown de 24 h avant de pouvoir le réactiver.
- Le joueur peut « fleetsave » avant de fermer : envoyer sa flotte en mission longue, comme dans OGame.
- Si une attaque arrive pendant l'absence, elle est résolue normalement ; le rapport explique ce qui aurait pu l'éviter (défense insuffisante, flotte au sol, pas de lune).
- Option « mode tranquille » : les IA réduisent leurs raids hors ligne, mais elles continuent de se développer et de se battre entre elles. Pour ceux qui veulent le frisson sans la punition.

Le défaut recommandé : attaques hors ligne activées, mode vacances disponible, protection de début, et rapport détaillé.

---

## 3. L'IA

### 3.1 Ce que « complexe » veut dire

Pas une IA qui joue parfaitement. Une IA qui donne l'impression d'un empire vivant :

- elle a une économie cohérente et ne gaspille pas ;
- elle a une armée adaptée à ce qu'elle craint ;
- elle se souvient des coups reçus ;
- elle attaque les faibles et évite les forts ;
- elle change d'avis quand la guerre tourne mal ;
- elle se bat contre les autres IA, pas seulement contre le joueur ;
- elle a des personnalités différentes.

C'est un assemblage de décisions par utilité, de planification et de diplomatie. Faisable, mais il faut le concevoir par couches pour éviter le bot omniscient et le bot stupide.

### 3.2 Les couches

```text
Perception     → met à jour la connaissance du monde (planètes, flottes, scores)
Stratégie      → choisit un cap : survivre, expandre, tech, raid, dominer
Opérations     → files de construction, recherche, flotte, cibles
Tactique       → réaction immédiate : défendre, fuir, contre-attaquer
Diplomatie     → guerres, paix, alliances, rancunes
Mémoire        → ce qui a été vu, perdu, promis
Personnalité   → paramètres qui biaisent toutes les décisions
Directeur      → régule la difficulté et l'intérêt du monde
```

Chaque couche ne parle qu'à la suivante par un état explicite. On peut tester l'économie sans l'armée, l'armée sans la diplomatie, etc.

### 3.3 Le solveur économique

À chaque décision d'opérations, l'IA évalue les actions possibles avec les mêmes formules que le joueur :

```text
valeur = gain_marginal / (coût_total × temps_restant)
```

Le gain marginal est :

- la production supplémentaire pour une mine ;
- l'énergie supplémentaire pour une centrale ;
- la capacité de stockage pour un entrepôt ;
- la valeur de déblocage pour un laboratoire, un chantier, une recherche ;
- la valeur militaire pour un vaisseau ou une défense.

Contraintes :

- énergie positive ;
- stockage suffisant pour 24 h de production ;
- champs disponibles ;
- prérequis ;
- file de chantier libre ;
- réserve pour la prochaine technologie ou le prochain vaisseau.

Règles de bon sens :

- construire l'énergie avant les mines quand le rendement baisse ;
- garder une réserve de deutérium pour le carburant ;
- ne pas lancer une recherche trop chère si elle bloque l'économie ;
- coloniser quand l'astrophysique et le vaisseau colon sont prêts ;
- construire les défenses quand la menace augmente.

L'IA ne doit pas osciller : elle garde un plan sur plusieurs décisions et ne change de priorité que si un événement le justifie.

### 3.4 Le solveur militaire

Score de puissance :

```text
puissance = Σ (attaque × 1,0 + bouclier × 0,6 + coque × 0,4) × facteur_tir_rapide
```

Menace :

- flottes connues dans un rayon de N systèmes ;
- attaques entrantes détectées ;
- voisins dont le score dépasse le sien ;
- guerres en cours.

Choix de cible :

```text
profit = butin_estimé - carburant - pertes_estimées
risque = défense_estimée / flotte_envoyée
attaquer si profit > seuil et risque < seuil
```

L'IA préfère les cibles proches, faibles et riches. Elle espionne avant d'attaquer si elle a des sondes. Elle attaque les expéditions et les flottes à quai si elle peut les intercepter. Elle défend ses planètes avec des tourelles et une flotte de réaction.

Composition de flotte :

- contre des chasseurs : croiseurs et étoiles ;
- contre des défenses : bombardiers et destroyers ;
- contre des flottes lourdes : croiseurs de bataille et reapers ;
- contre des cibles sans défense : transports et recyclables.

L'IA n'envoie pas toute sa flotte au combat : elle garde une réserve pour défendre.

### 3.5 La diplomatie

Matrice de relations entre empires, de −100 à +100.

États :

- neutre ;
- hostile ;
- guerre ;
- paix ;
- alliance.

Actions :

- déclarer la guerre ;
- proposer la paix ;
- proposer une alliance ;
- rompre une alliance ;
- raid limité sans guerre ;
- aider un allié (défense, attaque coordonnée).

Évaluation :

```text
relation = base
         + affinité de personnalité
         - rancune (coups reçus)
         + menace commune
         - différence de puissance
         + proximité (les voisins se battent plus)
```

Les IA doivent se battre entre elles sans le joueur. Une guerre IA-IA peut durer des jours, produire des débris, attirer des pirates et changer la carte. Le joueur peut l'observer, en profiter, ou intervenir.

Le joueur a un écran de diplomatie simple : messages, offres de paix, pactes de non-agression. Les IA répondent selon leur personnalité et leurs intérêts. Pas besoin d'un arbre de dialogue complexe au MVP.

### 3.6 Mémoire et brouillard

Chaque empire stocke :

```text
planètes connues : coordonnées, propriétaire, dernière observation
flottes connues  : composition estimée, destination, heure d'arrivée
défenses connues : estimation, dernière observation
relations        : score, historique, traités
rancunes         : dernier attaquant, pertes subies
```

Les informations vieillissent. Une flotte vue il y a 2 jours n'est plus fiable. L'IA raisonne sur des estimations, pas sur l'état réel. C'est ce qui l'empêche d'être omnisciente et ce qui rend l'espionnage utile.

### 3.7 Personnalités

Cinq profils, avec des paramètres :

| Profil | Économie | Militaire | Expansion | Risque | Spécialité |
|---|---:|---:|---:|---:|---|
| Mineur | 0,60 | 0,20 | 0,20 | 0,20 | Défense, production |
| Raider | 0,30 | 0,60 | 0,10 | 0,70 | Flottes rapides, raids |
| Explorateur | 0,30 | 0,20 | 0,50 | 0,30 | Astrophysique, expéditions |
| Bâtisseur | 0,50 | 0,30 | 0,20 | 0,10 | Lunes, défenses, tall |
| Opportuniste | 0,40 | 0,40 | 0,20 | 0,50 | Attaque le faible, change de camp |

Chaque profil a des préférences de recherche, de composition de flotte et de cibles. Deux mineurs ne jouent pas pareil : l'un fortifie sa capitale, l'autre étale des colonies.

### 3.8 Le directeur

Une couche méta, discrète, qui regarde le monde du point de vue du joueur :

- Si le joueur domine : les IA forment une coalition, les pirates montent d'un cran, un événement crée un rival.
- Si le joueur souffre : les IA se concentrent ailleurs, un événement offre une opportunité, un voisin propose la paix.
- Si le monde s'endort : une guerre IA-IA éclate, une flotte pirate apparaît, une épave est signalée.

Le directeur ne triche pas sur les ressources. Il oriente les décisions et les événements. Il doit rester invisible : le joueur ne doit pas voir « le jeu m'a aidé ».

### 3.9 Performance

Ordre de grandeur :

- 10 empires, 4 à 6 planètes chacun, 250 systèmes.
- Décisions stratégiques : 10 empires × 4 par jour = 40.
- Décisions opérationnelles : 10 × 48 = 480 par jour.
- Combats : quelques-uns par jour, sauf guerre majeure.
- Rattrapage de 30 jours : environ 15 000 décisions, quelques centaines de combats. Objectif : moins de 2 secondes sur un laptop.

Techniques :

- file d'événements triée ;
- pas de boucle par seconde hors ligne ;
- combats agrégés au-delà de 2 000 unités ;
- cache des scores de puissance ;
- journal circulaire pour ne pas gonfler la sauvegarde.

---

## 4. Le monde

### 4.1 Taille

Pour un solo, une galaxie suffit. Proposition :

- 1 galaxie, 250 systèmes, 15 positions.
- 10 empires IA, dont 2 à 3 voisins proches du joueur.
- 3 à 5 nids pirates neutres.
- Position 16 pour les expéditions.

Une seule galaxie garde la carte lisible en 3D et évite les temps de trajet absurdes. On peut ajouter une deuxième galaxie plus tard, pour l'endgame.

### 4.2 Départ

Le joueur commence sur une planète mère, avec :

- 2 à 3 voisins IA dans un rayon de 20 systèmes ;
- un nid pirate à 30-50 systèmes ;
- une zone neutre à coloniser.

Les IA ne commencent pas toutes à côté : certaines sont déjà en guerre, d'autres isolées.

### 4.3 Territoires

Pas de frontières dures. On affiche :

- la portée des flottes ;
- les systèmes régulièrement patrouillés ;
- les planètes colonisées ;
- les zones de guerre (combats récents) ;
- les routes commerciales ? OGame n'en a pas ; on peut afficher les flux de flottes.

La carte de puissance est une projection : plus une zone est couverte par des flottes et des défenses, plus elle est « contrôlée ».

### 4.4 Actualités

Un flux d'actualités généré par les événements :

- « L'empire X a attaqué la planète Y. »
- « Une flotte inconnue approche de votre système. »
- « Guerre entre X et Y. »
- « Un champ de débris important a été détecté. »
- « Une expédition a disparu. »

C'est le journal du monde. Il donne l'impression que les IA vivent même quand le joueur ne regarde pas.

### 4.5 Progression longue

Pas d'actes forcés. Des jalons :

- première colonie ;
- premier croiseur ;
- première lune ;
- première expédition réussie ;
- destruction d'un nid pirate ;
- première guerre gagnée contre une IA ;
- construction d'une étoile de la mort ;
- domination d'un secteur.

Chaque jalon donne une récompense, un titre, ou un événement. La partie peut continuer après.

---

## 5. La 3D de guerre

### 5.1 Carte stratégique

Vue galaxie en 3D :

- étoiles et systèmes ;
- couleurs par empire ;
- flottes en mouvement, avec trajectoires et heures d'arrivée ;
- zones de menace (heatmap) ;
- rapport de force par système ;
- brouillard de guerre : ce que le joueur sait seulement.

Filtres :

- puissance militaire ;
- économie ;
- activité récente ;
- relations ;
- portée de ses propres flottes.

C'est l'écran « autour de moi » : on voit qui est fort, qui bouge, qui attaque.

### 5.2 Vue système

- soleil, planètes, lunes ;
- défenses et flottes à quai ;
- flottes entrantes et sortantes ;
- portée de la phalange ;
- champs de débris ;
- nids pirates.

Les flottes sont des icônes 3D avec une queue de trajectoire. Un clic ouvre le panneau de la flotte.

### 5.3 Vision combat

Le combat est rejoué depuis le journal :

- formations par type de vaisseau ;
- lignes de tir ;
- impacts de bouclier ;
- explosions ;
- tirs rapides ;
- rounds ;
- pertes à chaque round ;
- barres de force des deux camps.

Modes :

- cinématique : caméra automatique, ralenti sur les explosions ;
- analyse : caméra libre, pause, avance round par round, sélection d'une unité ;
- vue tactique : positions de force, réserves, cibles prioritaires.

La 3D ne calcule pas l'issue. Elle illustre un résultat déjà décidé par la simulation. C'est ce qui garantit la cohérence et permet de rejouer.

### 5.4 Positions de force

Une couche d'analyse affiche :

- la puissance de chaque groupe ;
- les réserves ;
- les unités vulnérables ;
- les cibles à fort impact ;
- l'évolution du rapport de force round par round.

En vue système, la même idée s'applique : flottes alliées, ennemies, neutres, avec une jauge de puissance et une estimation du temps d'arrivée.

### 5.5 Performance

- escadrons de 10 à 50 vaisseaux ;
- instancing ;
- LOD ;
- particules GPU ;
- pas de physique ;
- pause du rendu hors écran ;
- mode basse qualité.

---

## 6. Feuille de route

L'ordre est important : l'IA et le temps persistant d'abord, la 3D ensuite. Sinon on anime un jeu qui ne tient pas.

### Phase A — Simulation headless

- Moteur de simulation pur (économie, files, flottes, combat).
- IA à 3 couches + diplomatie.
- Rattrapage hors ligne.
- CLI pour simuler 1 an en quelques secondes.
- Métriques : croissance des empires, guerres, raids, stagnation, domination.

C'est la phase la plus importante. Si le monde ne produit pas d'histoires intéressantes sans interface, la 3D ne sauvera rien.

### Phase B — Interface de gestion

- Menus OGame : ressources, bâtiments, recherche, chantier, flotte, galaxie, défenses.
- Sauvegarde, rapports, journal.
- Écran de retour.
- Diplomatie simple.

### Phase C — 3D carte

- Vue galaxie, vue système.
- Flottes, trajectoires, menaces.
- Coloration des empires.

### Phase D — 3D combat

- Replay depuis le journal.
- Caméra, lasers, boucliers, explosions.
- Modes cinématique et analyse.

### Phase E — Finition

- Équilibrage long terme.
- Événements, directeur.
- Lifeforms.
- Audio, accessibilité, performance.

---

## 7. LLM via API (DeepSeek / Gemini Flash)

### 7.1 Verdict

OUI, et c'est plus simple qu'un modèle local : aucune RAM ni GPU à réserver sur le VPS. On appelle DeepSeek ou Gemini Flash par API, avec un contexte de 400 à 800 tokens et une sortie JSON de 100 à 150 tokens. À 40 à 80 appels par jour, le coût est négligeable, souvent quelques centimes par mois. Le LLM ne pilote toujours pas les ticks : il choisit parmi des options déjà chiffrées.

Le seul moyen de faire exploser la facture est d'appeler le modèle à chaque tick ou de lui envoyer tout l'état. On ne fait ni l'un ni l'autre.

### 7.2 Architecture

```text
serveur de jeu (autoritaire)
  tick, économie, flottes, combat, base de données
        |
        v
planificateur déterministe (utilité)
  produit un résumé compact + 4 à 6 options chiffrées
        |
        v
worker API (DeepSeek / Gemini Flash)
  choisit une option, une posture, un message
  sortie JSON validée
        |
        v
le planificateur exécute ; fallback si erreur, timeout ou quota
```

Le LLM ne touche jamais l'état directement. Il reçoit un résumé et des options, il renvoie un choix. Si le JSON est invalide, si l'API est indisponible ou si le quota est atteint, l'IA déterministe prend le relais sans que le joueur le voie.

### 7.3 Cadence et déclenchement

- Une décision LLM par empire toutes les 6 à 12 heures de jeu.
- 10 empires = 20 à 60 appels par jour, souvent moins.
- Pas de call systématique : on n'appelle que si le planificateur détecte un vrai point de décision (guerre, paix, nouvelle colonie, menace, surplus).
- Appels supplémentaires pour les événements majeurs : déclaration de guerre, offre de paix, première rencontre avec le joueur.
- Un appel groupé par jour pour les actualités du monde.
- Pas d'appel par tick, pas d'appel par combat.
- File d'attente asynchrone : une réponse en 2 à 5 secondes n'a aucun impact sur le jeu.

### 7.4 Contexte optimisé

Le contexte complet ne doit pas dépasser 800 tokens. Tout ce qui est statique (persona, règles, schéma de sortie) est mis en cache par le fournisseur.

```text
[bloc fixe, caché]
Persona : 3 phrases, objectifs, seuils de risque.
Règles : choisir une option, ne pas inventer de chiffres.
Schéma JSON : 5 champs.

[bloc variable, 400 à 500 tokens]
Empire : nom, âge, score, 3 chiffres clés (ressources, flotte, défense).
Planètes : nombre, la plus exposée, la plus riche.
Recherche : 3 niveaux clés.
Relations : joueur + 3 voisins, score, dernière action, rancune.
Mémoire : 5 événements marquants, pas plus.
Options : 4 à 6 choix, chacun avec coût, durée, bénéfice, risque.
```

On n'envoie jamais :

- la liste complète des planètes et des flottes ;
- l'historique complet ;
- les formules ;
- les messages du joueur en vrac.

### 7.5 Sortie

Sortie JSON courte, 100 à 150 tokens maximum :

```json
{
  "optionId": "build_colony",
  "target": "3:45:8",
  "stance": "neutral",
  "message": "Nous avons besoin d'espace.",
  "confidence": 0.7
}
```

- `optionId` doit appartenir à la liste fournie.
- `target` doit être une cible connue ou vide.
- `message` est limité à 200 caractères.
- `confidence` sert au planificateur : en dessous de 0,4, on ignore et on garde le plan déterministe.

Validation : schéma JSON + règles métier (option disponible, cible existante, ressources suffisantes). Si invalide, fallback.

### 7.6 Coût

Ordre de grandeur :

```text
60 appels/jour × 800 tokens d'entrée  = 48 000 tokens/jour
60 appels/jour × 150 tokens de sortie  =  9 000 tokens/jour
soit environ 1,4 M d'entrée et 270 k de sortie par mois
```

À ce volume, même sur un modèle payant, la facture reste dans les centimes ou quelques dollars par mois. Les leviers :

- modèle le moins cher qui passe le test de qualité ;
- cache de contexte pour le bloc fixe ;
- budget de réflexion bas ou nul pour les décisions routines ;
- appels groupés pour les actualités ;
- aucun appel si le plan déterministe suffit ;
- plafond de dépense mensuel et alerte.

À vérifier : la grille tarifaire actuelle de DeepSeek et de Gemini, qui change souvent.

### 7.7 Modèles

- DeepSeek : bon rapport qualité/prix pour la stratégie et la diplomatie. Utiliser le mode non-raisonneur ou un budget de réflexion bas pour les routines ; garder le raisonnement pour les décisions majeures.
- Gemini Flash ou Flash-Lite : rapide et bon marché pour les messages, les actualités et les choix simples. Budget de réflexion bas ou nul.
- Un fournisseur principal, un second en secours.
- On peut escalader vers un modèle plus fort uniquement pour une déclaration de guerre ou un traité de paix.
- Pas de modèle local au début. On pourra en ajouter un plus tard si l'API devient un point de blocage.

### 7.8 Risques

- API indisponible ou quota atteint : fallback déterministe, aucun blocage du jeu.
- JSON invalide : schéma, validation, fallback.
- Chiffres inventés : le modèle ne calcule rien, il choisit parmi des options chiffrées.
- Incohérence long terme : mémoire compacte en base, 5 événements maximum dans le contexte.
- Injection de prompt via les messages du joueur : les messages sont des données, pas des instructions ; aucun outil donné au modèle.
- Dérive des coûts : gating, plafond, logs de tokens par appel.
- Confidentialité : on n'envoie que l'état du jeu, jamais de données personnelles.

### 7.9 Recommandation

1. Phase A sans LLM : IA déterministe, mesurer les guerres et la croissance.
2. Phase B : LLM pour les messages, les actualités et la diplomatie. C'est là qu'il apporte le plus pour le moins de risque.
3. Phase C : LLM pour le choix stratégique parmi des options chiffrées.
4. Comparer 6 mois de simulation avec et sans LLM : nombre de guerres, diversité, stagnation, coût, latence.
5. Ne jamais bloquer le jeu si l'API est indisponible.

Le LLM est un amplificateur de personnalité, pas le moteur du monde. C'est ce qui rend le projet faisable et bon marché.

### 7.10 Ce qu'il faut pour trancher

- Fournisseur principal : DeepSeek ou Gemini.
- Clé API stockée hors du dépôt (variable d'environnement ou vault).
- Plafond de dépense mensuel.
- Choix : les messages du joueur sont-ils envoyés au modèle ? Recommandation : non au début.
- Fréquence des actualités générées : une fois par jour suffit.

### 7.11 Conséquence : le jeu passe côté serveur

Si le jeu tourne sur le VPS, l'architecture change :

- La simulation est autoritaire et tourne 24/7 sur le VPS.
- Le navigateur est un client : React + Three.js, connecté en WebSocket.
- La sauvegarde est côté serveur (SQLite ou PostgreSQL), avec backups.
- Le monde n'a plus besoin d'être « rattrapé » quand le joueur ferme le navigateur : il continue. Le rattrapage ne sert qu'au redémarrage du serveur ou à la reconnexion du client.
- Le worker API tourne à côté, avec une file d'attente ; il n'a pas besoin de GPU ni de RAM supplémentaire.
- IndexedDB ne sert plus qu'aux préférences d'interface et au cache d'assets.

Le LLM ne pèse plus sur la RAM du VPS. La seule charge ajoutée est le worker, la file d'attente et les logs.

---

## 8. Décisions ouvertes

1. Attaques hors ligne : complètes (recommandé pour la tension) ou réduites (mode tranquille) ?
2. Nombre d'empires : 8, 10 ou 12 ?
3. Diplomatie : simple (paix/guerre) ou avec alliances et pactes ?
4. Fin de partie : monde infini avec jalons, ou victoire optionnelle après domination ?
5. Fréquence de jeu visée : quelques minutes par jour, ou sessions de 30 minutes plusieurs fois par jour ?
6. Fournisseur LLM principal : DeepSeek ou Gemini Flash ?
7. Le LLM génère-t-il seulement les messages et la diplomatie, ou aussi les choix stratégiques ?

---

## 9. Sources

- Dossier mécanique : [MECANIQUES-OGAME.md](MECANIQUES-OGAME.md)
- OWiki, temps de vol et carburant : https://www.owiki.de/index.php/Flugzeit
- OWiki, combat : https://www.owiki.de/index.php/Kampf
- Sidian, combat : https://sidian.app/s/ogame-wiki/guides/combat-mechanics
- Sidian, expéditions : https://sidian.app/s/ogame-wiki/guides/expeditions
- OGame Wiki, classes : https://ogame.fandom.com/wiki/Class
