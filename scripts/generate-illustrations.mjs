import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const OUT = resolve('apps/web/public/assets/illustrations');
mkdirSync(OUT, { recursive: true });

const C = {
  sky0: '#040812',
  sky1: '#0a1828',
  metal: '#8ba3bf',
  metalHi: '#d6e4f5',
  metalLo: '#3a5573',
  dark: '#12243d',
  darker: '#081120',
  cyan: '#4fd8ff',
  amber: '#ffb547',
  green: '#7dffc4',
  violet: '#b58cff',
  red: '#ff6b5e',
  gold: '#ffd479',
  ice: '#9fe8ff',
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const P = (pts, fill, extra = '') => `<polygon points="${pts}" fill="${fill}" ${extra}/>`;
const R = (x, y, w, h, fill, extra = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
const E = (cx, cy, rx, ry, fill, extra = '') =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" ${extra}/>`;
const Cc = (cx, cy, r, fill, extra = '') =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" ${extra}/>`;
const L = (x1, y1, x2, y2, stroke, w = 2, extra = '') =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${w}" ${extra}/>`;
const D = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const S = (d, stroke, w = 2, extra = '') =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" ${extra}/>`;

const glow = (cx, cy, r, color, op = 0.5) =>
  Cc(cx, cy, r, color, `opacity="${op}" filter="url(#blur)"`);
const light = (cx, cy, r, color, op = 0.9) =>
  Cc(cx, cy, r, color, `opacity="${op}"`) + Cc(cx, cy, r * 2.4, color, `opacity="0.18"`);

function isoBox(cx, cy, w, h, d, top = '#2a4a6e', left = '#12243d', right = '#1d3a5c') {
  const tw = w / 2;
  const td = d / 2;
  return (
    P(`${cx - tw},${cy} ${cx},${cy - td} ${cx + tw},${cy} ${cx},${cy + td}`, top) +
    P(`${cx - tw},${cy} ${cx},${cy + td} ${cx},${cy + td + h} ${cx - tw},${cy + h}`, left) +
    P(`${cx + tw},${cy} ${cx},${cy + td} ${cx},${cy + td + h} ${cx + tw},${cy + h}`, right)
  );
}

function cyl(cx, cy, w, h, top = '#3a5573', side = '#12243d') {
  return (
    R(cx - w / 2, cy, w, h, side) +
    E(cx, cy + h, w / 2, w / 6, side) +
    E(cx, cy, w / 2, w / 6, top) +
    R(cx - w / 2, cy, w, h * 0.16, '#ffffff', 'opacity="0.06"')
  );
}

function dome(cx, cy, r, fill = 'url(#hull)', extra = '') {
  return D(`M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy} Z`, fill, extra);
}

function windows(x, y, n, gap, color = C.cyan, r = 1.2) {
  let out = '';
  for (let i = 0; i < n; i++) out += Cc(x + i * gap, y, r, color, 'opacity="0.9"');
  return out;
}

function scene(id, title, accent, body, opts = {}) {
  const { planet = true, horizon = 150, grid = false } = opts;
  const r = rng(hash(id));
  let stars = '';
  for (let i = 0; i < 26; i++) {
    const x = Math.round(r() * 320);
    const y = Math.round(r() * 120);
    const rad = 0.35 + r() * 0.9;
    stars += Cc(x, y, rad.toFixed(2), '#e6f1ff', `opacity="${(0.25 + r() * 0.5).toFixed(2)}"`);
  }
  const planetSvg = planet
    ? Cc(272, 42, 16, 'url(#planet)') +
      Cc(272, 42, 16, 'none', `stroke="${C.metalLo}" stroke-width="1" opacity="0.6"`) +
      D('M258,34 A16,16 0 0 0 284,50 A18,18 0 0 1 258,34 Z', '#040812', 'opacity="0.55"')
    : '';
  const gridSvg = grid
    ? `<g opacity="0.16" stroke="${accent}" stroke-width="0.6">${[0, 1, 2, 3, 4, 5, 6]
        .map((i) => L(0, 80 + i * 18, 320, 80 + i * 18, accent, 0.6))
        .join('')}${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
        .map((i) => L(i * 28, 80, i * 28, 200, accent, 0.6))
        .join('')}</g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" role="img" aria-labelledby="title">
<title id="title">${esc(title)}</title>
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.sky0}"/><stop offset="1" stop-color="${C.sky1}"/></linearGradient>
<radialGradient id="neb" cx="50%" cy="45%" r="72%"><stop offset="0" stop-color="${accent}" stop-opacity="0.20"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
<linearGradient id="hull" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f5378"/><stop offset="1" stop-color="#12243d"/></linearGradient>
<linearGradient id="accent" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="${accent}" stop-opacity="0.25"/></linearGradient>
<radialGradient id="planet" cx="35%" cy="28%" r="78%"><stop offset="0" stop-color="#4a7fae"/><stop offset="0.55" stop-color="#1b3a5c"/><stop offset="1" stop-color="#081120"/></radialGradient>
<radialGradient id="vig" cx="50%" cy="50%" r="75%"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.38"/></radialGradient>
<filter id="blur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>
<rect width="320" height="200" fill="url(#sky)"/>
<ellipse cx="160" cy="108" rx="190" ry="100" fill="url(#neb)"/>
${stars}
${planetSvg}
<path d="M0 ${horizon} Q80 ${horizon - 13} 160 ${horizon - 4} T320 ${horizon - 9} V200 H0 Z" fill="#07101d"/>
<path d="M0 ${horizon} Q80 ${horizon - 13} 160 ${horizon - 4} T320 ${horizon - 9}" fill="none" stroke="${accent}" stroke-opacity="0.20" stroke-width="2"/>
${gridSvg}
${body}
<rect width="320" height="200" fill="url(#vig)"/>
</svg>`;
}

function write(file, svg) {
  if (!svg.includes('viewBox="0 0 320 200"')) throw new Error(`viewBox ${file}`);
  if (!svg.includes('role="img"')) throw new Error(`role ${file}`);
  if (!svg.includes('<title')) throw new Error(`title ${file}`);
  if (svg.includes('<script')) throw new Error(`script ${file}`);
  if (svg.length > 11800) throw new Error(`too big ${file} ${svg.length}`);
  writeFileSync(resolve(OUT, `${file}.svg`), svg, 'utf8');
}

/* ------------------------------------------------------------------ */
/* BÂTIMENTS                                                          */
/* ------------------------------------------------------------------ */

const buildings = {
  'building-metal-mine': ['Mine de métal', C.amber, () => [
    P('126,142 238,112 248,121 136,151', '#2a4a6e'),
    L(136, 151, 238, 121, C.metal, 2),
    L(160, 142, 160, 158, C.metalLo, 3),
    L(204, 130, 204, 148, C.metalLo, 3),
    L(90, 150, 120, 64, C.metal, 7),
    L(150, 150, 120, 64, C.metal, 7),
    L(99, 128, 141, 128, C.metalLo, 3),
    L(105, 108, 135, 108, C.metalLo, 3),
    L(111, 88, 129, 88, C.metalLo, 3),
    L(120, 64, 120, 46, C.metal, 3),
    Cc(120, 64, 14, '#0d1b2c', `stroke="${C.cyan}" stroke-width="3"`),
    L(120, 50, 120, 78, C.metal, 2),
    L(106, 64, 134, 64, C.metal, 2),
    L(110, 54, 130, 74, C.metal, 2),
    L(130, 54, 110, 74, C.metal, 2),
    light(120, 64, 3.2, C.amber, 0.95),
    P('240,150 262,126 286,150', '#2a4a6e'),
    P('246,150 262,134 278,150', '#8ba3bf'),
    Cc(252, 144, 2, C.amber),
    Cc(268, 146, 1.6, C.amber),
    windows(150, 138, 4, 8, C.amber, 1.2),
    light(90, 150, 2.6, C.amber),
    light(150, 150, 2.6, C.amber),
  ].join('')],
  'building-crystal-mine': ['Mine de cristal', C.cyan, () => [
    P('62,150 96,104 112,150', '#12304a'),
    P('96,150 128,72 154,150', 'url(#accent)'),
    P('136,150 166,92 194,150', '#1d5a7a'),
    P('176,150 206,110 232,150', '#2f8fc4'),
    P('86,150 106,118 122,150', '#9fe8ff', 'opacity="0.55"'),
    P('122,150 136,96 150,150', '#bff4ff', 'opacity="0.35"'),
    L(64, 150, 64, 118, C.metal, 4),
    L(64, 118, 96, 104, C.metal, 3),
    Cc(64, 118, 6, '#0d1b2c', `stroke="${C.cyan}" stroke-width="2"`),
    light(64, 118, 2.4, C.cyan),
    L(232, 150, 250, 124, C.metal, 4),
    L(250, 124, 270, 150, C.metal, 4),
    Cc(250, 124, 7, '#0d1b2c', `stroke="${C.cyan}" stroke-width="2"`),
    light(250, 124, 2.6, C.cyan),
    Cc(200, 140, 1.6, C.ice), Cc(212, 146, 1.2, C.ice), Cc(76, 144, 1.4, C.ice),
  ].join('')],
  'building-deuterium-synth': ['Synthétiseur de deutérium', C.ice, () => [
    Cc(96, 112, 24, 'url(#hull)', `stroke="${C.metalLo}" stroke-width="2"`),
    Cc(96, 112, 24, 'none', `stroke="${C.ice}" stroke-width="1" opacity="0.5"`),
    Cc(160, 104, 30, 'url(#hull)', `stroke="${C.metalLo}" stroke-width="2"`),
    Cc(160, 104, 30, 'none', `stroke="${C.ice}" stroke-width="1" opacity="0.5"`),
    Cc(224, 116, 22, 'url(#hull)', `stroke="${C.metalLo}" stroke-width="2"`),
    L(96, 136, 96, 152, C.metal, 4),
    L(160, 134, 160, 152, C.metal, 4),
    L(224, 138, 224, 152, C.metal, 4),
    S('M120,110 C136,96 144,96 160,104', C.ice, 3, 'opacity="0.7"'),
    S('M190,108 C204,104 210,108 224,116', C.ice, 3, 'opacity="0.7"'),
    Cc(96, 106, 7, C.ice, 'opacity="0.22"'),
    Cc(160, 96, 9, C.ice, 'opacity="0.22"'),
    Cc(224, 110, 6, C.ice, 'opacity="0.22"'),
    windows(150, 100, 3, 10, C.ice, 1.2),
    windows(88, 108, 2, 8, C.ice, 1),
    P('40,150 70,138 100,150 130,140 160,150 190,138 220,150 250,140 280,150', '#0b1c2b'),
    Cc(130, 146, 1.4, C.ice), Cc(190, 146, 1.4, C.ice), Cc(250, 146, 1.2, C.ice),
  ].join('')],
  'building-solar-plant': ['Centrale solaire', C.gold, () => [
    light(270, 44, 12, C.gold, 0.45),
    Cc(270, 44, 8, C.gold),
    ...[0, 1, 2, 3].map((i) => {
      const x = 52 + i * 54;
      const y = 122 - i * 4;
      return (
        P(`${x},${y} ${x + 34},${y - 20} ${x + 46},${y - 2} ${x + 12},${y + 18}`, '#1b3a5c', `stroke="${C.gold}" stroke-width="1.5"`) +
        L(x + 6, y - 2, x + 40, y - 18, C.gold, 1, 'opacity="0.5"') +
        L(x + 12, y + 6, x + 46, y - 10, C.gold, 1, 'opacity="0.5"') +
        L(x + 22, y + 12, x + 22, y + 28, C.metal, 3)
      );
    }).join(''),
    L(52, 150, 52, 146, C.metal, 3),
    L(214, 138, 214, 150, C.metal, 3),
    windows(120, 144, 3, 12, C.gold, 1.1),
  ].join('')],
  'building-fusion-reactor': ['Réacteur à fusion', C.violet, () => [
    Cc(160, 106, 34, 'url(#hull)', `stroke="${C.violet}" stroke-width="2"`),
    Cc(160, 106, 34, C.violet, 'opacity="0.12"'),
    Cc(160, 106, 18, C.violet, 'opacity="0.35" filter="url(#blur)"'),
    Cc(160, 106, 10, '#f4e8ff'),
    E(160, 106, 62, 20, 'none', `stroke="${C.violet}" stroke-width="2" opacity="0.55" transform="rotate(-14 160 106)"`),
    E(160, 106, 52, 14, 'none', `stroke="${C.cyan}" stroke-width="1.5" opacity="0.45" transform="rotate(18 160 106)"`),
    L(126, 106, 86, 106, C.metal, 5),
    L(86, 106, 86, 150, C.metal, 4),
    L(194, 106, 234, 106, C.metal, 5),
    L(234, 106, 234, 150, C.metal, 4),
    P('70,150 86,136 102,150', '#1d3a5c'),
    P('218,150 234,136 250,150', '#1d3a5c'),
    windows(146, 138, 4, 9, C.violet, 1.2),
  ].join('')],
  'building-metal-storage': ['Stockage de métal', C.amber, () => [
    ...[88, 152, 216].map((x, i) => (
      cyl(x, 96 + i * 4, 46, 44, '#4a6580', '#16293f') +
      E(x, 108 + i * 4, 23, 5, C.amber, 'opacity="0.35"') +
      E(x, 122 + i * 4, 23, 5, C.amber, 'opacity="0.25"')
    )).join(''),
    L(110, 116, 130, 116, C.metal, 4),
    L(174, 120, 194, 120, C.metal, 4),
    P('60,150 78,140 96,150 114,142 132,150 150,142 168,150 186,142 204,150 222,142 240,150', '#1b2f45'),
    windows(140, 140, 4, 12, C.amber, 1.1),
  ].join('')],
  'building-crystal-storage': ['Stockage de cristal', C.cyan, () => [
    ...[108, 200].map((x) => (
      dome(x, 150, 44, 'url(#hull)', `stroke="${C.metalLo}" stroke-width="2"`) +
      S(`M${x - 44},150 A44,44 0 0 1 ${x + 44},150`, C.cyan, 1.5, 'opacity="0.35"') +
      windows(x - 18, 124, 4, 12, C.cyan, 1.3)
    )).join(''),
    R(140, 128, 28, 22, '#16293f', `stroke="${C.metalLo}" stroke-width="2"`),
    Cc(154, 136, 4, C.cyan, 'opacity="0.7"'),
    P('50,150 70,140 90,150 110,144 130,150 150,144 170,150 190,144 210,150 230,144 250,150', '#0d1e30'),
  ].join('')],
  'building-deuterium-tank': ['Réservoir de deutérium', C.ice, () => [
    Cc(160, 104, 40, 'url(#hull)', `stroke="${C.metalLo}" stroke-width="2"`),
    Cc(160, 104, 40, 'none', `stroke="${C.ice}" stroke-width="1.5" opacity="0.45"`),
    Cc(160, 94, 22, C.ice, 'opacity="0.12" filter="url(#blur)"'),
    E(160, 104, 40, 12, 'none', `stroke="${C.ice}" stroke-width="1" opacity="0.5"`),
    L(120, 104, 84, 104, C.metal, 5),
    L(84, 104, 84, 150, C.metal, 4),
    L(200, 104, 236, 104, C.metal, 5),
    L(236, 104, 236, 150, C.metal, 4),
    Cc(84, 104, 7, '#0d1b2c', `stroke="${C.ice}" stroke-width="2"`),
    Cc(236, 104, 7, '#0d1b2c', `stroke="${C.ice}" stroke-width="2"`),
    windows(148, 96, 3, 12, C.ice, 1.2),
    P('60,150 80,140 100,150 120,142 140,150 160,142 180,150 200,142 220,150 240,142 260,150', '#0b1c2b'),
  ].join('')],
  'building-robotics': ['Usine robotique', C.amber, () => [
    isoBox(160, 128, 96, 22, 22, '#2a4a6e', '#12243d', '#1d3a5c'),
    P('112,128 208,128 208,118 112,118', '#0d1b2c'),
    L(130, 118, 130, 78, C.metal, 6),
    L(130, 78, 158, 66, C.metal, 6),
    L(158, 66, 178, 92, C.metal, 5),
    Cc(130, 78, 5, C.amber),
    Cc(158, 66, 5, C.amber),
    P('174,88 184,84 190,96 180,100', C.metalHi),
    L(196, 118, 196, 86, C.metal, 6),
    L(196, 86, 220, 74, C.metal, 6),
    L(220, 74, 238, 100, C.metal, 5),
    Cc(196, 86, 5, C.amber),
    Cc(220, 74, 5, C.amber),
    P('232,96 242,92 248,104 238,108', C.metalHi),
    Cc(180, 112, 8, '#1b3a5c', `stroke="${C.amber}" stroke-width="2"`),
    L(180, 104, 180, 120, C.amber, 1, 'opacity="0.6"'),
    light(244, 100, 2, C.amber),
    light(150, 66, 1.6, C.amber),
  ].join('')],
  'building-shipyard': ['Chantier spatial', C.cyan, () => [
    L(74, 150, 74, 54, C.metal, 6),
    L(246, 150, 246, 54, C.metal, 6),
    L(74, 54, 246, 54, C.metal, 5),
    L(74, 80, 246, 80, C.metalLo, 2),
    L(94, 54, 94, 150, C.metalLo, 2),
    L(226, 54, 226, 150, C.metalLo, 2),
    P('108,120 190,108 232,120 190,132', '#2f5378'),
    P('190,108 232,120 232,126 190,116', '#12243d'),
    P('108,120 190,132 190,138 108,126', '#0d1b2c'),
    Cc(150, 118, 5, C.cyan, 'opacity="0.5"'),
    Cc(180, 114, 4, C.cyan, 'opacity="0.4"'),
    L(120, 120, 120, 150, C.metalLo, 3),
    L(210, 120, 210, 150, C.metalLo, 3),
    windows(84, 96, 2, 10, C.cyan, 1.2),
    windows(238, 96, 2, 10, C.cyan, 1.2),
    light(74, 54, 2.4, C.cyan),
    light(246, 54, 2.4, C.cyan),
    P('60,150 80,140 100,150 120,142 140,150 160,142 180,150 200,142 220,150 240,142 260,150', '#0b1c2b'),
  ].join('')],
  'building-laboratory': ['Laboratoire de recherche', C.violet, () => [
    dome(160, 150, 52, 'url(#hull)', `stroke="${C.metalLo}" stroke-width="2"`),
    S('M108,150 A52,52 0 0 1 212,150', C.violet, 1.5, 'opacity="0.4"'),
    R(120, 116, 80, 34, '#0d1b2c', `stroke="${C.violet}" stroke-width="1.5" opacity="0.8"`),
    windows(132, 128, 5, 13, C.violet, 1.3),
    L(190, 112, 226, 64, C.metal, 6),
    Cc(226, 64, 8, '#0d1b2c', `stroke="${C.violet}" stroke-width="2"`),
    Cc(226, 64, 4, C.violet),
    L(160, 98, 160, 74, C.metal, 3),
    Cc(160, 74, 3, C.violet),
    S('M150,70 A14,14 0 0 1 170,70', C.violet, 1.5, 'opacity="0.6"'),
    Cc(160, 150, 3, C.violet, 'opacity="0.8"'),
  ].join('')],
  'building-nanite': ['Usine de nanites', C.green, () => [
    P('160,70 196,90 196,130 160,150 124,130 124,90', '#16293f', `stroke="${C.green}" stroke-width="2"`),
    P('160,82 184,96 184,124 160,138 136,124 136,96', '#0a1626', `stroke="${C.green}" stroke-width="1" opacity="0.6"`),
    Cc(160, 110, 10, C.green, 'opacity="0.7" filter="url(#blur)"'),
    Cc(160, 110, 5, '#d8fff0'),
    ...[[110, 78], [206, 76], [96, 118], [224, 116], [120, 150], [200, 150], [160, 60]].map(([x, y]) =>
      Cc(x, y, 2, C.green, 'opacity="0.8"') + L(x, y, 160, 110, C.green, 0.8, 'opacity="0.25"')
    ).join(''),
    L(124, 90, 96, 70, C.green, 1.2, 'opacity="0.5"'),
    L(196, 90, 224, 70, C.green, 1.2, 'opacity="0.5"'),
    P('60,150 80,140 100,150 120,142 140,150 160,142 180,150 200,142 220,150 240,142 260,150', '#0b1c2b'),
  ].join('')],
  'building-terraformer': ['Terraformeur', C.green, () => [
    Cc(160, 102, 38, 'url(#planet)', `stroke="${C.green}" stroke-width="1.5"`),
    E(160, 102, 62, 16, 'none', `stroke="${C.green}" stroke-width="2" opacity="0.45" transform="rotate(-18 160 102)"`),
    S('M126,88 C140,74 180,74 194,88', C.green, 3, 'opacity="0.6"'),
    S('M126,116 C140,130 180,130 194,116', C.green, 3, 'opacity="0.6"'),
    L(160, 40, 160, 64, C.metal, 3),
    P('148,40 172,40 166,50 154,50', C.metalHi),
    L(150, 46, 120, 72, C.green, 1.5, 'opacity="0.7"'),
    L(170, 46, 200, 72, C.green, 1.5, 'opacity="0.7"'),
    Cc(120, 72, 2, C.green), Cc(200, 72, 2, C.green),
    windows(140, 98, 3, 12, C.green, 1.2),
    P('60,150 80,140 100,150 120,142 140,150 160,142 180,150 200,142 220,150 240,142 260,150', '#0b1c2b'),
  ].join('')],
  'building-missile-silo': ['Silo de missiles', C.red, () => [
    isoBox(160, 142, 90, 12, 26, '#2a4a6e', '#12243d', '#1d3a5c'),
    P('122,132 198,132 190,120 130,120', '#0d1b2c'),
    P('124,120 142,120 138,72 130,72', '#3a5573'),
    P('146,120 164,120 160,62 152,62', '#3a5573'),
    P('168,120 186,120 182,78 174,78', '#3a5573'),
    P('130,72 138,72 136,60 132,60', C.red),
    P('152,62 160,62 158,50 154,50', C.red),
    P('174,78 182,78 180,68 176,68', C.red),
    Cc(136, 60, 2, C.red), Cc(158, 50, 2, C.red), Cc(180, 68, 2, C.red),
    L(120, 142, 120, 150, C.metal, 3),
    L(200, 142, 200, 150, C.metal, 3),
    windows(146, 136, 3, 14, C.red, 1.1),
    light(160, 142, 2.4, C.red),
  ].join('')],
  'building-alliance-depot': ['Dépôt d’alliance', C.amber, () => [
    isoBox(160, 120, 110, 28, 26, '#2a4a6e', '#12243d', '#1d3a5c'),
    P('112,120 208,120 208,104 112,104', '#0d1b2c'),
    P('124,120 196,120 196,110 124,110', C.amber, 'opacity="0.18"'),
    windows(134, 114, 4, 14, C.amber, 1.2),
    P('108,150 124,136 140,150', '#3a5573'),
    P('180,150 196,136 212,150', '#3a5573'),
    R(90, 132, 18, 14, '#1d3a5c', `stroke="${C.amber}" stroke-width="1.5"`),
    R(96, 126, 18, 14, '#2a4a6e', `stroke="${C.amber}" stroke-width="1.5"`),
    R(214, 134, 16, 12, '#1d3a5c', `stroke="${C.amber}" stroke-width="1.5"`),
    light(160, 108, 2.6, C.amber),
    P('60,150 80,140 100,150 120,142 140,150 160,142 180,150 200,142 220,150 240,142 260,150', '#0b1c2b'),
  ].join('')],
  'building-lunar-base': ['Base lunaire', C.ice, () => [
    Cc(280, 40, 10, 'url(#planet)', `stroke="${C.metalLo}" stroke-width="1"`),
    P('0,150 Q80,118 160,132 T320,126 V200 H0 Z', '#1a2230'),
    dome(150, 148, 44, 'url(#hull)', `stroke="${C.metalLo}" stroke-width="2"`),
    S('M106,148 A44,44 0 0 1 194,148', C.ice, 1.5, 'opacity="0.4"'),
    windows(132, 126, 3, 14, C.ice, 1.2),
    R(196, 132, 34, 18, '#16293f', `stroke="${C.metalLo}" stroke-width="2"`),
    Cc(213, 138, 4, C.ice, 'opacity="0.6"'),
    L(200, 132, 226, 132, C.ice, 1, 'opacity="0.4"'),
    Cc(80, 154, 2, C.ice, 'opacity="0.5"'), Cc(240, 158, 1.6, C.ice, 'opacity="0.4"'),
    Cc(60, 170, 1.4, C.ice, 'opacity="0.3"'),
  ].join('')],
  'building-sensor-phalanx': ['Phalange de capteurs', C.cyan, () => [
    isoBox(160, 148, 54, 10, 18, '#2a4a6e', '#12243d', '#1d3a5c'),
    L(160, 148, 160, 104, C.metal, 6),
    E(160, 92, 46, 18, '#1d3a5c', `stroke="${C.cyan}" stroke-width="2"`),
    E(160, 92, 32, 11, '#0d1b2c', `stroke="${C.cyan}" stroke-width="1.5"`),
    L(160, 92, 196, 76, C.metal, 3),
    Cc(196, 76, 4, C.cyan),
    S('M206,60 A46,46 0 0 1 246,92', C.cyan, 1.5, 'opacity="0.55"'),
    S('M214,50 A58,58 0 0 1 262,92', C.cyan, 1.2, 'opacity="0.35"'),
    S('M222,40 A70,70 0 0 1 278,92', C.cyan, 1, 'opacity="0.2"'),
    Cc(160, 92, 5, C.cyan, 'opacity="0.7" filter="url(#blur)"'),
    windows(146, 138, 3, 12, C.cyan, 1.1),
  ].join('')],
  'building-jump-gate': ['Porte spatiale', C.violet, () => [
    E(160, 100, 62, 46, 'none', `stroke="${C.violet}" stroke-width="8" opacity="0.9"`),
    E(160, 100, 62, 46, 'none', `stroke="${C.cyan}" stroke-width="2" opacity="0.6"`),
    E(160, 100, 46, 32, C.violet, 'opacity="0.12" filter="url(#blur)"'),
    E(160, 100, 40, 27, 'none', `stroke="${C.violet}" stroke-width="1.5" opacity="0.5"`),
    P('100,146 116,120 116,150 100,150', '#1d3a5c'),
    P('220,146 204,120 204,150 220,150', '#1d3a5c'),
    L(116, 120, 116, 150, C.metal, 4),
    L(204, 120, 204, 150, C.metal, 4),
    Cc(160, 100, 6, C.violet, 'opacity="0.6" filter="url(#blur)"'),
    ...[[160, 54], [160, 146], [98, 100], [222, 100]].map(([x, y]) => Cc(x, y, 2.4, C.violet)),
    windows(150, 138, 3, 10, C.violet, 1.1),
  ].join('')],
};

for (const [file, [title, accent, draw]] of Object.entries(buildings)) {
  write(file, scene(file, title, accent, draw()));
}

/* ------------------------------------------------------------------ */
/* RECHERCHES                                                         */
/* ------------------------------------------------------------------ */

const researchSymbols = {
  energyTechnology: (a) => D('M160,76 L142,112 L156,112 L150,144 L178,104 L163,104 Z', a),
  laserTechnology: (a) =>
    L(126, 110, 194, 110, a, 3) + Cc(160, 110, 12, 'none', `stroke="${a}" stroke-width="2"`) + Cc(160, 110, 4, a),
  ionTechnology: (a) =>
    Cc(160, 110, 9, a) + S('M140,96 C154,104 154,116 140,124', a, 2) + S('M180,96 C166,104 166,116 180,124', a, 2),
  hyperspaceTechnology: (a) =>
    S('M160,110 C160,88 190,88 190,110 C190,132 130,132 130,110 C130,94 150,88 160,96', a, 3),
  plasmaTechnology: (a) =>
    Cc(160, 110, 14, a, 'opacity="0.35"') + Cc(160, 110, 8, a) + S('M138,110 A22,10 0 0 1 182,110', a, 2),
  combustionDrive: (a) =>
    P('144,96 176,96 170,124 150,124', a) + P('150,124 170,124 164,142 156,142', '#ffb547') + Cc(160, 132, 4, '#ffe9a8'),
  impulseDrive: (a) =>
    P('144,92 176,92 170,122 150,122', a) + P('150,122 170,122 166,144 154,144', '#4fd8ff') + Cc(160, 134, 4, '#d8f8ff'),
  hyperspaceDrive: (a) =>
    Cc(160, 110, 6, a) + E(160, 110, 18, 8, 'none', `stroke="${a}" stroke-width="2"`) + E(160, 110, 28, 13, 'none', `stroke="${a}" stroke-width="1.5" opacity="0.6"`),
  espionageTechnology: (a) =>
    D('M128,110 C146,90 174,90 192,110 C174,130 146,130 128,110 Z', 'none', `stroke="${a}" stroke-width="2"`) + Cc(160, 110, 7, a) + Cc(160, 110, 3, '#0a1626'),
  computerTechnology: (a) =>
    R(144, 94, 32, 32, 'none', `stroke="${a}" stroke-width="2"`) + R(152, 102, 16, 16, a) +
    [0, 1, 2].map((i) => L(140, 100 + i * 10, 144, 100 + i * 10, a, 2) + L(176, 100 + i * 10, 180, 100 + i * 10, a, 2)).join(''),
  astrophysics: (a) =>
    Cc(160, 110, 14, a) + E(160, 110, 28, 10, 'none', `stroke="${a}" stroke-width="1.5" opacity="0.6"`) + Cc(184, 104, 3, a),
  intergalacticResearchNetwork: (a) =>
    [[160, 88], [136, 124], [184, 124]].map(([x, y]) => Cc(x, y, 6, a)).join('') +
    L(160, 88, 136, 124, a, 1.5) + L(160, 88, 184, 124, a, 1.5) + L(136, 124, 184, 124, a, 1.5),
  gravitonTechnology: (a) =>
    Cc(160, 110, 18, '#050a14', `stroke="${a}" stroke-width="3"`) + E(160, 110, 28, 7, 'none', `stroke="${a}" stroke-width="2" opacity="0.7"`),
  weaponsTechnology: (a) =>
    Cc(160, 110, 20, 'none', `stroke="${a}" stroke-width="1.5"`) + L(140, 110, 180, 110, a, 1.5) + L(160, 90, 160, 130, a, 1.5) + P('160,100 166,116 160,113 154,116', a),
  shieldingTechnology: (a) =>
    D('M160,84 L186,94 L184,118 C182,132 170,140 160,144 C150,140 138,132 136,118 L134,94 Z', 'none', `stroke="${a}" stroke-width="2.5"`),
  armourTechnology: (a) =>
    P('136,94 184,94 180,108 140,108', a) + P('140,112 180,112 176,126 144,126', a, 'opacity="0.7"') + P('144,130 176,130 172,142 148,142', a, 'opacity="0.45"'),
};

const research = {
  energyTechnology: ['Technologie Énergie', C.amber],
  laserTechnology: ['Technologie Laser', C.red],
  ionTechnology: ['Technologie Ion', C.cyan],
  hyperspaceTechnology: ['Technologie Hyperespace', C.violet],
  plasmaTechnology: ['Technologie Plasma', C.violet],
  combustionDrive: ['Moteur à combustion', C.amber],
  impulseDrive: ['Moteur à impulsion', C.cyan],
  hyperspaceDrive: ['Moteur hyperespace', C.violet],
  espionageTechnology: ['Technologie Espionnage', C.cyan],
  computerTechnology: ['Technologie Ordinateur', C.green],
  astrophysics: ['Astrophysique', C.amber],
  intergalacticResearchNetwork: ['Réseau de recherche intergalactique', C.green],
  gravitonTechnology: ['Technologie Graviton', C.violet],
  weaponsTechnology: ['Technologie Armes', C.red],
  shieldingTechnology: ['Technologie Bouclier', C.cyan],
  armourTechnology: ['Technologie Blindage', C.metalHi],
};

for (const [id, [title, accent]] of Object.entries(research)) {
  const body = [
    E(160, 110, 70, 26, 'none', `stroke="${accent}" stroke-width="1" opacity="0.25" transform="rotate(-12 160 110)"`),
    E(160, 110, 54, 54, 'none', `stroke="${accent}" stroke-width="1" opacity="0.15"`),
    P('160,64 202,88 202,132 160,156 118,132 118,88', 'url(#hull)', `stroke="${accent}" stroke-width="2"`),
    P('160,74 192,92 192,128 160,146 128,128 128,92', '#0a1626', `stroke="${accent}" stroke-width="1" opacity="0.5"`),
    researchSymbols[id](accent),
    ...[0, 1, 2, 3].map((i) => Cc(118 + i * 28, 170, 1.5, accent, 'opacity="0.5"')).join(''),
  ].join('');
  write(`research-${id}`, scene(`research-${id}`, title, accent, body, { planet: false }));
}

/* ------------------------------------------------------------------ */
/* VAISSEAUX                                                          */
/* ------------------------------------------------------------------ */

function engine(x, y, color = C.cyan, scale = 1) {
  return (
    glow(x - 10 * scale, y, 12 * scale, color, 0.55) +
    P(`${x},${y - 7 * scale} ${x - 22 * scale},${y} ${x},${y + 7 * scale}`, color, 'opacity="0.8"') +
    Cc(x - 4 * scale, y, 3 * scale, '#ffffff', 'opacity="0.8"')
  );
}

const ships = {
  'ship-small-cargo': ['Petit transporteur', C.cyan, () => [
    engine(96, 112, C.cyan, 0.8),
    P('120,100 196,92 232,108 196,124 120,120', '#2f5378'),
    P('120,100 196,92 196,108 120,112', '#3f6a92'),
    P('196,108 232,108 196,124', '#12243d'),
    R(132, 96, 22, 12, '#0d1b2c', `stroke="${C.cyan}" stroke-width="1"`),
    windows(160, 104, 3, 10, C.cyan, 1.2),
    L(150, 120, 150, 132, C.metalLo, 2), L(180, 118, 180, 130, C.metalLo, 2),
    P('150,132 170,132 164,140 156,140', C.metalLo),
  ].join('')],
  'ship-large-cargo': ['Grand transporteur', C.cyan, () => [
    engine(80, 110, C.cyan, 1.1),
    P('92,94 232,84 274,108 232,132 92,122', '#2f5378'),
    P('92,94 232,84 232,104 92,112', '#3f6a92'),
    P('232,104 274,108 232,132', '#12243d'),
    R(110, 94, 34, 14, '#0d1b2c', `stroke="${C.cyan}" stroke-width="1"`),
    R(150, 92, 30, 14, '#0d1b2c', `stroke="${C.cyan}" stroke-width="1"`),
    R(186, 90, 30, 14, '#0d1b2c', `stroke="${C.cyan}" stroke-width="1"`),
    windows(120, 102, 6, 20, C.cyan, 1),
    L(140, 122, 140, 136, C.metalLo, 2), L(210, 120, 210, 134, C.metalLo, 2),
  ].join('')],
  'ship-colony': ['Vaisseau de colonisation', C.green, () => [
    engine(86, 112, C.green, 1.1),
    P('100,96 218,88 262,108 218,128 100,120', '#2f5378'),
    P('100,96 218,88 218,104 100,112', '#3f6a92'),
    dome(160, 96, 26, 'url(#hull)', `stroke="${C.green}" stroke-width="1.5"`),
    windows(130, 100, 4, 14, C.green, 1.2),
    L(140, 120, 140, 134, C.metalLo, 2), L(200, 118, 200, 132, C.metalLo, 2),
    Cc(244, 108, 4, C.green, 'opacity="0.7"'),
  ].join('')],
  'ship-recycler': ['Recycleur', C.amber, () => [
    engine(96, 110, C.amber, 0.9),
    P('116,98 208,90 236,108 208,126 116,118', '#2f5378'),
    P('116,98 208,90 208,104 116,110', '#3f6a92'),
    P('236,108 260,92 268,98 244,112', C.metal, 'opacity="0.9"'),
    P('236,108 260,124 268,118 244,104', C.metal, 'opacity="0.9"'),
    P('254,94 270,88 266,98 252,102', C.metalHi),
    P('254,122 270,128 266,118 252,114', C.metalHi),
    windows(140, 102, 3, 12, C.amber, 1.1),
  ].join('')],
  'ship-probe': ['Sonde espionne', C.cyan, () => [
    engine(120, 110, C.cyan, 0.6),
    P('140,104 214,98 242,110 214,122 140,116', '#2f5378'),
    Cc(214, 110, 7, '#0d1b2c', `stroke="${C.cyan}" stroke-width="2"`),
    Cc(214, 110, 3, C.cyan),
    L(160, 104, 160, 88, C.metal, 2),
    Cc(160, 86, 2.4, C.cyan),
    S('M150,80 A14,14 0 0 1 170,80', C.cyan, 1.2, 'opacity="0.6"'),
  ].join('')],
  'ship-satellite': ['Satellite solaire', C.gold, () => [
    R(148, 96, 24, 28, '#2f5378', `stroke="${C.metalLo}" stroke-width="1.5"`),
    P('96,92 140,92 140,112 96,112', '#1b3a5c', `stroke="${C.gold}" stroke-width="1.5"`),
    P('180,92 224,92 224,112 180,112', '#1b3a5c', `stroke="${C.gold}" stroke-width="1.5"`),
    L(104, 100, 132, 100, C.gold, 1, 'opacity="0.6"'), L(104, 106, 132, 106, C.gold, 1, 'opacity="0.6"'),
    L(188, 100, 216, 100, C.gold, 1, 'opacity="0.6"'), L(188, 106, 216, 106, C.gold, 1, 'opacity="0.6"'),
    Cc(160, 110, 6, C.gold, 'opacity="0.5"'),
    L(160, 96, 160, 82, C.metal, 2), Cc(160, 80, 2.4, C.gold),
  ].join('')],
  'ship-crawler': ['Rampeur', C.amber, () => [
    P('128,104 192,104 208,118 192,132 128,132 112,118', '#2f5378', `stroke="${C.metalLo}" stroke-width="1.5"`),
    Cc(160, 118, 9, '#0d1b2c', `stroke="${C.amber}" stroke-width="2"`),
    Cc(160, 118, 3, C.amber),
    ...[
      [120, 132, 100, 150], [140, 132, 132, 154], [180, 132, 188, 154], [200, 132, 220, 150],
    ].map(([x1, y1, x2, y2]) => L(x1, y1, x2, y2, C.metal, 3)).join(''),
    windows(146, 110, 3, 12, C.amber, 1),
  ].join('')],
  'ship-pathfinder': ['Éclaireur', C.violet, () => [
    engine(100, 110, C.violet, 0.8),
    P('118,108 224,96 258,110 224,124 118,112', '#2f5378'),
    P('118,108 224,96 224,106 118,112', '#3f6a92'),
    P('190,98 210,82 222,86 204,102', C.metal),
    P('190,122 210,138 222,134 204,118', C.metal),
    Cc(224, 110, 5, '#0d1b2c', `stroke="${C.violet}" stroke-width="1.5"`),
    windows(150, 106, 3, 12, C.violet, 1.1),
  ].join('')],
  'ship-light-fighter': ['Chasseur léger', C.cyan, () => [
    engine(112, 110, C.cyan, 0.7),
    P('128,110 220,98 248,110 220,122', '#2f5378'),
    P('180,104 198,88 210,92 196,108', C.metal),
    P('180,116 198,132 210,128 196,112', C.metal),
    Cc(220, 110, 4, C.cyan, 'opacity="0.8"'),
    windows(150, 108, 2, 10, C.cyan, 1),
  ].join('')],
  'ship-heavy-fighter': ['Chasseur lourd', C.cyan, () => [
    engine(100, 110, C.cyan, 0.9),
    P('116,108 222,94 258,110 222,126 116,112', '#2f5378'),
    P('170,100 192,78 212,84 198,104', C.metal),
    P('170,120 192,142 212,136 198,116', C.metal),
    Cc(222, 110, 5, '#0d1b2c', `stroke="${C.cyan}" stroke-width="1.5"`),
    windows(140, 106, 3, 12, C.cyan, 1.1),
    L(240, 110, 256, 110, C.cyan, 2),
  ].join('')],
  'ship-cruiser': ['Croiseur', C.cyan, () => [
    engine(88, 110, C.cyan, 1.1),
    P('102,104 226,92 270,110 226,128 102,116', '#2f5378'),
    P('102,104 226,92 226,106 102,112', '#3f6a92'),
    P('190,96 214,76 230,82 210,102', C.metal),
    P('190,124 214,144 230,138 210,118', C.metal),
    R(140, 100, 30, 12, '#0d1b2c', `stroke="${C.cyan}" stroke-width="1"`),
    windows(180, 104, 3, 12, C.cyan, 1.1),
    L(250, 110, 268, 110, C.cyan, 2),
  ].join('')],
  'ship-battleship': ['Vaisseau de bataille', C.amber, () => [
    engine(84, 110, C.amber, 1.2),
    P('98,100 228,88 278,108 228,130 98,120', '#2f5378'),
    P('98,100 228,88 228,106 98,114', '#3f6a92'),
    R(120, 94, 26, 14, '#0d1b2c', `stroke="${C.amber}" stroke-width="1"`),
    R(154, 92, 26, 14, '#0d1b2c', `stroke="${C.amber}" stroke-width="1"`),
    R(188, 90, 26, 14, '#0d1b2c', `stroke="${C.amber}" stroke-width="1"`),
    L(140, 120, 140, 136, C.metalLo, 3), L(200, 118, 200, 134, C.metalLo, 3),
    windows(150, 108, 5, 16, C.amber, 1),
  ].join('')],
  'ship-battlecruiser': ['Croiseur de bataille', C.violet, () => [
    engine(88, 110, C.violet, 1.1),
    P('102,104 230,90 274,110 230,130 102,116', '#2f5378'),
    P('102,104 230,90 230,106 102,112', '#3f6a92'),
    P('180,94 206,70 224,78 202,100', C.metal),
    P('180,126 206,150 224,142 202,120', C.metal),
    P('150,100 170,86 184,90 168,104', C.metalHi),
    Cc(246, 110, 5, '#0d1b2c', `stroke="${C.violet}" stroke-width="1.5"`),
    windows(160, 106, 3, 12, C.violet, 1.1),
  ].join('')],
  'ship-bomber': ['Bombardier', C.red, () => [
    engine(92, 110, C.red, 1),
    P('106,102 220,92 258,110 220,128 106,118', '#2f5378'),
    P('106,102 220,92 220,106 106,112', '#3f6a92'),
    R(150, 108, 44, 18, '#0d1b2c', `stroke="${C.red}" stroke-width="1.5"`),
    Cc(172, 117, 4, C.red, 'opacity="0.7"'),
    P('200,94 218,80 230,84 214,100', C.metal),
    windows(130, 106, 2, 10, C.red, 1),
  ].join('')],
  'ship-destroyer': ['Destructeur', C.red, () => [
    engine(86, 110, C.red, 1.1),
    P('100,106 214,92 250,110 214,128 100,114', '#2f5378'),
    P('100,106 214,92 214,106 100,112', '#3f6a92'),
    P('196,96 228,80 244,86 216,102', C.metal),
    P('196,124 228,140 244,134 216,118', C.metal),
    P('230,104 262,98 270,110 262,122 230,116', '#12243d', `stroke="${C.red}" stroke-width="1.5"`),
    Cc(250, 110, 3, C.red),
    windows(140, 106, 3, 12, C.red, 1),
  ].join('')],
  'ship-reaper': ['Faucheur', C.violet, () => [
    engine(84, 110, C.violet, 1.2),
    P('98,104 210,90 246,110 210,130 98,116', '#2f5378'),
    P('98,104 210,90 210,106 98,112', '#3f6a92'),
    P('210,94 238,76 256,82 232,100', C.metal),
    P('210,126 238,144 256,138 232,120', C.metal),
    P('238,80 262,70 268,80 246,90', C.metalHi),
    P('238,140 262,150 268,140 246,130', C.metalHi),
    Cc(222, 110, 6, '#0d1b2c', `stroke="${C.violet}" stroke-width="1.5"`),
    Cc(222, 110, 3, C.violet),
    windows(140, 106, 3, 12, C.violet, 1),
  ].join('')],
  'ship-deathstar': ['Étoile de la mort', C.red, () => [
    glow(190, 104, 58, C.red, 0.18),
    Cc(190, 104, 48, 'url(#planet)', `stroke="${C.metalLo}" stroke-width="2"`),
    Cc(190, 104, 48, 'none', `stroke="${C.metal}" stroke-width="1" opacity="0.5"`),
    E(190, 104, 48, 16, 'none', `stroke="${C.metalLo}" stroke-width="1" opacity="0.6"`),
    E(178, 86, 16, 7, '#1d3a5c', `stroke="${C.metal}" stroke-width="1.5"`),
    E(178, 86, 10, 4, '#0d1b2c'),
    L(178, 86, 190, 104, C.metalLo, 1),
    Cc(170, 96, 3, C.red, 'opacity="0.9"'),
    Cc(206, 118, 2.4, C.red, 'opacity="0.8"'),
    Cc(200, 84, 2, C.red, 'opacity="0.7"'),
    Cc(176, 124, 2, C.red, 'opacity="0.6"'),
    P('144,100 118,100 96,104 118,108 144,108', C.red, 'opacity="0.55"'),
    glow(108, 104, 10, C.red, 0.6),
    Cc(104, 104, 4, '#fff1ec'),
    ...[[162, 80], [220, 92], [224, 128], [158, 132]].map(([x, y]) => Cc(x, y, 1.4, C.metalHi, 'opacity="0.7"')).join(''),
    E(190, 104, 64, 22, 'none', `stroke="${C.red}" stroke-width="1" opacity="0.2" transform="rotate(-10 190 104)"`),
  ].join('')],
};

for (const [id, [title, accent, draw]] of Object.entries(ships)) {
  write(id, scene(id, title, accent, draw()));
}

/* ------------------------------------------------------------------ */
/* DÉFENSES                                                           */
/* ------------------------------------------------------------------ */

const defenses = {
  'defense-rocket': ['Lanceur de missiles', C.red, () => [
    isoBox(160, 146, 80, 10, 22, '#2a4a6e', '#12243d', '#1d3a5c'),
    P('128,136 192,136 186,108 134,108', '#1d3a5c', `stroke="${C.metalLo}" stroke-width="1.5"`),
    ...[0, 1, 2].map((i) => {
      const x = 140 + i * 14;
      return R(x, 112, 8, 22, '#0d1b2c', `stroke="${C.red}" stroke-width="1"`) + P(`${x},${112} ${x + 4},${104} ${x + 8},${112}`, C.red);
    }).join(''),
    light(160, 140, 2.4, C.red),
    windows(146, 142, 3, 12, C.red, 1),
  ].join('')],
  'defense-laser': ['Laser léger', C.red, () => [
    isoBox(160, 146, 70, 10, 20, '#2a4a6e', '#12243d', '#1d3a5c'),
    cyl(160, 118, 28, 22, '#3a5573', '#12243d'),
    L(160, 118, 198, 92, C.metal, 5),
    Cc(198, 92, 5, C.red),
    L(198, 92, 226, 76, C.red, 2, 'opacity="0.8"'),
    glow(226, 76, 6, C.red, 0.5),
    Cc(160, 118, 4, C.red, 'opacity="0.7"'),
    windows(146, 138, 3, 12, C.red, 1),
  ].join('')],
  'defense-heavy-laser': ['Laser lourd', C.red, () => [
    isoBox(160, 146, 76, 10, 22, '#2a4a6e', '#12243d', '#1d3a5c'),
    cyl(160, 116, 34, 24, '#3a5573', '#12243d'),
    L(150, 116, 186, 84, C.metal, 5),
    L(170, 116, 206, 84, C.metal, 5),
    Cc(186, 84, 4, C.red), Cc(206, 84, 4, C.red),
    L(186, 84, 214, 70, C.red, 2, 'opacity="0.8"'),
    L(206, 84, 234, 70, C.red, 2, 'opacity="0.8"'),
    glow(224, 76, 8, C.red, 0.5),
    windows(146, 138, 3, 12, C.red, 1),
  ].join('')],
  'defense-ion': ['Canon ionique', C.cyan, () => [
    isoBox(160, 146, 76, 10, 22, '#2a4a6e', '#12243d', '#1d3a5c'),
    Cc(160, 112, 20, 'url(#hull)', `stroke="${C.metalLo}" stroke-width="2"`),
    Cc(160, 112, 10, C.cyan, 'opacity="0.6" filter="url(#blur)"'),
    Cc(160, 112, 5, '#d8f8ff'),
    L(140, 112, 196, 112, C.metal, 4),
    Cc(196, 112, 5, C.cyan),
    S('M206,104 A18,18 0 0 1 226,112', C.cyan, 1.5, 'opacity="0.6"'),
    windows(146, 138, 3, 12, C.cyan, 1),
  ].join('')],
  'defense-gauss': ['Canon de Gauss', C.amber, () => [
    isoBox(160, 146, 84, 10, 24, '#2a4a6e', '#12243d', '#1d3a5c'),
    R(126, 112, 68, 18, '#1d3a5c', `stroke="${C.metalLo}" stroke-width="2"`),
    L(150, 112, 200, 88, C.metal, 7),
    Cc(200, 88, 6, '#0d1b2c', `stroke="${C.amber}" stroke-width="2"`),
    L(200, 88, 236, 72, C.amber, 2, 'opacity="0.7"'),
    glow(236, 72, 6, C.amber, 0.5),
    windows(146, 136, 3, 12, C.amber, 1),
  ].join('')],
  'defense-plasma': ['Tourelle plasma', C.violet, () => [
    isoBox(160, 146, 80, 10, 22, '#2a4a6e', '#12243d', '#1d3a5c'),
    cyl(160, 116, 30, 20, '#3a5573', '#12243d'),
    Cc(160, 100, 16, C.violet, 'opacity="0.35" filter="url(#blur)"'),
    Cc(160, 100, 9, C.violet),
    Cc(160, 100, 4, '#f4e8ff'),
    E(160, 100, 24, 8, 'none', `stroke="${C.violet}" stroke-width="1.5" opacity="0.6"`),
    windows(146, 138, 3, 12, C.violet, 1),
  ].join('')],
  'defense-dome': ['Dôme de protection', C.cyan, () => [
    isoBox(160, 148, 80, 8, 22, '#2a4a6e', '#12243d', '#1d3a5c'),
    dome(160, 146, 42, 'url(#hull)', `stroke="${C.cyan}" stroke-width="2"`),
    S('M118,146 A42,42 0 0 1 202,146', C.cyan, 1.5, 'opacity="0.5"'),
    S('M126,146 A34,34 0 0 1 194,146', C.cyan, 1, 'opacity="0.3"'),
    windows(148, 126, 3, 12, C.cyan, 1.2),
    light(160, 146, 2.6, C.cyan),
  ].join('')],
  'defense-large-dome': ['Grand dôme de protection', C.cyan, () => [
    isoBox(160, 152, 100, 10, 26, '#2a4a6e', '#12243d', '#1d3a5c'),
    L(96, 150, 96, 86, C.metal, 4),
    light(96, 84, 3, C.cyan, 0.8),
    L(224, 150, 224, 86, C.metal, 4),
    light(224, 84, 3, C.cyan, 0.8),
    glow(160, 150, 66, C.cyan, 0.12),
    dome(160, 150, 60, 'url(#hull)', `stroke="${C.cyan}" stroke-width="2.5"`),
    S('M100,150 A60,60 0 0 1 220,150', '#9fe8ff', 1.5, 'opacity="0.6"'),
    S('M110,150 A50,50 0 0 1 210,150', C.cyan, 1.5, 'opacity="0.45"'),
    S('M122,150 A38,38 0 0 1 198,150', C.cyan, 1, 'opacity="0.3"'),
    L(160, 150, 160, 90, C.cyan, 1, 'opacity="0.3"'),
    L(112, 128, 208, 128, C.cyan, 1, 'opacity="0.22"'),
    windows(138, 122, 4, 14, C.cyan, 1.5),
    light(160, 98, 4, C.cyan, 0.9),
    light(160, 150, 3, C.cyan),
  ].join('')],
};

for (const [id, [title, accent, draw]] of Object.entries(defenses)) {
  write(id, scene(id, title, accent, draw()));
}

/* ------------------------------------------------------------------ */
/* MISSIONS                                                           */
/* ------------------------------------------------------------------ */

const missions = {
  'mission-attack': ['Mission attaque', C.red, () => [
    Cc(244, 96, 26, 'url(#planet)', `stroke="${C.red}" stroke-width="1.5"`),
    E(244, 96, 38, 12, 'none', `stroke="${C.red}" stroke-width="1" opacity="0.4" transform="rotate(-15 244 96)"`),
    P('84,108 150,92 170,108 150,124', C.metal),
    L(150, 108, 196, 108, C.red, 3),
    P('190,100 210,108 190,116', C.red),
    Cc(210, 108, 5, C.red, 'opacity="0.5" filter="url(#blur)"'),
    Cc(244, 96, 4, C.red),
    windows(110, 106, 3, 10, C.red, 1),
  ].join('')],
  'mission-transport': ['Mission transport', C.amber, () => [
    Cc(246, 100, 24, 'url(#planet)', `stroke="${C.amber}" stroke-width="1.5"`),
    P('80,100 150,90 186,108 150,124 80,116', C.metal),
    R(96, 96, 24, 12, '#0d1b2c', `stroke="${C.amber}" stroke-width="1"`),
    R(126, 94, 24, 12, '#0d1b2c', `stroke="${C.amber}" stroke-width="1"`),
    L(186, 108, 212, 108, C.amber, 3),
    P('206,100 224,108 206,116', C.amber),
    windows(110, 104, 3, 10, C.amber, 1),
  ].join('')],
  'mission-colonize': ['Mission colonisation', C.green, () => [
    Cc(250, 98, 30, 'url(#planet)', `stroke="${C.green}" stroke-width="1.5"`),
    S('M250,68 A30,30 0 0 1 280,98', C.green, 1, 'opacity="0.4"'),
    dome(110, 148, 30, 'url(#hull)', `stroke="${C.green}" stroke-width="1.5"`),
    windows(100, 130, 3, 10, C.green, 1.1),
    L(146, 108, 208, 100, C.green, 2, 'opacity="0.7"'),
    P('198,94 216,100 198,106', C.green),
    Cc(250, 98, 5, C.green, 'opacity="0.5"'),
  ].join('')],
  'mission-espionage': ['Mission espionnage', C.cyan, () => [
    Cc(250, 96, 26, 'url(#planet)', `stroke="${C.cyan}" stroke-width="1.5"`),
    P('92,108 142,98 160,108 142,118', C.metal),
    Cc(142, 108, 5, C.cyan),
    S('M154,100 A20,20 0 0 1 174,108', C.cyan, 1.5, 'opacity="0.6"'),
    S('M160,94 A30,30 0 0 1 190,108', C.cyan, 1.2, 'opacity="0.35"'),
    Cc(250, 96, 4, C.cyan),
    windows(104, 106, 2, 9, C.cyan, 1),
  ].join('')],
  'mission-station': ['Mission stationnement', C.cyan, () => [
    Cc(248, 98, 28, 'url(#planet)', `stroke="${C.cyan}" stroke-width="1.5"`),
    P('86,104 154,94 178,108 154,122 86,116', C.metal),
    R(100, 100, 22, 12, '#0d1b2c', `stroke="${C.cyan}" stroke-width="1"`),
    L(178, 108, 204, 108, C.cyan, 3),
    Cc(212, 108, 6, 'none', `stroke="${C.cyan}" stroke-width="2"`),
    L(212, 96, 212, 104, C.cyan, 2),
    windows(110, 106, 3, 10, C.cyan, 1),
  ].join('')],
  'mission-recycle': ['Mission recyclage', C.amber, () => [
    Cc(250, 100, 24, 'url(#planet)', `stroke="${C.amber}" stroke-width="1.5"`),
    P('86,104 154,94 178,108 154,122 86,116', C.metal),
    P('178,100 204,88 212,94 188,108', C.metalHi),
    P('178,116 204,128 212,122 188,108', C.metalHi),
    Cc(204, 108, 4, C.amber),
    Cc(222, 96, 2, C.amber, 'opacity="0.7"'), Cc(230, 112, 1.6, C.amber, 'opacity="0.6"'),
    windows(110, 106, 3, 10, C.amber, 1),
  ].join('')],
  'mission-expedition': ['Mission expédition', C.violet, () => [
    Cc(250, 98, 28, 'url(#planet)', `stroke="${C.violet}" stroke-width="1.5"`),
    P('84,110 150,96 174,110 150,124', C.metal),
    L(174, 110, 210, 110, C.violet, 2),
    Cc(218, 110, 8, 'none', `stroke="${C.violet}" stroke-width="2"`),
    L(218, 98, 218, 122, C.violet, 1), L(206, 110, 230, 110, C.violet, 1),
    Cc(218, 110, 3, C.violet),
    windows(104, 108, 3, 10, C.violet, 1),
  ].join('')],
  'mission-recall': ['Mission rappel', C.amber, () => [
    Cc(250, 98, 26, 'url(#planet)', `stroke="${C.amber}" stroke-width="1.5"`),
    P('90,104 154,94 178,108 154,122 90,116', C.metal),
    S('M186,108 C204,88 220,88 232,100', C.amber, 3),
    P('224,92 238,100 224,108', C.amber),
    windows(106, 106, 3, 10, C.amber, 1),
  ].join('')],
};

for (const [id, [title, accent, draw]] of Object.entries(missions)) {
  write(id, scene(id, title, accent, draw()));
}

/* ------------------------------------------------------------------ */
/* RESSOURCES                                                         */
/* ------------------------------------------------------------------ */

const resources = {
  'resource-metal': ['Métal', C.amber, () => [
    isoBox(160, 118, 70, 14, 28, '#c9d8ea', '#6f849c', '#8ba3bf'),
    isoBox(144, 142, 56, 12, 22, '#8ba3bf', '#4a6580', '#6f849c'),
    isoBox(176, 142, 56, 12, 22, '#8ba3bf', '#4a6580', '#6f849c'),
    L(140, 112, 180, 112, '#ffffff', 2, 'opacity="0.35"'),
    light(200, 104, 2.4, C.amber, 0.7),
  ].join('')],
  'resource-crystal': ['Cristal', C.cyan, () => [
    P('140,150 152,86 166,150', '#2f8fc4'),
    P('160,150 176,72 194,150', '#4fd8ff'),
    P('184,150 196,98 210,150', '#1d5a7a'),
    P('150,150 160,104 170,150', '#bff4ff', 'opacity="0.5"'),
    L(176, 86, 184, 122, '#e8fbff', 1.5, 'opacity="0.6"'),
    light(178, 84, 3, C.cyan, 0.8),
    Cc(130, 150, 2, C.cyan, 'opacity="0.5"'), Cc(220, 150, 2, C.cyan, 'opacity="0.5"'),
  ].join('')],
  'resource-deuterium': ['Deutérium', C.ice, () => [
    D('M144,84 L176,84 L182,142 C182,152 138,152 138,142 Z', '#0d1b2c', `stroke="${C.ice}" stroke-width="2"`),
    D('M146,112 L174,112 L178,142 C178,148 142,148 142,142 Z', C.ice, 'opacity="0.55"'),
    R(150, 76, 20, 10, C.metal, `stroke="${C.metalLo}" stroke-width="1"`),
    Cc(160, 130, 3, '#e8fbff', 'opacity="0.7"'),
    Cc(152, 122, 2, '#e8fbff', 'opacity="0.5"'),
    light(160, 100, 3, C.ice, 0.5),
  ].join('')],
  'resource-energy': ['Énergie', C.gold, () => [
    Cc(160, 110, 34, 'none', `stroke="${C.gold}" stroke-width="2" opacity="0.4"`),
    D('M166,72 L138,116 L156,116 L150,150 L184,102 L164,102 Z', C.gold),
    D('M166,72 L138,116 L156,116 L150,150 L184,102 L164,102 Z', 'none', `stroke="#fff4c2" stroke-width="1" opacity="0.6"`),
    glow(160, 110, 20, C.gold, 0.35),
  ].join('')],
};

for (const [id, [title, accent, draw]] of Object.entries(resources)) {
  write(id, scene(id, title, accent, draw(), { planet: false }));
}

/* ------------------------------------------------------------------ */
/* OBJETS                                                             */
/* ------------------------------------------------------------------ */

const itemDefs = {
  fuelCell: ['Cellule de carburant', C.amber, () => [
    R(138, 82, 44, 62, '#16293f', `stroke="${C.amber}" stroke-width="2"`),
    R(146, 92, 28, 34, C.amber, 'opacity="0.35"'),
    R(150, 72, 20, 12, C.metal, `stroke="${C.metalLo}" stroke-width="1"`),
    Cc(160, 108, 5, C.amber, 'opacity="0.8"'),
    L(146, 136, 174, 136, C.amber, 2, 'opacity="0.6"'),
  ].join('')],
  repairKit: ['Kit de réparation', C.cyan, () => [
    R(130, 96, 60, 40, '#16293f', `stroke="${C.cyan}" stroke-width="2"`),
    R(140, 86, 40, 12, '#1d3a5c', `stroke="${C.cyan}" stroke-width="1.5"`),
    L(160, 96, 160, 136, C.cyan, 2),
    S('M146,116 L156,106 L166,116 L176,106', C.cyan, 3),
    Cc(160, 116, 3, C.cyan),
  ].join('')],
  stealthProbe: ['Sonde furtive', C.violet, () => [
    P('128,110 196,98 226,110 196,122', '#16293f', `stroke="${C.violet}" stroke-width="1.5"`),
    Cc(196, 110, 7, '#0d1b2c', `stroke="${C.violet}" stroke-width="1.5"`),
    Cc(196, 110, 3, C.violet),
    S('M120,96 C140,84 180,84 200,96', C.violet, 1, 'opacity="0.35"'),
    S('M120,124 C140,136 180,136 200,124', C.violet, 1, 'opacity="0.35"'),
    L(150, 104, 150, 92, C.metal, 1.5),
  ].join('')],
  terraformSeed: ['Graine terraformée', C.green, () => [
    Cc(160, 112, 24, 'url(#planet)', `stroke="${C.green}" stroke-width="1.5"`),
    S('M142,100 C150,88 170,88 178,100', C.green, 2, 'opacity="0.7"'),
    S('M142,124 C150,136 170,136 178,124', C.green, 2, 'opacity="0.7"'),
    P('160,76 168,92 160,100 152,92', C.green),
    Cc(160, 112, 4, C.green, 'opacity="0.5"'),
  ].join('')],
  researchCatalyst: ['Catalyseur de recherche', C.violet, () => [
    D('M146,84 L174,84 L182,134 C182,144 138,144 138,134 Z', '#16293f', `stroke="${C.violet}" stroke-width="2"`),
    D('M148,116 L172,116 L176,134 C176,140 144,140 144,134 Z', C.violet, 'opacity="0.55"'),
    Cc(160, 126, 3, '#f4e8ff', 'opacity="0.8"'),
    L(160, 70, 160, 84, C.metal, 2),
    Cc(160, 68, 2.4, C.violet),
  ].join('')],
  mercenaryContract: ['Contrat mercenaire', C.gold, () => [
    R(134, 78, 52, 64, '#1b2f45', `stroke="${C.gold}" stroke-width="2"`),
    L(144, 92, 176, 92, C.gold, 2, 'opacity="0.6"'),
    L(144, 102, 176, 102, C.gold, 2, 'opacity="0.6"'),
    L(144, 112, 168, 112, C.gold, 2, 'opacity="0.6"'),
    P('150,124 170,124 160,140', C.gold, 'opacity="0.8"'),
    Cc(160, 132, 4, '#0d1b2c'),
  ].join('')],
  expeditionRelic: ['Relique d’expédition', C.gold, () => [
    P('160,72 186,86 186,118 160,140 134,118 134,86', '#1b2f45', `stroke="${C.gold}" stroke-width="2"`),
    Cc(160, 104, 12, 'none', `stroke="${C.gold}" stroke-width="2"`),
    Cc(160, 104, 5, C.gold),
    L(160, 72, 160, 84, C.gold, 2), L(160, 124, 160, 140, C.gold, 2),
    Cc(140, 92, 2, C.gold, 'opacity="0.6"'), Cc(180, 116, 2, C.gold, 'opacity="0.6"'),
  ].join('')],
  jumpCell: ['Cellule de saut', C.violet, () => [
    R(136, 84, 48, 56, '#16293f', `stroke="${C.violet}" stroke-width="2"`),
    Cc(160, 112, 16, 'none', `stroke="${C.violet}" stroke-width="2"`),
    Cc(160, 112, 8, C.violet, 'opacity="0.5" filter="url(#blur)"'),
    Cc(160, 112, 3, '#f4e8ff'),
    L(148, 94, 172, 94, C.violet, 1.5, 'opacity="0.5"'),
    L(148, 130, 172, 130, C.violet, 1.5, 'opacity="0.5"'),
  ].join('')],
  colonialPack: ['Pack colonial', C.green, () => [
    R(130, 100, 60, 40, '#16293f', `stroke="${C.green}" stroke-width="2"`),
    R(142, 88, 36, 16, '#1d3a5c', `stroke="${C.green}" stroke-width="1.5"`),
    dome(160, 100, 18, 'url(#hull)', `stroke="${C.green}" stroke-width="1.5"`),
    windows(150, 96, 3, 8, C.green, 1),
    L(160, 100, 160, 140, C.green, 1, 'opacity="0.4"'),
  ].join('')],
  decryptionKey: ['Clé de déchiffrement', C.cyan, () => [
    Cc(144, 96, 14, 'none', `stroke="${C.cyan}" stroke-width="4"`),
    L(156, 104, 192, 132, C.cyan, 4),
    L(180, 124, 192, 112, C.cyan, 4),
    L(172, 132, 184, 120, C.cyan, 3),
    Cc(144, 96, 4, C.cyan, 'opacity="0.6"'),
  ].join('')],
  continuitySeal: ['Sceau de continuité', C.violet, () => [
    Cc(160, 110, 26, '#1b2f45', `stroke="${C.violet}" stroke-width="2"`),
    S('M148,110 C148,96 172,96 172,110 C172,124 148,124 148,110', C.violet, 2),
    Cc(160, 110, 5, C.violet, 'opacity="0.6"'),
    L(138, 132, 150, 120, C.violet, 2, 'opacity="0.5"'),
    L(182, 132, 170, 120, C.violet, 2, 'opacity="0.5"'),
  ].join('')],
  blueprintFragment: ['Fragment de blueprint', C.cyan, () => [
    P('130,80 184,80 190,132 156,132 146,122 130,122', '#0d2a44', `stroke="${C.cyan}" stroke-width="2"`),
    L(140, 94, 176, 94, C.cyan, 1.5, 'opacity="0.5"'),
    L(140, 104, 176, 104, C.cyan, 1.5, 'opacity="0.5"'),
    L(140, 114, 162, 114, C.cyan, 1.5, 'opacity="0.5"'),
    S('M156,132 L146,122 L130,122', C.cyan, 2),
    Cc(170, 118, 3, C.cyan, 'opacity="0.7"'),
  ].join('')],
  returnBeacon: ['Balise de retour', C.amber, () => [
    L(160, 140, 160, 92, C.metal, 4),
    P('148,92 172,92 166,78 154,78', '#16293f', `stroke="${C.amber}" stroke-width="1.5"`),
    Cc(160, 76, 4, C.amber),
    S('M144,70 A20,20 0 0 1 176,70', C.amber, 1.5, 'opacity="0.6"'),
    S('M136,62 A32,32 0 0 1 184,62', C.amber, 1.2, 'opacity="0.35"'),
    P('144,140 176,140 168,150 152,150', C.metalLo),
    light(160, 76, 2.4, C.amber, 0.8),
  ].join('')],
};

for (const [id, [title, accent, draw]] of Object.entries(itemDefs)) {
  write(`item-${id}`, scene(`item-${id}`, title, accent, draw(), { planet: false, grid: true }));
}

/* ------------------------------------------------------------------ */
/* ÉCRANS                                                             */
/* ------------------------------------------------------------------ */

const screens = {
  'ui-welcome-banner': ['Héritage Stellaire', C.cyan, () => [
    Cc(250, 92, 46, 'url(#planet)', `stroke="${C.metalLo}" stroke-width="1.5"`),
    E(250, 92, 66, 20, 'none', `stroke="${C.cyan}" stroke-width="1.5" opacity="0.4" transform="rotate(-14 250 92)"`),
    P('64,120 132,106 158,120 132,134', C.metal),
    P('132,106 158,120 158,126 132,112', C.metalLo),
    P('64,120 132,134 132,140 64,126', C.metalLo),
    Cc(158, 120, 3, C.cyan, 'opacity="0.8"'),
    windows(80, 118, 3, 12, C.cyan, 1),
    ...[[80, 60], [120, 44], [190, 54], [300, 60]].map(([x, y]) => Cc(x, y, 1.4, '#e6f1ff', 'opacity="0.6"')).join(''),
  ].join('')],
  'ui-galaxy-banner': ['Galaxie', C.violet, () => [
    E(160, 110, 90, 34, 'none', `stroke="${C.violet}" stroke-width="2" opacity="0.4" transform="rotate(-18 160 110)"`),
    E(160, 110, 60, 22, 'none', `stroke="${C.cyan}" stroke-width="1.5" opacity="0.35" transform="rotate(-18 160 110)"`),
    Cc(160, 110, 12, '#f4e8ff'),
    Cc(160, 110, 24, C.violet, 'opacity="0.3" filter="url(#blur)"'),
    ...[[80, 88], [240, 96], [120, 140], [220, 132], [160, 66]].map(([x, y]) => Cc(x, y, 2, C.violet, 'opacity="0.7"')).join(''),
  ].join('')],
  'ui-reports': ['Rapports', C.cyan, () => [
    R(120, 66, 80, 88, '#0d2a44', `stroke="${C.cyan}" stroke-width="2"`),
    L(134, 84, 186, 84, C.cyan, 2, 'opacity="0.6"'),
    L(134, 96, 186, 96, C.cyan, 2, 'opacity="0.5"'),
    L(134, 108, 170, 108, C.cyan, 2, 'opacity="0.4"'),
    R(150, 118, 20, 24, '#16293f', `stroke="${C.cyan}" stroke-width="1.5"`),
    Cc(160, 130, 3, C.cyan, 'opacity="0.7"'),
    Cc(160, 80, 4, C.cyan, 'opacity="0.4" filter="url(#blur)"'),
  ].join('')],
  'ui-empty-fleet': ['Flotte vide', C.amber, () => [
    L(80, 150, 80, 70, C.metal, 5), L(240, 150, 240, 70, C.metal, 5),
    L(80, 70, 240, 70, C.metal, 4),
    L(80, 110, 240, 110, C.metalLo, 2),
    P('110,110 160,100 200,110 160,122', '#1d3a5c', `stroke="${C.metalLo}" stroke-width="1.5"`),
    Cc(160, 110, 4, C.amber, 'opacity="0.5"'),
    windows(90, 88, 3, 10, C.amber, 1),
  ].join('')],
  'ui-empty-queue': ['File vide', C.cyan, () => [
    isoBox(160, 136, 100, 14, 30, '#2a4a6e', '#12243d', '#1d3a5c'),
    L(120, 136, 120, 96, C.metal, 4),
    L(200, 136, 200, 96, C.metal, 4),
    L(120, 96, 200, 96, C.metal, 3),
    Cc(160, 96, 5, C.cyan, 'opacity="0.5"'),
    Cc(160, 136, 4, C.cyan, 'opacity="0.4"'),
    windows(140, 132, 3, 12, C.cyan, 1),
  ].join('')],
  'ui-empire': ['Empire', C.cyan, () => [
    Cc(160, 100, 40, 'url(#planet)', `stroke="${C.metalLo}" stroke-width="1.5"`),
    E(160, 100, 64, 18, 'none', `stroke="${C.cyan}" stroke-width="1.5" opacity="0.4" transform="rotate(-14 160 100)"`),
    Cc(208, 76, 5, C.cyan, 'opacity="0.8"'),
    Cc(112, 124, 4, C.cyan, 'opacity="0.6"'),
    S('M160,60 A40,40 0 0 1 200,100', C.cyan, 1, 'opacity="0.3"'),
    windows(146, 96, 3, 12, C.cyan, 1),
  ].join('')],
  'ui-fleet': ['Flotte', C.cyan, () => [
    P('60,112 120,100 150,112 120,124', C.metal),
    P('120,100 150,112 150,118 120,106', C.metalLo),
    P('150,112 200,102 226,112 200,122', C.metal),
    P('200,102 226,112 226,117 200,107', C.metalLo),
    P('96,80 126,72 144,80 126,88', C.metal),
    Cc(226, 112, 3, C.cyan, 'opacity="0.8"'),
    Cc(144, 80, 2.4, C.cyan, 'opacity="0.7"'),
    windows(76, 110, 3, 12, C.cyan, 1),
  ].join('')],
};

for (const [id, [title, accent, draw]] of Object.entries(screens)) {
  write(id, scene(id, title, accent, draw(), { planet: id === 'ui-galaxy-banner' ? false : true }));
}

console.log('illustrations generated');
