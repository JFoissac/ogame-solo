/**
 * Phase 7 — Vue Système Solaire 3D.
 * Soleil procédural, orbites non-linéaires (positions 1..15), planètes shader,
 * lunes, champs de débris (InstancedMesh) et trajectoires de flottes locales.
 */

import * as THREE from 'three';
import type { PickEvent, Planet3DNode, RenderQuality, System3DSnapshot } from '../contracts';
import { RELATION_COLORS } from '../contracts';
import { disposeObject3D } from '../disposal';
import { createPlanetMaterial, createSunMaterial } from '../shaders';

interface PlanetRuntime {
  readonly node: Planet3DNode;
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly orbitRadius: number;
  readonly angle: number;
  readonly moonPivot?: THREE.Group;
}

export class SystemScene {
  public readonly root = new THREE.Group();
  private sunMaterial: THREE.ShaderMaterial | null = null;
  private planets: PlanetRuntime[] = [];
  private readonly pickTargets: THREE.Mesh[] = [];
  private readonly debrisGroup = new THREE.Group();

  constructor(private readonly quality: RenderQuality) {}

  public static orbitRadiusForPosition(position: number): number {
    // Espacement non-linéaire pour que les 15 orbites restent lisibles
    return 6.5 + Math.pow(position, 0.92) * 3.1;
  }

  public setSnapshot(snapshot: System3DSnapshot): void {
    this.dispose();

    const segs = this.quality === 'high' ? 48 : 24;
    const sunGeo = new THREE.SphereGeometry(3.4, segs, segs);
    this.sunMaterial = createSunMaterial(snapshot.starColorHex);
    const sunMesh = new THREE.Mesh(sunGeo, this.sunMaterial);
    this.root.add(sunMesh);

    const sunLight = new THREE.PointLight(snapshot.starColorHex, 2.2, 220, 0.4);
    this.root.add(sunLight);

    for (const p of snapshot.planets) {
      const r = SystemScene.orbitRadiusForPosition(p.position);

      // Orbite fine
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 72; i += 1) {
        const a = (i / 72) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      const orbitGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const orbitMat = new THREE.LineBasicMaterial({
        color: p.ownerName ? RELATION_COLORS[p.relation] : 0x263850,
        transparent: true,
        opacity: p.ownerName ? 0.35 : 0.16,
      });
      this.root.add(new THREE.LineLoop(orbitGeo, orbitMat));

      // Planète procédurale
      const angle = (p.position * 2.39996 + snapshot.systemIndex * 0.7) % (Math.PI * 2);
      const size = p.archetype === 'gas' ? 1.25 : 0.65 + (p.position % 3) * 0.14;
      const pGeo = new THREE.SphereGeometry(size, segs, segs);
      const pMat = createPlanetMaterial(p.archetype, p.ownerName !== null, p.position * 1.37);
      const pMesh = new THREE.Mesh(pGeo, pMat);
      pMesh.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      pMesh.userData = { planetNode: p };
      this.root.add(pMesh);
      this.pickTargets.push(pMesh);

      // Lune éventuelle
      let moonPivot: THREE.Group | undefined;
      if (p.hasMoon) {
        moonPivot = new THREE.Group();
        moonPivot.position.copy(pMesh.position);
        const moonGeo = new THREE.SphereGeometry(0.22, 16, 16);
        const moonMat = new THREE.MeshStandardMaterial({ color: 0x9fb3c8, roughness: 0.85 });
        const moonMesh = new THREE.Mesh(moonGeo, moonMat);
        moonMesh.position.set(size + 0.75, 0.12, 0);
        moonPivot.add(moonMesh);
        this.root.add(moonPivot);
      }

      // Champ de débris (InstancedMesh)
      if (p.debrisTotal > 0) {
        const shardCount = this.quality === 'high' ? 40 : 16;
        const shardGeo = new THREE.TetrahedronGeometry(0.09);
        const shardMat = new THREE.MeshBasicMaterial({ color: 0xffb547 });
        const debrisMesh = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
        const mat4 = new THREE.Matrix4();
        const quat = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        for (let i = 0; i < shardCount; i += 1) {
          const da = (i / shardCount) * Math.PI * 2;
          const dr = size + 0.55 + (i % 5) * 0.11;
          const pos = new THREE.Vector3(
            pMesh.position.x + Math.cos(da) * dr,
            ((i % 3) - 1) * 0.18,
            pMesh.position.z + Math.sin(da) * dr,
          );
          quat.setFromEuler(new THREE.Euler(i, i * 0.7, 0));
          scale.setScalar(0.7 + (i % 4) * 0.25);
          mat4.compose(pos, quat, scale);
          debrisMesh.setMatrixAt(i, mat4);
        }
        debrisMesh.instanceMatrix.needsUpdate = true;
        this.debrisGroup.add(debrisMesh);
      }

      this.planets.push({
        node: p,
        mesh: pMesh,
        material: pMat,
        orbitRadius: r,
        angle,
        moonPivot,
      });
    }

    this.root.add(this.debrisGroup);
  }

  public update(dtSec: number): void {
    if (this.sunMaterial) {
      const u = this.sunMaterial.uniforms['uTime'];
      if (u) u.value = (u.value as number) + dtSec;
    }

    for (const p of this.planets) {
      p.mesh.rotation.y += dtSec * 0.18;
      const u = p.material.uniforms['uTime'];
      if (u) u.value = (u.value as number) + dtSec;
      const lightDir = p.material.uniforms['uLightDir'];
      if (lightDir && lightDir.value instanceof THREE.Vector3) {
        lightDir.value.copy(p.mesh.position).negate().normalize();
      }
      if (p.moonPivot) {
        p.moonPivot.rotation.y += dtSec * 0.55;
      }
    }
  }

  public pick(raycaster: THREE.Raycaster): PickEvent {
    const hits = raycaster.intersectObjects(this.pickTargets, false);
    const first = hits[0];
    if (first) {
      const node = first.object.userData['planetNode'] as Planet3DNode | undefined;
      if (node) {
        return { kind: 'planet', position: node.position, node };
      }
    }
    return { kind: 'none' };
  }

  public getPlanetWorldPosition(position: number): THREE.Vector3 | null {
    const found = this.planets.find((p) => p.node.position === position);
    return found ? found.mesh.position.clone() : null;
  }

  public dispose(): void {
    disposeObject3D(this.root);
    this.sunMaterial = null;
    this.planets = [];
    this.pickTargets.length = 0;
  }
}
