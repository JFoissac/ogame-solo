import { soundEngine } from '../../audio/SoundEngine.ts';
/**
 * Phase 8 — Viewer de Combat 3D synchronisé sur CombatReplayLog (B6).
 * - Ne recalcule jamais l'issue du combat : rejoue exactement le journal.
 * - Formations d'escadrons en InstancedMesh (60 fps à 500+ unités).
 * - Pool de lasers instanciés, boucliers Fresnel, particules d'explosion.
 * - Modes caméra : 'cinematic' | 'analysis' | 'tactical'.
 */

import * as THREE from 'three';
import type {
  CombatReplayEvent,
  CombatReplayLog,
  CombatUnitGroup,
  ShipVisualClass,
} from '@ogame/sim';
import { computePowerCurve } from '@ogame/sim';
import type { CombatCameraMode, CombatPlaybackState, PickEvent, RenderQuality } from '../contracts';
import { RELATION_COLORS } from '../contracts';
import { disposeObject3D } from '../disposal';
import { createPlanetMaterial, createShieldMaterial } from '../shaders';
import { createShipGeometry } from '../shipGeometries';

interface SlotVisual {
  readonly groupId: string;
  readonly unitId: string;
  readonly visualClass: ShipVisualClass;
  readonly instanceIndex: number;
  readonly basePos: THREE.Vector3;
  alive: boolean;
}

interface ActiveLaser {
  from: THREE.Vector3;
  to: THREE.Vector3;
  colorHex: number;
  age: number;
  duration: number;
}

interface ActiveExplosion {
  pos: THREE.Vector3;
  age: number;
  duration: number;
  maxScale: number;
}

const ROUND_DURATION_SEC = 4.5;
const MAX_LASERS = 160;
const MAX_EXPLOSIONS = 64;

export class CombatScene {
  public readonly root = new THREE.Group();
  private log: CombatReplayLog | null = null;

  private readonly groupMeshes = new Map<string, THREE.InstancedMesh>();
  private readonly groupSlots = new Map<string, SlotVisual[]>();
  private readonly shieldMaterials: THREE.ShaderMaterial[] = [];

  private readonly laserMesh: THREE.InstancedMesh;
  private readonly explosionMesh: THREE.InstancedMesh;
  private activeLasers: ActiveLaser[] = [];
  private activeExplosions: ActiveExplosion[] = [];

  // État de lecture
  private playing = true;
  private speed: 1 | 2 | 4 = 1;
  private currentRound = 1;
  private roundTimeSec = 0;
  private eventCursor = 0;
  private cameraMode: CombatCameraMode = 'cinematic';
  private selectedGroupId: string | null = null;
  private shakeIntensity = 0;

  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpDir = new THREE.Vector3();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(private readonly quality: RenderQuality) {
    // Pool lasers (cylindre fin aligné sur Y)
    const laserGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.0, 5);
    const laserMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.laserMesh = new THREE.InstancedMesh(laserGeo, laserMat, MAX_LASERS);
    this.laserMesh.count = 0;
    this.root.add(this.laserMesh);

    // Pool explosions (sphères additives)
    const expGeo = new THREE.IcosahedronGeometry(0.9, quality === 'high' ? 1 : 0);
    const expMat = new THREE.MeshBasicMaterial({
      color: 0xffb547,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.explosionMesh = new THREE.InstancedMesh(expGeo, expMat, MAX_EXPLOSIONS);
    this.explosionMesh.count = 0;
    this.root.add(this.explosionMesh);
  }

  public loadLog(log: CombatReplayLog): void {
    this.clearBattleEntities();
    this.log = log;
    this.currentRound = 1;
    this.roundTimeSec = 0;
    this.eventCursor = 0;
    this.playing = true;
    this.activeLasers = [];
    this.activeExplosions = [];

    // Diorama : planète du défenseur en contrebas
    const segs = this.quality === 'high' ? 48 : 24;
    const planetGeo = new THREE.SphereGeometry(18, segs, segs);
    const planetMat = createPlanetMaterial(log.location.planetArchetype, true, log.seed % 10);
    const planet = new THREE.Mesh(planetGeo, planetMat);
    planet.position.set(0, -23, -12);
    this.root.add(planet);

    // Lumières de scène
    const dirLight = new THREE.DirectionalLight(0xeef6ff, 1.8);
    dirLight.position.set(24, 30, 18);
    this.root.add(dirLight);
    const ambLight = new THREE.AmbientLight(0x304868, 0.9);
    this.root.add(ambLight);

    // Formations d'escadrons par groupe
    let atkRow = 0;
    let defRow = 0;
    for (const g of log.groups) {
      const row = g.side === 'attacker' ? atkRow++ : defRow++;
      this.spawnGroupFormation(g, row);
    }
  }

  private spawnGroupFormation(g: CombatUnitGroup, rowIndex: number): void {
    const slotCount = Math.max(1, Math.min(80, Math.ceil(g.initialCount / Math.max(1, g.squadronScale))));
    const geo = createShipGeometry(g.visualClass);
    const sideColor = g.side === 'attacker' ? RELATION_COLORS.player : RELATION_COLORS.hostile;
    const mat = new THREE.MeshStandardMaterial({
      color: sideColor,
      emissive: sideColor,
      emissiveIntensity: 0.22,
      metalness: 0.65,
      roughness: 0.35,
    });

    const mesh = new THREE.InstancedMesh(geo, mat, slotCount);
    mesh.userData = { groupId: g.groupId, unitId: g.unitId, visualClass: g.visualClass };
    const slots: SlotVisual[] = [];

    const zBase = g.side === 'attacker' ? -18 - rowIndex * 4.5 : 18 + rowIndex * 4.5;
    const facingQuat = new THREE.Quaternion().setFromAxisAngle(
      this.yAxis,
      g.side === 'attacker' ? 0 : Math.PI,
    );
    const cols = Math.ceil(Math.sqrt(slotCount * 2));
    const spacing = g.visualClass === 'deathstar' ? 6.0 : g.visualClass === 'battleship' ? 3.2 : 2.1;

    for (let i = 0; i < slotCount; i += 1) {
      const col = (i % cols) - (cols - 1) / 2;
      const depth = Math.floor(i / cols);
      const yOff = ((i % 3) - 1) * 1.15;
      const pos = new THREE.Vector3(
        col * spacing,
        yOff,
        zBase + (g.side === 'attacker' ? -depth * spacing * 0.8 : depth * spacing * 0.8),
      );
      this.tmpScale.setScalar(1.0);
      this.tmpMatrix.compose(pos, facingQuat, this.tmpScale);
      mesh.setMatrixAt(i, this.tmpMatrix);

      slots.push({
        groupId: g.groupId,
        unitId: g.unitId,
        visualClass: g.visualClass,
        instanceIndex: i,
        basePos: pos,
        alive: true,
      });
    }

    mesh.instanceMatrix.needsUpdate = true;
    this.root.add(mesh);
    this.groupMeshes.set(g.groupId, mesh);
    this.groupSlots.set(g.groupId, slots);

    // Dôme de bouclier Fresnel sur les vaisseaux capitaux (Étoile / Cuirassé)
    if (g.visualClass === 'deathstar' || g.visualClass === 'battleship') {
      const firstSlot = slots[0];
      if (firstSlot) {
        const sGeo = new THREE.SphereGeometry(g.visualClass === 'deathstar' ? 3.4 : 2.2, 24, 24);
        const sMat = createShieldMaterial(sideColor);
        const sMesh = new THREE.Mesh(sGeo, sMat);
        sMesh.position.copy(firstSlot.basePos);
        this.root.add(sMesh);
        this.shieldMaterials.push(sMat);
      }
    }
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  public setSpeed(speed: 1 | 2 | 4): void {
    this.speed = speed;
  }

  public setCameraMode(mode: CombatCameraMode): void {
    this.cameraMode = mode;
  }

  public seekRound(targetRound: number): void {
    if (!this.log) return;
    const clamped = Math.max(1, Math.min(Math.max(1, this.log.rounds.length), targetRound));
    this.currentRound = clamped;
    this.roundTimeSec = 0;
    this.activeLasers = [];
    this.activeExplosions = [];

    // Remet tous les slots vivants puis applique les explosions des rounds antérieurs
    for (const [groupId, slots] of this.groupSlots.entries()) {
      const mesh = this.groupMeshes.get(groupId);
      if (!mesh) continue;
      for (const s of slots) {
        s.alive = true;
        this.tmpQuat.setFromAxisAngle(this.yAxis, groupId.startsWith('atk:') ? 0 : Math.PI);
        this.tmpScale.setScalar(1.0);
        this.tmpMatrix.compose(s.basePos, this.tmpQuat, this.tmpScale);
        mesh.setMatrixAt(s.instanceIndex, this.tmpMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    this.eventCursor = 0;
    while (this.eventCursor < this.log.events.length) {
      const ev = this.log.events[this.eventCursor];
      if (!ev || ev.round >= clamped) break;
      if (ev.type === 'explode') {
        this.applyExplosion(ev.groupId, ev.slot, false);
      }
      this.eventCursor += 1;
    }
  }

  public update(dtSec: number, camera: THREE.PerspectiveCamera, reducedMotion: boolean): void {
    if (!this.log) return;

    // Mise à jour des shaders de bouclier
    for (const sm of this.shieldMaterials) {
      const ut = sm.uniforms['uTime'];
      if (ut) ut.value = (ut.value as number) + dtSec;
      const uh = sm.uniforms['uHitIntensity'];
      if (uh && (uh.value as number) > 0) {
        uh.value = Math.max(0, (uh.value as number) - dtSec * 2.2);
      }
    }

    const totalRounds = Math.max(1, this.log.rounds.length);
    if (this.playing) {
      this.roundTimeSec += dtSec * this.speed;
      const tNorm = Math.min(1000, Math.floor((this.roundTimeSec / ROUND_DURATION_SEC) * 1000));

      while (this.eventCursor < this.log.events.length) {
        const ev = this.log.events[this.eventCursor];
        if (!ev) break;
        if (ev.round > this.currentRound) break;
        if (ev.round === this.currentRound && ev.t > tNorm) break;
        this.dispatchEvent(ev);
        this.eventCursor += 1;
      }

      if (this.roundTimeSec >= ROUND_DURATION_SEC) {
        if (this.currentRound < totalRounds) {
          this.currentRound += 1;
          this.roundTimeSec = 0;
        } else {
          this.playing = false;
          this.roundTimeSec = ROUND_DURATION_SEC;
        }
      }
    }

    this.updateLasers(dtSec);
    this.updateExplosions(dtSec);

    // Caméra cinématique / tactique
    if (!reducedMotion && this.cameraMode === 'cinematic') {
      const t = performance.now() * 0.00018;
      camera.position.x = Math.cos(t) * 34;
      camera.position.y = 14 + Math.sin(t * 1.4) * 3;
      camera.position.z = Math.sin(t) * 34;
      if (this.shakeIntensity > 0.01) {
        camera.position.x += (Math.sin(t * 90) * this.shakeIntensity);
        camera.position.y += (Math.cos(t * 110) * this.shakeIntensity);
        this.shakeIntensity = Math.max(0, this.shakeIntensity - dtSec * 3.0);
      }
      camera.lookAt(0, 0, 0);
    } else if (this.cameraMode === 'tactical') {
      camera.position.lerp(new THREE.Vector3(0, 48, 2), Math.min(1, dtSec * 4));
      camera.lookAt(0, 0, 0);
    }
  }

  private dispatchEvent(ev: CombatReplayEvent): void {
    // Sons uniquement pendant la lecture réelle (jamais pendant un seek).
    if (this.playing) {
      if (ev.type === 'shot') {
        soundEngine().play(
          ev.rapidFire ? 'combatRapidFire' : ev.shieldAbsorbed > 0 ? 'combatShieldHit' : 'combatLaser',
        );
      } else if (ev.type === 'explode') {
        soundEngine().play(ev.groupId.includes('deathstar') ? 'combatDeathstar' : 'combatExplosion');
      }
    }
    if (ev.type === 'shot') {
      const fromPos = this.getSlotPos(ev.fromGroup, ev.fromSlot);
      const toPos = this.getSlotPos(ev.toGroup, ev.toSlot);
      if (fromPos && toPos && this.activeLasers.length < MAX_LASERS) {
        const isAtk = ev.fromGroup.startsWith('atk:');
        this.activeLasers.push({
          from: fromPos.clone(),
          to: toPos.clone(),
          colorHex: ev.rapidFire ? 0x5dffa8 : isAtk ? 0x4fd8ff : 0xff5d6c,
          age: 0,
          duration: 0.28,
        });
        if (ev.shieldAbsorbed > 0) {
          for (const sm of this.shieldMaterials) {
            const uh = sm.uniforms['uHitIntensity'];
            if (uh) uh.value = 1.0;
          }
        }
      }
    } else if (ev.type === 'explode') {
      this.applyExplosion(ev.groupId, ev.slot, true);
    }
  }

  private applyExplosion(groupId: string, slotIdx: number, spawnFx: boolean): void {
    const slots = this.groupSlots.get(groupId);
    const mesh = this.groupMeshes.get(groupId);
    if (!slots || !mesh || slots.length === 0) return;

    const target = slots[slotIdx % slots.length];
    if (!target) return;
    target.alive = false;

    this.tmpScale.setScalar(0.0001);
    this.tmpQuat.identity();
    this.tmpMatrix.compose(target.basePos, this.tmpQuat, this.tmpScale);
    mesh.setMatrixAt(target.instanceIndex, this.tmpMatrix);
    mesh.instanceMatrix.needsUpdate = true;

    if (spawnFx && this.activeExplosions.length < MAX_EXPLOSIONS) {
      this.activeExplosions.push({
        pos: target.basePos.clone(),
        age: 0,
        duration: 0.65,
        maxScale: target.visualClass === 'deathstar' ? 5.5 : 2.1,
      });
      this.shakeIntensity = Math.min(1.4, this.shakeIntensity + 0.35);
    }
  }

  private getSlotPos(groupId: string, slotIdx: number): THREE.Vector3 | null {
    const slots = this.groupSlots.get(groupId);
    if (!slots || slots.length === 0) return null;
    const s = slots[slotIdx % slots.length];
    return s ? s.basePos : null;
  }

  private updateLasers(dtSec: number): void {
    let writeIdx = 0;
    for (let i = 0; i < this.activeLasers.length; i += 1) {
      const l = this.activeLasers[i];
      if (!l) continue;
      l.age += dtSec;
      if (l.age >= l.duration) continue;

      const t = l.age / l.duration;
      this.tmpPos.lerpVectors(l.from, l.to, t);
      this.tmpDir.subVectors(l.to, l.from);
      const len = Math.max(0.1, this.tmpDir.length());
      this.tmpDir.divideScalar(len);
      this.tmpQuat.setFromUnitVectors(this.yAxis, this.tmpDir);
      this.tmpScale.set(1, Math.min(len * 0.35, 5.5), 1);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

      this.laserMesh.setMatrixAt(writeIdx, this.tmpMatrix);
      this.tmpColor.setHex(l.colorHex);
      this.laserMesh.setColorAt(writeIdx, this.tmpColor);

      this.activeLasers[writeIdx] = l;
      writeIdx += 1;
    }
    this.activeLasers.length = writeIdx;
    this.laserMesh.count = writeIdx;
    if (writeIdx > 0) {
      this.laserMesh.instanceMatrix.needsUpdate = true;
      if (this.laserMesh.instanceColor) this.laserMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateExplosions(dtSec: number): void {
    let writeIdx = 0;
    for (let i = 0; i < this.activeExplosions.length; i += 1) {
      const e = this.activeExplosions[i];
      if (!e) continue;
      e.age += dtSec;
      if (e.age >= e.duration) continue;

      const t = e.age / e.duration;
      const scale = e.maxScale * Math.sin(t * Math.PI);
      this.tmpQuat.identity();
      this.tmpScale.setScalar(Math.max(0.01, scale));
      this.tmpMatrix.compose(e.pos, this.tmpQuat, this.tmpScale);
      this.explosionMesh.setMatrixAt(writeIdx, this.tmpMatrix);

      this.activeExplosions[writeIdx] = e;
      writeIdx += 1;
    }
    this.activeExplosions.length = writeIdx;
    this.explosionMesh.count = writeIdx;
    if (writeIdx > 0) {
      this.explosionMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public getPlaybackState(): CombatPlaybackState {
    const totalRounds = this.log ? Math.max(1, this.log.rounds.length) : 1;
    let atkRatio = 0.5;
    let defRatio = 0.5;
    if (this.log) {
      const curve = computePowerCurve(this.log);
      const pt = curve[Math.min(this.currentRound, curve.length - 1)];
      if (pt) {
        atkRatio = pt.attackerRatio;
        defRatio = pt.defenderRatio;
      }
    }
    return {
      playing: this.playing,
      speed: this.speed,
      currentRound: this.currentRound,
      totalRounds,
      roundProgress: Math.min(1, this.roundTimeSec / ROUND_DURATION_SEC),
      attackerPowerRatio: atkRatio,
      defenderPowerRatio: defRatio,
      cameraMode: this.cameraMode,
      selectedGroupId: this.selectedGroupId,
    };
  }

  public pick(raycaster: THREE.Raycaster): PickEvent {
    const targets = Array.from(this.groupMeshes.values());
    const hits = raycaster.intersectObjects(targets, false);
    const first = hits[0];
    if (first) {
      const groupId = first.object.userData['groupId'] as string | undefined;
      const unitId = first.object.userData['unitId'] as string | undefined;
      const visualClass = first.object.userData['visualClass'] as ShipVisualClass | undefined;
      if (groupId && unitId && visualClass) {
        this.selectedGroupId = groupId;
        return { kind: 'combatGroup', groupId, unitId, visualClass };
      }
    }
    this.selectedGroupId = null;
    return { kind: 'none' };
  }

  private clearBattleEntities(): void {
    for (const m of this.groupMeshes.values()) {
      disposeObject3D(m);
      this.root.remove(m);
    }
    this.groupMeshes.clear();
    this.groupSlots.clear();
    this.shieldMaterials.length = 0;
  }

  public dispose(): void {
    this.clearBattleEntities();
    disposeObject3D(this.root);
    this.log = null;
  }
}
