Tu reprends **Héritage Stellaire** juste après le Sprint 2 (IA v1 et long game), livré au commit `6872ca8`, dépôt `C:\Bureau\Dev\ogame-solo`, branche `master`, dépôt propre, aucun remote. Le sprint est globalement conforme : 213 tests, typecheck et lint à zéro, `pnpm verify:decade` PASS sur les graines 7 et 42, build 118,27 Ko gzip, E2E 3/3. Ce n'est pas un sprint de reconstruction : c'est une **correction ciblée** de défauts mesurés, avant d'ouvrir le serveur.

Ta mission : reproduire les dix findings ci-dessous, corriger ceux qui sont réels, prouver chaque correction par une mesure ou un test qui échoue si on l'annule, puis t'arrêter. Tu n'ouvres **aucun** chantier du Sprint 3.

Ordre de grandeur : 3 à 5 jours à temps plein, 1 à 2 semaines à temps partiel. Le code peut être écrit par des subagents ; la revue, les mesures et les décisions restent au lead.

## 0. État vérifié au départ

Commandes à reproduire avant de toucher au code :

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm bench
pnpm verify:long
pnpm verify:decade
pnpm build
pnpm test:e2e
```

Résultats attendus, vérifiés le 28/11 à 21 h :

- `pnpm typecheck` et `pnpm lint` : 0 erreur.
- `pnpm test` : 213 tests, 23 fichiers, 0 échec.
- `pnpm verify:decade` : graine 7 `96452686c2ab6daa`, 2 034 combats ; graine 42 `e253cd10b5cc381c`, 1 056 combats ; A/B directeur `1393` avec, `1393` sans, delta 0.
- `pnpm build` : 118,27 Ko gzip.
- `pnpm test:e2e` : 3/3.

Lis dans cet ordre : `docs/RAPPORT-SPRINT-2.md`, `docs/LONG-GAME.md`, `docs/DECISIONS.md` (D36-D45), `docs/QUESTIONS.md`, `docs/BACKLOG.md` (B1, B2, B9, B14), `docs/PROMPT-PHASES.md`, puis le code de `packages/sim/src/ai`, `packages/sim/src/state.ts`, `packages/sim/src/math.ts`, `apps/web/src/components/Shell.tsx`, `apps/web/src/components/ui.tsx`, `apps/web/src/styles.css`.

Preuves visuelles de la revue : `out/preuves-review/` (`diplomatie-distances.png`, `empire-ticker.png` — le bas de l'écran montre le ticker qui se chevauche —, `galaxie.png`, `ressources-96pct.png`). Ce dossier n'est pas versionné.

## 1. Findings à reproduire

Pour chaque finding : reproduis d'abord, note « confirmé » ou « infirmé » avec la preuve, puis corrige seulement si confirmé. Un finding infirmé se documente dans le rapport, il ne se « corrige » pas.

### F1 — Bloquant : cinq rivaux sur neuf sont hors de portée pour toujours

La galaxie fait 250 systèmes, les dix capitales sont espacées d'environ 23 systèmes, la portée de raid plafonne à 12 000 (D37) et la diplomatie à 12 000 (D41). Or `distance()` vaut `2 700 + 95 × |Δsysteme|`. Cinq capitales sont au-delà de 12 000 de la capitale joueur, donc **inatteignables en raid comme en diplomatie, à n'importe quel niveau d'Ordinateur** :

- graine 42 : Antarès 13 720, Deneb 15 430, Canopus 17 900, Sirius 20 180, Altair 22 080.
- graine 7 : 13 340, 15 620, 17 805, 20 085, 22 080.
- 15 des 45 paires d'empires sont au-delà de 12 000 sur les deux graines.

Preuve écran : `diplomatie-distances.png`. Les quatre rivaux à moins de 12 000 ont un score qui évolue (7-8) ; les cinq autres restent à `0` avec `Dernière évolution J0 · 00:00` — ils ne peuvent littéralement jamais interagir avec le joueur.

La cause n'est pas un seuil à ajuster au hasard : la carte et la portée ne sont pas dimensionnées ensemble. Corrige la **disposition**, pas la formule de distance.

Contrat :

- Les dix capitales vivent dans les systèmes 1 à 100, espacées de 10 systèmes (ou une disposition équivalente déterministe), les 250 systèmes restant disponibles pour l'expansion future.
- Toutes les paires ≤ 12 000 : le joueur doit pouvoir atteindre les neuf rivaux au niveau Ordinateur 10.
- Au niveau Ordinateur 0 (portée 6 000), chaque empire atteint au moins 3 rivaux — pas seulement ses deux voisins immédiats.
- Aucune modification de la formule `distance()` ni des portées D37/D41 sans décision explicite.
- Les parties existantes (v3) se chargent sans changement ; la nouvelle disposition ne s'applique qu'aux nouvelles parties. Si le schéma change, bump v4 + migration testée.
- Tests : graines 1, 7, 42, 123 ; assertion sur les 45 paires et sur le nombre de rivaux atteignables à 6 000 et 12 000.
- Le monde reste vivant : ≥ 120 combats sur 365 jours (base actuelle 176), ≥ 20 combats par an après l'année 3 sur les deux graines décennales, aucun critère de `verify:decade` en régression.

Documente le choix en D46.

### F2 — Majeur : D41 décrit un appel aux armes qui n'existe pas

`DECISIONS.md` D41 affirme : « appel aux armes si un allié est attaqué (guerre si puissance = 0,5× l'attaquant, sinon rupture) ». Le code ne contient **aucun** chemin d'appel aux armes : `grep` sur `alliance` ne trouve que la formation, la rupture, l'interdiction de raid et le journal. Le seul test d'alliance vérifie qu'un allié n'est pas une cible de raid (`director-alliance.test.ts`).

Le rapport écrit aussi « Les incidents et coalitions sont testés » (ligne 61) ; il n'existe qu'un bonus de score `commonEnemy` (+2), pas de coalition.

Deux issues possibles, une seule acceptable :

1. **Implémenter** l'appel aux armes conforme à D41 : quand une flotte attaque une planète d'un empire allié à A, A déclare la guerre à l'attaquant si `power(A) ≥ 0,5 × power(attaquant)`, sinon A rompt l'alliance avec la victime, marque `lastBetrayalAt` et ajoute `betrayal` en mémoire. Test déterministe des deux branches, plus un test que l'alliance n'est pas rompue par un simple transport.
2. **Corriger la documentation** : supprimer la phrase de D41, remplacer « coalitions » par ce qui existe réellement, et le dire dans le rapport.

La recommandation est d'implémenter : c'est peu de code, c'est testable, et c'est déjà vendu dans le bilan. Ne laisse jamais un document affirmer une mécanique absente.

### F3 — Majeur : le directeur est un décor

D40 et le rapport assument un delta 0 de combats avec/sans directeur sur les années 4-10. La raison est mécanique :

- `runDirector` ne s'active que si `isStagnant()` est vrai (`director.ts`, seuil 14 jours sans combat ou 3 empires sans flotte).
- Un incident ne fait que `score -25`, `grudge +20`, un log, au plus un tous les 14 jours.
- Pour déclarer une guerre, `runDiplomacy` exige `grudge ≥ 20` **et** `wars >= 1 && grudge < 60 → continue` : dans un monde actif, un incident isolé ne peut donc pas déclencher de guerre ; il faut deux incidents, à 14 jours d'intervalle, dans une fenêtre où la stagnation est encore vraie.

Le directeur ne peut pas accélérer un monde qui bouge, et il n'a aucun effet mesurable dans celui qui bouge. Deux issues :

1. **Le rendre utile** : un incident doit pouvoir produire une escalade réelle entre deux empires qui ont des flottes — par exemple fixer la rancune à 60 des deux côtés et laisser la déclaration de guerre normale s'appliquer, ou programmer un événement `warDrum` déterministe. Interdit : créer une guerre de journal sans flottes, offrir des ressources ou des vaisseaux.
2. **Le retirer** : supprimer le directeur, D40 et les références du rapport et du README, et le remplacer par un simple générateur d'incidents cosmétiques clairement nommé.

Critère de la branche 1 : A/B sur graines 7 **et** 42, années 4-10, delta de combats **≥ +10 %** avec directeur, ou au moins une guerre déclenchée dans les 30 jours suivant un incident dans un monde stagnant, prouvée par test. Si le seuil n'est pas atteint, applique la branche 2 : pas de demi-mesure.

### F4 — Majeur : la logistique s'arrête sur la planète la plus pleine sans cargo

`maybeLogistics` (`ops.ts` ligne 923) choisit `origin` = planète la plus remplie, puis si `fillRatio(origin) > 0,8` calcule les cargos **de cette origine**. Si elle n'a aucun cargo, `capacityMilli < 1` et la fonction retourne — sans essayer la deuxième planète > 80 % qui, elle, a des cargos. La logistique ne repart qu'au prochain tick d'ops, et peut rester bloquée si la planète la plus pleine est une colonie neuve sans transporteur.

Contrat : itérer les origines candidates triées par remplissage, s'arrêter sur la première qui a du cargo et un surplus ; test avec deux planètes > 80 %, la plus pleine sans cargo, l'autre avec un petit transporteur — le transport doit partir de la seconde. Test que le comportement actuel échoue (le test doit être rouge avant la correction).

### F5 — Majeur visuel : le ticker du pied de page se chevauche

`Shell.tsx` rend `<footer className="ticker">` avec une date fixe et `.ticker__items` animé en `translateX(-50%)` sur 60 s. Les entrées défilent **sous** la date, sans masque ni conteneur `overflow:hidden` intermédiaire : au bout de quelques secondes, deux textes se superposent au même endroit. Preuves : `empire-ticker.png`, `diplomatie-distances.png` (bas de l'écran).

Contrat : la date reste lisible en permanence, les entrées défilent dans une zone qui commence après elle et qui est clippée ; aucun chevauchement à 1440 px et à 390 px. Vérification par capture ou par test Playwright des boîtes englobantes (la boîte des entrées ne recouvre pas celle de la date). Corrige aussi le libellé anglais `aria-label="Ticker"`.

### F6 — Mineur accessibilité : boutons et compteurs sans nom distinct

- Les cartes de bâtiments rendent toutes un bouton nommé « Améliorer » (6 à 10 sur un écran) et les recherches « Rechercher ». Un lecteur d'écran ne sait pas quel bâtiment est concerné. Ajoute un nom accessible du type « Améliorer Mine de métal » (niveau cible), sans changer le libellé visible.
- `Rapports` affiche `0 /2 000 · 3 /30 000` sans libellés. Écris « 0 / 2 000 combats · 3 / 30 000 entrées de journal » ou équivalent.
- `aria-label="Ticker"` en anglais → français.

Test : `getByRole('button', { name: /Améliorer Mine de métal/ })` et vérification du texte des compteurs.

### F7 — Mineur : la formule de production affichée ne recompose pas le total

Les cartes affichent `+30·L·1,1^L métal/h` et le joueur voit `+149/h` au niveau 3. Le total inclut une production de base de +30 métal/h et +15 cristal/h (`cat.baseProductionPerHour`), et le ratio énergétique. Résultat : le chiffre affiché ne peut pas être retrouvé depuis la carte. Affiche la base (« dont +30/h de base ») ou le total réel, et garde la formule comme détail.

### F8 — Mineur : un temps de recherche affiché alors que le laboratoire n'existe pas

L'écran Recherche affiche « Temps : 48 min · Labo 1 » pour Technologie Énergie alors que le laboratoire effectif est 0 et que la carte indique « Laboratoire 1 requis ». Le temps est celui d'une recherche qui ne peut pas démarrer. Affiche « — (labo 1 requis) » ou précise « une fois le laboratoire construit ».

### F9 — Mineur : la pénalité énergétique n'est pas expliquée

À 96 %, le rendement est en ambre mais rien ne dit que la production est réduite au ratio `production/consommation`. Ajoute une phrase dans le panneau Stockage ou Rendement : « Production réduite à 96 % tant que la consommation dépasse la production. »

### F10 — Mineur : les badges de navigation ressemblent à des compteurs

Les nombres `1`, `2`, `3`… `9`, `0`, `s` à droite des entrées de navigation sont les raccourcis clavier, mais se lisent comme des niveaux ou des notifications. Ajoute un `title`/`aria-description` « Raccourci 1 » et un style qui ne ressemble pas à un badge de compteur.

## 2. Ce qui est hors périmètre

- Serveur, WebSocket, SQLite/PostgreSQL, auth, déploiement, Docker : Sprint 3.
- 3D, carte 3D, viewer de combat, canvas.
- LLM, DeepSeek/Gemini, messages générés.
- Rétention, cadeaux, série, ordres, décret, secteur, objets, reliques, blueprints, titres.
- B3 espionnage joueur, B4 diplomatie joueur, B5 rappel/stationnement/recyclage/expédition/lune, B6 journal tir par tir, B9 élimination, B14 multi-onglets, B15 brouillard joueur.
- Aucun nouvel écran, aucun redesign. Seules les retouches listées ci-dessus.

## 3. Règles dures

- Déterminisme : même graine + mêmes commandes = même hash. Toute correction doit conserver cette propriété ; les goldens changent uniquement si le monde change, avec une décision datée.
- Aucune valeur inventée : une constante de game design manquante va en `TODO(source)` et dans `QUESTIONS.md`.
- Aucune nouvelle dépendance runtime. Une dépendance de dev doit être justifiée en une ligne dans `DECISIONS.md`.
- Aucune suppression définitive de fichier ou de donnée.
- Git local uniquement : un commit par finding validé, aucun push, aucun remote, aucune réécriture d'historique.
- Ne touche pas au VPS ni à MediaHub.
- Les tests existants ne se « réparent » pas en changeant un golden sans justification mesurée.
- Le critique n'est jamais l'auteur du code qu'il relit ; 0 bloquant à la porte.

## 4. Portes de sortie

**Porte A — corrections moteur.** F1 à F4 confirmés ou infirmés, corrigés, testés. `pnpm verify`, `pnpm bench`, `pnpm verify:long`, `pnpm verify:decade` PASS. Preuves avant/après pour F1 (tableau des distances), F2 (test des deux branches), F3 (A/B chiffré), F4 (test rouge avant/vert après).

**Porte B — interface.** F5 à F10 corrigés, tests de composant ou E2E, captures à 1440 × 900 et 390 × 844 dans `out/preuves-correction-2/`, axe sans critical/serious sur les écrans modifiés.

**Porte C — rapport.** `docs/RAPPORT-CORRECTION-2.md` : chaque finding, statut confirmé/infirmé, cause, correctif, preuve, risque résiduel. `DECISIONS.md` D46 et suivantes, `BACKLOG.md` mis à jour, `LONG-GAME.md` si les chiffres bougent, `README.md` si une commande change.

À la fin : arrêt net. Tu ne démarres pas le Sprint 3, tu ne prépares pas le serveur, tu ne déploies rien. Le prompt du Sprint 3 sera écrit depuis ton rapport.

## 5. Posture et orchestration

Reprends les règles de `docs/PROMPT-LANCEMENT.md` : subagents pour les modules indépendants, 3 maximum en parallèle, fichiers disjoints, critique externe, boucle « mesure → correction → remesure ». Une étape n'est finie que prouvée. Les désaccords avec ce prompt vont dans `docs/DECISIONS.md` avec la preuve, pas dans un silence.

Commence par reproduire F1 et F2 : ce sont les deux qui changent le jeu. Si l'un des deux est infirmé, dis-le avant de continuer.

