import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { disposeObject } from '../src/map3d/GalaxyMap3D.tsx';

describe('cycle de vie WebGL de la carte 3D', () => {
  it('libère les buffers d’instances des InstancedMesh', () => {
    const root = new THREE.Group();
    const mesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 4, 4),
      new THREE.MeshBasicMaterial(),
      2,
    );
    mesh.setColorAt(0, new THREE.Color('#ffffff'));
    const dispose = vi.spyOn(mesh, 'dispose');
    root.add(mesh);

    disposeObject(root);

    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
