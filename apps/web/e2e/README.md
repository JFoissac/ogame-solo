# Tests E2E de l'interface

## Sans WebGL (CI headless classique)

Les parcours non-3D tournent partout. Si le Chromium n'a pas de contexte WebGL,
`map3d.spec.ts` et `combat3d.spec.ts` échouent : ce sont alors des skips
d'environnement, à documenter avec la sonde
`canvas.getContext('webgl2') === null`, jamais à supprimer.

## Avec WebGL sur ce VPS

Le Chromium de Playwright expose WebGL dès qu'un serveur X est présent. Commande
exacte utilisée sur le VPS :

    xvfb-run -a pnpm exec playwright test apps/web/e2e/map3d.spec.ts apps/web/e2e/combat3d.spec.ts --reporter=line

Résultat mesuré : 9/9 specs 3D passées (carte + combat, clavier, mobile 390 px,
perte de contexte, mouvement réduit). `xvfb-run` est obligatoire en headless ;
sans lui, le processus GPU ne démarre pas et `getContext('webgl2')` renvoie null.

## Mesure de fps

Outil manuel, hors exécution par défaut :

    MEASURE_3D=1 xvfb-run -a pnpm exec playwright test apps/web/e2e/perf3d.spec.ts --workers=1 --reporter=line

Il échantillonne `window.__map3d.info().fps` et `window.__combat3d.info().fps`
pendant 60 s et affiche moyenne et pire image. Sur ce VPS la 3D tourne en
rendu logiciel (SwiftShader/Xvfb) : les chiffres ne représentent pas un GPU réel.
