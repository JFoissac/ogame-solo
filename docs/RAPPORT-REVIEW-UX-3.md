# Revue critique UX-3 et correctifs — 2026-11-29

Dépôt : `/opt/dev/ogame-solo` · Production : https://ogame.169-58-117-253.sslip.io
Périmètre : revue de la livraison UX-3 (`3799bbb`), puis B7 restant et finition Q39.
Hors périmètre : Sprint 5, 3D, LLM, multi-utilisateur.

## 1. Méthode

- Navigateur headless Chromium (Playwright 1.65) **sur l'URL publique**, pas sur un build local.
- WebSocket observée via CDP `Network.webSocketHandshakeResponseReceived`.
- Captures 1440 × 900 et 390 × 844, contrôle `document.documentElement.scrollWidth ≤ innerWidth`,
  axe WCAG 2A/AA (`critical` et `serious` uniquement).
- Pour prouver les déblocages et les 10 étapes du tutoriel, la production a été passée
  temporairement en `GAME_TIME_SCALE=3600`, puis remise à `1`. Les minuteurs et le niveau différé
  ont d'abord été prouvés à l'échelle réelle ×1 (voir §3.1).
- État final : monde d'attente neuf (`started=false`), sauvegarde préalable dans
  `/opt/apps/ogame-solo/data/world.sqlite.bak-20261129-215804-323` (séquence finale 28).

## 2. Résultat de la revue, point par point

| # | Point demandé | Preuve observée sur la version déployée | Verdict |
|---|---|---|---|
| 1 | Amélioration à durée réelle, niveau à la fin, double lancement refusé | Mine de métal 3 → 4 : badge `Niv. 3 → 4` pendant toute la file, file vide et badge `Niv. 4 → 5` à la fin (`FINISHED` à 21:17:09, niveau serveur 4). Le bouton passe à `Indisponible — Déjà en file de construction`; un second `POST /api/command` renvoie `400 QUEUE`. | **OK** |
| 2 | Ressources, minuteurs et compteurs par seconde sans reload | `data-value` métal 1 799 220 → 1 799 344 en 2,6 s ; `aria-valuenow` de la file 0 → 1. E2E serveur dédié. | **OK** |
| 3 | Un seul bouton animé | Avec `/api/command` retardé : le bouton métal affiche `Envoi…` + `aria-busy=true`, le bouton cristal reste `Améliorer` + `aria-busy` absent. | **OK** |
| 4 | Partie neuve : 4 menus | DOM navigable : `Tableau de bord`, `Empire`, `Bâtiments`, `Recherche` uniquement, avant et 5 s après la fondation (les IA jouent, pas le joueur). | **OK** |
| 5 | Menus cachés débloqués par prérequis, toast, partie avancée | Toasts observés : `Réglages déverrouillé`, `Chantier déverrouillé`, `Flotte déverrouillé`, `Diplomatie déverrouillé`. Partie avancée : 9 écrans + Réglages. **Trois régressions trouvées et corrigées** : Galaxie disparaissait au départ du dernier vaisseau ; Réglages disparaissait à la fin de la file ; Réglages se débloquait sur des ordres/attaques d'IA. | **BUGS CORRIGÉS** |
| 6 | Tutoriel 10 étapes : action réelle, sauvegarde, Passer, Revoir | Parcours complet 1 → 10 vérifié : chaque étape n'avance qu'après l'action (mine terminée, Robotique 2, Chantier 1, labo 1, Énergie, Combustion, vaisseau, mission). `Passer` ouvre `window.confirm`. `Revoir le tutoriel` dans l'aide remet l'étape 1. Progression en `localStorage` par `(seed, empireId)`. **Blocage trouvé** : le tutoriel demandait de monter Robotique 2 sans dire qu'il fallait d'abord un synthétiseur de deutérium (500 de départ, 600 nécessaires). Texte corrigé. | **BUG CORRIGÉ** |
| 7 | Zéro erreur console, WebSocket 101 | `consoleErrors=[]`, `pageErrors=[]`, `requestfailed=[]` sur accueil, tableau de bord, écran verrouillé et aide. WS : `101` à chaque connexion. Une navigation de remplacement a produit un `net::ERR_ABORTED` sur un SVG en cours de chargement (reload immédiat), jamais récurrent et sans erreur console. | **OK** |
| 8 | Aucun bouton mort, aucun écran grisé sans explication, mobile 390 | Écrans verrouillés : motif exact + bouton vers l'écran requis. Aucun grisé muet. `scrollWidth = innerWidth = 390` sur accueil, tableau de bord et écran verrouillé. axe : aucune violation `critical`/`serious`. | **OK** |

## 3. Détail des preuves et des correctifs

### 3.1 Minuteur réel et niveau différé (×1)

File de mine de métal lancée sur la production à `GAME_TIME_SCALE=1`.

```
start badge Niv. 3 → 4 2026-11-29T21:11:33.204Z
FINISHED badge Niv. 4 → 5 2026-11-29T21:17:09.804Z
queue count 0
server level 4
```

Le bouton est désactivé pendant la file et le second envoi est refusé côté serveur :

```
status 400, body { ok:false, code:"QUEUE", message:"enqueueBuilding(metalMine): amélioration déjà en file" }
```

### 3.2 Compteurs observables et WebSocket

```
resources {"r1":{"metal":1799220,"progress":0},"r2":{"metal":1799344,"progress":1},"increased":true,"progressUp":true}
ws [{"status":101},{"status":101}]
consoleErrors [] · pageErrors [] · failed []
```

### 3.3 Déblocages : trois régressions P0

1. **Galaxie se reverrouillait.** Le critère était `totalShips > 0` : dès que le seul vaisseau
   partait en mission, le menu disparaissait. Corrigé avec `empire.stats.shipsBuilt > 0` (preuve
   persistante). Test rouge : `expected true to be false`, puis vert.
2. **Réglages se reverrouillaient.** Le critère ne regardait que la file en cours, la recherche en
   cours et les flottes. Après la fin d'une amélioration, le menu disparaissait. Corrigé en
   comparant les niveaux de bâtiments à l'état de départ D15 (les niveaux ne baissent jamais).
3. **Réglages se débloquait sans action du joueur.** `nextOrderId` est global au monde : les IA
   l'incrémentent. Il a été retiré du critère. Un combat subi débloque Rapports et Diplomatie
   (légitime) mais plus Réglages : ceux-ci exigent une construction, une recherche, un chantier ou
   une mission du joueur.

Tests ajoutés : `apps/web/test/unlocks.test.ts` (11 tests), dont « galaxie après départ »,
« réglages après action », « pas d'ordres IA », « pas de combat subi », « diplomatie après mission
étrangère ».

Preuve déployée après correction : partie avancée construite sur la production (échelle ×3600 pour
la durée), avec le seul chasseur en vol. Les 10 entrées de navigation sont présentes —
`Galaxie` reste débloquée malgré le départ du vaisseau — et l'aide affiche les six seuils
`débloqué`. Captures `advanced-1440.png`, `advanced-390.png`, `advanced-help-1440.png`.

### 3.4 Tutoriel : détection du blocage deutérium

Sur une partie neuve, Robotique 1 coûte 200 deutérium ; Robotique 2 en exige 400 de plus. Le départ
D15 n'en fournit que 500 et aucune synthèse de deutérium n'existe. L'étape 3 restait donc bloquée
avec « Ressources insuffisantes » et aucun conseil. Les textes des étapes Robotique et Énergie
indiquent désormais explicitement de construire un synthétiseur si le deutérium manque. Aucun seuil
ni coût n'a été modifié.

Parcours déployé vérifié (échelle accélérée pour la durée) :

```
step1 … step10 atteints
tour after finish 0
tour after review Étape 1 / 10
```

Le tutoriel reste volontairement long à ×1 : c'est un jeu de gestion dont les constructions durent.
La question d'un éventuel pack de démarrage est notée Q40.

## 4. B7 — Remplacer la partie depuis les Réglages

Implémentation :

- `WorldStore.backup()` : `VACUUM INTO` vers `<db>.bak-<horodatage>` (copie cohérente WAL incluse).
- `GameService.resetToWaiting()` : sauvegarde, purge du journal de commandes, écriture d'un monde
  d'attente (`started=false`), séquence + 1 pour que les clients ignorent l'ancien monde.
- `POST /api/replace {confirm:"replace"}` : confirmation obligatoire, sinon `400 CONFIRM_REQUIRED`.
- `GET /api/export` : exporte l'enveloppe `schemaVersion:1` du monde serveur.
- `RemoteGameSession.exportSave()` et `replaceGame()`.
- Réglages → Zone dangereuse → **Remplacer la partie** : modale explicative, **Exporter d'abord**,
  confirmation, puis retour à l'accueil.

Preuve déployée :

```
download heritage-stellaire-42-j42.json
replace status 200 backup world.sqlite.bak-20261129-213615-088 started false
world after: started=false seq=12 seed=42 humanEmpireId=0
```

Le fichier exporté est valide (`schemaVersion=1`, monde présent, planète sélectionnée).
Tests : `apps/server/test/http.test.ts` (export + backup + remise à zéro), `remoteSession.test.ts`,
et E2E serveur « remplace la partie depuis les Réglages avec export puis sauvegarde serveur ».

## 5. Q39 — Seuils lisibles sur l'écran verrouillé et dans l'aide

La liste `UNLOCK_GUIDE` centralise les six seuils (inchangés) et l'écran où les remplir. L'écran
verrouillé affiche par exemple :

```
Chantier : Usine robotique 2.
État actuel : Usine robotique niveau 2 (actuellement 0)
À remplir dans l'écran Bâtiments.
```

L'aide « ? » contient une section **Déblocage des écrans** avec, pour chaque menu, le seuil, l'état
verrouillé/débloqué et l'écran d'action. Les seuils restent des hypothèses Q39 à confirmer par
Donwar.

## 6. Vérifications finales

```
pnpm verify
 Test Files  32 passed (32)
      Tests  284 passed (284)

pnpm test:e2e
  9 passed, 2 skipped (captures conditionnelles)

pnpm test:e2e:server
  3 passed
```

Bundle servi (dernier build, SHA-256 identique au fichier du conteneur) :

```
/assets/index-ojLyobf1.js  382 018 octets
gzip -6 : 111 503 octets (< 130 Ko)
gzip -9 : 111 152 octets
contient « Remplacer la partie » et « Déblocage des écrans »
```

Contrôles de production après remise à zéro :

```
/             200 text/html
/api/world    200 application/json, started=false, seq=28
/favicon.ico  200 image/x-icon
conteneur     healthy
WS            101
axe           0 critical/serious (accueil, jeu, verrouillé, aide, 1440 et 390)
débordement   0 px (1440 et 390)
```

Captures dans `docs/preuves-review-ux-3/` : `FINAL-accueil-1440.png`,
`FINAL-accueil-390.png`, `final-tableau-de-bord-1440.png`, `final-tableau-de-bord-390.png`,
`final-chantier-verrouille-1440.png`, `final-chantier-verrouille-390.png`,
`final-aide-1440.png`, `b7-settings-1440.png`, `b7-dialog-1440.png`,
`advanced-1440.png`, `advanced-390.png`, `advanced-help-1440.png`.

## 7. Commits de la passe

| Commit | Contenu |
|---|---|
| `6789f57` | Revue UX-3 : menus stables (Galaxie, Réglages, Diplomatie), tutoriel deutérium, seuils Q39 lisibles |
| `f7756f5` | B7 : remplacer la partie (export, sauvegarde `VACUUM INTO`, remise à zéro serveur, modale) |
| `0982e10` | Réglages non débloqués par les ordres globaux des IA |
| `81f2d59` | Réglages non débloqués par un combat subi |

## 8. Limites et questions ouvertes

- Le tutoriel de 10 étapes exige plusieurs heures/jours à ×1 et un synthétiseur de deutérium ; le
  texte le dit maintenant, mais un pack de démarrage reste une décision de game design (Q40).
- Les seuils de déblocage restent les hypothèses Q39, non confirmées par Donwar.
- Les captures de la partie avancée (`advanced-*`) ont été prises à `GAME_TIME_SCALE=3600` pour la
  durée du parcours ; l'état final a été remis à `1` et à zéro avec sauvegarde.
- Aucune mécanique Sprint 5 (combat avancé, lunes), 3D, LLM ou multi-utilisateur n'a été ajoutée.
