# Revue indépendante — Sprint 5 et refonte UX

Date : 2026-11-30. Base relue : HEAD `186d6dc` (« Docs: mediane bench finale 4626 ms »).
Les portes ont été relancées sur le VPS de travail (Node 22.23.5, 4 cœurs AMD EPYC,
charge système partagée). Les chiffres du rapport ont été confrontés aux sorties
réelles, pas recopiés.

## 1. Portes relancées et écarts

| Porte | Annoncé Sprint 5 | Mesuré ici | Verdict |
|---|---|---|---|
| `pnpm verify` | 296 tests / 34 fichiers | **296 / 34** puis **314 / 37** après corrections | conforme |
| `pnpm build` | 127,99 Ko gzip | **127,99 Ko** (base), 129,63 Ko après Sprint 6 | conforme |
| `pnpm bench` | 4 626 ms | **5 831 ms** puis 5 599 ms avant correctif, **3 549 ms** après | **écart**, corrigé F2 |
| `pnpm verify:long` | 18/18 | **18/18** | conforme |
| `pnpm verify:decade` | PASS, 2 570 / 2 414 combats | **PASS**, mêmes compteurs | conforme |
| `pnpm verify:combat` | réf. OK, 10 000, 0 tronqué | **réf. OK, 10 000, 0 tronqué** | conforme |
| `pnpm verify:moons` | PASS, hash `f4b426cac031d776` | **PASS** (hash `f4b426cac031d776` avant schéma v6) | conforme |
| `pnpm test:e2e` | 9 passés, 2 ignorés | **1 échec** puis **11 passés, 2 ignorés** après F1 | **rouge**, corrigé |
| `pnpm test:e2e:server` | 3/3 | **3/3** | conforme |

Le combat de référence est bien reproduit (`attaquant, 3 rounds, 11 tirs`), la table
de tirs rapides est exhaustive, les 10 000 batailles se rejouent au même hash, le
journal est borné à 6 000 et marqué tronqué au-delà, les chaînes de tirs rapides sont
bornées, les boucliers sont régénérés par round, l'explosion se déclenche sous 70 %
de coque, le butin est plafonné par la soute, les débris valent 30 %, les défenses
sont reconstruites à 70 % par unité, les lunes sont déterministes et la migration
v2/v3/v4 → v5 est couverte. Aucune de ces mécaniques n'a été prise en défaut.

## 2. Findings

### F1 — Majeur : la porte E2E du tutoriel échoue toujours

**Preuve.** `pnpm test:e2e` :

```text
✘ apps/web/e2e/onboarding.spec.ts:29:1 › premier lancement : 4 menus, tutoriel guide...
  Error: expect(received).toBeGreaterThan(expected)
  Expected: > 0
  Received:   0
```

La barre de progression expose `aria-valuenow` arrondi au pour cent. Sur une mine
de métal de ~6 minutes, 2,2 s valent ~0,6 %, donc `Round(0,6) = 1` seulement si un
tick est tombé au bon moment ; sous charge, deux lectures valent 0 et l'assertion
échoue. Le minuteur fonctionne (la largeur CSS avance), mais le test pariait sur un
délai et un arrondi.

**Correctif.** `onboarding.spec.ts` sonde la largeur décimale de
`.progress__fill` avec `expect.poll` (10 s, intervalles 250/500/1000 ms) au lieu de
comparer deux `aria-valuenow` espacés de 2,2 s. Le test prouve toujours un minuteur
réel, sans dépendre du moment du tick. Le délai de `newGame` passe aussi de 15 à
30 s pour les chunks chargés à la navigation.

**Preuve après.** `pnpm test:e2e` : **11 passés, 2 ignorés** ; `onboarding.spec.ts`
seul : **2 passés**.

### F2 — Majeur : `pnpm bench` dépasse la cible de 5 s

**Preuve.** Sur la même machine, avant correctif :

```text
Mesures (ms) : 7771, 4940, 5831
Médiane      : 5831 ms
Hash         : a34a4df4dfdd3b38
```

Le hash était identique, donc aucune régression d'équilibrage : c'était un coût CPU.
Le profil (`node --cpu-prof`) montrait `buildingCost` 2,7 s, `researchCost` 1,0 s,
`economyKey` ~0,8 s et 2,5 s de GC. Ces fonctions reconstruisaient une clé de chaîne
à chaque appel (`"60|15|0|3|2..."`) des millions de fois par décennie.

**Correctif.** `formulas.ts` mémoïse les coûts par `WeakMap<Catalog, Map<id, Cost[]>>`
et `economy.ts` compare les entrées champ par champ au lieu de concaténer 15 valeurs.
Aucun calcul, arrondi ou ordre d'opération n'a changé : le hash `a34a4df4dfdd3b38`
est resté identique avant le passage au schéma v6.

**Preuve après.** `pnpm bench` : `4053, 3210, 3153` → **médiane 3 210 ms**, puis
**3 549 ms** sous charge. La porte 365 j repasse largement sous 5 s, et la décennie
descend de ~56 s à ~44 s / ~36 s.

### F3 — Mineur (corrigé) : `humanEmpireId` annoncé hashé mais absent du hash

D27 affirme que `World.humanEmpireId` est hashé. `hash.ts` ne l'incluait pas. Le
futur en dépend pourtant (l'empire joueur ne reçoit pas d'IA et son `lastPower` est
recalculé au `settle`). Correctif : le champ est ajouté au state hashé **uniquement
lorsqu'il n'est pas `null`**, pour ne pas changer les hashes des runs 100 % IA
(bench, décennie, verrous). Test ajouté dans `report.test.ts` : le hash change quand
`humanEmpireId` passe de `null` à `0` puis à `1`. Le hash épinglé du scénario 7 jours
passe de `872ff6716b0d20d5` à `c9201e77d5a3ae1b` (même comportement, schéma hashé
plus complet).

### F4 — Majeur : destruction de lune, pertes des flottes stationnées non comptées

`maybeDestroyMoon` supprimait bien une flotte stationnée avec la lune, mais
`continue` avant toute comptabilité : `empire.stats.shipsLost` restait inchangé et
aucune ligne de journal ne mentionnait les vaisseaux perdus. Le contrat Sprint 5
parle explicitement de « destruction de lune et pertes de flotte ».

**Correctif.** Les vaisseaux de chaque flotte stationnée détruite sont ajoutés à
`shipsLost` de son propriétaire et journalisés. Test de régression dans
`moon.test.ts` : une flotte de 2 chasseurs stationnée meurt avec la lune et
`shipsLost` augmente de 2.

### F5 — Mineur : nom de champ divergent dans le rejeu de journal

`replayCombatJournal` nomme `defenderDefensesLost` les défenses **détruites avant
reconstruction**, alors que `resolveCombat` renvoie les pertes **nettes après
reconstruction**. Le hash de rejeu n'utilise pas ce champ, donc aucun résultat faux
n'est observé ; c'est une dette de nommage documentée ici, non corrigée pour ne pas
changer l'API publique en fin de revue.

### F6 — Mineur : taille potentielle des journaux de combat

20 journaux × 6 000 événements peuvent peser plusieurs mégaoctets dans un snapshot
serveur. La borne est respectée et les combats IA n'écrivent pas de journal, mais la
politique de rétention mérite une mesure avant d'augmenter la borne. Documenté, non
bloquant.

### F7 — Mineur : `Math.sqrt` dans la formule de destruction de lune

D4 proscrit les flottants non déterministes dans le moteur. `moon.ts` utilise
`Math.sqrt` pour une formule qui est déjà une hypothèse (Q41). Les valeurs sont
stables sur V8, mais un `isqrt` entier serait plus conforme. Documenté, non corrigé
pour ne pas modifier une formule non officielle en revue.

### F8 — Mineur : `aria-valuenow` arrondi au pour cent

Sur une construction longue, moins de 0,5 % de progression s'affiche `0`. La barre
visuelle et le temps restant restent corrects. Le test E2E lit désormais la largeur
décimale. Une valeur décimale d'`aria-valuenow` serait une amélioration a11y
ultérieure.

## 3. Cinq points UX-3

- **Minuteur réel** : l'ancien test échouait (F1) ; le correctif de test prouve que
  la largeur avance sans rechargement. Le niveau n'est toujours appliqué qu'à
  `finishAt` (`session.test.ts`).
- **Compteurs sans reload** : `test:e2e:server` passe (métal et file avancent).
- **Un seul bouton animé** : aucune régression ; les états `pending` restent locaux
  aux cartes.
- **Quatre menus au départ** : `onboarding.spec.ts` vérifie l'absence de Chantier,
  Flotte, Galaxie, Rapports, Diplomatie et Réglages au premier écran.
- **Déblocage progressif** : `unlocks.test.ts` (11 tests) et l'E2E restent verts.

## 4. Conclusion

Deux défauts majeurs de porte (E2E rouge, bench hors cible) et deux défauts de
correction (hash de l'empire joueur, pertes de lune) ont été corrigés avec tests et
preuves. Les mineurs restants sont documentés. Les correctifs sont déployés avec le
Sprint 6 ; les chiffres finaux sont dans `RAPPORT-SPRINT-6.md`.
