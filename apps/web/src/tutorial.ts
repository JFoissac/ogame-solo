import type { GameView } from './session/types.ts';

export interface TutorialStep {
  id: string;
  route: string;
  /** Paramètres d'URL de l'écran (ex. `tab=missions` pour les rapports). */
  query?: string;
  target: string;
  title: string;
  /** Deux phrases maximum. */
  text: string;
  done: (view: GameView) => boolean;
  /** Étape d'observation : un bouton « Suivant » explicite est affiché. */
  manual?: boolean;
}

const KEY_PREFIX = 'hs-tutorial-v1';
let currentTutorialScope: string | null = null;

/**
 * Isole le tutoriel par pseudo. Le joueur par défaut garde la clé historique
 * (scope null) pour ne pas relancer son tutoriel après la bascule multi-pseudos.
 */
export function setTutorialScope(scope: string | null): void {
  currentTutorialScope = scope;
}

export interface TutorialProgress {
  step: number;
  done: boolean;
  skipped: boolean;
  /** Relecture depuis « Revoir le tutoriel » : les étapes défilent sans condition. */
  replay?: boolean;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'objective',
    route: 'today',
    target: '[data-tour="today-objective"]',
    title: 'Votre empire démarre ici',
    text: 'L’objectif conseillé résume la meilleure action du moment. Il change au fil de votre progression.',
    done: () => false,
    manual: true,
  },
  {
    id: 'mine',
    route: 'buildings',
    target: '[data-tour="build-metalMine"]',
    title: 'Améliorez la mine de métal',
    text: 'Cliquez sur « Moderniser ». Pendant le tutoriel, les constructions sont gratuites et prennent 6 s au plus.',
    done: (view) => (playerPlanet(view)?.buildings.metalMine ?? 0) > 3,
  },
  {
    id: 'robotics',
    route: 'buildings',
    target: '[data-tour="build-roboticsFactory"]',
    title: 'Montez l’usine robotique',
    text: 'L’usine robotique 2 débloque le Chantier spatial : améliorez-la deux fois de suite. Chaque ordre prend 6 s au plus et reste gratuit.',
    done: (view) => (playerPlanet(view)?.buildings.roboticsFactory ?? 0) >= 2,
  },
  {
    id: 'shipyard-building',
    route: 'buildings',
    target: '[data-tour="build-shipyard"]',
    title: 'Construisez le Chantier spatial',
    text: 'Le Chantier niveau 1 ouvre la construction de vaisseaux. Il se trouve dans la section Infrastructure.',
    done: (view) => (playerPlanet(view)?.buildings.shipyard ?? 0) >= 1,
  },
  {
    id: 'laboratory',
    route: 'buildings',
    target: '[data-tour="build-researchLab"]',
    title: 'Bâtissez le laboratoire',
    text: 'Le laboratoire débloque les recherches sur la capitale. Montez-le au niveau 1 pour commencer.',
    done: (view) => (playerPlanet(view)?.buildings.researchLab ?? 0) >= 1,
  },
  {
    id: 'energy-research',
    route: 'research',
    target: '[data-tour="research-energyTechnology"]',
    title: 'Recherchez la technologie Énergie',
    text: 'La technologie Énergie ouvre le moteur à combustion. Recherchez-la au laboratoire : pendant le tutoriel, la recherche est gratuite et prend 6 s au plus.',
    done: (view) => (view.world.empires[view.playerEmpireId]?.research.energyTechnology ?? 0) >= 1,
  },
  {
    id: 'combustion-research',
    route: 'research',
    target: '[data-tour="research-combustionDrive"]',
    title: 'Recherchez le moteur à combustion',
    text: 'Le moteur à combustion niveau 1 débloque le chasseur léger. Lancez la recherche : elle est gratuite et prend 6 s au plus pendant le tutoriel.',
    done: (view) => (view.world.empires[view.playerEmpireId]?.research.combustionDrive ?? 0) >= 1,
  },
  {
    id: 'ship',
    route: 'shipyard',
    target: '[data-tour="unit-lightFighter"]',
    title: 'Construisez un chasseur léger',
    text: 'Le Chantier assemble maintenant votre premier vaisseau. Lancez la file : il sort en 6 s au plus pendant le tutoriel.',
    done: (view) => {
      const planet = playerPlanet(view);
      return (
        planet !== undefined &&
        (planet.shipyardQueue.length > 0 ||
          (planet.ships.lightFighter ?? 0) > 0 ||
          Object.values(planet.ships).some((count) => count > 0))
      );
    },
  },
  {
    id: 'mission',
    route: 'fleet',
    target: '[data-tour="fleet-form"]',
    title: 'Envoyez une première mission',
    text: 'Transport est déjà sélectionné ; choisissez une planète voisine, mettez 1 chasseur léger, puis cliquez « Envoyer la flotte » (le bouton reste grisé sans cible). Les champs restent actifs sous le voile.',
    done: (view) => view.world.fleets.some((fleet) => fleet.ownerId === view.playerEmpireId),
  },
  {
    id: 'reports',
    route: 'reports',
    query: 'tab=missions',
    target: '[data-tour="reports-tabs"]',
    title: 'Lisez le rapport de mission',
    text: 'Le rapport de votre flotte arrive dans l’onglet Missions dès qu’elle termine son trajet ; la durée réelle du vol est indiquée dans le formulaire. Vous pouvez terminer le tutoriel maintenant.',
    done: () => false,
    manual: true,
  },
];

/** Vrai tant que le tutoriel guide le joueur : les files sont alors accelerees. */
let assistActive = false;

export function setTutorialAssist(active: boolean): void {
  assistActive = active;
}

export function tutorialAssistActive(): boolean {
  return assistActive;
}

export function tutorialKey(seed: number, empireId: number): string {
  const scope = currentTutorialScope === null ? '' : `${currentTutorialScope}-`;
  return `${KEY_PREFIX}-${scope}${seed}-${empireId}`;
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
      replay: parsed.replay === true,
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
  // Les composants qui dépendent de l'état du tutoriel (popup Cadeau) se
  // mettent à jour sans rechargement, même si localStorage est indisponible.
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hs:tutorial-progress', { detail: progress }));
  }
}

export function clearTutorialSkip(): void {
  try {
    localStorage.removeItem('hs-tutorial-skip');
  } catch {
    /* stockage indisponible */
  }
}

export function resetTutorial(
  seed: number,
  empireId: number,
  replay = true,
): TutorialProgress {
  const progress: TutorialProgress = { step: 0, done: false, skipped: false, replay };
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
