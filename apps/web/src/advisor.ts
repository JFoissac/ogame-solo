import type { GameView, Previews } from './session/types.ts';
import type { PlayerCommand } from '@ogame/sim';
import type { Route } from './components/Shell.tsx';

export interface Advice {
  title: string;
  text: string;
  route: Route;
  action: string;
  tone: 'normal' | 'warn';
  /** Action exécutable directement depuis le bandeau (sinon simple navigation). */
  command?: PlayerCommand;
}

/**
 * Conseiller déterministe et sans invention de règle : il ne fait que lire
 * l'état et les aperçus déjà calculés par le moteur.
 */
export function recommendedAction(view: GameView, previews: Previews): Advice {
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const empire = view.world.empires[view.playerEmpireId];
  if (planet === undefined || empire === undefined) {
    return {
      title: 'Choisir une planète',
      text: 'Sélectionnez une planète pour voir vos options.',
      route: 'empire',
      action: 'Voir mes planètes',
      tone: 'normal',
    };
  }
  if (planet.buildingQueue.length > 0) {
    return {
      title: 'Construction en cours',
      text: 'Votre file travaille. Pendant ce temps, vous pouvez lancer une recherche.',
      route: 'research',
      action: 'Voir la recherche',
      tone: 'normal',
    };
  }
  if (previews.energy.ratio < 0.999) {
    return {
      title: 'Manque d’énergie',
      text: 'Vos mines produisent moins que possible. Une centrale solaire rétablit le rendement.',
      route: 'buildings',
      action: 'Construire une centrale',
      tone: 'warn',
      command: { type: 'enqueueBuilding', planetId: planet.id, buildingId: 'solarPlant' },
    };
  }
  const metalMine = previews.buildings.find((option) => option.id === 'metalMine');
  const energySpare = previews.energy.produced - previews.energy.consumed;
  if (
    metalMine !== undefined &&
    metalMine.blockers.length === 0 &&
    (metalMine.gain?.energyDelta ?? 0) > energySpare
  ) {
    return {
      title: 'Augmenter l’énergie',
      text: 'La mine suivante coûterait plus d’énergie que le solde actuel : la centrale solaire passe avant.',
      route: 'buildings',
      action: 'Construire une centrale',
      tone: 'warn',
      command: { type: 'enqueueBuilding', planetId: planet.id, buildingId: 'solarPlant' },
    };
  }
  if (metalMine !== undefined && metalMine.blockers.length === 0) {
    return {
      title: 'Produire plus de métal',
      text: 'La mine de métal est la base de tout : bâtiments, vaisseaux et défenses.',
      route: 'buildings',
      action: 'Moderniser la mine',
      tone: 'normal',
      command: { type: 'enqueueBuilding', planetId: planet.id, buildingId: 'metalMine' },
    };
  }
  if (planet.buildings.shipyard === 0) {
    return {
      title: 'Débloquer les vaisseaux',
      text: 'Le chantier spatial construit les vaisseaux et les défenses.',
      route: 'buildings',
      action: 'Construire le chantier',
      tone: 'normal',
      command: { type: 'enqueueBuilding', planetId: planet.id, buildingId: 'shipyard' },
    };
  }
  if (empire.researchOrder === null) {
    return {
      title: 'Lancer une recherche',
      text: 'Les technologies débloquent de meilleurs bâtiments, vaisseaux et missions.',
      route: 'research',
      action: 'Choisir une recherche',
      tone: 'normal',
    };
  }
  const ships = Object.values(planet.ships).reduce((total, count) => total + count, 0);
  if (ships === 0) {
    return {
      title: 'Construire un vaisseau',
      text: 'Un transporteur suffit pour commencer à déplacer des ressources.',
      route: 'shipyard',
      action: 'Ouvrir le chantier',
      tone: 'normal',
    };
  }
  if (!view.world.fleets.some((fleet) => fleet.ownerId === view.playerEmpireId)) {
    return {
      title: 'Envoyer une première mission',
      text: 'Transportez des ressources ou explorez une cible depuis l’écran Flotte.',
      route: 'fleet',
      action: 'Composer une flotte',
      tone: 'normal',
    };
  }
  return {
    title: 'Prendre des nouvelles',
    text: 'Vos flottes et vos voisins ont peut-être produit des rapports.',
    route: 'reports',
    action: 'Lire les rapports',
    tone: 'normal',
  };
}
