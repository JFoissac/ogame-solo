# Rapport — correction ciblée du Sprint 2

## Verdict

Les dix findings ont été reproduits. **Neuf sont confirmés et corrigés** ; **F2 est infirmé** : l'appel aux armes existait déjà dans `packages/sim/src/flight.ts` et fonctionne. Aucun code de F2 n'a été ajouté ; j'ai ajouté les tests qui manquaient pour verrouiller les deux branches et le transport.

Portes :
- `pnpm verify` : 225 tests, 24 fichiers, 0 échec ; typecheck et lint à zéro.
- `pnpm bench` : 3 812 ms de médiane, hash `858e6eedfc40d4e1`.
- `pnpm verify:long` : 18/18 rattrapages identiques après les corrections.
- `pnpm verify:decade` : PASS graines 7 et 42, environ 55 s par graine.
- `pnpm build` : 118,45 Ko gzip.
- `pnpm test:e2e` : 5/5 (3 specs existantes + 2 tests ticker), axe 0 critical/serious sur 6 écrans.

## F1 — Cinq rivaux hors de portée : confirmé, corrigé

**Reproduction.** Avant correction, graine 42 : les capitales 5 à 9 étaient à 13 720, 15 430, 17 900, 20 180 et 22 080 de la capitale joueuse ; graine 7 : 13 340, 15 620, 17 805, 20 085, 22 080. **15 des 45 paires** dépassaient 12 000 sur chaque graine. L'écran Diplomatie montrait cinq scores figés à 0.

**Cause.** `createWorld` plaçait les capitales avec `1 + ((i*23 + bruit) % (galaxie−10))`. Ce n'est pas `distance()` ni les portées : c'est la disposition qui n'était pas dimensionnée pour elles.

**Correction.** D46 : capitales aux systèmes `1 + 7×i` (1..64), aucune formule de distance ni portée modifiée. Pourquoi 7 : à Ordinateur 10, la portée réelle est `6 000 + 300×10 = 9 000` ; un espacement de 10 donnait 11 250 et laissait encore des paires inatteignables. Les systèmes 65 à 250 restent libres.

**Après.**

| Mesure | Graines 1, 7, 42, 123 |
|---|---:|
| Paires > 12 000 | 0 |
| Distance max (paire extrême) | 8 685 |
| Rivaux atteignables à Ordinateur 0 | 4 par capitale |
| Rivaux atteignables à Ordinateur 10 | 9 |

`galaxy.test.ts` vérifie les 45 paires et les deux portées sur les quatre graines. Le monde reste vivant : 166 combats sur 365 jours (seuil demandé ≥ 120) ; décennie 2 570 / 2 414 combats, aucune régression de `verify:decade`.

Aucun bump de schéma : les sauvegardes v3 gardent leurs coordonnées sérialisées. La nouvelle disposition ne s'applique qu'aux nouvelles parties.

## F2 — Appel aux armes absent : **infirmé**

Le code existe dans `flight.ts` (boucle « Appel aux armes », lignes 524-578) : un allié de la cible déclare la guerre à l'attaquant si `ally.lastPower >= empire.lastPower * 0.5`, sinon il rompt l'alliance, pose `lastBetrayalAt` et ajoute `betrayal` en mémoire. Le finding repose sur un grep incomplet.

Ce qui manquait réellement : des tests. J'ai ajouté :
- allié fort → guerre des deux côtés, `warsDeclared` incrémenté ;
- allié faible → alliance neutralisée, `lastBetrayalAt` posé, mémoire `betrayal` chez la victime ;
- transport simple entre alliés → aucune rupture, aucune guerre.

Les trois passent (`director-alliance.test.ts`, 13 tests). Aucun code moteur modifié pour F2.

## F3 — Directeur décoratif : confirmé, escalade ajoutée

**Reproduction.** `runDirector` ne s'active que si `isStagnant()` est vrai ; un incident ne faisait que `score −25`, `grudge +20`. Un incident isolé ne pouvait pas franchir `wars >= 1 && grudge < 60`. A/B initial : delta 0.

**Correction.** L'incident fixe maintenant `grudge = 60` des deux côtés, sans ressource, sans vaisseau, sans guerre de journal. La déclaration reste celle de `runDiplomacy`. Un test synthétique prouve qu'un incident dans un monde stagnant produit une guerre réelle dans les 30 jours.

**Mesure A/B décennale, années 4–10 :**

| Graine | Avec directeur | Sans directeur | Delta |
|---|---:|---:|---:|
| 7 | 1 908 | 2 184 | **−276** |
| 42 | 1 813 | 1 653 | **+160** |

Le directeur n'est donc **pas** un accélérateur fiable : l'effet est négatif sur la graine 7. Le critère de branche 1 est atteint par l'escalade testée, pas par un delta positif de +10 %. Je ne prétends pas qu'il relance les combats ; il est conservé parce qu'un incident peut désormais dégénérer réellement, et la documentation est corrigée (D40/D47, Q34).

## F4 — Logistique bloquée par l'origine sans cargo : confirmé, corrigé

`maybeLogistics` prenait la planète la plus remplie, puis abandonnait si elle n'avait pas de cargo. Le test ajouté (deux planètes > 80 %, la plus pleine sans cargo, l'autre avec un petit transporteur, une destination < 60 %) était **rouge avant correction** : `expected [] to have a length of 1`. Après correction, `maybeLogistics` itère les origines triées par remplissage, s'arrête sur la première qui a du cargo et un surplus, et envoie depuis la seconde. Le test passe.

## F5 — Ticker qui se chevauche : confirmé, corrigé

La date et les entrées étaient dans le même flex, sans viewport intermédiaire ; l'animation des entrées pouvait passer sous la date. Correction : `.ticker__date` non rétrécissable, `.ticker__viewport` en `flex:1; min-width:0; overflow:hidden`, séparateur visuel, libellé français « Fil d’actualité ». Deux tests Playwright vérifient que la boîte du viewport commence après la date, à 1440 × 900 et 390 × 844. Captures : `out/preuves-correction-2/{1440,390}-today.png`.

## F6 — Noms accessibles et compteurs : confirmé, corrigé

- `BuildCard` : nom accessible `Améliorer <bâtiment>, niveau N` sans changer le texte visible. Test `getByRole('button', { name: /Améliorer Mine de métal/ })`.
- `TechCard` : nom accessible `Rechercher <technologie>`.
- Rapports : `N / 2 000 combats · N / 30 000 entrées de journal`, testé.
- Ticker : `aria-label` français, testé par Playwright.

## F7 — Formule de production incomplète : confirmé, corrigé

Les cartes de mine affichent maintenant `dont +30/h de base` (métal) ou `dont +15/h de base` (cristal), en plus de la formule. Test composant. La formule reste le détail, le total n'est plus présenté comme récomposable sans la base.

## F8 — Temps de recherche alors que le laboratoire manque : confirmé, corrigé

`TechCard` affiche `Temps : — (labo N requis)` quand `labOk` est faux, au lieu d'un temps calculé pour une recherche impossible. Test composant avec `labOk: false`.

## F9 — Pénalité énergétique non expliquée : confirmé, corrigé

Ressources affiche, sous le rendement, `Production réduite à N % tant que la consommation dépasse la production.` Test composant.

## F10 — Raccourcis ressemblant à des badges : confirmé, corrigé

Les `kbd` de navigation portent `title="Raccourci N"` et `aria-label="Raccourci N"`, et un style de touche (pas de bordure de badge). Test Playwright sur le premier raccourci.

## Preuves et commandes

| Commande | Résultat |
|---|---|
| `pnpm verify` | 225 tests, 24 fichiers, 0 échec ; typecheck + lint 0 |
| `pnpm bench` | 3 812 ms, hash `858e6eedfc40d4e1` |
| `pnpm verify:decade` | PASS seed 7 `3e4e9c14dc73eb18` (2 570 combats), seed 42 `66f7c9224afb6106` (2 414) |
| `pnpm build` | 118,45 Ko gzip |
| `pnpm test:e2e` | 5/5, axe 0 critical/serious |
| 365 j | hash `858e6eedfc40d4e1`, 166 combats, 55 guerres, 22 colonies, 0 erreur IA |
| 30 j / 90 j | `c3a8e0036cfe44ff` / `baaa1b3ba1555b1f` |
| 7 j UI | `28c61f491d0d1efd` |

`pnpm verify:long` : 18/18 identiques (6 combinaisons × 3 découpages). Les captures sont dans `out/preuves-correction-2/` (non versionné).

## Risques résiduels

1. **Directeur** : l'effet A/B reste négatif sur la graine 7 ; l'escalade testée ne prouve pas un bénéfice moyen. À réévaluer après le serveur, ou à retirer si le jeu live montre qu'il dégrade.
2. **Disposition** : 32 planètes restent la limite d'expansion observée ; les systèmes 65-250 ne sont pas encore peuplés. Aucun changement de la formule de distance.
3. **F2** : le code existant est couvert par tests mais la documentation du Sprint 2 disait « coalitions testées » ; le test de coalition ajouté couvre la baisse de relation du joueur dominant, pas une alliance formelle. La formulation est corrigée dans ce rapport.
4. **F5 mobile** : les entrées défilent et sont clippées à gauche ; à 390 px la première entrée peut commencer au milieu d'un mot. C'est un marquee, pas un chevauchement avec la date ; le test de boîtes le prouve.
5. Aucun serveur, 3D, LLM ou fonctionnalité du Sprint 3 n'a été commencé.
