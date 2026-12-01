import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { plural } from '../format.ts';
import { DEFENSE_IDS, SHIP_IDS } from '@ogame/data';
import { type Fleet, type Planet, type World } from '@ogame/sim';
import {
  empireColor,
  fleetView,
  fleetVisible,
  galaxySystems,
  heatmapCaption,
  knownDefenseCount,
  maxSystemPower,
  planetKnowledge,
  planetPosition,
  powerLabel,
  relationLinks,
  systemCenter,
  systemCount,
  systemHeatmap,
  type FleetFilterOptions,
  type Vec3,
} from './model.ts';

/**
 * Carte 3D (phase 7, GN-09). Couche de présentation uniquement :
 * - lecture seule de `world`, aucune commande, aucune mutation ;
 * - le hash de simulation ne dépend pas de ce composant ;
 * - three.js est chargé dans un chunk séparé (`GalaxyMap3D`) lui-même importé
 *   en `lazy` par l'écran Galaxie, donc absent de la base JS.
 *
 * Le brouillard joueur passe par `planetKnowledge` : une planète étrangère
 * jamais sondée n'affiche ni flotte, ni défense, ni ressource.
 */

type ViewMode = 'galaxy' | 'system';
type Quality = 'auto' | 'high' | 'low';

export interface Map3DInfo {
  fps: number;
  calls: number;
  sceneCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  quality: 'high' | 'low';
  mode: ViewMode;
  system: number | null;
  planets: number;
  fleets: number;
  /** Temps de jeu interpolé affiché par la carte (ms). */
  gameMs: number;
  /** Ratio de rendu effectif (0,5 en basse qualité). */
  pixelRatio: number;
}

export interface GalaxyMap3DProps {
  world: World;
  playerEmpireId: number;
  timeScale?: number;
  onFallback: () => void;
  onTargetPlanet: (planetId: number) => void;
  onRefresh: () => void;
}

const TMP = new THREE.Object3D();
const TMP_COLOR = new THREE.Color();

function vec(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z);
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) {
    for (const item of material) disposeMaterial(item);
    return;
  }
  const map = (material as THREE.MeshStandardMaterial).map;
  if (map !== undefined && map !== null) map.dispose();
  material.dispose();
}

export function disposeObject(root: THREE.Object3D): void {
  root.traverse((object: THREE.Object3D) => {
    const mesh = object as THREE.Mesh;
    // Les buffers `instanceMatrix` / `instanceColor` d'un InstancedMesh ne
    // sont pas libérés par `geometry.dispose()` : sans `dispose()`, ils
    // restent sur le contexte WebGL à chaque reconstruction de scène.
    const instanced = object as THREE.InstancedMesh;
    if (instanced.isInstancedMesh === true) instanced.dispose();
    if (mesh.geometry !== undefined) mesh.geometry.dispose();
    if (mesh.material !== undefined) disposeMaterial(mesh.material);
  });
}

function seeded(seed: number): () => number {
  let state = (seed | 0) || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < 640;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem('hs-reduced-motion') === '1') return true;
  } catch {
    /* stockage indisponible */
  }
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function findPlanet(world: World, id: number | null): Planet | undefined {
  if (id === null) return undefined;
  return world.planets.find((planet) => planet.id === id);
}

/** Une flotte est visible si elle appartient au joueur ou le cible. */
function fleetIsVisibleToPlayer(world: World, playerId: number, fleet: Fleet): boolean {
  if (fleet.ownerId === playerId) return true;
  const target = findPlanet(world, fleet.targetPlanetId);
  if (target !== undefined && target.ownerId === playerId) return true;
  const origin = findPlanet(world, fleet.originPlanetId);
  return origin !== undefined && origin.ownerId === playerId;
}

interface Dynamic {
  fleets: THREE.InstancedMesh | null;
  trails: THREE.LineSegments | null;
  fleetIds: number[];
  trailCapacity: number;
  trailPositions: Float32Array | null;
}

export function GalaxyMap3D({
  world,
  playerEmpireId,
  timeScale = 1,
  onFallback,
  onTargetPlanet,
  onRefresh,
}: GalaxyMap3DProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const hudRef = useRef<HTMLSpanElement | null>(null);
  const liveRef = useRef<HTMLParagraphElement | null>(null);

  const [mode, setMode] = useState<ViewMode>('galaxy');
  const [system, setSystem] = useState<number | null>(() => {
    const own = world.planets.find((planet) => planet.ownerId === playerEmpireId && !planet.isMoon);
    return own?.coord.system ?? 1;
  });
  const [selectedPlanetId, setSelectedPlanetId] = useState<number | null>(null);
  const [filters, setFilters] = useState<FleetFilterOptions>({
    military: true,
    economic: false,
    relations: true,
    activity: true,
  });
  const [heatmap, setHeatmap] = useState(true);
  const [quality, setQuality] = useState<Quality>('auto');
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHud, setShowHud] = useState(false);

  const reducedMotion = useMemo(prefersReducedMotion, []);
  const effectiveQuality: 'high' | 'low' =
    quality === 'high' ? 'high' : quality === 'low' ? 'low' : isMobileViewport() || reducedMotion ? 'low' : 'high';

  const worldRef = useRef(world);
  const playerEmpireIdRef = useRef(playerEmpireId);
  playerEmpireIdRef.current = playerEmpireId;
  const clockRef = useRef({ serverNow: world.nowMs, at: performance.now(), scale: timeScale });
  const stateRef = useRef({ mode, system, filters, paused, heatmap, effectiveQuality, reducedMotion });
  const pausedAtRef = useRef<number | null>(null);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rootRef = useRef<THREE.Group | null>(null);
  const dynamicRef = useRef<Dynamic>({ fleets: null, trails: null, fleetIds: [], trailCapacity: 0, trailPositions: null });
  const pickablesRef = useRef<{ object: THREE.Object3D; kind: 'system' | 'planet'; ids: number[] }[]>([]);
  const rtRef = useRef<THREE.WebGLRenderTarget | null>(null);
  const postRef = useRef<{ scene: THREE.Scene; camera: THREE.Camera; material: THREE.ShaderMaterial } | null>(null);
  const resizeRef = useRef<(() => void) | null>(null);
  const fancyRef = useRef(false);
  const statsRef = useRef({
    frames: 0,
    since: performance.now(),
    fps: 0,
    calls: 0,
    sceneCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
  });
  const rafRef = useRef(0);
  const visibleRef = useRef(true);

  worldRef.current = world;
  stateRef.current = { mode, system, filters, paused, heatmap, effectiveQuality, reducedMotion };
  // En mode local, le monde est avancé en place : `world.nowMs` change à chaque
  // tick mais la référence reste la même. L'horloge doit donc être rebasée sur
  // le temps serveur, pas sur l'identité de l'objet.
  const worldNowMs = world.nowMs;
  useEffect(() => {
    clockRef.current = { serverNow: worldNowMs, at: performance.now(), scale: timeScale };
  }, [worldNowMs, timeScale]);

  useEffect(() => {
    const onVisibility = (): void => {
      visibleRef.current = document.visibilityState === 'visible';
      if (visibleRef.current) {
        onRefresh();
        clockRef.current = {
          serverNow: worldRef.current.nowMs,
          at: performance.now(),
          scale: timeScale,
        };
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [onRefresh, timeScale]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (mode === 'system') {
          event.preventDefault();
          setMode('galaxy');
          setSelectedPlanetId(null);
        }
        return;
      }
      if (event.key === ' ' || event.code === 'Space') {
        const target = event.target;
        if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName)) return;
        event.preventDefault();
        togglePause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const togglePause = useCallback(() => {
    setPaused((value) => {
      pausedAtRef.current = value ? null : currentGameMs();
      return !value;
    });
  }, []);

  function currentGameMs(): number {
    if (pausedAtRef.current !== null) return pausedAtRef.current;
    const clock = clockRef.current;
    const elapsed = Math.min(Math.max(0, performance.now() - clock.at), 2_000);
    return clock.serverNow + elapsed * clock.scale;
  }

  // --- Initialisation du renderer (une fois) -------------------------------
  useEffect(() => {
    const host = canvasHostRef.current;
    if (host === null) return;
    let canvas: HTMLCanvasElement;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
      canvas = renderer.domElement;
    } catch (caught) {
      queueMicrotask(() => setError(caught instanceof Error ? caught.message : 'WebGL indisponible'));
      return;
    }
    renderer.setClearColor(0x04070f, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.info.autoReset = false;
    host.appendChild(canvas);
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';

    // Une perte de contexte GPU (reset pilote, contexte récupéré par le
    // navigateur) laisse sinon un canvas figé sans explication. On arrête la
    // boucle et on propose le repli 2D, déjà complet.
    const onContextLost = (event: Event): void => {
      event.preventDefault();
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      queueMicrotask(() => setError('contexte WebGL perdu'));
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x04070f);
    scene.fog = new THREE.FogExp2(0x04070f, 0.0016);
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 4_000);
    camera.position.set(0, 420, 470);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 25;
    controls.maxDistance = 900;
    controls.maxPolarAngle = Math.PI * 0.92;
    controls.target.set(0, 0, 0);

    rendererRef.current = renderer;
    cameraRef.current = camera;
    sceneRef.current = scene;
    controlsRef.current = controls;

    const onResize = (): void => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      // Basse qualité : rendu sous-échantillonné (0,5×) pour tenir 60 fps sur
      // un GPU faible ou un rendu logiciel ; l'affichage CSS reste net.
      const ratio =
        stateRef.current.effectiveQuality === 'high'
          ? Math.min(window.devicePixelRatio || 1, 2)
          : 0.5;
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      const rt = rtRef.current;
      if (rt !== null) {
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        rt.setSize(size.x, size.y);
      }
    };
    onResize();
    resizeRef.current = onResize;
    const observer = new ResizeObserver(onResize);
    observer.observe(host);
    window.addEventListener('resize', onResize);

    // Picking simple : un clic sans glissement sélectionne un système/planète.
    let down: { x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent): void => {
      down = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent): void => {
      if (down === null) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (moved > 6) return;
      const rect = canvas.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, camera);
      for (const pickable of pickablesRef.current) {
        if (!pickable.object.visible) continue;
        const hits = raycaster.intersectObject(pickable.object, false);
        const hit = hits[0];
        if (hit === undefined || hit.instanceId === undefined) continue;
        const id = pickable.ids[hit.instanceId];
        if (id === undefined) continue;
        if (pickable.kind === 'system') {
          setSystem(id);
          setMode('system');
          setSelectedPlanetId(null);
          if (liveRef.current !== null) liveRef.current.textContent = `Système ${id} ouvert.`;
        } else {
          setSelectedPlanetId(id);
          const planet = worldRef.current.planets.find((item) => item.id === id);
          if (liveRef.current !== null && planet !== undefined) {
            liveRef.current.textContent = `Planète ${planet.name} sélectionnée.`;
          }
        }
        return;
      }
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    const stats = statsRef.current;
    let lastHud = 0;
    const animate = (): void => {
      rafRef.current = requestAnimationFrame(animate);
      if (!visibleRef.current) return;
      const now = performance.now();
      stats.frames += 1;
      if (now - stats.since >= 500) {
        stats.fps = Math.round((stats.frames * 1000) / (now - stats.since));
        stats.frames = 0;
        stats.since = now;
        if (hudRef.current !== null && now - lastHud > 500) {
          lastHud = now;
          hudRef.current.textContent = `${stats.fps} fps · ${stats.calls} draw calls · ${stats.geometries ?? 0} géom.`;
        }
      }
      updateFleets(now);
      controls.autoRotate =
        stateRef.current.effectiveQuality === 'high' &&
        !stateRef.current.reducedMotion &&
        !stateRef.current.paused &&
        stateRef.current.mode === 'galaxy';
      controls.autoRotateSpeed = 0.18;
      controls.update();

      renderer.info.reset();
      const rt = rtRef.current;
      const post = postRef.current;
      if (fancyRef.current && rt !== null && post !== null) {
        renderer.setRenderTarget(rt);
        renderer.render(scene, camera);
        stats.sceneCalls = renderer.info.render.calls;
        renderer.setRenderTarget(null);
        const uniform = post.material.uniforms['tDiffuse'];
        if (uniform !== undefined) uniform.value = rt.texture;
        renderer.render(post.scene, post.camera);
      } else {
        renderer.render(scene, camera);
        stats.sceneCalls = renderer.info.render.calls;
      }
      stats.calls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
      const memory = renderer.info.memory;
      stats.geometries = memory.geometries;
      stats.textures = memory.textures;
    };
    rafRef.current = requestAnimationFrame(animate);

    (window as unknown as { __map3d?: unknown }).__map3d = {
      info: (): Map3DInfo => ({
        fps: stats.fps,
        calls: stats.calls,
        sceneCalls: stats.sceneCalls,
        triangles: stats.triangles,
        geometries: stats.geometries ?? 0,
        textures: stats.textures ?? 0,
        quality: stateRef.current.effectiveQuality,
        mode: stateRef.current.mode,
        system: stateRef.current.system,
        planets: worldRef.current.planets.length,
        fleets: worldRef.current.fleets.length,
        gameMs: currentGameMs(),
        pixelRatio: renderer.getPixelRatio(),
      }),
      setMode: (next: ViewMode) => setMode(next),
      setSystem: (next: number) => {
        setSystem(next);
        setMode('system');
      },
      setPaused: (value: boolean) => {
        pausedAtRef.current = value ? currentGameMs() : null;
        setPaused(value);
      },
      setQuality: (value: 'high' | 'low') => setQuality(value),
    };

    return () => {
      cancelAnimationFrame(rafRef.current);
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      const root = rootRef.current;
      if (root !== null) disposeObject(root);
      rtRef.current?.dispose();
      rtRef.current = null;
      if (postRef.current !== null) {
        postRef.current.material.dispose();
        postRef.current.scene.traverse((object: THREE.Object3D) => {
          const mesh = object as THREE.Mesh;
          if (mesh.geometry !== undefined) mesh.geometry.dispose();
        });
        postRef.current = null;
      }
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      delete (window as unknown as { __map3d?: unknown }).__map3d;
      rendererRef.current = null;
      cameraRef.current = null;
      sceneRef.current = null;
      controlsRef.current = null;
      rootRef.current = null;
      resizeRef.current = null;
    };
    // `updateFleets` ne lit que des refs stables ; l'effet de setup n'est
    // volontairement créé qu'une fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Un changement de qualité doit aussi changer le ratio de rendu (0,5 en
  // basse qualité), pas seulement la scène et le post-processing.
  useEffect(() => {
    resizeRef.current?.();
  }, [effectiveQuality]);

  // Premier affichage : la taille du conteneur peut être 0 au montage (grille
  // ou onglet en cours de layout). On force un redimensionnement après la
  // première frame pour éviter un canvas noir jusqu'au prochain resize.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      resizeRef.current?.();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // --- Reconstruction de la scène quand la structure change ----------------
  const planetSig = world.planets
      .map((planet) => `${planet.id}:${planet.ownerId}:${planet.coord.system}:${planet.coord.position}:${planet.isMoon ? 1 : 0}`)
      .join(',');
    const empireSig = world.empires
      .map((empire) => `${empire.id}:${Math.round(empire.lastPower / 1_000)}`)
      .join(',');
    const fleetSig = world.fleets
      .map((fleet) => `${fleet.id}:${fleet.ownerId}:${fleet.status}:${fleet.originPlanetId}:${fleet.targetPlanetId}:${fleet.targetCoord.system}`)
      .join(',');
  // Les marqueurs de défense dépendent de la vision directe (planète du joueur)
  // ou de la dernière sonde : ce signal les reconstruit quand l'une ou l'autre
  // change, sans lire les défenses vivantes d'une planète étrangère.
  const defenseSig = world.planets
    .map((planet) => knownDefenseCount(world, playerEmpireId, planet))
    .join(',');
  const playerEmpire = world.empires[playerEmpireId];
  const relationSig =
    playerEmpire === undefined
      ? ''
      : Object.entries(playerEmpire.relations)
          .map(([id, relation]) => `${id}:${relation.state}`)
          .join(',');
  const signature = [
    mode,
    system,
    effectiveQuality,
    heatmap ? 1 : 0,
    JSON.stringify(filters),
    playerEmpireId,
    world.seed,
    planetSig,
    empireSig,
    fleetSig,
    defenseSig,
    relationSig,
  ].join('|');

  useEffect(() => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (renderer === null || scene === null || camera === null || controls === null) return;

    const old = rootRef.current;
    if (old !== null) {
      scene.remove(old);
      disposeObject(old);
    }
    const root = new THREE.Group();
    rootRef.current = root;
    scene.add(root);
    const dynamic: Dynamic = {
      fleets: null,
      trails: null,
      fleetIds: [],
      trailCapacity: 0,
      trailPositions: null,
    };
    dynamicRef.current = dynamic;
    pickablesRef.current = [];

    const currentWorld = worldRef.current;
    const high = effectiveQuality === 'high';
    addLights(root, high);
    addStars(root, currentWorld.seed, high);

    if (mode === 'galaxy') {
      buildGalaxy(root, currentWorld, playerEmpireId, {
        heatmap,
        filters,
        high,
        dynamic,
        pickables: pickablesRef.current,
      });
      camera.position.set(0, 420, 470);
      controls.target.set(0, 0, 0);
      controls.maxDistance = 900;
    } else {
      const selected = system ?? 1;
      buildSystem(root, currentWorld, selected, playerEmpireId, {
        high,
        heatmap,
        filters,
        dynamic,
        pickables: pickablesRef.current,
      });
      const center = vec(systemCenter(selected));
      controls.target.copy(center);
      camera.position.set(center.x, center.y + 62, center.z + 88);
      controls.maxDistance = 320;
    }
    controls.update();

    // Post-processing : rendu dans une cible puis vignette + aberration
    // chromatique légère. Désactivé en basse qualité pour tenir le budget.
    fancyRef.current = high;
    if (high && postRef.current === null) {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        type: THREE.UnsignedByteType,
      });
      rtRef.current = rt;
      const postScene = new THREE.Scene();
      const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const material = new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: rt.texture } },
        vertexShader:
          'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `
          uniform sampler2D tDiffuse;
          varying vec2 vUv;
          void main() {
            vec2 uv = vUv;
            vec2 d = uv - 0.5;
            float vignette = smoothstep(0.92, 0.32, length(d));
            float ca = 0.0014;
            vec3 c;
            c.r = texture2D(tDiffuse, uv + vec2(ca, 0.0)).r;
            c.g = texture2D(tDiffuse, uv).g;
            c.b = texture2D(tDiffuse, uv - vec2(ca, 0.0)).b;
            c *= vignette;
            c += c * 0.08;
            gl_FragColor = vec4(c, 1.0);
          }
        `,
        depthTest: false,
        depthWrite: false,
      });
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      postScene.add(quad);
      postRef.current = { scene: postScene, camera: postCamera, material };
    }
    if (!high) {
      rtRef.current?.dispose();
      rtRef.current = null;
      if (postRef.current !== null) {
        postRef.current.material.dispose();
        postRef.current.scene.traverse((object: THREE.Object3D) => {
          const mesh = object as THREE.Mesh;
          if (mesh.geometry !== undefined) mesh.geometry.dispose();
        });
        postRef.current = null;
      }
    }
  }, [signature, effectiveQuality, mode, system, heatmap, filters, playerEmpireId]);

  // --- Mise à jour des flottes à chaque image ------------------------------
  function updateFleets(now: number): void {
    const dynamic = dynamicRef.current;
    const fleets = dynamic.fleets;
    if (fleets === null) return;
    const currentWorld = worldRef.current;
    const state = stateRef.current;
    const gameMs = currentGameMs();
    const visible: { fleet: Fleet; view: ReturnType<typeof fleetView> }[] = [];
    for (const fleet of currentWorld.fleets) {
      if (!fleetIsVisibleToPlayer(currentWorld, playerEmpireIdRef.current, fleet)) continue;
      if (!fleetVisible(fleet, state.filters)) continue;
      if (state.mode === 'system') {
        const view = fleetView(currentWorld, fleet, gameMs);
        if (view.originSystem !== state.system && view.targetSystem !== state.system) continue;
        visible.push({ fleet, view });
      } else {
        visible.push({ fleet, view: fleetView(currentWorld, fleet, gameMs) });
      }
    }
    fleets.count = visible.length;
    for (let index = 0; index < visible.length; index += 1) {
      const entry = visible[index];
      if (entry === undefined) continue;
      const position = entry.view.position;
      const size = entry.fleet.mission === 'attack' ? 2.4 : 1.8;
      TMP.position.set(position.x, position.y, position.z);
      TMP.scale.setScalar(size);
      TMP.updateMatrix();
      fleets.setMatrixAt(index, TMP.matrix);
      TMP_COLOR.set(empireColor(entry.fleet.ownerId));
      fleets.setColorAt(index, TMP_COLOR);
    }
    fleets.instanceMatrix.needsUpdate = true;
    if (fleets.instanceColor !== null) fleets.instanceColor.needsUpdate = true;

    const trails = dynamic.trails;
    const positions = dynamic.trailPositions;
    if (trails !== null && positions !== null) {
      const segments = state.effectiveQuality === 'high' ? 8 : 3;
      let cursor = 0;
      const max = dynamic.trailCapacity;
      for (const entry of visible) {
        const view = entry.view;
        if (view.phase === 'stationed') continue;
        const from = view.from;
        const to = view.to;
        for (let step = 0; step < segments; step += 1) {
          if (cursor + 1 >= max) break;
          const t0 = Math.max(0, view.progress - 0.22) + ((view.progress - Math.max(0, view.progress - 0.22)) * step) / segments;
          const t1 = Math.max(0, view.progress - 0.22) + ((view.progress - Math.max(0, view.progress - 0.22)) * (step + 1)) / segments;
          const p0 = bezierPoint(from, to, t0);
          const p1 = bezierPoint(from, to, t1);
          positions[cursor * 6] = p0.x;
          positions[cursor * 6 + 1] = p0.y;
          positions[cursor * 6 + 2] = p0.z;
          positions[cursor * 6 + 3] = p1.x;
          positions[cursor * 6 + 4] = p1.y;
          positions[cursor * 6 + 5] = p1.z;
          cursor += 1;
        }
      }
      trails.geometry.setDrawRange(0, cursor * 2);
      const attribute = trails.geometry.getAttribute('position') as THREE.BufferAttribute;
      attribute.needsUpdate = true;
      trails.visible = cursor > 0;
    }
    void now;
  }

  const selectedPlanet =
    selectedPlanetId === null
      ? undefined
      : world.planets.find((planet) => planet.id === selectedPlanetId);
  const knowledge =
    selectedPlanet === undefined
      ? null
      : planetKnowledge(world, playerEmpireId, selectedPlanet, world.nowMs);
  const systemPlanets =
    mode === 'system' && system !== null
      ? world.planets
          .filter((planet) => planet.coord.system === system)
          .sort((a, b) => a.coord.position - b.coord.position || Number(a.isMoon) - Number(b.isMoon))
      : [];
  const systemFleets =
    mode === 'system' && system !== null
      ? world.fleets
          .filter((fleet) => fleetIsVisibleToPlayer(world, playerEmpireId, fleet))
          .map((fleet) => ({ fleet, view: fleetView(world, fleet, currentGameMs()) }))
          .filter((entry) => entry.view.originSystem === system || entry.view.targetSystem === system)
          .sort((a, b) => (a.view.etaMs ?? 0) - (b.view.etaMs ?? 0))
      : [];
  const inhabitedSystems = galaxySystems(world).filter((node) => node.inhabited);
  const heatmapData = systemHeatmap(world);
  const maxPower = maxSystemPower(world);

  const openSystem = (next: number): void => {
    setSystem(next);
    setMode('system');
    setSelectedPlanetId(null);
  };

  if (error !== null) {
    return (
      <div className="map3d map3d--fallback">
        <p className="warn" role="alert">
          La carte 3D n’est pas disponible ({error}). La liste 2D reste complète.
        </p>
        <button type="button" className="btn btn--primary" onClick={onFallback}>
          Revenir à la vue 2D
        </button>
      </div>
    );
  }

  return (
    <div className="map3d" ref={containerRef}>
      {/* Region canvas focusable pour les raccourcis Échap/Espace (role application). */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className="map3d__stage" role="application" tabIndex={0} aria-label="Carte 3D interactive, navigation clavier Échap et Espace">
        <div className="map3d__canvas" ref={canvasHostRef} />
        <div className="map3d__toolbar">
          <div className="chips">
            <button
              type="button"
              className={`btn ${mode === 'galaxy' ? 'btn--primary' : ''}`}
              onClick={() => {
                setMode('galaxy');
                setSelectedPlanetId(null);
              }}
            >
              Galaxie
            </button>
            <button
              type="button"
              className={`btn ${mode === 'system' ? 'btn--primary' : ''}`}
              onClick={() => system !== null && openSystem(system)}
              disabled={system === null}
            >
              Système {system ?? '—'}
            </button>
            <button type="button" className="btn" onClick={togglePause} aria-pressed={paused}>
              {paused ? 'Reprendre' : 'Pause'}
            </button>
            <label className="map3d__quality">
              <input
                type="checkbox"
                checked={effectiveQuality === 'high'}
                onChange={(event) => setQuality(event.target.checked ? 'high' : 'low')}
              />
              Haute qualité
            </label>
            <button
              type="button"
              className="btn btn--ghost"
              aria-pressed={showHud}
              onClick={() => setShowHud((value) => !value)}
            >
              Performances
            </button>
          </div>
          <span
            className={`map3d__hud${showHud ? '' : ' map3d__hud--hidden'}`}
            ref={hudRef}
            aria-label="Performances de la carte"
          >
            mesure…
          </span>
        </div>
        {mode === 'galaxy' ? (
          <div className="map3d__filters" aria-label="Filtres de la carte">
            {(
              [
                ['military', 'Militaire'],
                ['economic', 'Économique'],
                ['relations', 'Relations'],
                ['activity', 'Activité'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="chip-toggle">
                <input
                  type="checkbox"
                  checked={filters[key]}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, [key]: event.target.checked }))
                  }
                />
                {label}
              </label>
            ))}
            <label className="chip-toggle">
              <input
                type="checkbox"
                checked={heatmap}
                onChange={(event) => setHeatmap(event.target.checked)}
              />
              Heatmap
            </label>
          </div>
        ) : null}
        <p className="sr-only" aria-live="polite" ref={liveRef} />
        <p className="map3d__hint small muted">
          Glisser pour tourner · molette pour zoomer · clic sur un système ou une planète · Échap
          retour · Espace pause.
        </p>
      </div>

      <aside className="map3d__panel" aria-label="Panneau de la carte">
        {mode === 'galaxy' ? (
          <div>
            <h2>Galaxie 1 · {inhabitedSystems.length} systèmes habités</h2>
            <p className="small muted">
              {systemCount()} systèmes au modèle, {world.planets.length} planètes réelles. La
              carte n’invente aucun système.
            </p>
            <h3>Heatmap</h3>
            {heatmapData.available ? (
              <>
                <p className="small">{heatmapCaption(maxPower)}</p>
                <ul className="map3d__legend">
                  {world.empires.map((empire) => (
                    <li key={empire.id}>
                      <span className="map3d__swatch" style={{ background: empireColor(empire.id) }} />
                      {empire.name} · {powerLabel(empire.lastPower)}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="small muted">{heatmapData.reason ?? 'Données indisponibles.'}</p>
            )}
            <h3>Systèmes habités</h3>
            <ul className="map3d__list">
              {inhabitedSystems.map((node) => (
                <li key={node.system}>
                  <button
                    type="button"
                    className="btn btn--ghost map3d__system"
                    onClick={() => openSystem(node.system)}
                  >
                    <span>
                      Système {node.system} · {plural(node.planets.length, 'planète')}
                    </span>
                    <span className="small muted">
                      {node.control
                        .map((entry) => world.empires[entry.ownerId]?.name ?? `empire ${entry.ownerId}`)
                        .join(', ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div>
            <div className="chips">
              <button type="button" className="btn" onClick={() => setMode('galaxy')}>
                ← Galaxie
              </button>
            </div>
            <h2>Système {system}</h2>
            <p className="small muted">
              {systemPlanets.length} corps (planètes et lunes) dans le modèle. Cliquez sur une
              planète pour ses données.
            </p>
            <ul className="map3d__list">
              {systemPlanets.map((planet) => {
                const owner = world.empires[planet.ownerId];
                return (
                  <li key={planet.id}>
                    <button
                      type="button"
                      className={`btn btn--ghost map3d__planet ${selectedPlanetId === planet.id ? 'is-selected' : ''}`}
                      onClick={() => setSelectedPlanetId(planet.id)}
                      aria-pressed={selectedPlanetId === planet.id}
                    >
                      <span className="map3d__swatch" style={{ background: empireColor(planet.ownerId) }} />
                      <span>
                        {planet.coord.galaxy}:{planet.coord.system}:{planet.coord.position}
                        {planet.isMoon ? ' (lune)' : ''} · {planet.name}
                      </span>
                      <span className="small muted">{owner?.name ?? 'inconnu'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {knowledge === null ? (
              <p className="small muted">Sélectionnez une planète dans la liste ou sur la carte.</p>
            ) : (
              <section className="map3d__detail" aria-label={`Détail de ${knowledge.planet.name}`}>
                <h3>{knowledge.planet.name}</h3>
                <dl className="kv">
                  <dt>Coordonnée</dt>
                  <dd className="mono">
                    {knowledge.planet.coord.galaxy}:{knowledge.planet.coord.system}:
                    {knowledge.planet.coord.position}
                  </dd>
                  <dt>Propriétaire</dt>
                  <dd>{knowledge.owner?.name ?? 'inconnu'}</dd>
                  <dt>Température</dt>
                  <dd>{knowledge.planet.maxTemp} °C</dd>
                  <dt>Vision</dt>
                  <dd>{knowledge.label}</dd>
                </dl>
                {knowledge.kind === 'unknown' ? (
                  <p className="small muted">
                    Jamais observée : aucune flotte, défense ni ressource n’est affichée. Envoyez
                    une sonde depuis Flotte.
                  </p>
                ) : (
                  <>
                    {knowledge.ageMs !== undefined ? (
                      <p className="small muted">
                        Observée il y a {Math.max(0, Math.round(knowledge.ageMs / 1000))} s de jeu.
                      </p>
                    ) : null}
                    <p className="small">
                      {plural(totalShipsOf(knowledge.ships ?? {}), 'vaisseau', 'vaisseaux')} ·{' '}
                      {plural(totalDefensesOf(knowledge.defenses ?? {}), 'défense', 'défenses')}
                    </p>
                    <p className="small">
                      Ressources observées :{' '}
                      {Math.round(((knowledge.resources?.metal ?? 0) / 1_000)).toLocaleString('fr-FR')} M ·{' '}
                      {Math.round(((knowledge.resources?.crystal ?? 0) / 1_000)).toLocaleString('fr-FR')} C ·{' '}
                      {Math.round(((knowledge.resources?.deuterium ?? 0) / 1_000)).toLocaleString('fr-FR')} D
                    </p>
                  </>
                )}
                {knowledge.planet.ownerId !== playerEmpireId ? (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => onTargetPlanet(knowledge.planet.id)}
                  >
                    Cibler dans Flotte
                  </button>
                ) : null}
              </section>
            )}

            <h3>Flottes du système</h3>
            {systemFleets.length === 0 ? (
              <p className="small muted">
                Aucune flotte du joueur ni menace entrante dans ce système.
              </p>
            ) : (
              <ul className="map3d__fleets">
                {systemFleets.map(({ fleet, view }) => {
                  const target = findPlanet(world, fleet.targetPlanetId);
                  const origin = findPlanet(world, fleet.originPlanetId);
                  const incoming = view.targetSystem === system;
                  return (
                    <li key={fleet.id}>
                      <span className="map3d__swatch" style={{ background: empireColor(fleet.ownerId) }} />
                      <span>
                        #{fleet.id} · {fleet.ownerId === playerEmpireId ? 'vous' : 'menace'} ·{' '}
                        {incoming ? 'entrante' : 'sortante'} · {fleet.mission}
                      </span>
                      <span className="small muted">
                        {origin?.name ?? 'origine'} → {target?.name ?? `${fleet.targetCoord.system}:${fleet.targetCoord.position}`} ·{' '}
                        {view.etaMs === null ? 'stationnée' : `${Math.max(0, Math.round(view.etaMs / 1000))} s`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

function totalShipsOf(ships: Record<string, number | undefined>): number {
  let total = 0;
  for (const id of SHIP_IDS) total += ships[id] ?? 0;
  return total;
}

function totalDefensesOf(defenses: Record<string, number | undefined>): number {
  let total = 0;
  for (const id of DEFENSE_IDS) total += defenses[id] ?? 0;
  return total;
}

function bezierPoint(a: Vec3, b: Vec3, t: number): Vec3 {
  const lift = 24 + Math.min(120, Math.hypot(a.x - b.x, a.z - b.z) * 0.12);
  const control = { x: (a.x + b.x) / 2, y: Math.max(a.y, b.y) + lift, z: (a.z + b.z) / 2 };
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * control.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * control.y + t * t * b.y,
    z: u * u * a.z + 2 * u * t * control.z + t * t * b.z,
  };
}

function addLights(root: THREE.Group, high: boolean): void {
  root.add(new THREE.AmbientLight(0x334466, high ? 1.4 : 1.8));
  const sun = new THREE.DirectionalLight(0xffe0b2, high ? 2.2 : 1.6);
  sun.position.set(0, 120, 60);
  root.add(sun);
  const rim = new THREE.DirectionalLight(0x3f6fff, 0.7);
  rim.position.set(-80, -30, -60);
  root.add(rim);
}

function addStars(root: THREE.Group, seed: number, high: boolean): void {
  const count = high ? 6_000 : 1_800;
  const positions = new Float32Array(count * 3);
  const random = seeded(seed * 7919 + 17);
  for (let index = 0; index < count; index += 1) {
    const radius = 620 + random() * 380;
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    positions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[index * 3 + 1] = radius * Math.cos(phi);
    positions[index * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: 0x9fb6d9,
    size: high ? 1.6 : 2.2,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  root.add(new THREE.Points(geometry, material));
}

interface BuildOptions {
  heatmap: boolean;
  filters: FleetFilterOptions;
  high: boolean;
  dynamic: Dynamic;
  pickables: { object: THREE.Object3D; kind: 'system' | 'planet'; ids: number[] }[];
}

function addFleets(root: THREE.Group, world: World, playerId: number, options: BuildOptions, dynamic: Dynamic): void {
  const capacity = Math.max(1, world.fleets.length);
  const geometry = new THREE.SphereGeometry(1, options.high ? 12 : 8, options.high ? 8 : 6);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(mesh);
  dynamic.fleets = mesh;

  const trailCapacity = capacity * 10;
  const positions = new Float32Array(trailCapacity * 6);
  const trailGeometry = new THREE.BufferGeometry();
  trailGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  trailGeometry.setDrawRange(0, 0);
  const trailMaterial = new THREE.LineBasicMaterial({
    color: 0x9fe8ff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const trails = new THREE.LineSegments(trailGeometry, trailMaterial);
  trails.frustumCulled = false;
  root.add(trails);
  dynamic.trails = trails;
  dynamic.trailCapacity = trailCapacity;
  dynamic.trailPositions = positions;
  void playerId;
  void options;
}

function buildGalaxy(root: THREE.Group, world: World, playerId: number, options: BuildOptions): void {
  const nodes = galaxySystems(world);
  const high = options.high;

  // Emplacements du modèle : points discrets pour les 250 systèmes.
  const allPositions = new Float32Array(nodes.length * 3);
  nodes.forEach((node, index) => {
    const center = systemCenter(node.system);
    allPositions[index * 3] = center.x;
    allPositions[index * 3 + 1] = center.y;
    allPositions[index * 3 + 2] = center.z;
  });
  const allGeometry = new THREE.BufferGeometry();
  allGeometry.setAttribute('position', new THREE.BufferAttribute(allPositions, 3));
  root.add(
    new THREE.Points(
      allGeometry,
      new THREE.PointsMaterial({ color: 0x31415f, size: high ? 2.4 : 3.2, depthWrite: false }),
    ),
  );

  const inhabited = nodes.filter((node) => node.inhabited);
  const systemGeometry = new THREE.SphereGeometry(1, high ? 16 : 8, high ? 12 : 6);
  const systemMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const systems = new THREE.InstancedMesh(systemGeometry, systemMaterial, Math.max(1, inhabited.length));
  systems.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const maxPower = Math.max(1, ...inhabited.map((node) => node.power));
  inhabited.forEach((node, index) => {
    const center = systemCenter(node.system);
    const dominant = node.control[0]?.ownerId ?? 0;
    const powerScale =
      options.heatmap || options.filters.economic ? 1 + 3.2 * Math.sqrt(node.power / maxPower) : 2.2;
    TMP.position.set(center.x, center.y, center.z);
    TMP.scale.setScalar(powerScale);
    TMP.updateMatrix();
    systems.setMatrixAt(index, TMP.matrix);
    TMP_COLOR.set(empireColor(dominant));
    systems.setColorAt(index, TMP_COLOR);
  });
  systems.instanceMatrix.needsUpdate = true;
  if (systems.instanceColor !== null) systems.instanceColor.needsUpdate = true;
  root.add(systems);
  options.pickables.push({
    object: systems,
    kind: 'system',
    ids: inhabited.map((node) => node.system),
  });

  // Planètes réelles, petites, colorées par propriétaire.
  const planets = world.planets.filter((planet) => !planet.isMoon);
  const planetGeometry = new THREE.SphereGeometry(1, high ? 10 : 6, high ? 8 : 5);
  const planetMesh = new THREE.InstancedMesh(
    planetGeometry,
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    Math.max(1, planets.length),
  );
  planets.forEach((planet, index) => {
    const position = planetPosition(planet);
    TMP.position.set(position.x, position.y, position.z);
    TMP.scale.setScalar(planet.ownerId === playerId ? 1.5 : 1.1);
    TMP.updateMatrix();
    planetMesh.setMatrixAt(index, TMP.matrix);
    TMP_COLOR.set(empireColor(planet.ownerId));
    planetMesh.setColorAt(index, TMP_COLOR);
  });
  planetMesh.instanceMatrix.needsUpdate = true;
  if (planetMesh.instanceColor !== null) planetMesh.instanceColor.needsUpdate = true;
  root.add(planetMesh);

  if (options.filters.relations) {
    const links = relationLinks(world, playerId);
    if (links.length > 0) {
      const positions: number[] = [];
      const colors: number[] = [];
      const playerPlanet = world.planets.find((planet) => planet.ownerId === playerId && !planet.isMoon);
      const from = playerPlanet === undefined ? systemCenter(1) : planetPosition(playerPlanet);
      for (const link of links) {
        const otherPlanet = world.planets.find((planet) => planet.ownerId === link.b && !planet.isMoon);
        if (otherPlanet === undefined) continue;
        const to = planetPosition(otherPlanet);
        positions.push(from.x, from.y, from.z, to.x, to.y, to.z);
        const color = new THREE.Color(link.color);
        colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      root.add(
        new THREE.LineSegments(
          geometry,
          new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.42 }),
        ),
      );
    }
  }

  addFleets(root, world, playerId, options, options.dynamic);
}

function buildSystem(
  root: THREE.Group,
  world: World,
  system: number,
  playerId: number,
  options: BuildOptions,
): void {
  const center = vec(systemCenter(system));
  const high = options.high;

  const sunGeometry = new THREE.SphereGeometry(3.6, high ? 32 : 12, high ? 20 : 10);
  const sun = new THREE.Mesh(
    sunGeometry,
    new THREE.MeshBasicMaterial({ color: 0xffd27a }),
  );
  sun.position.copy(center);
  root.add(sun);
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(6.5, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.16, depthWrite: false }),
  );
  glow.position.copy(center);
  root.add(glow);

  // Orbites combinées en un seul draw call.
  const orbitPositions: number[] = [];
  for (let position = 1; position <= 15; position += 1) {
    const radius = 6 + position * 1.9;
    let previous: THREE.Vector3 | null = null;
    let first: THREE.Vector3 | null = null;
    for (let step = 0; step <= 48; step += 1) {
      const angle = (step / 48) * Math.PI * 2;
      const point = new THREE.Vector3(
        center.x + Math.cos(angle) * radius,
        center.y,
        center.z + Math.sin(angle) * radius,
      );
      if (previous !== null) orbitPositions.push(previous.x, previous.y, previous.z, point.x, point.y, point.z);
      if (first === null) first = point;
      previous = point;
    }
  }
  const orbitGeometry = new THREE.BufferGeometry();
  orbitGeometry.setAttribute('position', new THREE.Float32BufferAttribute(orbitPositions, 3));
  root.add(
    new THREE.LineSegments(
      orbitGeometry,
      new THREE.LineBasicMaterial({ color: 0x243956, transparent: true, opacity: 0.6 }),
    ),
  );

  // Ceinture d'astéroïdes entre les positions 8 et 12.
  const beltCount = high ? 900 : 260;
  const beltPositions = new Float32Array(beltCount * 3);
  const random = seeded(world.seed + system * 131);
  for (let index = 0; index < beltCount; index += 1) {
    const angle = random() * Math.PI * 2;
    const radius = 6 + (8 + random() * 4) * 1.9;
    beltPositions[index * 3] = center.x + Math.cos(angle) * radius;
    beltPositions[index * 3 + 1] = center.y + (random() - 0.5) * 1.2;
    beltPositions[index * 3 + 2] = center.z + Math.sin(angle) * radius;
  }
  const beltGeometry = new THREE.BufferGeometry();
  beltGeometry.setAttribute('position', new THREE.BufferAttribute(beltPositions, 3));
  root.add(
    new THREE.Points(
      beltGeometry,
      new THREE.PointsMaterial({ color: 0x8a7a63, size: high ? 0.55 : 0.9, depthWrite: false }),
    ),
  );

  const planets = world.planets
    .filter((planet) => planet.coord.system === system)
    .sort((a, b) => a.coord.position - b.coord.position || Number(a.isMoon) - Number(b.isMoon));
  const planetGeometry = new THREE.SphereGeometry(1, high ? 24 : 10, high ? 18 : 8);
  const planetMesh = new THREE.InstancedMesh(
    planetGeometry,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.05 }),
    Math.max(1, planets.length),
  );
  planets.forEach((planet, index) => {
    const position = planetPosition(planet);
    TMP.position.set(position.x, position.y, position.z);
    TMP.scale.setScalar(planet.isMoon ? 0.62 : 1.55);
    TMP.updateMatrix();
    planetMesh.setMatrixAt(index, TMP.matrix);
    TMP_COLOR.set(empireColor(planet.ownerId));
    planetMesh.setColorAt(index, TMP_COLOR);
  });
  planetMesh.instanceMatrix.needsUpdate = true;
  if (planetMesh.instanceColor !== null) planetMesh.instanceColor.needsUpdate = true;
  root.add(planetMesh);
  options.pickables.push({ object: planetMesh, kind: 'planet', ids: planets.map((planet) => planet.id) });

  // Défenses : uniquement si le joueur peut les connaître (propre ou observé).
  const markerGeometry = new THREE.OctahedronGeometry(0.9, 0);
  const markerMesh = new THREE.InstancedMesh(
    markerGeometry,
    new THREE.MeshBasicMaterial({ color: 0xff7b9c }),
    Math.max(1, planets.length),
  );
  let markerIndex = 0;
  for (const planet of planets) {
    if (!options.filters.military) break;
    // Vision directe ou capture de sonde uniquement ; jamais les défenses
    // vivantes d'une planète étrangère (D74/D81).
    const count = knownDefenseCount(world, playerId, planet);
    if (count <= 0) continue;
    const position = planetPosition(planet);
    TMP.position.set(position.x, position.y + 3.2, position.z);
    TMP.scale.setScalar(0.7 + Math.min(2, Math.log10(1 + count)));
    TMP.updateMatrix();
    markerMesh.setMatrixAt(markerIndex, TMP.matrix);
    markerIndex += 1;
  }
  markerMesh.count = markerIndex;
  markerMesh.instanceMatrix.needsUpdate = true;
  root.add(markerMesh);

  addFleets(root, world, playerId, options, options.dynamic);
}
