# Tests E2E de l'interface

Les parcours non-3D (onboarding, flotte, clavier, accessibilité, mobile 390 px hors
canvas) tournent partout : ils ne dépendent ni du GPU ni de WebGL.

## Scènes 3D et WebGL

`map3d.spec.ts` et `combat3d.spec.ts` exigent un contexte WebGL réel : ils
attendent un `<canvas>` monté et des images rendues. Le Chromium headless du
poste de test VPS n'expose aucun contexte WebGL
(`canvas.getContext('webgl2') === null`), donc ces specs échouent ou sont
ignorées **par environnement**, pas par régression fonctionnelle.

- Ne pas supprimer ces specs : elles valident les scènes 3D sur une machine
  graphique (poste local ou CI avec GPU/SwiftShader).
- Un échec de type « canvas introuvable après N s » ou « contexte perdu » sur ce
  poste est à classer en skip documenté, avec la sonde WebGL en preuve.
- Les replis 2D (`onFallback2D`, liste 2D, journal 2D) restent, eux, testables
  sans WebGL.
