# Multi-pseudos solo (sans mot de passe)

Chaque pseudo ouvre un monde solo isolé sur le même serveur. Aucun compte, aucun
mot de passe, aucun multijoueur : le cookie `ogame_player` est la seule clé
d'accès et le pseudo est la seule identité.

## 1. Stockage

| Pseudo | Fichier |
| --- | --- |
| `jeff` (défaut) avec `world.sqlite` existant | `<dataDir>/world.sqlite`, ouvert tel quel |
| `jeff` sans base historique | `<dataDir>/worlds/jeff.sqlite` |
| Tout autre pseudo | `<dataDir>/worlds/<slug>.sqlite` |

La base historique n'est ni copiée, ni renommée, ni migrée de force : elle est
ouverte par `GameService` comme avant. C'est ce qui garantit la continuité de la
partie de production existante. Les migrations normales du monde s'appliquent
au chargement, sans perte.

`DEFAULT_PLAYER_PSEUDO` (défaut `jeff`) désigne le pseudo rattaché à cette base.
`MAX_OPEN_WORLDS` (défaut `12`) borne le nombre de bases ouvertes en mémoire.

## 2. Normalisation et sécurité

`apps/server/src/players.ts` :

- retire les accents, passe en minuscules et supprime les espaces de bord ;
- exige 2 à 24 caractères `[a-z0-9_-]` ;
- refuse les noms réservés (`api`, `admin`, `player`, `world`, `__proto__`, etc.) ;
- refuse donc `../`, `/`, `.`, espaces et extensions de fichier.

Le slug final est utilisé directement comme nom de fichier sous `worlds/`, après
cette validation stricte. Aucun chemin fourni par le client n'est concaténé.

## 3. API

- `POST /api/player/enter` `{ pseudo }` : valide, crée le monde s'il est nouveau
  (graine 42, empire 0, tutoriel immédiat), sinon le charge ; pose
  `Set-Cookie: ogame_player=<slug>; HttpOnly; SameSite=Lax; 30 jours`.
  Réponse : `{ ok, pseudo, existing, isDefault, started, world, ... }`.
- `POST /api/player/logout` : efface le cookie, sans supprimer la sauvegarde.
- `GET /api/player/me` : `{ pseudo, defaultPseudo, isDefault }`, pseudo `null`
  sans cookie.
- Toutes les routes `/api/world`, `/api/command`, `/api/export`, `/api/newgame`,
  `/api/replace`, `/api/combats/:id/replay` et `/ws` résolvent le monde depuis le
  cookie. Sans cookie ni session historique : `401 PLAYER_REQUIRED`.
- `/api/login` et la session historique restent acceptés pour l'exploitation et
  les tests : ils retombent sur le pseudo par défaut. Le parcours joueur normal
  n'utilise jamais ce mot de passe.

## 4. Cache des mondes

`apps/server/src/worlds.ts` garde une `Map` de `GameService` ouverts. Chaque
monde a son `WorldStore`, son `Simulation` et son éventuel worker LLM. Le cache
ferme proprement les mondes les moins récents au-delà de `MAX_OPEN_WORLDS` :

- le pseudo par défaut n'est jamais fermé (base historique et sessions) ;
- un monde avec une WebSocket active est protégé ;
- `GameService.close()` sauvegarde, arrête le LLM et ferme SQLite.

Le ticker serveur appelle `tickAll()` ; chaque monde notifie ses propres
WebSockets. Aucun snapshot d'un pseudo n'est diffusé à un autre.

## 5. Interface

- `apps/web/src/screens/PlayerEntry.tsx` : un champ « Votre pseudo », un bouton
  « Jouer ». Un nouveau pseudo démarre directement ; un pseudo existant reprend
  sa partie.
- Le pseudo actif apparaît dans le menu latéral desktop, dans le tiroir mobile et
  dans Réglages → Profil joueur, avec « Changer de pseudo ».
- Le changement appelle `/api/player/logout` puis revient à l'écran d'entrée.
  La sauvegarde n'est pas touchée.
- Le tutoriel est isolé par pseudo via `setTutorialScope` ; le pseudo par défaut
  conserve la clé historique pour ne pas relancer le tutoriel de `jeff`.
- La popup Cadeau reste bloquée tant que le tutoriel est actif (correctif
  existant), donc un nouveau pseudo voit d'abord le tutoriel.

## 6. Vérifications

```bash
pnpm verify
pnpm test:e2e                 # local : onboarding, aide, mobile 390×844
E2E_SERVER_PORT=8798 E2E_WEB_PORT=5183 pnpm exec playwright test -c playwright.server.config.ts
pnpm verify:staging:mobile    # STAGING_URL=... STAGING_PLAYER=jeff
```

- `apps/server/test/players.test.ts` : normalisation, réservés, cookie.
- `apps/server/test/worlds.test.ts` : base historique, isolation, LRU.
- `apps/server/test/players-http.test.ts` : deux pseudos, 401 sans cookie,
  `world.sqlite` conservé pour `jeff`.
- `apps/web/e2e/players.spec.ts` : progression A → B → A, tutoriel immédiat,
  mobile 390×844, arbre technologique.
- `scripts/ops/verify-staging-mobile.mjs` : contrôle staging mobile réel, lecture
  seule, cookie `ogame_player` du pseudo `STAGING_PLAYER`.

## 7. Limites assumées

Le pseudo est un identifiant, pas un secret : toute personne qui connaît un
pseudo peut ouvrir sa partie. C'est le choix « copains sans compte » ; ne pas y
stocker de données sensibles. Les anciennes sessions à mot de passe restent
disponibles pour l'administration, mais l'interface joueur ne les utilise plus.
