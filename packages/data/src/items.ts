import type { ItemId } from './ids.ts';
import type { ItemDef } from './types.ts';

/**
 * Les 14 objets.
 *
 * Source : `docs/DATA-ITEMS.md` §6 (effet, durée, pile, source, valeur en
 * reliques) et §6.2 (rareté). Les valeurs « — » de la colonne reliques
 * deviennent `null` : `continuitySeal` et `returnBeacon` ne sont pas
 * convertibles en reliques.
 *
 * Raretés non listées explicitement par les exemples de §6.2 :
 * - `continuitySeal` → épique (protection de série, source mensuelle) ;
 * - `blueprintFragment` → légendaire (« blueprint unique » dans §6.2) ;
 * - `returnBeacon` → rare (bonus de production conditionnel).
 */
export const items = {
  fuelCell: {
    id: 'fuelCell',
    name: 'Cellule de carburant',
    effect: '−20 % de carburant sur la prochaine mission',
    duration: '1 mission',
    maxStack: 5,
    source: 'Expédition',
    relicValue: 1,
    rarity: 'common',
  },
  repairKit: {
    id: 'repairKit',
    name: 'Kit de réparation',
    effect: 'Reconstruit 25 % des défenses détruites au dernier combat',
    duration: '1 combat',
    maxStack: 3,
    source: 'Épave pirate',
    relicValue: 2,
    rarity: 'rare',
  },
  stealthProbe: {
    id: 'stealthProbe',
    name: 'Sonde furtive',
    effect: "Rapport d'espionnage instantané, sans sonde",
    duration: 'instantané',
    maxStack: 10,
    source: 'Expédition',
    relicValue: 1,
    rarity: 'common',
  },
  terraformSeed: {
    id: 'terraformSeed',
    name: 'Graine terraformée',
    effect: '+5 champs sur une planète, max 3 par planète',
    duration: 'permanent',
    maxStack: 3,
    source: 'Expédition',
    relicValue: 5,
    rarity: 'epic',
  },
  boostCell: {
    id: 'boostCell',
    name: "Cellule d'accélération",
    effect: "−30 min sur l'élément actif : recherche, construction ou chantier",
    duration: 'instantané',
    maxStack: 10,
    source: 'Rituel, ordres, butin',
    relicValue: 1,
    rarity: 'common',
  },
  researchCatalyst: {
    id: 'researchCatalyst',
    name: 'Catalyseur de recherche',
    effect: '−25 % de temps sur une recherche',
    duration: '1 recherche',
    maxStack: 2,
    source: 'Expédition',
    relicValue: 3,
    rarity: 'rare',
  },
  mercenaryContract: {
    id: 'mercenaryContract',
    name: 'Contrat mercenaire',
    effect: 'Un escadron pirate attaque une cible choisie',
    duration: '1 attaque',
    maxStack: 1,
    source: 'Nid pirate, diplomatie',
    relicValue: 8,
    rarity: 'legendary',
  },
  expeditionRelic: {
    id: 'expeditionRelic',
    name: "Relique d'expédition",
    effect: '+20 % de butin sur une expédition',
    duration: '1 expédition',
    maxStack: 3,
    source: 'Expédition',
    relicValue: 2,
    rarity: 'rare',
  },
  jumpCell: {
    id: 'jumpCell',
    name: 'Cellule de saut',
    effect: 'Réinitialise la recharge de la porte spatiale',
    duration: 'instantané',
    maxStack: 2,
    source: 'Expédition lunaire',
    relicValue: 2,
    rarity: 'epic',
  },
  colonialPack: {
    id: 'colonialPack',
    name: 'Pack colonial',
    effect: "+10 champs sur une colonie qui vient d'être fondée",
    duration: 'permanent',
    maxStack: 1,
    source: 'Jalon',
    relicValue: 4,
    rarity: 'epic',
  },
  decryptionKey: {
    id: 'decryptionKey',
    name: 'Clé de déchiffrement',
    effect: 'Composition exacte de la flotte dans le prochain rapport',
    duration: '1 rapport',
    maxStack: 5,
    source: 'Espionnage 8',
    relicValue: 1,
    rarity: 'common',
  },
  continuitySeal: {
    id: 'continuitySeal',
    name: 'Sceau de continuité',
    effect: 'Protège la série pendant un jour manqué',
    duration: '1 jour',
    maxStack: 2,
    source: 'Série jour 14, mensuel',
    relicValue: null,
    rarity: 'epic',
  },
  blueprintFragment: {
    id: 'blueprintFragment',
    name: 'Fragment de blueprint',
    effect: '10 fragments débloquent un blueprint cosmétique',
    duration: 'permanent',
    maxStack: 10,
    source: 'Quotidien, ordres',
    relicValue: 1,
    rarity: 'legendary',
  },
  returnBeacon: {
    id: 'returnBeacon',
    name: 'Balise de retour',
    effect: '+10 % de production pendant 48 h après une absence',
    duration: '48 h',
    maxStack: 1,
    source: 'Retour',
    relicValue: null,
    rarity: 'rare',
  },
} satisfies Record<ItemId, ItemDef>;

export type ItemCatalog = typeof items;
