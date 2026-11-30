# Statut phase 11 — finition et QA

État au 30/11/2026. Base : `b41ea63` (revue S10). Code phase 11 :
`38d4ec4` (lot A), `f46a0a6` (lot B), `e41a16c` (lot C), `724f075`
(lot D), `73d4ff5` (F8/F9), `24b63ad` (fins de ligne), `2804b7b`
(rapport/statut/playtest), puis le commit de clôture de ce document. Production :
`https://ogame.169-58-117-253.sslip.io`, conteneur `ogame-solo-game-1`.

## Fait et prouvé

1. **Audio** : cinq sons WebAudio synthétisés, aucun fichier/réseau, aucun
   contexte avant geste, suspension onglet caché, coupure/volume persistés dans
   les Réglages. Tests unitaires et E2E.
2. **Accessibilité** : lien d'évitement, piège de focus, `Échap`, raccourcis
   hors saisie, `aria-live` pour les fins de file, tableaux `scope`, contraste
   automatisé, état désactivé lisible, `prefers-contrast`.
3. **Performance** : `pnpm verify:perf` mesure le build de production bridé
   (4G, CPU ×4) ; écran jouable **3,37 s** sur le profil documenté. Entrée
   **142,06 Ko gzip**, 3D absente du démarrage, aucune erreur/warning console.
4. **Mémoire** : 30 min, 174 échantillons, croissance **+0,8 Mo** (budget
   64 Mo), 176 montages carte 3D, aucune erreur.
5. **Soaks** : accéléré 7 jours simulés (redémarrage au jour 4, hash et seq
   identiques, rejeu idempotent, aucune double récompense) et **temps réel 2 h**
   (120 cycles, croissance mémoire +0,7 Mo, aucune erreur console).
6. **Onboarding/aide/états vides** : aide et glossaire sans quitter l'écran,
   chaque état vide principal propose une action, quatre menus au départ
   inchangés, mobile rituel/rapports vérifié.
7. **QA** : 414 tests / 52 fichiers, 53/9 serveur, 27 E2E + 2 ignorés, 3/3 E2E
   serveur, 18/18 long, décennie PASS, 10 000 combats OK, lunes PASS.
8. **F8/F9 corrigés** avec tests. Hash doré IA `7717831ebda8a062` inchangé.
9. **Déploiement** documenté après chaque lot, sauvegardes froides, partie de
   Donwar intacte (`seq=36`, 10 empires, 10 planètes, aucun champ `llm`).
   JS final : `assets/index-DqpDGykk.js` (380 910 octets), sha256 identique
   au conteneur.

## Reste

- **Playtest externe** : impossible à réaliser par l'agent. Checklist et
  gabarit de recueil dans `docs/PLAYTEST-PHASE-11.md`. Principal reste de la
  phase 11.
- F7 (sources d'objets expédition/épave) hors périmètre.
- Temps humain du rituel < 90 s non mesuré automatiquement.
- Phase 12 (ops, monitoring, sauvegardes, déploiement) traitée après ce statut :
  voir `docs/STATUS-PHASE-12.md` et `docs/RAPPORT-PHASE-12.md`. La refonte
  visuelle des cartes a aussi été livrée dans le même run.
