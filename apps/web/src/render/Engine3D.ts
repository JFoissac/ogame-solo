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
import type { CombatReplayLog } from '@ogame/sim';
import type {
  CombatCameraMode,
  CombatPlaybackState,
  EngineStats,
  Galaxy3DSnapshot,
  GalaxyFilterMode,
  PickEvent,
  ProjectedLabel,
  RenderQuality,
  SceneMode,
  System3DSnapshot,
} from './contracts';
import { disposeObject3D } from './disposal';
import { createNebulaBackdropMaterial } from './shaders';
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

export class Engine3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly backdropMesh: THREE.Mesh;
  private readonly backdropMat: THREE.ShaderMaterial;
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
  private snapshotBaseNowMs = 0;
  private snapshotReceivedWallMs = 0;
  private cameraTween: CameraTween | null = null;
  private pointerDownPos = { x: 0, y: 0 };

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
      opts.onFallback2D?.('Contexte WebGL perdu');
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

    this.initPostProcessing();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    if (opts.canvas.parentElement) {
      this.resizeObserver.observe(opts.canvas.parentElement);
    }
    this.handleResize();

    opts.canvas.addEventListener('pointerdown', this.handlePointerDown);
    opts.canvas.addEventListener('pointerup', this.handlePointerUp);
    opts.canvas.addEventListener('pointermove', this.handlePointerMove);
    opts.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.startLoop();
  }

  private initPostProcessing(): void {
    try {
      const composer = new EffectComposer(this.renderer);
      const renderPass = new RenderPass(this.scene, this.camera);
      // Seuil élevé (0.88) : seuls les cœurs d'étoiles, halos et lasers déclenchent le bloom,
      // jamais le fond spatial ni la poussière de Voie Lactée.
      const bloom = new UnrealBloomPass(new THREE.Vector2(800, 600), 0.32, 0.35, 0.88);
      composer.addPass(renderPass);
      composer.addPass(bloom);
      this.composer = composer;
      this.bloomPass = bloom;
    } catch {
      this.composer = null;
      this.bloomPass = null;
    }
  }

  private applyDpr(): void {
    const maxDpr = this.quality === 'high' ? 2 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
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
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    const now = performance.now();
    if (now - this.lastHoverCheckMs < 55) return;
    this.lastHoverCheckMs = now;
    if (this.mode !== 'galaxy' && this.mode !== 'system') return;

    const rect = this.opts.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    let event: PickEvent = { kind: 'none' };
    if (this.mode === 'galaxy' && this.galaxyScene) {
      event = this.galaxyScene.pick(this.raycaster);
      this.galaxyScene.setHoveredSystem(event.kind === 'system' ? event.systemIndex : null);
    } else if (this.mode === 'system' && this.systemScene) {
      event = this.systemScene.pick(this.raycaster);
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
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return;

    const rect = this.opts.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    let event: PickEvent = { kind: 'none' };
    if (this.mode === 'galaxy' && this.galaxyScene) {
      event = this.galaxyScene.pick(this.raycaster);
      if (event.kind === 'system') {
        this.galaxyScene.setSelectedSystem(event.systemIndex);
        const target = this.galaxyScene.getSystemWorldPosition(event.systemIndex);
        if (target) this.flyTo(target, new THREE.Vector3(0, 18, 24), true);
      }
    } else if (this.mode === 'system' && this.systemScene) {
      event = this.systemScene.pick(this.raycaster);
      if (event.kind === 'planet' || event.kind === 'slot') {
        const target = this.systemScene.getPlanetWorldPosition(event.position);
        if (target) this.flyTo(target, new THREE.Vector3(0, 4.5, 7.5), false);
      }
    } else if (this.mode === 'combat' && this.combatScene) {
      event = this.combatScene.pick(this.raycaster);
    }

    this.onPick?.(event);
  };

  public showGalaxy(snapshot: Galaxy3DSnapshot, filter: GalaxyFilterMode = 'relations'): void {
    const changed = this.mode !== 'galaxy';
    this.switchMode('galaxy');
    if (!this.galaxyScene) {
      this.galaxyScene = new GalaxyScene(this.quality);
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
    this.switchMode('system');
    if (!this.systemScene) {
      this.systemScene = new SystemScene(this.quality);
      this.scene.add(this.systemScene.root);
    }
    this.systemScene.setSnapshot(snapshot);
    this.flyTo(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 46, 70), false);
    this.precompile();
  }

  public showCombat(log: CombatReplayLog): void {
    this.switchMode('combat');
    if (!this.combatScene) {
      this.combatScene = new CombatScene(this.quality);
      this.scene.add(this.combatScene.root);
    }
    this.combatScene.loadLog(log);
    this.flyTo(new THREE.Vector3(0, 0, 0), new THREE.Vector3(28, 15, 28), false);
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
    this.combatScene?.setCameraMode(mode);
    if (this.combatScene) this.onPlaybackUpdate?.(this.combatScene.getPlaybackState());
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
      this.flyTo(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 46, 70), false);
    } else {
      this.flyTo(new THREE.Vector3(0, 0, 0), new THREE.Vector3(28, 15, 28), false);
    }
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
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (now: number): void => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      if (this.pausedByVisibility) return;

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
    this.opts.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.opts.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.galaxyScene?.dispose();
    this.systemScene?.dispose();
    this.combatScene?.dispose();
    disposeObject3D(this.backdropMesh);
    this.composer?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
