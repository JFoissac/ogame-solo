import type { GameView } from './session/types.ts';

export interface TutorialStep {
  id: string;
  route: string;
  target: string;
  title: string;
  text: string;
  done: (view: GameView) => boolean;
  /** Étape d'observation : un bouton « Suivant » explicite est affiché. */
  manual?: boolean;
}

const KEY_PREFIX = 'hs-tutorial-v1';

export interface TutorialProgress {
  step: number;
  done: boolean;
  skipped: boolean;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'objective',
    route: 'today',
    target: '[data-tour="today-objective"]',
    title: 'Votre empire démarre ici',
    text: 'Vous produisez déjà du métal et du cristal. L’objectif conseillé est affiché en haut de chaque écran.',
    done: () => false,
    manual: true,
  },
  {
    id: 'build',
    route: 'resources',
    target: '[data-tour="build-list"]',
    title: 'Construisez une mine',
    text: 'Cliquez sur « Améliorer » sur la Mine de métal. Chaque niveau augmente la production par heure.',
    done: (view) => playerPlanet(view)?.buildingQueue.length !== 0,
  },
  {
    id: 'research',
    route: 'research',
    target: '[data-tour="research-list"]',
    title: 'Lancez une recherche',
    text: 'Les recherches améliorent tout l’empire. Commencez par Énergie ou Combustion, puis suivez les prérequis affichés.',
    done: (view) => {
      const empire = view.world.empires[view.playerEmpireId];
      return empire?.researchOrder !== null && empire?.researchOrder !== undefined;
    },
  },
  {
    id: 'shipyard',
    route: 'shipyard',
    target: '[data-tour="shipyard-list"]',
    title: 'Construisez un vaisseau',
    text: 'Le chantier construit les vaisseaux. Un vaisseau demande parfois une recherche et un niveau de chantier.',
    done: (view) =>
      playerPlanet(view)?.shipyardQueue.length !== 0 ||
      Object.values(playerPlanet(view)?.ships ?? {}).some((count) => count > 0),
  },
  {
    id: 'fleet',
    route: 'fleet',
    target: '[data-tour="fleet-form"]',
    title: 'Envoyez une mission',
    text: 'Choisissez une mission, une cible et des vaisseaux. Le carburant est débité au départ, la soute limite le transport.',
    done: (view) => view.world.fleets.some((fleet) => fleet.ownerId === view.playerEmpireId),
  },
  {
    id: 'galaxy',
    route: 'galaxy',
    target: '[data-tour="nav-galaxy"]',
    title: 'Explorez la galaxie',
    text: 'La galaxie montre les planètes voisines et leurs propriétaires. Cliquez une cible pour préparer une mission.',
    done: () => false,
    manual: true,
  },
  {
    id: 'reports',
    route: 'reports',
    target: '[data-tour="reports-list"]',
    title: 'Lisez un rapport',
    text: 'Les combats et les missions laissent une trace ici. Ouvrez un rapport pour voir le résultat et les pertes.',
    done: () => false,
    manual: true,
  },
  {
    id: 'help',
    route: 'today',
    target: '[data-tour="nav-help"]',
    title: 'Aide et glossaire',
    text: 'Chaque terme technique est expliqué dans l’aide. Vous pouvez aussi revoir ce tutoriel à tout moment.',
    done: () => false,
    manual: true,
  },
];

export function tutorialKey(seed: number, empireId: number): string {
  return `${KEY_PREFIX}-${seed}-${empireId}`;
}

export function loadTutorial(seed: number, empireId: number): TutorialProgress {
  try {
    const raw = localStorage.getItem(tutorialKey(seed, empireId));
    if (raw === null) return { step: 0, done: false, skipped: false };
    const parsed = JSON.parse(raw) as Partial<TutorialProgress>;
    return {
      step: Number.isInteger(parsed.step) ? Math.max(0, parsed.step as number) : 0,
      done: parsed.done === true,
      skipped: parsed.skipped === true,
    };
  } catch {
    return { step: 0, done: false, skipped: false };
  }
}

export function saveTutorial(seed: number, empireId: number, progress: TutorialProgress): void {
  try {
    localStorage.setItem(tutorialKey(seed, empireId), JSON.stringify(progress));
  } catch {
    /* stockage indisponible : le tutoriel reste utilisable pour la session */
  }
}

export function clearTutorialSkip(): void {
  try {
    localStorage.removeItem('hs-tutorial-skip');
  } catch {
    /* stockage indisponible */
  }
}

export function resetTutorial(seed: number, empireId: number): TutorialProgress {
  const progress: TutorialProgress = { step: 0, done: false, skipped: false };
  saveTutorial(seed, empireId, progress);
  return progress;
}

export function tutorialDisabledByQuery(): boolean {
  try {
    if (localStorage.getItem('hs-tutorial-skip') === '1') return true;
  } catch {
    /* accès localStorage refusé : on regarde l'URL */
  }
  const search = typeof window === 'undefined' ? '' : window.location.search;
  const hashQuery = typeof window === 'undefined' ? '' : window.location.hash.split('?')[1] ?? '';
  return (
    new URLSearchParams(search).get('tutorial') === 'off' ||
    new URLSearchParams(hashQuery).get('tutorial') === 'off'
  );
}

export function nextStepIndex(
  progress: TutorialProgress,
  view: GameView,
  from?: number,
): number {
  let index = Math.min(Math.max(progress.step, from ?? 0), TUTORIAL_STEPS.length);
  while (index < TUTORIAL_STEPS.length) {
    const step = TUTORIAL_STEPS[index];
    if (step === undefined || !step.done(view)) break;
    index += 1;
  }
  return index;
}

function playerPlanet(view: GameView) {
  return view.world.planets.find((planet) => planet.id === view.selectedPlanetId);
}
