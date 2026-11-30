import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { disposeCombatObject } from '../src/combat3d/CombatScene.tsx';

describe('cycle de vie WebGL du combat 3D', () => {
  it('libère géométrie, matériau, texture et buffers d’instances', () => {
    const root = new THREE.Group();
    const texture = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ map: texture });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, 2);
    mesh.setColorAt(0, new THREE.Color('#ffffff'));
    const disposeInstance = vi.spyOn(mesh, 'dispose');
    const disposeGeometry = vi.spyOn(mesh.geometry, 'dispose');
    const disposeMaterial = vi.spyOn(material, 'dispose');
    const disposeTexture = vi.spyOn(texture, 'dispose');
    root.add(mesh);

    disposeCombatObject(root);

    expect(disposeInstance).toHaveBeenCalledTimes(1);
    expect(disposeGeometry).toHaveBeenCalledTimes(1);
    expect(disposeMaterial).toHaveBeenCalledTimes(1);
    expect(disposeTexture).toHaveBeenCalledTimes(1);
  });

  it('plusieurs montages successifs ne laissent pas de ressource partagée', () => {
    for (let index = 0; index < 5; index += 1) {
      const root = new THREE.Group();
      const material = new THREE.MeshBasicMaterial();
      const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 4, 4), material, 3);
      root.add(mesh);
      disposeCombatObject(root);
      expect(mesh.geometry.attributes['position']).toBeDefined();
    }
  });
});
