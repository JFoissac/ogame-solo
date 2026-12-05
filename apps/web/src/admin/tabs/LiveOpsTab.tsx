import { useCallback, useState, type ReactNode } from 'react';
import { DEFAULT_GAME_TUNING, ITEMS } from '@ogame/sim';
import {
  adminFetch,
  adminMutate,
  formatGameMs,
  formatInt,
  mutationErrorMessage,
  type AdminCancelEventResponse,
  type AdminCreateEventResponse,
  type AdminEventInput,
  type AdminEventKind,
  type AdminEventView,
  type AdminGiftInput,
  type AdminGiftPayload,
  type AdminGiftView,
  type AdminModifierKind,
  type AdminSendGiftResponse,
  type AdminTuningResponse,
} from '../api.ts';
import { IconPlus, IconRotateCcw } from '../components/icons.tsx';
import { Badge, ConfirmDialog, DataTable, Empty, ErrorBox, Spinner, Toast, type ToastData } from '../components/ui.tsx';
import { useWorldGet } from '../useWorldGet.ts';

/** Forme de `TuningSpec` (packages/sim). */
interface TuningSpec {
  min: number;
  max: number;
  step: number;
  unit: 'pct' | 'days';
  label: string;
}
interface LiveOpsData {
  tuning: Record<string, number>;
  specs: Record<string, TuningSpec>;
  events: AdminEventView[];
  gifts: AdminGiftView[];
  /** Horloge de JEU du monde (`gameMs`) : les bornes d'événement sont des `GameMs`. */
  gameMs: number;
}

const DEFAULTS: Record<string, number> = { ...DEFAULT_GAME_TUNING };
const ITEM_NAMES = new Map(ITEMS.map((item) => [item.id as string, item.name]));
const MAX_ITEM_LINES = 20;

const MULTIPLIER_KEYS = new Set([
  'economyPct',
  'buildSpeedPct',
  'researchSpeedPct',
  'shipyardSpeedPct',
  'fleetSpeedPct',
  'tokenProdPct',
]);

const TUNING_CATEGORIES: readonly { id: string; title: string; keys: readonly string[] }[] = [
  {
    id: 'economy',
    title: 'Économie & Vitesse',
    keys: ['economyPct', 'buildSpeedPct', 'researchSpeedPct', 'shipyardSpeedPct', 'fleetSpeedPct', 'tokenProdPct'],
  },
  {
    id: 'ai',
    title: 'IA & Raids',
    keys: ['aiRaidCooldownPct', 'aiScoutRatePct', 'aiRaidCargoPct', 'directorIncidentCooldownDays', 'aiBluffTolerancePct'],
  },
  {
    id: 'retention',
    title: 'Exploration & Rétention',
    keys: ['calmDayProbPct', 'expeditionAmbushPct', 'rareDropChancePct', 'dailyRewardMultPct'],
  },
];

async function load(base: string): Promise<LiveOpsData> {
  const [tuning, events, gifts, detail] = await Promise.all([
    adminFetch<{ tuning: Record<string, number>; specs: Record<string, TuningSpec> }>(`${base}/tuning`),
    adminFetch<{ events: AdminEventView[] }>(`${base}/events`),
    adminFetch<{ gifts: AdminGiftView[] }>(`${base}/gifts`),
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
const clampSpec = (value: number, spec: TuningSpec) => Math.min(spec.max, Math.max(spec.min, Math.round(value)));

function eventState(event: AdminEventView, now: number): 'à venir' | 'actif' | 'terminé' {
  if (now < event.startsAtMs) return 'à venir';
  return now >= event.endsAtMs ? 'terminé' : 'actif';
}

function giftSummary(p: AdminGiftPayload): string {
  const parts: string[] = [];
  if (p.resources !== undefined) {
    parts.push(
      `ressources ${formatInt(p.resources.metal ?? 0)} / ${formatInt(p.resources.crystal ?? 0)} / ${formatInt(p.resources.deuterium ?? 0)}`,
    );
  }
  if (p.hoursOfProduction !== undefined) parts.push(`${formatInt(p.hoursOfProduction)} h de production`);
  if (p.tokens !== undefined) parts.push(`${formatInt(p.tokens)} tokens`);
  if (p.items !== undefined && p.items.length > 0) {
    parts.push(`objets ${p.items.map((item) => `${ITEM_NAMES.get(item.itemId) ?? item.itemId} ×${item.count}`).join(', ')}`);
  }
  if (p.relics !== undefined) parts.push(`${formatInt(p.relics)} reliques`);
  if (p.fragments !== undefined) parts.push(`${formatInt(p.fragments)} fragments`);
  return parts.length === 0 ? '—' : parts.join(' · ');
}

/** Entier dans [min, max] ou message d'erreur ; `''` = non fourni quand `optional`. */
function parseInt0(raw: string, min: number, max: number, optional = false): number | undefined | string {
  if (raw.trim() === '') return optional ? undefined : 'Valeur requise.';
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    return `Entier de ${formatInt(min)} à ${formatInt(max)} attendu.`;
  }
  return value;
}

type Errors = Record<string, string>;

/** Champ libellé + message d'erreur relié par `aria-describedby`. */
function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  children: (aria: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode;
}) {
  const describedBy = [hint !== undefined ? `${id}-hint` : null, error !== undefined ? `${id}-err` : null]
    .filter((value) => value !== null)
    .join(' ');
  return (
    <div className="adm-field">
      <label htmlFor={id} className="adm-label">
        {label}
      </label>
      {children({ id, 'aria-invalid': error !== undefined, ...(describedBy === '' ? {} : { 'aria-describedby': describedBy }) })}
      {hint !== undefined && (
        <p id={`${id}-hint`} className="adm-stat__hint">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={`${id}-err`} className="adm-field__error">
          {error}
        </p>
      )}
    </div>
  );
}

type Notify = (message: string) => void;

// ——— Tuning ———

function TuningSection({ data, base, notify, reload }: { data: LiveOpsData; base: string; notify: Notify; reload: () => void }) {
  const current = useCallback(
    (key: string, spec: TuningSpec) => data.tuning[key] ?? DEFAULTS[key] ?? spec.min,
    [data.tuning],
  );
  const initialDraft = useCallback(
    () => Object.fromEntries(Object.entries(data.specs).map(([key, spec]) => [key, current(key, spec)])),
    [data.specs, current],
  );
  // Brouillon resynchronisé au rechargement : le parent remonte la section (key = tuning serveur).
  const [draft, setDraft] = useState<Record<string, number>>(initialDraft);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const dirtyKeys = Object.entries(data.specs)
    .filter(([key, spec]) => draft[key] !== undefined && draft[key] !== current(key, spec))
    .map(([key]) => key);

  const applyMultiplierPreset = (targetPct: number) => {
    setDraft((prev) => {
      const next = { ...prev };
      for (const [key, spec] of Object.entries(data.specs)) {
        if (MULTIPLIER_KEYS.has(key)) {
          next[key] = clampSpec(targetPct, spec);
        }
      }
      return next;
    });
  };

  const resetAllToDefaults = () => {
    setDraft((prev) => {
      const next = { ...prev };
      for (const [key, spec] of Object.entries(data.specs)) {
        next[key] = clampSpec(DEFAULTS[key] ?? spec.min, spec);
      }
      return next;
    });
  };

  const updateKey = (key: string, spec: TuningSpec, rawValue: number) => {
    if (!Number.isFinite(rawValue)) return;
    setDraft((prev) => ({ ...prev, [key]: clampSpec(rawValue, spec) }));
  };

  const revertKey = (key: string, spec: TuningSpec) => {
    setDraft((prev) => ({ ...prev, [key]: current(key, spec) }));
  };

  const apply = async () => {
    setConfirming(false);
    setSending(true);
    setFeedback(null);
    try {
      const patch = Object.fromEntries(dirtyKeys.map((key) => [key, draft[key]]));
      await adminMutate<AdminTuningResponse>(`${base}/tuning`, 'POST', { patch });
      notify('Tuning appliqué');
      reload();
    } catch (error) {
      setFeedback(mutationErrorMessage(error));
    } finally {
      setSending(false);
    }
  };

  const knownKeys = new Set(TUNING_CATEGORIES.flatMap((cat) => cat.keys));
  const extraKeys = Object.keys(data.specs).filter((key) => !knownKeys.has(key));
  const groups = [
    ...TUNING_CATEGORIES.map((cat) => ({
      id: cat.id,
      title: cat.title,
      entries: cat.keys
        .filter((key) => Object.hasOwn(data.specs, key))
        .map((key) => [key, data.specs[key]] as const)
        .filter((pair): pair is readonly [string, TuningSpec] => pair[1] !== undefined),
    })),
    ...(extraKeys.length > 0
      ? [
          {
            id: 'other',
            title: 'Autres réglages',
            entries: extraKeys
              .map((key) => [key, data.specs[key]] as const)
              .filter((pair): pair is readonly [string, TuningSpec] => pair[1] !== undefined),
          },
        ]
      : []),
  ].filter((group) => group.entries.length > 0);

  return (
    <section className="adm-panel" aria-labelledby="lo-tuning">
      <header className="adm-panel__head">
        <div>
          <h2 id="lo-tuning" className="adm-h2">
            Tuning
          </h2>
          <p className="adm-meta">Ajustez les paramètres à chaud ; les modifications restent en brouillon avant confirmation.</p>
        </div>
      </header>

      <div className="adm-presets" role="group" aria-label="Presets rapides">
        <span className="adm-presets__label">Presets :</span>
        <button type="button" className="adm-btn adm-btn--sm" disabled={sending} onClick={() => applyMultiplierPreset(100)}>
          Défaut (100 %)
        </button>
        <button type="button" className="adm-btn adm-btn--sm" disabled={sending} onClick={() => applyMultiplierPreset(200)}>
          Rapide (×2)
        </button>
        <button type="button" className="adm-btn adm-btn--sm" disabled={sending} onClick={() => applyMultiplierPreset(400)}>
          Bac à sable (×4)
        </button>
        <button type="button" className="adm-btn adm-btn--sm adm-btn--ghost" disabled={sending} onClick={resetAllToDefaults}>
          <IconRotateCcw />
          <span>Réinitialiser</span>
        </button>
      </div>

      <div className="adm-tuning-categories">
        {groups.map((group) => (
          <div key={group.id}>
            <h3 className="adm-tuning-cat__title">{group.title}</h3>
            <div className="adm-tuning-grid">
              {group.entries.map(([key, spec]) => {
                const serverVal = current(key, spec);
                const value = draft[key] ?? serverVal;
                const isDirty = value !== serverVal;
                const id = `tuning-range-${key}`;
                return (
                  <div
                    key={key}
                    className={`adm-tuning-card ${isDirty ? 'adm-tuning-card--dirty' : ''}`}
                    data-testid={`tuning-${key}`}
                  >
                    <div className="adm-tuning-card__head">
                      <label htmlFor={id} className="adm-tuning-card__title">
                        {isDirty && <span className="adm-dirty-dot" title="Modifié" aria-hidden="true" />}
                        <span>{spec.label}</span>
                      </label>
                      <button
                        type="button"
                        className="adm-btn adm-btn--ghost adm-btn--icon"
                        disabled={!isDirty || sending}
                        aria-label={`Rétablir ${spec.label}`}
                        title={`Rétablir à ${serverVal} ${unit(spec)}`}
                        onClick={() => revertKey(key, spec)}
                      >
                        <IconRotateCcw />
                      </button>
                    </div>
                    <div className="adm-tuning-card__controls">
                      <input
                        id={id}
                        type="range"
                        min={spec.min}
                        max={spec.max}
                        step={spec.step}
                        value={value}
                        disabled={sending}
                        onChange={(event) => updateKey(key, spec, Number(event.target.value))}
                        aria-describedby={`${id}-hint`}
                      />
                      <span className="adm-tuning-card__numwrap">
                        <input
                          type="number"
                          className="adm-input adm-input--compact"
                          min={spec.min}
                          max={spec.max}
                          step={spec.step}
                          value={value}
                          disabled={sending}
                          aria-label={`${spec.label} (valeur)`}
                          onChange={(event) => {
                            if (event.target.value.trim() !== '') {
                              updateKey(key, spec, Number(event.target.value));
                            }
                          }}
                        />
                        <span className="adm-tuning-card__unit">{unit(spec)}</span>
                      </span>
                    </div>
                    <p id={`${id}-hint`} className="adm-stat__hint">
                      min {spec.min} · défaut {DEFAULTS[key] ?? '—'} · max {spec.max} {unit(spec)}
                      {isDirty && ` · actuel ${serverVal}`}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div aria-live="polite">
        {feedback !== null && (
          <p className="adm-field__error" role="alert">
            {feedback}
          </p>
        )}
      </div>

      {dirtyKeys.length > 0 && (
        <div className="adm-actionbar adm-actionbar--floating">
          <span>
            {dirtyKeys.length} réglage{dirtyKeys.length > 1 ? 's' : ''} modifié{dirtyKeys.length > 1 ? 's' : ''}
          </span>
          <button type="button" className="adm-btn" disabled={sending} onClick={() => setDraft(initialDraft())}>
            Annuler
          </button>
          <button type="button" className="adm-btn adm-btn--primary" disabled={sending} onClick={() => setConfirming(true)}>
            {sending ? 'Application…' : 'Appliquer'}
          </button>
        </div>
      )}

      {confirming && (
        <ConfirmDialog
          title="Appliquer le tuning"
          confirmLabel="Confirmer"
          onConfirm={() => void apply()}
          onCancel={() => setConfirming(false)}
        >
          <table className="adm-table">
            <caption className="adm-sr-only">Réglages modifiés</caption>
            <tbody>
              {dirtyKeys.map((key) => {
                const spec = data.specs[key];
                return spec === undefined ? null : (
                  <tr key={key}>
                    <th scope="row">{spec.label}</th>
                    <td className="adm-mono">
                      {current(key, spec)} → {draft[key]} {unit(spec)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ConfirmDialog>
      )}
    </section>
  );
}

// ——— Événements ———

const MODIFIER_LABELS: Record<AdminModifierKind, string> = {
  metalBoost: 'production métal',
  crystalBoost: 'production cristal',
  deuteriumBoost: 'production deutérium',
  energyBoost: 'énergie',
  expeditionLootBoost: "butin d'expédition",
  buildSpeedBoost: 'vitesse de construction',
};
const KIND_LABELS: Record<AdminEventKind, string> = {
  globalModifier: 'Modificateur global',
  sectorDebris: 'Champ de débris',
  sectorPirateNest: 'Nid pirate',
  sectorConvoy: 'Convoi',
};

interface EventDraft {
  kind: AdminEventKind;
  title: string;
  description: string;
  startMin: string;
  durationMin: string;
  modifierKind: AdminModifierKind;
  modifierPct: string;
  galaxy: string;
  system: string;
  position: string;
  journal: boolean;
}
const EMPTY_EVENT: EventDraft = {
  kind: 'globalModifier',
  title: '',
  description: '',
  startMin: '0',
  durationMin: '60',
  modifierKind: 'metalBoost',
  modifierPct: '25',
  galaxy: '',
  system: '',
  position: '',
  journal: true,
};

function buildEvent(draft: EventDraft, gameMs: number): { event: AdminEventInput | null; errors: Errors } {
  const errors: Errors = {};
  const title = draft.title.trim();
  if (title === '') errors['title'] = 'Titre requis.';
  else if (title.length > 80) errors['title'] = '80 caractères maximum.';
  if (draft.description.length > 400) errors['description'] = '400 caractères maximum.';
  const start = parseInt0(draft.startMin, 0, 525_600);
  if (typeof start !== 'number') errors['startMin'] = start ?? 'Valeur requise.';
  const duration = parseInt0(draft.durationMin, 1, 525_600);
  if (typeof duration !== 'number') errors['durationMin'] = duration ?? 'Valeur requise.';
  const event: Partial<AdminEventInput> = {};
  if (draft.kind === 'globalModifier') {
    const pct = parseInt0(draft.modifierPct, 1, 500);
    if (typeof pct !== 'number') errors['modifierPct'] = pct ?? 'Valeur requise.';
    else Object.assign(event, { modifierKind: draft.modifierKind, modifierPct: pct });
  } else {
    const galaxy = parseInt0(draft.galaxy, 1, 99);
    const system = parseInt0(draft.system, 1, 80);
    const position = parseInt0(draft.position, 1, 16);
    if (typeof galaxy !== 'number') errors['galaxy'] = galaxy ?? 'Valeur requise.';
    if (typeof system !== 'number') errors['system'] = system ?? 'Valeur requise.';
    if (typeof position !== 'number') errors['position'] = position ?? 'Valeur requise.';
    if (typeof galaxy === 'number' && typeof system === 'number' && typeof position === 'number') {
      event.targetCoord = { galaxy, system, position };
    }
  }
  if (Object.keys(errors).length > 0 || typeof start !== 'number' || typeof duration !== 'number') {
    return { event: null, errors };
  }
  const startsAtMs = gameMs + start * 60_000;
  return {
    event: {
      kind: draft.kind,
      title,
      description: draft.description,
      startsAtMs,
      endsAtMs: startsAtMs + duration * 60_000,
      journal: draft.journal,
      ...event,
    },
    errors,
  };
}

function eventSummary(event: AdminEventInput): string {
  const span = `de ${formatGameMs(event.startsAtMs)} à ${formatGameMs(event.endsAtMs)}`;
  if (event.kind === 'globalModifier' && event.modifierKind !== undefined) {
    return `Boost ${MODIFIER_LABELS[event.modifierKind]} +${event.modifierPct ?? 0} % ${span}`;
  }
  const c = event.targetCoord;
  return `${KIND_LABELS[event.kind]} en ${c === undefined ? '?' : `${c.galaxy}:${c.system}:${c.position}`} ${span}`;
}

function EventForm({
  open,
  onClose,
  gameMs,
  base,
  notify,
  reload,
}: {
  open: boolean;
  onClose: () => void;
  gameMs: number;
  base: string;
  notify: Notify;
  reload: () => void;
}) {
  const [draft, setDraft] = useState<EventDraft>(EMPTY_EVENT);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState<AdminEventInput | null>(null);
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const set = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) => setDraft((prev) => ({ ...prev, [key]: value }));
  const preview = buildEvent(draft, gameMs).event;
  const bump = (minutes: number) => set('startMin', String((Number(draft.startMin) || 0) + minutes));

  if (!open) return null;

  const submit = () => {
    const built = buildEvent(draft, gameMs);
    setErrors(built.errors);
    if (built.event !== null) setPending(built.event);
  };
  const send = async (event: AdminEventInput) => {
    setPending(null);
    setSending(true);
    setServerError(null);
    try {
      const fresh = await adminFetch<{ world: { gameMs: number } }>(base);
      const shift = fresh.world.gameMs - gameMs;
      const payload =
        shift > 0
          ? { ...event, startsAtMs: event.startsAtMs + shift, endsAtMs: event.endsAtMs + shift }
          : event;
      await adminMutate<AdminCreateEventResponse>(`${base}/events`, 'POST', { event: payload });
      notify('Événement créé');
      setDraft(EMPTY_EVENT);
      onClose();
      reload();
    } catch (error) {
      setServerError(mutationErrorMessage(error));
    } finally {
      setSending(false);
    }
  };
  const sector = draft.kind !== 'globalModifier';

  return (
    <form
      className="adm-form"
      aria-label="Nouvel événement"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field id="evt-kind" label="Type">
        {(aria) => (
          <select className="adm-input" {...aria} value={draft.kind} onChange={(e) => set('kind', e.target.value as AdminEventKind)}>
            <option value="globalModifier">{KIND_LABELS.globalModifier}</option>
            <option value="sectorDebris">{KIND_LABELS.sectorDebris}</option>
            <option value="sectorPirateNest">{KIND_LABELS.sectorPirateNest}</option>
            <option value="sectorConvoy" disabled>
              Convoi — aucun modèle de convoi (reporté)
            </option>
          </select>
        )}
      </Field>
      <Field id="evt-title" label="Titre" error={errors['title']}>
        {(aria) => (
          <input className="adm-input" {...aria} maxLength={80} value={draft.title} onChange={(e) => set('title', e.target.value)} />
        )}
      </Field>
      <Field id="evt-description" label="Description" error={errors['description']}>
        {(aria) => (
          <textarea
            className="adm-input"
            {...aria}
            maxLength={400}
            rows={2}
            value={draft.description}
            onChange={(e) => set('description', e.target.value)}
          />
        )}
      </Field>
      <Field
        id="evt-start"
        label="Début dans (minutes)"
        error={errors['startMin']}
        hint={preview === null ? 'Temps de jeu.' : `Temps de jeu : ${formatGameMs(preview.startsAtMs)} → ${formatGameMs(preview.endsAtMs)}`}
      >
        {(aria) => (
          <div className="adm-field--inline">
            <input
              className="adm-input"
              type="number"
              min={0}
              step={1}
              {...aria}
              value={draft.startMin}
              onChange={(e) => set('startMin', e.target.value)}
            />
            <button type="button" className="adm-btn adm-btn--sm" onClick={() => bump(10)}>
              +10 min
            </button>
            <button type="button" className="adm-btn adm-btn--sm" onClick={() => bump(60)}>
              +1 h
            </button>
          </div>
        )}
      </Field>
      <Field id="evt-duration" label="Durée (minutes)" error={errors['durationMin']}>
        {(aria) => (
          <input
            className="adm-input"
            type="number"
            min={1}
            step={1}
            {...aria}
            value={draft.durationMin}
            onChange={(e) => set('durationMin', e.target.value)}
          />
        )}
      </Field>
      {sector ? (
        <fieldset className="adm-fieldset">
          <legend className="adm-label">Coordonnée cible</legend>
          <div className="adm-form__grid">
            {(
              [
                ['galaxy', 'Galaxie', 99],
                ['system', 'Système', 80],
                ['position', 'Position', 16],
              ] as const
            ).map(([key, label, max]) => (
              <Field key={key} id={`evt-${key}`} label={`${label} (1–${max})`} error={errors[key]}>
                {(aria) => (
                  <input
                    className="adm-input"
                    type="number"
                    min={1}
                    max={max}
                    step={1}
                    {...aria}
                    value={draft[key]}
                    onChange={(e) => set(key, e.target.value)}
                  />
                )}
              </Field>
            ))}
          </div>
          <p className="adm-stat__hint">Le débris et le nid sont calibrés sur 2 h de production du joueur.</p>
        </fieldset>
      ) : (
        <div className="adm-form__grid">
          <Field id="evt-modifier" label="Modificateur">
            {(aria) => (
              <select
                className="adm-input"
                {...aria}
                value={draft.modifierKind}
                onChange={(e) => set('modifierKind', e.target.value as AdminModifierKind)}
              >
                {Object.entries(MODIFIER_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id="evt-pct" label="Bonus (%)" error={errors['modifierPct']}>
            {(aria) => (
              <input
                className="adm-input"
                type="number"
                min={1}
                max={500}
                step={1}
                {...aria}
                value={draft.modifierPct}
                onChange={(e) => set('modifierPct', e.target.value)}
              />
            )}
          </Field>
        </div>
      )}
      <label className="adm-field adm-field--inline">
        <input type="checkbox" checked={draft.journal} onChange={(e) => set('journal', e.target.checked)} />
        Annoncer dans le journal
      </label>
      <p className="adm-meta">Aperçu : {preview === null ? 'formulaire incomplet.' : eventSummary(preview)}</p>
      {serverError !== null && (
        <p className="adm-field__error" role="alert">
          {serverError}
        </p>
      )}
      <div className="adm-dialog__actions">
        <button type="button" className="adm-btn" disabled={sending} onClick={onClose}>
          Fermer
        </button>
        <button type="submit" className="adm-btn adm-btn--primary" disabled={sending}>
          {sending ? 'Création…' : 'Créer'}
        </button>
      </div>
      {pending !== null && (
        <ConfirmDialog title="Créer l'événement" confirmLabel="Confirmer" onConfirm={() => void send(pending)} onCancel={() => setPending(null)}>
          <p>{pending.title}</p>
          <p>{eventSummary(pending)}</p>
        </ConfirmDialog>
      )}
    </form>
  );
}

// ——— Cadeaux ———

interface GiftDraft {
  title: string;
  message: string;
  metal: string;
  crystal: string;
  deuterium: string;
  hours: string;
  tokens: string;
  relics: string;
  fragments: string;
  items: { itemId: string; count: string }[];
}
const EMPTY_GIFT: GiftDraft = {
  title: '',
  message: '',
  metal: '',
  crystal: '',
  deuterium: '',
  hours: '',
  tokens: '',
  relics: '',
  fragments: '',
  items: [],
};
const GIFT_NUMBERS = [
  ['metal', 'Métal', 0, 1e9],
  ['crystal', 'Cristal', 0, 1e9],
  ['deuterium', 'Deutérium', 0, 1e9],
  ['hours', 'Heures de production', 1, 168],
  ['tokens', 'Tokens', 1, 1e6],
  ['relics', 'Reliques', 0, 1000],
  ['fragments', 'Fragments', 0, 10_000],
] as const;

function buildGift(draft: GiftDraft): { gift: AdminGiftInput | null; errors: Errors } {
  const errors: Errors = {};
  const title = draft.title.trim();
  if (title === '') errors['title'] = 'Titre requis.';
  else if (title.length > 80) errors['title'] = '80 caractères maximum.';
  if (draft.message.length > 400) errors['message'] = '400 caractères maximum.';
  const n: Partial<Record<(typeof GIFT_NUMBERS)[number][0], number>> = {};
  for (const [key, , min, max] of GIFT_NUMBERS) {
    const value = parseInt0(draft[key], min, max, true);
    if (typeof value === 'string') errors[key] = value;
    else if (value !== undefined) n[key] = value;
  }
  const items: { itemId: string; count: number }[] = [];
  draft.items.forEach((line, index) => {
    const count = parseInt0(line.count, 1, 1000);
    if (typeof count !== 'number') errors[`item-${index}`] = count ?? 'Valeur requise.';
    else items.push({ itemId: line.itemId, count });
  });
  if (Object.keys(errors).length > 0) return { gift: null, errors };
  const payload: AdminGiftPayload = {};
  if (n.metal !== undefined || n.crystal !== undefined || n.deuterium !== undefined) {
    payload.resources = {
      ...(n.metal === undefined ? {} : { metal: n.metal }),
      ...(n.crystal === undefined ? {} : { crystal: n.crystal }),
      ...(n.deuterium === undefined ? {} : { deuterium: n.deuterium }),
    };
  }
  if (n.hours !== undefined) payload.hoursOfProduction = n.hours;
  if (n.tokens !== undefined) payload.tokens = n.tokens;
  if (items.length > 0) payload.items = items;
  if (n.relics !== undefined) payload.relics = n.relics;
  if (n.fragments !== undefined) payload.fragments = n.fragments;
  return { gift: { title, message: draft.message, payload }, errors };
}

/** Carte « Colis spécial reçu » telle que le joueur la verra. */
function GiftCard({ gift }: { gift: AdminGiftInput }) {
  return (
    <article className="adm-gift-card" aria-label="Aperçu du colis">
      <p className="adm-gift-card__kicker">Colis spécial reçu</p>
      <h3 className="adm-gift-card__title">{gift.title === '' ? 'Sans titre' : gift.title}</h3>
      {gift.message !== '' && <p>{gift.message}</p>}
      <p className="adm-meta">{giftSummary(gift.payload)}</p>
    </article>
  );
}

function GiftForm({
  open,
  onClose,
  base,
  notify,
  reload,
}: {
  open: boolean;
  onClose: () => void;
  base: string;
  notify: Notify;
  reload: () => void;
}) {
  const [draft, setDraft] = useState<GiftDraft>(EMPTY_GIFT);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState<AdminGiftInput | null>(null);
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const set = <K extends keyof GiftDraft>(key: K, value: GiftDraft[K]) => setDraft((prev) => ({ ...prev, [key]: value }));
  const setLine = (index: number, patch: Partial<GiftDraft['items'][number]>) =>
    set(
      'items',
      draft.items.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );

  if (!open) return null;

  const built = buildGift(draft);
  const preview: AdminGiftInput = built.gift ?? { title: draft.title.trim(), message: draft.message, payload: {} };
  const send = async (gift: AdminGiftInput) => {
    setPending(null);
    setSending(true);
    setServerError(null);
    try {
      await adminMutate<AdminSendGiftResponse>(`${base}/gifts`, 'POST', { gift });
      notify('Cadeau envoyé');
      setDraft(EMPTY_GIFT);
      onClose();
      reload();
    } catch (error) {
      setServerError(mutationErrorMessage(error));
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      className="adm-form"
      aria-label="Nouveau cadeau"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setErrors(built.errors);
        if (built.gift !== null) setPending(built.gift);
      }}
    >
      <Field id="gift-title" label="Titre" error={errors['title']}>
        {(aria) => (
          <input className="adm-input" {...aria} maxLength={80} value={draft.title} onChange={(e) => set('title', e.target.value)} />
        )}
      </Field>
      <Field id="gift-message" label="Message" error={errors['message']}>
        {(aria) => (
          <textarea
            className="adm-input"
            {...aria}
            maxLength={400}
            rows={2}
            value={draft.message}
            onChange={(e) => set('message', e.target.value)}
          />
        )}
      </Field>
      <div className="adm-form__grid">
        {GIFT_NUMBERS.map(([key, label, min, max]) => (
          <Field key={key} id={`gift-${key}`} label={label} error={errors[key]} hint={`${formatInt(min)}–${formatInt(max)}, vide = aucun`}>
            {(aria) => (
              <input
                className="adm-input"
                type="number"
                min={min}
                max={max}
                step={1}
                {...aria}
                value={draft[key]}
                onChange={(e) => set(key, e.target.value)}
              />
            )}
          </Field>
        ))}
      </div>
      <fieldset className="adm-fieldset">
        <legend className="adm-label">
          Objets ({draft.items.length}/{MAX_ITEM_LINES})
        </legend>
        {draft.items.map((line, index) => (
          <div key={index} className="adm-field--inline">
            <Field id={`gift-item-${index}`} label={`Objet ${index + 1}`}>
              {(aria) => (
                <select className="adm-input" {...aria} value={line.itemId} onChange={(e) => setLine(index, { itemId: e.target.value })}>
                  {ITEMS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field id={`gift-count-${index}`} label={`Quantité ${index + 1}`} error={errors[`item-${index}`]}>
              {(aria) => (
                <input
                  className="adm-input"
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  {...aria}
                  value={line.count}
                  onChange={(e) => setLine(index, { count: e.target.value })}
                />
              )}
            </Field>
            <button
              type="button"
              className="adm-btn adm-btn--ghost adm-btn--sm"
              aria-label={`Retirer l'objet ${index + 1}`}
              onClick={() =>
                set(
                  'items',
                  draft.items.filter((_, i) => i !== index),
                )
              }
            >
              Retirer
            </button>
          </div>
        ))}
        <button
          type="button"
          className="adm-btn adm-btn--sm"
          disabled={draft.items.length >= MAX_ITEM_LINES}
          onClick={() => set('items', [...draft.items, { itemId: ITEMS[0]?.id ?? '', count: '1' }])}
        >
          Ajouter un objet
        </button>
      </fieldset>
      <GiftCard gift={preview} />
      {serverError !== null && (
        <p className="adm-field__error" role="alert">
          {serverError}
        </p>
      )}
      <div className="adm-dialog__actions">
        <button type="button" className="adm-btn" disabled={sending} onClick={onClose}>
          Fermer
        </button>
        <button type="submit" className="adm-btn adm-btn--primary" disabled={sending}>
          {sending ? 'Envoi…' : 'Envoyer'}
        </button>
      </div>
      {pending !== null && (
        <ConfirmDialog title="Envoyer le cadeau" confirmLabel="Confirmer" onConfirm={() => void send(pending)} onCancel={() => setPending(null)}>
          <GiftCard gift={pending} />
        </ConfirmDialog>
      )}
    </form>
  );
}

// ——— Onglet ———

export function LiveOpsTab({ slug }: { slug: string }) {
  const { data, error, retry } = useWorldGet(slug, load);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [cancelling, setCancelling] = useState<AdminEventView | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [eventOpen, setEventOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const notify = useCallback((message: string) => setToast({ id: Date.now(), message, tone: 'ok' }), []);
  const closeToast = useCallback(() => setToast(null), []);
  if (error !== null) return <ErrorBox error={error} onRetry={retry} />;
  if (data === null) return <Spinner />;
  const now = data.gameMs;
  const base = `/api/admin/worlds/${encodeURIComponent(slug)}`;

  const cancelEvent = async (event: AdminEventView) => {
    setCancelling(null);
    setCancelError(null);
    try {
      await adminMutate<AdminCancelEventResponse>(`${base}/events/${encodeURIComponent(event.id)}`, 'DELETE');
      notify('Événement annulé');
      retry();
    } catch (err) {
      setCancelError(mutationErrorMessage(err));
    }
  };

  return (
    <div className="adm-stack">
      <TuningSection key={JSON.stringify(data.tuning)} data={data} base={base} notify={notify} reload={retry} />

      <div className="adm-two-col">
        <section className="adm-panel" aria-labelledby="lo-events">
          <header className="adm-panel__head">
            <div>
              <h2 id="lo-events" className="adm-h2">
                Événements
              </h2>
              <p className="adm-meta">Boosts globaux et anomalies sectorielles.</p>
            </div>
            {!eventOpen && (
              <button type="button" className="adm-btn adm-btn--sm" onClick={() => setEventOpen(true)}>
                <IconPlus />
                <span>Créer un événement</span>
              </button>
            )}
          </header>
          <EventForm open={eventOpen} onClose={() => setEventOpen(false)} gameMs={now} base={base} notify={notify} reload={retry} />
          {cancelError !== null && (
            <p className="adm-field__error" role="alert">
              {cancelError}
            </p>
          )}
          {data.events.length === 0 ? (
            <Empty message="Aucun événement." />
          ) : (
            <DataTable<AdminEventView>
              caption="Événements admin"
              rows={data.events}
              rowKey={(row) => row.id}
              columns={[
                { key: 'title', header: 'Titre', render: (row) => <strong>{row.title}</strong> },
                { key: 'kind', header: 'Type', render: (row) => KIND_LABELS[row.kind] ?? row.kind },
                {
                  key: 'span',
                  header: 'Fenêtre',
                  mono: true,
                  render: (row) => `${formatGameMs(row.startsAtMs)} → ${formatGameMs(row.endsAtMs)}`,
                },
                {
                  key: 'mod',
                  header: 'Détail',
                  render: (row) =>
                    row.modifierKind !== undefined
                      ? `${MODIFIER_LABELS[row.modifierKind] ?? row.modifierKind} +${row.modifierPct ?? 0} %`
                      : row.targetCoord !== undefined
                        ? `${row.targetCoord.galaxy}:${row.targetCoord.system}:${row.targetCoord.position}`
                        : '—',
                },
                {
                  key: 'state',
                  header: 'État',
                  render: (row) => {
                    const st = eventState(row, now);
                    return <Badge tone={st === 'actif' ? 'ok' : st === 'à venir' ? 'info' : 'muted'}>{st}</Badge>;
                  },
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'right',
                  render: (row) =>
                    eventState(row, now) === 'terminé' ? null : (
                      <button
                        type="button"
                        className="adm-btn adm-btn--ghost adm-btn--sm"
                        aria-label={`Annuler l'événement ${row.title}`}
                        onClick={() => setCancelling(row)}
                      >
                        Annuler
                      </button>
                    ),
                },
              ]}
            />
          )}
          {cancelling !== null && (
            <ConfirmDialog
              title="Annuler l'événement"
              confirmLabel="Annuler l'événement"
              danger
              onConfirm={() => void cancelEvent(cancelling)}
              onCancel={() => setCancelling(null)}
            >
              <p>
                {cancelling.title} ({eventState(cancelling, now)})
              </p>
            </ConfirmDialog>
          )}
        </section>

        <section className="adm-panel" aria-labelledby="lo-gifts">
          <header className="adm-panel__head">
            <div>
              <h2 id="lo-gifts" className="adm-h2">
                Cadeaux
              </h2>
              <p className="adm-meta">Colis spéciaux envoyés dans le journal joueur.</p>
            </div>
            {!giftOpen && (
              <button type="button" className="adm-btn adm-btn--sm" onClick={() => setGiftOpen(true)}>
                <IconPlus />
                <span>Envoyer un cadeau</span>
              </button>
            )}
          </header>
          <GiftForm open={giftOpen} onClose={() => setGiftOpen(false)} base={base} notify={notify} reload={retry} />
          {data.gifts.length === 0 ? (
            <Empty message="Aucun cadeau." />
          ) : (
            <DataTable<AdminGiftView>
              caption="Cadeaux admin"
              rows={data.gifts}
              rowKey={(row) => row.id}
              columns={[
                { key: 'title', header: 'Titre', render: (row) => <strong>{row.title}</strong> },
                { key: 'created', header: 'Créé le', mono: true, render: (row) => formatGameMs(row.createdAtMs) },
                {
                  key: 'claimed',
                  header: 'État',
                  render: (row) =>
                    row.claimedAtMs === null ? (
                      <Badge tone="warn">non réclamé</Badge>
                    ) : (
                      <Badge tone="ok">{`réclamé le ${formatGameMs(row.claimedAtMs)}`}</Badge>
                    ),
                },
                { key: 'content', header: 'Contenu', render: (row) => giftSummary(row.payload) },
              ]}
            />
          )}
        </section>
      </div>
      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}
