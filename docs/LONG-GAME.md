# Long game — dossier de preuve (Sprint 2)

> Mise à jour 01/12/2026 : brouillard joueur (B15), espionnage détaillé (B3)
> et diplomatie joueur (B4) sont livrés. Les mesures de ce document restent
> celles du Sprint 2 ; les hashes ont changé avec les schémas suivants. Voir
> `AUDIT-CONTROLES.md` pour la porte actuelle.

Ce document ne raconte pas le sprint : il donne les commandes, les chiffres et les limites qui permettent de reproduire la porte décennale. Tous les temps sont mesurés sur la machine de développement (Ryzen 5 5600X, Node v25.5.0).

## 1. Commandes

```bash
pnpm install
pnpm verify                 # typecheck + lint + 225 tests
pnpm bench                  # 365 jours, 3 mesures, médiane
pnpm sim --seed 42 --days 365 --empires 10 --out out/final-365.json
pnpm verify:decade          # graines 7 et 42, 3 650 jours, critères de la porte B
pnpm test:e2e               # 5 tests Playwright + axe
```

`verify:decade` n'est pas dans `pnpm test` : une décennie prend ~55 s par graine. Il écrit `out/decade-7.json` et `out/decade-42.json`, puis échoue avec un code non nul si un critère casse.

## 2. Résultats de la porte B

| Critère | Graine 7 | Graine 42 |
|---|---:|---:|
| Durée | 57 646 ms | 57 961 ms |
| Hash | `a0883d6a681412ae` | `189fef807ede4e4c` |
| Combats totaux | 2 570 | 2 414 |
| Combats années 4–10 | 260 / 260 / 257 / 294 / 290 / 275 / 272 | 259 / 259 / 260 / 259 / 258 / 260 / 258 |
| Planètes finales | 32 | 32 |
| Déficits énergétiques finaux | 0 | 0 |
| Déficits critiques | 0 | 0 |
| Erreurs de décision IA | 0 | 0 |
| Alliances durables (≥ 30 j) | oui (la plus longue : J10 → J3650) | oui (la plus longue : J10 → J3650) |
| `overflowLost` (unités) | 3 511 517 120 | 4 717 629 411 |
| Baseline Sprint 1 (unités) | 18 943 996 271 | 22 846 180 417 |
| Réduction du gaspillage | −81,5 % | −79,3 % |

Aucune fenêtre de 180 jours sans combat après J365, au moins 20 combats par an de l'année 4 à 10, chaque empire lance une flotte au moins une fois par an, et aucune capitale ne se retrouve `availableFields < 1 && naniteFactory === 0` aux snapshots annuels. Le script vérifie aussi le déterminisme : deux runs de la graine 7 donnent le même hash.

La porte A/B du directeur donne, sur les années 4–10, **graine 7 : 1 908 avec / 2 184 sans (delta −276)** et **graine 42 : 1 813 avec / 1 653 sans (delta +160)**. Le directeur n'est donc pas un accélérateur fiable ; il est conservé parce qu'un incident peut produire une guerre réelle dans les 30 jours (test synthétique), pas pour un effet moyen positif. Le détail chiffré est résumé ici ; l'historique de la correction est dans git.

## 3. Perception estimée vs omnisciente

A/B sur 365 jours, graine 42 :

| Mode | Combats | Guerres | Colonies |
|---|---:|---:|---:|
| `estimated` (défaut) | 166 | 55 | 22 |
| `full` (debug) | 230 | 60 | 22 |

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
| `pnpm bench` (médiane 365 j) | 4 492 ms | `4ae144d72e5514fb` |
| 30 jours (commande complète) | 1 625 ms | `606e430e80c3adfa` |
| 90 jours (commande complète) | 1 894 ms | `f25914ca625963ae` |
| 365 jours | 4,8 s | `4ae144d72e5514fb` |
| 10 ans graine 7 | 57 646 ms | `a0883d6a681412ae` |
| 10 ans graine 42 | 57 961 ms | `189fef807ede4e4c` |

Après le cache d'économie (D66), la porte 365 j est à 4,5 s (cible ≤ 5 s, plafond 6 s) et la porte 10 ans à ~58 s (plafond 90 s). Les snapshots quotidiens sont conservés : ils ne sont pas supprimés pour faire passer la mesure.

## 6. Sauvegarde

Le schéma passe à `saveVersion: 4`. Une sauvegarde v2 ou v3 est migrée par `migrateWorld` avant chargement ; les planètes, files, flottes, recherches, relations et le journal sont conservés. La mémoire IA et l'intel commencent vides : elles n'existaient pas. Une v2 migrée passe en perception `estimated`, ce qui est un changement de comportement volontaire, pas une perte de données. Les champs de débris et les rapports de mission commencent vides. Les versions 1 et 99 sont refusées avec un message explicite.

## 7. Limites dites

- Le brouillard **joueur** n'existe pas : le joueur voit toute la galaxie. Ce sprint ne traite que la perception des IA. B15 reste ouvert.
- **B9** : un empire sans vaisseau pendant 7 jours est éliminé (D136) ; ses planètes sont rasées et libérées, le joueur voit un écran de défaite. Aucune capture de planète (D13) : une planète ne change jamais de main par combat.
- Pas d'espionnage avec rapport joueur (B3), pas de paix joueur (B4), pas de rappel/stationnement/recyclage/expédition/lune (B5), pas de journal tir par tir (B6).
- Le directeur n'a pas d'effet positif stable sur les combats : A/B années 4–10, graine 7 delta −276, graine 42 delta +160. Il est conservé pour l'escalade d'incident testée (guerre dans les 30 jours), pas comme accélérateur d'action.
- Les coefficients d'estimation (`×1,15`, `+0,05/jour`, `×1,5`, butin 50 %) sont des **hypothèses de simulation** (D19/D37), pas des règles OGame.
- 32 planètes sur 10 ans : la colonisation plafonne à 32 dans cette configuration ; ce n'est pas une preuve que l'univers est entièrement exploité.

## 8. Reproductibilité

Les runs sont déterministes : même graine, mêmes flags, même hash. Les commandes ci-dessus suffisent ; les fichiers `out/` sont gitignorés et ne font pas partie de la preuve versionnée. La preuve versionnée est `scripts/verify-decade.ts`, son seuil dans `scripts/decade-baseline.json`, et ce document.
