import type { BuildingId, DefenseId, ItemId, ResearchId, ShipId, UnitId } from './ids.ts';

/**
 * Facteur de coût sous forme rationnelle exacte : les formules calculent
 * `base × num^(L−1) / den^(L−1)` en BigInt, jamais avec Math.pow.
 */
export type Rational = readonly [num: number, den: number];

/** Coût en unités entières (pas en milli-unités). */
export interface Cost {
  readonly metal: number;
  readonly crystal: number;
  readonly deuterium: number;
}

export type Requirement =
  | { readonly kind: 'building'; readonly id: BuildingId; readonly level: number }
  | { readonly kind: 'research'; readonly id: ResearchId; readonly level: number }
  | { readonly kind: 'moon' };

export type ResourceKey = 'metal' | 'crystal' | 'deuterium';

/** Production d'une mine : base × niveau × 1,1^niveau (× facteur température). */
export interface ProductionRule {
  readonly resource: ResourceKey;
  readonly base: number;
  /** true pour le deutérium : multiplié par (1,44 − 0,004 × Tmax). */
  readonly tempFactor: boolean;
}

export interface EnergyUseRule {
  readonly base: number;
  readonly tempFactor: boolean;
}

export type EnergyProductionRule =
  | { readonly kind: 'solar'; readonly base: number }
  | { readonly kind: 'fusion'; readonly base: number };

export interface BuildingDef {
  readonly id: BuildingId;
  readonly name: string;
  readonly cost: Cost;
  readonly factor: Rational;
  readonly prerequisites: readonly Requirement[];
  /** Champs occupés par niveau (1, ou 0 pour les bâtiments Lifeform, hors périmètre). */
  readonly fields: number;
  readonly production?: ProductionRule;
  readonly energyUse?: EnergyUseRule;
  readonly energyProduction?: EnergyProductionRule;
  /** Consommation de deutérium par heure (réacteur à fusion). */
  readonly deuteriumUse?: EnergyUseRule;
  /** true = bâtiment de stockage : sa capacité suit la table du catalogue. */
  readonly storage?: boolean;
  readonly effect: string;
}

export interface ResearchDef {
  readonly id: ResearchId;
  readonly name: string;
  readonly cost: Cost;
  readonly factor: Rational;
  /** Niveau de laboratoire requis. */
  readonly laboratory: number;
  readonly prerequisites: readonly Requirement[];
  /** Arrondi du coût au multiple le plus proche (astrophysique : 100). */
  readonly roundCostTo?: number;
  readonly effect: string;
}

export type DriveKind = 'combustion' | 'impulse' | 'hyperspace';

export interface DriveUpgrade {
  readonly drive: DriveKind;
  /** Niveau de recherche à partir duquel la variante s'applique. */
  readonly minLevel: number;
  readonly speed: number;
  /** Carburant par unité de distance, si la variante le change. */
  readonly fuel?: number;
}

export interface ShipDef {
  readonly id: ShipId;
  readonly name: string;
  readonly role: string;
  readonly kind: 'civil' | 'combat';
  readonly cost: Cost;
  readonly structure: number;
  /** Bouclier de base, peut être fractionnaire (sonde : 0,01). */
  readonly shield: number;
  /** Attaque de base, peut être fractionnaire (sonde : 0,01). */
  readonly attack: number;
  readonly cargo: number;
  readonly speed: number;
  readonly fuel: number;
  readonly drive: DriveKind;
  /** Niveau de chantier requis (colonne « Chantier » de DATA-ITEMS). */
  readonly shipyard: number;
  readonly prerequisites: readonly Requirement[];
  readonly rapidFire: Partial<Record<UnitId, number>>;
  readonly upgrades?: readonly DriveUpgrade[];
  /** Énergie consommée par unité (crawler : 50). */
  readonly energyUse?: number;
  /** Énergie produite par unité (satellite solaire). */
  readonly energyProduction?: { readonly kind: 'satellite' };
  /** Bonus de production par unité (crawler : 0,0002 = +0,02 %). */
  readonly productionBonusPerUnit?: number;
  /** Temps de construction de base avant diviseurs chantier/nanite (ms), si différent de la formule structure. */
  readonly baseTimeMs?: number;
}

export interface DefenseDef {
  readonly id: DefenseId;
  readonly name: string;
  readonly role: string;
  readonly cost: Cost;
  readonly structure: number;
  readonly shield: number;
  readonly attack: number;
  readonly shipyard: number;
  readonly prerequisites: readonly Requirement[];
  readonly rapidFire?: Partial<Record<UnitId, number>>;
  /** Plafond de possession par planète (dômes : 1, Sentinelle orbitale : 3). */
  readonly maxPerPlanet?: number;
}

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface ItemDef {
  readonly id: ItemId;
  readonly name: string;
  readonly effect: string;
  readonly duration: string;
  readonly maxStack: number;
  readonly source: string;
  /** Valeur en reliques lors de la conversion d'un doublon ; null si non convertible. */
  readonly relicValue: number | null;
  readonly rarity: Rarity;
}

export interface Catalog {
  /** Version du ruleset, pour les sauvegardes et la reproductibilité. */
  readonly version: string;
  readonly buildings: Readonly<Record<BuildingId, BuildingDef>>;
  readonly research: Readonly<Record<ResearchId, ResearchDef>>;
  readonly ships: Readonly<Record<ShipId, ShipDef>>;
  readonly defenses: Readonly<Record<DefenseId, DefenseDef>>;
  readonly items: Readonly<Record<ItemId, ItemDef>>;
  /** Capacité de stockage par niveau, index = niveau (0 à 40). */
  readonly storageCapacity: readonly number[];
  /** Champs min/max par position ; index 1 à 15, index 0 inutilisé. */
  readonly planetFieldsByPosition: readonly { readonly min: number; readonly max: number }[];
  /** Températures min/max par position ; index 1 à 15, index 0 inutilisé. */
  readonly planetTempByPosition: readonly { readonly min: number; readonly max: number }[];
  /**
   * Production de base par heure et par planète, même sans mine
   * (MECANIQUES §2.1). Non affectée par le manque d'énergie.
   */
  readonly baseProductionPerHour: {
    readonly metal: number;
    readonly crystal: number;
    readonly deuterium: number;
  };
}
