import * as THREE from 'three';
import { disposeObject3D } from '../disposal.ts';
import {
  maxPublicPower,
  RELATION_COLORS,
  type Fleet3DNode,
  type Galaxy3DSnapshot,
  type GalaxyFilterMode,
  type ProjectedLabel,
  type ScreenTarget,
  type StarSystemNode,
} from '../contracts.ts';
import { placeLabels, type LabelCandidate } from '../labelLayout.ts';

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

/** Secteur du jour : sable pâle, pour ne pas concurrencer l'ambre allié. */
const DAILY_HEX = 0xd8c9a3;
/** Trait neutre des repères (frontières, tiges). */
const GRID_HEX = 0x2b384a;

/** Classes spectrales O/B → M, du blanc-bleu à l'orange (couleurs perçues). */
const SPECTRAL_HEX = [0xaabfff, 0xcad7ff, 0xf8f7ff, 0xfff4e8, 0xffe5bf, 0xffcf96, 0xffb070] as const;

function systemHash(systemIndex: number): number {
  return (((systemIndex * 2654435761) >>> 0) % 1000) / 1000;
}

export function spectralColorHex(systemIndex: number): number {
  // Biais vers les classes G/K/M, les plus fréquentes.
  const t = Math.pow(systemHash(systemIndex * 7 + 3), 0.7);
  return SPECTRAL_HEX[Math.min(SPECTRAL_HEX.length - 1, Math.floor(t * SPECTRAL_HEX.length))] ?? 0xfff4e8;
}

/** Taille monde d'une étoile selon son importance (le shader borne en pixels). */
function starWorldSize(node: StarSystemNode): number {
  if (node.hasPlayerPlanet) return 2.6;
  if (node.hasActiveWar) return 2.1;
  if (node.isDailySector) return 1.9;
  if (node.ownerEmpireId !== null) return node.sectorLocked ? 1.0 : 1.7;
  return node.sectorLocked ? 0.55 : 0.85;
}

/** Diamètre du cœur d'étoile en pixels CSS (même formule que le shader). */
const STAR_MIN_PX = 3;
const STAR_MAX_PX = 20;
function starCorePx(worldSize: number, pxPerUnit: number, depth: number): number {
  return Math.max(STAR_MIN_PX, Math.min(STAR_MAX_PX, (worldSize * pxPerUnit) / Math.max(0.001, depth)));
}

function pxPerUnitAtDepth1(camera: THREE.Camera, heightCss: number): number {
  const fov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 50;
  return heightCss / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
}

function createStarPointsMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uPxPerUnit: { value: 600 },
      uPixelRatio: { value: 1 },
      uMinPx: { value: STAR_MIN_PX },
      uMaxPx: { value: STAR_MAX_PX },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      uniform float uPxPerUnit;
      uniform float uPixelRatio;
      uniform float uMinPx;
      uniform float uMaxPx;
      varying vec3 vColor;
      varying float vSpritePx;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float core = clamp(aSize * uPxPerUnit / max(0.001, -mv.z), uMinPx, uMaxPx);
        // Sprite = cœur ×3 pour laisser la place au halo.
        vSpritePx = core * 3.0 * uPixelRatio;
        gl_PointSize = vSpritePx;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vSpritePx;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float aa = 2.0 / vSpritePx;
        float core = 1.0 - smoothstep(0.333 - aa, 0.333 + aa, d);
        float halo = exp(-d * d * 7.0) * (1.0 - d);
        // Cœur blanchi (étoile chaude), halo teinté et discret.
        vec3 hot = mix(vColor, vec3(1.0), 0.45);
        vec3 rgb = hot * core * 1.15 + vColor * halo * 0.42;
        gl_FragColor = vec4(rgb, 1.0);
      }
    `,
  });
}

interface AnimatedFleetArc {
  readonly fleet: Fleet3DNode;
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

  private readonly glowTexture: THREE.CanvasTexture;
  private readonly radarGroup = new THREE.Group();
  private readonly stemsGroup = new THREE.Group();
  private readonly linksGroup = new THREE.Group();
  private readonly beaconGroup = new THREE.Group();
  private readonly fleetGroup = new THREE.Group();

  private systemsMesh: THREE.Points | null = null;
  private systemsSizes: Float32Array = new Float32Array(0);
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
  private selectionLine: THREE.Line | null = null;
  private animatedFleets: AnimatedFleetArc[] = [];
  private pulseMeshes: THREE.Mesh[] = [];

  private readonly tempColor = new THREE.Color();
  private readonly tempProj = new THREE.Vector3();
  private readonly tempSize = new THREE.Vector2();

  public constructor() {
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
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    coreGlow.scale.set(18, 18, 1);
    coreGlow.position.set(0, 0.2, 0);
    this.root.add(coreGlow);

    // Réticule de sélection
    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.68, 48),
      new THREE.MeshBasicMaterial({
        color: 0xdbe7f5,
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
    // Plus de toile maison → tout : seules les flottes réelles et la sélection/survol.
    this.rebuildFleets(snapshot);
    this.applyFilterVisuals();
    this.updateSelectionRing();
    this.updateSelectionLine();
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
    this.updateSelectionLine();
  }

  public setHoveredSystem(systemIndex: number | null): void {
    if (this.hoveredSystemIndex === systemIndex) return;
    this.hoveredSystemIndex = systemIndex;
    this.updateHoverLine();
  }

  public getSystemWorldPosition(systemIndex: number): THREE.Vector3 | null {
    return this.systemPositions.get(systemIndex)?.clone() ?? null;
  }

  /** Étoiles projetées à l'écran avec leur rayon apparent, pour le picking. */
  public screenTargets(camera: THREE.Camera, width: number, height: number): ScreenTarget[] {
    const out: ScreenTarget[] = [];
    const pxPerUnit = pxPerUnitAtDepth1(camera, height);
    for (let i = 0; i < this.systemsData.length; i += 1) {
      const node = this.systemsData[i];
      const pos = node ? this.systemPositions.get(node.systemIndex) : undefined;
      if (!node || !pos) continue;
      const depth = -this.tempProj.copy(pos).applyMatrix4(camera.matrixWorldInverse).z;
      if (depth <= 0) continue;
      this.tempProj.copy(pos).project(camera);
      if (Math.abs(this.tempProj.x) > 1 || Math.abs(this.tempProj.y) > 1) continue;
      out.push({
        id: `sys:${node.systemIndex}`,
        x: (this.tempProj.x * 0.5 + 0.5) * width,
        y: (-this.tempProj.y * 0.5 + 0.5) * height,
        r: starCorePx(this.systemsSizes[i] ?? 1, pxPerUnit, depth) / 2,
        event: { kind: 'system', systemIndex: node.systemIndex, node },
      });
    }
    for (const f of this.animatedFleets) {
      const depth = -this.tempProj.copy(f.mesh.position).applyMatrix4(camera.matrixWorldInverse).z;
      if (depth <= 0) continue;
      this.tempProj.copy(f.mesh.position).project(camera);
      if (Math.abs(this.tempProj.x) > 1 || Math.abs(this.tempProj.y) > 1) continue;
      out.push({
        id: f.fleet.fleetId,
        x: (this.tempProj.x * 0.5 + 0.5) * width,
        y: (-this.tempProj.y * 0.5 + 0.5) * height,
        r: 14,
        event: { kind: 'fleet', fleetId: f.fleet.fleetId, node: f.fleet },
      });
    }
    return out;
  }

  public update(elapsedSec: number, simulatedNowMs: number): void {
    // Pulsation douce des balises (capitale joueur, guerres, secteur du jour)
    const pulse = 1 + Math.sin(elapsedSec * 2.2) * 0.06;
    for (const mesh of this.pulseMeshes) {
      mesh.scale.set(pulse, pulse, 1);
    }

    if (this.selectionRing.visible) {
      const selPulse = 1 + Math.sin(elapsedSec * 2.4) * 0.04;
      this.selectionRing.scale.set(selPulse, selPulse, 1);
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
   * Étiquettes des systèmes : candidates triées par priorité (maison >
   * sélection > survol > guerre > secteur du jour > alliés > menaces > reste),
   * placées sans chevauchement, au plus 10 (6 sur écran étroit ou vue lointaine).
   */
  public computeProjectedLabels(
    camera: THREE.Camera,
    width: number,
    height: number,
  ): ProjectedLabel[] {
    if (!this.snapshot || width <= 0 || height <= 0) return [];
    const candidates: LabelCandidate[] = [];
    const pxPerUnit = pxPerUnitAtDepth1(camera, height);
    const indexById = new Map(this.systemsData.map((n, i) => [n.systemIndex, i]));

    const cameraDistance = camera.position.length();
    const compactMode = width < 600 || cameraDistance > 135;
    const fleetCountBySystem = new Map<number, number>();
    for (const fleet of this.snapshot.fleets) {
      fleetCountBySystem.set(
        fleet.targetSystem,
        (fleetCountBySystem.get(fleet.targetSystem) ?? 0) + 1,
      );
    }

    for (const node of this.systemsData) {
      const isSelected = node.systemIndex === this.selectedSystemIndex;
      const isHovered = node.systemIndex === this.hoveredSystemIndex;
      const isInhabited = node.ownerEmpireId !== null;
      const isDaily = node.isDailySector === true;
      const fleetInbound = fleetCountBySystem.get(node.systemIndex) ?? 0;
      if (!isInhabited && !isDaily && !node.hasDebris && fleetInbound === 0 && !isSelected && !isHovered) {
        continue;
      }
      if (node.sectorLocked && !isSelected && !isHovered && !isDaily) continue;

      const worldPos = this.systemPositions.get(node.systemIndex);
      if (!worldPos) continue;
      const depth = -this.tempProj.copy(worldPos).applyMatrix4(camera.matrixWorldInverse).z;
      if (depth <= 0) continue;
      this.tempProj.copy(worldPos).project(camera);
      if (this.tempProj.z > 1) continue;
      const x = (this.tempProj.x * 0.5 + 0.5) * width;
      const y = (-this.tempProj.y * 0.5 + 0.5) * height;
      if (x < 0 || x > width) continue;
      // Ancre en pixels au-dessus du cœur : distance constante à l'étoile.
      const coreR = starCorePx(this.systemsSizes[indexById.get(node.systemIndex) ?? 0] ?? 1, pxPerUnit, depth) / 2;

      const rawOwner = node.hasPlayerPlanet
        ? (node.ownerName ?? 'Votre empire')
        : node.ownerName;
      const ownerLabel =
        rawOwner && compactMode && rawOwner.length > 13
          ? `${rawOwner.slice(0, 12)}…`
          : rawOwner;

      const title = node.hasPlayerPlanet
        ? `★ 1:${node.systemIndex} · ${ownerLabel ?? 'Ma planète'}`
        : node.sectorLocked && !isDaily
          ? `1:${node.systemIndex} · Verrouillé`
          : ownerLabel
            ? `1:${node.systemIndex} · ${ownerLabel}`
            : isDaily
              ? `1:${node.systemIndex} · Secteur du jour`
              : `1:${node.systemIndex} · Libre`;
      const subtitle = node.hasPlayerPlanet
        ? node.hasActiveWar
          ? 'Ma planète · Guerre'
          : node.hasDebris
            ? 'Ma planète · Débris'
            : 'Ma planète'
        : node.hasActiveWar && node.hasDebris
          ? 'Guerre · Débris'
          : isDaily
            ? 'Bonus expédition'
            : node.hasActiveWar
              ? 'En guerre'
              : node.hasDebris
                ? 'Débris'
                : fleetInbound > 0
                  ? `${fleetInbound} flotte${fleetInbound > 1 ? 's' : ''}`
                  : undefined;

      const priority = node.hasPlayerPlanet
        ? 100
        : isSelected
          ? 90
          : isHovered
            ? 85
            : node.hasActiveWar
              ? 72
              : isDaily
                ? 62
                : fleetInbound > 0
                  ? 55
                  : node.hasDebris
                    ? 48
                    : node.relation === 'ally'
                      ? 40
                      : node.relation === 'hostile' || node.relation === 'pirate'
                        ? 30
                        : 10;

      candidates.push({
        priority: priority - depth * 0.01,
        label: {
          id: `sys:${node.systemIndex}`,
          kind: 'system',
          x,
          y: y - coreR - 6,
          title,
          subtitle,
          tone: node.sectorLocked && !isDaily ? 'locked' : isDaily && !isInhabited ? 'daily' : node.relation,
          systemIndex: node.systemIndex,
          locked: node.sectorLocked === true,
          isDailySector: isDaily,
          hasDebris: node.hasDebris,
          hasWar: node.hasActiveWar,
          selected: isSelected,
          hovered: isHovered,
        },
      });
    }

    const cap = width < 600 || cameraDistance > 150 ? 6 : 10;
    return placeLabels(candidates, width, height, cap);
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
    this.hoverLine = this.removeLine(this.hoverLine);
    this.selectionLine = this.removeLine(this.selectionLine);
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
      const boundaryR = SECTOR_BOUNDARIES[i] ?? 69;
      const innerR = i === 0 ? 8 : (SECTOR_BOUNDARIES[i - 1] ?? 8);

      // Anneau frontière
      const ringGeo = new THREE.RingGeometry(boundaryR - 0.08, boundaryR + 0.08, 128);
      const ringMat = new THREE.MeshBasicMaterial({
        color: GRID_HEX,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: unlocked ? 0.55 : 0.25,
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

    const outerRadius = SECTOR_BOUNDARIES[SECTOR_BOUNDARIES.length - 1] ?? 69;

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
        color: RELATION_COLORS.player,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      this.radarGroup.add(new THREE.Line(rangeGeo, rangeMat));
    }
  }

  // ── Nœuds stellaires : un seul Points additif (cœur + halo) ────────────────

  private rebuildSystemsMesh(snapshot: Galaxy3DSnapshot): void {
    if (this.systemsMesh) {
      this.systemsMesh.geometry.dispose();
      (this.systemsMesh.material as THREE.Material).dispose();
      this.root.remove(this.systemsMesh);
      this.systemsMesh = null;
    }

    const count = snapshot.systems.length;
    this.systemsSizes = new Float32Array(count);
    if (count === 0) return;

    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const node = snapshot.systems[i];
      if (!node) continue;
      const pos = this.systemPositions.get(node.systemIndex) ?? new THREE.Vector3();
      positions.set([pos.x, pos.y, pos.z], i * 3);
      this.systemsSizes[i] = starWorldSize(node);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.systemsSizes, 1));
    const mat = createStarPointsMaterial();
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    // Échelle pixels recalculée au rendu : la taille écran suit la caméra réelle.
    points.onBeforeRender = (renderer, _scene, camera) => {
      const size = renderer.getSize(this.tempSize);
      const u = mat.uniforms;
      if (u['uPxPerUnit']) u['uPxPerUnit'].value = pxPerUnitAtDepth1(camera, size.y);
      if (u['uPixelRatio']) u['uPixelRatio'].value = renderer.getPixelRatio();
    };
    this.systemsMesh = points;
    this.root.add(points);
  }

  // ── Tiges d'élévation 3D + balises d'empires / secteur du jour ───────────────

  private rebuildStemsAndBeacons(snapshot: Galaxy3DSnapshot): void {
    this.clearGroup(this.stemsGroup);
    this.clearGroup(this.beaconGroup);
    this.pulseMeshes = [];

    const stemPositions: number[] = [];
    for (const node of snapshot.systems) {
      const pos = this.systemPositions.get(node.systemIndex);
      if (!pos) continue;
      const isImportant = node.ownerEmpireId !== null || node.isDailySector === true;
      if (!isImportant || node.sectorLocked) continue;
      // Tige verticale vers le plan : donne la hauteur, rien de plus.
      stemPositions.push(pos.x, 0, pos.z, pos.x, pos.y, pos.z);

      // Surbrillance forte pour les planètes du joueur (double halo cyan + or) et anneau simple pour guerres.
      if (node.hasPlayerPlanet) {
        const innerHalo = new THREE.Mesh(
          new THREE.RingGeometry(1.15, 1.38, 48),
          new THREE.MeshBasicMaterial({
            color: RELATION_COLORS.player,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
          }),
        );
        innerHalo.rotation.x = -Math.PI / 2;
        innerHalo.position.copy(pos);
        this.beaconGroup.add(innerHalo);
        this.pulseMeshes.push(innerHalo);

        const outerBeacon = new THREE.Mesh(
          new THREE.RingGeometry(1.65, 1.85, 48),
          new THREE.MeshBasicMaterial({
            color: 0xf5b942,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
            depthWrite: false,
          }),
        );
        outerBeacon.rotation.x = -Math.PI / 2;
        outerBeacon.position.copy(pos);
        this.beaconGroup.add(outerBeacon);
        this.pulseMeshes.push(outerBeacon);

        const playerGlow = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.glowTexture,
            color: RELATION_COLORS.player,
            transparent: true,
            opacity: 0.42,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        playerGlow.scale.set(6.5, 6.5, 1);
        playerGlow.position.copy(pos);
        this.beaconGroup.add(playerGlow);
      } else if (node.hasActiveWar) {
        const halo = new THREE.Mesh(
          new THREE.RingGeometry(1.25, 1.36, 40),
          new THREE.MeshBasicMaterial({
            color: RELATION_COLORS.war,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.7,
            depthWrite: false,
          }),
        );
        halo.rotation.x = -Math.PI / 2;
        halo.position.copy(pos);
        this.beaconGroup.add(halo);
        this.pulseMeshes.push(halo);
      }
    }

    if (stemPositions.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(stemPositions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0x4a5b72,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      });
      this.stemsGroup.add(new THREE.LineSegments(geo, mat));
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
          ? RELATION_COLORS.player
          : fleet.relation === 'war' || fleet.relation === 'hostile' || fleet.relation === 'pirate'
            ? RELATION_COLORS.war
            : RELATION_COLORS.ally;

      const lineGeo = new THREE.BufferGeometry().setFromPoints(points);
      const isHostile =
        fleet.relation === 'war' || fleet.relation === 'hostile' || fleet.relation === 'pirate';
      const lineMat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: isHostile ? 0.88 : fleet.relation === 'player' ? 0.72 : 0.55,
      });
      this.fleetGroup.add(new THREE.Line(lineGeo, lineMat));

      const shipGeo = new THREE.ConeGeometry(0.42, 1.35, 6);
      shipGeo.rotateX(Math.PI / 2);
      const shipMat = new THREE.MeshBasicMaterial({ color: colorHex });
      const shipMesh = new THREE.Mesh(shipGeo, shipMat);
      this.fleetGroup.add(shipMesh);

      this.animatedFleets.push({
        fleet,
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
    const colors = this.systemsMesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < this.systemsData.length; i += 1) {
      const node = this.systemsData[i];
      if (!node) continue;
      let hex: number;

      if (node.sectorLocked && !node.isDailySector) {
        hex = node.ownerEmpireId !== null ? 0x4a5568 : 0x2a3342;
      } else if (this.heatmap) {
        hex = heatColorHex(node.publicPower / maxPub);
      } else if (node.isDailySector && node.ownerEmpireId === null) {
        hex = DAILY_HEX;
      } else if (node.ownerEmpireId === null) {
        hex = spectralColorHex(node.systemIndex);
      } else {
        switch (this.filter) {
          case 'military':
            hex = heatColorHex(node.militaryPower / maxMil);
            break;
          case 'economy':
            hex = heatColorHex(node.economyScore / maxEco);
            break;
          case 'activity':
            hex = node.hasActiveWar
              ? RELATION_COLORS.war
              : node.hasDebris
                ? RELATION_COLORS.ally
                : spectralColorHex(node.systemIndex);
            break;
          case 'relations':
          default:
            // Neutres et inconnus gardent leur couleur d'étoile : seules les
            // possessions et les menaces portent une teinte.
            hex =
              node.relation === 'neutral' || node.relation === 'unknown'
                ? spectralColorHex(node.systemIndex)
                : RELATION_COLORS[node.relation];
            break;
        }
      }

      this.systemBaseColors.set(node.systemIndex, hex);
      // Intensité par importance : les systèmes libres restent sous le seuil du bloom.
      const gain = node.ownerEmpireId !== null || node.isDailySector ? 1 : node.sectorLocked ? 0.35 : 0.48;
      this.tempColor.setHex(hex).multiplyScalar(gain);
      colors.setXYZ(i, this.tempColor.r, this.tempColor.g, this.tempColor.b);
    }
    colors.needsUpdate = true;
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
    this.hoverLine = this.removeLine(this.hoverLine);
    if (this.hoveredSystemIndex === this.selectedSystemIndex) return;
    this.hoverLine = this.addHomeLine(this.hoveredSystemIndex, 0.4);
  }

  private updateSelectionLine(): void {
    this.selectionLine = this.removeLine(this.selectionLine);
    this.selectionLine = this.addHomeLine(this.selectedSystemIndex, 0.7);
  }

  /** Arc maison → système, en cyan joueur (route potentielle). */
  private addHomeLine(systemIndex: number | null, opacity: number): THREE.Line | null {
    if (!this.snapshot || systemIndex === null) return null;
    if (systemIndex === this.snapshot.playerHomeSystem) return null;
    const p0 = this.systemPositions.get(this.snapshot.playerHomeSystem);
    const p2 = this.systemPositions.get(systemIndex);
    if (!p0 || !p2) return null;
    const mid = p0.clone().add(p2).multiplyScalar(0.5);
    mid.y += Math.max(4, p0.distanceTo(p2) * 0.16);
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(24));
    const mat = new THREE.LineBasicMaterial({
      color: RELATION_COLORS.player,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    this.root.add(line);
    return line;
  }

  private removeLine(line: THREE.Line | null): null {
    if (line) {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
      this.root.remove(line);
    }
    return null;
  }

  private clearGroup(group: THREE.Group): void {
    disposeObject3D(group);
  }
}
