import type { Fleet } from '@ogame/sim';
import type { Route } from './components/Shell.tsx';
import { formatDurationPrecise } from './format.ts';
import type { GameView, Previews } from './session/types.ts';

export interface HeaderAlert {
  id: 'energy' | 'storage' | 'raid';
  tone: 'warn' | 'bad';
  text: string;
  route: Route;
  action: string;
}

/**
 * Raids ennemis en approche vers une planète du joueur.
 *
 * Même filtre que le bandeau historique de `Shell` : attaque, sortante, cible
 * possédée par le joueur, triée par impact le plus proche.
 */
export function incomingRaids(view: GameView): Fleet[] {
  const ownIds = new Set(
    view.world.planets.filter((planet) => planet.ownerId === view.playerEmpireId).map((planet) => planet.id),
  );
  return view.world.fleets
    .filter(
      (fleet) =>
        fleet.ownerId !== view.playerEmpireId &&
        fleet.mission === 'attack' &&
        fleet.status === 'outbound' &&
        fleet.targetPlanetId !== null &&
        ownIds.has(fleet.targetPlanetId),
    )
    .sort((a, b) => a.arriveAt - b.arriveAt);
}

/**
 * Source unique des alertes d'entête, dans l'ordre d'affichage du popover :
 * raids, stockage, énergie.
 */
export function buildAlerts(view: GameView, previews: Previews): HeaderAlert[] {
  const alerts: HeaderAlert[] = [];

  for (const fleet of incomingRaids(view)) {
    const empire = view.world.empires[fleet.ownerId]?.name ?? 'Inconnu';
    const target =
      fleet.targetPlanetId === null
        ? undefined
        : view.world.planets.find((planet) => planet.id === fleet.targetPlanetId);
    alerts.push({
      id: 'raid',
      tone: 'bad',
      text: `Attaque de ${empire} vers ${target?.name ?? 'Colonie'} · impact dans ${formatDurationPrecise(
        Math.max(0, fleet.arriveAt - view.world.nowMs),
      )}`,
      route: 'fleet',
      action: 'Flotte',
    });
  }

  if (
    previews.fill.metal >= 0.999 ||
    previews.fill.crystal >= 0.999 ||
    previews.fill.deuterium >= 0.999
  ) {
    alerts.push({
      id: 'storage',
      tone: 'warn',
      text: 'Stockage plein : production perdue (métal/cristal/deutérium)',
      route: 'buildings',
      action: 'Bâtiments',
    });
  }

  if (previews.energy.ratio < 1) {
    const deficit = Math.max(0, previews.energy.consumed - previews.energy.produced);
    alerts.push({
      id: 'energy',
      tone: 'warn',
      text: `Déficit énergétique : −${deficit} E/h`,
      route: 'buildings',
      action: 'Bâtiments',
    });
  }

  return alerts;
}

/** Résumé accessible du badge, ex. « 2 alertes : déficit énergétique, stockage plein ». */
export function alertSummary(alerts: HeaderAlert[]): string {
  const labels = alerts.map((alert) => {
    if (alert.id === 'energy') return 'déficit énergétique';
    if (alert.id === 'storage') return 'stockage plein';
    return 'raid entrant';
  });
  const count = alerts.length;
  return `${count} alerte${count > 1 ? 's' : ''} : ${labels.join(', ')}`;
}
