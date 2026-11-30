# Statut phase 12 — déploiement et ops

État au 30/11/2026 (soir). Base : `15d7635` (reprise du tutoriel et nouveau
monde sans relecture) sur `d3c6aed` (relecture pas à pas), `d2e64d1`
(contraste accessible), `fb181af` (test de progression des cartes), `64bd651`
(barres de progression des cartes), `4e2d420` (tests E2E tutoriel), `678460a`
(tutoriel gratuit/instantané), `1f9bda9`, `47145c0` (ops), `0461bfb`
(durcissement), `e5a27d2` (refonte visuelle), après `b987048` (WIP phase 12).
Production `https://ogame.169-58-117-253.sslip.io`, conteneur
`ogame-solo-game-1`.

## Fait et prouvé

1. **Refonte visuelle livrée** : 92 sources SVG + 92 rendus WebP 304×228, 18 bâtiments, 16 recherches,
   17 vaisseaux, 8 défenses, 8 missions, 4 ressources, 7 écrans, 13 objets.
   Recherches et objets branchés dans l'UI, grand dôme distinct, aucune image
   identique, total 1,07 Mo, aucun raster lourd, aucun doublon. SVG sources et
   WebP servis localement ; déployée et vérifiée en public.
2. **Sauvegardes** : timer quotidien actif (04:15), `VACUUM INTO` +
   `integrity_check`, rétention 14, première sauvegarde réelle contrôlée.
   Sauvegarde froide avant chaque déploiement par `VACUUM INTO` côté conteneur,
   `seq`/`started` comparés. Restauration testée sur copie isolée
   (`started=true`, `seq=36`, hash et `gameMs` identiques).
3. **Supervision** : watchdog systemd toutes les 2 min, alerte après deux
   échecs, anti-spam 15 min, reprise journalisée ; test hors production
   effectué. `/api/metrics` actif avec `OPS_TOKEN`, 401 sans jeton, taille base
   + WAL exposée.
4. **Déploiement** : `deploy.sh` idempotent, sauvegarde froide, build,
   vérifications, piège de relance et rollback automatique ; staging isolé
   (8891, `data-staging`) avec smoke de parité. Invariants du monde non
   décroissants, présence `llm` comparée à l'avant.
5. **Sécurité** : CSRF bloqué (origine + `Content-Type: application/json`),
   IP réelle lue depuis les proxys privés Docker, rate limits purgés, en-têtes,
   corps 32 Ko, cookies sécurisés, `.env` 0600, `GAME_OPEN_ACCESS=1` conservé.
6. **Tutoriel finalisé** : pendant le tutoriel guidé, constructions,
   recherches et vaisseaux sont gratuits et plafonnés à 6 s (D110) ; les
   aperçus n'affichent plus de blocage « ressources insuffisantes ». Les E2E
   du tutoriel et du serveur ont été adaptés, pas contournés.
7. **Portes** : `pnpm verify` 428/53, serveur 57/9, build PASS, E2E 27 + 2
   ignorés, E2E serveur 3/3, long 18/18 (hash doré IA `7717831ebda8a062`
   inchangé), décennie PASS, 10 000 combats OK, lunes PASS, perf PASS.
8. **Retour a11y corrigé** : la passe « cartes verrouillées plus discrètes »
   avait abaissé le contraste du libellé « Verrouillé » à 3,51:1. L'opacité de
   la carte a été retirée au profit d'un filtre sur l'illustration ; l'audit
   axe (10 écrans) repasse sans violation critical/serious (`d2e64d1`).
9. **Régression tutoriel corrigée** : `d3c6aed` marquait tout nouveau monde en
   « relecture », ce qui désactivait l'assistance gratuite/6 s dès la première
   partie. `resetTutorial` prend maintenant `replay` explicite : nouveau monde
   `false`, « Revoir le tutoriel » `true` (`15d7635`). Le test unitaire couvre
   les deux cas et les E2E onboarding repassent.
10. **Production intacte** : `started=true`, `seq=43`, `seed=42`,
    `humanEmpireId=0`, 10 empires, 10 planètes, `saveVersion=7`, aucun champ
    `llm`, aucune action de jeu provoquée par les scripts. Déploiements de la
    soirée : `stamp=20261130-200109`, `stamp=20261130-200910`,
    `stamp=20261130-203017`, puis passe finale de ce lot avec sauvegarde à
    froid et vérifications du `deploy.sh`.

## Reste

- Copie hors site des sauvegardes : à brancher par l'exploitant.
- CI hébergée : impossible sans remote ; les portes locales en tiennent lieu
  (B10, D106).
- Webhook d'alerte : non configuré (journal local seulement).
- Multi-utilisateur et élimination (B9) : hors périmètre.
- Restauration réelle : jamais appliquée à la production, volontairement.
