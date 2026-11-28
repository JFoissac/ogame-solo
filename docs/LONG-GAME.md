# Long game — dossier de preuve (Sprint 2)

Ce document ne raconte pas le sprint : il donne les commandes, les chiffres et les limites qui permettent de reproduire la porte décennale. Tous les temps sont mesurés sur la machine de développement (Ryzen 5 5600X, Node v25.5.0).

## 1. Commandes

```bash
pnpm install
pnpm verify                 # typecheck + lint + 213 tests
pnpm bench                  # 365 jours, 3 mesures, médiane
pnpm sim --seed 42 --days 365 --empires 10 --out out/final-365.json
pnpm verify:decade          # graines 7 et 42, 3 650 jours, critères de la porte B
pnpm test:e2e               # 3 specs Playwright + axe
```

`verify:decade` n'est pas dans `pnpm test` : une décennie prend ~40 s par graine. Il écrit `out/decade-7.json` et `out/decade-42.json`, puis échoue avec un code non nul si un critère casse.

## 2. Résultats de la porte B

| Critère | Graine 7 | Graine 42 |
|---|---:|---:|
| Durée | 40 228 ms | 39 578 ms |
| Hash | `96452686c2ab6daa` | `e253cd10b5cc381c` |
| Combats totaux | 2 034 | 1 056 |
| Combats années 4–10 | 203 / 201 / 201 / 197 / 204 / 194 / 193 | 113 / 112 / 94 / 56 / 56 / 58 / 56 |
| Planètes finales | 32 | 32 |
| Déficits énergétiques finaux | 0 | 0 |
| Déficits critiques | 0 | 0 |
| Erreurs de décision IA | 0 | 0 |
| Alliances durables (≥ 30 j) | oui (la plus longue : J10 → J3650) | oui (la plus longue : J10 → J3650) |
| `overflowLost` (unités) | 3 999 893 173 | 3 937 863 227 |
| Baseline Sprint 1 (unités) | 18 943 996 271 | 22 846 180 417 |
| Réduction du gaspillage | −78,9 % | −82,8 % |

Aucune fenêtre de 180 jours sans combat après J365, au moins 20 combats par an de l'année 4 à 10, chaque empire lance une flotte au moins une fois par an, et aucune capitale ne se retrouve `availableFields < 1 && naniteFactory === 0` aux snapshots annuels. Le script vérifie aussi le déterminisme : deux runs de la graine 7 donnent le même hash.

La porte A/B du directeur donne **delta 0** entre avec et sans directeur sur les années 4–10 de la graine 7 (1 393 combats dans les deux cas). Le directeur est donc livré et testé (incidents, coalition, non-triche), mais son effet sur les combats n'est pas mesurable à cette échelle. Ce n'est pas une prétention d'efficacité : c'est un résultat nul documenté.

## 3. Perception estimée vs omnisciente

A/B sur 365 jours, graine 42 :

| Mode | Combats | Guerres | Colonies |
|---|---:|---:|---:|
| `estimated` (défaut) | 176 | 37 | 22 |
| `full` (debug) | 270 | 56 | 22 |

Les deux histoires sont différentes, et le mode estimé conserve des guerres et des raids. `full` n'est jamais exposé dans l'UI ; il sert uniquement à vérifier qu'on n'a pas supprimé la mécanique en croyant l'estimer.

## 4. Ce qui a changé dans le long game

1. **Plus de gel global sur déficit.** `runOps` ne retourne plus dès qu'une planète est en déficit ; le déficit est traité par planète. C'était la cause racine des capitales à 163/163 avec Nanite 0.
2. **Réserve de champs.** Tant que Nanite 0, l'IA réserve 3 champs (Robotique 10, Nanite, Terraformeur) ; après Nanite, 1 champ. La chaîne de prérequis est toujours autorisée, même sous la réserve.
3. **Ordinateur 10 et Énergie 12 dans tous les plans**, plus un fallback de recherche répétable après les objectifs de personnalité. Sans lui, l'IA arrêtait toute recherche après 2 à 3 ans.
4. **Énergie et fusion.** Le réacteur à fusion entre dans les candidats, prioritaire quand le ratio est < 1,1, que Énergie ≥ 3 et que le deutérium le permet ; sinon centrale solaire.
5. **Directeur.** Événement à J7 puis tous les 7 jours : incidents entre IA stagnantes, coalition si le joueur domine, mercy s'il souffre. Aucune ressource, aucun vaisseau, aucune technologie offerts ; cooldown 14 jours pour un incident.
6. **Alliances.** Dérive positive bornée, formation à 50/50, maximum une alliance par empire, appel aux armes, rupture et `lastBetrayalAt` durable. Le joueur ne peut pas être allié (B4).
7. **Logistique.** Un transport interne par empire, cooldown 6 h, origine > 80 %, destination < 60 %, cargaison plafonnée et réserve de 20 %.
8. **Intel bornée.** 12 planètes par rival, 5 souvenirs par empire, mise à jour sur arrivée de flotte (attaque, espionnage) uniquement. Une sonde d'espionnage accruait la cible avant l'observation : sans cela, un saut de 90 jours et 90 accruals quotidiens ne lisaient pas les mêmes ressources et le hash divergeait.
9. **Protection de début.** Aucune attaque IA contre un empire de moins de 7 jours, joueur compris. Le joueur peut attaquer quand il veut.
10. **Portée de raid** : `6 000 + 300 × Ordinateur`, plafonnée à 12 000.

## 5. Mesures de performance

| Run | Temps | Hash |
|---|---:|---|
| `pnpm bench` (médiane 365 j) | 3 002 ms | `7ccf0b8ae7060a56` |
| 30 jours (commande complète) | 1 625 ms | `2738af0e532e3682` |
| 90 jours (commande complète) | 1 894 ms | `897ec9eae36e21c6` |
| 365 jours | 5,1 s | `7ccf0b8ae7060a56` |
| 10 ans graine 7 | 40 228 ms | `96452686c2ab6daa` |
| 10 ans graine 42 | 39 578 ms | `e253cd10b5cc381c` |

La porte 365 j est à 3,0 s (cible ≤ 5 s, plafond 6 s) et la porte 10 ans à ~40 s (plafond 90 s). Les snapshots quotidiens sont conservés : ils ne sont pas supprimés pour faire passer la mesure.

## 6. Sauvegarde

Le schéma passe à `saveVersion: 3`. Une sauvegarde v2 est migrée par `migrateWorld` avant chargement ; les planètes, files, flottes, recherches, relations et le journal sont conservés. La mémoire IA et l'intel commencent vides : elles n'existaient pas. Une v2 migrée passe en perception `estimated`, ce qui est un changement de comportement volontaire, pas une perte de données. Les versions 1 et 99 sont refusées avec un message explicite.

## 7. Limites dites

- Le brouillard **joueur** n'existe pas : le joueur voit toute la galaxie. Ce sprint ne traite que la perception des IA. B15 reste ouvert.
- Aucune élimination, aucune capture : un empire à zéro flotte survit (B9, D13). Aucun écran de fin n'est affiché.
- Pas d'espionnage avec rapport joueur (B3), pas de paix joueur (B4), pas de rappel/stationnement/recyclage/expédition/lune (B5), pas de journal tir par tir (B6).
- Le directeur n'a pas d'effet mesurable sur les combats dans cette configuration ; il est livré pour les retournements diplomatiques et les incidents, pas comme accélérateur d'action.
- Les coefficients d'estimation (`×1,15`, `+0,05/jour`, `×1,5`, butin 50 %) sont des **hypothèses de simulation** (D19/D37), pas des règles OGame.
- 32 planètes sur 10 ans : la colonisation plafonne à 32 dans cette configuration ; ce n'est pas une preuve que l'univers est entièrement exploité.

## 8. Reproductibilité

Les runs sont déterministes : même graine, mêmes flags, même hash. Les commandes ci-dessus suffisent ; les fichiers `out/` sont gitignorés et ne font pas partie de la preuve versionnée. La preuve versionnée est `scripts/verify-decade.ts`, son seuil dans `scripts/decade-baseline.json`, et ce document.
