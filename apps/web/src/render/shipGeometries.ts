/**
 * Géométries spatiales multi-pièces façon Elite Dangerous (axe +Z = avant).
 * Chaque classe combine plusieurs sous-volumes fusionnés (fuselage delta, ailes,
 * nacelles moteurs, pont de commandement, tourelles) pour un rendu silhouette net
 * en InstancedMesh, avec registre d'override GLB/Draco prêt pour Blender.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ShipVisualClass } from '@ogame/sim';

const customRegistry = new Map<ShipVisualClass, THREE.BufferGeometry>();

export function registerCustomShipGeometry(cls: ShipVisualClass, geometry: THREE.BufferGeometry): void {
  customRegistry.set(cls, geometry);
}

/**
 * Charge un modèle GLB Blender et l'enregistre comme géométrie pour une classe de vaisseau.
 */
export async function loadCustomShipGlb(cls: ShipVisualClass, url: string): Promise<void> {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const parts: THREE.BufferGeometry[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry) {
      const cloned = obj.geometry.clone();
      cloned.applyMatrix4(obj.matrixWorld);
      parts.push(normalizePart(cloned));
    }
  });
  if (parts.length > 0) {
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (merged) {
      merged.computeVertexNormals();
      registerCustomShipGeometry(cls, merged);
    }
  }
}

function normalizePart(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (!nonIndexed.getAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }
  if (!nonIndexed.getAttribute('uv')) {
    const count = nonIndexed.getAttribute('position').count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Conserve uniquement position, normal, uv pour garantir la compatibilité mergeGeometries
  for (const name of Object.keys(nonIndexed.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') {
      nonIndexed.deleteAttribute(name);
    }
  }
  return nonIndexed;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map(normalizePart);
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    return new THREE.BoxGeometry(1, 0.5, 1.5);
  }
  merged.computeVertexNormals();
  return merged;
}

function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function cone(r: number, h: number, segs: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, segs);
  g.rotateX(Math.PI / 2);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
}

function cyl(rt: number, rb: number, h: number, segs: number, x = 0, y = 0, z = 0, sx = 1, sy = 1): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, segs);
  g.rotateX(Math.PI / 2);
  g.scale(sx, sy, 1);
  g.translate(x, y, z);
  return g;
}

/**
 * Construit une géométrie multi-pièces fraîche (l'appelant est responsable du dispose()).
 */
export function createShipGeometry(cls: ShipVisualClass): THREE.BufferGeometry {
  const custom = customRegistry.get(cls);
  if (custom) {
    return custom.clone();
  }

  switch (cls) {
    case 'fighter': {
      // Silhouette Cobra MkIII / Eagle : fuselage delta effilé + ailes inclinées + verrière + 2 réacteurs
      return mergeParts([
        cone(0.45, 1.85, 4, 0, 0, 0.15, 1.35, 0.36, 1.0),
        box(1.95, 0.1, 0.72, 0, -0.04, -0.22, 0, 0, 0),
        box(0.28, 0.22, 0.62, 0, 0.14, 0.05),
        cyl(0.11, 0.15, 0.42, 6, -0.34, 0, -0.68),
        cyl(0.11, 0.15, 0.42, 6, 0.34, 0, -0.68),
        box(0.08, 0.26, 0.45, -0.96, 0.08, -0.32, 0, 0, -0.25),
        box(0.08, 0.26, 0.45, 0.96, 0.08, -0.32, 0, 0, 0.25),
      ]);
    }
    case 'cruiser': {
      // Silhouette Python / Krait : proue angulaire allongée + nacelles latérales + pont dorsal
      return mergeParts([
        cone(0.55, 2.8, 6, 0, 0, 0.3, 1.25, 0.45, 1.0),
        box(1.1, 0.42, 1.7, 0, 0, -0.45),
        box(0.36, 0.28, 1.5, -0.82, -0.02, -0.42),
        box(0.36, 0.28, 1.5, 0.82, -0.02, -0.42),
        box(0.42, 0.32, 0.82, 0, 0.34, -0.58),
        cyl(0.16, 0.22, 0.55, 8, -0.82, 0, -1.28),
        cyl(0.16, 0.22, 0.55, 8, 0.82, 0, -1.28),
        cyl(0.18, 0.24, 0.5, 8, 0, 0.02, -1.38),
      ]);
    }
    case 'battleship': {
      // Silhouette Federal Corvette / Anaconda : coque dreadnought en coin + pont massif + pods d'armement + 4 réacteurs
      return mergeParts([
        cone(0.95, 3.8, 4, 0, 0, 0.45, 1.35, 0.48, 1.0),
        box(1.65, 0.62, 2.3, 0, 0, -0.55),
        box(0.75, 0.44, 1.25, 0, 0.48, -0.85),
        box(0.38, 0.24, 0.55, 0, 0.78, -1.1),
        box(0.45, 0.32, 1.8, -1.08, -0.04, -0.45),
        box(0.45, 0.32, 1.8, 1.08, -0.04, -0.45),
        cyl(0.22, 0.28, 0.65, 8, -0.55, 0.06, -1.85),
        cyl(0.22, 0.28, 0.65, 8, 0.55, 0.06, -1.85),
        cyl(0.18, 0.24, 0.6, 8, -1.08, -0.04, -1.55),
        cyl(0.18, 0.24, 0.6, 8, 1.08, -0.04, -1.55),
      ]);
    }
    case 'bomber': {
      // Aile lourde de siège : double fuselage + large aile delta + soute à torpilles
      return mergeParts([
        box(2.5, 0.16, 0.95, 0, 0, -0.15),
        cone(0.55, 2.0, 6, 0, 0.04, 0.25, 1.1, 0.55, 1.0),
        cyl(0.24, 0.28, 1.35, 8, -0.85, -0.12, -0.2),
        cyl(0.24, 0.28, 1.35, 8, 0.85, -0.12, -0.2),
        box(0.5, 0.26, 0.9, 0, -0.2, 0.05),
      ]);
    }
    case 'cargo': {
      // Type-9 Heavy : châssis industriel + 4 conteneurs latéraux + pont avant
      return mergeParts([
        box(0.7, 0.58, 2.2, 0, 0, 0),
        box(0.52, 0.55, 0.82, -0.68, 0, 0.35),
        box(0.52, 0.55, 0.82, 0.68, 0, 0.35),
        box(0.52, 0.55, 0.82, -0.68, 0, -0.55),
        box(0.52, 0.55, 0.82, 0.68, 0, -0.55),
        box(0.52, 0.32, 0.55, 0, 0.42, 0.65),
        cyl(0.2, 0.26, 0.45, 8, -0.28, 0, -1.22),
        cyl(0.2, 0.26, 0.45, 8, 0.28, 0, -1.22),
      ]);
    }
    case 'deathstar': {
      // Sphère monumentale + anneau équatorial + parabole superlaser avant
      const sphere = new THREE.IcosahedronGeometry(2.6, 2);
      const trench = new THREE.TorusGeometry(2.62, 0.11, 8, 32);
      trench.rotateX(Math.PI / 2);
      const dish = new THREE.CylinderGeometry(0.85, 0.4, 0.45, 16);
      dish.rotateX(Math.PI / 2);
      dish.translate(0, 0.72, 2.38);
      return mergeParts([sphere, trench, dish]);
    }
    case 'defense': {
      // Plateforme orbitale octogonale + tourelle + canons jumelés
      const base = new THREE.CylinderGeometry(0.72, 0.95, 0.38, 8);
      const dome = new THREE.SphereGeometry(0.48, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      dome.translate(0, 0.18, 0);
      const barrelL = cyl(0.07, 0.09, 1.15, 6, -0.2, 0.36, 0.52);
      const barrelR = cyl(0.07, 0.09, 1.15, 6, 0.2, 0.36, 0.52);
      return mergeParts([base, dome, barrelL, barrelR]);
    }
  }
}
