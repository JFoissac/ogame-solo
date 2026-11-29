# Statut Sprint 4 — clos le 29/11/2026

Sprint 4 = fin de la phase 2 « univers et flottes ». Les phases précédentes restent
valides : serveur autoritaire, mode local, sauvegarde, déterminisme.

## Livré

1. **Rappel de flotte** en vol avec remboursement du carburant non parcouru, une seule
   fois, et libération du slot à l'arrivée (D60).
2. **Stationnement** sur une planète du joueur ou d'une alliance, avec slot occupé et
   rappel ultérieur (D61).
3. **Recyclage** d'un champ de débris, prélèvement borné par la soute, retour avec la
   cargaison et rapport (D62).
4. **Expédition** vers la position 16, résultat déterministe (ressources, vaisseaux ou
   rien) et rapport (D63).
5. **Rapports de mission structurés** pour toutes les missions, stockés dans
   `World.missionReports`, visibles dans l'onglet Missions (D64).
6. **UI Flotte** : sept missions avec illustrations, aucun bouton mort, rappel direct
   depuis la liste des flottes en vol.
7. **Slots** : `1 + Ordinateur`, une flotte stationnée ou en vol garde son slot jusqu'au
   retour ; test de 30 jours sans fuite (D66).
8. **Sauvegarde v4** et migration v2/v3 → v4 (D65).

## Portes finales

| Commande | Résultat |
|---|---|
| `pnpm verify` | **vert**, 260 tests / 29 fichiers |
| `pnpm build` | **vert**, JS **128,98 Ko gzip** (< 130 Ko), CSS 4,95 Ko gzip |
| `pnpm bench` | **4 492 ms** de médiane, hash `4ae144d72e5514fb` (< 5 s) |
| `pnpm verify:long` | **18/18** rattrapages identiques |
| `pnpm verify:decade` | **PASS** graines 7 et 42, `a0883d6a681412ae` / `189fef807ede4e4c`, 57 646 / 57 961 ms |
| `pnpm test:e2e` | **11/11** (+ 2 captures ignorées hors `SCREENSHOTS`) |
| `pnpm test:e2e:server` | **1/1** |

## Ce qui reste ouvert (hors sprint)

- Lunes, phalange, porte spatiale, destruction de lune : phase 3.
- Brouillard joueur (B15), détail d'espionnage par type (B3), paix/alliance joueur (B4).
- Déploiement VPS, TLS/Caddy, supervision, multi-utilisateur. Le remplacement d'une partie depuis les réglages (B7) est livré, déployé et couvert par un E2E serveur.
- Performance : la marge sous 130 Ko gzip est faible (1 Ko) ; toute nouvelle UI doit être
  mesurée.
