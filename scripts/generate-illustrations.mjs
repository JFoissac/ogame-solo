import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'apps/web/public/assets/illustrations');
mkdirSync(outDir, { recursive: true });

const CYAN = '#4fd8ff';
const AMBER = '#ffb547';
const GREEN = '#5dffa8';
const RED = '#ff5d6c';
const STEEL = '#8ba3bf';
const HULL = '#12243d';
const HULL2 = '#1d3a5c';
const TEXT = '#e6f1ff';

const STARS = [
  [22, 28, 1.1], [54, 16, 0.7], [86, 38, 0.9], [118, 18, 0.6], [148, 34, 1.0],
  [182, 14, 0.7], [214, 30, 0.8], [246, 18, 0.6], [278, 34, 0.9], [304, 20, 0.7],
  [38, 74, 0.6], [286, 78, 0.7], [16, 112, 0.6], [306, 116, 0.6], [70, 58, 0.5],
  [258, 56, 0.5], [128, 62, 0.5], [196, 58, 0.6],
];

function stars() {
  return STARS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${TEXT}" opacity="0.55"/>`).join('');
}

function header(title, extraDefs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" role="img" aria-labelledby="title">
<title id="title">${title}</title>
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#08111f"/><stop offset="1" stop-color="#050a14"/></linearGradient>
<radialGradient id="glow" cx="50%" cy="42%" r="65%"><stop offset="0" stop-color="${CYAN}" stop-opacity="0.16"/><stop offset="1" stop-color="${CYAN}" stop-opacity="0"/></radialGradient>
<linearGradient id="hull" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${HULL2}"/><stop offset="1" stop-color="${HULL}"/></linearGradient>
<linearGradient id="metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9d8ea"/><stop offset="1" stop-color="#6f849c"/></linearGradient>
<linearGradient id="crystal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a8f0ff"/><stop offset="1" stop-color="#2f8fc4"/></linearGradient>
<linearGradient id="deut" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fffd2"/><stop offset="1" stop-color="#1f7a68"/></linearGradient>
<radialGradient id="energy" cx="50%" cy="50%" r="55%"><stop offset="0" stop-color="#fff4c2"/><stop offset="0.5" stop-color="${AMBER}"/><stop offset="1" stop-color="#a35d00"/></radialGradient>
${extraDefs}
</defs>
<rect width="320" height="200" fill="url(#sky)"/>
<rect width="320" height="200" fill="url(#glow)"/>
${stars()}
`;
}

function ground(y = 150) {
  return `<path d="M0 ${y} Q70 ${y - 16} 150 ${y - 6} T240 ${y - 14} T320 ${y - 4} V200 H0 Z" fill="#0a1423"/>
<path d="M0 ${y} Q70 ${y - 16} 150 ${y - 6} T240 ${y - 14} T320 ${y - 4}" fill="none" stroke="#1c3a5e" stroke-width="2"/>`;
}

function planet(cx, cy, r, color = '#2a5d86', bands = true) {
  const ring = bands
    ? `<path d="M${cx - r} ${cy - r * 0.3} Q${cx} ${cy - r * 0.05} ${cx + r} ${cy - r * 0.3} M${cx - r} ${cy + r * 0.3} Q${cx} ${cy + r * 0.15} ${cx + r} ${cy + r * 0.3}" fill="none" stroke="${TEXT}" stroke-opacity="0.18" stroke-width="3"/>`
    : '';
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/><circle cx="${cx - r * 0.28}" cy="${cy - r * 0.3}" r="${r * 0.62}" fill="${TEXT}" opacity="0.10"/>${ring}`;
}

function buildingScene(title, construction) {
  return `${header(title)}${ground(148)}${construction}</svg>`;
}

const BUILDINGS = {
  'building-metal-mine': ['Mine de métal', `
    <path d="M104 150 L136 74 L168 74 L200 150" fill="none" stroke="${STEEL}" stroke-width="7"/>
    <path d="M120 150 L148 92 L176 150" fill="none" stroke="${CYAN}" stroke-width="3" opacity="0.7"/>
    <path d="M96 150 H208" stroke="${AMBER}" stroke-width="4"/>
    <circle cx="152" cy="74" r="14" fill="${HULL}" stroke="${CYAN}" stroke-width="3"/>
    <path d="M152 60 V88 M138 74 H166 M142 64 L162 84 M162 64 L142 84" stroke="${STEEL}" stroke-width="2"/>
    <path d="M208 150 L232 132 H252 L236 150" fill="${HULL2}" stroke="${STEEL}" stroke-width="2"/>
    <path d="M218 138 h22 M222 144 h22" stroke="${AMBER}" stroke-width="2"/>`],
  'building-crystal-mine': ['Mine de cristal', `
    <path d="M92 150 L108 104 L124 150" fill="none" stroke="${STEEL}" stroke-width="7"/>
    <path d="M196 150 L212 98 L228 150" fill="none" stroke="${STEEL}" stroke-width="7"/>
    <path d="M108 104 H212" stroke="${CYAN}" stroke-width="4"/>
    <path d="M144 150 L154 100 L164 150 Z" fill="url(#crystal)" stroke="${TEXT}" stroke-width="2"/>
    <path d="M170 150 L178 116 L188 150 Z" fill="url(#crystal)" stroke="${TEXT}" stroke-width="2" opacity="0.85"/>
    <circle cx="160" cy="88" r="9" fill="${HULL}" stroke="${CYAN}" stroke-width="2"/>
    <path d="M96 150 H226" stroke="${AMBER}" stroke-width="3"/>`],
  'building-deuterium-synth': ['Synthétiseur de deutérium', `
    <path d="M96 150 V112 H156 V150" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
    <path d="M108 112 V136 M124 112 V136 M140 112 V136" stroke="${CYAN}" stroke-width="3"/>
    <path d="M156 132 L196 108 L196 132" fill="none" stroke="${STEEL}" stroke-width="5"/>
    <circle cx="196" cy="108" r="6" fill="${AMBER}"/>
    <ellipse cx="236" cy="128" rx="24" ry="14" fill="${HULL2}" stroke="${CYAN}" stroke-width="2"/>
    <path d="M220 138 V150 M252 138 V150 M224 118 v-10 h24 v10" stroke="${STEEL}" stroke-width="3"/>
    <path d="M214 154 q14 8 28 0" stroke="${GREEN}" stroke-width="3" opacity="0.7"/>`],
  'building-solar-plant': ['Centrale solaire', `
    <path d="M74 150 L118 96 L162 150" fill="none" stroke="${STEEL}" stroke-width="4"/>
    <path d="M88 128 L146 128 M96 114 L156 114 M104 100 L166 100" stroke="${CYAN}" stroke-width="5"/>
    <path d="M158 150 L188 118 H238 L208 150" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
    <path d="M172 140 H232 M178 130 H238 M184 120 H244" stroke="${CYAN}" stroke-width="2" opacity="0.8"/>
    <path d="M178 118 L212 82 M198 118 L232 82" stroke="${AMBER}" stroke-width="2" opacity="0.8"/>
    <circle cx="210" cy="78" r="6" fill="${AMBER}"/>`],
  'building-fusion-reactor': ['Réacteur à fusion', `
    <path d="M96 150 Q96 100 160 100 Q224 100 224 150 Z" fill="${HULL}" stroke="${CYAN}" stroke-width="3"/>
    <circle cx="160" cy="128" r="22" fill="url(#energy)" stroke="${TEXT}" stroke-width="2"/>
    <path d="M160 106 v-12 M160 162 v-12 M138 128 h-12 M194 128 h-12" stroke="${AMBER}" stroke-width="3"/>
    <path d="M92 150 H228" stroke="${STEEL}" stroke-width="5"/>
    <path d="M108 108 Q160 88 212 108" fill="none" stroke="${CYAN}" stroke-width="2" opacity="0.6"/>`],
  'building-metal-storage': ['Stockage de métal', `
    <path d="M84 150 V106 Q84 94 96 94 H126 Q138 94 138 106 V150 Z" fill="url(#metal)" stroke="${TEXT}" stroke-width="2"/>
    <path d="M140 150 V100 Q140 88 152 88 H184 Q196 88 196 100 V150 Z" fill="url(#metal)" stroke="${TEXT}" stroke-width="2"/>
    <path d="M198 150 V112 Q198 102 208 102 H232 Q242 102 242 112 V150 Z" fill="url(#metal)" stroke="${TEXT}" stroke-width="2"/>
    <path d="M84 120 H138 M140 116 H196 M198 126 H242" stroke="${HULL}" stroke-width="3" opacity="0.55"/>
    <path d="M92 150 h132" stroke="${AMBER}" stroke-width="3"/>`],
  'building-crystal-storage': ['Stockage de cristal', `
    <path d="M88 150 V110 Q88 96 108 96 H148 Q168 96 168 110 V150 Z" fill="${HULL}" stroke="${CYAN}" stroke-width="3"/>
    <path d="M100 150 L108 108 L118 150 M126 150 L136 100 L148 150 M154 150 L162 118 L170 150" fill="url(#crystal)" stroke="${TEXT}" stroke-width="1.5" opacity="0.9"/>
    <path d="M188 150 V118 L206 98 L224 118 V150 Z" fill="${HULL2}" stroke="${STEEL}" stroke-width="3"/>
    <path d="M206 98 V150 M196 118 H216" stroke="${CYAN}" stroke-width="2"/>`],
  'building-deuterium-tank': ['Réservoir de deutérium', `
    <circle cx="160" cy="116" r="38" fill="${HULL}" stroke="${CYAN}" stroke-width="3"/>
    <path d="M132 100 Q160 86 188 100" fill="none" stroke="${GREEN}" stroke-width="4" opacity="0.8"/>
    <path d="M140 150 v-14 M180 150 v-14 M150 150 h20" stroke="${STEEL}" stroke-width="6"/>
    <path d="M160 78 v-14" stroke="${STEEL}" stroke-width="4"/>
    <circle cx="160" cy="116" r="18" fill="url(#deut)" opacity="0.85"/>
    <path d="M118 150 H202" stroke="${AMBER}" stroke-width="3"/>`],
  'building-robotics': ['Usine robotique', `
    <path d="M76 150 V96 H134 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
    <path d="M86 106 H124 M86 120 H124 M86 134 H124" stroke="${CYAN}" stroke-width="3" opacity="0.7"/>
    <path d="M134 116 H178 V150" fill="none" stroke="${AMBER}" stroke-width="6"/>
    <path d="M178 116 L206 92" stroke="${AMBER}" stroke-width="6"/>
    <circle cx="206" cy="92" r="8" fill="${HULL2}" stroke="${CYAN}" stroke-width="3"/>
    <path d="M200 86 l12 12 M212 86 l-12 12" stroke="${STEEL}" stroke-width="2"/>
    <path d="M196 150 h52" stroke="${STEEL}" stroke-width="4"/>`],
  'building-shipyard': ['Chantier spatial', `
    <path d="M62 150 V70 M258 150 V70 M62 86 H258" fill="none" stroke="${STEEL}" stroke-width="6"/>
    <path d="M62 70 H258" stroke="${CYAN}" stroke-width="4"/>
    <path d="M118 150 L142 104 L178 104 L202 150 Z" fill="${HULL}" stroke="${CYAN}" stroke-width="3"/>
    <path d="M142 104 L160 76 L178 104" fill="${HULL2}" stroke="${STEEL}" stroke-width="3"/>
    <circle cx="160" cy="126" r="10" fill="${AMBER}"/>
    <path d="M118 150 H202 M128 158 H192" stroke="${AMBER}" stroke-width="3"/>
    <path d="M90 100 h16 M222 100 h16" stroke="${CYAN}" stroke-width="3" opacity="0.7"/>`],
  'building-laboratory': ['Laboratoire de recherche', `
    <path d="M92 150 Q92 96 160 96 Q228 96 228 150 Z" fill="${HULL}" stroke="${CYAN}" stroke-width="3"/>
    <path d="M128 150 V118 Q160 100 192 118 V150" fill="${HULL2}" stroke="${STEEL}" stroke-width="2"/>
    <path d="M160 96 V64" stroke="${STEEL}" stroke-width="4"/>
    <circle cx="160" cy="58" r="9" fill="${HULL2}" stroke="${AMBER}" stroke-width="2"/>
    <path d="M160 49 v-9 M151 58 h-9 M169 58 h9" stroke="${AMBER}" stroke-width="2"/>
    <path d="M112 132 h30 M178 132 h30" stroke="${CYAN}" stroke-width="2" opacity="0.7"/>
    <path d="M96 150 H224" stroke="${STEEL}" stroke-width="4"/>`],
  'building-nanite': ['Usine de nanites', `
    <path d="M92 150 V116 H228 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
    <path d="M104 128 H216 M104 140 H200" stroke="${CYAN}" stroke-width="2" opacity="0.6"/>
    <g fill="${HULL2}" stroke="${CYAN}" stroke-width="2">
      <path d="M130 102 l10-8 10 8-4 12h-12z"/><path d="M160 94 l10-8 10 8-4 12h-12z"/><path d="M190 104 l10-8 10 8-4 12h-12z"/>
    </g>
    <path d="M140 106 v-8 M170 98 v-8 M200 108 v-8" stroke="${AMBER}" stroke-width="2"/>`],
  'building-terraformer': ['Terraformeur', `
    <path d="M88 150 Q88 100 160 100 Q232 100 232 150 Z" fill="${HULL}" stroke="${GREEN}" stroke-width="3"/>
    <path d="M110 150 Q110 116 160 116 Q210 116 210 150" fill="#1f5d43" stroke="${GREEN}" stroke-width="2" opacity="0.8"/>
    <path d="M160 100 V78 M144 78 H176" stroke="${STEEL}" stroke-width="3"/>
    <circle cx="160" cy="72" r="8" fill="#5dffa8" opacity="0.8"/>
    <path d="M100 150 H220" stroke="${STEEL}" stroke-width="4"/>
    <path d="M196 138 q10-10 20 0" stroke="${GREEN}" stroke-width="2" fill="none"/>`],
  'building-missile-silo': ['Silo de missiles', `
    <path d="M96 150 V118 H224 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
    <ellipse cx="160" cy="118" rx="42" ry="10" fill="#0a1423" stroke="${CYAN}" stroke-width="3"/>
    <path d="M148 118 V70 Q160 52 172 70 V118" fill="${HULL2}" stroke="${AMBER}" stroke-width="2"/>
    <path d="M160 54 V44" stroke="${RED}" stroke-width="3"/>
    <path d="M104 150 H216" stroke="${STEEL}" stroke-width="4"/>`],
  'building-alliance-depot': ['Dépôt d’alliance', `
    <path d="M84 150 V104 L160 76 L236 104 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
    <path d="M124 150 V120 H196 V150" fill="${HULL2}" stroke="${CYAN}" stroke-width="2"/>
    <path d="M160 76 V56" stroke="${STEEL}" stroke-width="3"/>
    <path d="M160 56 l16 6-16 6z" fill="${AMBER}"/>
    <path d="M96 112 H224" stroke="${CYAN}" stroke-width="2" opacity="0.5"/>
    <path d="M88 150 H232" stroke="${STEEL}" stroke-width="4"/>`],
  'building-storage': ['Entrepôt', `
    <path d="M90 150 V106 L160 80 L230 106 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
    <path d="M116 150 V124 H144 V150 M176 150 V124 H204 V150" fill="${HULL2}" stroke="${CYAN}" stroke-width="2"/>
    <path d="M94 150 H226" stroke="${STEEL}" stroke-width="4"/>`],
};

function shipScene(title, art, accent = CYAN, planetBehind = false) {
  const bg = planetBehind ? planet(262, 62, 30, '#24476b') : '';
  return `${header(title)}${bg}
<path d="M28 168 H292" stroke="#1c3a5e" stroke-width="24" opacity="0.35"/>
${art(accent)}
</svg>`;
}

function wingShip({ body, wings, engines, canopy = AMBER }) {
  return (accent) => `
<path d="${wings}" fill="${HULL2}" stroke="${accent}" stroke-width="2" opacity="0.9"/>
<path d="${body}" fill="url(#hull)" stroke="${accent}" stroke-width="3"/>
<circle cx="${canopy[0]}" cy="${canopy[1]}" r="6" fill="${AMBER}" stroke="${TEXT}" stroke-width="1"/>
${engines.map(([x, y]) => `<path d="M${x} ${y} h14" stroke="${accent}" stroke-width="5" opacity="0.8"/><circle cx="${x + 16}" cy="${y}" r="4" fill="${AMBER}"/>`).join('')}`;
}

const SHIPS = {
  'ship-light-fighter': ['Chasseur léger', wingShip({
    body: 'M70 118 L160 92 L250 118 L160 138 Z',
    wings: 'M96 118 L120 146 L142 138 M224 118 L200 146 L178 138',
    engines: [[60, 118]],
  })],
  'ship-heavy-fighter': ['Chasseur lourd', wingShip({
    body: 'M62 114 L150 84 L258 114 L150 146 Z',
    wings: 'M84 114 L104 154 L136 142 M236 114 L216 154 L184 142',
    engines: [[52, 112], [52, 122]],
  }, STEEL)],
  'ship-cruiser': ['Croiseur', wingShip({
    body: 'M54 116 L140 96 L266 108 L140 136 Z',
    wings: 'M80 118 L108 150 L142 140 M222 112 L206 148 L174 140',
    engines: [[44, 116], [44, 126]],
  }, GREEN)],
  'ship-battleship': ['Cuirassé', wingShip({
    body: 'M46 112 L128 84 L276 104 L128 144 Z',
    wings: 'M70 116 L94 156 L136 142 M238 108 L222 154 L180 140',
    engines: [[36, 112], [36, 124], [36, 136]],
  }, AMBER)],
  'ship-battlecruiser': ['Croiseur de bataille', wingShip({
    body: 'M48 116 L138 88 L268 112 L138 140 Z',
    wings: 'M78 118 L100 154 L138 140 M230 112 L214 152 L176 138',
    engines: [[38, 114], [38, 126]],
  }, '#b58cff')],
  'ship-bomber': ['Bombardier', wingShip({
    body: 'M64 112 L148 88 L252 112 L148 140 Z',
    wings: 'M92 114 L112 150 L146 140 M210 114 L190 150 L154 140',
    engines: [[54, 112], [54, 124]],
  }, RED)],
  'ship-destroyer': ['Destructeur', wingShip({
    body: 'M40 118 L150 80 L280 116 L150 144 Z',
    wings: 'M66 120 L92 160 L140 144 M236 116 L218 158 L176 142',
    engines: [[30, 116], [30, 128], [30, 140]],
  }, '#ff8f5d')],
  'ship-reaper': ['Faucheur', wingShip({
    body: 'M58 112 L146 84 L264 104 L146 136 Z',
    wings: 'M82 116 L104 158 L144 142 M228 108 L206 154 L166 138',
    engines: [[48, 112], [48, 124]],
  }, '#d0d8e6')],
  'ship-small-cargo': ['Petit transporteur', (accent) => `
<path d="M78 106 H212 L238 128 V146 H78 Z" fill="url(#hull)" stroke="${accent}" stroke-width="3"/>
<path d="M212 106 L238 128 H212 Z" fill="${HULL2}" stroke="${accent}" stroke-width="2"/>
<path d="M96 118 H188" stroke="${CYAN}" stroke-width="2" opacity="0.6"/>
<path d="M74 146 H242" stroke="${STEEL}" stroke-width="4"/>
<circle cx="106" cy="152" r="7" fill="${HULL2}" stroke="${STEEL}" stroke-width="2"/>
<circle cx="204" cy="152" r="7" fill="${HULL2}" stroke="${STEEL}" stroke-width="2"/>
<path d="M60 128 h14" stroke="${accent}" stroke-width="5"/><circle cx="58" cy="128" r="4" fill="${AMBER}"/>`],
  'ship-large-cargo': ['Grand transporteur', (accent) => `
<path d="M56 98 H228 L258 126 V150 H56 Z" fill="url(#hull)" stroke="${accent}" stroke-width="3"/>
<path d="M228 98 L258 126 H228 Z" fill="${HULL2}" stroke="${accent}" stroke-width="2"/>
<path d="M76 112 H208 M76 126 H208 M76 140 H188" stroke="${CYAN}" stroke-width="2" opacity="0.55"/>
<path d="M52 150 H260" stroke="${STEEL}" stroke-width="5"/>
<circle cx="92" cy="156" r="8" fill="${HULL2}" stroke="${STEEL}" stroke-width="2"/>
<circle cx="216" cy="156" r="8" fill="${HULL2}" stroke="${STEEL}" stroke-width="2"/>
<path d="M42 122 h14 M42 132 h14" stroke="${accent}" stroke-width="5"/><circle cx="40" cy="122" r="4" fill="${AMBER}"/><circle cx="40" cy="132" r="4" fill="${AMBER}"/>`],
  'ship-colony': ['Vaisseau de colonisation', (accent) => `
<path d="M70 108 H210 Q240 108 250 126 Q240 146 210 146 H70 Z" fill="url(#hull)" stroke="${accent}" stroke-width="3"/>
<circle cx="160" cy="126" r="20" fill="${HULL2}" stroke="${GREEN}" stroke-width="3"/>
<path d="M160 106 v-16 M150 96 h20" stroke="${STEEL}" stroke-width="3"/>
<circle cx="160" cy="88" r="6" fill="${GREEN}"/>
<path d="M92 116 H128 M92 126 H128 M92 136 H128" stroke="${CYAN}" stroke-width="2" opacity="0.6"/>
<path d="M62 126 h14" stroke="${accent}" stroke-width="5"/><circle cx="60" cy="126" r="4" fill="${AMBER}"/>`],
  'ship-recycler': ['Recycleur', (accent) => `
<path d="M84 108 H216 L244 130 V148 H84 Z" fill="url(#hull)" stroke="${accent}" stroke-width="3"/>
<path d="M110 148 L126 116 M190 148 L174 116" stroke="${STEEL}" stroke-width="2"/>
<path d="M96 116 L120 96 L136 108 M184 108 L200 96 L224 116" fill="none" stroke="${accent}" stroke-width="4"/>
<circle cx="160" cy="128" r="12" fill="${HULL2}" stroke="${GREEN}" stroke-width="2"/>
<path d="M74 132 h14" stroke="${accent}" stroke-width="5"/><circle cx="72" cy="132" r="4" fill="${AMBER}"/>`],
  'ship-probe': ['Sonde d’espionnage', (accent) => `
<circle cx="160" cy="120" r="16" fill="${HULL}" stroke="${accent}" stroke-width="3"/>
<path d="M160 104 v-22 M144 90 h32" stroke="${STEEL}" stroke-width="3"/>
<ellipse cx="160" cy="76" rx="20" ry="7" fill="none" stroke="${CYAN}" stroke-width="2"/>
<path d="M132 120 l-20 10 M188 120 l20 10" stroke="${accent}" stroke-width="3"/>
<circle cx="160" cy="120" r="6" fill="${AMBER}"/>
<path d="M148 140 l-8 14 M172 140 l8 14" stroke="${STEEL}" stroke-width="2"/>`],
  'ship-satellite': ['Satellite solaire', (accent) => `
<rect x="120" y="112" width="80" height="30" rx="6" fill="${HULL}" stroke="${accent}" stroke-width="3"/>
<path d="M56 104 H112 V150 H56 Z M208 104 H264 V150 H208 Z" fill="${HULL2}" stroke="${accent}" stroke-width="2"/>
<path d="M68 112 H100 M68 124 H100 M68 136 H100 M220 112 H252 M220 124 H252 M220 136 H252" stroke="${CYAN}" stroke-width="2" opacity="0.7"/>
<path d="M120 127 H200" stroke="${STEEL}" stroke-width="2"/>
<circle cx="160" cy="100" r="7" fill="${AMBER}"/>`],
  'ship-crawler': ['Crawler', (accent) => `
<rect x="118" y="104" width="84" height="34" rx="8" fill="${HULL}" stroke="${accent}" stroke-width="3"/>
<path d="M118 128 l-24 18 M144 138 l-14 20 M202 128 l24 18 M176 138 l14 20 M128 138 l-4 20 M192 138 l4 20" stroke="${STEEL}" stroke-width="3"/>
<circle cx="160" cy="121" r="8" fill="${AMBER}"/>
<path d="M132 112 h56" stroke="${CYAN}" stroke-width="2" opacity="0.7"/>`],
  'ship-pathfinder': ['Pathfinder', wingShip({
    body: 'M58 116 L150 88 L266 104 L150 138 Z',
    wings: 'M86 118 L108 154 L146 140 M226 110 L208 150 L170 136',
    engines: [[46, 114], [46, 126]],
  }, GREEN)],
  'ship-deathstar': ['Étoile de la mort', (accent) => `
<circle cx="160" cy="112" r="46" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
<path d="M120 96 Q160 80 200 96 M118 124 Q160 140 202 124" fill="none" stroke="${STEEL}" stroke-width="2" opacity="0.7"/>
<circle cx="196" cy="92" r="14" fill="${HULL2}" stroke="${accent}" stroke-width="3"/>
<circle cx="196" cy="92" r="5" fill="${GREEN}"/>
<path d="M144 136 q16 10 32 0" stroke="${STEEL}" stroke-width="2" fill="none" opacity="0.6"/>`],
};

const DEFENSES = {
  'defense-rocket': ['Lance-roquettes', `
<path d="M104 150 V116 H216 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
<path d="M120 116 V82 M144 116 V74 M168 116 V82 M192 116 V74" stroke="${STEEL}" stroke-width="6"/>
<path d="M120 82 l8-12 8 12 M144 74 l8-12 8 12 M168 82 l8-12 8 12 M192 74 l8-12 8 12" fill="none" stroke="${RED}" stroke-width="3"/>
<path d="M108 150 H212" stroke="${AMBER}" stroke-width="3"/>`],
  'defense-laser': ['Laser', `
<path d="M112 150 V122 H208 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
<path d="M160 122 V96" stroke="${CYAN}" stroke-width="6"/>
<circle cx="160" cy="92" r="10" fill="${HULL2}" stroke="${CYAN}" stroke-width="3"/>
<path d="M160 82 V62" stroke="${RED}" stroke-width="3"/>
<path d="M100 150 H220" stroke="${STEEL}" stroke-width="4"/>`],
  'defense-ion': ['Canon à ions', `
<path d="M108 150 V124 H212 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
<circle cx="160" cy="106" r="18" fill="${HULL2}" stroke="${CYAN}" stroke-width="3"/>
<circle cx="160" cy="106" r="7" fill="${CYAN}" opacity="0.9"/>
<path d="M160 124 V150 M104 150 H216" stroke="${STEEL}" stroke-width="4"/>`],
  'defense-gauss': ['Canon de Gauss', `
<path d="M100 150 V120 H220 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
<path d="M138 120 L160 84 L182 120 Z" fill="${HULL2}" stroke="${AMBER}" stroke-width="3"/>
<path d="M160 84 V62" stroke="${AMBER}" stroke-width="4"/>
<circle cx="160" cy="58" r="5" fill="${TEXT}"/>
<path d="M92 150 H228" stroke="${STEEL}" stroke-width="5"/>`],
  'defense-plasma': ['Tourelle à plasma', `
<path d="M104 150 V122 H216 V150 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="3"/>
<ellipse cx="160" cy="110" rx="28" ry="14" fill="${HULL2}" stroke="${GREEN}" stroke-width="3"/>
<circle cx="160" cy="110" r="12" fill="url(#energy)" stroke="${TEXT}" stroke-width="2"/>
<path d="M160 96 V72" stroke="${GREEN}" stroke-width="4"/>
<circle cx="160" cy="68" r="4" fill="${GREEN}"/>`],
  'defense-dome': ['Dôme de protection', `
<path d="M84 150 Q84 96 160 96 Q236 96 236 150 Z" fill="${HULL}" stroke="${CYAN}" stroke-width="3" opacity="0.9"/>
<path d="M96 150 Q96 108 160 108 Q224 108 224 150" fill="none" stroke="${CYAN}" stroke-width="2" opacity="0.6"/>
<path d="M160 96 V72" stroke="${STEEL}" stroke-width="3"/>
<circle cx="160" cy="68" r="6" fill="${GREEN}"/>
<path d="M88 150 H232" stroke="${STEEL}" stroke-width="4"/>`],
};

const RESOURCES = {
  'resource-metal': ['Métal', `${ground(150)}
<path d="M96 146 L120 128 L150 128 L126 146 Z" fill="url(#metal)" stroke="${TEXT}" stroke-width="2"/>
<path d="M128 122 L152 104 L182 104 L158 122 Z" fill="url(#metal)" stroke="${TEXT}" stroke-width="2"/>
<path d="M160 146 L184 128 L214 128 L190 146 Z" fill="url(#metal)" stroke="${TEXT}" stroke-width="2"/>
<path d="M108 140 L130 124 M140 116 L162 100 M172 140 L194 124" stroke="${HULL}" stroke-width="2" opacity="0.5"/>`],
  'resource-crystal': ['Cristal', `${ground(152)}
<path d="M132 150 L144 88 L156 150 Z" fill="url(#crystal)" stroke="${TEXT}" stroke-width="2"/>
<path d="M160 150 L172 70 L184 150 Z" fill="url(#crystal)" stroke="${TEXT}" stroke-width="2"/>
<path d="M188 150 L198 104 L208 150 Z" fill="url(#crystal)" stroke="${TEXT}" stroke-width="2"/>
<path d="M144 96 L152 114 M172 78 L180 110" stroke="${TEXT}" stroke-width="1.5" opacity="0.7"/>`],
  'resource-deuterium': ['Deutérium', `${ground(150)}
<circle cx="160" cy="116" r="34" fill="${HULL}" stroke="${GREEN}" stroke-width="3"/>
<circle cx="160" cy="116" r="22" fill="url(#deut)" opacity="0.85"/>
<path d="M148 150 v-22 M172 150 v-22 M136 150 h48" stroke="${STEEL}" stroke-width="5"/>
<path d="M112 96 q10-14 20 0 M188 96 q10-14 20 0" fill="none" stroke="${GREEN}" stroke-width="3" opacity="0.7"/>`],
  'resource-energy': ['Énergie', `${ground(150)}
<circle cx="160" cy="112" r="34" fill="url(#energy)" stroke="${TEXT}" stroke-width="2"/>
<path d="M164 84 L146 116 H160 L150 142 L178 106 H164 Z" fill="${HULL}" stroke="${AMBER}" stroke-width="2"/>
<path d="M120 88 L106 74 M200 88 L214 74 M120 138 L106 152 M200 138 L214 152" stroke="${AMBER}" stroke-width="3"/>`],
};

function missionScene(title, { accent, icon, left = true }) {
  const lx = left ? 66 : 254;
  return `${header(title)}
<path d="M40 168 H280" stroke="#1c3a5e" stroke-width="18" opacity="0.3"/>
${planet(lx, 84, 32, '#24476b')}
<path d="M${left ? 100 : 220} 96 Q160 60 ${left ? 220 : 100} 96" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="5 5"/>
<path d="M${left ? 206 : 108} 94 l14-8 -4 12z" fill="${accent}"/>
<g transform="translate(160 120)">
<circle r="26" fill="${HULL}" stroke="${accent}" stroke-width="3"/>
${icon}
</g>
<circle cx="${left ? 100 : 220}" cy="96" r="4" fill="${AMBER}"/>
<circle cx="${left ? 220 : 100}" cy="96" r="4" fill="${GREEN}"/>`;
}

const MISSIONS = {
  'mission-attack': ['Attaque', { accent: RED, icon: `<path d="M-10 8 l20-16 -6 10 10 2 -14 12z" fill="${RED}"/><circle cx="0" cy="0" r="14" fill="none" stroke="${RED}" stroke-width="2"/>` }],
  'mission-transport': ['Transport', { accent: CYAN, icon: `<rect x="-12" y="-8" width="24" height="16" rx="3" fill="${HULL2}" stroke="${CYAN}" stroke-width="2"/><path d="M-12 0 h24" stroke="${CYAN}" stroke-width="2"/>` }],
  'mission-colonize': ['Colonisation', { accent: GREEN, icon: `<path d="M-12 8 V-4 L0-12 L12-4 V8" fill="none" stroke="${GREEN}" stroke-width="3"/><path d="M0-12 V-20" stroke="${STEEL}" stroke-width="2"/><path d="M0-20 l8 3 -8 3z" fill="${GREEN}"/>` }],
  'mission-espionage': ['Espionnage', { accent: '#b58cff', icon: `<path d="M-14 0 Q0-14 14 0 Q0 14-14 0z" fill="none" stroke="#b58cff" stroke-width="2"/><circle r="5" fill="#b58cff"/>` }],
  'mission-station': ['Stationnement', { accent: STEEL, icon: `<path d="M0-14 V10 M-10 10 H10 M-8-6 H8" stroke="${STEEL}" stroke-width="3"/><circle cy="-14" r="5" fill="none" stroke="${STEEL}" stroke-width="2"/>` }],
  'mission-recycle': ['Recyclage', { accent: AMBER, icon: `<path d="M-12 6 L-4-10 L4-2 L12-12" fill="none" stroke="${AMBER}" stroke-width="3"/><circle cx="12" cy="-12" r="4" fill="${AMBER}"/>` }],
  'mission-expedition': ['Expédition', { accent: CYAN, icon: `<path d="M0-14 L10 12 L0 6 L-10 12 Z" fill="${HULL2}" stroke="${CYAN}" stroke-width="2"/><circle cy="0" r="3" fill="${AMBER}"/>` }],
  'mission-recall': ['Rappel', { accent: AMBER, icon: `<path d="M10-10 L-8 0 L10 10" fill="none" stroke="${AMBER}" stroke-width="3"/><path d="M-8 0 H12" stroke="${AMBER}" stroke-width="2"/>` }],
};

function screen(title, body) {
  return `${header(title)}${body}</svg>`;
}

const SCREENS = {
  'ui-welcome-banner': ['Héritage Stellaire : planète, lune et flotte en orbite', `
${planet(78, 138, 62, '#2a5d86')}
<circle cx="252" cy="64" r="34" fill="${HULL2}" stroke="${STEEL}" stroke-width="2"/>
<circle cx="242" cy="56" r="7" fill="${HULL}" opacity="0.6"/><circle cx="262" cy="76" r="5" fill="${HULL}" opacity="0.6"/>
<ellipse cx="205" cy="118" rx="120" ry="34" fill="none" stroke="${CYAN}" stroke-width="1.5" opacity="0.25" transform="rotate(-12 205 118)"/>
<g transform="translate(196 108)"><path d="M-22 0 H22 L10 8 H-10 Z" fill="${HULL}" stroke="${CYAN}" stroke-width="2"/><circle cx="-12" cy="-4" r="3" fill="${AMBER}"/><path d="M22 0 h8" stroke="${CYAN}" stroke-width="3"/></g>
<g transform="translate(252 136)"><path d="M-10 0 H10 L4 6 H-4 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="1.5"/><circle cx="-5" cy="-2" r="2" fill="${AMBER}"/></g>
<path d="M120 72 l2 8 8 2 -8 2 -2 8 -2-8 -8-2 8-2z" fill="${AMBER}" opacity="0.8"/>`],
  'ui-galaxy-banner': ['Galaxie spirale avec systèmes et planètes', `
<g transform="translate(160 100)">
<path d="M0 0 C40-40 110-10 50 30 C-10 70-80 10-20-20 C20-40 70-10 30 20" fill="none" stroke="${CYAN}" stroke-width="3" opacity="0.5"/>
<path d="M0 0 C-30-20 -90 10 -40 40 C10 70 80 20 20-10" fill="none" stroke="#b58cff" stroke-width="2" opacity="0.45"/>
<circle r="8" fill="${AMBER}"/>
${[[40, -30], [-52, -18], [60, 22], [-30, 34], [12, -44], [-70, 8]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 2 === 0 ? 5 : 4}" fill="${i % 3 === 0 ? GREEN : CYAN}"/>`).join('')}
</g>`],
  'ui-reports': ['Rapports holographiques de mission', `
<rect x="86" y="46" width="148" height="112" rx="10" fill="${HULL}" stroke="${CYAN}" stroke-width="2" opacity="0.95"/>
<path d="M104 74 H196 M104 92 H216 M104 110 H180 M104 128 H200" stroke="${CYAN}" stroke-width="3" opacity="0.7"/>
<circle cx="204" cy="74" r="6" fill="${GREEN}"/>
<path d="M104 144 H156" stroke="${STEEL}" stroke-width="2"/>
<path d="M86 46 L110 24 H214 L234 46" fill="none" stroke="${STEEL}" stroke-width="2" opacity="0.7"/>`],
  'ui-empty-fleet': ['Hangar de flotte vide', `
<path d="M66 150 V78 H254 V150" fill="none" stroke="${STEEL}" stroke-width="5"/>
<path d="M66 78 L96 52 H224 L254 78" fill="none" stroke="${CYAN}" stroke-width="3"/>
<path d="M96 52 V150 M224 52 V150" stroke="${STEEL}" stroke-width="2" opacity="0.5"/>
<path d="M120 150 V118 H200 V150" fill="none" stroke="${CYAN}" stroke-width="3" stroke-dasharray="6 6"/>
<circle cx="160" cy="132" r="10" fill="none" stroke="${AMBER}" stroke-width="3"/>
<path d="M160 124 v6 M160 134 v2" stroke="${AMBER}" stroke-width="3"/>`],
  'ui-empty-queue': ['Baie de construction vide', `
<path d="M70 150 V86 H250 V150" fill="none" stroke="${STEEL}" stroke-width="4"/>
<path d="M70 86 H250" stroke="${CYAN}" stroke-width="3"/>
<path d="M88 86 V120 M232 86 V120" stroke="${STEEL}" stroke-width="3"/>
<path d="M120 120 H200 V150 H120 Z" fill="none" stroke="${STEEL}" stroke-width="2" stroke-dasharray="5 5"/>
<path d="M150 86 V104" stroke="${STEEL}" stroke-width="3"/>
<path d="M142 104 h16" stroke="${AMBER}" stroke-width="4"/>
<circle cx="160" cy="136" r="9" fill="none" stroke="${AMBER}" stroke-width="2"/>`],
  'ui-empire': ['Empire à plusieurs planètes', `
${planet(84, 86, 30, '#2a5d86')}
${planet(226, 62, 22, '#3d5d7e')}
${planet(210, 140, 16, '#4a6b52')}
<ellipse cx="150" cy="100" rx="112" ry="46" fill="none" stroke="${CYAN}" stroke-width="1.5" opacity="0.3" transform="rotate(-10 150 100)"/>
<path d="M118 104 Q168 72 208 64" fill="none" stroke="${AMBER}" stroke-width="2" stroke-dasharray="4 4"/>
<circle cx="118" cy="104" r="3" fill="${AMBER}"/><circle cx="208" cy="64" r="3" fill="${AMBER}"/>`],
  'ui-fleet': ['Flotte en formation', `
<g transform="translate(120 92)"><path d="M-18 0 H18 L8 8 H-8 Z" fill="${HULL}" stroke="${CYAN}" stroke-width="2"/><circle cx="-8" cy="-3" r="2" fill="${AMBER}"/></g>
<g transform="translate(196 70)"><path d="M-14 0 H14 L6 6 H-6 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="2"/><circle cx="-6" cy="-2" r="2" fill="${AMBER}"/></g>
<g transform="translate(200 118)"><path d="M-14 0 H14 L6 6 H-6 Z" fill="${HULL}" stroke="${STEEL}" stroke-width="2"/><circle cx="-6" cy="-2" r="2" fill="${AMBER}"/></g>
<path d="M88 130 Q160 150 236 132" fill="none" stroke="${CYAN}" stroke-width="1.5" stroke-dasharray="4 5" opacity="0.6"/>`],
};

for (const [file, [title, art]] of Object.entries(BUILDINGS)) {
  writeFileSync(resolve(outDir, `${file}.svg`), buildingScene(title, art));
}
for (const [file, [title, art]] of Object.entries(SHIPS)) {
  writeFileSync(resolve(outDir, `${file}.svg`), shipScene(title, art));
}
for (const [file, [title, art]] of Object.entries(DEFENSES)) {
  writeFileSync(resolve(outDir, `${file}.svg`), buildingScene(title, art));
}
for (const [file, [title, art]] of Object.entries(RESOURCES)) {
  writeFileSync(resolve(outDir, `${file}.svg`), screen(title, art));
}
for (const [file, [title, options]] of Object.entries(MISSIONS)) {
  writeFileSync(resolve(outDir, `${file}.svg`), missionScene(title, options) + '</svg>');
}
for (const [file, [title, body]] of Object.entries(SCREENS)) {
  writeFileSync(resolve(outDir, `${file}.svg`), screen(title, body));
}

console.log(`Illustrations générées : ${Object.keys(BUILDINGS).length + Object.keys(SHIPS).length + Object.keys(DEFENSES).length + Object.keys(RESOURCES).length + Object.keys(MISSIONS).length + Object.keys(SCREENS).length}`);
