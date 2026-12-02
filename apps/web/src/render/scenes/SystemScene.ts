/**
 * Vue Système Solaire 3D façon Elite Dangerous :
 * - Étoile spectrale animée + couronne volumétrique GLSL
 * - Planètes procédurales (océans spéculaires, cités nocturnes, atmosphère Rayleigh)
 * - Couche nuageuse rotative + anneaux planétaires translucides + lunes en orbite
 * - Champs de débris tournoyants (InstancedMesh)
 */

import * as THREE from 'three';
import type {
  PickEvent,
  Planet3DNode,
  ProjectedLabel,
  RenderQuality,
  System3DSnapshot,
} from '../contracts';
import { RELATION_COLORS } from '../contracts';
import { disposeObject3D } from '../disposal';
import {
  createCloudLayerMaterial,
  createPlanetMaterial,
  createPlanetRingMaterial,
  createStarCoronaMaterial,
  createSunMaterial,
} from '../shaders';

interface PlanetRuntime {
  readonly node: Planet3DNode;
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly cloudMesh?: THREE.Mesh;
  readonly cloudMaterial?: THREE.ShaderMaterial;
  readonly orbitRadius: number;
  readonly angle: number;
  readonly moonPivot?: THREE.Group;
  readonly debrisMesh?: THREE.InstancedMesh;
}

interface SlotBeaconRuntime {
  readonly position: number;
  readonly isExpedition: boolean;
  readonly label: string;
  readonly subtitle: string;
  readonly mesh: THREE.Mesh;
}

export class SystemScene {
  public readonly root = new THREE.Group();
  private sunMaterial: THREE.ShaderMaterial | null = null;
  private coronaMaterial: THREE.ShaderMaterial | null = null;
  private planets: PlanetRuntime[] = [];
  private slotBeacons: SlotBeaconRuntime[] = [];
  private readonly pickTargets: THREE.Mesh[] = [];
  private readonly debrisGroup = new THREE.Group();
  private readonly tempProj = new THREE.Vector3();

  constructor(private readonly quality: RenderQuality) {}

  public static orbitRadiusForPosition(position: number): number {
    return 6.8 + Math.pow(position, 0.92) * 3.15;
  }

  public setSnapshot(snapshot: System3DSnapshot): void {
    this.dispose();

    const segs = this.quality === 'high' ? 48 : 24;
    const sunGeo = new THREE.SphereGeometry(3.5, segs, segs);
    this.sunMaterial = createSunMaterial(snapshot.starColorHex);
    const sunMesh = new THREE.Mesh(sunGeo, this.sunMaterial);
    this.root.add(sunMesh);

    // Couronne solaire volumétrique (glow additif)
    const coronaGeo = new THREE.SphereGeometry(5.1, segs, segs);
    this.coronaMaterial = createStarCoronaMaterial(snapshot.starColorHex);
    const coronaMesh = new THREE.Mesh(coronaGeo, this.coronaMaterial);
    this.root.add(coronaMesh);

    const sunLight = new THREE.PointLight(snapshot.starColorHex, 2.6, 260, 0.35);
    this.root.add(sunLight);
    this.root.add(new THREE.AmbientLight(0x284060, 0.65));

    for (const p of snapshot.planets) {
      const r = SystemScene.orbitRadiusForPosition(p.position);

      // Orbite fine
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 84; i += 1) {
        const a = (i / 84) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      const orbitGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const orbitMat = new THREE.LineBasicMaterial({
        color: p.ownerName ? RELATION_COLORS[p.relation] : 0x263850,
        transparent: true,
        opacity: p.ownerName ? 0.42 : 0.18,
      });
      this.root.add(new THREE.LineLoop(orbitGeo, orbitMat));

      // Place les planètes sur le secteur avant (+Z/+X) pour qu'elles soient bien visibles au chargement
      const angle = 0.65 + ((p.position * 0.43 + snapshot.systemIndex * 0.17) % 1.8);
      const size = p.archetype === 'gas' ? 1.55 : 0.88 + (p.position % 3) * 0.16;
      const pGeo = new THREE.SphereGeometry(size, segs, segs);
      const pMat = createPlanetMaterial(p.archetype, p.ownerName !== null, p.position * 1.37 + snapshot.systemIndex * 0.19);
      const pMesh = new THREE.Mesh(pGeo, pMat);
      pMesh.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      pMesh.userData = { planetNode: p };
      this.root.add(pMesh);
      this.pickTargets.push(pMesh);

      // Couche nuageuse rotative pour planètes telluriques & océaniques
      let cloudMesh: THREE.Mesh | undefined;
      let cloudMaterial: THREE.ShaderMaterial | undefined;
      if (this.quality === 'high' && (p.archetype === 'terrestrial' || p.archetype === 'ocean')) {
        const cGeo = new THREE.SphereGeometry(size * 1.028, 32, 32);
        cloudMaterial = createCloudLayerMaterial(p.position * 2.1);
        cloudMesh = new THREE.Mesh(cGeo, cloudMaterial);
        cloudMesh.position.copy(pMesh.position);
        this.root.add(cloudMesh);
      }

      // Anneaux planétaires sur géantes gazeuses et certaines planètes glacées
      if (p.archetype === 'gas' || (p.archetype === 'ice' && p.position % 2 === 0)) {
        const ringGeo = new THREE.RingGeometry(size * 1.4, size * 2.35, 64);
        const ringMat = createPlanetRingMaterial(p.archetype === 'ice' ? 0x9bd4f0 : 0xd4b68c);
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.position.copy(pMesh.position);
        ringMesh.rotation.x = Math.PI / 2 - 0.34;
        ringMesh.rotation.y = (p.position % 5) * 0.25;
        this.root.add(ringMesh);
      }

      // Lune en orbite
      let moonPivot: THREE.Group | undefined;
      if (p.hasMoon) {
        moonPivot = new THREE.Group();
        moonPivot.position.copy(pMesh.position);
        const moonGeo = new THREE.SphereGeometry(0.24, 18, 18);
        const moonMat = new THREE.MeshStandardMaterial({ color: 0xb2c4d6, roughness: 0.82, metalness: 0.1 });
        const moonMesh = new THREE.Mesh(moonGeo, moonMat);
        moonMesh.position.set(size + 0.9, 0.14, 0);
        moonPivot.add(moonMesh);
        this.root.add(moonPivot);
      }

      // Champ de débris (InstancedMesh)
      let debrisMesh: THREE.InstancedMesh | undefined;
      if (p.debrisTotal > 0) {
        const shardCount = this.quality === 'high' ? 48 : 18;
        const shardGeo = new THREE.TetrahedronGeometry(0.1);
        const shardMat = new THREE.MeshBasicMaterial({ color: 0xffb547 });
        debrisMesh = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
        const mat4 = new THREE.Matrix4();
        const quat = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        for (let i = 0; i < shardCount; i += 1) {
          const da = (i / shardCount) * Math.PI * 2;
          const dr = size + 0.62 + (i % 5) * 0.12;
          const pos = new THREE.Vector3(
            Math.cos(da) * dr,
            ((i % 3) - 1) * 0.2,
            Math.sin(da) * dr,
          );
          quat.setFromEuler(new THREE.Euler(i, i * 0.7, 0));
          scale.setScalar(0.7 + (i % 4) * 0.25);
          mat4.compose(pos, quat, scale);
          debrisMesh.setMatrixAt(i, mat4);
        }
        debrisMesh.position.copy(pMesh.position);
        debrisMesh.instanceMatrix.needsUpdate = true;
        this.debrisGroup.add(debrisMesh);
      }

      this.planets.push({
        node: p,
        mesh: pMesh,
        material: pMat,
        cloudMesh,
        cloudMaterial,
        orbitRadius: r,
        angle,
        moonPivot,
        debrisMesh,
      });
    }

    // Balises cliquables pour positions colonisables clés (2 = Chaud, 7 = Tempéré, 14 = Froid) + Pos. 16 Expédition
    const occupiedPositions = new Set(snapshot.planets.map((p) => p.position));
    const slotSpecs: { pos: number; angle: number; color: number; label: string; subtitle: string; isExpedition: boolean }[] = [
      { pos: 2, angle: 0.35, color: 0xff9f43, label: 'Pos. 2 · Libre', subtitle: 'Chaud (Cristal)', isExpedition: false },
      { pos: 7, angle: 1.45, color: 0x5dffa8, label: 'Pos. 7 · Libre', subtitle: 'Tempéré (Champs)', isExpedition: false },
      { pos: 14, angle: 2.35, color: 0x38bdf8, label: 'Pos. 14 · Libre', subtitle: 'Froid (Deut.)', isExpedition: false },
      { pos: 16, angle: 0.95, color: 0xf59e0b, label: 'Pos. 16 · Expédition', subtitle: 'Espace profond', isExpedition: true },
    ];

    for (const spec of slotSpecs) {
      if (!spec.isExpedition && occupiedPositions.has(spec.pos)) continue;
      const r = SystemScene.orbitRadiusForPosition(spec.pos);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 72; i += 1) {
        const a = (i / 72) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      const orbitGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const orbitMat = new THREE.LineBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: spec.isExpedition ? 0.34 : 0.16,
      });
      this.root.add(new THREE.LineLoop(orbitGeo, orbitMat));

      const beaconMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(spec.isExpedition ? 0.72 : 0.52, 0),
        new THREE.MeshBasicMaterial({
          color: spec.color,
          wireframe: !spec.isExpedition,
          transparent: true,
          opacity: spec.isExpedition ? 0.9 : 0.75,
        }),
      );
      beaconMesh.position.set(Math.cos(spec.angle) * r, 0, Math.sin(spec.angle) * r);
      beaconMesh.userData = { slotPosition: spec.pos, isExpedition: spec.isExpedition };
      this.root.add(beaconMesh);
      this.pickTargets.push(beaconMesh);
      this.slotBeacons.push({
        position: spec.pos,
        isExpedition: spec.isExpedition,
        label: spec.label,
        subtitle: spec.subtitle,
        mesh: beaconMesh,
      });
    }

    this.root.add(this.debrisGroup);
  }

  public update(dtSec: number): void {
    if (this.sunMaterial) {
      const u = this.sunMaterial.uniforms['uTime'];
      if (u) u.value = (u.value as number) + dtSec;
    }
    if (this.coronaMaterial) {
      const u = this.coronaMaterial.uniforms['uTime'];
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
      if (p.cloudMesh && p.cloudMaterial) {
        p.cloudMesh.rotation.y += dtSec * 0.24;
        const cu = p.cloudMaterial.uniforms['uTime'];
        if (cu) cu.value = (cu.value as number) + dtSec;
        const cl = p.cloudMaterial.uniforms['uLightDir'];
        if (cl && cl.value instanceof THREE.Vector3) {
          cl.value.copy(p.mesh.position).negate().normalize();
        }
      }
      if (p.moonPivot) {
        p.moonPivot.rotation.y += dtSec * 0.55;
      }
      if (p.debrisMesh) {
        p.debrisMesh.rotation.y += dtSec * 0.35;
      }
    }
    for (const slot of this.slotBeacons) {
      slot.mesh.rotation.y += dtSec * 0.9;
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
      const slotPos = first.object.userData['slotPosition'] as number | undefined;
      if (slotPos !== undefined) {
        return {
          kind: 'slot',
          position: slotPos,
          isExpedition: Boolean(first.object.userData['isExpedition']),
        };
      }
    }
    return { kind: 'none' };
  }

  public computeProjectedLabels(
    camera: THREE.Camera,
    width: number,
    height: number,
  ): ProjectedLabel[] {
    if (width <= 0 || height <= 0) return [];
    const labels: ProjectedLabel[] = [];
    const projectPoint = (pos: THREE.Vector3): { x: number; y: number } | null => {
      this.tempProj.copy(pos).project(camera);
      if (this.tempProj.z < -1 || this.tempProj.z > 1) return null;
      const x = (this.tempProj.x * 0.5 + 0.5) * width;
      const y = (-this.tempProj.y * 0.5 + 0.5) * height;
      if (x < 40 || x > width - 40 || y < 56 || y > height - 42) return null;
      return { x, y };
    };

    for (const p of this.planets) {
      const anchor = p.mesh.position.clone();
      anchor.y += 1.6;
      const pt = projectPoint(anchor);
      if (!pt) continue;
      labels.push({
        id: `planet:${p.node.position}`,
        kind: 'planet',
        x: pt.x,
        y: pt.y,
        title: `Pos. ${p.node.position} · ${p.node.name}`,
        subtitle: p.node.ownerName ?? undefined,
        tone: p.node.relation,
        position: p.node.position,
        hasDebris: p.node.debrisTotal > 0,
      });
    }

    for (const slot of this.slotBeacons) {
      const anchor = slot.mesh.position.clone();
      anchor.y += 1.25;
      const pt = projectPoint(anchor);
      if (!pt) continue;
      labels.push({
        id: `slot:${slot.position}`,
        kind: slot.isExpedition ? 'expedition' : 'planet',
        x: pt.x,
        y: pt.y,
        title: slot.label,
        subtitle: slot.subtitle,
        tone: slot.isExpedition ? 'daily' : 'ally',
        position: slot.position,
      });
    }

    return labels;
  }

  public getPlanetWorldPosition(position: number): THREE.Vector3 | null {
    const found = this.planets.find((p) => p.node.position === position);
    if (found) return found.mesh.position.clone();
    const slot = this.slotBeacons.find((s) => s.position === position);
    return slot ? slot.mesh.position.clone() : null;
  }

  public dispose(): void {
    disposeObject3D(this.root);
    this.sunMaterial = null;
    this.coronaMaterial = null;
    this.planets = [];
    this.slotBeacons = [];
    this.pickTargets.length = 0;
  }
}
