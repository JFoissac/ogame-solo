import type { ProjectedLabel } from './contracts';

export interface LabelCandidate {
  readonly label: ProjectedLabel;
  /** Plus grand = placé d'abord. */
  readonly priority: number;
}

const LABEL_H = 24;
const GAP = 4;

/** Largeur estimée d'une étiquette (police 11-12 px, pastille + marges). */
export function estimateLabelWidth(label: ProjectedLabel): number {
  const chars = label.title.length + (label.subtitle ? label.subtitle.length + 2 : 0);
  return Math.min(240, chars * 6.4 + 30);
}

/**
 * Place les étiquettes par priorité décroissante et rejette celles dont le
 * rectangle (ancré en bas-centre sur x, y) recoupe un rectangle déjà placé ou
 * sort du cadre utile. Au plus `cap` étiquettes ; la sélection et le survol
 * passent toujours, même au-delà du plafond.
 */
export function placeLabels(
  candidates: readonly LabelCandidate[],
  width: number,
  height: number,
  cap: number,
  insets: { top: number; bottom: number } = { top: 64, bottom: 48 },
): ProjectedLabel[] {
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority);
  const placed: { l: number; r: number; t: number; b: number }[] = [];
  const out: ProjectedLabel[] = [];
  for (const { label } of sorted) {
    const forced = label.selected === true || label.hovered === true;
    if (out.length >= cap && !forced) continue;
    const w = estimateLabelWidth(label);
    let l = label.x - w / 2;
    // Garde l'étiquette entière dans le cadre plutôt que de la perdre au bord.
    l = Math.max(4, Math.min(width - w - 4, l));
    const rect = { l, r: l + w, t: label.y - LABEL_H, b: label.y };
    if (rect.t < insets.top || rect.b > height - insets.bottom) continue;
    const hit = placed.some(
      (p) => rect.l < p.r + GAP && p.l < rect.r + GAP && rect.t < p.b + GAP && p.t < rect.b + GAP,
    );
    if (hit && !forced) continue;
    placed.push(rect);
    out.push(l === label.x - w / 2 ? label : { ...label, x: l + w / 2 });
  }
  return out;
}
