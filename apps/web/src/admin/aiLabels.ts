import { catalog } from '@ogame/data';

const PERSONALITY_LABELS: Record<string, string> = {
  miner: 'Mineur',
  raider: 'Pilleur',
  explorer: 'Explorateur',
  builder: 'Bâtisseur',
  opportunist: 'Opportuniste',
  warlord: 'Seigneur de guerre',
};

const POSTURE_LABELS: Record<string, string> = {
  consolidate: 'Consolidation',
  expand: 'Expansion',
  economy: 'Économie',
  military: 'Militaire',
  research: 'Recherche',
  defend: 'Défense',
  attack: 'Attaque',
  raid: 'Raid',
  aggressive: 'Agressif',
  passive: 'Passif',
  balanced: 'Équilibré',
};

const PLAN_LABELS: Record<string, string> = {
  consolidate: 'Consolidation',
  expand: 'Expansion',
  economy: 'Économie',
  military: 'Militaire',
  research: 'Recherche',
  defend: 'Défense',
  attack: 'Attaque',
  fields: 'Terrains',
  energy: 'Énergie',
};

const MEMORY_LABELS: Record<string, string> = {
  attacked: 'Attaque lancée',
  attackedBy: 'Attaqué par',
  raided: 'Pillé',
  raidWon: 'Raid remporté',
  raidLost: 'Raid subi',
  war: 'Guerre déclarée',
  peace: 'Paix signée',
  betrayal: 'Trahison',
  scouted: 'Espionné',
  allied: 'Alliance',
};

const LLM_KIND_LABELS: Record<string, string> = {
  strategy: 'Stratégie',
  world_news: 'Chronique galactique',
  diplomacy_message: 'Message diplomatique',
  world_event_text: 'Texte d’événement',
};

export interface TranslatedLabel {
  label: string;
  raw: string;
}

/** Traduit une personnalité IA en français en conservant l'identifiant brut. */
export function personalityLabel(personality: string | null): TranslatedLabel | null {
  if (personality === null || personality === '') return null;
  return {
    label: PERSONALITY_LABELS[personality] ?? personality,
    raw: personality,
  };
}

/** Traduit une posture IA en français. */
export function postureLabel(posture: string): TranslatedLabel {
  return {
    label: POSTURE_LABELS[posture] ?? posture,
    raw: posture,
  };
}

/** Traduit un objectif de plan IA ou une directive LLM en français. */
export function planGoalLabel(goal: string): TranslatedLabel {
  return {
    label: PLAN_LABELS[goal] ?? goal,
    raw: goal,
  };
}

/** Traduit un identifiant de recherche via le catalogue `@ogame/data`. */
export function researchLabel(researchId: string): TranslatedLabel {
  if (Object.hasOwn(catalog.research, researchId)) {
    const entry = (catalog.research as Record<string, { name?: string }>)[researchId];
    if (entry !== undefined && typeof entry.name === 'string') {
      return { label: entry.name, raw: researchId };
    }
  }
  return { label: researchId, raw: researchId };
}

/** Traduit un type de souvenir IA en français. */
export function memoryKindLabel(kind: string): TranslatedLabel {
  return {
    label: MEMORY_LABELS[kind] ?? kind,
    raw: kind,
  };
}

/** Traduit un type de tâche ou de message LLM en français. */
export function llmKindLabel(kind: string): TranslatedLabel {
  return {
    label: LLM_KIND_LABELS[kind] ?? kind,
    raw: kind,
  };
}
