# Backlog

État au 1er décembre 2026, après le lot UX v3 et le passage en production. Source unique des besoins hors périmètre. Un item fermé est résumé ici avec sa preuve ; les rapports de sprint ne sont plus conservés.

## 1. En cours

| Id | Sujet | État | Preuve / cible |
|---|---|---|---|
| A1 | Audio procédural (18 sons, Web Audio) | Livré, validation staging en cours | Commit `ded9352` ; E2E audio 1/1, 18 sons, pas de requête de fichier audio, coupure persistée |
| A2 | Docker 3 étapes + Caddy + sauvegarde/restauration WAL à chaud | Livré, validation staging en cours | Commit `c7881f8` ; restauration 1000/1000 lignes, intégrité ok ; reste à valider la mémoire 512 Mo et l'uid 1000 sur staging |

## 2. Planifié

| Id | Sujet | Effort | Risque |
|---|---|---|---|
| P1 | Mesurer les 60/30 fps 3D et lancer les E2E 3D sur un poste avec GPU | ½ j | Faible techniquement, impossible sur le serveur : pas de WebGL. Les seules mesures sont logicielles (≈9 fps carte, ≈5,3 combat) |
| P2 | Playtest externe (phase 11) | humain | C'est le vrai juge de l'équilibrage ; jamais réalisé |
| P3 | Ops restantes : copie hors site, webhook d'alerte, CI hébergée | ½ j | Dépend d'un compte ou d'un remote |
| P4 | Équilibrage du long game | jugement | Dominant passif à surveiller sur 10 ans |
| P5 | Retravail Galaxie et Flotte avec Gemini Neon | design puis 2-3 j | Touche la carte 3D et le parcours d'envoi ; 60 fps validé mais carte jugée inutile. Brief : `docs/RETRAVAIL-GALAXIE-FLOTTE.md` |

## 3. Différé / optionnel

| Id | Sujet | Pourquoi |
|---|---|---|
| F7 | Sources d'objets expédition/épave | Les objets de `DATA-ITEMS` §6.1 ne sont pas tous branchés |
| B14 | Multi-onglets et Safari | Verrou client existant, pas de test Safari |
| — | Conquête de planète | OGame ne la permet pas ; aucune règle inventée |

## 4. Fermé récemment

- **RGPD — bandeau, export et suppression de compte** (D137) : information à la première visite, export complet JSON, suppression réelle du monde/commandes/LLM/cookie, page de confidentialité. Aucun traceur.

- **B9 — élimination et défaite** (D136, sauvegarde v19) : 7 jours sans vaisseau, avertissement, planètes rasées et libérées, écran de défaite. Écarté : toute capture ou cession de planète (D13).

- **Go prod v3** (`6be0f9b`, schéma 8) : sauvegarde froide dans `backups/prod-data-20261201-172538`, migration v8, `seq` 48 conservé, 10 empires / 10 planètes, 0 combat et 0 rapport, intégrité SQLite `ok`, health et assets 200, image précédente `ogame-solo-game:previous` pour le retour arrière.
- **Lot UX v3** (`2a07c51`, test stabilisé `6be0f9b`) : barre de ressources vivante et adaptative, parcours Flotte 1-2-3, badges de production, bouton unique « Rejouer en 3D », tutoriel masqué en 3D, emplacements de flotte corrigés, contraste du bouton Réclamer, fusion des stationnements à domicile (migration v8). Preuve : `pnpm verify` vert, 465 tests, staging validé.
- **12 phases du DEV-PLAN** : livrées en v2 et en production (simulation, IA, serveur 24/7, UI, carte 3D, combat 3D, LLM, rétention, QA, ops).
- **Documentation d'audit** : quatre documents ajoutés le 1er décembre 2026 (`docs/AUDIT-*`), rapports de sprint supprimés.

## 5. Règle de tenue

- Un item fermé passe ici avec sa preuve (commande, test, hash, date), sans recréer de rapport de sprint.
- Un item qui change de périmètre est réécrit, pas supprimé.
- Aucun item ne se règle « au passage » dans un lot qui ne le cite pas.
