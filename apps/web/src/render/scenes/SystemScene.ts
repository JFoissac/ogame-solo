/**
 * Vue Système Solaire 3D façon Elite Dangerous :
 * - Étoile spectrale animée + couronne volumétrique GLSL
 * - Planètes procédurales (océans spéculaires, cités nocturnes, atmosphère Rayleigh)
 * - Couche nuageuse rotative + anneaux planétaires translucides + lunes en orbite
 * - Champs de débris tournoyants (InstancedMesh)
 */

import * as THREE from 'three';
import type {
  Fleet3DNode,
  PickEvent,
  Planet3DNode,
  ProjectedLabel,
  RenderQuality,
  ScreenTarget,
  System3DSnapshot,
} from '../contracts';
import { placeLabels, type LabelCandidate } from '../labelLayout';
import { RELATION_COLORS } from '../contracts';
import { disposeObject3D } from '../disposal';
import {
  createCloudLayerMaterial,
  createPlanetMaterial,
  createPlanetRingMaterial,
  createStarCoronaMaterial,
  createSunMaterial,
} from '../shaders';

/** Agrandissement des planètes (lisibilité > réalisme d'échelle). */
const PLANET_SCALE = 1.8;
/** Orbites : un seul neutre discret, sauf celles du joueur. */
const ORBIT_NEUTRAL = 0x8fa3bd;
const SLOT_HEX = 0x9fb3c8;
const EXPEDITION_HEX = 0xd8c9a3;

interface PlanetRuntime {
  readonly node: Planet3DNode;
  readonly mesh: THREE.Mesh;
  readonly size: number;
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
  readonly size: number;
}

interface SystemFleetRuntime {
  readonly fleet: Fleet3DNode;
  readonly curve: THREE.QuadraticBezierCurve3;
  readonly mesh: THREE.Mesh;
}

function systemSignature(snapshot: System3DSnapshot): string {
  const planetsKey = snapshot.planets
    .map((p) => `${p.planetId}:${p.position}:${p.ownerName ?? ''}:${p.relation}:${p.hasMoon ? 1 : 0}:${Math.round(p.debrisTotal)}`)
    .join('|');
  const debrisKey = (snapshot.debrisFields ?? [])
    .map((d) => `${d.position}:${Math.round(d.metal + d.crystal)}`)
    .join('|');
  const fleetsKey = snapshot.fleets
    .map((f) => `${f.fleetId}:${f.returning ? 1 : 0}:${f.targetPosition ?? 0}`)
    .join('|');
  return `${snapshot.galaxyIndex}:${snapshot.systemIndex}#${planetsKey}#${debrisKey}#${fleetsKey}`;
}

export class SystemScene {
  public readonly root = new THREE.Group();
  private sunMaterial: THREE.ShaderMaterial | null = null;
  private coronaMaterial: THREE.ShaderMaterial | null = null;
  private planets: PlanetRuntime[] = [];
  private slotBeacons: SlotBeaconRuntime[] = [];
  private fleets: SystemFleetRuntime[] = [];
  private readonly debrisGroup = new THREE.Group();
  private readonly fleetGroup = new THREE.Group();
  private readonly tempProj = new THREE.Vector3();
  private selectedPosition: number | null = null;
  private selectionRing: THREE.Mesh | null = null;
  private framingRadius = 30;
  private lastSignature: string | null = null;
  private snapshotBaseNowMs = 0;
  private snapshotReceivedWallMs = 0;

  constructor(private readonly quality: RenderQuality) {}

  public static orbitRadiusForPosition(position: number): number {
    return 6.8 + Math.pow(position, 0.92) * 3.15;
  }

  public setSnapshot(snapshot: System3DSnapshot): void {
    this.snapshotBaseNowMs = snapshot.nowMs;
    this.snapshotReceivedWallMs = performance.now();
    const sig = systemSignature(snapshot);
    if (sig === this.lastSignature) {
      return;
    }
    const prevSelected = this.selectedPosition;
    this.dispose();
    this.lastSignature = sig;
    this.framingRadius = 18;

    const segs = this.quality === 'high' ? 48 : 24;
    const sunGeo = new THREE.SphereGeometry(3.5, segs, segs);
    this.sunMaterial = createSunMaterial(snapshot.starColorHex);
    const sunMesh = new THREE.Mesh(sunGeo, this.sunMaterial);
    this.root.add(sunMesh);

    // Couronne solaire volumétrique (glow additif)
    const coronaGeo = new THREE.SphereGeometry(7.1, segs, segs);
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
      const isPlayer = p.relation === 'player';
      const orbitMat = new THREE.LineBasicMaterial({
        color: isPlayer ? RELATION_COLORS.player : ORBIT_NEUTRAL,
        transparent: true,
        opacity: isPlayer ? 0.4 : 0.12,
        depthWrite: false,
      });
      this.root.add(new THREE.LineLoop(orbitGeo, orbitMat));

      // Place les planètes sur le secteur avant (+Z/+X) pour qu'elles soient bien visibles au chargement
      const angle = 0.65 + ((p.position * 0.43 + snapshot.systemIndex * 0.17) % 1.8);
      const size = (p.archetype === 'gas' ? 1.55 : 0.88 + (p.position % 3) * 0.16) * PLANET_SCALE;
      this.framingRadius = Math.max(this.framingRadius, r + size);
      const pGeo = new THREE.SphereGeometry(size, segs, segs);
      const pMat = createPlanetMaterial(p.archetype, p.ownerName !== null, p.position * 1.37 + snapshot.systemIndex * 0.19);
      const pMesh = new THREE.Mesh(pGeo, pMat);
      pMesh.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      pMesh.userData = { planetNode: p };
      this.root.add(pMesh);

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
        moonMesh.scale.setScalar(PLANET_SCALE);
        moonMesh.position.set(size + 1.2, 0.2, 0);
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
        size,
        material: pMat,
        cloudMesh,
        cloudMaterial,
        orbitRadius: r,
        angle,
        moonPivot,
        debrisMesh,
      });
    }

    // Balises cliquables pour positions colonisables clés + débris isolés + Pos. 16 Expédition
    const occupiedPositions = new Set(snapshot.planets.map((p) => p.position));
    const debrisOnlyPositions = new Set(
      (snapshot.debrisFields ?? [])
        .filter((d) => !occupiedPositions.has(d.position) && d.metal + d.crystal > 0)
        .map((d) => d.position),
    );
    const baseColonizeSpecs: readonly { pos: number; angle: number; subtitle: string }[] = [
      { pos: 2, angle: 0.35, subtitle: 'Chaud (Cristal)' },
      { pos: 4, angle: 0.9, subtitle: 'Tempéré (Champs)' },
      { pos: 7, angle: 1.45, subtitle: 'Tempéré (Équilibré)' },
      { pos: 10, angle: 1.95, subtitle: 'Tempéré (Grands champs)' },
      { pos: 14, angle: 2.35, subtitle: 'Froid (Deut.)' },
    ];
    const slotSpecs: { pos: number; angle: number; color: number; label: string; subtitle: string; isExpedition: boolean }[] =
      baseColonizeSpecs.map((s) => ({
        pos: s.pos,
        angle: s.angle,
        color: debrisOnlyPositions.has(s.pos) ? 0xffb547 : SLOT_HEX,
        label: `Pos. ${s.pos} · Libre`,
        subtitle: debrisOnlyPositions.has(s.pos) ? 'Débris · Libre' : s.subtitle,
        isExpedition: false,
      }));
    for (const pos of debrisOnlyPositions) {
      if (!slotSpecs.some((s) => s.pos === pos)) {
        slotSpecs.push({
          pos,
          angle: 0.65 + ((pos * 0.43 + snapshot.systemIndex * 0.17) % 1.8),
          color: 0xffb547,
          label: `Pos. ${pos} · Débris`,
          subtitle: 'Champ de débris',
          isExpedition: false,
        });
      }
    }
    // Derrière l'étoile : visible en haut du cadre sans élargir le cadrage.
    slotSpecs.push({
      pos: 16,
      angle: -1.9,
      color: EXPEDITION_HEX,
      label: 'Pos. 16 · Expédition',
      subtitle: 'Espace profond',
      isExpedition: true,
    });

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
        color: ORBIT_NEUTRAL,
        transparent: true,
        opacity: 0.07,
        depthWrite: false,
      });
      this.root.add(new THREE.LineLoop(orbitGeo, orbitMat));

      // Balise = anneau plat discret sur l'orbite (emplacement libre).
      const beaconSize = spec.isExpedition ? 0.9 : 0.7;
      const beaconMesh = new THREE.Mesh(
        new THREE.RingGeometry(beaconSize * 0.72, beaconSize, 32),
        new THREE.MeshBasicMaterial({
          color: spec.color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
        }),
      );
      beaconMesh.rotation.x = -Math.PI / 2;
      beaconMesh.position.set(Math.cos(spec.angle) * r, 0, Math.sin(spec.angle) * r);
      beaconMesh.userData = { slotPosition: spec.pos, isExpedition: spec.isExpedition };
      this.root.add(beaconMesh);
      this.slotBeacons.push({
        position: spec.pos,
        isExpedition: spec.isExpedition,
        label: spec.label,
        subtitle: spec.subtitle,
        mesh: beaconMesh,
        size: beaconSize,
      });
    }

    this.root.add(this.debrisGroup);
    this.rebuildSystemFleets(snapshot);
    this.root.add(this.fleetGroup);
    if (prevSelected !== null) {
      this.setSelectedPosition(prevSelected);
    }
  }

  private rebuildSystemFleets(snapshot: System3DSnapshot): void {
    disposeObject3D(this.fleetGroup);
    this.fleets = [];
    for (const fleet of snapshot.fleets) {
      const targetPos = fleet.targetPosition ?? 7;
      const targetVec = this.getPlanetWorldPosition(targetPos) ?? new THREE.Vector3(
        Math.cos(1.1) * SystemScene.orbitRadiusForPosition(targetPos),
        0,
        Math.sin(1.1) * SystemScene.orbitRadiusForPosition(targetPos),
      );
      const originVec =
        fleet.originSystem === snapshot.systemIndex && fleet.originPosition !== undefined
          ? (this.getPlanetWorldPosition(fleet.originPosition) ?? new THREE.Vector3(0, 6, -18))
          : new THREE.Vector3(targetVec.x * 1.35, 8.5, -Math.max(22, this.framingRadius * 0.9));
      const mid = originVec.clone().add(targetVec).multiplyScalar(0.5);
      mid.y += 4.5;
      const curve = new THREE.QuadraticBezierCurve3(originVec, mid, targetVec);
      const colorHex =
        fleet.relation === 'player'
          ? RELATION_COLORS.player
          : fleet.relation === 'war' || fleet.relation === 'hostile' || fleet.relation === 'pirate'
            ? RELATION_COLORS.war
            : RELATION_COLORS.ally;

      const lineGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(24));
      const lineMat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      });
      this.fleetGroup.add(new THREE.Line(lineGeo, lineMat));

      const shipGeo = new THREE.ConeGeometry(0.42, 1.3, 6);
      shipGeo.rotateX(Math.PI / 2);
      const shipMat = new THREE.MeshBasicMaterial({ color: colorHex });
      const shipMesh = new THREE.Mesh(shipGeo, shipMat);
      this.fleetGroup.add(shipMesh);
      this.fleets.push({ fleet, curve, mesh: shipMesh });
    }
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

    const simNowMs = this.snapshotBaseNowMs + (performance.now() - this.snapshotReceivedWallMs);
    for (const f of this.fleets) {
      const span = Math.max(1, f.fleet.arrivesAtMs - f.fleet.departedAtMs);
      let t = (simNowMs - f.fleet.departedAtMs) / span;
      t = Math.max(0.05, Math.min(0.95, t));
      if (f.fleet.returning) t = 1 - t;
      f.curve.getPoint(t, f.mesh.position);
      const ahead = f.curve.getPoint(Math.min(1, Math.max(0, t + (f.fleet.returning ? -0.03 : 0.03))));
      f.mesh.lookAt(ahead);
    }
  }

  /** Rayon des orbites occupées, pour le cadrage automatique. */
  public getFramingRadius(): number {
    return this.framingRadius;
  }

  public setSelectedPosition(position: number | null): void {
    this.selectedPosition = position;
    if (this.selectionRing) {
      this.root.remove(this.selectionRing);
      this.selectionRing.geometry.dispose();
      (this.selectionRing.material as THREE.Material).dispose();
      this.selectionRing = null;
    }
    const target = this.findTarget(position);
    if (!target) return;
    const r = target.size * 1.45;
    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(r, r + 0.12, 48),
      new THREE.MeshBasicMaterial({ color: 0xdbe7f5, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.copy(target.mesh.position);
    this.root.add(this.selectionRing);
  }

  private findTarget(position: number | null): { mesh: THREE.Mesh; size: number } | null {
    if (position === null) return null;
    return (
      this.planets.find((p) => p.node.position === position) ??
      this.slotBeacons.find((s) => s.position === position) ??
      null
    );
  }

  /** Planètes et balises projetées avec leur rayon apparent (picking écran). */
  public screenTargets(camera: THREE.Camera, width: number, height: number): ScreenTarget[] {
    const out: ScreenTarget[] = [];
    const push = (id: string, mesh: THREE.Mesh, size: number, event: PickEvent): void => {
      const p = this.project(camera, mesh.position, size, width, height);
      if (p) out.push({ id, x: p.x, y: p.y, r: p.r, event });
    };
    for (const p of this.planets) {
      push(`planet:${p.node.position}`, p.mesh, p.size, { kind: 'planet', position: p.node.position, node: p.node });
    }
    for (const s of this.slotBeacons) {
      push(`slot:${s.position}`, s.mesh, s.size, { kind: 'slot', position: s.position, isExpedition: s.isExpedition });
    }
    for (const f of this.fleets) {
      const p = this.project(camera, f.mesh.position, 0.8, width, height);
      if (p) out.push({ id: f.fleet.fleetId, x: p.x, y: p.y, r: Math.max(14, p.r), event: { kind: 'fleet', fleetId: f.fleet.fleetId, node: f.fleet } });
    }
    return out;
  }

  /** Projection écran + rayon apparent en pixels ; null hors champ. */
  private project(
    camera: THREE.Camera,
    pos: THREE.Vector3,
    worldRadius: number,
    width: number,
    height: number,
  ): { x: number; y: number; r: number } | null {
    const depth = -this.tempProj.copy(pos).applyMatrix4(camera.matrixWorldInverse).z;
    if (depth <= 0) return null;
    this.tempProj.copy(pos).project(camera);
    if (Math.abs(this.tempProj.x) > 1 || Math.abs(this.tempProj.y) > 1) return null;
    const fov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 50;
    const pxPerUnit = height / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    return {
      x: (this.tempProj.x * 0.5 + 0.5) * width,
      y: (-this.tempProj.y * 0.5 + 0.5) * height,
      r: (worldRadius * pxPerUnit) / depth,
    };
  }

  public computeProjectedLabels(
    camera: THREE.Camera,
    width: number,
    height: number,
  ): ProjectedLabel[] {
    if (width <= 0 || height <= 0) return [];
    const candidates: LabelCandidate[] = [];

    for (const p of this.planets) {
      const pt = this.project(camera, p.mesh.position, p.size, width, height);
      if (!pt) continue;
      const selected = p.node.position === this.selectedPosition;
      candidates.push({
        priority: selected ? 100 : p.node.relation === 'player' ? 80 : p.node.ownerName ? 50 : 30,
        label: {
          id: `planet:${p.node.position}`,
          kind: 'planet',
          x: pt.x,
          y: pt.y - pt.r - 6,
          title: `Pos. ${p.node.position} · ${p.node.name}`,
          subtitle: p.node.relation === 'player' ? undefined : (p.node.ownerName ?? undefined),
          tone: p.node.relation,
          position: p.node.position,
          hasDebris: p.node.debrisTotal > 0,
          selected,
        },
      });
    }

    for (const slot of this.slotBeacons) {
      const pt = this.project(camera, slot.mesh.position, slot.size, width, height);
      if (!pt) continue;
      const selected = slot.position === this.selectedPosition;
      candidates.push({
        priority: selected ? 100 : slot.isExpedition ? 45 : 20,
        label: {
          id: `slot:${slot.position}`,
          kind: slot.isExpedition ? 'expedition' : 'slot',
          x: pt.x,
          y: pt.y - pt.r - 6,
          title: slot.label,
          subtitle: slot.subtitle,
          tone: slot.isExpedition ? 'daily' : 'neutral',
          position: slot.position,
          selected,
        },
      });
    }

    return placeLabels(candidates, width, height, width < 600 ? 6 : 10);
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
    this.fleets = [];
    this.selectionRing = null;
    this.selectedPosition = null;
    this.lastSignature = null;
  }
}
