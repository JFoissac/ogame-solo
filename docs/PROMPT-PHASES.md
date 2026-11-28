# Prompts des phases 2, 3 et 4

Ce fichier n'est pas un prompt à coller. C'est la méthode et les briefs qui serviront à rédiger, le moment venu, un prompt par phase.

Le prompt du sprint 1 (interface de gestion, mode local) est écrit sur l'état réel du dépôt : [PROMPT-SPRINT-1.md](PROMPT-SPRINT-1.md). Le prompt du sprint 2 (IA v1 et long game, phase 4) est écrit sur l'état réel du dépôt : [PROMPT-SPRINT-2.md](PROMPT-SPRINT-2.md). **Phase 4 franchie** : `docs/RAPPORT-SPRINT-2.md` et `docs/LONG-GAME.md` font foi.

La revue du Sprint 2 a trouvé des défauts réels non couverts par les portes : portées de raid et de diplomatie trop courtes pour la carte (5 rivaux sur 9 inatteignables), appel aux armes documenté en D41 mais absent du code, directeur sans effet mesurable, logistique bloquée par une origine sans cargo, ticker qui se chevauche. Le prompt de correction est [PROMPT-CORRECTION-2.md](PROMPT-CORRECTION-2.md) ; il doit être exécuté avant le serveur.

Le prompt de la phase 5 (serveur, persistance, `RemoteGameSession`) est [PROMPT-SPRINT-3.md](PROMPT-SPRINT-3.md). Il s'arrête au serveur local prouvé : aucun déploiement VPS, aucun accès à MediaHub. Le déploiement réel sera un sprint séparé, avec l'accord de Donwar et l'agent Sentinelle. Les briefs ci-dessous restent la référence pour les phases suivantes.

## 1. Règle de rédaction

Un prompt de phase ne se rédige pas à l'avance. Il se construit à partir de trois entrées réelles :

1. le compte rendu de la porte précédente (ce qui est prouvé, les écarts, les findings ouverts) ;
2. l'état réel du dépôt (arborescence, modules existants, commandes, tests) ;
3. le brief de la phase ci-dessous, recoupé avec `DEV-PLAN.md`.

Un prompt écrit avant le code cite des fichiers qui n'existent pas et des abstractions qui vont changer. C'est la meilleure façon de faire dériver l'agent.

Chaque prompt de phase reprend **à l'identique** les sections de posture du prompt de lancement : règles dures, orchestration par subagents, boucle ultra critique, portes, definition of done. Seules changent la mission, la liste des contrats et les critères d'acceptation.

## 2. Squelette

```text
Tu reprends OGame Solo à la fin de la phase <N-1>, porte franchie.
Dépôt : C:\Bureau\Dev\ogame-solo. Lis d'abord docs/DECISIONS.md, docs/QUESTIONS.md,
docs/BACKLOG.md, le compte rendu de la porte <N-1>, puis le code des modules <...>.

Mission : phase <N> du DEV-PLAN.md, rien de plus.
État de départ : <ce qui existe et qui marche, avec les commandes de vérification>.
Périmètre : <contrats à livrer, un par un>.
Hors périmètre : <phases suivantes, fonctionnalités voisines>.
Contrats : <entrées, sorties, invariants, cas d'erreur pour chaque module>.
Critères d'acceptation : <mesures, pas d'intentions>.
Pièges connus : <les erreurs déjà identifiées dans cette phase>.
Porte de sortie : <le rapport et l'arrêt net, sans enchaîner sur la phase suivante>.

Reprends les règles dures, l'orchestration par subagents et la posture critique
du prompt de lancement (docs/PROMPT-LANCEMENT.md). Un incrément n'est fini que
prouvé ; le critique n'est jamais l'auteur ; 0 bloquant à la porte.
```

## 3. Phase 2 — univers et flottes

**But** : les flottes volent, arrivent, reviennent et rapportent.

**Contrats à livrer**
- Coordonnées galaxie/système/position, distances et facteur de distance.
- Temps de vol : vaisseau le plus lent, pourcentage de vitesse, aller et retour.
- Carburant : formule, débit au départ, remboursement sur rappel.
- Missions : transport, stationnement, espionnage, colonisation, recyclage, expédition.
- Slots de flotte, rappel, arrivée, retour, résolution dans l'ordre des événements.
- Colonisation : champs, température, position, planète supplémentaire.
- Rapports de mission structurés.

**Critères d'acceptation**
- Temps de vol et carburant conformes aux formules, à l'arrondi documenté près.
- Une flotte rappelée revient correctement et libère son slot.
- Une flotte peut coloniser une deuxième planète et revenir.
- Les rapports sont cohérents et rejouables.
- Simulation de 30 jours avec flottes : aucun slot fuit, aucun événement perdu, déterminisme au hash.

**Pièges connus**
- Arrondis de temps et de carburant : les décider une fois, les tester aux bornes.
- Carburant débité au départ mais remboursé au rappel : ne pas compter deux fois.
- Ordre des événements à la même milliseconde : il doit être total et déterministe.
- Slot libéré à l'arrivée et non au départ.
- Colonisation : champs et température tirés par le RNG seedé, pas par l'horloge.

## 4. Phase 3 — combat et lunes

**But** : un combat complet, rejouable, avec débris et lune.

**Contrats à livrer**
- Moteur 6 rounds : ciblage, boucliers, coque, explosion, tirs rapides.
- Table de tirs rapides complète.
- Butin, débris, reconstruction des défenses.
- Lune : chance, taille, base lunaire, phalange.
- Journal de combat structuré, rejouable à l'identique.
- Harnais : 10 000 batailles aléatoires seedées.

**Critères d'acceptation**
- Aucun crash sur 10 000 batailles.
- Le journal rejoue le combat à l'identique.
- Pertes, débris et butin cohérents avec les règles.
- Le combat de référence du `DEV-PLAN.md` correspond.
- Aucune boucle infinie possible sur les tirs rapides.

**Pièges connus**
- Ordre de ciblage et regénération des boucliers par round.
- Tirs rapides en chaîne : borner ou prouver la terminaison.
- Butin plafonné par la capacité de soute.
- Débris et lune : formules distinctes, ne pas les mélanger.
- Défenses reconstruites : partielle, pas intégrale.

## 5. Phase 4 — IA

**But** : 10 empires vivent, se battent et produisent des histoires.

**Contrats à livrer**
- 10 empires, 5 personnalités, priorités distinctes.
- Couches : perception, stratégie, opérations, tactique, diplomatie, mémoire.
- Décisions déterministes : construire, rechercher, coloniser, attaquer, défendre, négocier.
- Mémoire bornée : rancunes, traités, derniers événements.
- Pas de LLM à cette phase.

**Critères d'acceptation**
- Une année simulée produit des expansions, des guerres, des alliances et des retournements.
- Aucun empire ne domine par un avantage d'information : l'IA ne voit que ce qu'elle peut percevoir.
- Aucun blocage : pas d'empire figé faute de décision.
- Performance : la simulation reste dans le budget de la phase précédente.
- Une même graine produit la même histoire.

**Pièges connus**
- IA omnisciente : lui donner l'état complet rend le jeu faux et ennuyeux.
- Choix à égalité : départage déterministe obligatoire.
- Emballements : une IA qui attaque toujours gagne ou meurt, jamais les deux.
- Mémoire infinie : la borner, sinon les décisions divergent.
- Économie et guerre déséquilibrées : mesurer les deux, pas seulement les batailles.

## 6. Ce qui ne change jamais

- Un prompt par phase, rédigé sur l'état réel du code, pas sur le plan seul.
- Un prompt commence directement par la mission : pas de titre ni de blockquote « à coller tel quel » dans le fichier. Le nom du fichier et l'index suffisent.
- Une seule phase par prompt, avec une porte d'arrêt explicite.
- Le même niveau d'exigence : déterminisme prouvé, perf mesurée, critique externe, tests qui échouent quand on casse le code.
- Aucune phase ne commence tant que la précédente n'est pas franchie et que ses findings majeurs ne sont pas fermés.
