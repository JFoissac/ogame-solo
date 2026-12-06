# F7 — Sources d'objets : inventaire et branchements

- **Date** : 2026-12-06
- **Base** : `f416dcc` (master, prod)
- **Périmètre** : `DATA-ITEMS.md` §6.1, `AUDIT-CONTROLES.md` §5.5
- **Hors périmètre** : effets des objets (Q61/D91), probabilités non écrites, ambuscade.

## 1. Inventaire factuel

« Attribuable » = réellement obtenable en jeu aujourd'hui, indépendamment de la source écrite dans le tableau.

| Objet | Source §6.1 | Où il tombe dans le code | Attribuable ? | Écart |
|---|---|---|---|---|
| Cellule de carburant | Expédition | `expeditions.ts::resolveExpedition` (pool commun), `calendar.ts::claimDailyGift` (10 %), `orders.ts::claimOrder` (bonus 3/3), `return.ts::returnReport` (palier court) | Oui | Trop de sources ; effet différent (voir §3) |
| Kit de réparation | Épave pirate | `expeditions.ts` (rare), `claimDailyGift`, `returnReport` (palier moyen ×2) ; **ajouté** : `worldEvents.ts::applyOption` (épave, 50 %) | Oui | La source « épave » manquait ; effet différent |
| Sonde furtive | Expédition | `expeditions.ts` (commun), `claimDailyGift`, `claimOrder` (bonus 3/3) | Oui | Effet non implémenté |
| Graine terraformée | Expédition | `expeditions.ts` (épique), `claimDailyGift`, `items.ts::forgeFromRelics` | Oui | Effet +3 champs au lieu de +5 |
| Catalyseur de recherche | Expédition | `expeditions.ts` (rare), `claimDailyGift`, `forgeFromRelics` | Oui | Effet proche (−25 % du temps restant) |
| Contrat mercenaire | Nid pirate, diplomatie | `expeditions.ts` (légendaire), `claimDailyGift` ; **ajouté** : `retention/events.ts::raidPirateNest` (1 par nid vaincu) | Oui | Source nid branchée ; diplomatie toujours absente ; effet non implémenté |
| Relique d'expédition | Expédition | `expeditions.ts` (rare), `claimDailyGift` | Oui | Effet non implémenté |
| Cellule de saut | Expédition lunaire | `expeditions.ts` (épique) ; **restreint** aux expéditions dont la planète d'origine est une lune | Oui | La restriction lunaire manquait ; `claimDailyGift` peut encore en donner ; effet non implémenté |
| Pack colonial | Jalon | `expeditions.ts` (épique), `claimDailyGift` ; **ajouté** : `flight/arrivals.ts` (première colonie) | Oui | Source jalon branchée ; effet différent (ressources au lieu de +10 champs) |
| Clé de déchiffrement | Espionnage 8 | `expeditions.ts` (commun), `claimDailyGift`, `claimOrder` (bonus 3/3) ; **ajouté** : `engine.ts::finishResearch` (une fois au niveau 8 du joueur) | Oui | Source Espionnage 8 branchée ; effet non implémenté |
| Sceau de continuité | Série jour 14, mensuel | `calendar.ts::claimDailyGift` (`STREAK_MILESTONES` 7 et 14, puis tous les 30 jours) | Oui | Le jour 7 donne aussi un sceau ; le doc ne le prévoit qu'au jour 14 |
| Fragment de blueprint | Quotidien, ordres | `claimDailyGift` (1 garanti), `claimOrder` (1 par ordre), série jour 30 (**10 fragments** depuis ce lot, au lieu de 5) | Oui | Le jour 30 complète maintenant un blueprint |
| Balise de retour | Retour | `return.ts::returnReport` (palier long), effet `returnBeaconUntil` dans `decree.ts` | Oui | — |
| Cellule d'accélération (hors §6.1) | — | `claimOrder` (10 %), `rollItem` commun | Oui | Objet de rétention hors tableau |

## 2. Sources branchées dans ce lot

1. **Épave — 50 % d'objet** : `worldEvents.ts::applyOption`, uniquement sur l'option `recover` d'un événement `wreck`. Tirage déterministe `deriveRng(seed, 742, seq)` ; 50 % donne un **kit de réparation**, seul objet dont la source écrite est l'épave. Aucune autre probabilité inventée.
2. **Nid pirate — contrat mercenaire** : `retention/events.ts::raidPirateNest`, 1 contrat par nid vaincu (joueur). Aucun taux écrit dans §6.1 ; le choix « 1 par victoire » est explicite et testé.
3. **Espionnage 8 — clé de déchiffrement** : `engine.ts::finishResearch`, une clé quand l'empire du joueur atteint le niveau 8 (une seule fois, le niveau ne redescend pas).
4. **Expédition lunaire — cellule de saut** : `expeditions.ts::resolveExpedition`, la cellule de saut est retirée du pool si la planète d'origine n'est pas une lune.
5. **Premier jalon — pack colonial** : `flight/arrivals.ts`, 1 pack à la première colonie du joueur (jalon `colony:<empire>`).
6. **Série jour 30 — blueprint** : `retention/calendar.ts`, 10 fragments au lieu de 5, ce qui complète un blueprint.

## 3. Effets non implémentés ou différents (hors périmètre)

| Objet | État de l'effet |
|---|---|
| Sonde furtive | Non activable (`items.ts` lève « pas activable ») |
| Contrat mercenaire | Non activable |
| Relique d'expédition | Non activable |
| Cellule de saut | Non activable |
| Clé de déchiffrement | Non activable |
| Cellule de carburant | Implémenté mais différent : +50 000 deutérium au lieu de −20 % de carburant |
| Kit de réparation | Implémenté mais différent : +5 lance-missiles et +3 lasers au lieu de reconstruire 25 % des défenses |
| Pack colonial | Implémenté mais différent : ressources au lieu de +10 champs sur une colonie |
| Graine terraformée | Implémenté mais différent : +3 champs au lieu de +5 |
| Catalyseur de recherche | Implémenté, proche : −25 % du temps restant |
| Sceau, fragment, balise | Passifs, branchés (série, conversion en blueprint, bonus de retour) |

## 4. Questions ouvertes

- **Butin d'ambuscade** : aucun butin n'est spécifié ; rien n'a été inventé.
- **Taux d'objet en expédition** : §6.1 annonce 35 %, la table du code donne 14 % (`expeditions.ts` en tête). Non modifié : c'est un arbitrage d'équilibrage, pas un branchement.
- **Pools génériques** : le cadeau quotidien et le bonus 3/3 des ordres peuvent encore donner des objets dont la source écrite est ailleurs (contrat, clé, pack, cellule de saut, kit). Faut-il les restreindre ou les considérer comme des sources génériques ?
- **Jour 7 de série** : le code donne un sceau ; §6.1 dit « objet » au jour 7 et sceau au jour 14. Faut-il remplacer le sceau du jour 7 par un objet ?
- **Ordres** : §6.1 annonce 1 à 3 fragments ; le code donne 1 fragment par ordre.
- **Contrat via diplomatie** : la source « diplomatie » n'est pas branchée ; le doc ne dit pas quelle action la donne (PNA, alliance, guerre ?).
- **Épave pirate** : le seul site d'épave est l'événement monde « Épave dérivante ». Si une épave pirate distincte est voulue, il faut une spec.
- **Identité du butin à 50 %** : ce lot donne un kit de réparation (seul objet dont la source est l'épave). Si le butin doit être un objet quelconque, il faut une table.

## 5. Tests

- `packages/sim/test/worldEvents.test.ts` : 50 % d'objet sur l'épave, deux issues, déterminisme par événement.
- `packages/sim/test/retention.test.ts` : contrat mercenaire après un nid vaincu.
- `packages/sim/test/queues.test.ts` : clé au niveau 8 d'Espionnage.
- `packages/sim/test/expeditions.test.ts` : cellule de saut jamais sur une expédition planétaire, possible depuis une lune.
- `packages/sim/test/flight.test.ts` : pack colonial à la première colonie.
- `packages/sim/test/retention.test.ts` : série et sceau inchangés (le jour 7 reste couvert).
