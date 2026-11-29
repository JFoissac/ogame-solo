# Statut Sprint 5 — combat et lunes

Clos le 29/11/2026. Phase 3 du DEV-PLAN (B5/B6). Les phases 1, 2, 4 et l'UX-3
restent valides : économie déterministe, flottes, serveur autoritaire, tutoriel
10 étapes, déblocage progressif, 58 SVG, favicon, mobile 390 px.

## Livré

1. **Moteur de combat complet** : 6 rounds, ciblage déterministe, boucliers
   régénérés par round, coque, explosion à 70 %, tirs rapides en chaîne bornée.
   Table de tirs rapides exhaustive vérifiée contre MECANIQUES §7.3.
2. **Journal de combat structuré** (B6) : un événement par tir, borné à 6 000
   événements, 20 journaux de combats du joueur, rejouable au hash près.
3. **Harnais** : 10 000 batailles seedées, 0 crash, 0 boucle, 0 journal tronqué
   dans le jeu de test, rejeu identique ; combat de référence (1 croiseur vs
   2 lance-missiles + 1 laser lourd = attaquant, 3 rounds, 11 tirs).
4. **Butin, débris, reconstruction** : butin plafonné par la soute et 50 % par
   ressource, débris 30 % métal/cristal des vaisseaux, défenses reconstruites à
   70 % par unité, cohérents avec le journal.
5. **Lunes** : chance issue des débris, taille déterministe, base lunaire
   (+3 champs/niveau), phalange, porte spatiale, destruction par étoiles de la
   mort. Formules non fournies = hypothèses D69–D71 / Q41–Q43.
6. **UI** : écran Lune (base, phalange, porte, coûts, recharges), missions vers
   et depuis une lune, visionneuse de combat détaillée en chunk séparé,
   glossaire enrichi. Aucun bouton mort.
7. **Sauvegarde v5** et migration v2/v3/v4 → v5 sans perte.

## Portes finales

| Commande | Résultat |
|---|---|
| `pnpm verify` | **vert**, 296 tests / 34 fichiers |
| `pnpm build` | **vert**, base JS **127,99 Ko gzip** (< 130 Ko), CSS 5,13 Ko |
| `pnpm bench` | **4 626 ms** de médiane, hash `a34a4df4dfdd3b38` (< 5 s) |
| `pnpm verify:long` | **18/18** rattrapages identiques |
| `pnpm verify:decade` | **PASS** graines 7 et 42, `2c90489c38cc5c68` / `dc30638bfc58812f`, 62 054 / 59 255 ms |
| `pnpm verify:combat` | **OK**, 10 000 batailles, 0 divergence, 0 journal tronqué |
| `pnpm verify:moons` | **PASS**, 30 j × 2 runs, hash `f4b426cac031d776`, 0 slot perdu, 0 événement orphelin |
| `pnpm test:e2e` | **9 passés**, 2 captures ignorées hors `SCREENSHOTS` |
| `pnpm test:e2e:server` | **3/3** |
| Captures déployées 1440/390 | 10 captures, 0 débordement, axe 0 critical/serious |

Chunks séparés mesurés : `Moon` 2,42 Ko gzip, `Reports` 2,73 Ko,
`CombatViewer` 1,23 Ko. La base ne les inclut pas.

## Preuves de non-régression UX

- Tutoriel 10 étapes et déblocage progressif inchangés ; l'écran Lune est un
  nouveau palier (« Première lune »), masqué tant qu'aucune lune n'existe.
- `a11y.spec.ts` : 10 écrans, 0 violation critical/serious, plus l'accueil et
  le tutoriel.
- Ticker 1440 px et 390 px sans recouvrement.
- Favicon et 58 SVG inchangés.
- Mobile 390 px capturé sur la version déployée.

## Ce qui reste ouvert (hors sprint)

- Formules de lune et de destruction non officielles (Q41/Q42), à confirmer.
- Brouillard joueur (B15), détail d'espionnage (B3), diplomatie joueur (B4).
- Carte 3D et viewer 3D (phase 8) : la visionneuse actuelle est textuelle et
  consomme le journal structuré.
- Multi-utilisateur et supervision fine.
- La marge de base JS est de 2 Ko : toute nouvelle UI doit être mesurée et
  chargée en chunk si elle n'est pas nécessaire à l'accueil.
