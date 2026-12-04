import { zeroResources } from '../economy.ts';
import { nextReportId } from '../state.ts';
import type { FleetTarget, MissionReportKind } from './navigation.ts';
import type { MissionOutcome, MissionReport, ResourcesMilli, World } from '../types.ts';

/**
 * Titres et rapports de mission, extraits du god file `flight.ts`.
 * `flight.ts` les ré-exporte pour les imports historiques.
 */
const MISSION_TITLES: Record<MissionReportKind, string> = {
  attack: 'Attaque',
  transport: 'Transport',
  colonize: 'Colonisation',
  espionage: 'Espionnage',
  station: 'Stationnement',
  recycle: 'Recyclage',
  expedition: 'Expédition',
  recall: 'Rappel de flotte',
};

export function missionTitle(mission: MissionReportKind): string {
  return MISSION_TITLES[mission];
}

/** Ajoute un rapport borné (500 derniers). */
export function recordMission(
  world: World,
  input: {
    empireId: number;
    fleetId: number;
    mission: MissionReportKind;
    originPlanetId: number;
    targetCoord: FleetTarget['coord'];
    outcome: MissionOutcome;
    text: string;
    resources?: ResourcesMilli;
    shipsLost?: Partial<Record<string, number>>;
    shipsGained?: Partial<Record<string, number>>;
    espionage?: MissionReport['espionage'];
    items?: MissionReport['items'];
    relics?: MissionReport['relics'];
    delayMultiplier?: MissionReport['delayMultiplier'];
    ambush?: MissionReport['ambush'];
    returnedAt?: MissionReport['returnedAt'];
    shipsReturned?: MissionReport['shipsReturned'];
    lootCredited?: MissionReport['lootCredited'];
    overflowLost?: MissionReport['overflowLost'];
  },
): MissionReport {
  const report: MissionReport = {
    id: nextReportId(world),
    at: world.nowMs,
    empireId: input.empireId,
    fleetId: input.fleetId,
    mission: input.mission,
    originPlanetId: input.originPlanetId,
    targetCoord: { ...input.targetCoord },
    outcome: input.outcome,
    title: MISSION_TITLES[input.mission],
    text: input.text,
    resources: input.resources ?? zeroResources(),
    shipsLost: input.shipsLost ?? {},
    shipsGained: input.shipsGained ?? {},
    returnedAt: input.returnedAt ?? null,
    shipsReturned: input.shipsReturned ?? 0,
    lootCredited: input.lootCredited ?? zeroResources(),
    overflowLost: input.overflowLost ?? zeroResources(),
  };
  if (input.espionage !== undefined) report.espionage = input.espionage;
  world.missionReports.push(report);
  if (world.missionReports.length > 500) world.missionReports.splice(0, 500);
  return report;
}

/**
 * Dernier rapport d'une flotte : c'est celui de sa mission, que le retour
 * complète (`returnedAt`, `shipsReturned`, `lootCredited`).
 */
export function lastReportForFleet(world: World, fleetId: number): MissionReport | undefined {
  for (let index = world.missionReports.length - 1; index >= 0; index -= 1) {
    const report = world.missionReports[index];
    if (report !== undefined && report.fleetId === fleetId) return report;
  }
  return undefined;
}
