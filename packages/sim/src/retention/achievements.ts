import type { RetentionState, World } from '../types.ts';
import { retentionOf } from './core.ts';

/**
 * Métriques et 50 succès data-driven. Extrait de `retention.ts`.
 */

/** Jours protégés par la série courante, sans bonus de production permanent. */
export function achievementMetrics(world: World, state: RetentionState | null): Record<string, number> {
  const human = world.humanEmpireId;
  let buildings = 0;
  let research = 0;
  let ships = 0;
  let planets = 0;
  let moons = 0;
  let fields = 0;
  if (human !== null) {
    for (const planet of world.planets) {
      if (planet.ownerId !== human) continue;
      if (planet.isMoon) moons += 1;
      else planets += 1;
      fields += planet.fields;
      for (const level of Object.values(planet.buildings)) buildings += level;
      for (const count of Object.values(planet.ships)) ships += count;
    }
    const empire = world.empires[human];
    if (empire !== undefined) {
      for (const level of Object.values(empire.research)) research += level;
    }
  }
  const empire = human === null ? undefined : world.empires[human];
  return {
    buildings,
    research,
    ships,
    planets,
    moons,
    fields,
    shipsBuilt: empire?.stats.shipsBuilt ?? 0,
    shipsLost: empire?.stats.shipsLost ?? 0,
    attacksWon: empire?.stats.attacksWon ?? 0,
    attacksLaunched: empire?.stats.attacksLaunched ?? 0,
    defensesBuilt: empire?.stats.defensesBuilt ?? 0,
    colonies: empire?.stats.coloniesFounded ?? 0,
    looted: empire?.stats.resourcesLooted ?? 0,
    peakPower: empire?.stats.peakPower ?? 0,
    streak: state?.streak ?? 0,
    bestStreak: state?.bestStreak ?? 0,
    claims: state?.totalClaims ?? 0,
    relics: state?.relics ?? 0,
    blueprints: state?.blueprints.length ?? 0,
    items: state === null ? 0 : Object.values(state.items).reduce((total, count) => total + (count ?? 0), 0),
    seals: state?.seals ?? 0,
    combats: world.stats.combats,
    wars: world.stats.warsDeclared,
    peaces: world.stats.peacesSigned,
    debris: world.stats.debrisMetal + world.stats.debrisCrystal,
    achievements: state?.achievements.length ?? 0,
  };
}

export interface AchievementDef {
  id: string;
  label: string;
  description: string;
  metric: string;
  threshold: number;
}

/** 50 objectifs data-driven (D85). Chacun a son test de déverrouillage. */
export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first-building', label: 'Premier chantier', description: 'Atteindre 10 niveaux de bâtiment.', metric: 'buildings', threshold: 10 },
  { id: 'builder-50', label: 'Bâtisseur', description: 'Atteindre 50 niveaux de bâtiment.', metric: 'buildings', threshold: 50 },
  { id: 'builder-100', label: 'Architecte', description: 'Atteindre 100 niveaux de bâtiment.', metric: 'buildings', threshold: 100 },
  { id: 'builder-200', label: 'Urbaniste', description: 'Atteindre 200 niveaux de bâtiment.', metric: 'buildings', threshold: 200 },
  { id: 'builder-400', label: 'Civilisation', description: 'Atteindre 400 niveaux de bâtiment.', metric: 'buildings', threshold: 400 },
  { id: 'research-5', label: 'Curieux', description: 'Atteindre 5 niveaux de recherche.', metric: 'research', threshold: 5 },
  { id: 'research-20', label: 'Savant', description: 'Atteindre 20 niveaux de recherche.', metric: 'research', threshold: 20 },
  { id: 'research-50', label: 'Théoricien', description: 'Atteindre 50 niveaux de recherche.', metric: 'research', threshold: 50 },
  { id: 'research-100', label: 'Omniscient', description: 'Atteindre 100 niveaux de recherche.', metric: 'research', threshold: 100 },
  { id: 'research-200', label: 'Transcendant', description: 'Atteindre 200 niveaux de recherche.', metric: 'research', threshold: 200 },
  { id: 'ships-1', label: 'Premier vaisseau', description: 'Posséder un vaisseau.', metric: 'ships', threshold: 1 },
  { id: 'ships-10', label: 'Escadrille', description: 'Posséder 10 vaisseaux.', metric: 'ships', threshold: 10 },
  { id: 'ships-100', label: 'Flotte', description: 'Posséder 100 vaisseaux.', metric: 'ships', threshold: 100 },
  { id: 'ships-1000', label: 'Armada', description: 'Posséder 1 000 vaisseaux.', metric: 'ships', threshold: 1_000 },
  { id: 'ships-10000', label: 'Invasion', description: 'Posséder 10 000 vaisseaux.', metric: 'ships', threshold: 10_000 },
  { id: 'built-10', label: 'Chantier actif', description: 'Construire 10 vaisseaux.', metric: 'shipsBuilt', threshold: 10 },
  { id: 'built-100', label: 'Production de série', description: 'Construire 100 vaisseaux.', metric: 'shipsBuilt', threshold: 100 },
  { id: 'built-1000', label: 'Arsenal', description: 'Construire 1 000 vaisseaux.', metric: 'shipsBuilt', threshold: 1_000 },
  { id: 'lost-10', label: 'Leçon de guerre', description: 'Perdre 10 vaisseaux.', metric: 'shipsLost', threshold: 10 },
  { id: 'lost-100', label: 'Vétéran', description: 'Perdre 100 vaisseaux.', metric: 'shipsLost', threshold: 100 },
  { id: 'attack-1', label: 'Premier sang', description: 'Gagner un combat.', metric: 'attacksWon', threshold: 1 },
  { id: 'attack-10', label: 'Razziateur', description: 'Gagner 10 combats.', metric: 'attacksWon', threshold: 10 },
  { id: 'attack-50', label: 'Fléau', description: 'Gagner 50 combats.', metric: 'attacksWon', threshold: 50 },
  { id: 'attack-200', label: 'Conquérant', description: 'Gagner 200 combats.', metric: 'attacksWon', threshold: 200 },
  { id: 'launch-1', label: 'Départ', description: 'Lancer une attaque.', metric: 'attacksLaunched', threshold: 1 },
  { id: 'launch-50', label: 'Stratège', description: 'Lancer 50 attaques.', metric: 'attacksLaunched', threshold: 50 },
  { id: 'defense-10', label: 'Rempart', description: 'Construire 10 défenses.', metric: 'defensesBuilt', threshold: 10 },
  { id: 'defense-100', label: 'Forteresse', description: 'Construire 100 défenses.', metric: 'defensesBuilt', threshold: 100 },
  { id: 'colony-1', label: 'Colon', description: 'Fonder une colonie.', metric: 'colonies', threshold: 1 },
  { id: 'colony-3', label: 'Empire', description: 'Fonder 3 colonies.', metric: 'colonies', threshold: 3 },
  { id: 'colony-6', label: 'Hégémonie', description: 'Fonder 6 colonies.', metric: 'colonies', threshold: 6 },
  { id: 'planets-2', label: 'Deux mondes', description: 'Contrôler 2 planètes.', metric: 'planets', threshold: 2 },
  { id: 'planets-5', label: 'Cinq mondes', description: 'Contrôler 5 planètes.', metric: 'planets', threshold: 5 },
  { id: 'moon-1', label: 'Satellite', description: 'Posséder une lune.', metric: 'moons', threshold: 1 },
  { id: 'moon-3', label: 'Archipel lunaire', description: 'Posséder 3 lunes.', metric: 'moons', threshold: 3 },
  { id: 'loot-1000', label: 'Butin', description: 'Razzier 1 000 ressources.', metric: 'looted', threshold: 1_000 },
  { id: 'loot-100000', label: 'Pillage', description: 'Razzier 100 000 ressources.', metric: 'looted', threshold: 100_000 },
  { id: 'loot-1000000', label: 'Saignée', description: 'Razzier 1 000 000 ressources.', metric: 'looted', threshold: 1_000_000 },
  { id: 'power-10000', label: 'Puissance', description: 'Atteindre 10 000 de puissance.', metric: 'peakPower', threshold: 10_000 },
  { id: 'power-100000', label: 'Superpuissance', description: 'Atteindre 100 000 de puissance.', metric: 'peakPower', threshold: 100_000 },
  { id: 'streak-1', label: 'Présent', description: 'Réclamer le cadeau une fois.', metric: 'claims', threshold: 1 },
  { id: 'streak-3', label: 'Habitué', description: 'Atteindre une série de 3 jours.', metric: 'streak', threshold: 3 },
  { id: 'streak-7', label: 'Semaine parfaite', description: 'Atteindre une série de 7 jours.', metric: 'streak', threshold: 7 },
  { id: 'streak-14', label: 'Quinzaine', description: 'Atteindre une série de 14 jours.', metric: 'streak', threshold: 14 },
  { id: 'streak-30', label: 'Mois complet', description: 'Atteindre une série de 30 jours.', metric: 'streak', threshold: 30 },
  { id: 'best-7', label: 'Régularité', description: 'Meilleure série de 7 jours.', metric: 'bestStreak', threshold: 7 },
  { id: 'best-30', label: 'Constance', description: 'Meilleure série de 30 jours.', metric: 'bestStreak', threshold: 30 },
  { id: 'relic-1', label: 'Collectionneur', description: 'Posséder une relique.', metric: 'relics', threshold: 1 },
  { id: 'relic-10', label: 'Musée', description: 'Posséder 10 reliques.', metric: 'relics', threshold: 10 },
  { id: 'blueprint-1', label: 'Plan bleu', description: 'Débloquer un blueprint.', metric: 'blueprints', threshold: 1 },
  { id: 'combats-10', label: 'Champ de bataille', description: 'Voir 10 combats dans le monde.', metric: 'combats', threshold: 10 },
  { id: 'wars-1', label: 'Première guerre', description: 'Voir une guerre déclarée.', metric: 'wars', threshold: 1 },
  { id: 'peaces-1', label: 'Pacificateur', description: 'Voir une paix signée.', metric: 'peaces', threshold: 1 },
  { id: 'debris-100000', label: 'Cimetière orbital', description: 'Produire 100 000 débris.', metric: 'debris', threshold: 100_000 },
  { id: 'achievements-10', label: 'Collection vivante', description: 'Débloquer 10 succès.', metric: 'achievements', threshold: 10 },
];

/** Vrai si les métriques satisfont le seuil de l'objectif. */
export function achievementMet(def: AchievementDef, metrics: Record<string, number>): boolean {
  return (metrics[def.metric] ?? 0) >= def.threshold;
}

/** Recalcule les succès atteints. Aucun n'est retiré. */
export function refreshAchievements(world: World): string[] {
  const state = retentionOf(world);
  if (state === null) return [];
  const metrics = achievementMetrics(world, state);
  const unlocked: string[] = [];
  for (const def of ACHIEVEMENTS) {
    if (state.achievements.includes(def.id)) continue;
    if (achievementMet(def, metrics)) {
      state.achievements.push(def.id);
      unlocked.push(def.id);
    }
  }
  return unlocked;
}
