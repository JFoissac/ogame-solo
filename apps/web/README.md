# @ogame/web — interface locale

Interface de gestion de Héritage Stellaire : React 19 + Vite, sans serveur, sans 3D, sans LLM. Elle consomme le moteur `@ogame/sim` via un port de session unique.

## Démarrage

```bash
pnpm install
pnpm dev          # http://127.0.0.1:5173
pnpm build        # typecheck racine + web, puis Vite dans apps/web/dist
pnpm test         # tests node et jsdom
pnpm test:e2e     # Playwright (nouvelle partie, flotte/rapport, axe)
```

Le bundle initial mesuré au Sprint 1 : **113,70 Ko gzip** (limite 400 Ko). Aucune police, image raster, libellé CDN ou requête réseau à l'exécution.

## Architecture

```
src/
  main.tsx              création de LocalGameSession + montage React
  App.tsx               boot, menu, shell, routes hash, verrou multi-onglets
  gameContext.ts        Context + useSyncExternalStore (snapshot caché par version)
  session/
    types.ts            GameView, PlayerCommand, CommandResult, GameSession, SaveEnvelopeV1
    localSession.ts     implémentation locale : commandes, refresh, catchup, autosave
    previews.ts         options précalculées (bâtiments, recherche, unités, vol)
    save.ts             IndexedDB + MemorySaveStore + validation d'enveloppe
  components/           Shell, ResourceBar, ui (Panel, Stat, BuildCard, UnitCard, Modal…)
  screens/              Today, Empire, Resources, Buildings, Research, Shipyard,
                        Fleet, Galaxy, Reports, Diplomacy, Settings
  format.ts             formatage des ressources, durées, dates, octets
  labels.ts             traduction des ids (bâtiments, unités, relations, personnalités)
  styles.css            tokens UI.md, console dense, responsive
test/                   format, store, session, scénario 7 j, composants, App
e2e/                    Playwright : nouvelle partie, flotte/rapport, axe
```

### Port de session

Les composants n'appellent **jamais** les mutateurs du moteur (`enqueueBuilding`, `launchFleet`, etc.). Ils appellent `session.command(PlayerCommand)` ; `LocalGameSession` valide, exécute et traduit toute exception en `{ ok: false, code, message }`. Le moteur peut accrue les ressources jusqu'à `nowMs` avant de vérifier : c'est admis et ne constitue pas une mutation partielle de la commande.

Les lectures de rendu passent par :

- `getView()` : objet stable, remplacé seulement après une avance/commande (cache par `version`) ;
- `getPreviews()` : `BuildOption[]`, `TechOption[]`, `UnitOption[]`, énergie, stockage, champs, slots, calculés **hors rendu** ;
- `previewUnit()` / `previewFlight()` : aperçus purs, sans mutation ;
- helpers purs du moteur : `computePlanetEconomy`, `planetCapacity`, `usedFields`, `availableFields`, `shipEffectiveStats`, `distance`, `fuelCostMilli`, `flightTimeMs`.

`checkBuilding`, `checkResearch` et `checkUnit` ne sont pas purs (ils règlent l'accumulation) : ils ne sont jamais appelés dans un composant.

Les composants se mémoïsent sur `view.version`, pas sur la référence du monde, muté sur place.

### Temps

`world.nowMs` (millisecondes entières) est l'autorité. `refresh()` avance du delta mural × l'échelle seulement si l'onglet est visible ; l'échelle de debug (×1, ×60, ×600, ×3600) n'est jamais persistée dans le monde. Au chargement, le delta hors ligne est toujours ×1, découpé en tranches de 7 jours avec progression, plafonné à 10 ans.

### Sauvegarde

IndexedDB : base `heritage-stellaire`, magasin `saves`, clés `autosave` et `manual`. Le monde n'est **pas** dans `localStorage`.

`SaveEnvelopeV1` :

```ts
{
  schemaVersion: 1,
  savedAtWallMs, gameEpochWallMs,
  world,                    // world.saveVersion = 3
  humanEmpireId, lastSeenAtGameMs, selectedPlanetId,
  timeScale, commandLog
}
```

Validation : schéma, `world.saveVersion`, `catalogVersion`, cohérence de l'empire joueur, date entière, planète sélectionnée existante, échelle autorisée, journal de commandes. Une enveloppe invalide affiche un message et n'efface jamais la sauvegarde en silence.

Écriture single-flight : une écriture en cours marque `dirty` et replanifie. Autosave après commande (debounce 2 s), toutes les 60 s si dirty, sur `pagehide`/`visibilitychange`. Le refresh d'une seconde ne reprogramme **pas** le debounce (sinon l'autosave ne partirait jamais).

Export/import JSON : validation avant remplacement, résumé (empire, graine, jour, catalogue, taille), confirmation. Réinitialisation : confirmation, export proposé, suppression du magasin, retour menu.

Multi-onglets : verrou exclusif `navigator.locks` ; à défaut, bail `localStorage` avec heartbeat 5 s et péremption 15 s. Le second onglet passe en lecture seule (bandeau, commandes refusées).

## Remplacer le local par le serveur (phase 5)

`GameSession` est le contrat. Un adaptateur serveur devra fournir :

1. `getView()` / `subscribe()` : même `GameView`, même cache par version ;
2. `command()` : envoi réseau, résultats et codes stables identiques ;
3. `refresh()` : récupération de l'état serveur, sans horloge locale ;
4. `getPreviews()` et les aperçus : calculés côté serveur ou par les mêmes helpers purs.

Les écrans ne changent pas. `LocalGameSession` reste l'adaptateur hors ligne et de test. Le serveur supprimera le plafond local de 10 ans, l'IndexedDB et le verrou multi-onglets.

## Tests

- `format.test.ts` : bornes 999/1 000/1,5 k, durées, dates, octets.
- `store.test.ts` : MemorySaveStore, IndexedDB (fake-indexeddb), validation.
- `session.test.ts` : nouvelle partie, refus atomique, save/load, catch-up 30/90/365 j au hash, horloge arrière, import invalide, lecture seule, échelle visible/cachée.
- `scenario-7d.test.ts` : boucle de 7 jours, attaque, sauvegarde/reprise au jour 3, hash identique. Les ressources de départ sont une **fixture de test** (voir D32), pas une mécanique.
- `components.test.tsx` : coût de lot non doublé, carte bloquée, barre de ressources, raccourcis clavier.
- `app.test.tsx` : création d'empire, sauvegarde corrompue.
- `e2e/` : nouvelle partie + reload, flotte + rapport, axe (0 critical/serious sur 5 écrans).

## Limites assumées

Pas de serveur, de 3D, de LLM, de rétention, d'espionnage avec rapport, de paix joueur, de rappel/stationnement/recyclage/expédition, de lune, de capture, d'élimination. Combat agrégé, pas de tir par tir. Galaxie en vision complète ; 250 systèmes listés, positions habitées et libres proches détaillées. Voir `docs/BACKLOG.md` et `docs/RAPPORT-SPRINT-1.md`.
