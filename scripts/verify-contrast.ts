import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { contrastRatio, parseColorTokens } from '../apps/web/src/contrast.ts';

// Le CSS est découpé dans apps/web/src/styles/ : on concatène tous les
// fichiers pour que les tokens restent trouvés quel que soit le découpage.
const stylesDir = fileURLToPath(new URL('../apps/web/src/styles/', import.meta.url));
const css = readdirSync(stylesDir)
  .filter((file) => file.endsWith('.css'))
  .sort()
  .map((file) => readFileSync(`${stylesDir}${file}`, 'utf8'))
  .join('\n');
const tokens = parseColorTokens(css);
const backgrounds = ['bg-950', 'bg-900', 'bg-800'] as const;
const foregrounds = ['text', 'muted', 'cyan', 'amber', 'red', 'green'] as const;
const MIN = 4.5;
let failures = 0;

console.log('Contraste des tokens UI.md §13 (minimum 4,5:1)');
console.log('fond\\texte'.padEnd(12) + foregrounds.map((f) => f.padStart(8)).join(''));
for (const bgName of backgrounds) {
  const bg = tokens[bgName];
  if (bg === undefined) {
    console.error(`Token --${bgName} absent`);
    failures += 1;
    continue;
  }
  const cells: string[] = [];
  for (const fgName of foregrounds) {
    const fg = tokens[fgName];
    if (fg === undefined) {
      cells.push('MANQUANT'.padStart(8));
      failures += 1;
      continue;
    }
    const ratio = contrastRatio(fg, bg);
    const ok = ratio >= MIN;
    if (!ok) failures += 1;
    cells.push(`${ratio.toFixed(2)}${ok ? '' : '!'}`.padStart(8));
  }
  console.log(bgName.padEnd(12) + cells.join(''));
}

const primary = tokens['bg-950'];
const cyan = tokens['cyan'];
const red = tokens['red'];
if (primary !== undefined && cyan !== undefined) {
  const ratio = contrastRatio(primary, cyan);
  console.log(`texte --bg-950 sur --cyan : ${ratio.toFixed(2)}`);
  if (ratio < MIN) failures += 1;
}
if (primary !== undefined && red !== undefined) {
  const ratio = contrastRatio(primary, red);
  console.log(`texte --bg-950 sur --red : ${ratio.toFixed(2)}`);
  if (ratio < MIN) failures += 1;
}

if (failures > 0) {
  console.error(`\n${failures} paire(s) sous ${MIN}:1`);
  process.exit(1);
}
console.log('\nPASS : toutes les paires texte/fond atteignent 4,5:1.');
