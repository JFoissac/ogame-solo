import * as THREE from 'three';
import { disposeObject3D } from '../disposal.ts';
import {
  maxPublicPower,
  RELATION_COLORS,
  type Galaxy3DSnapshot,
  type GalaxyFilterMode,
  type PickEvent,
  type ProjectedLabel,
  type RenderQuality,
  type StarSystemNode,
} from '../contracts.ts';

/**
 * Palette Heatmap de puissance publique alignée sur la légende :
 *   0 → bleu (#5ad1ff), 0.5 → ambre (#ffb547), 1 → rouge (#ff5d6c).
 */
export function heatColorHex(ratio: number): number {
  const t = Math.max(0, Math.min(1, ratio));
  const c = new THREE.Color();
  if (t <= 0.5) {
    c.setHex(0x5ad1ff).lerp(new THREE.Color(0xffb547), t / 0.5);
  } else {
    c.setHex(0xffb547).lerp(new THREE.Color(0xff5d6c), (t - 0.5) / 0.5);
  }
  return c.getHex();
}

interface SectorRingSpec {
  readonly id: 1 | 2 | 3 | 4;
  readonly rInner: number;
  readonly rOuter: number;
}

const SECTOR_RINGS: readonly SectorRingSpec[] = [
  { id: 1, rInner: 10, rOuter: 21 },
  { id: 2, rInner: 25, rOuter: 36 },
  { id: 3, rInner: 40, rOuter: 51 },
  { id: 4, rInner: 55, rOuter: 67 },
];

const SECTOR_BOUNDARIES = [23, 38, 53, 69] as const;

interface AnimatedFleetArc {
  readonly curve: THREE.QuadraticBezierCurve3;
  readonly mesh: THREE.Mesh;
  readonly departedAtMs: number;
  readonly arrivesAtMs: number;
  readonly returning: boolean;
}

function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.55)');
    grad.addColorStop(0.65, 'rgba(255, 255, 255, 0.12)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Table de Guerre Stellaire 3D (inspiration Elite Dangerous × Homeworld × Stellaris) :
 * - 4 anneaux sectoriels concentriques posés sur un plan radar holographique (y = 0)
 * - Tiges d'élévation verticales reliant chaque étoile au plan radar (vrai relief 3D)
 * - Anneau de portée de flotte réel autour du système natal
 * - Voile tactique sur les secteurs verrouillés
 * - Ligne de visée dynamique au survol + réticule sur le système sélectionné
 * - Projection 3D → 2D pour les étiquettes HUD flottantes
 */
export class GalaxyScene {
  public readonly root = new THREE.Group();

  private readonly quality: RenderQuality;
  private readonly glowTexture: THREE.CanvasTexture;
  private readonly radarGroup = new THREE.Group();
  private readonly stemsGroup = new THREE.Group();
  private readonly linksGroup = new THREE.Group();
  private readonly beaconGroup = new THREE.Group();
  private readonly fleetGroup = new THREE.Group();

  private systemsMesh: THREE.InstancedMesh | null = null;
  private systemsData: readonly StarSystemNode[] = [];
  private systemPositions = new Map<number, THREE.Vector3>();
  private systemBaseColors = new Map<number, number>();
  private snapshot: Galaxy3DSnapshot | null = null;
  private filter: GalaxyFilterMode = 'relations';
  private heatmap = false;

  private selectedSystemIndex: number | null = null;
  private hoveredSystemIndex: number | null = null;
  private selectionRing: THREE.Mesh;
  private hoverLine: THREE.Line | null = null;
  private animatedFleets: AnimatedFleetArc[] = [];
  private pulseMeshes: THREE.Mesh[] = [];

  private readonly tempMatrix = new THREE.Matrix4();
  private readonly tempScale = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();
  private readonly tempColor = new THREE.Color();
  private readonly tempProj = new THREE.Vector3();

  public constructor(quality: RenderQuality) {
    this.quality = quality;
    this.glowTexture = createGlowSpriteTexture();

    this.root.add(this.radarGroup);
    this.root.add(this.stemsGroup);
    this.root.add(this.linksGroup);
    this.root.add(this.beaconGroup);
    this.root.add(this.fleetGroup);

    // Noyau galactique discret au centre de la table de guerre
    const coreGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: 0xffd699,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    coreGlow.scale.set(14, 14, 1);
    coreGlow.position.set(0, 0.2, 0);
    this.root.add(coreGlow);

    const coreSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0xffe4b5 }),
    );
    coreSphere.position.set(0, 0.2, 0);
    this.root.add(coreSphere);

    // Réticule de sélection
    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(1.6, 2.05, 32),
      new THREE.MeshBasicMaterial({
        color: 0x4fd8ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
      }),
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.visible = false;
    this.root.add(this.selectionRing);
  }

  public setSnapshot(snapshot: Galaxy3DSnapshot): void {
    this.snapshot = snapshot;
    this.systemsData = snapshot.systems;
    this.systemPositions.clear();

    const total = Math.max(1, snapshot.systems.length);
    for (const node of snapshot.systems) {
      this.systemPositions.set(node.systemIndex, this.computeSystemPosition(node, total));
    }

    this.rebuildRadarPlane(snapshot);
    this.rebuildSystemsMesh(snapshot);
    this.rebuildStemsAndBeacons(snapshot);
    this.rebuildNeighborLinks(snapshot);
    this.rebuildFleets(snapshot);
    this.applyFilterVisuals();
    this.updateSelectionRing();
    this.updateHoverLine();
  }

  public setFilter(filter: GalaxyFilterMode): void {
    this.filter = filter;
    this.applyFilterVisuals();
  }

  public setHeatmap(enabled: boolean): void {
    this.heatmap = enabled;
    this.applyFilterVisuals();
  }

  public isHeatmapEnabled(): boolean {
    return this.heatmap;
  }

  public getSystemColor(systemIndex: number): number | undefined {
    return this.systemBaseColors.get(systemIndex);
  }

  public setSelectedSystem(systemIndex: number | null): void {
    this.selectedSystemIndex = systemIndex;
    this.updateSelectionRing();
  }

  public setHoveredSystem(systemIndex: number | null): void {
    if (this.hoveredSystemIndex === systemIndex) return;
    this.hoveredSystemIndex = systemIndex;
    this.updateHoverLine();
  }

  public getSystemWorldPosition(systemIndex: number): THREE.Vector3 | null {
    return this.systemPositions.get(systemIndex)?.clone() ?? null;
  }

  public pick(raycaster: THREE.Raycaster): PickEvent {
    if (!this.systemsMesh) return { kind: 'none' };
    const hits = raycaster.intersectObject(this.systemsMesh, false);
    if (hits.length === 0) return { kind: 'none' };
    const instanceId = hits[0]?.instanceId;
    if (instanceId === undefined) return { kind: 'none' };
    const node = this.systemsData[instanceId];
    if (!node) return { kind: 'none' };
    return { kind: 'system', systemIndex: node.systemIndex, node };
  }

  public update(elapsedSec: number, simulatedNowMs: number): void {
    // Pulsation douce des balises (capitale joueur, guerres, secteur du jour)
    const pulse = 1 + Math.sin(elapsedSec * 3.1) * 0.14;
    for (const mesh of this.pulseMeshes) {
      mesh.scale.set(pulse, pulse, 1);
    }

    if (this.selectionRing.visible) {
      const selPulse = 1 + Math.sin(elapsedSec * 4.2) * 0.12;
      this.selectionRing.scale.set(selPulse, selPulse, 1);
      this.selectionRing.rotation.z = elapsedSec * 0.6;
    }

    // Progression temps réel des flottes sur leurs arcs
    for (const f of this.animatedFleets) {
      const span = Math.max(1, f.arrivesAtMs - f.departedAtMs);
      let t = (simulatedNowMs - f.departedAtMs) / span;
      t = Math.max(0.02, Math.min(0.98, t));
      if (f.returning) t = 1 - t;
      f.curve.getPoint(t, f.mesh.position);
      const ahead = f.curve.getPoint(Math.min(1, Math.max(0, t + (f.returning ? -0.02 : 0.02))));
      f.mesh.lookAt(ahead);
    }
  }

  /**
   * Projette les étiquettes pertinentes (secteurs, empires habités, secteur du jour,
   * système sélectionné ou survolé) en coordonnées écran (pixels canvas).
   */
  public computeProjectedLabels(
    camera: THREE.Camera,
    width: number,
    height: number,
  ): ProjectedLabel[] {
    if (!this.snapshot || width <= 0 || height <= 0) return [];
    const labels: ProjectedLabel[] = [];

    const projectPoint = (pos: THREE.Vector3): { x: number; y: number } | null => {
      this.tempProj.copy(pos).project(camera);
      if (this.tempProj.z < -1 || this.tempProj.z > 1) return null;
      const x = (this.tempProj.x * 0.5 + 0.5) * width;
      const y = (-this.tempProj.y * 0.5 + 0.5) * height;
      // Évite de recouvrir la barre d'outils haute (y < 52) et le bandeau bas (y > height - 42)
      if (x < 48 || x > width - 48 || y < 52 || y > height - 42) return null;
      return { x, y };
    };

    // Étiquettes des systèmes utiles (habités, secteur du jour, sélectionné, survolé)
    for (const node of this.systemsData) {
      const isSelected = node.systemIndex === this.selectedSystemIndex;
      const isHovered = node.systemIndex === this.hoveredSystemIndex;
      const isInhabited = node.ownerEmpireId !== null;
      const isDaily = node.isDailySector === true;

      if (!isInhabited && !isDaily && !isSelected && !isHovered) continue;
      // Ne pas encombrer la carte avec des étiquettes "Signal verrouillé" tant qu'on ne les survole pas
      if (node.sectorLocked && !isSelected && !isHovered && !isDaily) continue;

      const worldPos = this.systemPositions.get(node.systemIndex);
      if (!worldPos) continue;
      const anchor = worldPos.clone();
      anchor.y += isInhabited ? 1.65 : 1.1;
      const pt = projectPoint(anchor);
      if (!pt) continue;

      const title = node.hasPlayerPlanet
        ? `1:${node.systemIndex} · ${node.ownerName ?? 'Votre empire'}`
        : node.sectorLocked && !isDaily
          ? `1:${node.systemIndex} · Signal verrouillé`
          : node.ownerName
            ? `1:${node.systemIndex} · ${node.ownerName}`
            : isDaily
              ? `1:${node.systemIndex} · Secteur du jour`
              : `1:${node.systemIndex} · Système libre`;

      const subtitle = isDaily
        ? '★ Bonus expédition'
        : node.hasActiveWar
          ? 'En guerre'
          : node.hasDebris
            ? 'Débris'
            : undefined;

      labels.push({
        id: `sys:${node.systemIndex}`,
        kind: 'system',
        x: pt.x,
        y: pt.y,
        title,
        subtitle,
        tone: node.sectorLocked && !isDaily
          ? 'locked'
          : isDaily && !isInhabited
            ? 'daily'
            : node.relation,
        systemIndex: node.systemIndex,
        locked: node.sectorLocked === true,
        isDailySector: isDaily,
        hasDebris: node.hasDebris,
        hasWar: node.hasActiveWar,
        selected: isSelected,
        hovered: isHovered,
      });
    }

    return labels;
  }

  public dispose(): void {
    this.clearGroup(this.radarGroup);
    this.clearGroup(this.stemsGroup);
    this.clearGroup(this.linksGroup);
    this.clearGroup(this.beaconGroup);
    this.clearGroup(this.fleetGroup);
    if (this.systemsMesh) {
      this.systemsMesh.geometry.dispose();
      (this.systemsMesh.material as THREE.Material).dispose();
      this.root.remove(this.systemsMesh);
      this.systemsMesh = null;
    }
    if (this.hoverLine) {
      this.hoverLine.geometry.dispose();
      (this.hoverLine.material as THREE.Material).dispose();
      this.root.remove(this.hoverLine);
      this.hoverLine = null;
    }
    this.selectionRing.geometry.dispose();
    (this.selectionRing.material as THREE.Material).dispose();
    this.glowTexture.dispose();
  }

  // ── Placement déterministe par anneau sectoriel + élévation 3D ───────────────

  private computeSystemPosition(node: StarSystemNode, totalSystems: number): THREE.Vector3 {
    const sectorId = node.sectorId ?? (node.systemIndex <= 20 ? 1 : node.systemIndex <= 40 ? 2 : node.systemIndex <= 60 ? 3 : 4);
    const ring = SECTOR_RINGS[sectorId - 1] ?? { id: 4, rInner: 55, rOuter: 67 };
    const minSys = sectorId === 1 ? 1 : sectorId === 2 ? 21 : sectorId === 3 ? 41 : 61;
    const maxSys = sectorId === 4 ? Math.max(80, totalSystems) : minSys + 19;
    const span = Math.max(1, maxSys - minSys + 1);
    const localIdx = Math.max(0, node.systemIndex - minSys);

    // Répartition angulaire homogène (angle d'or par secteur) pour zéro superposition
    const goldenAngle = 2.399963229728653;
    const angle = localIdx * goldenAngle + (sectorId - 1) * 0.85;
    const radialT = (localIdx + 0.5) / span;
    const radius = ring.rInner + radialT * (ring.rOuter - ring.rInner);

    // Élévation 3D : les systèmes habités et le secteur du jour dominent le plan radar
    const hash = ((node.systemIndex * 2654435761) >>> 0) % 1000;
    const normalizedHash = hash / 1000;
    const elevation =
      node.hasPlayerPlanet
        ? 5.8
        : node.ownerEmpireId !== null
          ? 3.4 + normalizedHash * 3.4
          : node.isDailySector
            ? 4.6
            : 0.7 + normalizedHash * 1.4;

    return new THREE.Vector3(
      Math.cos(angle) * radius,
      elevation,
      Math.sin(angle) * radius,
    );
  }

  // ── Plan radar holographique + anneaux de secteurs + portée ──────────────────

  private rebuildRadarPlane(snapshot: Galaxy3DSnapshot): void {
    this.clearGroup(this.radarGroup);

    const sectors = snapshot.sectors ?? [];
    const unlockedById = new Map<number, boolean>(sectors.map((s) => [s.id, s.unlocked]));

    // 1. Frontières des 4 secteurs + voile subtil sur les secteurs verrouillés
    for (let i = 0; i < SECTOR_BOUNDARIES.length; i += 1) {
      const sectorId = (i + 1) as 1 | 2 | 3 | 4;
      const unlocked = unlockedById.get(sectorId) ?? true;
      const accent = sectors[i]?.accentHex ?? 0x4fd8ff;
      const boundaryR = SECTOR_BOUNDARIES[i] ?? 69;
      const innerR = i === 0 ? 8 : (SECTOR_BOUNDARIES[i - 1] ?? 8);

      // Anneau frontière
      const ringGeo = new THREE.RingGeometry(boundaryR - 0.14, boundaryR + 0.14, 96);
      const ringMat = new THREE.MeshBasicMaterial({
        color: unlocked ? accent : 0x334155,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: unlocked ? 0.42 : 0.2,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      this.radarGroup.add(ringMesh);

      // Voile discret pour secteur verrouillé
      if (!unlocked) {
        const veilGeo = new THREE.RingGeometry(innerR + 0.2, boundaryR - 0.2, 64);
        const veilMat = new THREE.MeshBasicMaterial({
          color: 0x091322,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
        });
        const veilMesh = new THREE.Mesh(veilGeo, veilMat);
        veilMesh.rotation.x = -Math.PI / 2;
        veilMesh.position.y = -0.04;
        this.radarGroup.add(veilMesh);
      }
    }

    // 2. Rayons cardinaux radar (8 axes discrets)
    const spokePositions: number[] = [];
    const outerRadius = SECTOR_BOUNDARIES[SECTOR_BOUNDARIES.length - 1] ?? 69;
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      spokePositions.push(Math.cos(a) * 8, 0, Math.sin(a) * 8);
      spokePositions.push(Math.cos(a) * outerRadius, 0, Math.sin(a) * outerRadius);
    }
    const spokeGeo = new THREE.BufferGeometry();
    spokeGeo.setAttribute('position', new THREE.Float32BufferAttribute(spokePositions, 3));
    const spokeMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    });
    this.radarGroup.add(new THREE.LineSegments(spokeGeo, spokeMat));

    // 3. Cercle de portée tactique réelle du joueur (playerRangeSystems)
    if (snapshot.playerRangeSystems > 0) {
      const total = Math.max(80, snapshot.systems.length);
      const ratio = Math.min(1, snapshot.playerRangeSystems / total);
      const rangeRadius = 10 + ratio * (outerRadius - 10);
      const rangePts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i += 1) {
        const a = (i / 96) * Math.PI * 2;
        rangePts.push(new THREE.Vector3(Math.cos(a) * rangeRadius, 0.08, Math.sin(a) * rangeRadius));
      }
      const rangeGeo = new THREE.BufferGeometry().setFromPoints(rangePts);
      const rangeMat = new THREE.LineBasicMaterial({
        color: 0x4fd8ff,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      this.radarGroup.add(new THREE.Line(rangeGeo, rangeMat));
    }
  }

  // ── Nœuds stellaires (InstancedMesh) ─────────────────────────────────────────

  private rebuildSystemsMesh(snapshot: Galaxy3DSnapshot): void {
    if (this.systemsMesh) {
      this.systemsMesh.geometry.dispose();
      (this.systemsMesh.material as THREE.Material).dispose();
      this.root.remove(this.systemsMesh);
      this.systemsMesh = null;
    }

    const count = snapshot.systems.length;
    if (count === 0) return;

    const geo = new THREE.SphereGeometry(0.72, this.quality === 'high' ? 16 : 10, this.quality === 'high' ? 12 : 8);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.systemsMesh = new THREE.InstancedMesh(geo, mat, count);
    this.systemsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < count; i += 1) {
      const node = snapshot.systems[i];
      if (!node) continue;
      const pos = this.systemPositions.get(node.systemIndex) ?? new THREE.Vector3();
      const s = node.hasPlayerPlanet
        ? 1.95
        : node.isDailySector
          ? 1.65
          : node.ownerEmpireId !== null
            ? node.sectorLocked
              ? 0.85
              : 1.5
            : node.sectorLocked
              ? 0.28
              : 0.45;
      this.tempScale.set(s, s, s);
      this.tempMatrix.compose(pos, this.tempQuat, this.tempScale);
      this.systemsMesh.setMatrixAt(i, this.tempMatrix);
    }

    this.systemsMesh.instanceMatrix.needsUpdate = true;
    this.root.add(this.systemsMesh);
  }

  // ── Tiges d'élévation 3D + balises d'empires / secteur du jour ───────────────

  private rebuildStemsAndBeacons(snapshot: Galaxy3DSnapshot): void {
    this.clearGroup(this.stemsGroup);
    this.clearGroup(this.beaconGroup);
    this.pulseMeshes = [];

    const stemPositions: number[] = [];
    const stemColors: number[] = [];

    for (const node of snapshot.systems) {
      const pos = this.systemPositions.get(node.systemIndex);
      if (!pos) continue;

      const isImportant = node.ownerEmpireId !== null || node.isDailySector === true;
      if (!isImportant && node.sectorLocked) continue;

      // Tige verticale reliant l'étoile au plan radar y = 0
      stemPositions.push(pos.x, 0, pos.z, pos.x, pos.y, pos.z);
      const col = new THREE.Color(
        node.sectorLocked && !node.isDailySector
          ? 0x334155
          : node.isDailySector && node.ownerEmpireId === null
            ? 0xf59e0b
            : isImportant
              ? RELATION_COLORS[node.relation]
              : 0x38bdf8,
      );
      const dim = isImportant ? 0.85 : 0.24;
      stemColors.push(col.r * dim * 0.4, col.g * dim * 0.4, col.b * dim * 0.4);
      stemColors.push(col.r * dim, col.g * dim, col.b * dim);

      // Pied sur le plan radar + anneau de balise pour les systèmes importants
      if (isImportant) {
        const foot = new THREE.Mesh(
          new THREE.RingGeometry(0.35, 0.58, 16),
          new THREE.MeshBasicMaterial({
            color: col.getHex(),
            side: THREE.DoubleSide,
            transparent: true,
            opacity: node.sectorLocked ? 0.35 : 0.72,
            depthWrite: false,
          }),
        );
        foot.rotation.x = -Math.PI / 2;
        foot.position.set(pos.x, 0.03, pos.z);
        this.beaconGroup.add(foot);

        if (node.hasPlayerPlanet || node.hasActiveWar || node.isDailySector) {
          const halo = new THREE.Mesh(
            new THREE.RingGeometry(1.15, 1.48, 28),
            new THREE.MeshBasicMaterial({
              color: node.isDailySector && !node.hasPlayerPlanet ? 0xf59e0b : col.getHex(),
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.78,
              depthWrite: false,
            }),
          );
          halo.rotation.x = -Math.PI / 2;
          halo.position.copy(pos);
          this.beaconGroup.add(halo);
          this.pulseMeshes.push(halo);
        }

        // Halo sprite doux autour des étoiles habitées
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.glowTexture,
            color: col.getHex(),
            transparent: true,
            opacity: node.sectorLocked ? 0.22 : 0.52,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        const spriteScale = node.hasPlayerPlanet ? 5.6 : 4.2;
        sprite.scale.set(spriteScale, spriteScale, 1);
        sprite.position.copy(pos);
        this.beaconGroup.add(sprite);
      }
    }

    if (stemPositions.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(stemPositions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(stemColors, 3));
      const mat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      });
      this.stemsGroup.add(new THREE.LineSegments(geo, mat));
    }
  }

  // ── Liaisons tactiques entre systèmes habités débloqués ──────────────────────

  private rebuildNeighborLinks(snapshot: Galaxy3DSnapshot): void {
    this.clearGroup(this.linksGroup);
    const homePos = this.systemPositions.get(snapshot.playerHomeSystem);
    if (!homePos) return;

    const linePts: number[] = [];
    for (const node of snapshot.systems) {
      if (node.systemIndex === snapshot.playerHomeSystem) continue;
      if (node.ownerEmpireId === null && !node.isDailySector) continue;
      if (node.sectorLocked && !node.isDailySector) continue;
      const targetPos = this.systemPositions.get(node.systemIndex);
      if (!targetPos) continue;
      linePts.push(homePos.x, homePos.y, homePos.z, targetPos.x, targetPos.y, targetPos.z);
    }

    if (linePts.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0x4fd8ff,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      this.linksGroup.add(new THREE.LineSegments(geo, mat));
    }
  }

  // ── Arcs de flottes en transit ───────────────────────────────────────────────

  private rebuildFleets(snapshot: Galaxy3DSnapshot): void {
    this.clearGroup(this.fleetGroup);
    this.animatedFleets = [];

    for (const fleet of snapshot.fleets) {
      const p0 = this.systemPositions.get(fleet.originSystem);
      const p2 = this.systemPositions.get(fleet.targetSystem);
      if (!p0 || !p2) continue;

      const mid = p0.clone().add(p2).multiplyScalar(0.5);
      mid.y += Math.max(5.5, p0.distanceTo(p2) * 0.24);
      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
      const points = curve.getPoints(32);

      const colorHex =
        fleet.relation === 'player'
          ? 0x4fd8ff
          : fleet.relation === 'war' || fleet.relation === 'hostile'
            ? 0xff5d6c
            : 0xffb547;

      const lineGeo = new THREE.BufferGeometry().setFromPoints(points);
      const lineMat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.82,
      });
      this.fleetGroup.add(new THREE.Line(lineGeo, lineMat));

      const shipGeo = new THREE.ConeGeometry(0.42, 1.35, 6);
      shipGeo.rotateX(Math.PI / 2);
      const shipMat = new THREE.MeshBasicMaterial({ color: colorHex });
      const shipMesh = new THREE.Mesh(shipGeo, shipMat);
      this.fleetGroup.add(shipMesh);

      this.animatedFleets.push({
        curve,
        mesh: shipMesh,
        departedAtMs: fleet.departedAtMs,
        arrivesAtMs: fleet.arrivesAtMs,
        returning: fleet.returning,
      });
    }
  }

  // ── Couleurs par filtre / heatmap ────────────────────────────────────────────

  private applyFilterVisuals(): void {
    if (!this.systemsMesh || !this.snapshot) return;
    const maxPub = Math.max(1, maxPublicPower(this.snapshot));
    let maxMil = 1;
    let maxEco = 1;
    for (const node of this.systemsData) {
      if (node.militaryPower > maxMil) maxMil = node.militaryPower;
      if (node.economyScore > maxEco) maxEco = node.economyScore;
    }

    this.systemBaseColors.clear();
    for (let i = 0; i < this.systemsData.length; i += 1) {
      const node = this.systemsData[i];
      if (!node) continue;
      let hex: number;

      if (node.sectorLocked && !node.isDailySector) {
        hex = node.ownerEmpireId !== null ? 0x475569 : 0x1e293b;
      } else if (this.heatmap) {
        hex = heatColorHex(node.publicPower / maxPub);
      } else if (node.isDailySector && node.ownerEmpireId === null) {
        hex = 0xf59e0b;
      } else if (node.ownerEmpireId === null) {
        hex = 0x3b5270;
      } else {
        switch (this.filter) {
          case 'military':
            hex = heatColorHex(node.militaryPower / maxMil);
            break;
          case 'economy':
            hex = heatColorHex(node.economyScore / maxEco);
            break;
          case 'activity':
            hex = node.hasActiveWar ? 0xff5d6c : node.hasDebris ? 0xf59e0b : RELATION_COLORS[node.relation];
            break;
          case 'relations':
          default:
            hex = RELATION_COLORS[node.relation];
            break;
        }
      }

      this.systemBaseColors.set(node.systemIndex, hex);
      this.tempColor.setHex(hex);
      this.systemsMesh.setColorAt(i, this.tempColor);
    }

    if (this.systemsMesh.instanceColor) {
      this.systemsMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateSelectionRing(): void {
    if (this.selectedSystemIndex === null) {
      this.selectionRing.visible = false;
      return;
    }
    const pos = this.systemPositions.get(this.selectedSystemIndex);
    if (!pos) {
      this.selectionRing.visible = false;
      return;
    }
    this.selectionRing.position.copy(pos);
    this.selectionRing.visible = true;
  }

  private updateHoverLine(): void {
    if (this.hoverLine) {
      this.hoverLine.geometry.dispose();
      (this.hoverLine.material as THREE.Material).dispose();
      this.root.remove(this.hoverLine);
      this.hoverLine = null;
    }
    if (!this.snapshot || this.hoveredSystemIndex === null) return;
    if (this.hoveredSystemIndex === this.snapshot.playerHomeSystem) return;
    const p0 = this.systemPositions.get(this.snapshot.playerHomeSystem);
    const p2 = this.systemPositions.get(this.hoveredSystemIndex);
    if (!p0 || !p2) return;

    const mid = p0.clone().add(p2).multiplyScalar(0.5);
    mid.y += Math.max(4, p0.distanceTo(p2) * 0.16);
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(24));
    const mat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.78,
    });
    this.hoverLine = new THREE.Line(geo, mat);
    this.root.add(this.hoverLine);
  }

  private clearGroup(group: THREE.Group): void {
    disposeObject3D(group);
  }
}
