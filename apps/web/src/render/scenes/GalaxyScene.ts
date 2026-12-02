/**
 * Vue Galaxie 3D façon Elite Dangerous :
 * - Voie Lactée à 3 bras spiraux + nuage de 3 200 étoiles spectrales de fond (O/B/A/F/G/K/M)
 * - Noyau galactique lumineux (Sagittarius A*)
 * - 250 systèmes cliquables (InstancedMesh) + halos de territoire/guerre
 * - Routes de flottes courbes animées (QuadraticBezierCurve3) + zéro allocation par frame
 */

import * as THREE from 'three';
import type {
  Fleet3DNode,
  Galaxy3DSnapshot,
  GalaxyFilterMode,
  PickEvent,
  RenderQuality,
  StarSystemNode,
} from '../contracts';
import { maxPublicPower, RELATION_COLORS } from '../contracts';
import { disposeObject3D } from '../disposal';

/** Couleur de Heatmap : bleu → ambre → rouge, alignée sur la légende. */
export function heatColorHex(intensity: number): number {
  const clamped = Math.max(0, Math.min(1, intensity));
  if (clamped === 0) return 0x5ad1ff;
  if (clamped === 0.5) return 0xffb547;
  if (clamped === 1) return 0xff5d6c;
  const color = new THREE.Color();
  if (clamped < 0.5) {
    color.setHex(0x5ad1ff).lerp(new THREE.Color(0xffb547), clamped * 2);
  } else {
    color.setHex(0xffb547).lerp(new THREE.Color(0xff5d6c), (clamped - 0.5) * 2);
  }
  return color.getHex();
}

interface FleetCurveRuntime {
  readonly node: Fleet3DNode;
  readonly curve: THREE.QuadraticBezierCurve3;
  readonly line: THREE.Line;
}

const SPECTRAL_PALETTE = [
  0x9bb0ff, // O (bleue)
  0xaabfff, // B
  0xcad7ff, // A
  0xf8f7ff, // F
  0xfff4ea, // G (solaire)
  0xffd2a1, // K (orange)
  0xffaa66, // M (naine rouge)
];

export class GalaxyScene {
  public readonly root = new THREE.Group();
  private snapshot: Galaxy3DSnapshot | null = null;
  private filter: GalaxyFilterMode = 'relations';
  private heatmap = false;

  private readonly starMesh: THREE.InstancedMesh;
  private readonly haloMesh: THREE.InstancedMesh;
  private readonly fleetMesh: THREE.InstancedMesh;
  private readonly fleetLinesGroup = new THREE.Group();
  private readonly rangeRing: THREE.LineLoop;

  private readonly systemPositions = new Map<number, THREE.Vector3>();
  private readonly indexToSystem: StarSystemNode[] = [];
  private fleetRuntimes: FleetCurveRuntime[] = [];

  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly forwardAxis = new THREE.Vector3(0, 0, 1);
  private readonly tmpTan = new THREE.Vector3();

  constructor(private readonly quality: RenderQuality) {
    // 1. Nuage spiralé de la Voie Lactée (étoiles de fond + poussière)
    this.buildMilkyWayDust(quality === 'high' ? 3_200 : 1_100);

    // 2. Noyau galactique chaleureux
    const coreGeo = new THREE.SphereGeometry(4.2, 20, 16);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffd79e,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.scale.set(1.4, 0.45, 1.4);
    this.root.add(coreMesh);

    // 3. Grille polaire galactique discrète façon carte Elite Dangerous
    this.buildPolarGrid();

    // 4. 250 systèmes cliquables
    const maxSystems = 260;
    const starGeo = new THREE.IcosahedronGeometry(0.48, quality === 'high' ? 1 : 0);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.starMesh = new THREE.InstancedMesh(starGeo, starMat, maxSystems);
    this.starMesh.count = 0;
    this.starMesh.name = 'galaxy-stars';
    this.root.add(this.starMesh);

    const haloGeo = new THREE.RingGeometry(0.78, 1.42, quality === 'high' ? 24 : 12);
    haloGeo.rotateX(-Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, maxSystems);
    this.haloMesh.count = 0;
    this.haloMesh.name = 'galaxy-halos';
    this.root.add(this.haloMesh);

    const fleetGeo = new THREE.ConeGeometry(0.36, 1.25, 4);
    fleetGeo.rotateX(Math.PI / 2);
    const fleetMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.fleetMesh = new THREE.InstancedMesh(fleetGeo, fleetMat, 200);
    this.fleetMesh.count = 0;
    this.fleetMesh.name = 'galaxy-fleets';
    this.root.add(this.fleetMesh);

    this.root.add(this.fleetLinesGroup);

    const ringPts: THREE.Vector3[] = [];
    const segs = 72;
    for (let i = 0; i < segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      ringPts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x4fd8ff,
      transparent: true,
      opacity: 0.3,
    });
    this.rangeRing = new THREE.LineLoop(ringGeo, ringMat);
    this.rangeRing.visible = false;
    this.root.add(this.rangeRing);
  }

  private buildMilkyWayDust(count: number): void {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    let seed = 0x1a2b3c4d;
    const rand = (): number => {
      seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
      return seed / 0xffffffff;
    };
    const col = new THREE.Color();

    for (let i = 0; i < count; i += 1) {
      const arm = i % 3;
      const t = Math.pow(rand(), 0.72);
      const radius = 3.5 + t * 66;
      const spread = (rand() - 0.5) * (0.45 + t * 0.75);
      const angle = arm * ((Math.PI * 2) / 3) + t * 5.2 + spread;
      const y = (rand() - 0.5) * (3.8 * (1 - t * 0.65));

      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;

      const spectralHex =
        t < 0.25
          ? 0xffdfb0
          : SPECTRAL_PALETTE[Math.floor(rand() * SPECTRAL_PALETTE.length)] ?? 0xcad7ff;
      col.setHex(spectralHex);
      const dim = 0.28 + rand() * 0.55;
      colors[i * 3] = col.r * dim;
      colors[i * 3 + 1] = col.g * dim;
      colors[i * 3 + 2] = col.b * dim;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: this.quality === 'high' ? 0.55 : 0.7,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geo, mat);
    points.name = 'milky-way-dust';
    this.root.add(points);
  }

  private buildPolarGrid(): void {
    const mat = new THREE.LineBasicMaterial({
      color: 0x1b3654,
      transparent: true,
      opacity: 0.28,
    });
    for (const r of [18, 36, 54, 68]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 64; i += 1) {
        const a = (i / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, -1.8, Math.sin(a) * r));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      this.root.add(new THREE.LineLoop(geo, mat));
    }
  }

  public static computeSystemPosition(systemIndex: number): THREE.Vector3 {
    const idx = Math.max(1, systemIndex) - 1;
    const arm = idx % 3;
    const t = idx / 250;
    const radius = 6 + Math.pow(t, 0.78) * 58;
    const angle = arm * ((Math.PI * 2) / 3) + t * 5.2 + ((idx * 17) % 13) * 0.035;
    const y = Math.sin(idx * 1.9) * (1.2 + (1 - t) * 2.2);
    return new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
  }

  public setSnapshot(snapshot: Galaxy3DSnapshot): void {
    this.snapshot = snapshot;
    this.systemPositions.clear();
    this.indexToSystem.length = 0;

    const count = Math.min(snapshot.systems.length, this.starMesh.instanceMatrix.count);
    this.starMesh.count = count;
    this.haloMesh.count = count;

    for (let i = 0; i < count; i += 1) {
      const sys = snapshot.systems[i];
      if (!sys) continue;
      const pos = GalaxyScene.computeSystemPosition(sys.systemIndex);
      this.systemPositions.set(sys.systemIndex, pos);
      this.indexToSystem.push(sys);

      const starScale = sys.hasPlayerPlanet ? 1.75 : sys.ownerEmpireId !== null ? 1.3 : 0.78;
      this.tmpScale.setScalar(starScale);
      this.tmpQuat.identity();
      this.tmpMatrix.compose(pos, this.tmpQuat, this.tmpScale);
      this.starMesh.setMatrixAt(i, this.tmpMatrix);
    }

    this.starMesh.instanceMatrix.needsUpdate = true;
    this.applyFilterVisuals();
    this.rebuildFleets(snapshot);

    const homePos = this.systemPositions.get(snapshot.playerHomeSystem);
    if (homePos) {
      this.rangeRing.visible = true;
      this.rangeRing.position.copy(homePos);
      const r = Math.max(8, (snapshot.playerRangeSystems / 250) * 60);
      this.rangeRing.scale.set(r, 1, r);
    }
  }

  public setFilter(filter: GalaxyFilterMode): void {
    this.filter = filter;
    this.applyFilterVisuals();
  }

  /** Bascule la coloration Heatmap sans changer les autres filtres. */
  public setHeatmap(enabled: boolean): void {
    if (this.heatmap === enabled) return;
    this.heatmap = enabled;
    this.applyFilterVisuals();
  }

  public isHeatmapEnabled(): boolean {
    return this.heatmap;
  }

  /** Couleur effectivement appliquée à un système (pour les tests). */
  public getSystemColor(systemIndex: number): number | null {
    if (this.starMesh.instanceColor === null) return null;
    const index = this.indexToSystem.findIndex((system) => system.systemIndex === systemIndex);
    if (index < 0) return null;
    this.starMesh.getColorAt(index, this.tmpColor);
    return this.tmpColor.getHex();
  }

  private applyFilterVisuals(): void {
    if (!this.snapshot) return;
    const count = this.indexToSystem.length;
    const maxPower = Math.max(1, maxPublicPower(this.snapshot));

    for (let i = 0; i < count; i += 1) {
      const sys = this.indexToSystem[i];
      if (!sys) continue;
      const pos = this.systemPositions.get(sys.systemIndex);
      if (!pos) continue;

      let colorHex = RELATION_COLORS[sys.relation];
      let haloScale = sys.ownerEmpireId !== null ? 1.35 : 0.001;

      if (this.heatmap) {
        const intensity = Math.min(1, sys.publicPower / maxPower);
        colorHex = heatColorHex(intensity);
        haloScale = 0.55 + intensity * 2.4;
      } else if (sys.fogged && !sys.hasPlayerPlanet) {
        colorHex = SPECTRAL_PALETTE[sys.systemIndex % SPECTRAL_PALETTE.length] ?? RELATION_COLORS.unknown;
        haloScale = 0.001;
      } else if (this.filter === 'military') {
        const intensity = Math.min(1, sys.militaryPower / 80_000);
        this.tmpColor.setHSL(0.02 + (1 - intensity) * 0.55, 0.85, 0.55);
        colorHex = this.tmpColor.getHex();
        haloScale = intensity > 0.05 ? 0.95 + intensity * 2.6 : 0.001;
      } else if (this.filter === 'economy') {
        const intensity = Math.min(1, sys.economyScore / 80_000);
        this.tmpColor.setHSL(0.45 - intensity * 0.12, 0.85, 0.52);
        colorHex = this.tmpColor.getHex();
        haloScale = intensity > 0.05 ? 0.95 + intensity * 2.4 : 0.001;
      } else if (this.filter === 'activity') {
        const intensity = Math.min(1, sys.recentActivity);
        colorHex = sys.hasActiveWar ? RELATION_COLORS.war : RELATION_COLORS.hostile;
        haloScale = intensity > 0.1 ? 1.0 + intensity * 2.8 : 0.001;
      } else {
        if (sys.hasPlayerPlanet) haloScale = 2.2;
        else if (sys.hasActiveWar) haloScale = 2.0;
      }

      this.tmpColor.setHex(colorHex);
      this.starMesh.setColorAt(i, this.tmpColor);
      this.haloMesh.setColorAt(i, this.tmpColor);

      this.tmpQuat.identity();
      this.tmpScale.setScalar(haloScale);
      this.tmpMatrix.compose(pos, this.tmpQuat, this.tmpScale);
      this.haloMesh.setMatrixAt(i, this.tmpMatrix);
    }

    if (this.starMesh.instanceColor) this.starMesh.instanceColor.needsUpdate = true;
    if (this.haloMesh.instanceColor) this.haloMesh.instanceColor.needsUpdate = true;
    this.haloMesh.instanceMatrix.needsUpdate = true;
  }

  private rebuildFleets(snapshot: Galaxy3DSnapshot): void {
    disposeObject3D(this.fleetLinesGroup);
    this.fleetRuntimes = [];

    const maxFleets = Math.min(snapshot.fleets.length, this.fleetMesh.instanceMatrix.count);
    this.fleetMesh.count = maxFleets;

    for (let i = 0; i < maxFleets; i += 1) {
      const f = snapshot.fleets[i];
      if (!f) continue;
      const p0 = this.systemPositions.get(f.originSystem);
      const p2 = this.systemPositions.get(f.targetSystem);
      if (!p0 || !p2) continue;

      const mid = new THREE.Vector3().addVectors(p0, p2).multiplyScalar(0.5);
      mid.y += Math.min(12, Math.max(3, p0.distanceTo(p2) * 0.24));

      const curve = new THREE.QuadraticBezierCurve3(p0.clone(), mid, p2.clone());
      const pts = curve.getPoints(this.quality === 'high' ? 32 : 16);
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({
        color: RELATION_COLORS[f.relation],
        transparent: true,
        opacity: 0.65,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      this.fleetLinesGroup.add(line);

      this.tmpColor.setHex(RELATION_COLORS[f.relation]);
      this.fleetMesh.setColorAt(i, this.tmpColor);
      this.fleetRuntimes.push({ node: f, curve, line });
    }

    if (this.fleetMesh.instanceColor) this.fleetMesh.instanceColor.needsUpdate = true;
  }

  public update(_dtSec: number, interpolatedNowMs: number): void {
    const n = this.fleetRuntimes.length;
    for (let i = 0; i < n; i += 1) {
      const rt = this.fleetRuntimes[i];
      if (!rt) continue;
      const duration = Math.max(1, rt.node.arrivesAtMs - rt.node.departedAtMs);
      let progress = Math.max(0, Math.min(1, (interpolatedNowMs - rt.node.departedAtMs) / duration));
      if (rt.node.returning) {
        progress = 1 - progress;
      }

      rt.curve.getPoint(progress, this.tmpPos);
      rt.curve.getTangent(progress, this.tmpTan).normalize();
      this.tmpQuat.setFromUnitVectors(this.forwardAxis, this.tmpTan);
      this.tmpScale.setScalar(1.0);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.fleetMesh.setMatrixAt(i, this.tmpMatrix);
    }
    if (n > 0) {
      this.fleetMesh.instanceMatrix.needsUpdate = true;
    }
    this.root.rotation.y += 0.00018;
  }

  public pick(raycaster: THREE.Raycaster): PickEvent {
    const fleetHits = raycaster.intersectObject(this.fleetMesh, false);
    const firstFleet = fleetHits[0];
    if (firstFleet && firstFleet.instanceId !== undefined) {
      const rt = this.fleetRuntimes[firstFleet.instanceId];
      if (rt) {
        return { kind: 'fleet', fleetId: rt.node.fleetId, node: rt.node };
      }
    }

    const starHits = raycaster.intersectObject(this.starMesh, false);
    const firstStar = starHits[0];
    if (firstStar && firstStar.instanceId !== undefined) {
      const node = this.indexToSystem[firstStar.instanceId];
      if (node) {
        return { kind: 'system', systemIndex: node.systemIndex, node };
      }
    }
    return { kind: 'none' };
  }

  public getSystemWorldPosition(systemIndex: number): THREE.Vector3 | null {
    const p = this.systemPositions.get(systemIndex);
    return p ? p.clone().applyMatrix4(this.root.matrixWorld) : null;
  }

  public dispose(): void {
    disposeObject3D(this.root);
    this.fleetRuntimes = [];
    this.systemPositions.clear();
    this.indexToSystem.length = 0;
  }
}
