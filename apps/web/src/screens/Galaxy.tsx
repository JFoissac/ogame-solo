import { useMemo, useState, type JSX } from 'react';
import { catalog } from '@ogame/data';
import {
  availableDiplomacyActions,
  pendingProposalsFor,
  zeroResearch,
  type Planet,
} from '@ogame/sim';
import { runCommand } from '../actions.ts';
import { incomingRaids } from '../alerts.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import type { Route } from '../components/Shell.tsx';
import { useToast } from '../components/Toast.tsx';
import { EmptyState, Panel, ScreenHead } from '../components/ui.tsx';
import { Viewport3D } from '../components/Viewport3D.tsx';
import { formatAge, formatDuration, formatDurationPrecise, formatResource } from '../format.ts';
import { coordLabel, openRecycle } from '../components/WorldEventCard.tsx';
import {
  colonizeSlotProfile,
  computePlayerRangeSystems,
  estimateQuickEtas,
  getGalaxySystemCount,
  getSectors,
  isSectorUnlocked,
  sectorForSystem,
  sectorUnlockHint,
  type SectorId,
} from '../galaxy/sectors.ts';
import { useGame } from '../gameContext.ts';
import { missionLabel, relationLabel } from '../labels.ts';
import type { PickEvent } from '../render/contracts.ts';
import {
  hasHostileDetection,
  worldViewToGalaxySnapshot,
  worldViewToSystemSnapshot,
} from '../render/simTo3DAdapter.ts';
import { routeLock } from '../unlocks.ts';

type GalaxyTab = '3d' | '2d';
type DirectoryFilter = 'rivals' | 'mine' | 'colonize' | 'opportunities';

/** Lit `filter=colonize` dans le hash au montage, sans réapplication ensuite. */
function hashWantsColonize(): boolean {
  if (typeof window === 'undefined') return false;
  const query = window.location.hash.split('?')[1];
  return query !== undefined && new URLSearchParams(query).get('filter') === 'colonize';
}

/** Lit `system=` dans le hash au montage (lien « Cibler » d'un événement de monde). */
function hashSystem(): number | null {
  if (typeof window === 'undefined') return null;
  const value = Number(new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('system'));
  return Number.isInteger(value) && value >= 1 ? value : null;
}

function openFleetPlanet(
  planetId: number,
  mission: 'attack' | 'espionage' | 'transport' | 'station' | undefined,
  navigate: (route: Route) => void,
): void {
  const qs = mission ? `?target=${planetId}&mission=${mission}` : `?target=${planetId}`;
  window.location.hash = `#/fleet${qs}`;
  navigate('fleet');
}

function openFleetCoord(
  mission: 'colonize' | 'expedition',
  system: number,
  position: number,
  navigate: (route: Route) => void,
): void {
  window.location.hash = `#/fleet?mission=${mission}&system=${system}&position=${position}`;
  navigate('fleet');
}

function openCombatSim(navigate: (route: Route) => void): void {
  window.location.hash = '#/reports?tab=sim';
  navigate('reports');
}

export function Galaxy({ navigate }: { navigate: (route: Route, query?: string) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const colonizeFromHash = hashWantsColonize();

  const [viewMode, setViewMode] = useState<GalaxyTab>(() =>
    colonizeFromHash || (typeof window !== 'undefined' && window.innerWidth < 768) ? '2d' : '3d',
  );
  const [sceneMode, setSceneMode] = useState<'galaxy' | 'system'>('galaxy');
  const [heatmap, setHeatmap] = useState(false);

  const activePlanet = useMemo(
    () =>
      view.world.planets.find((p) => p.id === view.selectedPlanetId) ??
      view.world.planets.find((p) => p.ownerId === view.playerEmpireId && !p.isMoon),
    [view.world.planets, view.selectedPlanetId, view.playerEmpireId],
  );

  const homeSystem = activePlanet?.coord.system ?? 1;
  const [selectedSystem, setSelectedSystem] = useState<number>(() => hashSystem() ?? homeSystem);
  const [focusSystem, setFocusSystem] = useState<number | null>(null);
  const [selectedPlanetPos, setSelectedPlanetPos] = useState<number | null>(null);
  const [focusPos, setFocusPos] = useState<number | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<{ position: number; isExpedition: boolean } | null>(null);
  const [selectedFleetId, setSelectedFleetId] = useState<string | null>(null);
  const [hoveredSystem, setHoveredSystem] = useState<number | null>(null);
  const [activeSectorFilter, setActiveSectorFilter] = useState<SectorId | 'all'>('all');
  const [dirFilter, setDirFilter] = useState<DirectoryFilter>(() =>
    colonizeFromHash ? 'colonize' : 'rivals',
  );
  const [search, setSearch] = useState('');
  const [coordQuery, setCoordQuery] = useState('');
  const [panelOpen, setPanelOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 900,
  );
  const [empiresOpen, setEmpiresOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 900,
  );
  const [spyingPlanetId, setSpyingPlanetId] = useState<number | null>(null);

  const playerEmpire = view.world.empires[view.playerEmpireId];
  const research = useMemo(
    () => playerEmpire?.research ?? zeroResearch(),
    [playerEmpire],
  );
  const totalSystems = useMemo(() => getGalaxySystemCount(view.world), [view.world]);
  const sectors = useMemo(() => getSectors(totalSystems), [totalSystems]);
  const rangeSystems = useMemo(
    () => computePlayerRangeSystems(research, totalSystems),
    [research, totalSystems],
  );
  const dailySectorSystem =
    view.world.retention?.[String(view.playerEmpireId)]?.sector?.coord.system ?? null;

  const unlockedSectorCount = useMemo(
    () => sectors.filter((s) => isSectorUnlocked(s, research)).length,
    [sectors, research],
  );

  const galaxySnapshot = useMemo(
    () => (viewMode === '3d' ? worldViewToGalaxySnapshot(view) : undefined),
    [viewMode, view],
  );
  const systemSnapshot = useMemo(
    () =>
      viewMode === '3d' && sceneMode === 'system'
        ? worldViewToSystemSnapshot(view, selectedSystem)
        : undefined,
    [viewMode, sceneMode, view, selectedSystem],
  );

  const selectedSector = useMemo(
    () => sectorForSystem(selectedSystem, totalSystems),
    [selectedSystem, totalSystems],
  );
  const selectedSectorUnlocked = isSectorUnlocked(selectedSector, research);

  const systemPlanets = useMemo(
    () =>
      view.world.planets
        .filter((p) => !p.isMoon && p.coord.system === selectedSystem)
        .sort((a, b) => a.coord.position - b.coord.position),
    [view.world.planets, selectedSystem],
  );

  const systemDebris = useMemo(
    () =>
      view.world.debrisFields.filter(
        (f) => f.galaxy === 1 && f.system === selectedSystem && f.metal + f.crystal > 0,
      ),
    [view.world.debrisFields, selectedSystem],
  );

  const shownGalaxy = activePlanet?.coord.galaxy ?? 1;
  const knownDebris = view.world.debrisFields.filter(
    (f) => f.galaxy === shownGalaxy && f.metal + f.crystal > 0,
  );
  const knownEvents = view.world.worldEvents.filter(
    (e) => e.resolvedAtMs === null && e.site.galaxy === shownGalaxy,
  );

  const selectedEtas = useMemo(() => {
    if (!activePlanet) return null;
    const targetPos = systemPlanets[0]?.coord.position ?? 7;
    return estimateQuickEtas(
      catalog,
      research,
      activePlanet.coord,
      { galaxy: 1, system: selectedSystem, position: targetPos },
    );
  }, [activePlanet, research, selectedSystem, systemPlanets]);

  const hoverHint = useMemo(() => {
    if (sceneMode !== 'galaxy' || hoveredSystem === null || !activePlanet) return null;
    const sec = sectorForSystem(hoveredSystem, totalSystems);
    const unlocked = isSectorUnlocked(sec, research);
    const planetsAtHover = view.world.planets.filter(
      (p) => !p.isMoon && p.coord.system === hoveredSystem,
    );
    const first = planetsAtHover[0];
    const ownerName = first ? (view.world.empires[first.ownerId]?.name ?? 'Inconnu') : null;
    if (!unlocked && hoveredSystem !== dailySectorSystem) {
      return `Survol : 1:${hoveredSystem} · Secteur ${sec.code} verrouillé (${sectorUnlockHint(sec)})`;
    }
    const eta = estimateQuickEtas(catalog, research, activePlanet.coord, {
      galaxy: 1,
      system: hoveredSystem,
      position: first?.coord.position ?? 7,
    });
    const label = ownerName
      ? `1:${hoveredSystem} · ${ownerName}`
      : hoveredSystem === dailySectorSystem
        ? `1:${hoveredSystem} · ★ Secteur du jour`
        : `1:${hoveredSystem} · Système libre`;
    return `Survol : ${label} — Dist. ${eta.distance.toLocaleString('fr-FR')} · Sonde ${formatDurationPrecise(eta.probeTravelMs)} · Chasseur ${formatDurationPrecise(eta.fighterTravelMs)}`;
  }, [
    sceneMode,
    hoveredSystem,
    activePlanet,
    totalSystems,
    research,
    view.world.planets,
    view.world.empires,
    dailySectorSystem,
  ]);

  const probesAvailable = activePlanet?.ships.espionageProbe ?? 0;
  const slotsAvailable = Math.max(0, previews.fleetSlots - previews.activeFleets);

  const hostileDetectionActive = useMemo(
    () => hasHostileDetection(view.world, view.playerEmpireId),
    [view.world, view.playerEmpireId],
  );
  const detailedRaidIntel =
    research.espionageTechnology >= 2 ||
    view.world.planets.some(
      (p) => p.ownerId === view.playerEmpireId && p.isMoon && p.buildings.sensorPhalanx >= 1,
    );
  const radarIncomingRaids = useMemo(
    () => (hostileDetectionActive ? incomingRaids(view) : []),
    [hostileDetectionActive, view],
  );
  const playerActiveFleets = useMemo(
    () =>
      view.world.fleets
        .filter(
          (f) =>
            f.ownerId === view.playerEmpireId &&
            (f.status === 'outbound' || f.status === 'returning'),
        )
        .sort((a, b) => a.arriveAt - b.arriveAt),
    [view.world.fleets, view.playerEmpireId],
  );
  const diplomacyLock = useMemo(() => routeLock(view, 'diplomacy'), [view]);
  const pendingProposalsByEmpire = useMemo(
    () =>
      new Map(
        pendingProposalsFor(view.world, view.playerEmpireId).map((entry) => [
          entry.targetId,
          entry.proposal,
        ]),
      ),
    [view.world, view.playerEmpireId],
  );
  const systemRivalPlanet = useMemo(
    () => systemPlanets.find((p) => p.ownerId !== view.playerEmpireId) ?? null,
    [systemPlanets, view.playerEmpireId],
  );
  const systemPlayerPlanet = useMemo(
    () => systemPlanets.find((p) => p.ownerId === view.playerEmpireId) ?? null,
    [systemPlanets, view.playerEmpireId],
  );
  const systemRivalEmpire =
    systemRivalPlanet !== null ? (view.world.empires[systemRivalPlanet.ownerId] ?? null) : null;

  const sendDiplomacyCommand = (
    targetEmpireId: number,
    type: 'declareWar' | 'proposePeace' | 'proposeAlliance',
  ): void => {
    void runCommand(session, { type, targetEmpireId }, notify);
  };
  const respondDiplomacyProposal = (targetEmpireId: number, accept: boolean): void => {
    void runCommand(session, { type: 'respondProposal', targetEmpireId, accept }, notify);
  };

  const launchQuickSpy = async (target: Planet): Promise<void> => {
    if (!activePlanet) return;
    if (probesAvailable < 1) {
      notify('Aucune sonde d’espionnage sur votre planète active (construisez-en au Chantier).', 'error');
      return;
    }
    if (slotsAvailable < 1) {
      notify('Aucun emplacement de flotte disponible.', 'error');
      return;
    }
    setSpyingPlanetId(target.id);
    try {
      const ok = await runCommand(
        session,
        {
          type: 'launchFleet',
          planetId: activePlanet.id,
          target: { planetId: target.id, coord: target.coord },
          mission: 'espionage',
          ships: { espionageProbe: 1 },
          cargo: { metal: 0, crystal: 0, deuterium: 0 },
          speedPercent: 100,
        },
        notify,
      );
      if (ok) {
        soundEngine().play('fleetDepart');
        notify(`Sonde lancée vers ${target.coord.galaxy}:${target.coord.system}:${target.coord.position}.`);
      }
    } finally {
      setSpyingPlanetId(null);
    }
  };

  const handleSelectSystem = (systemIndex: number): void => {
    setSelectedSystem(systemIndex);
    setFocusSystem(systemIndex);
    setSelectedPlanetPos(null);
    setFocusPos(null);
    setSelectedSlot(null);
    setSelectedFleetId(null);
  };

  const enterSystem3D = (systemIndex: number): void => {
    const sec = sectorForSystem(systemIndex, totalSystems);
    if (!isSectorUnlocked(sec, research) && systemIndex !== dailySectorSystem) {
      notify(`Secteur ${sec.code} verrouillé (${sectorUnlockHint(sec)}).`, 'error');
      return;
    }
    setSelectedSystem(systemIndex);
    setSelectedPlanetPos(null);
    setFocusPos(null);
    setSelectedSlot(null);
    setSceneMode('system');
  };

  const handleCoordJump = (): void => {
    const raw = coordQuery.trim();
    if (raw.length === 0) return;
    const coordMatch = /^(?:(\d+)\s*:\s*)?(\d+)(?:\s*:\s*(\d+))?$/.exec(raw);
    if (coordMatch) {
      const sys = Number(coordMatch[2]);
      const pos = coordMatch[3] ? Number(coordMatch[3]) : null;
      if (Number.isInteger(sys) && sys >= 1 && sys <= totalSystems) {
        handleSelectSystem(sys);
        if (pos !== null && Number.isInteger(pos) && pos >= 1 && pos <= 16) {
          const sec = sectorForSystem(sys, totalSystems);
          if (isSectorUnlocked(sec, research) || sys === dailySectorSystem) {
            setSceneMode('system');
            const planetAtPos = view.world.planets.find(
              (p) => !p.isMoon && p.coord.system === sys && p.coord.position === pos,
            );
            if (planetAtPos) {
              setSelectedPlanetPos(pos);
              setSelectedSlot(null);
            } else {
              setSelectedPlanetPos(null);
              setSelectedSlot({ position: pos, isExpedition: pos === 16 });
            }
            setFocusPos(pos);
          }
        }
        return;
      }
      notify(`Coordonnée hors galaxie (1:${1} à 1:${totalSystems}).`, 'error');
      return;
    }
    const needle = raw.toLowerCase();
    const matchTarget = quickJumpTargets.find((t) => t.ownerName.toLowerCase().includes(needle));
    if (matchTarget) {
      handleSelectSystem(matchTarget.system);
      setSceneMode('galaxy');
      return;
    }
    const planetMatch = view.world.planets.find(
      (p) => !p.isMoon && p.name.toLowerCase().includes(needle),
    );
    if (planetMatch) {
      handleSelectSystem(planetMatch.coord.system);
      return;
    }
    notify(`Aucune coordonnée ou empire trouvé pour « ${raw} ».`, 'error');
  };

  const handle3DPick = (event: PickEvent): void => {
    if (event.kind === 'system') {
      setSelectedFleetId(null);
      if (event.systemIndex === selectedSystem && sceneMode === 'galaxy') {
        enterSystem3D(event.systemIndex);
      } else {
        setSelectedSystem(event.systemIndex);
        setSelectedPlanetPos(null);
        setFocusPos(null);
        setSelectedSlot(null);
      }
    } else if (event.kind === 'planet') {
      setSelectedFleetId(null);
      setSelectedPlanetPos(event.position);
      setFocusPos(event.position);
      setSelectedSlot(null);
    } else if (event.kind === 'slot') {
      setSelectedFleetId(null);
      setSelectedPlanetPos(null);
      setFocusPos(event.position);
      setSelectedSlot({ position: event.position, isExpedition: event.isExpedition });
    } else if (event.kind === 'fleet') {
      setSelectedFleetId(event.fleetId);
    }
  };

  const handle3DHover = (event: PickEvent): void => {
    if (event.kind === 'system') {
      setHoveredSystem(event.systemIndex);
    } else {
      setHoveredSystem(null);
    }
  };

  const systemFleets = useMemo(
    () =>
      view.world.fleets.filter((fleet) => {
        if (fleet.status !== 'outbound' && fleet.status !== 'returning') return false;
        const origin = view.world.planets.find((p) => p.id === fleet.originPlanetId);
        return origin?.coord.system === selectedSystem || fleet.targetCoord.system === selectedSystem;
      }),
    [view.world.fleets, view.world.planets, selectedSystem],
  );

  const selectedFleetNode = useMemo(() => {
    if (!selectedFleetId) return null;
    return galaxySnapshot?.fleets.find((f) => f.fleetId === selectedFleetId) ?? null;
  }, [selectedFleetId, galaxySnapshot]);

  const selectedPlanetInSystem = useMemo(() => {
    if (selectedPlanetPos === null) return null;
    return systemPlanets.find((p) => p.coord.position === selectedPlanetPos) ?? null;
  }, [selectedPlanetPos, systemPlanets]);

  const handleSectorClick = (sectorId: SectorId): void => {
    setActiveSectorFilter((prev) => (prev === sectorId ? 'all' : sectorId));
    const sec = sectors.find((s) => s.id === sectorId);
    if (!sec) return;
    const firstInhabited = view.world.planets.find(
      (p) => !p.isMoon && p.coord.system >= sec.minSystem && p.coord.system <= sec.maxSystem,
    );
    const targetSys = firstInhabited?.coord.system ?? sec.minSystem;
    setSelectedSystem(targetSys);
    setFocusSystem(targetSys);
    setSceneMode('galaxy');
  };

  // Systèmes habités débloqués pour l'accès rapide du panneau 3D
  const quickJumpTargets = (() => {
    const bySys = new Map<number, { system: number; ownerName: string; isPlayer: boolean; rel: string; sectorId: SectorId }>();
    const currentPlayer = view.world.empires[view.playerEmpireId];
    for (const p of view.world.planets) {
      if (p.isMoon) continue;
      if (bySys.has(p.coord.system)) continue;
      const sec = sectorForSystem(p.coord.system, totalSystems);
      if (!isSectorUnlocked(sec, research) && p.ownerId !== view.playerEmpireId) continue;
      if (activeSectorFilter !== 'all' && sec.id !== activeSectorFilter) continue;
      const owner = view.world.empires[p.ownerId];
      const relState = currentPlayer?.relations[String(p.ownerId)]?.state ?? 'neutral';
      bySys.set(p.coord.system, {
        system: p.coord.system,
        ownerName: owner?.name ?? `Empire ${p.ownerId}`,
        isPlayer: p.ownerId === view.playerEmpireId,
        rel: p.ownerId === view.playerEmpireId ? 'Vous' : relationLabel(relState),
        sectorId: sec.id,
      });
    }
    return [...bySys.values()].sort((a, b) => a.system - b.system);
  })();

  // Données du Répertoire Tactique 2D
  const directoryPlanets = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return view.world.planets
      .filter((p) => !p.isMoon)
      .filter((p) => {
        const sec = sectorForSystem(p.coord.system, totalSystems);
        if (activeSectorFilter !== 'all' && sec.id !== activeSectorFilter) return false;
        if (!isSectorUnlocked(sec, research) && p.ownerId !== view.playerEmpireId) return false;
        if (dirFilter === 'rivals' && p.ownerId === view.playerEmpireId) return false;
        if (dirFilter === 'mine' && p.ownerId !== view.playerEmpireId) return false;
        if (needle.length > 0) {
          const coord = `${p.coord.galaxy}:${p.coord.system}:${p.coord.position}`;
          const owner = (view.world.empires[p.ownerId]?.name ?? '').toLowerCase();
          return coord.includes(needle) || owner.includes(needle) || p.name.toLowerCase().includes(needle);
        }
        return true;
      })
      .sort((a, b) => a.coord.system - b.coord.system || a.coord.position - b.coord.position);
  }, [view.world.planets, view.world.empires, view.playerEmpireId, totalSystems, research, activeSectorFilter, dirFilter, search]);

  // Positions libres recommandées dans les secteurs débloqués (onglet Colonisation 2D)
  const colonizableCandidates = useMemo(() => {
    const out: { system: number; position: number; sectorCode: string; profile: ReturnType<typeof colonizeSlotProfile> }[] = [];
    const occupied = new Set(
      view.world.planets.filter((p) => !p.isMoon).map((p) => `${p.coord.system}:${p.coord.position}`),
    );
    const unlockedSectors = sectors.filter(
      (s) => isSectorUnlocked(s, research) && (activeSectorFilter === 'all' || s.id === activeSectorFilter),
    );
    for (const sec of unlockedSectors) {
      const sampleSystems = [sec.minSystem + 1, sec.minSystem + 5, sec.minSystem + 11, sec.minSystem + 16];
      for (const sys of sampleSystems) {
        if (sys > sec.maxSystem) continue;
        for (const pos of [2, 7, 14]) {
          if (occupied.has(`${sys}:${pos}`)) continue;
          out.push({ system: sys, position: pos, sectorCode: sec.code, profile: colonizeSlotProfile(pos) });
        }
      }
    }
    return out.slice(0, 18);
  }, [view.world.planets, sectors, research, activeSectorFilter]);

  if (!activePlanet || !playerEmpire) {
    return <EmptyState title="Données galactiques indisponibles" />;
  }

  return (
    <div>
      <ScreenHead
        hero="galaxy"
        title="Galaxie — Table de guerre"
        subtitle={
          <>
            {unlockedSectorCount}/{sectors.length} secteurs débloqués · Portée capteurs :{' '}
            <strong>{rangeSystems}</strong> systèmes ·{' '}
            <strong>{probesAvailable}</strong> sonde{probesAvailable > 1 ? 's' : ''} sur {activePlanet.name}
          </>
        }
        actions={
          <div className="chips">
            <button
              type="button"
              className={`btn ${viewMode === '3d' ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setViewMode('3d')}
            >
              Carte 3D
            </button>
            <button
              type="button"
              className={`btn ${viewMode === '2d' ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setViewMode('2d')}
            >
              Liste 2D
            </button>
            {viewMode === '3d' && (
              <>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    handleSelectSystem(homeSystem);
                    setSceneMode('galaxy');
                  }}
                >
                  ★ Ma planète (1:{homeSystem})
                </button>
                <button
                  type="button"
                  className={`btn ${sceneMode === 'galaxy' ? 'btn--primary' : 'btn--ghost'}`}
                  onClick={() => setSceneMode('galaxy')}
                >
                  Vue Galaxie
                </button>
                <button
                  type="button"
                  className={`btn ${sceneMode === 'system' ? 'btn--primary' : 'btn--ghost'}`}
                  onClick={() => setSceneMode('system')}
                  disabled={!selectedSectorUnlocked && selectedSystem !== dailySectorSystem}
                >
                  Système 1:{selectedSystem}
                </button>
                <label className="chip chip--toggle">
                  <input
                    type="checkbox"
                    checked={heatmap}
                    onChange={(e) => setHeatmap(e.target.checked)}
                  />
                  <span className="chip__box" aria-hidden="true" />
                  Heatmap
                </label>
              </>
            )}
          </div>
        }
      />

      {/* Bandeau des 4 secteurs débloquables */}
      <div className="sector-strip" role="region" aria-label="Secteurs galactiques">
        {sectors.map((sec) => {
          const unlocked = isSectorUnlocked(sec, research);
          const empireCount = view.world.planets.filter(
            (p) => !p.isMoon && p.coord.system >= sec.minSystem && p.coord.system <= sec.maxSystem,
          ).length;
          const isActive = activeSectorFilter === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              className={`sector-pill${isActive ? ' is-active' : ''}${unlocked ? '' : ' is-locked'}`}
              onClick={() => handleSectorClick(sec.id)}
            >
              <span className="sector-pill__head">
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {sec.code} · {sec.name}
                </span>
                <span className="badge" style={{ flex: 'none', borderColor: unlocked ? sec.accentCss : undefined }}>
                  {unlocked ? `${empireCount}` : '🔒'}
                </span>
              </span>
              <span className="sector-pill__meta">
                1:{sec.minSystem}–{sec.maxSystem} ·{' '}
                {unlocked ? 'Débloqué' : `Requis : Ord. ${sec.minComputer} ou Astro. ${sec.minAstrophysics}`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Mode 3D : Table de guerre + Panneau Ordre de Mission */}
      {viewMode === '3d' && (
        <div className="map3d">
          <div className="map3d__stage">
            <Viewport3D
              mode={sceneMode}
              galaxySnapshot={galaxySnapshot}
              systemSnapshot={systemSnapshot}
              heatmap={heatmap}
              focusSystemIndex={focusSystem}
              focusPosition={focusPos}
              selectedSystemIndex={selectedSystem}
              hoverHint={hoverHint}
              onPick={handle3DPick}
              onHover={handle3DHover}
              onLabelSelectSystem={handleSelectSystem}
              onEnterSystem={enterSystem3D}
              onBackToGalaxy={() => {
                setSelectedPlanetPos(null);
                setSelectedSlot(null);
                setSceneMode('galaxy');
              }}
              onLabelSelectPlanet={(position) => {
                setSelectedPlanetPos(position);
                setFocusPos(position);
                setSelectedSlot(null);
              }}
              onLabelSelectSlot={(position, isExpedition) => {
                setSelectedPlanetPos(null);
                setFocusPos(position);
                setSelectedSlot({ position, isExpedition });
              }}
              onFallback2D={() => setViewMode('2d')}
              quickActionOverlay={
                <div className="vp3d-quickbar" role="region" aria-label="Actions rapides">
                  {selectedFleetNode ? (
                    <>
                      <div className="vp3d-quickbar__info">
                        <strong>
                          Flotte · {missionLabel(selectedFleetNode.mission)} ({selectedFleetNode.shipCount} vaisseaux)
                        </strong>
                        <span>
                          1:{selectedFleetNode.originSystem} → 1:{selectedFleetNode.targetSystem}
                          {selectedFleetNode.returning ? ' (retour)' : ''} ·{' '}
                          {formatDurationPrecise(Math.max(0, selectedFleetNode.arrivesAtMs - view.world.nowMs))}
                        </span>
                      </div>
                      <div className="vp3d-quickbar__actions">
                        <button
                          type="button"
                          className="vp3d-chip"
                          onClick={() => handleSelectSystem(selectedFleetNode.targetSystem)}
                        >
                          Voir cible 1:{selectedFleetNode.targetSystem}
                        </button>
                        <button
                          type="button"
                          className="vp3d-chip"
                          onClick={() => setSelectedFleetId(null)}
                        >
                          Fermer
                        </button>
                      </div>
                    </>
                  ) : sceneMode === 'galaxy' ? (
                    <>
                      <div className="vp3d-quickbar__info">
                        <strong>
                          1:{selectedSystem} · Secteur {selectedSector.code}
                          {systemPlanets[0] ? ` · ${view.world.empires[systemPlanets[0].ownerId]?.name ?? 'Occupé'}` : ' · Libre'}
                        </strong>
                        <span>
                          {selectedSectorUnlocked || selectedSystem === dailySectorSystem
                            ? `${systemPlanets.length} planète${systemPlanets.length > 1 ? 's' : ''}${systemDebris.length > 0 ? ' · Débris' : ''}${systemFleets.length > 0 ? ` · ${systemFleets.length} flotte${systemFleets.length > 1 ? 's' : ''}` : ''}`
                            : sectorUnlockHint(selectedSector)}
                        </span>
                      </div>
                      <div className="vp3d-quickbar__actions">
                        {selectedSectorUnlocked || selectedSystem === dailySectorSystem ? (
                          <>
                            <button
                              type="button"
                              className="vp3d-chip vp3d-chip--primary"
                              onClick={() => enterSystem3D(selectedSystem)}
                            >
                              Explorer 1:{selectedSystem} →
                            </button>
                            {systemRivalPlanet && (
                              <>
                                <button
                                  type="button"
                                  className="vp3d-chip"
                                  disabled={spyingPlanetId === systemRivalPlanet.id || probesAvailable < 1 || slotsAvailable < 1}
                                  onClick={() => void launchQuickSpy(systemRivalPlanet)}
                                >
                                  Espionner
                                </button>
                                <button
                                  type="button"
                                  className="vp3d-chip"
                                  onClick={() => openFleetPlanet(systemRivalPlanet.id, 'attack', navigate)}
                                >
                                  Attaquer
                                </button>
                              </>
                            )}
                            {systemPlayerPlanet && (
                              <>
                                <button
                                  type="button"
                                  className="vp3d-chip"
                                  onClick={() => openFleetPlanet(systemPlayerPlanet.id, 'transport', navigate)}
                                >
                                  Transporter
                                </button>
                                <button
                                  type="button"
                                  className="vp3d-chip"
                                  onClick={() => openFleetPlanet(systemPlayerPlanet.id, 'station', navigate)}
                                >
                                  Stationner
                                </button>
                              </>
                            )}
                            {systemDebris[0] && (
                              <button
                                type="button"
                                className="vp3d-chip"
                                onClick={() => {
                                  const d0 = systemDebris[0];
                                  if (d0) {
                                    openRecycle({ galaxy: d0.galaxy, system: d0.system, position: d0.position }, navigate);
                                  }
                                }}
                              >
                                Recycler
                              </button>
                            )}
                            {systemPlanets.length === 0 && (
                              <button
                                type="button"
                                className="vp3d-chip"
                                onClick={() => openFleetCoord('colonize', selectedSystem, 7, navigate)}
                              >
                                Coloniser
                              </button>
                            )}
                            <button
                              type="button"
                              className="vp3d-chip"
                              onClick={() => openFleetCoord('expedition', selectedSystem, 16, navigate)}
                            >
                              Expédition
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="vp3d-chip vp3d-chip--primary"
                            onClick={() => navigate('research')}
                          >
                            Recherche
                          </button>
                        )}
                      </div>
                    </>
                  ) : selectedPlanetInSystem ? (
                    (() => {
                      const p = selectedPlanetInSystem;
                      const isMine = p.ownerId === view.playerEmpireId;
                      const owner = view.world.empires[p.ownerId];
                      const rel = playerEmpire.relations[String(p.ownerId)]?.state ?? 'neutral';
                      const debrisAtPos = systemDebris.find((d) => d.position === p.coord.position);
                      return (
                        <>
                          <div className="vp3d-quickbar__info">
                            <strong>
                              1:{p.coord.system}:{p.coord.position} · {p.name} ({isMine ? 'Vous' : owner?.name ?? 'Inconnu'})
                            </strong>
                            <span>
                              {p.minTemp}°C à {p.maxTemp}°C · {isMine ? `Chantier niv. ${p.buildings.shipyard ?? 0}` : relationLabel(rel)}
                              {debrisAtPos ? ` · Débris ${formatResource((debrisAtPos.metal + debrisAtPos.crystal) * 1000)}` : ''}
                            </span>
                          </div>
                          <div className="vp3d-quickbar__actions">
                            {isMine ? (
                              <>
                                <button
                                  type="button"
                                  className="vp3d-chip vp3d-chip--primary"
                                  onClick={() => openFleetPlanet(p.id, 'transport', navigate)}
                                >
                                  Transporter
                                </button>
                                <button
                                  type="button"
                                  className="vp3d-chip"
                                  onClick={() => openFleetPlanet(p.id, 'station', navigate)}
                                >
                                  Stationner
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="vp3d-chip vp3d-chip--primary"
                                  disabled={spyingPlanetId === p.id || probesAvailable < 1 || slotsAvailable < 1}
                                  onClick={() => void launchQuickSpy(p)}
                                >
                                  Espionner
                                </button>
                                <button
                                  type="button"
                                  className="vp3d-chip"
                                  onClick={() => openFleetPlanet(p.id, 'attack', navigate)}
                                >
                                  Attaquer
                                </button>
                                {rel === 'alliance' && (
                                  <button
                                    type="button"
                                    className="vp3d-chip"
                                    onClick={() => openFleetPlanet(p.id, 'transport', navigate)}
                                  >
                                    Transporter
                                  </button>
                                )}
                              </>
                            )}
                            {debrisAtPos && (
                              <button
                                type="button"
                                className="vp3d-chip"
                                onClick={() => openRecycle(p.coord, navigate)}
                              >
                                Recycler
                              </button>
                            )}
                          </div>
                        </>
                      );
                    })()
                  ) : selectedSlot ? (
                    <>
                      <div className="vp3d-quickbar__info">
                        <strong>
                          1:{selectedSystem}:{selectedSlot.position} ·{' '}
                          {selectedSlot.isExpedition
                            ? 'Zone d’expédition'
                            : colonizeSlotProfile(selectedSlot.position).label}
                        </strong>
                        <span>
                          {selectedSlot.isExpedition
                            ? 'Espace profond'
                            : colonizeSlotProfile(selectedSlot.position).bonus}
                        </span>
                      </div>
                      <div className="vp3d-quickbar__actions">
                        <button
                          type="button"
                          className="vp3d-chip vp3d-chip--primary"
                          onClick={() =>
                            openFleetCoord(
                              selectedSlot.isExpedition ? 'expedition' : 'colonize',
                              selectedSystem,
                              selectedSlot.position,
                              navigate,
                            )
                          }
                        >
                          {selectedSlot.isExpedition ? 'Expédition' : 'Coloniser'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="vp3d-quickbar__info">
                        <strong>Système 1:{selectedSystem} · {systemPlanets.length} planète{systemPlanets.length > 1 ? 's' : ''}</strong>
                        <span>Touchez une planète ou un emplacement libre pour agir</span>
                      </div>
                      <div className="vp3d-quickbar__actions">
                        <button
                          type="button"
                          className="vp3d-chip vp3d-chip--primary"
                          onClick={() => openFleetCoord('expedition', selectedSystem, 16, navigate)}
                        >
                          Expédition 16
                        </button>
                      </div>
                    </>
                  )}
                </div>
              }
            />
          </div>

          <aside className={`map3d__panel${panelOpen ? ' is-open' : ' is-collapsed'}`} aria-label="Ordre de mission">
            <div className="map3d__panel-head">
              <div>
                <h3 style={{ margin: 0 }}>
                  Système 1:{selectedSystem}
                </h3>
                <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.8rem' }}>
                  Secteur {selectedSector.code} · {selectedSector.name}
                  {dailySectorSystem === selectedSystem ? ' · ★ Secteur du jour (+20 %)' : ''}
                </p>
              </div>
              <button
                type="button"
                className="btn btn--ghost map3d__panel-toggle"
                aria-expanded={panelOpen}
                onClick={() => setPanelOpen((open) => !open)}
              >
                {panelOpen ? 'Replier' : 'Détails'}
              </button>
            </div>

            {panelOpen && (
              <>
                <form
                  className="map3d__search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleCoordJump();
                  }}
                >
                  <input
                    type="search"
                    aria-label="Aller à une coordonnée ou un empire"
                    placeholder="1:42:7 ou empire…"
                    value={coordQuery}
                    onChange={(e) => setCoordQuery(e.target.value)}
                  />
                  <button type="submit" className="btn btn--ghost">
                    Aller
                  </button>
                </form>

                {!selectedSectorUnlocked && selectedSystem !== dailySectorSystem ? (
                  <div className="map3d__detail">
                    <p style={{ margin: '0 0 8px', fontSize: '0.85rem' }}>
                      <strong>Secteur verrouillé.</strong> {sectorUnlockHint(selectedSector)}.
                    </p>
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => navigate('research')}
                    >
                      Ouvrir Recherche
                    </button>
                  </div>
                ) : (
                  <>
                    {selectedEtas && (
                      <div className="eta-grid" aria-label="Temps de vol estimés">
                        <div className="eta-box">
                          <small>Sonde</small>
                          <strong>{formatDurationPrecise(selectedEtas.probeTravelMs)}</strong>
                        </div>
                        <div className="eta-box">
                          <small>Chasseur</small>
                          <strong>{formatDurationPrecise(selectedEtas.fighterTravelMs)}</strong>
                        </div>
                        <div className="eta-box">
                          <small>Cargo</small>
                          <strong>{formatDurationPrecise(selectedEtas.cargoTravelMs)}</strong>
                        </div>
                      </div>
                    )}

                    <div className="map3d__actions">
                      {sceneMode === 'galaxy' ? (
                        <button
                          type="button"
                          className="btn btn--primary"
                          onClick={() => enterSystem3D(selectedSystem)}
                        >
                          Explorer le système 3D →
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn--ghost"
                          onClick={() => setSceneMode('galaxy')}
                        >
                          ← Retour Galaxie
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => openFleetCoord('expedition', selectedSystem, 16, navigate)}
                      >
                        Expédition pos. 16
                      </button>
                    </div>

                    {/* Slot orbital libre ou expédition cliqué dans la vue Système 3D */}
                    {selectedSlot && (
                      <div className="map3d__detail">
                        {selectedSlot.isExpedition ? (
                          <>
                            <p style={{ margin: '0 0 6px', fontSize: '0.85rem' }}>
                              <strong>Position 16 · Zone d’expédition</strong>
                              {dailySectorSystem === selectedSystem
                                ? ' — Bonus Secteur du jour actif !'
                                : ' — Espace profond (ressources, vaisseaux, reliques).'}
                            </p>
                            <button
                              type="button"
                              className="btn btn--primary"
                              onClick={() => openFleetCoord('expedition', selectedSystem, 16, navigate)}
                            >
                              Lancer une expédition
                            </button>
                          </>
                        ) : (
                          <>
                            <p style={{ margin: '0 0 6px', fontSize: '0.85rem' }}>
                              <strong>
                                1:{selectedSystem}:{selectedSlot.position} ·{' '}
                                {colonizeSlotProfile(selectedSlot.position).label}
                              </strong>
                              <br />
                              <span className="muted">
                                {colonizeSlotProfile(selectedSlot.position).bonus}
                              </span>
                            </p>
                            <button
                              type="button"
                              className="btn btn--primary"
                              onClick={() =>
                                openFleetCoord('colonize', selectedSystem, selectedSlot.position, navigate)
                              }
                            >
                              Coloniser cette position
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {/* Planètes habitées dans ce système */}
                    <div className="map3d__detail">
                      <h4 style={{ margin: '0 0 6px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>
                        Planètes du système ({systemPlanets.length})
                      </h4>
                      {systemPlanets.length === 0 ? (
                        <div>
                          <p className="muted" style={{ margin: '0 0 8px', fontSize: '0.82rem' }}>
                            Système inoccupé — idéal pour fonder une colonie ou lancer une expédition.
                          </p>
                          <button
                            type="button"
                            className="btn btn--ghost"
                            onClick={() => openFleetCoord('colonize', selectedSystem, 7, navigate)}
                          >
                            Coloniser 1:{selectedSystem}:7
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'grid', gap: 8 }}>
                          {systemPlanets.map((p) => {
                            const isMine = p.ownerId === view.playerEmpireId;
                            const owner = view.world.empires[p.ownerId];
                            const rel = playerEmpire.relations[String(p.ownerId)]?.state ?? 'neutral';
                            const intel = playerEmpire.intel[String(p.ownerId)]?.planetsIntel[String(p.id)];
                            const isSelected = selectedPlanetPos === p.coord.position;
                            const debrisAtPos = systemDebris.find((d) => d.position === p.coord.position);
                            const intelText = isMine
                              ? `Chantier niv. ${p.buildings.shipyard ?? 0} · ${Object.values(p.defenses).reduce<number>((s, n) => s + (n ?? 0), 0)} déf.`
                              : intel
                                ? `Scannée ${formatAge(view.world.nowMs - intel.observedAt)} · Puissance ~${formatResource(intel.militaryPower)}`
                                : 'Jamais sondée';
                            return (
                              <div
                                key={p.id}
                                className={`map3d__planet-card${isSelected ? ' is-selected' : ''}`}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                                  <button
                                    type="button"
                                    className="map3d__planet-title"
                                    onClick={() => {
                                      setSelectedPlanetPos(p.coord.position);
                                      setFocusPos(p.coord.position);
                                      setSelectedSlot(null);
                                      if (sceneMode !== 'system') setSceneMode('system');
                                    }}
                                  >
                                    1:{p.coord.system}:{p.coord.position} · {p.name}
                                  </button>
                                  <span className="badge" style={{ flex: 'none', whiteSpace: 'nowrap' }}>
                                    {p.ruined === true ? 'Libre' : isMine ? 'Vous' : relationLabel(rel)}
                                  </span>
                                </div>
                                <p className="muted" style={{ margin: '3px 0 6px', fontSize: '0.78rem' }}>
                                  {owner?.name ?? 'Inconnu'} · {p.minTemp}°C / {p.maxTemp}°C · {intelText}
                                </p>
                                <div className="chips">
                                  {isMine ? (
                                    <>
                                      <button
                                        type="button"
                                        className="btn btn--primary"
                                        onClick={() => openFleetPlanet(p.id, 'transport', navigate)}
                                      >
                                        Transporter
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn--ghost"
                                        onClick={() => openFleetPlanet(p.id, 'station', navigate)}
                                      >
                                        Stationner
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        className="btn btn--primary"
                                        disabled={spyingPlanetId === p.id || probesAvailable < 1 || slotsAvailable < 1}
                                        title={
                                          probesAvailable < 1
                                            ? 'Construisez au moins 1 sonde d’espionnage au Chantier'
                                            : slotsAvailable < 1
                                              ? 'Aucun slot de flotte libre'
                                              : 'Envoyer immédiatement 1 sonde sans quitter la carte'
                                        }
                                        onClick={() => {
                                          void launchQuickSpy(p);
                                        }}
                                      >
                                        {spyingPlanetId === p.id ? 'Envoi…' : 'Espionner'}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn--ghost"
                                        onClick={() => openFleetPlanet(p.id, 'attack', navigate)}
                                      >
                                        Attaquer
                                      </button>
                                      {rel === 'alliance' && (
                                        <button
                                          type="button"
                                          className="btn btn--ghost"
                                          onClick={() => openFleetPlanet(p.id, 'transport', navigate)}
                                        >
                                          Transporter
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="btn btn--ghost"
                                        onClick={() => openCombatSim(navigate)}
                                      >
                                        Simuler
                                      </button>
                                    </>
                                  )}
                                  {debrisAtPos && (
                                    <button
                                      type="button"
                                      className="btn btn--ghost"
                                      onClick={() => openRecycle(p.coord, navigate)}
                                    >
                                      Recycler
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {systemDebris.length > 0 && (
                      <div className="map3d__detail">
                        <h4 style={{ margin: '0 0 6px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>
                          Champs de débris ({systemDebris.length})
                        </h4>
                        <div style={{ display: 'grid', gap: 6 }}>
                          {systemDebris.map((d) => (
                            <div key={`${d.galaxy}:${d.system}:${d.position}`} className="chips" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '0.8rem' }}>
                                Pos. {d.position} · {formatResource(d.metal * 1000)} M / {formatResource(d.crystal * 1000)} C
                              </span>
                              <button
                                type="button"
                                className="btn btn--primary"
                                onClick={() => openRecycle({ galaxy: d.galaxy, system: d.system, position: d.position }, navigate)}
                              >
                                Recycler
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {systemRivalEmpire !== null && (
                      <div className="map3d__detail" aria-label={`Diplomatie avec ${systemRivalEmpire.name}`}>
                        <h4 style={{ margin: '0 0 6px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>
                          Diplomatie — {systemRivalEmpire.name}
                        </h4>
                        {(() => {
                          const relObj = playerEmpire.relations[String(systemRivalEmpire.id)];
                          const relState = relObj?.state ?? 'neutral';
                          const incomingProposal = pendingProposalsByEmpire.get(systemRivalEmpire.id);
                          const outgoingPending =
                            relObj?.proposal?.status === 'pending' &&
                            relObj.proposal.fromId === view.playerEmpireId;
                          return (
                            <>
                              <p className="muted" style={{ margin: '0 0 6px', fontSize: '0.78rem' }}>
                                Relation actuelle : <strong>{relationLabel(relState)}</strong>
                              </p>
                              {diplomacyLock.locked ? (
                                <div>
                                  <p className="muted" style={{ margin: '0 0 6px', fontSize: '0.78rem' }}>
                                    {diplomacyLock.requirement ?? 'Comptoir diplomatique et Diplomatie artificielle requis.'}
                                  </p>
                                  {diplomacyLock.path && (
                                    <button
                                      type="button"
                                      className="btn btn--ghost"
                                      onClick={() => navigate(diplomacyLock.path ?? 'research')}
                                    >
                                      {diplomacyLock.pathLabel ?? 'Aller aux prérequis'}
                                    </button>
                                  )}
                                </div>
                              ) : incomingProposal !== undefined ? (
                                <div className="chips">
                                  <button
                                    type="button"
                                    className="btn btn--primary"
                                    onClick={() => respondDiplomacyProposal(systemRivalEmpire.id, true)}
                                  >
                                    Accepter {incomingProposal.kind === 'peace' ? 'la paix' : 'l’alliance'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn--ghost"
                                    onClick={() => respondDiplomacyProposal(systemRivalEmpire.id, false)}
                                  >
                                    Refuser
                                  </button>
                                </div>
                              ) : outgoingPending ? (
                                <p className="muted" style={{ margin: 0, fontSize: '0.78rem' }}>
                                  Proposition envoyée — en attente de réponse.
                                </p>
                              ) : (
                                <div className="chips">
                                  {(() => {
                                    const actions = availableDiplomacyActions(relState);
                                    return (
                                      <>
                                        {actions.canProposeAlliance && (
                                          <button
                                            type="button"
                                            className="btn btn--primary"
                                            onClick={() => sendDiplomacyCommand(systemRivalEmpire.id, 'proposeAlliance')}
                                          >
                                            Proposer une alliance
                                          </button>
                                        )}
                                        {actions.canProposePeace && (
                                          <button
                                            type="button"
                                            className="btn btn--ghost"
                                            onClick={() => sendDiplomacyCommand(systemRivalEmpire.id, 'proposePeace')}
                                          >
                                            Proposer la paix
                                          </button>
                                        )}
                                        {actions.canDeclareWar && (
                                          <button
                                            type="button"
                                            className="btn btn--danger"
                                            onClick={() => sendDiplomacyCommand(systemRivalEmpire.id, 'declareWar')}
                                          >
                                            Déclarer la guerre
                                          </button>
                                        )}
                                      </>
                                    );
                                  })()}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    )}

                    {systemFleets.length > 0 && (
                      <div className="map3d__detail">
                        <h4 style={{ margin: '0 0 6px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>
                          Flottes en vol ({systemFleets.length})
                        </h4>
                        <ul className="map3d__fleets">
                          {systemFleets.map((f) => {
                            const etaMs =
                              f.status === 'returning' && f.returnAt !== null
                                ? Math.max(0, f.returnAt - view.world.nowMs)
                                : Math.max(0, f.arriveAt - view.world.nowMs);
                            const count = Object.values(f.ships).reduce<number>((s, n) => s + (n ?? 0), 0);
                            return (
                              <li key={f.id}>
                                <span>
                                  {missionLabel(f.mission)} ({count}) → 1:{f.targetCoord.system}:{f.targetCoord.position}
                                  {f.status === 'returning' ? ' (retour)' : ''} · {formatDurationPrecise(etaMs)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </>
                )}

                {/* Suivi global des flottes & explorations du joueur */}
                <div className="map3d__detail" aria-label="Mes flottes et explorations">
                  <h4 style={{ margin: '0 0 6px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>
                    Mes flottes & explorations ({playerActiveFleets.length})
                  </h4>
                  {playerActiveFleets.length === 0 ? (
                    <p className="muted" style={{ margin: 0, fontSize: '0.78rem' }}>
                      Aucune mission en vol actuellement.
                    </p>
                  ) : (
                    <ul className="map3d__fleets">
                      {playerActiveFleets.map((f) => {
                        const etaMs =
                          f.status === 'returning' && f.returnAt !== null
                            ? Math.max(0, f.returnAt - view.world.nowMs)
                            : Math.max(0, f.arriveAt - view.world.nowMs);
                        const shipTotal = Object.values(f.ships).reduce<number>((s, n) => s + (n ?? 0), 0);
                        return (
                          <li key={f.id} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                            <span>
                              {missionLabel(f.mission)} ({shipTotal}) → 1:{f.targetCoord.system}:{f.targetCoord.position}
                              {f.status === 'returning' ? ' (retour)' : ' (aller)'} · {formatDurationPrecise(etaMs)}
                            </span>
                            <button
                              type="button"
                              className="btn btn--ghost"
                              style={{ minHeight: 32, padding: '2px 10px', fontSize: '0.75rem' }}
                              onClick={() => handleSelectSystem(f.targetCoord.system)}
                            >
                              Suivre
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Radar — détection des flottes ennemies en approche */}
                <div className="map3d__detail" aria-label="Radar ennemis en approche">
                  <h4 style={{ margin: '0 0 6px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>
                    Radar — Ennemis en approche
                  </h4>
                  {!hostileDetectionActive ? (
                    <div>
                      <p className="muted" style={{ margin: '0 0 6px', fontSize: '0.78rem' }}>
                        Détection passive inactive. Débloquez <strong>Technologie Espionnage niv. 1</strong> ou construisez une <strong>Phalange de capteur</strong> lunaire pour voir les ennemis arriver.
                      </p>
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => navigate('research')}
                      >
                        Ouvrir Recherche
                      </button>
                    </div>
                  ) : radarIncomingRaids.length === 0 ? (
                    <p className="muted" style={{ margin: 0, fontSize: '0.78rem' }}>
                      Radar actif — Aucune flotte hostile en approche.
                    </p>
                  ) : (
                    <ul className="map3d__fleets">
                      {radarIncomingRaids.map((raid) => {
                        const origin = view.world.planets.find((p) => p.id === raid.originPlanetId);
                        const target = view.world.planets.find((p) => p.id === raid.targetPlanetId);
                        const shipTotal = Object.values(raid.ships).reduce<number>((s, n) => s + (n ?? 0), 0);
                        const etaMs = Math.max(0, raid.arriveAt - view.world.nowMs);
                        const centerSys = origin?.coord.system ?? target?.coord.system ?? homeSystem;
                        return (
                          <li key={raid.id} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                            <span style={{ color: 'var(--red)' }}>
                              Raid 1:{origin?.coord.system ?? '?'} → {target?.name ?? 'Colonie'} ·{' '}
                              {detailedRaidIntel ? `${shipTotal} vx` : 'effectif ? (Espionnage 2)'} ·{' '}
                              {formatDurationPrecise(etaMs)}
                            </span>
                            <button
                              type="button"
                              className="btn btn--ghost"
                              style={{ minHeight: 32, padding: '2px 10px', fontSize: '0.75rem' }}
                              onClick={() => handleSelectSystem(centerSys)}
                            >
                              Centrer
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Accès rapide aux systèmes habités débloqués */}
                <div className="map3d__detail">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <h4 style={{ margin: 0, fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>
                      Empires détectés ({quickJumpTargets.length})
                    </h4>
                    <button
                      type="button"
                      className="btn btn--ghost"
                      style={{ minHeight: 32, padding: '2px 8px', fontSize: '0.75rem' }}
                      onClick={() => setEmpiresOpen((o) => !o)}
                    >
                      {empiresOpen ? 'Masquer' : 'Afficher'}
                    </button>
                  </div>
                  {empiresOpen && (
                    <ul className="map3d__list" style={{ maxHeight: 160, overflowY: 'auto' }}>
                      {quickJumpTargets.map((item) => (
                        <li key={item.system}>
                          <button
                            type="button"
                            className={`btn btn--ghost${selectedSystem === item.system ? ' is-active' : ''}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              width: '100%',
                              justifyContent: 'space-between',
                              gap: 10,
                              fontSize: '0.78rem',
                            }}
                            onClick={() => {
                              handleSelectSystem(item.system);
                              setSceneMode('galaxy');
                            }}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              1:{item.system} · {item.ownerName}
                            </span>
                            <span className="muted" style={{ flex: 'none' }}>{item.rel}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {/* Mode 2D : Répertoire Tactique par secteurs (sans grille de 250 cases) */}
      {viewMode === '2d' && (
        <Panel
          title="Répertoire tactique des secteurs"
          subtitle="Cibles, temps de trajet sonde et actions directes — filtrés sur vos secteurs débloqués."
        >
          <div className="chips" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={`btn ${dirFilter === 'rivals' ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setDirFilter('rivals')}
            >
              Empires rivaux
            </button>
            <button
              type="button"
              className={`btn ${dirFilter === 'mine' ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setDirFilter('mine')}
            >
              Mes planètes
            </button>
            <button
              type="button"
              className={`btn ${dirFilter === 'colonize' ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setDirFilter('colonize')}
            >
              Colonisation
            </button>
            <button
              type="button"
              className={`btn ${dirFilter === 'opportunities' ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setDirFilter('opportunities')}
            >
              Expéditions & Débris
            </button>
            {activeSectorFilter !== 'all' && (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setActiveSectorFilter('all')}
              >
                Tous les secteurs débloqués
              </button>
            )}
            <input
              type="search"
              placeholder="Rechercher coord. ou empire…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ marginLeft: 'auto', minWidth: 200 }}
            />
          </div>

          {(dirFilter === 'rivals' || dirFilter === 'mine') && (
            <div style={{ overflowX: 'auto' }}>
              <table className="table galaxy-table">
                <thead>
                  <tr>
                    <th>Coord.</th>
                    <th>Secteur</th>
                    <th>Propriétaire</th>
                    <th>Relation</th>
                    <th>ETA Sonde</th>
                    <th>Renseignements</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {directoryPlanets.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="muted">
                        Aucune planète dans ce filtre. Débloquez de nouveaux secteurs via Ordinateur ou Astrophysique.
                      </td>
                    </tr>
                  ) : (
                    directoryPlanets.map((p) => {
                      const isMine = p.ownerId === view.playerEmpireId;
                      const owner = view.world.empires[p.ownerId];
                      const rel = playerEmpire.relations[String(p.ownerId)]?.state ?? 'neutral';
                      const sec = sectorForSystem(p.coord.system, totalSystems);
                      const eta = estimateQuickEtas(catalog, research, activePlanet.coord, p.coord);
                      const intel = playerEmpire.intel[String(p.ownerId)]?.planetsIntel[String(p.id)];
                      return (
                        <tr key={p.id}>
                          <td data-label="Coord.">
                            <strong>
                              {p.coord.galaxy}:{p.coord.system}:{p.coord.position}
                            </strong>
                          </td>
                          <td data-label="Secteur">Secteur {sec.code}</td>
                          <td data-label="Propriétaire">{owner?.name ?? 'Inconnu'}</td>
                          <td data-label="Relation">{isMine ? 'Vous' : relationLabel(rel)}</td>
                          <td data-label="ETA sonde">{formatDurationPrecise(eta.probeTravelMs)}</td>
                          <td data-label="Renseignements" className="muted">
                            {isMine
                              ? 'Vision directe'
                              : intel
                                ? formatAge(view.world.nowMs - intel.observedAt)
                                : 'Jamais sondée'}
                          </td>
                          <td data-label="Actions">
                            <div className="chips">
                              <button
                                type="button"
                                className="btn btn--ghost"
                                onClick={() => {
                                  handleSelectSystem(p.coord.system);
                                  setViewMode('3d');
                                  setSceneMode('system');
                                }}
                              >
                                Voir 3D
                              </button>
                              {!isMine && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn--ghost"
                                    disabled={spyingPlanetId === p.id || probesAvailable < 1 || slotsAvailable < 1}
                                    onClick={() => {
                                      void launchQuickSpy(p);
                                    }}
                                  >
                                    Sonde
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn--primary"
                                    onClick={() => openFleetPlanet(p.id, undefined, navigate)}
                                  >
                                    Cibler
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {dirFilter === 'colonize' && (
            <div style={{ overflowX: 'auto' }}>
              <table className="table galaxy-table">
                <thead>
                  <tr>
                    <th>Position libre</th>
                    <th>Secteur</th>
                    <th>Profil</th>
                    <th>Bonus</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {colonizableCandidates.map((slot) => (
                    <tr key={`${slot.system}:${slot.position}`}>
                      <td data-label="Position">
                        <strong>
                          1:{slot.system}:{slot.position}
                        </strong>
                      </td>
                      <td data-label="Secteur">Secteur {slot.sectorCode}</td>
                      <td data-label="Profil">{slot.profile.label}</td>
                      <td data-label="Bonus" className="muted">{slot.profile.bonus}</td>
                      <td data-label="Action">
                        <button
                          type="button"
                          className="btn btn--primary"
                          onClick={() => openFleetCoord('colonize', slot.system, slot.position, navigate)}
                        >
                          Coloniser
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {dirFilter === 'opportunities' && (
            <div style={{ display: 'grid', gap: 12 }}>
              {dailySectorSystem !== null && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 8,
                    border: '1px solid rgba(245, 158, 11, 0.45)',
                    background: 'rgba(245, 158, 11, 0.08)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <div>
                    <strong>★ Secteur du jour : 1:{dailySectorSystem}:16</strong>
                    <p className="muted" style={{ margin: '4px 0 0' }}>
                      Bonus +20 % de butin d’expédition aujourd’hui.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => openFleetCoord('expedition', dailySectorSystem, 16, navigate)}
                  >
                    Lancer expédition
                  </button>
                </div>
              )}

              <div>
                <h3 style={{ margin: '0 0 8px' }}>Champs de débris actifs</h3>
                {view.world.debrisFields.filter((f) => f.metal + f.crystal > 0).length === 0 ? (
                  <p className="muted">Aucun champ de débris détecté pour l’instant.</p>
                ) : (
                  <table className="table galaxy-table">
                    <thead>
                      <tr>
                        <th>Coord.</th>
                        <th>Métal</th>
                        <th>Cristal</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.world.debrisFields
                        .filter((f) => f.metal + f.crystal > 0)
                        .map((f) => (
                          <tr key={`${f.galaxy}:${f.system}:${f.position}`}>
                            <td data-label="Coord.">
                              <strong>
                                {f.galaxy}:{f.system}:{f.position}
                              </strong>
                            </td>
                            <td data-label="Métal">{formatResource(f.metal)}</td>
                            <td data-label="Cristal">{formatResource(f.crystal)}</td>
                            <td data-label="Action">
                              <button
                                type="button"
                                className="btn btn--primary"
                                onClick={() => navigate('fleet')}
                              >
                                Recycler
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </Panel>
      )}

      <Panel title="Sites connus" subtitle="Champs de débris et événements en attente de cette galaxie.">
        {knownDebris.length === 0 && knownEvents.length === 0 ? (
          <EmptyState title="Aucun site connu" />
        ) : (
          <ul className="map3d__list" data-known-sites>
            {knownDebris.map((f) => (
              <li key={`d-${f.galaxy}:${f.system}:${f.position}`} className="site-row">
                <strong className="site-row__coord">{coordLabel(f)}</strong>
                <span className="site-row__what">
                  Débris
                  <span className="chip chip--metal">{formatResource(f.metal * 1000)} métal</span>
                  <span className="chip chip--crystal">{formatResource(f.crystal * 1000)} cristal</span>
                </span>
                <button
                  type="button"
                  className="btn btn--primary site-row__action"
                  onClick={() => openRecycle(f, navigate)}
                >
                  Recycler
                </button>
              </li>
            ))}
            {knownEvents.map((e) => (
              <li key={e.id} className="site-row">
                <strong className="site-row__coord">{coordLabel(e.site)}</strong>
                <span className="site-row__what">
                  {e.template.title}
                  <span className="chip">expire dans {formatDuration(Math.max(0, e.expiresAtMs - view.world.nowMs))}</span>
                </span>
                <button
                  type="button"
                  className="btn btn--primary site-row__action"
                  onClick={() => openRecycle(e.site, navigate)}
                >
                  Recycler
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
