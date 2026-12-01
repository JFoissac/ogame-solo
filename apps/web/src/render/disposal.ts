/**
 * Nettoyage déterministe des ressources GPU Three.js.
 * Garantit 0 fuite de BufferGeometry / Material / Texture entre changements de scène
 * et au démontage React.
 */

import * as THREE from 'three';

function disposeMaterial(mat: THREE.Material): void {
  const rec = mat as unknown as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    const val = rec[key];
    if (val instanceof THREE.Texture) {
      val.dispose();
    }
  }
  if (mat instanceof THREE.ShaderMaterial) {
    for (const uniform of Object.values(mat.uniforms)) {
      if (uniform && uniform.value instanceof THREE.Texture) {
        uniform.value.dispose();
      }
    }
  }
  mat.dispose();
}

export function disposeObject3D(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    const meshLike = obj as THREE.Mesh;
    if (meshLike.geometry instanceof THREE.BufferGeometry) {
      geometries.add(meshLike.geometry);
    }
    if (Array.isArray(meshLike.material)) {
      for (const m of meshLike.material) {
        if (m instanceof THREE.Material) {
          materials.add(m);
        }
      }
    } else if (meshLike.material instanceof THREE.Material) {
      materials.add(meshLike.material);
    }
  });

  for (const g of geometries) {
    g.dispose();
  }
  for (const m of materials) {
    disposeMaterial(m);
  }

  root.clear();
}
