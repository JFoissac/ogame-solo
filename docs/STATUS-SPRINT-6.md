# Statut Sprint 6 — brouillard, espionnage et diplomatie

Clos le 30/11/2026. Contrats B15, B3, B4 et sauvegarde v6. La refonte UX-3
reste valide : tutoriel 10 étapes, déblocage progressif, glossaire, favicon,
mobile 390 px et quatre menus au départ.

## Livré

1. **Brouillard joueur (B15)** : la galaxie affiche « Jamais observée » tant
   qu'une sonde n'a pas scanné la planète. Après scan, seuls les vaisseaux, les
   défenses, les ressources et l'âge observés sont visibles. La projection est
   dérivée des rapports du joueur, jamais de l'intel des IA, et ne change pas le
   hash de simulation.
2. **Espionnage détaillé (B3)** : `EspionageDetail` v6 donne vaisseaux et
   défenses par type, ressources exactes du scan, date, source et flotte. Le
   rapport est rejouable à l'identique et ne révèle aucun mouvement futur. L'UI
   dédiée vit dans le chunk `Reports`.
3. **Diplomatie joueur (B4)** : guerre, proposition de paix, proposition
   d'alliance, acceptation et refus. L'IA décide de façon déterministe à partir
   de ses relations, de sa mémoire, de sa puissance et de la distance, sans LLM.
   Les états « en attente », « refusée » et « pacte » sont affichés.
4. **Sauvegarde v6** : `saveVersion = 6`, propositions diplomatiques nulles par
   défaut, `espionage` optionnel sur les anciens rapports, migration v5 → v6 sans
   perte et validation structurelle stricte des mondes v5/v6.
5. **UI et accessibilité** : aucun nouvel écran de base ; les chunks `Galaxy`,
   `Diplomacy`, `Reports` et `CombatViewer` restent séparés. Glossaire enrichi
   (brouillard, observation, rapport d'espionnage, proposition, guerre).
   Mobile 390 px sans débordement sur 11 écrans ; axe 0 critical/serious.
6. **Revue Sprint 5** : voir `REVIEW-SPRINT-5.md` (E2E rouge corrigé, bench
   ramené sous 5 s, hash de l'empire joueur, pertes des flottes stationnées).

## Portes finales

| Commande | Résultat |
|---|---|
| `pnpm verify` | **314 tests / 37 fichiers**, vert |
| `pnpm build` | **129,63 Ko gzip** de base JS (< 130 Ko), CSS 5,23 Ko |
| `pnpm bench` | **3 046 ms** de médiane, hash `9070083d1486b1a1` (< 5 s) |
| `pnpm verify:long` | **18/18** rattrapages identiques |
| `pnpm verify:decade` | **PASS** graines 7 et 42, 2 570 / 2 414 combats, deltas directeur inchangés |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 divergence, 0 journal tronqué |
| `pnpm verify:moons` | **PASS**, 30 j × 2 runs, hash `7a66bb523a19e436`, 0 slot perdu, 0 événement orphelin |
| `pnpm test:e2e` | **12 passés**, 2 captures ignorées hors `SCREENSHOTS` |
| `pnpm test:e2e:server` | **3/3** |
| Migration v5 réelle | 10 planètes, `seq=30`, `started=false` → v6, aucune perte |
| Public 1440/390 | 10 captures, 0 débordement, axe 0 critical/serious |

Chunks mesurés : `Galaxy` 1,88 Ko gzip, `Diplomacy` 1,55 Ko, `Reports` 3,06 Ko,
`CombatViewer` 1,23 Ko. La base ne les inclut pas.

## Ce qui reste ouvert (hors sprint)

- Brouillard au niveau **réseau** : le snapshot serveur reste autoritaire et
  complet ; le filtrage est une couche de présentation, comme demandé. Une
  réduction côté serveur serait un autre chantier.
- Messages diplomatiques générés par LLM (phase 9) : les propositions sont
  déterministes et textuelles, sans génération.
- Carte 3D et combat 3D (phases 7 et 8).
- Élimination et condition de défaite (B9), rétention (phase 10).
- Seuils diplomatiques et durée de vie d'une observation : hypothèses nommées
  D73/D75, Q44/Q45, à valider par Donwar.
