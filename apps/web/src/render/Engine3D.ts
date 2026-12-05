/**
 * Moteur WebGL Three.js façon Elite Dangerous pour Héritage Stellaire.
 * - Aucun re-render React à 60 fps.
 * - Post-processing EffectComposer + UnrealBloomPass en qualité haute (désactivé en basse).
 * - Précompilation shaders (compileAsync) + pause automatique visibilitychange.
 * - Transitions caméra fluides avec impulsion FOV « Frame Shift » (respect prefers-reduced-motion).
 * - Nettoyage complet via dispose() : zéro fuite mémoire GPU.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CombatReplayLog } from '@ogame/sim';
import type {
  CombatCameraMode,
  CombatPlaybackState,
  EngineStats,
  Galaxy3DSnapshot,
  GalaxyFilterMode,
  PickEvent,
  ProjectedLabel,
  ScreenTarget,
  RenderQuality,
  SceneMode,
  System3DSnapshot,
} from './contracts';
import { disposeObject3D } from './disposal';
import { sceneMounted, sceneUnmounted } from './activeScenes';
import { createNebulaBackdropMaterial, createStarfield } from './shaders';
import { CombatScene } from './scenes/CombatScene';
import { GalaxyScene } from './scenes/GalaxyScene';
import { SystemScene } from './scenes/SystemScene';

export interface Engine3DOptions {
  readonly canvas: HTMLCanvasElement;
  readonly quality?: RenderQuality;
  readonly reducedMotion?: boolean;
  readonly onPick?: (event: PickEvent) => void;
  readonly onHover?: (event: PickEvent) => void;
  readonly onLabelsUpdate?: (labels: readonly ProjectedLabel[]) => void;
  readonly onPlaybackUpdate?: (state: CombatPlaybackState) => void;
  /** Appelé si le contexte WebGL est perdu : l'écran doit basculer en 2D. */
  readonly onFallback2D?: (reason: string) => void;
}

interface CameraTween {
  readonly startPos: THREE.Vector3;
  readonly endPos: THREE.Vector3;
  readonly startTarget: THREE.Vector3;
  readonly endTarget: THREE.Vector3;
  readonly durationSec: number;
  readonly warpPulse: boolean;
  elapsedSec: number;
}

const BASE_FOV = 50;

/** Bloom par mode : seuls les cœurs d'étoiles et les tirs dépassent le seuil. */
const BLOOM_BY_MODE: Record<SceneMode, { strength: number; radius: number; threshold: number }> = {
  galaxy: { strength: 0.5, radius: 0.42, threshold: 0.8 },
  system: { strength: 0.35, radius: 0.5, threshold: 0.82 },
  combat: { strength: 0.3, radius: 0.35, threshold: 0.86 },
};

/** Vignette légère + grain fin, appliqués en linéaire avant l'OutputPass. */
const FINISH_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.012 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    varying vec2 vUv;
    float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 q = vUv - 0.5;
      float vig = 1.0 - uVignette * smoothstep(0.25, 0.85, dot(q, q) * 2.2);
      float g = (rand(vUv * 913.0 + fract(uTime) * 37.0) - 0.5) * uGrain;
      // Grain proportionnel : les noirs restent noirs.
      c.rgb = c.rgb * vig + g * (0.25 + c.rgb);
      gl_FragColor = c;
    }
  `,
};

/** Rayon minimal d'une cible de clic, en pixels CSS. */
const PICK_RADIUS_PX = 22;
const TOUCH_PICK_RADIUS_PX = 34;

/** Vérifie sans lever d'exception que WebGL2 est disponible sur le navigateur. */
export function isWebGL2Available(canvas?: HTMLCanvasElement): boolean {
  if (typeof window === 'undefined' || typeof WebGL2RenderingContext === 'undefined') {
    return false;
  }
  try {
    const target = canvas ?? document.createElement('canvas');
    const ctx = target.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    return ctx !== null;
  } catch {
    return false;
  }
}

export class Engine3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly backdropMesh: THREE.Mesh;
  private readonly backdropMat: THREE.ShaderMaterial;
  private readonly starfield: THREE.Points;
  private envTexture: THREE.Texture | null = null;
  private finishPass: ShaderPass | null = null;
  private readonly resizeObserver: ResizeObserver;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  private mode: SceneMode = 'galaxy';
  private quality: RenderQuality;
  private reducedMotion: boolean;
  private galaxyScene: GalaxyScene | null = null;
  private systemScene: SystemScene | null = null;
  private combatScene: CombatScene | null = null;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private disposed = false;
  private pausedByVisibility = false;
  private pausedByContextLoss = false;
  private snapshotBaseNowMs = 0;
  private snapshotReceivedWallMs = 0;
  private lastSystemIndex: number | null = null;
  private cameraTween: CameraTween | null = null;
  private pointerDownPos = { x: 0, y: 0 };
  private readonly activePointers = new Set<number>();
  private multiTouchGesture = false;
  private selectedTargetId: string | null = null;

  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private hudEmitAccum = 0;
  private labelsEmitAccum = 0;
  private elapsedSec = 0;
  private lastHoverCheckMs = 0;

  private readonly onPick?: (event: PickEvent) => void;
  private readonly onHover?: (event: PickEvent) => void;
  private readonly onLabelsUpdate?: (labels: readonly ProjectedLabel[]) => void;
  private readonly onPlaybackUpdate?: (state: CombatPlaybackState) => void;

  constructor(private readonly opts: Engine3DOptions) {
    this.quality = opts.quality ?? 'high';
    this.reducedMotion =
      opts.reducedMotion ??
      (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.onPick = opts.onPick;
    this.onHover = opts.onHover;
    this.onLabelsUpdate = opts.onLabelsUpdate;
    this.onPlaybackUpdate = opts.onPlaybackUpdate;
    opts.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.pausedByContextLoss = true;
      opts.onFallback2D?.('Contexte WebGL perdu');
    });
    opts.canvas.addEventListener('webglcontextrestored', () => {
      this.pausedByContextLoss = false;
      this.lastFrameMs = performance.now();
    });

    this.renderer = new THREE.WebGLRenderer({
      canvas: opts.canvas,
      antialias: this.quality === 'high',
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.applyDpr();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, 16 / 9, 0.2, 700);
    this.camera.position.set(0, 52, 64);

    this.controls = new OrbitControls(this.camera, opts.canvas);
    this.controls.enableDamping = !this.reducedMotion;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 190;

    // Skybox procédurale Voie Lactée + étoiles multi-couches
    const skyGeo = new THREE.SphereGeometry(320, 28, 18);
    this.backdropMat = createNebulaBackdropMaterial();
    this.backdropMesh = new THREE.Mesh(skyGeo, this.backdropMat);
    this.scene.add(this.backdropMesh);
    this.starfield = createStarfield(this.quality === 'high' ? 2600 : 1400, 300, this.renderer.getPixelRatio());
    this.scene.add(this.starfield);

    this.initPostProcessing();
    sceneMounted();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    if (opts.canvas.parentElement) {
      this.resizeObserver.observe(opts.canvas.parentElement);
    }
    this.handleResize();

    opts.canvas.addEventListener('pointerdown', this.handlePointerDown);
    opts.canvas.addEventListener('pointerup', this.handlePointerUp);
    opts.canvas.addEventListener('pointercancel', this.handlePointerCancel);
    opts.canvas.addEventListener('pointermove', this.handlePointerMove);
    opts.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.startLoop();
  }

  private initPostProcessing(): void {
    try {
      const composer = new EffectComposer(this.renderer);
      const renderPass = new RenderPass(this.scene, this.camera);
      const b = BLOOM_BY_MODE[this.mode];
      const bloom = new UnrealBloomPass(new THREE.Vector2(800, 600), b.strength, b.radius, b.threshold);
      const finish = new ShaderPass(FINISH_SHADER);
      composer.addPass(renderPass);
      composer.addPass(bloom);
      composer.addPass(finish);
      // Tone mapping ACES + sRGB explicites en fin de chaîne.
      composer.addPass(new OutputPass());
      this.composer = composer;
      this.bloomPass = bloom;
      this.finishPass = finish;
    } catch {
      this.composer = null;
      this.bloomPass = null;
    }
  }

  private applyDpr(): void {
    const maxDpr = this.quality === 'high' ? 2 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    // Appelé avant la création du champ d'étoiles au constructeur.
    const u = (this.starfield as THREE.Points | undefined)?.material as THREE.ShaderMaterial | undefined;
    const ratio = u?.uniforms['uPixelRatio'];
    if (ratio) ratio.value = this.renderer.getPixelRatio();
  }

  private handleResize(): void {
    const parent = this.opts.canvas.parentElement;
    const width = Math.max(1, parent ? parent.clientWidth : this.opts.canvas.clientWidth);
    const height = Math.max(1, parent ? parent.clientHeight : this.opts.canvas.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.composer?.setSize(width, height);
    this.bloomPass?.setSize(width, height);
  }

  private precompile(): void {
    if (typeof this.renderer.compileAsync === 'function') {
      void this.renderer.compileAsync(this.scene, this.camera).catch(() => undefined);
    }
  }

  private readonly handleVisibilityChange = (): void => {
    this.pausedByVisibility = document.hidden;
    if (!document.hidden) {
      this.lastFrameMs = performance.now();
    }
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.activePointers.add(e.pointerId);
    if (this.activePointers.size > 1) {
      this.multiTouchGesture = true;
    }
    if (e.isPrimary) {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    }
  };

  private readonly handlePointerCancel = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size === 0) {
      this.multiTouchGesture = false;
    }
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    const now = performance.now();
    if (now - this.lastHoverCheckMs < 55) return;
    this.lastHoverCheckMs = now;
    if (this.mode !== 'galaxy' && this.mode !== 'system') return;
    if (e.pointerType === 'touch') return;

    const rect = this.opts.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const hit = this.pickScreen(e.clientX - rect.left, e.clientY - rect.top, PICK_RADIUS_PX);
    const event: PickEvent = hit?.event ?? { kind: 'none' };
    if (this.mode === 'galaxy' && this.galaxyScene) {
      this.galaxyScene.setHoveredSystem(event.kind === 'system' ? event.systemIndex : null);
    }
    this.opts.canvas.style.cursor = event.kind === 'none' ? 'grab' : 'pointer';
    this.onHover?.(event);
  };

  private readonly handlePointerLeave = (): void => {
    this.galaxyScene?.setHoveredSystem(null);
    this.opts.canvas.style.cursor = 'grab';
    this.onHover?.({ kind: 'none' });
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    const wasMultiTouch = this.multiTouchGesture;
    if (this.activePointers.size === 0) {
      this.multiTouchGesture = false;
    }
    if (!e.isPrimary || wasMultiTouch) return;

    const isTouch = e.pointerType === 'touch';
    const maxDrag = isTouch ? 14 : 6;
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > maxDrag) return;

    const rect = this.opts.canvas.getBoundingClientRect();
    let event: PickEvent = { kind: 'none' };
    if (this.mode === 'galaxy' || this.mode === 'system') {
      const hit = this.pickScreen(
        e.clientX - rect.left,
        e.clientY - rect.top,
        isTouch ? TOUCH_PICK_RADIUS_PX : PICK_RADIUS_PX,
      );
      event = hit?.event ?? { kind: 'none' };
      if (hit) this.selectedTargetId = hit.id;
    }
    if (this.mode === 'galaxy' && this.galaxyScene) {
      if (event.kind === 'system') {
        this.galaxyScene.setSelectedSystem(event.systemIndex);
        const target = this.galaxyScene.getSystemWorldPosition(event.systemIndex);
        if (target) this.flyTo(target, new THREE.Vector3(0, 18, 24), true);
      }
    } else if (this.mode === 'system' && this.systemScene) {
      if (event.kind === 'planet' || event.kind === 'slot') {
        this.systemScene.setSelectedPosition(event.position);
        const target = this.systemScene.getPlanetWorldPosition(event.position);
        if (target) this.flyTo(target, new THREE.Vector3(0, 4.5, 9), false);
      }
    } else if (this.mode === 'combat' && this.combatScene) {
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      event = this.combatScene.pick(this.raycaster);
      if (event.kind === 'combatGroup') {
        const centroid = this.combatScene.getGroupCentroid(event.groupId);
        if (centroid && this.combatScene.getPlaybackState().cameraMode !== 'cinematic') {
          this.flyTo(centroid, new THREE.Vector3(14, 8, 16), false);
        }
      }
      this.onPlaybackUpdate?.(this.combatScene.getPlaybackState());
    }

    this.onPick?.(event);
  };

  /** Cibles cliquables projetées (pixels CSS du canvas). */
  public getPickTargets(): ScreenTarget[] {
    const w = this.opts.canvas.clientWidth;
    const h = this.opts.canvas.clientHeight;
    if (this.mode === 'galaxy' && this.galaxyScene) return this.galaxyScene.screenTargets(this.camera, w, h);
    if (this.mode === 'system' && this.systemScene) return this.systemScene.screenTargets(this.camera, w, h);
    return [];
  }

  /** Identifiant de la dernière cible sélectionnée au clic (harnais de test). */
  public getSelectedTargetId(): string | null {
    return this.selectedTargetId;
  }

  /**
   * Picking à distance écran : les astres (système, planète, emplacement)
   * restent prioritaires sur les flottes si les zones se superposent.
   */
  private pickScreen(x: number, y: number, minRadiusPx: number): ScreenTarget | null {
    let bestBody: ScreenTarget | null = null;
    let bestBodyD = Infinity;
    let bestFleet: ScreenTarget | null = null;
    let bestFleetD = Infinity;
    for (const t of this.getPickTargets()) {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d > Math.max(minRadiusPx, t.r)) continue;
      if (t.event.kind === 'fleet') {
        if (d < bestFleetD) {
          bestFleet = t;
          bestFleetD = d;
        }
      } else if (d < bestBodyD) {
        bestBody = t;
        bestBodyD = d;
      }
    }
    return bestBody ?? bestFleet;
  }

  public showGalaxy(snapshot: Galaxy3DSnapshot, filter: GalaxyFilterMode = 'relations'): void {
    const changed = this.mode !== 'galaxy';
    this.switchMode('galaxy');
    if (!this.galaxyScene) {
      this.galaxyScene = new GalaxyScene();
      this.scene.add(this.galaxyScene.root);
    }
    this.snapshotBaseNowMs = snapshot.nowMs;
    this.snapshotReceivedWallMs = performance.now();
    this.galaxyScene.setSnapshot(snapshot);
    this.galaxyScene.setFilter(filter);
    if (changed) {
      this.flyTo(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 68, 86), true);
      this.precompile();
    }
  }

  public setGalaxyFilter(filter: GalaxyFilterMode): void {
    this.galaxyScene?.setFilter(filter);
  }

  public setGalaxyHeatmap(enabled: boolean): void {
    this.galaxyScene?.setHeatmap(enabled);
  }

  public setSelectedSystem(systemIndex: number | null): void {
    this.galaxyScene?.setSelectedSystem(systemIndex);
  }

  public focusSystem(systemIndex: number): void {
    if (this.mode !== 'galaxy' || !this.galaxyScene) return;
    this.galaxyScene.setSelectedSystem(systemIndex);
    const target = this.galaxyScene.getSystemWorldPosition(systemIndex);
    if (target) {
      this.flyTo(target, new THREE.Vector3(0, 18, 24), true);
    }
  }

  public showSystem(snapshot: System3DSnapshot): void {
    const changed = this.mode !== 'system' || this.lastSystemIndex !== snapshot.systemIndex;
    this.switchMode('system');
    this.lastSystemIndex = snapshot.systemIndex;
    if (!this.systemScene) {
      this.systemScene = new SystemScene(this.quality);
      this.scene.add(this.systemScene.root);
    }
    this.systemScene.setSnapshot(snapshot);
    if (changed) {
      this.frameSystem();
      this.precompile();
    }
  }

  public focusSystemPosition(position: number): void {
    if (this.mode !== 'system' || !this.systemScene) return;
    this.systemScene.setSelectedPosition(position);
    const target = this.systemScene.getPlanetWorldPosition(position);
    if (target) {
      this.flyTo(target, new THREE.Vector3(0, 4.5, 9), false);
    }
  }

  /** Environnement PBR neutre pour les coques, créé au premier combat seulement. */
  private ensureEnvironment(): void {
    if (this.envTexture) return;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04, 0.1, 100, { size: 128 }).texture;
      pmrem.dispose();
      this.scene.environment = this.envTexture;
      this.scene.environmentIntensity = 0.35;
    } catch {
      this.envTexture = null;
    }
  }

  public showCombat(log: CombatReplayLog): void {
    const changed = this.mode !== 'combat';
    this.switchMode('combat');
    // Différé : la scène s'affiche d'abord, les reflets arrivent ensuite.
    window.setTimeout(() => {
      if (!this.disposed && this.mode === 'combat') this.ensureEnvironment();
    }, 600);
    if (!this.combatScene) {
      this.combatScene = new CombatScene(this.quality);
      this.scene.add(this.combatScene.root);
    }
    if (!changed && this.combatScene.getLoadedCombatId() === log.combatId) {
      return;
    }
    this.combatScene.loadLog(log);
    this.flyTo(new THREE.Vector3(0, -2, 0), new THREE.Vector3(30, 15, 30), false);
    this.onPlaybackUpdate?.(this.combatScene.getPlaybackState());
    this.precompile();
  }

  public setCombatPlaying(playing: boolean): void {
    this.combatScene?.setPlaying(playing);
    if (this.combatScene) this.onPlaybackUpdate?.(this.combatScene.getPlaybackState());
  }

  public setCombatSpeed(speed: 1 | 2 | 4): void {
    this.combatScene?.setSpeed(speed);
    if (this.combatScene) this.onPlaybackUpdate?.(this.combatScene.getPlaybackState());
  }

  public seekCombatRound(round: number): void {
    this.combatScene?.seekRound(round);
    if (this.combatScene) this.onPlaybackUpdate?.(this.combatScene.getPlaybackState());
  }

  public setCombatCameraMode(mode: CombatCameraMode): void {
    if (!this.combatScene) return;
    this.combatScene.setCameraMode(mode);
    if (mode === 'analysis') {
      const selectedId = this.combatScene.getPlaybackState().selectedGroupId;
      const focus = (selectedId ? this.combatScene.getGroupCentroid(selectedId) : null) ?? new THREE.Vector3(0, -2, 0);
      this.flyTo(focus, new THREE.Vector3(36, 17, 4), false);
    } else if (mode === 'tactical') {
      this.flyTo(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 58, 12), false);
    } else {
      this.flyTo(new THREE.Vector3(0, -2, 0), new THREE.Vector3(30, 15, 30), false);
    }
    this.onPlaybackUpdate?.(this.combatScene.getPlaybackState());
  }

  public selectCombatGroup(groupId: string | null): void {
    if (!this.combatScene) return;
    this.combatScene.setSelectedGroup(groupId);
    if (groupId && this.combatScene.getPlaybackState().cameraMode !== 'cinematic') {
      const centroid = this.combatScene.getGroupCentroid(groupId);
      if (centroid) {
        this.flyTo(centroid, new THREE.Vector3(14, 8, 16), false);
      }
    }
    this.onPlaybackUpdate?.(this.combatScene.getPlaybackState());
  }

  public setQuality(quality: RenderQuality): void {
    if (this.quality === quality) return;
    this.quality = quality;
    this.applyDpr();
  }

  public resetCamera(): void {
    if (this.mode === 'galaxy') {
      this.flyTo(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 68, 86), false);
    } else if (this.mode === 'system') {
      this.systemScene?.setSelectedPosition(null);
      this.selectedTargetId = null;
      this.frameSystem();
    } else {
      const cm = this.combatScene?.getPlaybackState().cameraMode ?? 'cinematic';
      if (cm === 'tactical') {
        this.flyTo(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 58, 12), false);
      } else if (cm === 'analysis') {
        this.flyTo(new THREE.Vector3(0, -2, 0), new THREE.Vector3(36, 17, 4), false);
      } else {
        this.flyTo(new THREE.Vector3(0, -2, 0), new THREE.Vector3(30, 15, 30), false);
      }
    }
  }

  /**
   * Cadrage système : élévation 22°, distance telle que l'orbite occupée la
   * plus large tienne dans le champ horizontal (portrait compris), centre
   * légèrement remonté pour dégager la barre d'aide.
   */
  private frameSystem(): void {
    const radius = this.systemScene?.getFramingRadius() ?? 30;
    const elev = THREE.MathUtils.degToRad(22);
    const target = new THREE.Vector3(0, 0, radius * 0.08);
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    // Recule jusqu'à ce que tout l'anneau occupé tienne dans le cadre, avec
    // une marge basse pour la barre d'aide (NDC y > -0.78).
    const probe = this.camera.clone();
    const pt = new THREE.Vector3();
    let dist = radius * 1.1;
    for (; dist < this.controls.maxDistance; dist *= 1.06) {
      probe.position.copy(target).addScaledVector(dir, dist);
      probe.lookAt(target);
      probe.updateMatrixWorld();
      let fits = true;
      for (let i = 0; i < 24 && fits; i += 1) {
        const a = (i / 24) * Math.PI * 2;
        pt.set(Math.cos(a) * radius, 0, Math.sin(a) * radius).project(probe);
        fits = Math.abs(pt.x) < 0.94 && pt.y > -0.78 && pt.y < 0.86;
      }
      if (fits) break;
    }
    this.flyTo(target, dir.multiplyScalar(dist), false);
  }

  private flyTo(target: THREE.Vector3, offset: THREE.Vector3, warpPulse: boolean): void {
    const endPos = target.clone().add(offset);
    if (this.reducedMotion) {
      this.camera.position.copy(endPos);
      this.controls.target.copy(target);
      this.controls.update();
      this.cameraTween = null;
      return;
    }
    this.cameraTween = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget: target.clone(),
      durationSec: warpPulse ? 0.9 : 0.7,
      warpPulse,
      elapsedSec: 0,
    };
  }

  private switchMode(next: SceneMode): void {
    if (this.mode === next) return;
    this.selectedTargetId = null;
    if (this.galaxyScene) {
      this.scene.remove(this.galaxyScene.root);
      this.galaxyScene.dispose();
      this.galaxyScene = null;
    }
    if (this.systemScene) {
      this.scene.remove(this.systemScene.root);
      this.systemScene.dispose();
      this.systemScene = null;
    }
    if (this.combatScene) {
      this.scene.remove(this.combatScene.root);
      this.combatScene.dispose();
      this.combatScene = null;
    }
    this.mode = next;
    const b = BLOOM_BY_MODE[next];
    if (this.bloomPass) {
      this.bloomPass.strength = b.strength;
      this.bloomPass.radius = b.radius;
      this.bloomPass.threshold = b.threshold;
    }
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (now: number): void => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      if (this.pausedByVisibility || this.pausedByContextLoss) return;

      const dtSec = Math.min(0.1, Math.max(0.001, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;

      this.fpsAccum += dtSec;
      this.fpsFrames += 1;
      if (this.fpsAccum >= 0.5) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }

      // Tween caméra easeInOutCubic + impulsion FOV « Frame Shift »
      if (this.cameraTween) {
        this.cameraTween.elapsedSec += dtSec;
        const rawT = Math.min(1, this.cameraTween.elapsedSec / this.cameraTween.durationSec);
        const eased = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
        this.camera.position.lerpVectors(this.cameraTween.startPos, this.cameraTween.endPos, eased);
        this.controls.target.lerpVectors(this.cameraTween.startTarget, this.cameraTween.endTarget, eased);
        if (this.cameraTween.warpPulse) {
          const nextFov = BASE_FOV + Math.sin(rawT * Math.PI) * 11;
          if (Math.abs(this.camera.fov - nextFov) > 0.05) {
            this.camera.fov = nextFov;
            this.camera.updateProjectionMatrix();
          }
        }
        if (rawT >= 1) {
          if (this.camera.fov !== BASE_FOV) {
            this.camera.fov = BASE_FOV;
            this.camera.updateProjectionMatrix();
          }
          this.cameraTween = null;
        }
      }

      this.controls.update();

      const ub = this.backdropMat.uniforms['uTime'];
      if (ub) ub.value = (ub.value as number) + dtSec;
      // Ciel à l'infini : il suit la caméra, aucune parallaxe ni étoile « proche ».
      this.backdropMesh.position.copy(this.camera.position);
      this.starfield.position.copy(this.camera.position);
      const uf = this.finishPass?.uniforms['uTime'];
      if (uf) uf.value = (uf.value as number) + dtSec;

      this.elapsedSec += dtSec;
      if (this.mode === 'galaxy' && this.galaxyScene) {
        const interpNowMs = this.snapshotBaseNowMs + (now - this.snapshotReceivedWallMs);
        this.galaxyScene.update(this.elapsedSec, interpNowMs);
      } else if (this.mode === 'system' && this.systemScene) {
        this.systemScene.update(dtSec);
      } else if (this.mode === 'combat' && this.combatScene) {
        this.combatScene.update(dtSec, this.camera, this.reducedMotion);
        this.hudEmitAccum += dtSec;
        if (this.hudEmitAccum >= 0.1) {
          this.hudEmitAccum = 0;
          this.onPlaybackUpdate?.(this.combatScene.getPlaybackState());
        }
      }

      if (this.onLabelsUpdate && (this.mode === 'galaxy' || this.mode === 'system')) {
        this.labelsEmitAccum += dtSec;
        if (this.labelsEmitAccum >= 0.06) {
          this.labelsEmitAccum = 0;
          const w = this.opts.canvas.clientWidth;
          const h = this.opts.canvas.clientHeight;
          const projected =
            this.mode === 'galaxy' && this.galaxyScene
              ? this.galaxyScene.computeProjectedLabels(this.camera, w, h)
              : this.mode === 'system' && this.systemScene
                ? this.systemScene.computeProjectedLabels(this.camera, w, h)
                : [];
          this.onLabelsUpdate(projected);
        }
      }

      // Compteurs cumulés sur la frame : le dernier passage du composer est un
      // simple quad et masquerait les draw calls réels des scènes.
      this.renderer.info.reset();
      if (this.quality === 'high' && this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public getStats(): EngineStats {
    return {
      fps: this.currentFps,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    };
  }

  /** Scène réellement montée (utile aux harnais, sans exposer d'API de jeu). */
  public getMode(): SceneMode {
    return this.mode;
  }

  /** État de lecture du combat, null hors mode combat. */
  public getCombatState(): CombatPlaybackState | null {
    return this.combatScene?.getPlaybackState() ?? null;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.opts.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.opts.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.opts.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    this.opts.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.opts.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.galaxyScene?.dispose();
    this.systemScene?.dispose();
    this.combatScene?.dispose();
    disposeObject3D(this.backdropMesh);
    disposeObject3D(this.starfield);
    this.envTexture?.dispose();
    sceneUnmounted();
    this.composer?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
