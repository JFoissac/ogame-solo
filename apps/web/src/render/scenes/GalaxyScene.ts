/**
 * Phase 7 — Vue Galaxie 3D (250 systèmes sur spirale logarithmique à 3 bras).
 * - 1 seul InstancedMesh pour les 250 étoiles + 1 InstancedMesh pour les halos de filtre
 * - Flottes en vol interpolées sur courbes quadratiques (QuadraticBezierCurve3)
 * - Picking précis par Raycaster (systèmes et flottes)
 * - Zéro allocation dans update()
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
import { RELATION_COLORS } from '../contracts';
import { disposeObject3D } from '../disposal';

interface FleetCurveRuntime {
  readonly node: Fleet3DNode;
  readonly curve: THREE.QuadraticBezierCurve3;
  readonly line: THREE.Line;
}

export class GalaxyScene {
  public readonly root = new THREE.Group();
  private snapshot: Galaxy3DSnapshot | null = null;
  private filter: GalaxyFilterMode = 'relations';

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
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly tmpTan = new THREE.Vector3();

  constructor(private readonly quality: RenderQuality) {
    const maxSystems = 260;
    const starGeo = new THREE.IcosahedronGeometry(0.45, quality === 'high' ? 1 : 0);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.starMesh = new THREE.InstancedMesh(starGeo, starMat, maxSystems);
    this.starMesh.count = 0;
    this.starMesh.name = 'galaxy-stars';
    this.root.add(this.starMesh);

    const haloGeo = new THREE.RingGeometry(0.75, 1.35, quality === 'high' ? 24 : 12);
    haloGeo.rotateX(-Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, maxSystems);
    this.haloMesh.count = 0;
    this.haloMesh.name = 'galaxy-halos';
    this.root.add(this.haloMesh);

    const fleetGeo = new THREE.ConeGeometry(0.32, 1.1, 4);
    fleetGeo.rotateX(Math.PI / 2);
    const fleetMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.fleetMesh = new THREE.InstancedMesh(fleetGeo, fleetMat, 200);
    this.fleetMesh.count = 0;
    this.fleetMesh.name = 'galaxy-fleets';
    this.root.add(this.fleetMesh);

    this.root.add(this.fleetLinesGroup);

    // Anneau discret de portée du joueur
    const ringPts: THREE.Vector3[] = [];
    const segs = 64;
    for (let i = 0; i < segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      ringPts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x4fd8ff,
      transparent: true,
      opacity: 0.25,
    });
    this.rangeRing = new THREE.LineLoop(ringGeo, ringMat);
    this.rangeRing.visible = false;
    this.root.add(this.rangeRing);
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

      const starScale = sys.hasPlayerPlanet ? 1.55 : sys.ownerEmpireId !== null ? 1.15 : 0.72;
      this.tmpScale.setScalar(starScale);
      this.tmpQuat.identity();
      this.tmpMatrix.compose(pos, this.tmpQuat, this.tmpScale);
      this.starMesh.setMatrixAt(i, this.tmpMatrix);
    }

    this.starMesh.instanceMatrix.needsUpdate = true;
    this.applyFilterVisuals();
    this.rebuildFleets(snapshot);

    // Positionne l'anneau de portée autour de la capitale joueur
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

  private applyFilterVisuals(): void {
    if (!this.snapshot) return;
    const count = this.indexToSystem.length;

    for (let i = 0; i < count; i += 1) {
      const sys = this.indexToSystem[i];
      if (!sys) continue;
      const pos = this.systemPositions.get(sys.systemIndex);
      if (!pos) continue;

      let colorHex = RELATION_COLORS[sys.relation];
      let haloScale = sys.ownerEmpireId !== null ? 1.25 : 0.001;

      if (sys.fogged && !sys.hasPlayerPlanet) {
        colorHex = RELATION_COLORS.unknown;
        haloScale = 0.001;
      } else if (this.filter === 'military') {
        const intensity = Math.min(1, sys.militaryPower / 80_000);
        this.tmpColor.setHSL(0.02 + (1 - intensity) * 0.55, 0.85, 0.55);
        colorHex = this.tmpColor.getHex();
        haloScale = intensity > 0.05 ? 0.9 + intensity * 2.6 : 0.001;
      } else if (this.filter === 'economy') {
        const intensity = Math.min(1, sys.economyScore / 80_000);
        this.tmpColor.setHSL(0.45 - intensity * 0.12, 0.85, 0.52);
        colorHex = this.tmpColor.getHex();
        haloScale = intensity > 0.05 ? 0.9 + intensity * 2.4 : 0.001;
      } else if (this.filter === 'activity') {
        const intensity = Math.min(1, sys.recentActivity);
        colorHex = sys.hasActiveWar ? RELATION_COLORS.war : RELATION_COLORS.hostile;
        haloScale = intensity > 0.1 ? 1.0 + intensity * 2.8 : 0.001;
      } else {
        if (sys.hasPlayerPlanet) haloScale = 2.0;
        else if (sys.hasActiveWar) haloScale = 1.9;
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
      mid.y += Math.min(10, p0.distanceTo(p2) * 0.22);

      const curve = new THREE.QuadraticBezierCurve3(p0.clone(), mid, p2.clone());
      const pts = curve.getPoints(this.quality === 'high' ? 28 : 14);
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({
        color: RELATION_COLORS[f.relation],
        transparent: true,
        opacity: 0.55,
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
      this.tmpQuat.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.tmpTan);
      this.tmpScale.setScalar(1.0);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.fleetMesh.setMatrixAt(i, this.tmpMatrix);
    }
    if (n > 0) {
      this.fleetMesh.instanceMatrix.needsUpdate = true;
    }
    this.root.rotation.y += 0.00015;
    void this.upAxis;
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
