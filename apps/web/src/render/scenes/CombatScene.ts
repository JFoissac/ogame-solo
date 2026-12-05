/**
 * Viewer de Combat 3D façon Elite Dangerous synchronisé sur CombatReplayLog.
 * - Ne recalcule jamais l'issue du combat : rejoue exactement le journal.
 * - Vaisseaux multi-pièces PBR + réacteurs lumineux instanciés.
 * - Dogfight dynamique : passes courbes et roulis (banking) pour les chasseurs,
 *   manœuvres lentes de ligne pour les croiseurs et cuirassés.
 * - Armement différencié (lasers, tirs rapides verts, superlaser Étoile de la mort),
 *   boucliers Fresnel localisés, explosions + ondes de choc (shockwave rings).
 * - Zéro fuite mémoire sur loadLog() répétés (battleGroup nettoyé intégralement).
 */

import * as THREE from 'three';
import type {
  CombatReplayEvent,
  CombatReplayLog,
  CombatUnitGroup,
  ShipVisualClass,
} from '@ogame/sim';
import { computePowerCurve } from '@ogame/sim';
import { soundEngine } from '../../audio/SoundEngine.ts';
import type { CombatCameraMode, CombatGroupSummary, CombatPlaybackState, PickEvent, RenderQuality } from '../contracts';
import { RELATION_COLORS } from '../contracts';
import { disposeObject3D } from '../disposal';
import { getHullTexturePack } from '../hullTextures';
import { createPlanetMaterial, createShieldMaterial } from '../shaders';
import { createShipGeometry } from '../shipGeometries';

interface SlotVisual {
  readonly groupId: string;
  readonly unitId: string;
  readonly visualClass: ShipVisualClass;
  readonly side: 'attacker' | 'defender';
  readonly instanceIndex: number;
  readonly basePos: THREE.Vector3;
  readonly currentPos: THREE.Vector3;
  readonly phase: number;
  readonly thrusterOffset: number;
  alive: boolean;
}

interface ActiveLaser {
  from: THREE.Vector3;
  to: THREE.Vector3;
  colorHex: number;
  thickness: number;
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
const MAX_LASERS = 200;
const MAX_EXPLOSIONS = 72;
const MAX_THRUSTERS = 420;

export class CombatScene {
  public readonly root = new THREE.Group();
  private readonly battleGroup = new THREE.Group();
  private log: CombatReplayLog | null = null;
  private cachedPowerCurve: ReturnType<typeof computePowerCurve> = [];

  private readonly groupMeshes = new Map<string, THREE.InstancedMesh>();
  private readonly groupSlots = new Map<string, SlotVisual[]>();
  private readonly shieldMaterials: THREE.ShaderMaterial[] = [];

  private readonly laserMesh: THREE.InstancedMesh;
  private readonly explosionMesh: THREE.InstancedMesh;
  private readonly shockwaveMesh: THREE.InstancedMesh;
  private readonly thrusterMesh: THREE.InstancedMesh;
  private activeLasers: ActiveLaser[] = [];
  private activeExplosions: ActiveExplosion[] = [];

  private playing = true;
  private speed: 1 | 2 | 4 = 1;
  private currentRound = 1;
  private roundTimeSec = 0;
  private simTimeSec = 0;
  private eventCursor = 0;
  private cameraMode: CombatCameraMode = 'cinematic';
  private selectedGroupId: string | null = null;
  private shakeIntensity = 0;
  private readonly focusTarget = new THREE.Vector3(0, 0, 0);
  private readonly desiredFocus = new THREE.Vector3(0, 0, 0);

  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpRollQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpDir = new THREE.Vector3();
  private readonly zeroVec = new THREE.Vector3(0, 0, 0);
  private readonly yAxis = new THREE.Vector3(0, 1, 0);
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly tacticalOverlay = new THREE.Group();
  private readonly selectionRing: THREE.Mesh;

  constructor(private readonly quality: RenderQuality) {
    this.root.add(this.battleGroup);

    // Pool lasers (cylindre fin aligné sur Y, couleur par instance)
    const laserGeo = new THREE.CylinderGeometry(0.075, 0.075, 1.0, 6);
    const laserMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.laserMesh = new THREE.InstancedMesh(laserGeo, laserMat, MAX_LASERS);
    this.laserMesh.count = 0;
    this.root.add(this.laserMesh);

    // Pool explosions (sphères additives)
    const expGeo = new THREE.IcosahedronGeometry(0.95, quality === 'high' ? 1 : 0);
    const expMat = new THREE.MeshBasicMaterial({
      color: 0xffb547,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.explosionMesh = new THREE.InstancedMesh(expGeo, expMat, MAX_EXPLOSIONS);
    this.explosionMesh.count = 0;
    this.root.add(this.explosionMesh);

    // Pool ondes de choc (anneaux en expansion)
    const waveGeo = new THREE.TorusGeometry(1.0, 0.08, 6, 24);
    waveGeo.rotateX(Math.PI / 2);
    const waveMat = new THREE.MeshBasicMaterial({
      color: 0x7ae7ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shockwaveMesh = new THREE.InstancedMesh(waveGeo, waveMat, MAX_EXPLOSIONS);
    this.shockwaveMesh.count = 0;
    this.root.add(this.shockwaveMesh);

    // Pool réacteurs ioniques derrière les vaisseaux
    const thrusterGeo = new THREE.ConeGeometry(0.18, 0.9, 6);
    thrusterGeo.rotateX(-Math.PI / 2);
    const thrusterMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.thrusterMesh = new THREE.InstancedMesh(thrusterGeo, thrusterMat, MAX_THRUSTERS);
    this.thrusterMesh.count = 0;
    this.root.add(this.thrusterMesh);

    // Superposition tactique (visible uniquement en mode Tactique)
    const grid = new THREE.GridHelper(90, 18, 0x3b5575, 0x162233);
    grid.position.y = -3.2;
    this.tacticalOverlay.add(grid);
    const frontlineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-42, -3.1, 0),
      new THREE.Vector3(42, -3.1, 0),
    ]);
    const frontlineMat = new THREE.LineBasicMaterial({ color: 0xff5a5f, transparent: true, opacity: 0.65 });
    this.tacticalOverlay.add(new THREE.Line(frontlineGeo, frontlineMat));
    this.tacticalOverlay.visible = false;
    this.root.add(this.tacticalOverlay);

    // Anneau de sélection d'escadron (visible en mode Analyse / sélection)
    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(2.4, 2.75, 40),
      new THREE.MeshBasicMaterial({
        color: 0x4fd8ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.visible = false;
    this.root.add(this.selectionRing);
  }

  public loadLog(log: CombatReplayLog): void {
    this.clearBattleEntities();
    this.log = log;
    this.cachedPowerCurve = computePowerCurve(log);
    this.currentRound = 1;
    this.roundTimeSec = 0;
    this.simTimeSec = 0;
    this.eventCursor = 0;
    this.playing = true;
    this.activeLasers = [];
    this.activeExplosions = [];
    this.selectedGroupId = null;
    this.selectionRing.visible = false;
    this.focusTarget.set(0, 0, 0);
    this.desiredFocus.set(0, 0, 0);

    // Diorama : planète du défenseur en contrebas
    const segs = this.quality === 'high' ? 48 : 24;
    const planetGeo = new THREE.SphereGeometry(20, segs, segs);
    const planetMat = createPlanetMaterial(log.location.planetArchetype, true, log.seed % 10);
    const planet = new THREE.Mesh(planetGeo, planetMat);
    // Plus bas et plus loin : décor du combat, pas son sujet.
    planet.position.set(0, -36, -38);
    this.battleGroup.add(planet);

    // Une seule étoile (clé chaude) partagée par la planète et les coques,
    // contre-jour froid faible ; l'environnement PBR fait le remplissage.
    const sunDir = new THREE.Vector3(28, 30, 18).normalize();
    const lightDir = planetMat.uniforms['uLightDir'];
    if (lightDir) lightDir.value = sunDir.clone();
    const polar = planetMat.uniforms['uPolar'];
    if (polar) polar.value = 0.22;
    const dirLight = new THREE.DirectionalLight(0xfff0dc, 2.6);
    dirLight.position.copy(sunDir).multiplyScalar(40);
    this.battleGroup.add(dirLight);
    const rimLight = new THREE.DirectionalLight(0x7f9cc4, 0.7);
    rimLight.position.set(-24, -6, -30);
    this.battleGroup.add(rimLight);
    this.battleGroup.add(new THREE.AmbientLight(0x1a2433, 0.5));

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
    // Mêmes teintes que le HUD : attaquant cyan, défenseur ambre.
    const sideColor = g.side === 'attacker' ? RELATION_COLORS.player : RELATION_COLORS.ally;
    const hullPack = getHullTexturePack();

    // Coque gris acier commune ; le camp se lit au liseré (rim), pas à la teinte.
    const mat = new THREE.MeshStandardMaterial({
      color: 0x9aa3ad,
      emissive: 0xffe2b8,
      emissiveIntensity: hullPack ? 0.6 : 0,
      metalness: 0.4,
      roughness: 0.5,
      ...(hullPack
        ? {
            map: hullPack.map,
            bumpMap: hullPack.bumpMap,
            bumpScale: 0.05,
            roughnessMap: hullPack.roughnessMap,
            emissiveMap: hullPack.emissiveMap,
          }
        : {}),
    });

    const rimColor = new THREE.Color(sideColor);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uRimColor'] = { value: rimColor };
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform vec3 uRimColor;\nvoid main() {')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += uRimColor * rimF * 1.4;`,
        );
    };
    // Même source pour les deux camps : un seul programme compilé, uniforme par matériau.
    mat.customProgramCacheKey = () => 'hull-rim';

    const mesh = new THREE.InstancedMesh(geo, mat, slotCount);
    mesh.userData = { groupId: g.groupId, unitId: g.unitId, visualClass: g.visualClass };
    const slots: SlotVisual[] = [];

    const zBase = g.side === 'attacker' ? -17 - rowIndex * 4.4 : 17 + rowIndex * 4.4;
    const facingQuat = new THREE.Quaternion().setFromAxisAngle(
      this.yAxis,
      g.side === 'attacker' ? 0 : Math.PI,
    );
    const cols = Math.ceil(Math.sqrt(slotCount * 2));
    // Formation aérée : chaque silhouette doit se détacher de ses voisines.
    const spacing = (g.visualClass === 'deathstar' ? 6.5 : g.visualClass === 'battleship' ? 3.6 : 2.3) * 1.5;
    const thrusterOffset =
      g.visualClass === 'battleship' ? 2.2 : g.visualClass === 'cruiser' ? 1.6 : g.visualClass === 'fighter' ? 1.05 : 0;

    for (let i = 0; i < slotCount; i += 1) {
      const col = (i % cols) - (cols - 1) / 2;
      const depth = Math.floor(i / cols);
      const yOff = ((i % 3) - 1) * 1.3;
      const pos = new THREE.Vector3(
        col * spacing,
        yOff,
        zBase + (g.side === 'attacker' ? -depth * spacing * 0.85 : depth * spacing * 0.85),
      );
      this.tmpScale.setScalar(1.0);
      this.tmpMatrix.compose(pos, facingQuat, this.tmpScale);
      mesh.setMatrixAt(i, this.tmpMatrix);

      slots.push({
        groupId: g.groupId,
        unitId: g.unitId,
        visualClass: g.visualClass,
        side: g.side,
        instanceIndex: i,
        basePos: pos,
        currentPos: pos.clone(),
        phase: (i * 1.37 + rowIndex * 2.1) % (Math.PI * 2),
        thrusterOffset,
        alive: true,
      });
    }

    mesh.instanceMatrix.needsUpdate = true;
    this.battleGroup.add(mesh);
    this.groupMeshes.set(g.groupId, mesh);
    this.groupSlots.set(g.groupId, slots);

    // Dôme de bouclier Fresnel sur les vaisseaux capitaux
    if (g.visualClass === 'deathstar' || g.visualClass === 'battleship') {
      const firstSlot = slots[0];
      if (firstSlot) {
        const sGeo = new THREE.SphereGeometry(g.visualClass === 'deathstar' ? 3.5 : 2.4, 24, 24);
        const sMat = createShieldMaterial(sideColor);
        const sMesh = new THREE.Mesh(sGeo, sMat);
        sMesh.position.copy(firstSlot.basePos);
        this.battleGroup.add(sMesh);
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
    this.tacticalOverlay.visible = mode === 'tactical';
  }

  public getLoadedCombatId(): string | null {
    return this.log?.combatId ?? null;
  }

  public setSelectedGroup(groupId: string | null): void {
    this.selectedGroupId = groupId;
    this.updateSelectionRing();
  }

  public getGroupCentroid(groupId: string): THREE.Vector3 | null {
    const slots = this.groupSlots.get(groupId);
    if (!slots || slots.length === 0) return null;
    const sum = new THREE.Vector3();
    let count = 0;
    for (const s of slots) {
      if (!s.alive) continue;
      sum.add(s.currentPos);
      count += 1;
    }
    if (count === 0) {
      return slots[0]?.basePos.clone() ?? null;
    }
    return sum.divideScalar(count);
  }

  private updateSelectionRing(): void {
    if (!this.selectedGroupId) {
      this.selectionRing.visible = false;
      return;
    }
    const center = this.getGroupCentroid(this.selectedGroupId);
    if (!center) {
      this.selectionRing.visible = false;
      return;
    }
    this.selectionRing.position.set(center.x, center.y - 0.8, center.z);
    this.selectionRing.visible = true;
  }

  public seekRound(targetRound: number): void {
    if (!this.log) return;
    const clamped = Math.max(1, Math.min(Math.max(1, this.log.rounds.length), targetRound));
    this.currentRound = clamped;
    this.roundTimeSec = 0;
    this.activeLasers = [];
    this.activeExplosions = [];

    for (const [groupId, slots] of this.groupSlots.entries()) {
      const mesh = this.groupMeshes.get(groupId);
      if (!mesh) continue;
      for (const s of slots) {
        s.alive = true;
        s.currentPos.copy(s.basePos);
        this.tmpQuat.setFromAxisAngle(this.yAxis, s.side === 'attacker' ? 0 : Math.PI);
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
    this.simTimeSec += dtSec * (this.playing ? this.speed : 0.25);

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

    if (!reducedMotion) {
      this.updateShipMotion();
    }
    this.updateLasers(dtSec);
    this.updateExplosions(dtSec);
    if (this.selectionRing.visible) {
      this.updateSelectionRing();
    }

    // Caméra cinématique dynamique avec suivi d'action amorti
    this.focusTarget.lerp(this.desiredFocus, Math.min(1, dtSec * 2.4));
    this.desiredFocus.lerp(this.zeroVec, Math.min(1, dtSec * 0.45));

    if (!reducedMotion && this.cameraMode === 'cinematic') {
      const t = performance.now() * 0.00022;
      camera.position.x = this.focusTarget.x + Math.cos(t) * 34;
      camera.position.y = this.focusTarget.y + 14 + Math.sin(t * 1.45) * 3.5;
      camera.position.z = this.focusTarget.z + Math.sin(t) * 34;
      if (this.shakeIntensity > 0.01) {
        camera.position.x += Math.sin(t * 110) * this.shakeIntensity;
        camera.position.y += Math.cos(t * 130) * this.shakeIntensity;
        this.shakeIntensity = Math.max(0, this.shakeIntensity - dtSec * 2.8);
      }
      camera.lookAt(this.focusTarget.x, this.focusTarget.y - 2, this.focusTarget.z);
    }
  }

  /** Mouvement dogfight Elite Dangerous + réacteurs lumineux. */
  private updateShipMotion(): void {
    const t = this.simTimeSec;
    const amp = this.cameraMode === 'cinematic' ? 1.0 : this.cameraMode === 'analysis' ? 0.35 : 0.15;
    let thrusterIdx = 0;

    for (const [groupId, slots] of this.groupSlots.entries()) {
      const mesh = this.groupMeshes.get(groupId);
      if (!mesh) continue;
      let dirty = false;

      for (const s of slots) {
        if (!s.alive) continue;
        if (s.visualClass === 'defense') continue;

        const dirSign = s.side === 'attacker' ? 1 : -1;
        let dx = 0;
        let dy = 0;
        let dz = 0;
        let bank = 0;

        if (s.visualClass === 'fighter' || s.visualClass === 'bomber') {
          // Dogfight courbe : passes dynamiques et inclinaison des ailes (banking)
          const w = 1.15;
          dx = Math.sin(t * w + s.phase) * 3.2 * amp;
          dy = Math.cos(t * w * 1.4 + s.phase) * 1.45 * amp;
          dz = Math.sin(t * 0.65 + s.phase) * 4.5 * dirSign * amp;
          bank = Math.cos(t * w + s.phase) * 0.48 * amp;
        } else {
          // Vaisseaux capitaux : dérive lente et tangage majestueux
          dx = Math.sin(t * 0.35 + s.phase) * 0.7 * amp;
          dy = Math.sin(t * 0.5 + s.phase) * 0.45 * amp;
          dz = Math.sin(t * 0.25 + s.phase) * 1.1 * dirSign * amp;
          bank = Math.cos(t * 0.35 + s.phase) * 0.08 * amp;
        }

        s.currentPos.set(s.basePos.x + dx, s.basePos.y + dy, s.basePos.z + dz);
        this.tmpQuat.setFromAxisAngle(this.yAxis, s.side === 'attacker' ? 0 : Math.PI);
        this.tmpRollQuat.setFromAxisAngle(this.zAxis, bank);
        this.tmpQuat.multiply(this.tmpRollQuat);
        this.tmpScale.setScalar(1.0);
        this.tmpMatrix.compose(s.currentPos, this.tmpQuat, this.tmpScale);
        mesh.setMatrixAt(s.instanceIndex, this.tmpMatrix);
        dirty = true;

        // Cône de réacteur ionique derrière le vaisseau
        if (s.thrusterOffset > 0 && thrusterIdx < MAX_THRUSTERS) {
          const pulse = 0.85 + 0.25 * Math.sin(t * 16 + s.phase);
          this.tmpPos.set(
            s.currentPos.x,
            s.currentPos.y,
            s.currentPos.z - dirSign * s.thrusterOffset,
          );
          this.tmpScale.set(1, 1, pulse);
          this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
          this.thrusterMesh.setMatrixAt(thrusterIdx, this.tmpMatrix);
          this.tmpColor.setHex(s.side === 'attacker' ? 0x6ce5ff : 0xff944d);
          this.thrusterMesh.setColorAt(thrusterIdx, this.tmpColor);
          thrusterIdx += 1;
        }
      }

      if (dirty) mesh.instanceMatrix.needsUpdate = true;
    }

    this.thrusterMesh.count = thrusterIdx;
    if (thrusterIdx > 0) {
      this.thrusterMesh.instanceMatrix.needsUpdate = true;
      if (this.thrusterMesh.instanceColor) this.thrusterMesh.instanceColor.needsUpdate = true;
    }
  }

  private dispatchEvent(ev: CombatReplayEvent): void {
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
        const isDeathstar = ev.fromGroup.includes('deathstar');
        this.activeLasers.push({
          from: fromPos.clone(),
          to: toPos.clone(),
          colorHex: isDeathstar ? 0xf4f1ea : ev.rapidFire ? (isAtk ? 0xa8ecff : 0xffd79a) : isAtk ? 0x4fd8ff : 0xf0b45a,
          thickness: isDeathstar ? 4.2 : ev.rapidFire ? 1.35 : 1.0,
          age: 0,
          duration: isDeathstar ? 0.55 : 0.28,
        });
        if (ev.shieldAbsorbed > 0) {
          this.tmpDir.subVectors(fromPos, toPos).normalize();
          for (const sm of this.shieldMaterials) {
            const uh = sm.uniforms['uHitIntensity'];
            if (uh) uh.value = 1.0;
            const ud = sm.uniforms['uHitDir'];
            if (ud && ud.value instanceof THREE.Vector3) ud.value.copy(this.tmpDir);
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
    this.tmpMatrix.compose(target.currentPos, this.tmpQuat, this.tmpScale);
    mesh.setMatrixAt(target.instanceIndex, this.tmpMatrix);
    mesh.instanceMatrix.needsUpdate = true;

    if (spawnFx && this.activeExplosions.length < MAX_EXPLOSIONS) {
      const isCapital = target.visualClass === 'deathstar' || target.visualClass === 'battleship';
      this.activeExplosions.push({
        pos: target.currentPos.clone(),
        age: 0,
        duration: isCapital ? 0.95 : 0.65,
        maxScale: target.visualClass === 'deathstar' ? 6.2 : isCapital ? 3.4 : 2.1,
      });
      this.shakeIntensity = Math.min(1.6, this.shakeIntensity + (isCapital ? 0.65 : 0.3));
      if (isCapital) {
        this.desiredFocus.copy(target.currentPos).multiplyScalar(0.45);
      }
    }
  }

  private getSlotPos(groupId: string, slotIdx: number): THREE.Vector3 | null {
    const slots = this.groupSlots.get(groupId);
    if (!slots || slots.length === 0) return null;
    const s = slots[slotIdx % slots.length];
    return s ? s.currentPos : null;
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
      this.tmpScale.set(l.thickness, Math.min(len * 0.42, 6.5), l.thickness);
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

      // Onde de choc qui s'élargit rapidement
      const waveScale = e.maxScale * (0.4 + t * 2.1);
      this.tmpScale.set(waveScale, Math.max(0.05, 1 - t), waveScale);
      this.tmpMatrix.compose(e.pos, this.tmpQuat, this.tmpScale);
      this.shockwaveMesh.setMatrixAt(writeIdx, this.tmpMatrix);

      this.activeExplosions[writeIdx] = e;
      writeIdx += 1;
    }
    this.activeExplosions.length = writeIdx;
    this.explosionMesh.count = writeIdx;
    this.shockwaveMesh.count = writeIdx;
    if (writeIdx > 0) {
      this.explosionMesh.instanceMatrix.needsUpdate = true;
      this.shockwaveMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private sumLossesThroughRound(roundNum: number): { atkLost: number; defLost: number } {
    if (!this.log) return { atkLost: 0, defLost: 0 };
    let atkLost = 0;
    let defLost = 0;
    for (const r of this.log.rounds) {
      if (r.round > roundNum) break;
      for (const n of Object.values(r.attackerLost)) atkLost += n ?? 0;
      for (const n of Object.values(r.defenderLost)) defLost += n ?? 0;
    }
    return { atkLost, defLost };
  }

  private buildSelectedGroupSummary(): CombatGroupSummary | null {
    if (!this.log || !this.selectedGroupId) return null;
    const group = this.log.groups.find((g) => g.groupId === this.selectedGroupId);
    if (!group) return null;
    let lostCount = 0;
    for (const r of this.log.rounds) {
      if (r.round > this.currentRound) break;
      const map = group.side === 'attacker' ? r.attackerLost : r.defenderLost;
      lostCount += map[group.unitId] ?? 0;
    }
    const clampedLost = Math.min(group.initialCount, lostCount);
    return {
      groupId: group.groupId,
      unitId: group.unitId,
      side: group.side,
      initialCount: group.initialCount,
      aliveCount: Math.max(0, group.initialCount - clampedLost),
      lostCount: clampedLost,
    };
  }

  public getPlaybackState(): CombatPlaybackState {
    const totalRounds = this.log ? Math.max(1, this.log.rounds.length) : 1;
    const progress = Math.min(1, this.roundTimeSec / ROUND_DURATION_SEC);
    let atkRatio = 0.5;
    let defRatio = 0.5;
    if (this.cachedPowerCurve.length > 0) {
      const startPt = this.cachedPowerCurve[Math.max(0, Math.min(this.currentRound - 1, this.cachedPowerCurve.length - 1))];
      const endPt = this.cachedPowerCurve[Math.min(this.currentRound, this.cachedPowerCurve.length - 1)];
      if (startPt && endPt) {
        atkRatio = startPt.attackerRatio + (endPt.attackerRatio - startPt.attackerRatio) * progress;
        defRatio = startPt.defenderRatio + (endPt.defenderRatio - startPt.defenderRatio) * progress;
      }
    }
    const completedRound = !this.playing && this.roundTimeSec >= ROUND_DURATION_SEC ? this.currentRound : Math.max(0, this.currentRound - (progress > 0.85 ? 0 : 1));
    const { atkLost, defLost } = this.sumLossesThroughRound(
      progress > 0.9 ? this.currentRound : completedRound,
    );
    return {
      playing: this.playing,
      speed: this.speed,
      currentRound: this.currentRound,
      totalRounds,
      roundProgress: progress,
      attackerPowerRatio: atkRatio,
      defenderPowerRatio: defRatio,
      cameraMode: this.cameraMode,
      selectedGroupId: this.selectedGroupId,
      winner: this.log?.winner ?? 'draw',
      attackerLostUnits: atkLost,
      defenderLostUnits: defLost,
      selectedGroupSummary: this.buildSelectedGroupSummary(),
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
        this.setSelectedGroup(groupId);
        return { kind: 'combatGroup', groupId, unitId, visualClass };
      }
    }
    this.setSelectedGroup(null);
    return { kind: 'none' };
  }

  private clearBattleEntities(): void {
    disposeObject3D(this.battleGroup);
    this.groupMeshes.clear();
    this.groupSlots.clear();
    this.shieldMaterials.length = 0;
    this.thrusterMesh.count = 0;
    this.laserMesh.count = 0;
    this.explosionMesh.count = 0;
    this.shockwaveMesh.count = 0;
  }

  public dispose(): void {
    this.clearBattleEntities();
    disposeObject3D(this.root);
    this.log = null;
    this.cachedPowerCurve = [];
  }
}
