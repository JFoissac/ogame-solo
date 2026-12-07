import { useEffect, useState, type JSX } from 'react';
import { catalog, SHIP_IDS, type ShipId } from '@ogame/data';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import { useToast } from '../components/Toast.tsx';
import { EmptyState, Modal, Panel, ProgressBar, ScreenHead } from '../components/ui.tsx';
import type { Route } from '../components/Shell.tsx';
import { formatDuration, formatResource } from '../format.ts';
import { missionLabel, unitName } from '../labels.ts';
import { Illustration } from '../components/Illustration.tsx';
import { GlossaryTerm } from '../components/Glossary.tsx';
import { missionIllustration } from '../illustration.ts';
import { FleetMovements } from '../components/FleetMovements.tsx';
import {
  clearFleetDraft,
  deleteFleetTemplate,
  loadFleetDraft,
  loadFleetTemplates,
  saveFleetDraft,
  saveFleetTemplate,
  TEMPLATE_SLOTS,
  type SavedFleetTemplate,
} from '../session/fleetDraft.ts';
import {
  loadTutorial,
  nextStepIndex,
  TUTORIAL_STEPS,
  tutorialDisabledByQuery,
} from '../tutorial.ts';
import type { Mission } from '@ogame/sim';
import type { GameView } from '../session/types.ts';

type MissionChoice = Exclude<Mission, never>;

/** Les satellites solaires et crawlers ont une vitesse nulle : ils restent au sol. */
const MOBILE_SHIP_IDS = SHIP_IDS.filter((id) => catalog.ships[id].speed > 0);

/** L'étape 9 du tutoriel demande explicitement un Transport. */
function tutorialWantsTransport(view: GameView): boolean {
  if (tutorialDisabledByQuery()) return false;
  const progress = loadTutorial(view.world.seed, view.playerEmpireId);
  if (progress.done || progress.skipped) return false;
  const index =
    progress.replay === true ? progress.step : nextStepIndex(progress, view);
  return TUTORIAL_STEPS[index]?.id === 'mission';
}

const MISSIONS: { id: MissionChoice; label: string; help: string }[] = [
  { id: 'transport', label: 'Transport', help: 'Livrer des ressources à une planète.' },
  { id: 'attack', label: 'Attaque', help: 'Combattre une planète ennemie et piller.' },
  { id: 'espionage', label: 'Espionnage', help: 'Observer une planète avec une sonde.' },
  { id: 'station', label: 'Stationnement', help: 'Laisser la flotte en orbite d’une planète alliée ou de la sienne.' },
  { id: 'colonize', label: 'Colonisation', help: 'Fonder une colonie sur une position libre.' },
  { id: 'recycle', label: 'Recyclage', help: 'Récupérer un champ de débris avec un recycleur.' },
  { id: 'expedition', label: 'Expédition', help: 'Explorer la position 16 d’un système.' },
];

const PLANET_MISSIONS: MissionChoice[] = ['transport', 'attack', 'espionage', 'station'];
const ALL_MISSIONS: MissionChoice[] = [
  'transport',
  'attack',
  'espionage',
  'station',
  'colonize',
  'recycle',
  'expedition',
];

interface FleetPreset {
  id: string;
  label: string;
  mission: MissionChoice;
  ships: Partial<Record<ShipId, number>>;
}

/** Modèles rapides : uniquement des compositions, jamais une règle de jeu. */
const FLEET_PRESETS: readonly FleetPreset[] = [
  { id: 'probe', label: 'Sonde éclair', mission: 'espionage', ships: { espionageProbe: 1 } },
  {
    id: 'raid',
    label: 'Raid léger',
    mission: 'attack',
    ships: { lightFighter: 10, smallCargo: 2 },
  },
  {
    id: 'transport',
    label: 'Transport max',
    mission: 'transport',
    ships: { smallCargo: 999, largeCargo: 999 },
  },
  {
    id: 'expedition',
    label: 'Expédition standard',
    mission: 'expedition',
    ships: { pathfinder: 1, smallCargo: 2, espionageProbe: 1 },
  },
  { id: 'recycle', label: 'Recyclage', mission: 'recycle', ships: { recycler: 1 } },
];

const MISSION_GUIDE: Record<MissionChoice, { target: string; ships: string; tip: string }> = {
  transport: {
    target: 'Une de vos planètes ou alliée.',
    ships: 'Cargos (petit/grand) + ressources dans la soute.',
    tip: 'Remplis la soute dans le panneau 3 ; le carburant est déduit au départ.',
  },
  attack: {
    target: 'Une planète ennemie.',
    ships: 'Chasseurs, croiseurs, cuirassés + cargos pour ramener le butin.',
    tip: 'Espionne d’abord : défenses et flotte au sol changent le résultat.',
  },
  espionage: {
    target: 'Une planète ennemie.',
    ships: 'Une ou plusieurs sondes d’espionnage.',
    tip: 'Aucun combat : la sonde rapporte un rapport de renseignement.',
  },
  station: {
    target: 'Votre planète ou une planète alliée.',
    ships: 'La flotte à laisser sur place, avec des cargos si besoin.',
    tip: 'La flotte reste en orbite et peut être rappelée.',
  },
  colonize: {
    target: 'Une position libre de 1 à 15.',
    ships: 'Un vaisseau de colonisation + des cargos.',
    tip: 'Astrophysique 1 pour les positions 4-12, astrophysique 8 pour 1 et 15.',
  },
  recycle: {
    target: 'Un champ de débris.',
    ships: 'Un ou plusieurs recycleurs.',
    tip: 'Récupère le métal et le cristal ; aucun combat.',
  },
  expedition: {
    target: 'La position 16 d’un système.',
    ships: 'Une flotte polyvalente + des cargos.',
    tip: 'Résultat aléatoire : ressources, vaisseaux ou rien ; trajet plus long.',
  },
};

function hashTarget(): number | null {
  const query = window.location.hash.split('?')[1] ?? '';
  const value = new URLSearchParams(query).get('target');
  if (value === null) return null;
  const id = Number(value);
  return Number.isInteger(id) ? id : null;
}

function hashMission(): MissionChoice | null {
  const query = window.location.hash.split('?')[1] ?? '';
  const value = new URLSearchParams(query).get('mission');
  if (value !== null && ALL_MISSIONS.includes(value as MissionChoice)) {
    return value as MissionChoice;
  }
  return null;
}

function hashCoords(): { galaxy: number; system: number; position: number } {
  const query = window.location.hash.split('?')[1] ?? '';
  const params = new URLSearchParams(query);
  const sys = Number(params.get('system'));
  const pos = Number(params.get('position'));
  return {
    galaxy: 1,
    system: Number.isInteger(sys) && sys >= 1 && sys <= 250 ? sys : 1,
    position: Number.isInteger(pos) && pos >= 1 && pos <= 16 ? pos : 4,
  };
}

function debrisKey(field: { galaxy: number; system: number; position: number }): string {
  return `${field.galaxy}:${field.system}:${field.position}`;
}

export function Fleet({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const seed = view.world.seed;
  const empireId = view.playerEmpireId;
  const [draft] = useState(() => loadFleetDraft(seed, empireId));
  // Si une mission est passée dans le hash (?mission=...), elle prime ; le
  // brouillon conserve ensuite la composition quand on passe par la Galaxie.
  const [mission, setMission] = useState<MissionChoice>(
    () =>
      hashMission() ?? draft?.mission ?? (tutorialWantsTransport(view) ? 'transport' : 'attack'),
  );
  const [targetId, setTargetId] = useState<number | null>(
    () => hashTarget() ?? draft?.targetId ?? null,
  );
  const [coords, setCoords] = useState(draft?.coords ?? hashCoords);
  const [debrisTarget, setDebrisTarget] = useState<string>(draft?.debrisTarget ?? '');
  const [ships, setShips] = useState<Partial<Record<ShipId, number>>>(draft?.ships ?? {});
  const [speed, setSpeed] = useState(draft?.speed ?? 100);
  const [cargoUnits, setCargoUnits] = useState(
    draft?.cargoUnits ?? { metal: 0, crystal: 0, deuterium: 0 },
  );
  const [templates, setTemplates] = useState(() => loadFleetTemplates(seed, empireId));
  const [templateSlot, setTemplateSlot] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    saveFleetDraft(seed, empireId, {
      mission,
      targetId,
      coords,
      debrisTarget,
      ships,
      speed,
      cargoUnits,
    });
  }, [cargoUnits, coords, debrisTarget, empireId, mission, seed, ships, speed, targetId]);

  // Une modale de flotte passe devant le tutoriel : on le masque tant qu'elle
  // est ouverte, sinon sa carte recouvre le bas de la popup.
  useEffect(() => {
    if (!confirmOpen && !helpOpen) return;
    window.dispatchEvent(new CustomEvent('hs:overlay', { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent('hs:overlay', { detail: false }));
    };
  }, [confirmOpen, helpOpen]);

  if (planet === undefined) return <EmptyState title="Planète absente" />;
  const empire = view.world.empires[view.playerEmpireId];
  if (empire === undefined) return <EmptyState title="Empire absent" />;

  const ownPlanets = view.world.planets.filter((item) => item.ownerId === view.playerEmpireId);
  const debrisFields = view.world.debrisFields.filter((field) => field.metal + field.crystal > 0);
  const selectedDebris =
    debrisFields.find((field) => debrisKey(field) === debrisTarget) ?? debrisFields[0];
  const alliedPlanets = view.world.planets.filter(
    (item) =>
      item.ownerId === view.playerEmpireId ||
      empire.relations[String(item.ownerId)]?.state === 'alliance',
  );
  const targetCandidates =
    mission === 'transport'
      ? view.world.planets.filter((item) => item.id !== planet.id)
      : mission === 'station'
        ? alliedPlanets
        : mission === 'attack' || mission === 'espionage'
          ? view.world.planets.filter((item) => item.ownerId !== view.playerEmpireId)
          : [];
  const target = targetId === null ? undefined : view.world.planets.find((item) => item.id === targetId);
  const targetPlanetAtDebris =
    selectedDebris === undefined
      ? undefined
      : view.world.planets.find(
          (item) =>
            item.coord.galaxy === selectedDebris.galaxy &&
            item.coord.system === selectedDebris.system &&
            item.coord.position === selectedDebris.position,
        );
  const targetCoord =
    mission === 'colonize'
      ? coords
      : mission === 'expedition'
        ? { galaxy: 1, system: coords.system, position: 16 }
        : mission === 'recycle'
          ? selectedDebris === undefined
            ? null
            : {
                galaxy: selectedDebris.galaxy,
                system: selectedDebris.system,
                position: selectedDebris.position,
              }
          : target?.coord ?? null;
  const targetPlanetId =
    mission === 'recycle'
      ? targetPlanetAtDebris?.id ?? null
      : mission === 'colonize' || mission === 'expedition'
        ? null
        : target?.id ?? null;

  const selectedShips: Partial<Record<ShipId, number>> = {};
  for (const id of MOBILE_SHIP_IDS) {
    const count = ships[id] ?? 0;
    if (count > 0) selectedShips[id] = count;
  }

  const cargo = {
    metal: Math.max(0, Math.floor(cargoUnits.metal)) * 1000,
    crystal: Math.max(0, Math.floor(cargoUnits.crystal)) * 1000,
    deuterium: Math.max(0, Math.floor(cargoUnits.deuterium)) * 1000,
  };

  const preview =
    Object.keys(selectedShips).length > 0 && targetCoord !== null
      ? session.previewFlight({
          originPlanetId: planet.id,
          target: { planetId: targetPlanetId, coord: targetCoord },
          ships: selectedShips,
          mission,
          cargo: mission === 'transport' ? cargo : { metal: 0, crystal: 0, deuterium: 0 },
          speedPercent: speed,
        })
      : {
          error:
            mission === 'recycle' && debrisFields.length === 0
              ? 'Aucun champ de débris connu pour le moment.'
              : targetCoord === null
                ? 'Choisissez une cible.'
                : 'Choisissez des vaisseaux.',
        };

  const cargoTotalMilli = cargo.metal + cargo.crystal + cargo.deuterium;
  const cargoCapacityMilli = 'error' in preview ? 0 : preview.cargoCapacityMilli;
  const cargoFill = cargoCapacityMilli > 0 ? Math.min(1, cargoTotalMilli / cargoCapacityMilli) : 0;
  const maxCargo = (key: 'metal' | 'crystal' | 'deuterium'): void => {
    const capacity = cargoCapacityMilli;
    if (capacity <= 0) return;
    const usedByOthers = cargoTotalMilli - cargo[key];
    const free = Math.max(0, capacity - usedByOthers);
    const next = Math.min(planet.resources[key], cargo[key] + free);
    setCargoUnits((current) => ({ ...current, [key]: Math.floor(next / 1000) }));
  };

  const launch = async (): Promise<void> => {
    if (targetCoord === null) {
      notify('Choisissez une cible pour cette mission.', 'error');
      return;
    }
    if (mission !== 'expedition' && mission !== 'recycle' && target === undefined) {
      notify('Choisissez une planète cible.', 'error');
      return;
    }
    const ok = await runCommand(
      session,
      {
        type: 'launchFleet',
        planetId: planet.id,
        mission,
        target: { planetId: targetPlanetId, coord: targetCoord },
        ships: selectedShips,
        cargo: mission === 'transport' ? cargo : { metal: 0, crystal: 0, deuterium: 0 },
        speedPercent: speed,
      },
      notify,
    );
    if (ok) {
      soundEngine().play('fleetDepart');
      clearFleetDraft(seed, empireId);
      setShips({});
      setCargoUnits({ metal: 0, crystal: 0, deuterium: 0 });
    }
  };

  const outgoing = view.world.fleets.filter((fleet) => fleet.ownerId === view.playerEmpireId);
  const otherPlanetsWithShips = ownPlanets.filter(
    (item) =>
      item.id !== planet.id && MOBILE_SHIP_IDS.some((id) => item.ships[id] > 0),
  );
  const hasShipsAway = otherPlanetsWithShips.length > 0 || outgoing.length > 0;

  const totalSelected = Object.values(selectedShips).reduce((total, count) => total + count, 0);
  const canLaunch = totalSelected > 0 && targetCoord !== null && !('error' in preview);

  const applySelection = (
    nextMission: MissionChoice,
    nextShips: Partial<Record<ShipId, number>>,
    nextSpeed = speed,
    nextCargo = { metal: 0, crystal: 0, deuterium: 0 },
  ): void => {
    setMission(nextMission);
    setShips(nextShips);
    setSpeed(nextSpeed);
    setCargoUnits(nextCargo);
    setTargetId(null);
  };

  const presetShips = (preset: FleetPreset): Partial<Record<ShipId, number>> => {
    const next: Partial<Record<ShipId, number>> = {};
    for (const [id, count] of Object.entries(preset.ships) as [ShipId, number][]) {
      const available = planet.ships[id] ?? 0;
      if (available > 0) next[id] = Math.min(available, count);
    }
    return next;
  };

  const applyPreset = (preset: FleetPreset): void => {
    const next = presetShips(preset);
    if (Object.keys(next).length === 0) {
      notify(`Aucun vaisseau disponible pour « ${preset.label} ».`, 'error');
      return;
    }
    applySelection(preset.mission, next);
  };

  const saveCurrentTemplate = (): void => {
    if (totalSelected === 0) {
      notify('Choisissez d’abord des vaisseaux à sauvegarder.', 'error');
      return;
    }
    const template: SavedFleetTemplate = { mission, ships, speed, cargoUnits };
    saveFleetTemplate(seed, empireId, templateSlot, template);
    setTemplates(loadFleetTemplates(seed, empireId));
    notify(`Modèle ${templateSlot + 1} sauvegardé.`, 'success');
  };

  const loadTemplate = (): void => {
    const template = templates[templateSlot];
    if (template === null || template === undefined) return;
    const next: Partial<Record<ShipId, number>> = {};
    for (const [id, count] of Object.entries(template.ships) as [ShipId, number][]) {
      const available = planet.ships[id] ?? 0;
      if (available > 0) next[id] = Math.min(available, count);
    }
    applySelection(template.mission, next, template.speed, template.cargoUnits);
  };

  const deleteTemplate = (): void => {
    deleteFleetTemplate(seed, empireId, templateSlot);
    setTemplates(loadFleetTemplates(seed, empireId));
    notify(`Modèle ${templateSlot + 1} supprimé.`, 'info');
  };

  return (
    <div>
      <ScreenHead
        hero="fleet"
        title="Flotte"
        subtitle={
          <>
            {planet.name} · <GlossaryTerm id="slot">emplacements</GlossaryTerm>{' '}
            {previews.activeFleets}/{previews.fleetSlots}
          </>
        }
        actions={
          <div className="chips">
            <span className="badge" aria-live="polite">
              Emplacements {previews.activeFleets} / {previews.fleetSlots}
            </span>
            <button type="button" className="btn" onClick={() => navigate('galaxy')}>
              Choisir dans la galaxie
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                window.location.hash = '#/reports?tab=sim';
                navigate('reports');
              }}
            >
              Simulateur de combat
            </button>
          </div>
        }
      />

      <div className="split">
        <div>
          <Panel title="1. Composition de la flotte" subtitle="Nom, disponible, quantité à envoyer.">
            <div className="fleet-templates">
              <div className="fleet-templates__head">
                <h3>Modèles rapides</h3>
                <span className="small muted">La cible se choisit après le modèle.</span>
              </div>
              <div className="chips">
                {FLEET_PRESETS.map((preset) => {
                  const available = Object.keys(presetShips(preset)).length > 0;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className="btn btn--ghost small"
                      disabled={!available}
                      aria-label={`Modèle ${preset.label}`}
                      title={
                        available
                          ? `Appliquer ${preset.label}`
                          : `Aucun vaisseau disponible pour ${preset.label}`
                      }
                      onClick={() => applyPreset(preset)}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <div className="fleet-templates__saved">
                <label htmlFor="fleet-template-slot" className="small muted">
                  Modèle sauvegardé
                </label>
                <select
                  id="fleet-template-slot"
                  value={templateSlot}
                  onChange={(event) => setTemplateSlot(Number(event.target.value))}
                >
                  {Array.from({ length: TEMPLATE_SLOTS }, (_, index) => (
                    <option key={index} value={index}>
                      Emplacement {index + 1}
                      {templates[index] === null ? ' · vide' : ' · occupé'}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn--ghost small"
                  disabled={totalSelected === 0}
                  onClick={saveCurrentTemplate}
                >
                  Sauvegarder
                </button>
                <button
                  type="button"
                  className="btn btn--ghost small"
                  disabled={templates[templateSlot] === null}
                  onClick={loadTemplate}
                >
                  Charger
                </button>
                <button
                  type="button"
                  className="btn btn--ghost small"
                  disabled={templates[templateSlot] === null}
                  onClick={deleteTemplate}
                >
                  Supprimer
                </button>
              </div>
            </div>
            {MOBILE_SHIP_IDS.every((id) => planet.ships[id] === 0) ? (
              hasShipsAway ? (
                <EmptyState
                  title="Aucun vaisseau disponible ici"
                  icon="fleet"
                  action={
                    outgoing.length > 0 ? (
                      <button
                        type="button"
                        className="btn btn--primary"
                        onClick={() => {
                          document
                            .getElementById('fleet-in-flight')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                      >
                        Voir les flottes en vol
                      </button>
                    ) : (
                      <button type="button" className="btn" onClick={() => navigate('empire')}>
                        Voir mes planètes
                      </button>
                    )
                  }
                >
                  Vos vaisseaux sont en mission ou sur une autre planète.
                  {otherPlanetsWithShips.length > 0
                    ? ` Disponibles sur ${otherPlanetsWithShips
                        .map((item) => item.name)
                        .join(', ')}.`
                    : ''}{' '}
                  Choisissez une autre planète dans le sélecteur en haut ou attendez leur retour.
                </EmptyState>
              ) : (
                <EmptyState
                  title="Aucun vaisseau sur cette planète"
                  icon="fleet"
                  action={
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => navigate('shipyard')}
                    >
                      Construire mon premier vaisseau
                    </button>
                  }
                >
                  Le chantier spatial assemble votre première flotte.
                </EmptyState>
              )
            ) : (
              MOBILE_SHIP_IDS.map((id) => {
                const available = planet.ships[id];
                if (available === 0) return null;
                return (
                  <div className="ship-line" key={id}>
                    <span className="ship-line__name">{unitName(id)}</span>
                    <span className="ship-line__avail muted small">{available} dispo</span>
                    <input
                      className="ship-line__qty"
                      type="number"
                      min={0}
                      max={available}
                      value={ships[id] ?? 0}
                      onChange={(event) => {
                        const value = Math.max(
                          0,
                          Math.min(available, Math.floor(Number(event.target.value) || 0)),
                        );
                        setShips((current) => ({ ...current, [id]: value }));
                      }}
                      aria-label={`Nombre de ${unitName(id)}`}
                    />
                    <button
                      type="button"
                      className="btn btn--ghost small"
                      onClick={() => setShips((current) => ({ ...current, [id]: available }))}
                      aria-label={`Max de ${unitName(id)}`}
                    >
                      Max
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost small"
                      onClick={() => {
                        const all: Partial<Record<string, number>> = {};
                        for (const shipId of MOBILE_SHIP_IDS) {
                          if (planet.ships[shipId] > 0) all[shipId] = planet.ships[shipId];
                        }
                        setShips(all);
                      }}
                    >
                      Tout
                    </button>
                  </div>
                );
              })
            )}
            {planet.ships.solarSatellite + planet.ships.crawler > 0 ? (
              <p className="small muted">
                Satellites solaires et crawlers restent sur la planète : ils ne partent pas en flotte.
              </p>
            ) : null}
            <div className="chips" style={{ marginTop: 'var(--space-2)' }}>
              <button type="button" className="btn btn--ghost" onClick={() => setShips({})}>
                Vider la sélection
              </button>
            </div>
          </Panel>

          <div id="fleet-in-flight">
            <Panel title="Flottes en vol">
              <FleetMovements />
            </Panel>
          </div>
        </div>

        <div>
          <Panel
            title="2. Mission et cible"
            tour="fleet-form"
            action={
              <button
                type="button"
                className="btn btn--ghost small"
                onClick={() => setHelpOpen(true)}
                aria-label="Aide sur les missions"
                title="Expliquer les missions et quoi envoyer"
              >
                !
              </button>
            }
          >
            <div className="mission-grid">
              {MISSIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  title={item.help}
                  className={`mission-btn ${mission === item.id ? 'mission-btn--active' : ''}`}
                  onClick={() => {
                    setMission(item.id);
                    setTargetId(null);
                  }}
                  aria-pressed={mission === item.id}
                >
                  <Illustration
                    src={missionIllustration(item.id)}
                    alt=""
                    size="icon"
                  />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            <div className="fleet-form" style={{ marginTop: 'var(--space-3)' }}>
              <h3 className="fleet-step">Cible</h3>
              {PLANET_MISSIONS.includes(mission) ? (
                <div className="form-row">
                  <label htmlFor="fleet-target">
                    {mission === 'station' ? 'Planète d’accueil' : 'Planète cible'}
                  </label>
                  <select
                    id="fleet-target"
                    value={targetId ?? ''}
                    onChange={(event) =>
                      setTargetId(event.target.value === '' ? null : Number(event.target.value))
                    }
                  >
                    <option value="">Choisir…</option>
                    {targetCandidates.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.coord.galaxy}:{item.coord.system}:{item.coord.position} ·{' '}
                        {view.world.empires[item.ownerId]?.name ?? 'inconnu'}
                        {item.isMoon ? ' (lune)' : ''}
                        {item.ownerId === view.playerEmpireId ? ' (vous)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {mission === 'colonize' || mission === 'expedition' ? (
                <>
                  <p className="small muted">
                    {mission === 'colonize'
                      ? 'Position libre : 4–12 demande astrophysique 1 ; 1 et 15 demandent astrophysique 8.'
                      : 'L’expédition part vers la position 16 du système choisi et revient avec un rapport.'}
                  </p>
                  <div className="form-row">
                    <label htmlFor="coord-system">Système</label>
                    <input
                      id="coord-system"
                      type="number"
                      min={1}
                      max={250}
                      value={coords.system}
                      onChange={(event) =>
                        setCoords((current) => ({
                          ...current,
                          system: Number(event.target.value) || 1,
                        }))
                      }
                    />
                  </div>
                  {mission === 'colonize' ? (
                    <div className="form-row">
                      <label htmlFor="coord-position">Position</label>
                      <input
                        id="coord-position"
                        type="number"
                        min={1}
                        max={15}
                        value={coords.position}
                        onChange={(event) =>
                          setCoords((current) => ({
                            ...current,
                            position: Number(event.target.value) || 1,
                          }))
                        }
                      />
                    </div>
                  ) : (
                    <p className="mono small">Position 16 · espace profond</p>
                  )}
                </>
              ) : null}

              {mission === 'recycle' ? (
                debrisFields.length === 0 ? (
                  <EmptyState
                    title="Aucun champ de débris"
                    icon="fleet"
                    action={
                      <button
                        type="button"
                        className="btn"
                        onClick={() => navigate('reports')}
                      >
                        Ouvrir les rapports
                      </button>
                    }
                  >
                    Un combat laisse des débris à sa coordonnée ; un recycleur pourra les récupérer.
                  </EmptyState>
                ) : (
                  <div className="form-row">
                    <label htmlFor="fleet-debris">Champ de débris</label>
                    <select
                      id="fleet-debris"
                      value={selectedDebris === undefined ? '' : debrisKey(selectedDebris)}
                      onChange={(event) => setDebrisTarget(event.target.value)}
                    >
                      {debrisFields.map((field) => (
                        <option key={debrisKey(field)} value={debrisKey(field)}>
                          {field.galaxy}:{field.system}:{field.position} ·{' '}
                          {formatResource(field.metal * 1000)} M /{' '}
                          {formatResource(field.crystal * 1000)} C
                        </option>
                      ))}
                    </select>
                  </div>
                )
              ) : null}

              <div className="form-row">
                <label htmlFor="fleet-speed">Vitesse : {speed} %</label>
                <input
                  id="fleet-speed"
                  type="range"
                  min={10}
                  max={100}
                  step={10}
                  value={speed}
                  onChange={(event) => setSpeed(Number(event.target.value))}
                />
              </div>

              {mission === 'transport' ? (
                <>
                  {(['metal', 'crystal', 'deuterium'] as const).map((key) => (
                    <div className="form-row" key={key}>
                      <label htmlFor={`cargo-${key}`}>
                        Cargaison {key === 'metal' ? 'métal' : key === 'crystal' ? 'cristal' : 'deutérium'}{' '}
                        (unités)
                      </label>
                      <div className="chips">
                        <input
                          id={`cargo-${key}`}
                          type="number"
                          min={0}
                          value={cargoUnits[key]}
                          onChange={(event) =>
                            setCargoUnits((current) => ({
                              ...current,
                              [key]: Math.max(0, Number(event.target.value) || 0),
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn--ghost small"
                          disabled={cargoCapacityMilli <= 0}
                          onClick={() => maxCargo(key)}
                          aria-label={`Remplir la soute de ${
                            key === 'metal' ? 'métal' : key === 'crystal' ? 'cristal' : 'deutérium'
                          } au maximum`}
                        >
                          Max
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="cargo-gauge">
                    <div className="storage-line">
                      <span className="small">Soute</span>
                      <span className="mono small">
                        {formatResource(cargoTotalMilli)} / {formatResource(cargoCapacityMilli)}
                      </span>
                    </div>
                    <ProgressBar value={cargoFill} label="Remplissage de la soute" />
                  </div>
                </>
              ) : null}
            </div>
          </Panel>

          <Panel title="3. Résumé et envoi">
              {'error' in preview ? (
                <p className="warn small" role="status">
                  {preview.error}
                </p>
              ) : (
                <dl className="kv">
                  <dt>Mission</dt>
                  <dd>{missionLabel(mission)}</dd>
                  <dt>Destination</dt>
                  <dd>
                    {targetCoord === null
                      ? '—'
                      : `${targetCoord.galaxy}:${targetCoord.system}:${targetCoord.position}`}
                  </dd>
                  <dt>Emplacements après envoi</dt>
                  <dd>
                    {previews.activeFleets + 1} / {previews.fleetSlots}
                  </dd>
                  <dt>Distance</dt>
                  <dd>{preview.distance.toLocaleString('fr-FR')}</dd>
                  <dt>Aller / retour</dt>
                  <dd>
                    {formatDuration(preview.travelMs)} / {formatDuration(preview.returnMs)}
                  </dd>
                  <dt>
                    <GlossaryTerm id="fuel">Carburant</GlossaryTerm>
                  </dt>
                  <dd>{formatResource(preview.fuelMilli)} D</dd>
                  <dt>
                    <GlossaryTerm id="cargo">Soute</GlossaryTerm>
                  </dt>
                  <dd>{formatResource(preview.cargoCapacityMilli)}</dd>
                </dl>
              )}
              <div className="fleet-send-row">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setConfirmOpen(true)}
                  disabled={!canLaunch}
                  data-tour="fleet-send"
                >
                  Envoyer la flotte
                </button>
                {canLaunch ? null : (
                  <span className="small muted" role="status">
                    {targetCoord === null
                      ? 'Choisissez une cible.'
                      : totalSelected === 0
                        ? 'Choisissez des vaisseaux.'
                        : 'error' in preview
                          ? preview.error
                          : previews.activeFleets >= previews.fleetSlots
                            ? 'Aucun emplacement libre.'
                            : 'Envoi indisponible.'}
                  </span>
                )}
              </div>
          </Panel>
        </div>
      </div>

      <Modal
        open={confirmOpen}
        title="Récapitulatif de la flotte"
        onClose={() => setConfirmOpen(false)}
      >
        {targetCoord === null ? (
          <p className="warn">Choisissez une cible.</p>
        ) : 'error' in preview ? (
          <p className="warn">{preview.error}</p>
        ) : (
          <dl className="kv">
            <dt>Mission</dt>
            <dd>{missionLabel(mission)}</dd>
            <dt>Cible</dt>
            <dd>
              {target === undefined
                ? `${targetCoord.galaxy}:${targetCoord.system}:${targetCoord.position}`
                : `${target.name} (${targetCoord.galaxy}:${targetCoord.system}:${targetCoord.position})`}
            </dd>
            <dt>Vaisseaux</dt>
            <dd>
              {Object.entries(selectedShips)
                .filter(([, count]) => count > 0)
                .map(([id, count]) => `${unitName(id)} × ${count}`)
                .join(' · ')}
            </dd>
            {mission === 'transport' ? (
              <>
                <dt>Cargaison</dt>
                <dd>
                  {formatResource(cargo.metal)} M · {formatResource(cargo.crystal)} C ·{' '}
                  {formatResource(cargo.deuterium)} D
                </dd>
              </>
            ) : null}
            <dt>Carburant</dt>
            <dd>{formatResource(preview.fuelMilli)} D</dd>
            <dt>Aller / retour</dt>
            <dd>
              {formatDuration(preview.travelMs)} / {formatDuration(preview.returnMs)}
            </dd>
            <dt>Arrivée</dt>
            <dd>dans {formatDuration(preview.travelMs)}</dd>
            <dt>Emplacements après envoi</dt>
            <dd>
              {previews.activeFleets + 1} / {previews.fleetSlots}
            </dd>
          </dl>
        )}
        <div className="chips" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
          <button type="button" className="btn" onClick={() => setConfirmOpen(false)}>
            Annuler
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={targetCoord === null || 'error' in preview}
            onClick={() => {
              setConfirmOpen(false);
              void launch();
            }}
          >
            Envoyer
          </button>
        </div>
      </Modal>

      <Modal
        open={helpOpen}
        title="Missions de flotte"
        onClose={() => setHelpOpen(false)}
        className="modal--missions"
      >
        <p className="muted">
          Choisis une mission et une cible, puis les vaisseaux à envoyer. La composition et le
          carburant sont recalculés à chaque changement.
        </p>
        <div className="mission-guide">
          {MISSIONS.map((item) => {
            const guide = MISSION_GUIDE[item.id];
            return (
              <section
                key={item.id}
                style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 10 }}
              >
                <div className="chips" style={{ alignItems: 'center' }}>
                  <Illustration
                    src={missionIllustration(item.id)}
                    alt=""
                    size="icon"
                  />
                  <h3 style={{ margin: 0 }}>{item.label}</h3>
                </div>
                <p className="small" style={{ margin: '6px 0' }}>
                  {item.help}
                </p>
                <p className="small" style={{ margin: '2px 0' }}>
                  <b>Cible :</b> {guide.target}
                </p>
                <p className="small" style={{ margin: '2px 0' }}>
                  <b>À envoyer :</b> {guide.ships}
                </p>
                <p className="small muted" style={{ margin: '2px 0' }}>
                  <b>Conseil :</b> {guide.tip}
                </p>
              </section>
            );
          })}
        </div>
        <p className="warn small" style={{ marginTop: 12 }}>
          Les satellites solaires et les crawlers restent sur la planète : ils ne peuvent pas partir
          en flotte.
        </p>
        <p className="muted small" style={{ marginTop: 8 }}>
          Vitesse 100 % = la plus lente du groupe. Baisser la vitesse économise du carburant mais
          allonge le trajet.
        </p>
      </Modal>
    </div>
  );
}
