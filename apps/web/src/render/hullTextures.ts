/**
 * Textures PBR procédurales pour les coques de vaisseaux (style Elite Dangerous).
 * Générées une seule fois sur canvas hors écran : zéro téléchargement réseau,
 * panneaux de blindage, lignes de rivets, hublots émissifs et carte de rugosité.
 */

import * as THREE from 'three';

export interface HullTexturePack {
  readonly map: THREE.CanvasTexture;
  readonly bumpMap: THREE.CanvasTexture;
  readonly roughnessMap: THREE.CanvasTexture;
  readonly emissiveMap: THREE.CanvasTexture;
}

let cachedPack: HullTexturePack | null = null;

function createCanvas(size: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

/**
 * Retourne un pack de textures PBR partagé (créé paresseusement).
 * En environnement headless/jsdom sans contexte 2D, retourne null proprement.
 */
export function getHullTexturePack(): HullTexturePack | null {
  if (cachedPack !== null) return cachedPack;
  const size = 256;
  const diffCanvas = createCanvas(size);
  const bumpCanvas = createCanvas(size);
  const roughCanvas = createCanvas(size);
  const emisCanvas = createCanvas(size);
  if (!diffCanvas || !bumpCanvas || !roughCanvas || !emisCanvas) return null;

  const dCtx = diffCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');
  const eCtx = emisCanvas.getContext('2d');
  if (!dCtx || !bCtx || !rCtx || !eCtx) return null;

  // Base métallique sombre
  dCtx.fillStyle = '#bcc8d8';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#5c5c5c';
  rCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Panneaux de blindage géométriques déterministes
  let seed = 0x51a7f3c9;
  const nextRand = (): number => {
    seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let i = 0; i < 42; i += 1) {
    const x = Math.floor(nextRand() * 8) * 32;
    const y = Math.floor(nextRand() * 8) * 32;
    const w = (1 + Math.floor(nextRand() * 3)) * 32;
    const h = (1 + Math.floor(nextRand() * 2)) * 32;
    const shade = 155 + Math.floor(nextRand() * 65);

    dCtx.fillStyle = `rgb(${shade}, ${shade + 8}, ${Math.min(255, shade + 18)})`;
    dCtx.fillRect(x + 1, y + 1, w - 2, h - 2);
    dCtx.strokeStyle = 'rgba(20, 32, 48, 0.72)';
    dCtx.lineWidth = 2;
    dCtx.strokeRect(x, y, w, h);

    const bVal = 110 + Math.floor(nextRand() * 50);
    bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
    bCtx.fillRect(x + 2, y + 2, w - 4, h - 4);
    bCtx.strokeStyle = '#303030';
    bCtx.lineWidth = 2;
    bCtx.strokeRect(x, y, w, h);

    const rVal = 65 + Math.floor(nextRand() * 80);
    rCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
    rCtx.fillRect(x + 1, y + 1, w - 2, h - 2);
  }

  // Bandes techniques et hublots lumineux
  for (let row = 0; row < 12; row += 1) {
    const y = 14 + row * 21;
    const startX = 12 + Math.floor(nextRand() * 120);
    const count = 2 + Math.floor(nextRand() * 5);
    eCtx.fillStyle = row % 3 === 0 ? '#ff9d3b' : '#6ce5ff';
    for (let k = 0; k < count; k += 1) {
      eCtx.fillRect(startX + k * 9, y, 5, 2);
    }
  }

  const configure = (canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  cachedPack = {
    map: configure(diffCanvas, true),
    bumpMap: configure(bumpCanvas, false),
    roughnessMap: configure(roughCanvas, false),
    emissiveMap: configure(emisCanvas, true),
  };
  return cachedPack;
}
