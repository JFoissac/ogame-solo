import { chromium } from '@playwright/test';

const base = (process.env.STAGING_URL ?? 'https://ogame-staging.169-58-117-253.sslip.io').replace(
  /\/$/,
  '',
);
const player = process.env.STAGING_PLAYER ?? 'jeff';
const routes = [
  ['today', 'Tableau de bord'],
  ['buildings', 'Bâtiments'],
  ['research', 'Recherche'],
  ['shipyard', 'Chantier'],
  ['fleet', 'Flotte'],
  ['galaxy', 'Galaxie'],
  ['reports', 'Rapports'],
  ['diplomacy', 'Diplomatie'],
  ['settings', 'Réglages'],
  ['help', 'Aide & Glossaire'],
];

function fail(message) {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
}

function overflowOf(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
}

async function dismissOverlay(page) {
  const dialog = page.getByRole('dialog').first();
  if ((await dialog.count()) === 0 || !(await dialog.isVisible().catch(() => false))) return;
  for (const name of ['Plus tard', 'Fermer', 'J’ai compris', 'Fermer le rapport']) {
    const button = dialog.getByRole('button', { name, exact: false }).first();
    if ((await button.count()) > 0) {
      await button.click().catch(() => undefined);
      await page.waitForTimeout(200);
      return;
    }
  }
}

const browser = await chromium.launch();
const summary = [];
try {
  // 1. Écran d'entrée sans cookie, au premier passage sur téléphone.
  const entryContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const entry = await entryContext.newPage();
  await entry.goto(`${base}/`, { waitUntil: 'networkidle', timeout: 60_000 });
  await entry.getByRole('heading', { name: 'Quel est votre pseudo ?' }).waitFor({ timeout: 20_000 });
  await entry.getByLabel('Votre pseudo').waitFor({ state: 'visible' });
  const entryOverflow = await overflowOf(entry);
  if (entryOverflow.scrollWidth > entryOverflow.innerWidth) {
    fail(`entrée déborde (${entryOverflow.scrollWidth} > ${entryOverflow.innerWidth})`);
  }
  summary.push({ screen: 'entrée', ...entryOverflow });
  await entryContext.close();

  // 2. Monde existant rattaché au pseudo par défaut, sans modifier la partie.
  const gameContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await gameContext.addCookies([
    { name: 'ogame_player', value: player, domain: new URL(base).hostname, path: '/' },
  ]);
  await gameContext.addInitScript(() => localStorage.setItem('hs-tutorial-skip', '1'));
  const page = await gameContext.newPage();
  for (const [route, heading] of routes) {
    await page.goto(`${base}/#/${route}`, { waitUntil: 'networkidle', timeout: 60_000 });
    await dismissOverlay(page);
    const title = page.getByRole('heading', { level: 1, name: heading });
    await title.waitFor({ state: 'visible', timeout: 25_000 }).catch(() => undefined);
    if (!(await title.isVisible().catch(() => false))) {
      fail(`${route} : titre « ${heading} » absent`);
      continue;
    }
    const overflow = await overflowOf(page);
    if (overflow.scrollWidth > overflow.innerWidth) {
      fail(`${route} déborde (${overflow.scrollWidth} > ${overflow.innerWidth})`);
    }
    summary.push({ screen: route, ...overflow });
  }

  // Navigation mobile et changement de pseudo accessibles dans le tiroir.
  await page.goto(`${base}/#/today`, { waitUntil: 'networkidle' });
  await dismissOverlay(page);
  const nav = page.locator('nav');
  const navHeight = (await nav.boundingBox())?.height ?? 999;
  if (navHeight > 64) fail(`barre mobile trop haute (${navHeight})`);
  await nav.getByRole('button', { name: 'Menu' }).click();
  const switchButton = page.getByRole('button', { name: 'Changer de pseudo' });
  if (!(await switchButton.isVisible().catch(() => false))) {
    fail('bouton « Changer de pseudo » absent du tiroir mobile');
  }

  // Arbre technologique : 60 cartes et barre de zoom entièrement visible.
  await page.goto(`${base}/#/help`, { waitUntil: 'networkidle' });
  const nodes = await page.locator('.tech-node').count();
  if (nodes !== 60) fail(`arbre : ${nodes} nœuds au lieu de 60`);
  const zoom = await page.locator('.tech-zoom').boundingBox();
  const canvas = await page.locator('.tech-viewport').boundingBox();
  if (zoom === null) fail('barre de zoom absente');
  if (zoom !== null && (zoom.x < 0 || zoom.x + zoom.width > 390)) {
    fail('barre de zoom coupée sur mobile');
  }
  if (zoom !== null && canvas !== null && zoom.y + zoom.height > canvas.y + 1) {
    fail('barre de zoom chevauche le canvas');
  }
  summary.push({ screen: 'help-tree', nodes, zoom, canvas });

  if (process.env.STAGING_MOBILE_SCREENSHOT === '1') {
    await page.screenshot({ path: '/tmp/opencode/staging-mobile-help.png', fullPage: false });
  }
  console.log(JSON.stringify({ ok: process.exitCode !== 1, player, routes: summary }, null, 2));
} finally {
  await browser.close();
}
