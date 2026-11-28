# Plan de développement long

Version 1 — 28/11/2026. Plan complet, dépendances, critères d'acceptation et découpage des tâches pour Gemini Neon.

---

## 1. Principes

1. **Le monde avant la 3D.** On valide l'économie, l'IA et le temps persistant en headless avant d'animer quoi que ce soit.
2. **Server-authoritative.** La simulation tourne sur le VPS 24/7 ; le navigateur est un client.
3. **Déterminisme.** Même graine + mêmes commandes = même état. Les combats sont rejouables.
4. **Data-driven.** Toutes les valeurs sont dans `data/`, jamais en dur dans un composant.
5. **Vertical slices.** Chaque phase produit quelque chose de jouable ou de vérifiable, pas seulement des couches.
6. **Tests d'abord sur les formules.** Les erreurs de coût, de temps ou de combat coûtent cher plus tard.

---

## 2. Workstreams

| Code | Workstream | Responsable |
|---|---|---|
| SIM | Simulation, économie, flottes, combat | Dev + Gemini |
| AI | IA, diplomatie, directeur | Dev + Gemini |
| SRV | Serveur, base, WebSocket, auth | Dev + Gemini |
| UI | Interface React, menus, rétention | Dev + Gemini |
| 3D | Three.js, carte, combat | Dev + Gemini |
| DATA | Tables, schémas, migrations | Dev |
| CONTENT | Objets, événements, équilibrage | Dev |
| OPS | VPS, CI/CD, backups, monitoring | Dev |
| QA | Tests, performance, accessibilité | Dev + Gemini |

---

## 3. Phases

### Phase 0 — Fondations

**But** : un dépôt propre, testable, avec les types et le schéma de données.

Tâches :

- Initialiser le monorepo (`apps/server`, `apps/web`, `packages/sim`, `packages/data`).
- TypeScript strict, ESLint, Prettier, Vitest, Playwright.
- CI : typecheck, lint, tests, build.
- Schéma de sauvegarde v1 et types (`GameState`, `Empire`, `Planet`, `Fleet`, `Report`).
- ADR : serveur autoritaire, SQLite vs PostgreSQL, format des dates, RNG.
- Fichier `data/` initial avec 3 bâtiments et 2 vaisseaux pour le smoke test.
- CLI `pnpm sim --days 1`.

Livrable : `pnpm test` vert, `pnpm sim --days 1` produit un état.

Critères :

- Aucun `any` non justifié.
- Les types couvrent bâtiments, recherches, vaisseaux, défenses.
- Le RNG est seedé et reproduit le même état.
- La CI passe en moins de 5 minutes.

Estimation : 3 à 5 jours.

Gemini : GN-01 (schémas et types), GN-02 (squelette des formules).

---

### Phase 1 — Simulation core

**But** : l'économie tourne 30 jours sans intervention.

Tâches :

- Coûts, production, énergie, stockage, crawlers.
- Files de bâtiments, recherches, vaisseaux, défenses.
- Consommation et production par tick.
- Plafonds de stockage et rendement énergétique.
- Événements de fin de file.
- CLI de simulation avec rapport quotidien.
- Tests golden sur les valeurs de `DATA-ITEMS.md`.

Livrable : `pnpm sim --days 30 --seed 42` produit un rapport stable.

Critères :

- Aucune ressource négative.
- Les coûts et temps correspondent aux tableaux de référence à ±1 unité.
- La simulation est déterministe.
- 30 jours en moins d'une seconde.

Estimation : 1 à 2 semaines.

Gemini : GN-02, GN-03.

---

### Phase 2 — Univers et flottes

**But** : les flottes volent, arrivent, reviennent et rapportent.

Tâches :

- Coordonnées, distances, temps de vol, carburant.
- Vitesse du vaisseau le plus lent, pourcentage de vitesse.
- Missions : transport, stationnement, espionnage, colonisation, recyclage, expédition.
- Slots de flotte, rappel, retours.
- Colonisation : champs, température, position.
- Rapports de mission.

Livrable : une flotte peut coloniser une deuxième planète et revenir.

Critères :

- Les temps de vol correspondent aux formules.
- Le carburant est débité au départ.
- Une flotte rappelée revient correctement.
- Les rapports sont cohérents.

Estimation : 1 à 2 semaines.

Gemini : GN-03, GN-07 (API plus tard).

---

### Phase 3 — Combat et lunes

**But** : un combat complet, rejouable, avec débris et lune.

Tâches :

- Moteur 6 rounds, ciblage aléatoire, boucliers, coque, explosion 70 %.
- Tirs rapides, table complète.
- Butin, débris, reconstruction des défenses.
- Chance de lune, taille, base lunaire, phalange.
- Journal de combat structuré.
- Tests : cas connus + 10 000 batailles aléatoires.

Livrable : `pnpm sim --battle` rejoue un combat et produit le journal.

Critères :

- Aucun crash sur 10 000 batailles.
- Le journal est rejouable à l'identique.
- Les pertes, débris et butins sont cohérents.
- Le combat de référence (1 croiseur vs 2 lance-missiles + 1 laser lourd) correspond.

Estimation : 1 à 2 semaines.

Gemini : GN-04.

---

### Phase 4 — IA

**But** : 10 empires vivent, se battent et produisent des histoires.

Tâches :

- Perception, mémoire, brouillard.
- Planificateur économique par utilité.
- Planificateur militaire, composition de flotte, ciblage.
- Diplomatie : relations, guerres, paix, alliances.
- Directeur : difficulté, événements, éviter la stagnation.
- 5 personnalités.
- Simulation headless de 6 à 12 mois.
- Métriques : croissance, guerres, raids, stagnation.

Livrable : `pnpm sim --ai --days 365` produit un monde avec au moins une guerre IA-IA.

Critères :

- Aucun empire bloqué à zéro.
- Au moins une guerre IA-IA par mois simulé.
- Le joueur de test survit ou meurt selon la difficulté, pas au hasard.
- La simulation de 1 an tient en moins de 10 secondes.

Estimation : 2 à 3 semaines.

Gemini : GN-05, GN-06.

---

### Phase 5 — Serveur et persistance

**But** : le monde tourne 24/7 sur le VPS et le client se reconnecte.

Tâches :

- Serveur Node, SQLite ou PostgreSQL.
- WebSocket, auth single-user, sessions.
- Sauvegarde transactionnelle, snapshots, migrations.
- Rattrapage au redémarrage par événements.
- API de lecture/écriture pour l'UI.
- Backups et logs.

Livrable : serveur déployé, monde qui avance, client qui reçoit l'état.

Critères :

- Redémarrage sans perte.
- Rattrapage de 30 jours en moins de 2 secondes.
- Reconnexion client sans état incohérent.
- Aucun secret dans le client.

Estimation : 1 à 2 semaines.

Gemini : GN-07.

---

### Phase 6 — Interface de gestion

**But** : jouer 7 jours sans 3D.

Tâches :

- Shell React, barre de ressources, navigation, panneau de contexte.
- Aujourd'hui : cadeau, série, ordres, décret, rapport.
- Ressources, bâtiments, recherche, chantier, défenses.
- Flotte : composeur, cibles, carburant, ETA.
- Galaxie 2D de secours.
- Rapports, diplomatie, réglages.
- Accessibilité clavier.

Livrable : le jeu est jouable au menu, sans carte 3D.

Critères :

- Toutes les actions de la boucle quotidienne sont faisables.
- Aucune action critique ne demande plus de 3 clics.
- Le state client ne diverge pas du serveur.
- Lighthouse accessibilité > 90 sur les écrans principaux.

Estimation : 3 à 4 semaines.

Gemini : GN-08.

---

### Phase 7 — Carte 3D

**But** : voir la galaxie, les systèmes, les flottes et les menaces.

Tâches :

- Renderer, caméra, post-processing.
- Galaxie 3D, 250 systèmes, couleurs d'empire.
- Système solaire, planètes, lunes, orbites.
- Flottes, courbes, traînées, ETA.
- Picking, panneaux, filtres.
- Mode basse qualité.

Livrable : carte 3D fluide, synchronisée avec l'état serveur.

Critères :

- 60 fps sur desktop moyen.
- Moins de 150 draw calls.
- Aucune fuite mémoire après 30 minutes.
- La vue 2D reste disponible.

Estimation : 2 à 3 semaines.

Gemini : GN-09.

---

### Phase 8 — Combat 3D

**But** : revoir un combat et comprendre qui gagne, round par round.

Tâches :

- Viewer synchronisé sur le journal.
- Escadrons, lasers, boucliers, explosions.
- Barres de force, timeline, rounds.
- Modes cinématique et analyse.
- Replay, pause, vitesse.
- Performance sur 1 000 unités.

Livrable : un rapport de combat se rejoue en 3D.

Critères :

- Le viewer ne diverge jamais du journal.
- 60 fps sur un combat de 500 unités, 30 fps sur 1 000.
- Les pertes affichées correspondent au rapport.
- Le mode analyse permet de sélectionner une unité.

Estimation : 2 à 3 semaines.

Gemini : GN-10.

---

### Phase 9 — LLM API

**But** : des IA avec de la personnalité, sans coût ni blocage.

Tâches :

- Worker API, file d'attente, retries, timeout.
- DeepSeek principal, Gemini Flash en secours.
- Prompt compact, JSON schema, validation.
- Fallback déterministe.
- Budget, logs de tokens, cache.
- Messages, actualités, diplomatie.
- Choix stratégique parmi options.

Livrable : 10 empires avec des messages générés et des décisions variées.

Critères :

- Moins de 1 % de JSON invalide après validation.
- Aucun blocage du tick.
- Coût mensuel sous le plafond.
- Le jeu fonctionne LLM éteint.

Estimation : 1 à 2 semaines.

Gemini : GN-07, GN-08.

---

### Phase 10 — Contenu et rétention

**But** : donner envie de revenir 30 secondes par jour.

Tâches :

- Cadeau quotidien, série, calendrier, sceau.
- Trois ordres par jour, décret, secteur du jour.
- Rapport de retour, packs d'absence.
- Objets, drops, conversion en reliques.
- Blueprints, titres, succès, chronique.
- Événements, nids pirates, director.
- Tests de rétention simulée.

Livrable : un joueur peut revenir 30 jours et voir une progression.

Critères :

- Le rituel quotidien prend moins de 90 secondes.
- La série ne punit pas doublement.
- Aucune récompense ne casse l'économie.
- Le retour après 7 jours est compréhensible.

Estimation : 2 à 3 semaines.

Gemini : GN-08.

---

### Phase 11 — Finition et QA

**But** : un jeu stable, lisible et agréable.

Tâches :

- Audio, effets, transitions.
- Accessibilité, contraste, clavier.
- Performance, mémoire, chargement.
- Onboarding, aide contextuelle, états vides.
- Tests E2E, soak test 7 jours.
- Playtest externe.

Livrable : release candidate.

Critères :

- Aucun bug bloquant sur 7 jours.
- Temps de chargement initial < 5 s.
- Accessibilité clavier complète.
- Aucune erreur console en production.

Estimation : 2 semaines.

---

### Phase 12 — Déploiement et ops

**But** : le jeu tourne sur le VPS, sauvegardé et surveillé.

Tâches :

- Caddy, HTTPS, systemd, variables d'environnement.
- Base, migrations, backups quotidiens.
- Logs structurés, métriques, alertes.
- CI/CD, rollback, staging.
- Sécurité : auth, rate limit, secrets.
- Documentation d'exploitation.

Livrable : URL de production, monde persistant, backups testés.

Critères :

- Redémarrage serveur sans perte.
- Backup restauré avec succès.
- Aucun secret dans le dépôt.
- Monitoring alerte en cas d'arrêt.

Estimation : 1 semaine.

---

## 4. Packages pour Gemini Neon

Gemini Neon est traité ici comme un agent de code. Chaque package doit être autonome : contexte, fichiers, contraintes, tests d'acceptation, non-goals, format de rapport.

### GN-01 — Données et types

**Contexte** : `docs/DATA-ITEMS.md`, `docs/MECANIQUES-OGAME.md`.

**Produire** : `packages/data/src/*.ts` avec bâtiments, recherches, vaisseaux, défenses, objets. Schémas Zod. Types exportés. Tests de validation.

**Accepter** : `pnpm test packages/data` vert ; chaque entrée a un id stable, un nom, un coût, un facteur, des prérequis.

**Non-goals** : équilibrage, UI.

### GN-02 — Formules et tests

**Contexte** : section 17 de `MECANIQUES-OGAME.md`.

**Produire** : `packages/sim/src/formulas.ts`, `economy.ts`, tests golden.

**Accepter** : les valeurs de référence de `DATA-ITEMS.md` passent à ±1 ; co coût/temps/production/énergie/stockage.

**Non-goals** : files, événements, UI.

### GN-03 — File d'événements et rattrapage

**Contexte** : `IA-ET-SIMULATION-PERSISTANTE.md`, section 2.

**Produire** : `eventQueue.ts`, `offline.ts`, `catchUp(state, now)`, tests de 30 jours.

**Accepter** : 30 jours simulés en moins de 2 s ; aucun événement perdu ; état déterministe.

**Non-goals** : combat, IA.

### GN-04 — Moteur de combat

**Contexte** : section 7 de `MECANIQUES-OGAME.md`.

**Produire** : `combat.ts`, `CombatLog`, tests de cas connus + fuzz 10 000 batailles.

**Accepter** : journal rejouable, pas de crash, pertes/butin/débris cohérents.

**Non-goals** : 3D, équilibrage.

### GN-05 — IA économique

**Contexte** : `IA-ET-SIMULATION-PERSISTANTE.md`, sections 3.1 à 3.4.

**Produire** : `ai/economy.ts`, `ai/perception.ts`, tests de 90 jours.

**Accepter** : aucun empire bloqué, énergie positive, files non vides, croissance monotone.

**Non-goals** : diplomatie, combat.

### GN-06 — IA militaire et diplomatie

**Contexte** : sections 3.4 à 3.8.

**Produire** : `ai/military.ts`, `ai/diplomacy.ts`, `ai/director.ts`, tests de 1 an.

**Accepter** : au moins une guerre IA-IA par mois simulé, pas de suicide systématique, relations cohérentes.

**Non-goals** : LLM, UI.

### GN-07 — Serveur et API

**Contexte** : `MECANIQUES-OGAME.md` section 12, `IA-ET-SIMULATION-PERSISTANTE.md` section 7.11.

**Produire** : serveur Node, WebSocket, auth, endpoints, persistance, migrations, tests d'intégration.

**Accepter** : redémarrage sans perte, reconnexion, 30 jours de rattrapage, aucun secret client.

**Non-goals** : UI, 3D.

### GN-08 — Interface React

**Contexte** : `UI.md`, `GAME-DESIGN.md`.

**Produire** : shell, navigation, écrans Aujourd'hui, Ressources, Recherche, Chantier, Flotte, Rapports, composants.

**Accepter** : boucle quotidienne complète, accessibilité clavier, pas de divergence d'état.

**Non-goals** : 3D, équilibrage.

### GN-09 — Carte 3D

**Contexte** : `GAME-DESIGN.md` section 12, `ASSETS.md`.

**Produire** : renderer, galaxie, système, planètes, flottes, picking, LOD, mode basse qualité.

**Accepter** : 60 fps, 150 draw calls, 250 systèmes, aucune fuite après 30 min.

**Non-goals** : combat 3D, assets finaux.

### GN-10 — Viewer de combat

**Contexte** : journal de combat, `GAME-DESIGN.md` section 12.3.

**Produire** : viewer, escadrons, lasers, boucliers, explosions, barres de force, timeline.

**Accepter** : synchronisation parfaite avec le journal, 60 fps sur 500 unités.

**Non-goals** : moteur de combat, équilibrage.

### GN-11 — Pipeline d'assets

**Contexte** : `ASSETS.md`.

**Produire** : scripts SVGO, slicing de spritesheets, atlas, manifest, hash.

**Accepter** : `pnpm assets:build` produit `public/assets` reproductible, avec `LICENSES.md`.

**Non-goals** : création artistique.

### GN-12 — Harnais de test et fuzz

**Contexte** : toutes les phases.

**Produire** : générateurs de parties, fuzz de combat, tests de déterminisme, benchmarks.

**Accepter** : 1 000 parties aléatoires sans crash, rapports de performance.

**Non-goals** : corriger les bugs trouvés (les rapporter).

---

## 5. Template de handoff Gemini

```text
Mission :
<une phrase>

Contexte :
<docs et fichiers à lire, décisions déjà prises>

Fichiers à produire :
<liste exacte>

Contraintes :
<TypeScript strict, pas de dépendance nouvelle, performance, style>

Tests d'acceptation :
<commandes exactes et résultats attendus>

Non-goals :
<ce qu'il ne doit pas faire>

Rapport attendu :
<fichiers créés, tests lancés, résultats, limites>
```

Règles :

- Un package = un objectif vérifiable.
- Toujours fournir les tests avant le code.
- Ne jamais laisser Gemini modifier l'équilibrage ou les prix sans validation.
- Toujours relire le diff et lancer les tests soi-même.

### 4.13 Répartition recommandée

Idéal pour Gemini Neon :

- GN-01, GN-02, GN-04, GN-11, GN-12 : périmètre fermé, entrées/sorties claires, tests faciles à écrire.
- GN-08, GN-09, GN-10 : UI et 3D, à condition de fournir les maquettes, les budgets de performance et les assets.
- GN-03, GN-05, GN-06 : modules de simulation, avec tests de propriétés et scénarios de 90 jours.

À garder pour l'humain :

- choix d'architecture et de stack ;
- équilibrage, prix et courbes de progression ;
- direction artistique et UX ;
- validation des licences ;
- revue finale, playtest et décisions de gameplay.

---

## 6. Tests et CI

### 6.1 Niveaux

- **Unitaires** : formules, coûts, production, combat.
- **Propriétés** : aucune ressource négative, coûts croissants, temps positifs.
- **Golden** : valeurs de référence de `DATA-ITEMS.md`.
- **Intégration** : serveur + base + WebSocket.
- **E2E** : parcours quotidien, attaque, colonisation, retour.
- **Performance** : 250 systèmes, 1 000 unités, 30 jours de rattrapage.
- **Soak** : 7 jours de simulation continue.
- **Déterminisme** : même seed, même état.

### 6.2 Portes CI

- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm test:integration`
- `pnpm build`
- `pnpm test:e2e` (sur les phases UI)
- Budget de taille des assets.

---

## 7. Déploiement VPS

### 7.1 Architecture

```text
Caddy (HTTPS, reverse proxy)
  ├── /            → client statique
  ├── /api         → serveur Node
  └── /ws          → WebSocket
Node (systemd)
  ├── simulation 24/7
  ├── API
  ├── worker LLM
  └── SQLite/PostgreSQL
Backups quotidiens → stockage externe
```

### 7.2 Sécurité

- Auth single-user, mot de passe hashé, session.
- HTTPS obligatoire.
- Rate limit sur l'API et le login.
- Secrets dans `/etc/heritage/env`, jamais dans le dépôt.
- Pas de clé API LLM côté client.
- Logs sans données sensibles.

### 7.3 Sauvegardes

- Snapshot quotidien de la base.
- Export JSON hebdomadaire.
- Test de restauration mensuel.
- Rétention 30 jours.

### 7.4 Monitoring

- Healthcheck HTTP.
- Logs structurés.
- Alertes arrêt serveur, erreur 5xx, backup manquant.
- Métriques : ticks, mémoire, taille DB, appels LLM, coût.

---

## 8. Planning indicatif

### 8.1 Hypothèse humaine assistée

Hypothèse : 1 développeur à temps partiel, assisté par Gemini, 15 à 20 heures par semaine.

| Phase | Durée | Jalon |
|---|---|---|
| 0. Fondations | 1 semaine | Dépôt testable |
| 1. Simulation | 2 semaines | 30 jours headless |
| 2. Flottes | 2 semaines | Colonie et retours |
| 3. Combat | 2 semaines | Combat rejouable |
| 4. IA | 3 semaines | 1 an de monde simulé |
| 5. Serveur | 2 semaines | Monde 24/7 |
| 6. UI | 4 semaines | Jouable au menu |
| 7. Carte 3D | 3 semaines | Galaxie fluide |
| 8. Combat 3D | 3 semaines | Replay spectaculaire |
| 9. LLM | 1,5 semaine | Personnalités |
| 10. Rétention | 3 semaines | Boucle quotidienne |
| 11. QA | 2 semaines | Release candidate |
| 12. Ops | 1 semaine | Production |

Total : environ 29 à 31 semaines à temps partiel, soit 7 à 8 mois. En full-time, 4 à 5 mois. Les phases UI et 3D peuvent démarrer plus tôt avec des données mockées, mais pas avant la phase 1.

Chemin critique : 0 → 1 → 5 → 6 → 12. Le reste peut être parallélisé.

### 8.2 Hypothèse 100 % IA

Définition : tout le code est écrit par des agents IA. L'humain ne code pas ; il écrit les specs, relit, teste, tranche le game design et valide les livraisons, 1 à 3 heures par jour.

Trois scénarios :

| Scénario | Org | Calendrier full-time | Calendrier 15-20 h/semaine |
|---|---|---|---|
| A. Mono-agent | 1 agent, specs moyennes, revue 1-2 h/j | 5 à 7 mois | 9 à 12 mois |
| B. Multi-agent | 2 à 3 agents, specs strictes, revue 2-3 h/j | 3 à 4 mois | 6 à 8 mois |
| C. Zéro revue | agents autonomes | non recommandé | non estimable |

Pourquoi l'IA ne divise pas tout par dix :

- La génération de code n'est que 20 à 30 % du travail. L'intégration, les tests, le debug transverse, l'équilibrage, la 3D et le déploiement font le reste.
- L'IA est rapide sur un module isolé avec des tests. Elle est lente sur un bug qui traverse simulation, serveur, UI et 3D.
- Le game feel et l'équilibrage demandent des parties réelles, pas du code.
- Les assets 3D et l'interface demandent des allers-retours visuels.
- Sans revue humaine, les agents dérivent : doublons, abstractions incohérentes, dette cachée.

Découpage AI-only, scénario B, full-time :

| Bloc | Durée |
|---|---|
| Fondations + simulation | 2 à 3 semaines |
| Flottes + combat + IA | 4 à 6 semaines |
| Serveur + UI | 3 à 5 semaines |
| 3D + viewer de combat | 4 à 6 semaines |
| Contenu + rétention + QA + déploiement | 4 à 6 semaines |

Total séquentiel : 17 à 26 semaines. Avec 2 à 3 agents en parallèle : 12 à 18 semaines full-time, soit 3 à 4,5 mois. À temps partiel avec 2 à 3 h de revue par jour : 6 à 8 mois.

Coût :

- Agents de code : quelques dizaines à quelques centaines d'euros par mois selon les modèles et le volume.
- Images : au tarif de l'outil, si utilisé.
- Le vrai coût est la revue humaine et le playtest : 1 à 3 h/jour.
- Prévoir 20 à 30 % de rework.

Recommandation :

- Scénario B : 2 à 3 agents, packages GN-01 à GN-12, tests obligatoires, revue humaine quotidienne.
- Construire d'abord une tranche verticale : 30 jours headless + menus + un combat 3D. Compter 3 à 5 semaines full-time en AI-only.
- Ne pas promettre une date pour le jeu complet, seulement des jalons vérifiables.

Un jeu complet de cette ampleur sans aucune revue humaine, je ne le signe pas : l'estimation n'est pas crédible et le risque de produire un monde incohérent est trop élevé.

---

## 9. Risques

| Risque | Probabilité | Impact | Mitigation |
|---|---|---|---|
| Scope trop large | Haute | Haut | MVP strict, phases, non-goals |
| IA incohérente | Moyenne | Haut | Simulation headless, métriques, fallback |
| Performance 3D | Moyenne | Moyen | Mode basse qualité, LOD, budget |
| Coût LLM | Basse | Moyen | Gating, plafond, cache |
| Corruption de sauvegarde | Basse | Critique | Transactions, backups, tests |
| Rétention toxique | Moyenne | Haut | Pas de paiement, gel de série, retour |
| Juridique | Basse | Haut | Nom et visuels originaux |

---

## 10. Definition of done

### 10.1 Par phase

- Le livrable existe et tourne.
- Les tests d'acceptation passent.
- Le diff est relu.
- La documentation est à jour.
- Aucun secret ni asset sans licence.

### 10.2 Global

- On peut jouer 7 jours, revenir, et retrouver un monde cohérent.
- Les IA se battent entre elles et attaquent le joueur.
- Un combat se rejoue en 3D.
- La sauvegarde survit à un redémarrage.
- Le rituel quotidien prend moins de 90 secondes.
- Le jeu fonctionne sans LLM.
- Le déploiement est reproductible.

---

## 11. Prochaines actions

1. Phase 0 : dépôt, types, schéma, CI.
2. GN-01 et GN-02 : données et formules.
3. Phase 1 : 30 jours headless.
4. Phase 2 : flottes et colonisation.
5. Phase 3 : combat.
6. Phase 4 : IA et simulation 1 an.
7. Phase 5 : serveur.
8. Phase 6 : menus.
9. Phase 7 et 8 : 3D.
10. Phase 9 : LLM.
11. Phase 10 : rétention.
12. Phase 11 et 12 : QA et production.
