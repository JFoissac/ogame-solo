import { DEFAULT_GAME_TUNING } from '@ogame/sim';
import { adminFetch, formatGameMs, formatInt } from '../api.ts';
import { Badge, DataTable, ErrorBox, Spinner } from '../components/ui.tsx';
import { useWorldGet } from '../useWorldGet.ts';

/** Formes de `TuningSpec`, `AdminEvent` et `AdminGift` (packages/sim). */
interface TuningSpec {
  min: number;
  max: number;
  step: number;
  unit: 'pct' | 'days';
  label: string;
}
interface AdminEvent {
  id: string;
  kind: string;
  title: string;
  startsAtMs: number;
  endsAtMs: number;
  modifierKind?: string;
  modifierPct?: number;
  targetCoord?: { galaxy: number; system: number; position: number };
  journal: boolean;
  spawned?: boolean;
}
interface AdminGift {
  id: string;
  title: string;
  createdAtMs: number;
  claimedAtMs: number | null;
  payload: {
    resources?: { metal?: number; crystal?: number; deuterium?: number };
    hoursOfProduction?: number;
    tokens?: number;
    items?: { itemId: string; count: number }[];
    relics?: number;
    fragments?: number;
  };
}
interface LiveOpsData {
  tuning: Record<string, number>;
  specs: Record<string, TuningSpec>;
  events: AdminEvent[];
  gifts: AdminGift[];
  /** Horloge de JEU du monde (`gameMs`) : les bornes d'événement sont des `GameMs`. */
  gameMs: number;
}

const DEFAULTS: Record<string, number> = { ...DEFAULT_GAME_TUNING };
/** Champs présents dans `GameTuning` mais lus par aucun code (TODO phase 2, D131). */
const NOT_WIRED = new Set(['calmDayProbPct', 'expeditionAmbushPct', 'rareDropChancePct', 'dailyRewardMultPct']);
async function load(base: string): Promise<LiveOpsData> {
  const [tuning, events, gifts, detail] = await Promise.all([
    adminFetch<{ tuning: Record<string, number>; specs: Record<string, TuningSpec> }>(`${base}/tuning`),
    adminFetch<{ events: AdminEvent[] }>(`${base}/events`),
    adminFetch<{ gifts: AdminGift[] }>(`${base}/gifts`),
    // `eventState` compare des `GameMs` : il faut l'horloge de jeu, pas `Date.now()`.
    adminFetch<{ world: { gameMs: number } }>(base),
  ]);
  return {
    tuning: tuning.tuning,
    specs: tuning.specs,
    events: events.events,
    gifts: gifts.gifts,
    gameMs: detail.world.gameMs,
  };
}

const unit = (spec: TuningSpec) => (spec.unit === 'pct' ? '%' : 'j');

function eventState(event: AdminEvent, now: number): string {
  if (now < event.startsAtMs) return 'à venir';
  return now >= event.endsAtMs ? 'terminé' : 'actif';
}

function giftSummary(gift: AdminGift): string {
  const p = gift.payload;
  const parts: string[] = [];
  if (p.resources !== undefined) {
    parts.push(
      `ressources ${formatInt(p.resources.metal ?? 0)} / ${formatInt(p.resources.crystal ?? 0)} / ${formatInt(p.resources.deuterium ?? 0)}`,
    );
  }
  if (p.hoursOfProduction !== undefined) parts.push(`${formatInt(p.hoursOfProduction)} h de production`);
  if (p.tokens !== undefined) parts.push(`${formatInt(p.tokens)} tokens`);
  if (p.items !== undefined && p.items.length > 0) {
    parts.push(`objets ${p.items.map((item) => `${item.itemId}×${item.count}`).join(', ')}`);
  }
  if (p.relics !== undefined) parts.push(`${formatInt(p.relics)} reliques`);
  if (p.fragments !== undefined) parts.push(`${formatInt(p.fragments)} fragments`);
  return parts.length === 0 ? '—' : parts.join(' · ');
}

export function LiveOpsTab({ slug }: { slug: string }) {
  const { data, error, retry } = useWorldGet(slug, load);
  if (error !== null) return <ErrorBox error={error} onRetry={retry} />;
  if (data === null) return <Spinner />;
  const now = data.gameMs;

  return (
    <div className="adm-stack">
      <header className="adm-panel__head">
        <Badge tone="warn">Écriture en phase 5</Badge>
        <p className="adm-meta">
          Sliders, formulaires d'événement et cadeaux seront activés en phase 5 ; cette page ne fait que lire.
        </p>
      </header>

      <section className="adm-panel" aria-labelledby="lo-tuning">
        <h2 id="lo-tuning" className="adm-h2">
          Tuning
        </h2>
        <div className="adm-stats">
          {Object.entries(data.specs).map(([key, spec]) => {
            const value = data.tuning[key] ?? DEFAULTS[key] ?? spec.min;
            const rangeId = `tuning-range-${key}`;
            return (
              <div key={key} className="adm-stat" data-testid={`tuning-${key}`}>
                <p className="adm-stat__label">
                  {spec.label}
                  {NOT_WIRED.has(key) && <Badge tone="warn">non branché</Badge>}
                </p>
                <p className="adm-stat__value">
                  {value} {unit(spec)}
                </p>
                <input
                  type="range"
                  min={spec.min}
                  max={spec.max}
                  step={spec.step}
                  value={value}
                  disabled
                  readOnly
                  aria-label={spec.label}
                  aria-describedby={rangeId}
                />
                <p id={rangeId} className="adm-stat__hint">
                  {spec.min} — {DEFAULTS[key] ?? '—'} — {spec.max} {unit(spec)}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="adm-panel" aria-labelledby="lo-events">
        <h2 id="lo-events" className="adm-h2">
          Événements
        </h2>
        <DataTable<AdminEvent>
          caption="Événements admin"
          rows={data.events}
          rowKey={(row) => row.id}
          empty="Aucun événement."
          columns={[
            { key: 'id', header: 'Id', mono: true },
            { key: 'kind', header: 'Type' },
            { key: 'title', header: 'Titre' },
            { key: 'start', header: 'Début', render: (row) => formatGameMs(row.startsAtMs) },
            { key: 'end', header: 'Fin', render: (row) => formatGameMs(row.endsAtMs) },
            {
              key: 'mod',
              header: 'Modificateur',
              render: (row) => (row.modifierKind === undefined ? '—' : `${row.modifierKind} +${row.modifierPct ?? 0} %`),
            },
            {
              key: 'coord',
              header: 'Coordonnée',
              mono: true,
              render: (row) =>
                row.targetCoord === undefined
                  ? '—'
                  : `${row.targetCoord.galaxy}:${row.targetCoord.system}:${row.targetCoord.position}`,
            },
            { key: 'journal', header: 'Journal', render: (row) => (row.journal ? 'oui' : 'non') },
            { key: 'spawned', header: 'Spawné', render: (row) => (row.spawned === true ? 'oui' : 'non') },
            { key: 'state', header: 'État', render: (row) => eventState(row, now) },
          ]}
        />
      </section>

      <section className="adm-panel" aria-labelledby="lo-gifts">
        <h2 id="lo-gifts" className="adm-h2">
          Cadeaux
        </h2>
        <DataTable<AdminGift>
          caption="Cadeaux admin"
          rows={data.gifts}
          rowKey={(row) => row.id}
          empty="Aucun cadeau."
          columns={[
            { key: 'id', header: 'Id', mono: true },
            { key: 'title', header: 'Titre' },
            { key: 'created', header: 'Créé le', render: (row) => formatGameMs(row.createdAtMs) },
            {
              key: 'claimed',
              header: 'Réclamé le',
              render: (row) => (row.claimedAtMs === null ? '—' : formatGameMs(row.claimedAtMs)),
            },
            { key: 'content', header: 'Contenu', render: giftSummary },
          ]}
        />
      </section>
    </div>
  );
}
