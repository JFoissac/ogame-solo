/**
 * Géométries low-poly procédurales distinctes par classe de vaisseau (axe +Z = avant).
 * Permet un rendu net immédiatement sans fichier GLB, avec un registre d'override
 * pour brancher plus tard les modèles Kenney / Quaternius optimisés Draco.
 */

import * as THREE from 'three';
import type { ShipVisualClass } from '@ogame/sim';

const customRegistry = new Map<ShipVisualClass, THREE.BufferGeometry>();

export function registerCustomShipGeometry(cls: ShipVisualClass, geometry: THREE.BufferGeometry): void {
  customRegistry.set(cls, geometry);
}

/**
 * Construit une géométrie fraîche (l'appelant est responsable du dispose()).
 */
export function createShipGeometry(cls: ShipVisualClass): THREE.BufferGeometry {
  const custom = customRegistry.get(cls);
  if (custom) {
    return custom.clone();
  }

  switch (cls) {
    case 'fighter': {
      // Delta effilé pointant vers +Z
      const g = new THREE.ConeGeometry(0.42, 1.45, 4);
      g.rotateX(Math.PI / 2);
      g.scale(1.25, 0.35, 1.0);
      return g;
    }
    case 'cruiser': {
      // Fuselage angulaire allongé
      const g = new THREE.CylinderGeometry(0.28, 0.52, 2.4, 6);
      g.rotateX(Math.PI / 2);
      g.scale(1.15, 0.55, 1.0);
      return g;
    }
    case 'battleship': {
      // Croiseur lourd massif
      const g = new THREE.BoxGeometry(1.15, 0.65, 3.3);
      return g;
    }
    case 'bomber': {
      // Aile large type bombardier de siège
      const g = new THREE.OctahedronGeometry(0.85, 0);
      g.scale(1.65, 0.42, 1.35);
      return g;
    }
    case 'cargo': {
      // Transporteur modulaire
      const g = new THREE.BoxGeometry(0.85, 0.72, 1.85);
      return g;
    }
    case 'deathstar': {
      // Sphère monumentale à facettes nettes
      return new THREE.IcosahedronGeometry(2.6, 2);
    }
    case 'defense': {
      // Tourelle orbitale octogonale
      const g = new THREE.CylinderGeometry(0.35, 0.62, 0.95, 8);
      g.rotateX(Math.PI / 2);
      return g;
    }
  }
}
