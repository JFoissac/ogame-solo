// Génère les illustrations SVG locales de l'interface (aucun appel réseau).
// Style space-opera sobre, palette alignée sur apps/web/src/styles.css.
// Usage : node scripts/generate-illustrations.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = join(process.cwd(), 'apps/web/public/assets/illustrations');
mkdirSync(outDir, { recursive: true });

const stars = [
  [24, 32, 1.2], [58, 18, 0.8], [92, 44, 1], [126, 22, 0.7], [164, 36, 1.1],
  [206, 16, 0.8], [244, 40, 1], [284, 24, 0.7], [308, 52, 1.1], [42, 132, 0.7],
  [78, 156, 1], [112, 172, 0.7], [150, 146, 1.1], [188, 178, 0.8], [226, 150, 0.7],
  [264, 172, 1], [300, 144, 0.8], [18, 86, 0.7], [302, 96, 0.8],
];

function frame(title, inner) {
  const starMarkup = stars
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#e6f1ff" opacity="0.55"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" role="img">
<title>${title}</title>
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="#08111f"/><stop offset="1" stop-color="#050a14"/>
</linearGradient>
<radialGradient id="glow" cx="50%" cy="45%" r="60%">
<stop offset="0" stop-color="#4fd8ff" stop-opacity="0.18"/>
<stop offset="1" stop-color="#4fd8ff" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="320" height="200" rx="12" fill="url(#sky)"/>
<rect width="320" height="200" rx="12" fill="url(#glow)"/>
${starMarkup}
${inner}
</svg>
`;
}

const items = [
  // Ressources
  ['resource-metal', 'Métal', `<path d="M96 128l28-44 30 18 22-26 40 52z" fill="#8ba3bf"/><path d="M112 128l18-28 20 12 14-16 24 32z" fill="#e6f1ff" opacity="0.55"/><path d="M78 138h170" stroke="#4fd8ff" stroke-width="3" opacity="0.6"/>`],
  ['resource-crystal', 'Cristal', `<path d="M160 44l40 46-40 66-40-66z" fill="#4fd8ff" opacity="0.8"/><path d="M160 44v112M120 90h80" stroke="#e6f1ff" stroke-width="2" opacity="0.8"/>`],
  ['resource-deuterium', 'Deutérium', `<path d="M160 42c26 34 48 60 48 86a48 48 0 11-96 0c0-26 22-52 48-86z" fill="#5dffa8" opacity="0.75"/><path d="M142 126c0 14 8 24 20 28" stroke="#e6f1ff" stroke-width="3" fill="none"/>`],
  ['resource-energy', 'Énergie', `<circle cx="160" cy="100" r="42" fill="#ffb547" opacity="0.22"/><circle cx="160" cy="100" r="26" fill="#ffb547"/><path d="M168 58l-30 50h22l-8 36 34-54h-24z" fill="#050a14"/>`],
  // Bâtiments
  ['building-metal-mine', 'Mine de métal', `<path d="M104 156V96l56-34 56 34v60z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M138 156v-34h44v34M160 62v60M128 156h64" stroke="#8ba3bf" stroke-width="4"/><circle cx="160" cy="92" r="6" fill="#ffb547"/>`],
  ['building-crystal-mine', 'Mine de cristal', `<path d="M110 156l22-88 28 22 28-22 22 88z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M160 68v88M132 112h56" stroke="#5dffa8" stroke-width="3"/><circle cx="160" cy="54" r="5" fill="#4fd8ff"/>`],
  ['building-deuterium-synth', 'Synthé deutérium', `<rect x="122" y="72" width="76" height="84" rx="8" fill="#0d1a2e" stroke="#5dffa8" stroke-width="3"/><circle cx="160" cy="106" r="18" fill="none" stroke="#5dffa8" stroke-width="4"/><path d="M160 88v36M142 106h36M146 160v14M174 160v14" stroke="#8ba3bf" stroke-width="4"/>`],
  ['building-solar-plant', 'Centrale solaire', `<circle cx="160" cy="70" r="24" fill="#ffb547"/><path d="M100 112h120v42H100z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M100 128h120M140 112v42M180 112v42M120 154v10M200 154v10" stroke="#4fd8ff" stroke-width="2"/>`],
  ['building-fusion-reactor', 'Réacteur à fusion', `<circle cx="160" cy="100" r="50" fill="none" stroke="#4fd8ff" stroke-width="4"/><circle cx="160" cy="100" r="30" fill="#4fd8ff" opacity="0.2"/><circle cx="160" cy="100" r="12" fill="#e6f1ff"/><path d="M160 38v20M160 142v20M98 100h20M202 100h20" stroke="#ffb547" stroke-width="4"/>`],
  ['building-storage', 'Stockage', `<rect x="88" y="76" width="52" height="80" rx="8" fill="#0d1a2e" stroke="#8ba3bf" stroke-width="3"/><rect x="152" y="60" width="52" height="96" rx="8" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M88 98h52M152 86h52M152 122h52" stroke="#8ba3bf" stroke-width="2"/><circle cx="114" cy="140" r="4" fill="#5dffa8"/><circle cx="178" cy="140" r="4" fill="#5dffa8"/>`],
  ['building-robotics', 'Usine robotique', `<path d="M110 160V92l50-28 50 28v68z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M160 84v34l26 18M160 118l-24 16" stroke="#ffb547" stroke-width="5" fill="none"/><circle cx="160" cy="84" r="8" fill="#ffb547"/><circle cx="188" cy="138" r="6" fill="#e6f1ff"/><circle cx="134" cy="136" r="6" fill="#e6f1ff"/>`],
  ['building-shipyard', 'Chantier spatial', `<path d="M78 150h164M96 150v-28h128v28" stroke="#4fd8ff" stroke-width="3" fill="none"/><path d="M132 112l28-44 28 44z" fill="#0d1a2e" stroke="#8ba3bf" stroke-width="3"/><path d="M160 68v44" stroke="#ffb547" stroke-width="4"/><path d="M110 122l-20 28M210 122l20 28" stroke="#8ba3bf" stroke-width="3"/>`],
  ['building-laboratory', 'Laboratoire', `<path d="M116 66h88v34a44 44 0 01-88 0z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M160 66v78M136 96h48M120 156h80" stroke="#8ba3bf" stroke-width="3"/><circle cx="160" cy="112" r="8" fill="#5dffa8"/>`],
  ['building-terraformer', 'Terraformeur', `<circle cx="160" cy="100" r="46" fill="#0d1a2e" stroke="#5dffa8" stroke-width="3"/><path d="M124 84c18 8 54 8 72 0M124 112c18-8 54-8 72 0" stroke="#4fd8ff" stroke-width="3" fill="none"/><circle cx="160" cy="100" r="8" fill="#ffb547"/><path d="M160 40v20M160 140v20" stroke="#ffb547" stroke-width="3"/>`],
  ['building-nanite', 'Usine nanites', `<circle cx="132" cy="92" r="16" fill="none" stroke="#4fd8ff" stroke-width="3"/><circle cx="188" cy="92" r="16" fill="none" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="128" r="16" fill="none" stroke="#5dffa8" stroke-width="3"/><path d="M146 104l8 12M174 104l-8 12M140 98h24" stroke="#8ba3bf" stroke-width="3"/><circle cx="132" cy="92" r="4" fill="#e6f1ff"/><circle cx="188" cy="92" r="4" fill="#e6f1ff"/><circle cx="160" cy="128" r="4" fill="#e6f1ff"/>`],
  ['building-alliance-depot', 'Dépôt d’alliance', `<path d="M96 158V96l64-32 64 32v62z" fill="#0d1a2e" stroke="#8ba3bf" stroke-width="3"/><rect x="132" y="112" width="56" height="46" fill="#050a14" stroke="#4fd8ff" stroke-width="3"/><path d="M132 126h56M160 112v46" stroke="#8ba3bf" stroke-width="2"/><circle cx="160" cy="82" r="6" fill="#ffb547"/>`],
  // Vaisseaux (silhouettes distinctes)
  ['ship-small-cargo', 'Petit transporteur', `<path d="M92 116l66-26 66 26-30 20H122z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M126 116h64v20h-64z" fill="#4fd8ff" opacity="0.25"/><circle cx="114" cy="120" r="5" fill="#ffb547"/><path d="M158 90v-14" stroke="#5dffa8" stroke-width="3"/>`],
  ['ship-large-cargo', 'Grand transporteur', `<path d="M78 118l82-32 82 32-34 24H112z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M112 118h112v24H112z" fill="#4fd8ff" opacity="0.22"/><rect x="132" y="124" width="24" height="12" fill="#5dffa8"/><rect x="164" y="124" width="24" height="12" fill="#ffb547"/><circle cx="100" cy="122" r="5" fill="#ffb547"/>`],
  ['ship-colony', 'Vaisseau colon', `<path d="M160 44l34 52-34 60-34-60z" fill="#0d1a2e" stroke="#5dffa8" stroke-width="3"/><path d="M160 56v84M136 102h48" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="96" r="10" fill="#ffb547" opacity="0.8"/>`],
  ['ship-recycler', 'Recycleur', `<path d="M96 130l44-40 44 40-18 22H114z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><path d="M140 90l40-24 20 24-20 24z" fill="#0d1a2e" stroke="#8ba3bf" stroke-width="3"/><path d="M150 152h60M170 142v20M190 142v20" stroke="#4fd8ff" stroke-width="3"/><circle cx="112" cy="132" r="5" fill="#5dffa8"/>`],
  ['ship-probe', 'Sonde espionnage', `<path d="M160 58l18 40-18 44-18-44z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="100" r="8" fill="#5dffa8"/><path d="M142 88l-28-10M178 88l28-10M142 112l-28 10M178 112l28 10" stroke="#8ba3bf" stroke-width="2"/><path d="M160 34v16M160 150v16" stroke="#ffb547" stroke-width="2"/>`],
  ['ship-satellite', 'Satellite solaire', `<rect x="112" y="76" width="30" height="48" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><rect x="178" y="76" width="30" height="48" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><rect x="142" y="62" width="36" height="76" rx="6" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><path d="M112 92h30M112 108h30M178 92h30M178 108h30" stroke="#4fd8ff" stroke-width="2"/><circle cx="160" cy="100" r="8" fill="#ffb547"/>`],
  ['ship-crawler', 'Crawler', `<rect x="118" y="84" width="84" height="52" rx="8" fill="#0d1a2e" stroke="#8ba3bf" stroke-width="3"/><circle cx="136" cy="146" r="10" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><circle cx="184" cy="146" r="10" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M142 108h36M160 108v14" stroke="#ffb547" stroke-width="3"/><circle cx="160" cy="96" r="4" fill="#5dffa8"/>`],
  ['ship-pathfinder', 'Pathfinder', `<path d="M160 46l20 54 44 30-44-6-20 30-20-30-44 6 44-30z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="104" r="8" fill="#5dffa8"/><path d="M160 30v12" stroke="#ffb547" stroke-width="3"/>`],
  ['ship-light-fighter', 'Chasseur léger', `<path d="M74 118l58-16 28-34 28 34 58 16-58 14-28 22-28-22z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="100" r="7" fill="#ffb547"/><path d="M120 132l-16 18M200 132l16 18" stroke="#8ba3bf" stroke-width="3"/>`],
  ['ship-heavy-fighter', 'Chasseur lourd', `<path d="M66 118l62-10 32-40 32 40 62 10-62 22-32 18-32-18z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><circle cx="160" cy="104" r="9" fill="#4fd8ff"/><path d="M110 132l-22 20M210 132l22 20M132 56h56" stroke="#8ba3bf" stroke-width="3"/>`],
  ['ship-cruiser', 'Croiseur', `<path d="M62 112l70-12 28-34 28 34 70 12-70 20-28 26-28-26z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M132 82h56M160 68v54" stroke="#5dffa8" stroke-width="3"/><circle cx="160" cy="108" r="8" fill="#ffb547"/>`],
  ['ship-battleship', 'Cuirassé', `<path d="M54 118l76-14 30-30 30 30 76 14-66 18-40 24-40-24z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><rect x="120" y="110" width="80" height="16" fill="#4fd8ff" opacity="0.3"/><path d="M98 122l-18 14M222 122l18 14" stroke="#8ba3bf" stroke-width="4"/><circle cx="160" cy="78" r="7" fill="#5dffa8"/>`],
  ['ship-battlecruiser', 'Croiseur de bataille', `<path d="M48 116l82-8 30-38 30 38 82 8-74 24-38 22-38-22z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M116 108l44-30 44 30" fill="none" stroke="#5dffa8" stroke-width="3"/><circle cx="160" cy="106" r="8" fill="#ffb547"/>`],
  ['ship-bomber', 'Bombardier', `<path d="M58 122l80-18 22-30 22 30 80 18-62 20-40 24-40-24z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><circle cx="122" cy="120" r="10" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><circle cx="198" cy="120" r="10" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M160 68v22" stroke="#5dffa8" stroke-width="3"/>`],
  ['ship-destroyer', 'Destructeur', `<path d="M46 120l86-6 28-40 28 40 86 6-78 22-36 24-36-24z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M110 104h100M160 64v32" stroke="#ffb547" stroke-width="3"/><circle cx="160" cy="112" r="9" fill="#5dffa8"/>`],
  ['ship-deathstar', 'Étoile de la mort', `<circle cx="160" cy="100" r="58" fill="#0d1a2e" stroke="#8ba3bf" stroke-width="4"/><path d="M114 82c28 14 64 14 92 0M108 116c32-12 72-12 104 0" stroke="#4fd8ff" stroke-width="2" fill="none"/><circle cx="196" cy="82" r="16" fill="#050a14" stroke="#ffb547" stroke-width="3"/><circle cx="196" cy="82" r="6" fill="#5dffa8"/>`],
  ['ship-reaper', 'Reaper', `<path d="M60 120l72-4 28-44 28 44 72 4-64 26-36 16-36-16z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><path d="M124 94l36 22 36-22M124 140l36-18 36 18" stroke="#4fd8ff" stroke-width="2" fill="none"/><circle cx="160" cy="108" r="8" fill="#e6f1ff"/>`],
  // Missions
  ['mission-attack', 'Attaque', `<path d="M66 132l130-52-40 70-16-26z" fill="#0d1a2e" stroke="#ff5d6c" stroke-width="3"/><path d="M196 80l-58 44" stroke="#ffb547" stroke-width="3"/><circle cx="92" cy="126" r="6" fill="#ff5d6c"/>`],
  ['mission-transport', 'Transport', `<rect x="86" y="82" width="84" height="54" rx="8" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M170 96h34l20 20v20h-54z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><circle cx="112" cy="144" r="10" fill="#050a14" stroke="#8ba3bf" stroke-width="3"/><circle cx="194" cy="144" r="10" fill="#050a14" stroke="#8ba3bf" stroke-width="3"/><path d="M104 106h48M104 120h32" stroke="#5dffa8" stroke-width="3"/>`],
  ['mission-colonize', 'Colonisation', `<circle cx="128" cy="100" r="42" fill="#0d1a2e" stroke="#5dffa8" stroke-width="3"/><path d="M96 88c20 10 44 10 64 0M96 112c20-10 44-10 64 0" stroke="#4fd8ff" stroke-width="2" fill="none"/><path d="M214 58l22 42h-44z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><path d="M214 74v18" stroke="#ffb547" stroke-width="3"/><path d="M170 100h34" stroke="#8ba3bf" stroke-width="3" stroke-dasharray="4 4"/>`],
  ['mission-espionage', 'Espionnage', `<ellipse cx="160" cy="100" rx="58" ry="32" fill="none" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="100" r="16" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="100" r="6" fill="#5dffa8"/><path d="M84 68l-12-12M236 68l12-12M84 132l-12 12M236 132l12 12" stroke="#8ba3bf" stroke-width="2"/>`],
  ['mission-recycle', 'Recyclage', `<path d="M92 122l28-34 28 34-14 16h-28z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><path d="M172 122l28-34 28 34-14 16h-28z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><path d="M120 148h80M144 136v24M176 136v24" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="80" r="4" fill="#5dffa8"/><circle cx="138" cy="92" r="3" fill="#8ba3bf"/><circle cx="184" cy="90" r="3" fill="#8ba3bf"/>`],
  ['mission-expedition', 'Expédition', `<path d="M160 42l16 44 44 16-44 16-16 44-16-44-44-16 44-16z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="102" r="8" fill="#5dffa8"/><circle cx="92" cy="72" r="4" fill="#e6f1ff"/><circle cx="232" cy="132" r="3" fill="#e6f1ff"/><path d="M232 68l6 14 14 6-14 6-6 14-6-14-14-6 14-6z" fill="#ffb547" opacity="0.8"/>`],
  ['mission-station', 'Stationnement', `<circle cx="160" cy="104" r="46" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M124 92c22 12 50 12 72 0M124 116c22-12 50-12 72 0" stroke="#5dffa8" stroke-width="2" fill="none"/><path d="M160 30v28M160 150v20" stroke="#ffb547" stroke-width="4"/><rect x="146" y="64" width="28" height="16" rx="4" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/>`],
  ['mission-recall', 'Rappel', `<path d="M196 68l28 32-28 32" fill="none" stroke="#4fd8ff" stroke-width="5"/><path d="M224 100H96" stroke="#4fd8ff" stroke-width="5"/><path d="M120 74l-34 26 34 26" fill="none" stroke="#ffb547" stroke-width="4"/><circle cx="80" cy="100" r="6" fill="#5dffa8"/>`],
  // Écrans et états
  ['ui-welcome-banner', 'Bannière Héritage Stellaire', `<circle cx="252" cy="84" r="48" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M216 74c24 12 48 12 72 0M216 96c24-12 48-12 72 0" stroke="#5dffa8" stroke-width="2" fill="none"/><path d="M96 138l42-58 32 36 20-22 38 44z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M132 92l16 16" stroke="#ffb547" stroke-width="3"/><path d="M64 56l8 18 18 8-18 8-8 18-8-18-18-8 18-8z" fill="#ffb547" opacity="0.8"/>`],
  ['ui-galaxy-banner', 'Bannière Galaxie', `<ellipse cx="160" cy="104" rx="112" ry="30" fill="none" stroke="#4fd8ff" stroke-width="2" opacity="0.7"/><circle cx="70" cy="104" r="10" fill="#ffb547"/><circle cx="132" cy="92" r="14" fill="#4fd8ff"/><circle cx="204" cy="112" r="9" fill="#5dffa8"/><circle cx="256" cy="96" r="12" fill="#8ba3bf"/><path d="M84 104c30-24 64-24 100-8" stroke="#e6f1ff" stroke-width="1.5" fill="none" opacity="0.6"/><circle cx="160" cy="60" r="4" fill="#e6f1ff"/>`],
  ['ui-reports', 'Rapports de mission', `<path d="M96 42h96l32 32v96H96z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M192 42v34h32" fill="none" stroke="#4fd8ff" stroke-width="3"/><path d="M116 92h72M116 112h72M116 132h48" stroke="#8ba3bf" stroke-width="3"/><circle cx="212" cy="138" r="18" fill="#0d1a2e" stroke="#5dffa8" stroke-width="3"/><path d="M204 138l6 6 12-14" stroke="#5dffa8" stroke-width="3" fill="none"/>`],
  ['ui-empty-fleet', 'Aucune flotte', `<path d="M96 126l64-26 64 26-30 22h-68z" fill="#0d1a2e" stroke="#8ba3bf" stroke-width="3" opacity="0.8"/><path d="M118 112l-18-26M202 112l18-26" stroke="#8ba3bf" stroke-width="3" stroke-dasharray="4 5"/><circle cx="160" cy="86" r="18" fill="none" stroke="#4fd8ff" stroke-width="2" opacity="0.5"/><path d="M148 86h24M160 74v24" stroke="#4fd8ff" stroke-width="2" opacity="0.5"/>`],
  ['ui-empty-queue', 'File vide', `<rect x="92" y="58" width="136" height="88" rx="10" fill="#0d1a2e" stroke="#8ba3bf" stroke-width="3"/><path d="M112 82h96M112 104h72M112 126h48" stroke="#4fd8ff" stroke-width="3" opacity="0.5"/><circle cx="226" cy="146" r="14" fill="#0d1a2e" stroke="#ffb547" stroke-width="2"/><path d="M226 138v10M226 152v2" stroke="#ffb547" stroke-width="3"/>`],
  ['ui-empire', 'Empire', `<circle cx="160" cy="100" r="50" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M160 58l12 24 26 4-19 18 5 26-24-13-24 13 5-26-19-18 26-4z" fill="#ffb547"/><path d="M160 30v16M160 154v16M90 100H74M246 100h-16" stroke="#8ba3bf" stroke-width="3"/>`],
  ['ui-fleet', 'Flotte', `<path d="M64 126l84-18 44 18-44 18z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M148 108l34-40 34 40-34-8z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><path d="M90 108l-12-18M230 108l12-18" stroke="#5dffa8" stroke-width="3"/><circle cx="160" cy="78" r="5" fill="#e6f1ff"/>`],  ['building-metal-storage', 'Stockage de métal', `<rect x="102" y="66" width="116" height="92" rx="10" fill="#0d1a2e" stroke="#8ba3bf" stroke-width="3"/><path d="M102 88h116M102 118h116M160 66v92" stroke="#4fd8ff" stroke-width="2"/><circle cx="128" cy="140" r="5" fill="#e6f1ff"/><circle cx="192" cy="140" r="5" fill="#e6f1ff"/>`],
  ['building-crystal-storage', 'Stockage de cristal', `<rect x="102" y="66" width="116" height="92" rx="10" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M126 132l12-44 22 14 22-14 12 44z" fill="#4fd8ff" opacity="0.35"/><path d="M160 88v44M102 88h116" stroke="#e6f1ff" stroke-width="2" opacity="0.6"/>`],
  ['building-deuterium-tank', 'Tank de deutérium', `<rect x="118" y="58" width="84" height="100" rx="24" fill="#0d1a2e" stroke="#5dffa8" stroke-width="3"/><path d="M140 104c12 16 28 16 40 0" stroke="#5dffa8" stroke-width="4" fill="none"/><path d="M118 88h84M118 128h84" stroke="#8ba3bf" stroke-width="2"/><circle cx="160" cy="76" r="5" fill="#e6f1ff"/>`],
  ['building-missile-silo', 'Silo à missiles', `<rect x="122" y="72" width="76" height="84" rx="8" fill="#0d1a2e" stroke="#ff5d6c" stroke-width="3"/><path d="M160 44l18 32h-36z" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><path d="M160 76v56M146 156h28" stroke="#8ba3bf" stroke-width="3"/><circle cx="160" cy="112" r="8" fill="#ff5d6c" opacity="0.7"/>`],
  ['defense-rocket', 'Lance-missiles', `<path d="M160 52l14 44v48h-28V96z" fill="#0d1a2e" stroke="#ff5d6c" stroke-width="3"/><path d="M146 144l-16 16M174 144l16 16M146 112h28" stroke="#8ba3bf" stroke-width="3"/><circle cx="160" cy="84" r="5" fill="#ffb547"/>`],
  ['defense-laser', 'Laser', `<rect x="132" y="92" width="56" height="56" rx="8" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M160 92V44M146 58l14-14 14 14" stroke="#ff5d6c" stroke-width="4" fill="none"/><circle cx="160" cy="112" r="8" fill="#4fd8ff"/><path d="M142 156h36" stroke="#8ba3bf" stroke-width="3"/>`],
  ['defense-ion', 'Canon ionique', `<circle cx="160" cy="104" r="44" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="104" r="22" fill="none" stroke="#5dffa8" stroke-width="3"/><path d="M160 60v-20M160 168v-20M116 104H96M224 104h-20" stroke="#4fd8ff" stroke-width="3"/><circle cx="160" cy="104" r="6" fill="#e6f1ff"/>`],
  ['defense-gauss', 'Canon Gauss', `<rect x="112" y="88" width="96" height="56" rx="10" fill="#0d1a2e" stroke="#ffb547" stroke-width="3"/><path d="M208 104h34M208 128h34M140 144v16M180 144v16" stroke="#8ba3bf" stroke-width="4"/><circle cx="144" cy="116" r="10" fill="none" stroke="#ffb547" stroke-width="3"/><path d="M144 106v20M134 116h20" stroke="#ffb547" stroke-width="2"/>`],
  ['defense-plasma', 'Tourelle plasma', `<circle cx="160" cy="104" r="46" fill="#0d1a2e" stroke="#ff5d6c" stroke-width="3"/><circle cx="160" cy="104" r="24" fill="#ff5d6c" opacity="0.25"/><path d="M160 58v-18M160 168v-18M114 104H96M224 104h-18" stroke="#ffb547" stroke-width="4"/><circle cx="160" cy="104" r="8" fill="#e6f1ff"/>`],
  ['defense-dome', 'Dôme de protection', `<path d="M84 150a76 76 0 01152 0z" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/><path d="M108 150a52 52 0 01104 0" fill="none" stroke="#5dffa8" stroke-width="2" opacity="0.7"/><path d="M84 150h152" stroke="#8ba3bf" stroke-width="4"/><circle cx="160" cy="104" r="6" fill="#ffb547"/>`],
];

for (const [id, title, inner] of items) {
  writeFileSync(join(outDir, `${id}.svg`), frame(title, inner), 'utf8');
}

// Favicon dédié, carré, lisible à 16 px.
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img">
<title>Héritage Stellaire</title>
<rect width="64" height="64" rx="14" fill="#050a14"/>
<circle cx="32" cy="32" r="21" fill="#0d1a2e" stroke="#4fd8ff" stroke-width="3"/>
<path d="M18 27c9 5 19 5 28 0M18 37c9-5 19-5 28 0" stroke="#5dffa8" stroke-width="2" fill="none"/>
<path d="M32 7v7M32 50v7M7 32h7M50 32h7" stroke="#ffb547" stroke-width="2"/>
<circle cx="32" cy="32" r="4" fill="#ffb547"/>
</svg>
`;
writeFileSync(join(process.cwd(), 'apps/web/public/favicon.svg'), favicon, 'utf8');

console.log(`${items.length} illustrations + favicon générés dans ${outDir}`);
