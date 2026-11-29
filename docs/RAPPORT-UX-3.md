# Rapport UX-3 — files réelles, compteurs, déblocage progressif, tutoriel, illustrations

Date : 2026-11-29 · Dépôt : `/opt/dev/ogame-solo` · Production : https://ogame.169-58-117-253.sslip.io

## 1. Résultat

Les cinq bugs constatés par Donwar sont corrigés et déployés :

| Constat | Correction |
|---|---|
| « les améliorations se font immédiatement » | La file porte un `durationMs` réel ; le niveau n'est appliqué qu'à `finishAt` par le moteur. Le badge affiche `Niv. actuel → cible` et jamais le niveau cible comme acquis. |
| « les compteurs ne s'actualisent pas » | Le serveur avance l'horloge à chaque lecture (`GameService.snapshot()` appelle `tick()`), le client sonde `/api/world` toutes les secondes et la WebSocket pousse l'état. |
| « tous les boutons ont une animation » | Suppression de l'état `busy` partagé. Chaque carte gère son propre `pending` : seul le bouton cliqué passe à « Envoi… » (`aria-busy`), sans classe partagée. |
| « tout est débloqué » | Navigation calculée depuis l'état de la partie. Au premier lancement : Tableau de bord, Empire, Bâtiments, Recherche uniquement. |
| « cacher certains menus de gauche » | Chantier, Flotte, Galaxie, Rapports, Diplomatie et Réglages sont **absents** du DOM, pas grisés, et apparaissent avec un toast « … déverrouillé ». |

## 2. Commits de la passe

| Commit | Contenu |
|---|---|
| `c230cca` | Files réelles, niveau non optimiste, bouton unique en attente |
| `c565523` | Horloge autoritaire à la lecture, compteurs observables, `favicon.ico` |
| `0ab4f63` | Déblocage progressif, menus cachés, écran verrouillé explicite |
| `7762022` | Tutoriel 10 étapes guidées, confirmation de passage, E2E premier lancement |
| `974d956` | 58 illustrations SVG space-opera, titres accessibles |

## 3. P0 — files d'attente réelles

- `checkBuilding` refuse une seconde amélioration du même bâtiment tant que la première est en file (`packages/sim/src/rules.ts`).
- `buildOptions` expose `level` (acquis) et `targetLevel` (visé) ; le coût et le temps portent sur la cible.
- Le niveau 1 d'une mine reste dans l'ordre de la minute et la durée croît avec le niveau (test `packages/sim/test/queues.test.ts`).
- Test de session : après la commande, le niveau est inchangé ; à `finishAt - 1` encore inchangé ; à `finishAt` il augmente de 1 (`apps/web/test/session.test.ts`).

Preuve rouge → vert réelle observée pendant la passe :

```
AssertionError: expected 5 to be 4   // ancienne sémantique de cible
...
Test Files  3 passed (3)
      Tests  33 passed (33)
```

## 4. P0 — compteurs qui s'actualisent

- `snapshot()` avance le monde avant de répondre : un simple `GET /api/world` fait progresser ressources, files et flottes.
- La barre de ressources expose `data-resource` / `data-value` pour prouver la mise à jour sans reload.
- E2E serveur : lecture de `data-value` métal et de `aria-valuenow` de la file, attente de 3,5 s, valeurs strictement supérieures, sans rechargement.

```
pnpm test:e2e:server
  ✓ serveur : connexion, commande, rechargement et reconnexion sans divergence
  ✓ serveur : les compteurs avancent chaque seconde sans rechargement
  2 passed (30.0s)
```

## 5. P0 — animation globale au clic

- Cause : `busy` partagé passé à toutes les cartes, qui changeait le libellé de tous les boutons simultanément.
- Correction : état `pending` local à `BuildCard`, `TechCard` et `UnitCard`.
- Test composant : deux cartes, clic sur la première, la seconde conserve « Améliorer » et `aria-busy` absent.
- Aucune transition globale n'est appliquée aux boutons (la seule transition large est `.progress__fill`, et `prefers-reduced-motion` est respecté).

## 6. P0 — déblocage progressif et menus

Prérequis (lus depuis `world`, jamais depuis un drapeau local) :

| Écran | Prérequis | Chemin expliqué |
|---|---|---|
| Chantier | Usine robotique 2 | Bâtiments |
| Flotte | Chantier spatial 1 | Bâtiments |
| Galaxie | Premier vaisseau | Chantier / Bâtiments |
| Rapports | Première mission | Flotte / Bâtiments |
| Diplomatie | Première rencontre (relation non neutre ou mission vers une planète étrangère) | Flotte / Bâtiments |
| Réglages | Première amélioration ou recherche | Bâtiments |

- `apps/web/src/unlocks.ts` + `apps/web/test/unlocks.test.ts` : 5 tests.
- La barre de gauche rend uniquement `visibleNav` ; l'écran verrouillé direct affiche le prérequis exact et un bouton vers le bon écran (`LockedScreen.tsx`).
- Une partie avancée retrouve tous ses menus ; une partie neuve repart des 4 écrans de base.
- Sur la production remise à zéro, le DOM ne contient que : `Tableau de bord`, `Empire`, `Bâtiments`, `Recherche` (+ Aide).

## 7. P0 — tutoriel

- 10 étapes, texte de deux phrases maximum, cible `data-tour` exacte, progression sauvegardée par `(seed, empireId)`.
- Les étapes d'action n'affichent pas « Suivant » : elles avancent seulement quand l'état prouve l'action (mine terminée, Robotique 2, Chantier 1, labo 1, Énergie, Combustion, vaisseau, mission).
- Étape finale Rapports manuelle, puis « J'ai compris, terminer ».
- « Passer le tutoriel » discret avec `window.confirm`.
- « Revoir le tutoriel » dans l'aide.
- E2E `onboarding.spec.ts` : accueil → 4 menus → mine avec minuteur réel → Robotique 2 → Chantier déverrouillé → labo → Énergie → Combustion → chasseur → mission → rapports → fin ; puis réouverture depuis l'aide.

Preuves rouges rencontrées puis corrigées :

```
AssertionError: expected 1 to be 2
...
strict mode violation: getByRole('heading', { name: 'Recherche' }) resolved to 4 elements
...
2 passed (39.9s)
```

## 8. Illustrations

- 58 SVG locaux régénérés par `scripts/generate-illustrations.mjs` : accueil, galaxie, rapports, empire, flotte, états vides, 4 ressources, 16 bâtiments, 17 vaisseaux, 6 défenses, 8 missions.
- Scènes lisibles (planète, lune, orbite, vaisseaux, structures, silhouettes) au lieu de triangles isolés.
- Chaque fichier a `role="img"`, un `<title>` non vide, un `viewBox 320×200`, aucun appel réseau, aucun script, moins de 12 Ko.
- Test `apps/web/test/illustrations.test.ts` (58 fichiers, XML valide, pas d'URL externe).

## 9. Vérifications

```
pnpm verify
 Test Files  32 passed (32)
      Tests  276 passed (276)

pnpm test:e2e
  9 passed, 2 skipped (captures conditionnelles)

pnpm test:e2e:server
  2 passed
```

Budget :

```
dist/index.html                 0.81 kB │ gzip:   0.42 kB
dist/assets/index-*.css        22.29 kB │ gzip:   4.97 kB
dist/assets/index-*.js        447.96 kB │ gzip: 130.61 kB (sortie Vite)
gzip -6 du JS : 129 302 octets (129,3 Ko) ; gzip -9 : 128 892 octets (128,9 Ko)
```

Le JS reste sous 130 Ko gzip ; les SVG sont hors budget JS.

## 10. Déploiement et preuves en ligne

- `rsync` puis `docker compose build && docker compose up -d` sur `/opt/apps/ogame-solo`.
- Vérifications directes après déploiement :
  - `/` → 200
  - `/api/world` → 200
  - `/favicon.ico` → 200 `image/x-icon`
  - conteneur `ogame-solo-game-1` → `healthy`
  - bundle servi contient `déverrouillé`, `Fonder mon empire`, `Étape`, `Moteur à combustion`.
- Captures 1440 px et 390 px sur l'URL déployée (dossier `docs/preuves-ux-3/`) :
  - `accueil-1440.png`, `accueil-390.png`
  - `tableau-de-bord-1440.png`, `tableau-de-bord-390.png` (4 menus + tutoriel étape 1/10)
  - `batiments-1440.png`, `batiments-390.png`
  - `recherche-1440.png`, `recherche-390.png`
- Contrôles automatiques sur ces pages déployées : `scrollWidth ≤ innerWidth` partout, axe WCAG 2A/AA sans violation `critical` ou `serious`.

### Remise à zéro finale

Sauvegardes avant remise à zéro dans `/opt/apps/ogame-solo/data/` :

- `world.sqlite.bak-20261129-204148` (partie de Donwar, seq 5)
- `world.sqlite.bak-20261129-204303` (partie de test des captures)

État final vérifié : `started = false`, `seq = 0`, monde d'attente neuf. Donwar voit donc l'accueil, les 4 menus et le tutoriel à la première visite.

## 11. Limites et questions ouvertes

- Les seuils de déblocage sont des hypothèses UX (Q39 dans `docs/QUESTIONS.md`), à confirmer par Donwar.
- La durée du tutoriel dépend de constructions réelles ; l'E2E accélère le temps via `__game.advanceBy` mais vérifie d'abord un vrai décompte de progression sur 2,2 s.
- Les illustrations sont statiques (pas de 3D), conformément au hors-périmètre.
