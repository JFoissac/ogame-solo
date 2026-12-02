const NBSP = '\u202f';

function group(value: number, digits = 0): string {
  const fixed = value.toFixed(digits).replace('.', ',');
  const [integerPart = '0', decimals] = fixed.split(',');
  const chars = integerPart.split('');
  let out = '';
  for (let i = 0; i < chars.length; i += 1) {
    if (i > 0 && (chars.length - i) % 3 === 0) out += NBSP;
    out += chars[i];
  }
  return decimals === undefined ? out : `${out},${decimals}`;
}

function scaled(value: number, unit: string): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 1;
  return `${group(value, digits)} ${unit}`;
}

/** Milli-unités → unités lisibles (k, M, Md). */
export function formatResource(milli: number): string {
  const units = milli / 1000;
  const abs = Math.abs(units);
  if (abs >= 1_000_000_000) return scaled(units / 1_000_000_000, 'Md');
  if (abs >= 1_000_000) return scaled(units / 1_000_000, 'M');
  if (abs >= 1_000) return scaled(units / 1_000, 'k');
  return group(units);
}

export function formatExactResource(milli: number): string {
  return group(Math.floor(milli / 1000));
}

export function formatRate(milliPerHour: number): string {
  const sign = milliPerHour > 0 ? '+' : '';
  return `${sign}${formatResource(milliPerHour)}/h`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 min';
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 1) return '< 1 min';
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} j ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes.toString().padStart(2, '0')}`;
  return `${minutes} min`;
}

/** Durée courte : secondes sous la minute, puis format habituel. */
export function formatDurationPrecise(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 s';
  const totalSeconds = Math.ceil(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds} s`;
  return formatDuration(ms);
}

/** Âge d'une observation en ms de jeu, en langage court. */
export function formatAge(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return 'date inconnue';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  return `il y a ${days} j`;
}

export function formatGameDate(nowMs: number): string {
  const day = Math.floor(nowMs / 86_400_000);
  const minutes = Math.floor((nowMs % 86_400_000) / 60_000);
  const hh = Math.floor(minutes / 60)
    .toString()
    .padStart(2, '0');
  const mm = (minutes % 60).toString().padStart(2, '0');
  return `J${day} · ${hh}:${mm}`;
}

const PARIS_CLOCK = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Heure de Paris au format 24 h, ex. « 09:05 » (jamais « 24:00 »). */
export function formatParisClock(date: Date): string {
  return PARIS_CLOCK.format(date).replace(/^24:/, '00:');
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)} %`;
}

/** Rendement énergétique : 100 seulement si la production couvre tout ; sinon 99 maximum. */
export function energyPercent(ratio: number): number {
  if (ratio >= 1) return 100;
  return Math.max(0, Math.min(99, Math.floor(ratio * 100)));
}

/** « 1 planète », « 2 planètes » : accord simple sans « (s) ». */
export function plural(count: number, singular: string, pluralForm?: string): string {
  return `${count} ${count > 1 ? (pluralForm ?? `${singular}s`) : singular}`;
}

export function formatWallDate(ms: number): string {
  const date = new Date(ms);
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}
