import { useEffect, useMemo, useState, type JSX } from 'react';
import { catalog, DEFENSE_IDS, SHIP_IDS, type DefenseId, type ShipId } from '@ogame/data';
import {
  createRng,
  resolveCombat,
  zeroDefenses,
  zeroResearch,
  zeroShips,
  type CombatResult,
  type DefenseCounts,
  type ShipCounts,
} from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { unitName } from '../labels.ts';
import { Panel } from './ui.tsx';

/** Flotte et défenses observées par un rapport d'espionnage. */
export interface CombatSimPrefill {
  label: string;
  ships: Partial<Record<ShipId, number>>;
  defenses: Partial<Record<DefenseId, number>>;
}

type Counts = Partial<Record<ShipId | DefenseId, number>>;

function toShips(counts: Counts): ShipCounts {
  const ships = zeroShips();
  for (const id of SHIP_IDS) ships[id] = Math.max(0, Math.floor(counts[id] ?? 0));
  return ships;
}

function toDefenses(counts: Counts): DefenseCounts {
  const defenses = zeroDefenses();
  for (const id of DEFENSE_IDS) defenses[id] = Math.max(0, Math.floor(counts[id] ?? 0));
  return defenses;
}

function losses(record: Record<string, number>, ids: readonly string[]): string[] {
  return ids
    .filter((id) => (record[id] ?? 0) > 0)
    .map((id) => `${unitName(id)} -${record[id]}`);
}

/**
 * Simulateur de combat hors partie : il appelle `resolveCombat` avec la même
 * graine et les mêmes entrées que le serveur, sans modifier le monde.
 */
export function CombatSim({ prefill }: { prefill: CombatSimPrefill | null }): JSX.Element {
  const { view } = useGame();
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const [attacker, setAttacker] = useState<Counts>({});
  const [defender, setDefender] = useState<Counts>({});
  const [defenses, setDefenses] = useState<Counts>({});
  const [seed, setSeed] = useState('42');
  const [result, setResult] = useState<CombatResult | null>(null);
  const [runs, setRuns] = useState(0);

  useEffect(() => {
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- resynchronise le formulaire quand la planète change */
    setAttacker(planet === undefined ? {} : { ...planet.ships });
    setResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seule l'identité de la planète compte
  }, [planet?.id]);

  useEffect(() => {
    if (prefill === null) return;
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- préremplissage demandé par le rapport d'espionnage */
    setDefender({ ...prefill.ships });
    setDefenses({ ...prefill.defenses });
    setResult(null);
  }, [prefill]);

  const research = view.world.empires[view.playerEmpireId]?.research ?? zeroResearch();
  const totalAttacker = useMemo(
    () => SHIP_IDS.reduce((sum, id) => sum + Math.max(0, attacker[id] ?? 0), 0),
    [attacker],
  );
  const totalDefender = useMemo(
    () =>
      SHIP_IDS.reduce((sum, id) => sum + Math.max(0, defender[id] ?? 0), 0) +
      DEFENSE_IDS.reduce((sum, id) => sum + Math.max(0, defenses[id] ?? 0), 0),
    [defender, defenses],
  );

  const run = (): void => {
    const parsedSeed = Number.parseInt(seed, 10);
    const next = resolveCombat(
      catalog,
      { ships: toShips(attacker), research },
      {
        ships: toShips(defender),
        defenses: toDefenses(defenses),
        research: zeroResearch(),
      },
      createRng(Number.isFinite(parsedSeed) ? parsedSeed : 42),
    );
    setResult(next);
    setRuns((value) => value + 1);
  };

  const field = (
    counts: Counts,
    onChange: (next: Counts) => void,
    ids: readonly (ShipId | DefenseId)[],
  ): JSX.Element => (
    <div className="combat-sim__grid">
      {ids.map((id) => (
        <label key={id} className="combat-sim__field">
          <span>{unitName(id)}</span>
          <input
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            value={counts[id] ?? 0}
            onChange={(event) => {
              const value = Number.parseInt(event.target.value, 10);
              onChange({ ...counts, [id]: Number.isFinite(value) ? Math.max(0, value) : 0 });
            }}
          />
        </label>
      ))}
    </div>
  );

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <Panel
        title="Simulateur de combat"
        subtitle="Hors partie : aucun vaisseau réel n'est engagé et le monde n'est pas modifié."
      >
        <div className="combat-sim">
          <div className="combat-sim__side">
            <h3>Votre flotte</h3>
            <p className="small muted">
              {planet === undefined ? 'Planète absente.' : `Depuis ${planet.name}.`} Recherches
              actuelles appliquées ({totalAttacker} vaisseau{totalAttacker > 1 ? 'x' : ''}).
            </p>
            {field(attacker, setAttacker, SHIP_IDS)}
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setAttacker(planet === undefined ? {} : { ...planet.ships })}
            >
              Reprendre ma flotte actuelle
            </button>
          </div>
          <div className="combat-sim__side">
            <h3>Défenseur simulé</h3>
            <p className="small muted">
              {prefill === null
                ? 'Vide : saisissez la flotte et les défenses à tester.'
                : `Prérempli depuis « ${prefill.label} ».`}{' '}
              Recherches défenseur supposées nulles (inconnues du rapport).
            </p>
            {field(defender, setDefender, SHIP_IDS)}
            <h4>Défenses</h4>
            {field(defenses, setDefenses, DEFENSE_IDS)}
          </div>
        </div>
        <div className="chips" style={{ marginTop: 12 }}>
          <label className="combat-sim__seed">
            <span>Graine</span>
            <input
              type="number"
              step={1}
              value={seed}
              onChange={(event) => setSeed(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn btn--primary"
            onClick={run}
            disabled={totalAttacker === 0 || totalDefender === 0}
          >
            Lancer la simulation
          </button>
          <span className="small muted">
            {totalDefender === 0
              ? 'Ajoutez au moins une cible.'
              : 'Même graine et mêmes entrées = même résultat, à l’unité près.'}
          </span>
        </div>
      </Panel>
      {result === null ? null : (
        <Panel title={`Résultat (essai ${runs})`} subtitle="Aucune conséquence sur la partie.">
          <p>
            <strong>
              {result.winner === 'attacker'
                ? 'Victoire attaquant'
                : result.winner === 'defender'
                  ? 'Victoire défenseur'
                  : 'Match nul'}
            </strong>{' '}
            · {result.rounds} round{result.rounds > 1 ? 's' : ''} · {result.shots} tirs
          </p>
          <div className="combat-sim__grid">
            <div>
              <h4>Vos pertes</h4>
              {losses(result.attackerShipsLost, SHIP_IDS).length === 0 ? (
                <p className="small muted">Aucune.</p>
              ) : (
                <ul className="espionage-list">
                  {losses(result.attackerShipsLost, SHIP_IDS).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h4>Pertes défenseur</h4>
              <ul className="espionage-list">
                {[
                  ...losses(result.defenderShipsLost, SHIP_IDS),
                  ...losses(result.defenderDefensesLost, DEFENSE_IDS),
                ].map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="small muted">
            Débris : {result.debris.metal} métal · {result.debris.crystal} cristal. Valeur détruite :
            {' '}
            {Math.round(result.lossValue.attacker)} (vous) contre{' '}
            {Math.round(result.lossValue.defender)} (défenseur).
          </p>
        </Panel>
      )}
    </div>
  );
}
