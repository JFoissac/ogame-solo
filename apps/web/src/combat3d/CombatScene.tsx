import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react';
import * as THREE from 'three';
import { catalog, type UnitId } from '@ogame/data';
import type { CombatEvent, CombatJournal, CombatRecord } from '@ogame/sim';
import {
  buildCombatReel,
  type CombatFrame,
  type CombatSelection,
  type CombatSide,
  type TypeSummary,
} from './reel.ts';
import { formationColumns, silhouetteForUnit, type Silhouette } from './layout.ts';
import { unitName, winnerLabel } from '../labels.ts';

type Mode = 'cinematic' | 'analysis';
type Speed = 0.5 | 1 | 2 | 4;

const MAX_BEAMS = 160;
const MAX_PARTICLES = 900;
const BASE_DURATION_SECONDS = 18;

export interface CombatSceneProps {
  journal: CombatJournal;
  record: CombatRecord;
  playerEmpireId: number;
  onClose?: () => void;
  onFallback: (reason: string) => void;
}

interface SavedState {
  eventIndex: number;
  speed: Speed;
  mode: Mode;
}

const SPEEDS: readonly Speed[] = [0.5, 1, 2, 4];

function saveKey(combatId: number): string {
  return `hs-combat3d-${combatId}`;
}

function readSaved(combatId: number, eventCount: number): SavedState {
  const fallback: SavedState = { eventIndex: 0, speed: 1, mode: 'cinematic' };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.sessionStorage.getItem(saveKey(combatId));
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw) as Partial<SavedState>;
    const eventIndex = Math.max(0, Math.min(eventCount, Math.trunc(parsed.eventIndex ?? 0)));
    const speed = SPEEDS.includes(parsed.speed as Speed) ? (parsed.speed as Speed) : 1;
    const mode = parsed.mode === 'analysis' ? 'analysis' : 'cinematic';
    return { eventIndex, speed, mode };
  } catch {
    return fallback;
  }
}

function writeSaved(combatId: number, state: SavedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(saveKey(combatId), JSON.stringify(state));
  } catch {
    /* sessionStorage indisponible : l'état reste en mémoire */
  }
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

function seeded(seed: number): () => number {
  let state = seed | 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function hashId(text: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

function sideColor(side: CombatSide): number {
  return side === 'attacker' ? 0x4fd8ff : 0xffb547;
}

function sideLabel(side: CombatSide): string {
  return side === 'attacker' ? 'Attaquant' : 'Défenseur';
}

function geometryFor(silhouette: Silhouette): THREE.BufferGeometry {
  switch (silhouette) {
    case 'defense':
      return new THREE.OctahedronGeometry(0.52, 0);
    case 'utility':
      return new THREE.BoxGeometry(0.5, 0.34, 0.72);
    case 'capital':
      return new THREE.CylinderGeometry(0.28, 0.5, 1.15, 6);
    case 'siege':
      return new THREE.CylinderGeometry(0.45, 0.45, 0.7, 8);
    case 'screen':
      return new THREE.ConeGeometry(0.34, 0.8, 5);
    case 'fighter':
    default:
      return new THREE.ConeGeometry(0.3, 0.9, 6);
  }
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) {
    for (const item of material) disposeMaterial(item);
    return;
  }
  const standard = material as THREE.MeshStandardMaterial;
  if (standard.map !== undefined && standard.map !== null) standard.map.dispose();
  material.dispose();
}

/** Libère géométries, matériaux, textures et buffers d'instances. */
export function disposeCombatObject(root: THREE.Object3D): void {
  root.traverse((object: THREE.Object3D) => {
    const instanced = object as THREE.InstancedMesh;
    if (instanced.isInstancedMesh === true) instanced.dispose();
    const mesh = object as THREE.Mesh;
    if (mesh.geometry !== undefined) mesh.geometry.dispose();
    if (mesh.material !== undefined) disposeMaterial(mesh.material);
  });
}

interface TypeVisual {
  side: CombatSide;
  id: UnitId;
  mesh: THREE.InstancedMesh;
  anchor: THREE.Vector3;
  initial: number;
}

interface Pickable {
  side: CombatSide;
  id: UnitId;
  mesh: THREE.InstancedMesh;
}

interface Beam {
  from: THREE.Vector3;
  to: THREE.Vector3;
  age: number;
  ttl: number;
  color: THREE.Color;
}

interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  age: number;
  ttl: number;
  color: THREE.Color;
}

interface SceneRefs {
  spawnEvents: (events: readonly CombatEvent[]) => void;
  clearEffects: () => void;
}

function sumLosses(counts: Record<string, number>): number {
  let total = 0;
  for (const value of Object.values(counts)) total += value;
  return total;
}

/**
 * Signature bon marché du contenu d'un combat. En mode serveur, chaque
 * rafraîchissement remplace `world` (et donc `record`/`journal`) par de
 * nouveaux objets au contenu identique. Le reel doit rester stable : on ne le
 * reconstruit que si le contenu du combat change réellement.
 */
function combatContentKey(journal: CombatJournal, record: CombatRecord): string {
  const first = journal.events[0];
  const last = journal.events[journal.events.length - 1];
  return [
    record.id,
    record.at,
    record.seed,
    record.attackerId,
    record.defenderId,
    record.rounds,
    record.winner,
    sumLosses(record.attackerShipLosses),
    sumLosses(record.defenderShipLosses),
    sumLosses(record.defenderDefenseLosses),
    record.debris.metal,
    record.debris.crystal,
    journal.version,
    journal.events.length,
    journal.totalShots,
    journal.rounds,
    journal.winner,
    journal.truncated ? 1 : 0,
    sumLosses(journal.defensesRebuilt),
    first === undefined ? '' : `${first.round}:${first.side}:${first.shooter}:${first.target}`,
    last === undefined ? '' : `${last.round}:${last.side}:${last.shooter}:${last.target}`,
  ].join('|');
}

export function CombatScene({
  journal,
  record,
  playerEmpireId,
  onClose,
  onFallback,
}: CombatSceneProps): JSX.Element {
  const reelKey = combatContentKey(journal, record);
  const reel = useMemo(
    () => buildCombatReel(catalog, journal, record),
    // Le contenu du combat est immuable : une nouvelle référence de snapshot
    // au contenu identique ne doit pas reconstruire le reel ni la scène.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reelKey],
  );
  const saved = useMemo(() => readSaved(record.id, reel.eventCount), [record.id, reel.eventCount]);
  const reducedMotion = useMemo(() => prefersReducedMotion(), []);

  const [eventIndex, setEventIndex] = useState(saved.eventIndex);
  const [speed, setSpeed] = useState<Speed>(saved.speed);
  const [mode, setMode] = useState<Mode>(saved.mode);
  const [playing, setPlaying] = useState(!reducedMotion && saved.eventIndex < reel.eventCount);
  const [selection, setSelection] = useState<CombatSelection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setUi] = useState(0);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef<HTMLParagraphElement | null>(null);
  const fpsRef = useRef<HTMLSpanElement | null>(null);
  const roundRef = useRef<HTMLSpanElement | null>(null);
  const onFallbackRef = useRef(onFallback);
  const onCloseRef = useRef(onClose);
  const playingRef = useRef(playing);
  const speedRef = useRef<Speed>(speed);
  const modeRef = useRef<Mode>(mode);
  const selectionRef = useRef<CombatSelection | null>(selection);
  const eventIndexRef = useRef(eventIndex);
  const effectsRef = useRef<SceneRefs | null>(null);
  const renderInfoRef = useRef<{
    calls: number;
    sceneCalls: number;
    triangles: number;
    geometries: number;
    textures: number;
    fps: number;
  }>({ calls: 0, sceneCalls: 0, triangles: 0, geometries: 0, textures: 0, fps: 0 });

  useEffect(() => {
    onFallbackRef.current = onFallback;
    onCloseRef.current = onClose;
    playingRef.current = playing;
    speedRef.current = speed;
    modeRef.current = mode;
    selectionRef.current = selection;
    eventIndexRef.current = eventIndex;
  }, [onFallback, onClose, playing, speed, mode, selection, eventIndex]);

  const frame = reel.frame(selection);

  const seekTo = useCallback(
    (index: number, pause = true) => {
      const clamped = Math.max(0, Math.min(reel.eventCount, Math.trunc(index)));
      const backward = clamped < reel.eventIndex;
      const applied = reel.seek(clamped);
      if (backward) effectsRef.current?.clearEffects();
      else effectsRef.current?.spawnEvents(applied.slice(-MAX_BEAMS));
      eventIndexRef.current = clamped;
      setEventIndex(clamped);
      if (pause) {
        playingRef.current = false;
        setPlaying(false);
      }
      setUi((value) => value + 1);
    },
    [reel],
  );

  const togglePlay = useCallback(() => {
    if (reel.eventIndex >= reel.eventCount) {
      seekTo(0, false);
    }
    setPlaying((value) => {
      playingRef.current = !value;
      return !value;
    });
    setUi((value) => value + 1);
  }, [reel, seekTo]);

  const changeMode = useCallback((next: Mode) => {
    setMode(next);
    modeRef.current = next;
    if (next === 'analysis') {
      playingRef.current = false;
      setPlaying(false);
    }
    setUi((value) => value + 1);
  }, []);

  const selectRound = useCallback(
    (roundNumber: number) => {
      if (roundNumber <= 0) {
        seekTo(0);
        return;
      }
      const target = reel.rounds.find((item) => item.round === roundNumber);
      if (target !== undefined) seekTo(target.endIndex);
    },
    [reel, seekTo],
  );

  const currentRound = frame.round;
  const roundNumbers = reel.rounds.map((item) => item.round);
  const previousRound = (() => {
    if (currentRound <= 0) return null;
    const index = roundNumbers.indexOf(currentRound);
    if (index <= 0) return 0;
    return roundNumbers[index - 1] ?? 0;
  })();
  const nextRound = (() => {
    if (currentRound <= 0) return roundNumbers[0] ?? null;
    const index = roundNumbers.indexOf(currentRound);
    return roundNumbers[index + 1] ?? null;
  })();

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    let canvas: HTMLCanvasElement;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
      });
      canvas = renderer.domElement;
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : 'WebGL indisponible';
      queueMicrotask(() => {
        setError(reason);
        onFallbackRef.current(`WebGL indisponible : ${reason}`);
      });
      return;
    }

    const mobile = window.innerWidth < 640;
    const ratio = mobile || reducedMotion ? 0.75 : Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(ratio);
    renderer.setClearColor(0x04070f, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.info.autoReset = false;
    host.appendChild(canvas);
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'manipulation';

    const rafRef = { current: 0 };

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x04070f);
    scene.fog = new THREE.FogExp2(0x04070f, 0.006);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 800);

    scene.add(new THREE.HemisphereLight(0x8fc9ff, 0x0a1220, 0.9));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
    keyLight.position.set(20, 40, 30);
    scene.add(keyLight);
    const atkLight = new THREE.PointLight(0x4fd8ff, 140, 120);
    atkLight.position.set(-26, 12, 8);
    scene.add(atkLight);
    const defLight = new THREE.PointLight(0xffb547, 140, 120);
    defLight.position.set(26, 12, 8);
    scene.add(defLight);

    const root = new THREE.Group();
    scene.add(root);

    // Étoiles de fond.
    const starGeometry = new THREE.BufferGeometry();
    const starCount = mobile || reducedMotion ? 350 : 800;
    const starPositions = new Float32Array(starCount * 3);
    const starRand = seeded(record.seed ^ 0x51a7);
    for (let index = 0; index < starCount; index += 1) {
      const radius = 90 + starRand() * 180;
      const theta = starRand() * Math.PI * 2;
      const phi = Math.acos(starRand() * 2 - 1);
      starPositions[index * 3] = Math.sin(phi) * Math.cos(theta) * radius;
      starPositions[index * 3 + 1] = Math.cos(phi) * radius * 0.7;
      starPositions[index * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
    }
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({ color: 0x8fb8dd, size: 0.6, sizeAttenuation: true }),
    );
    root.add(stars);

    const grid = new THREE.GridHelper(150, 24, 0x1a3450, 0x0d1d30);
    grid.position.y = -10;
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.32;
    root.add(grid);

    const field = reel.frameAt(0);
    const typeVisuals = new Map<string, TypeVisual>();
    const pickables: Pickable[] = [];
    const bounds = new THREE.Box3();

    for (const sideSummary of [field.attacker, field.defender]) {
      const side = sideSummary.side;
      const types = sideSummary.types.filter((type) => type.initial > 0);
      const columns = Math.max(1, Math.ceil(Math.sqrt(types.length)));
      const rows = Math.max(1, Math.ceil(types.length / columns));
      const sign = side === 'attacker' ? -1 : 1;
      types.forEach((type, typeIndex) => {
        const column = typeIndex % columns;
        const row = Math.floor(typeIndex / columns);
        const slotZ = (column - (columns - 1) / 2) * 5.4;
        const slotY = (row - (rows - 1) / 2) * 3.4;
        const center = new THREE.Vector3(sign * 24, slotY, slotZ);
        const perRow = formationColumns(type.initial);
        const spacing = type.initial > 400 ? 0.4 : type.initial > 120 ? 0.5 : 0.65;
        const positions = new Float32Array(type.initial * 3);
        const visualRand = seeded(hashId(`${record.seed}:${side}:${type.id}`));
        const matrix = new THREE.Object3D();
        const geometry = geometryFor(silhouetteForUnit(catalog, type.id));
        const baseColor = new THREE.Color(sideColor(side));
        const material = new THREE.MeshStandardMaterial({
          color: baseColor,
          emissive: baseColor.clone().multiplyScalar(type.kind === 'defense' ? 0.24 : 0.12),
          metalness: 0.35,
          roughness: 0.55,
        });
        const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, type.initial));
        mesh.frustumCulled = false;
        for (let index = 0; index < type.initial; index += 1) {
          const gx = index % perRow;
          const gz = Math.floor(index / perRow) % perRow;
          const gy = Math.floor(index / (perRow * perRow));
          const localX = sign * (gx - (perRow - 1) / 2) * spacing;
          const localZ = (gz - (perRow - 1) / 2) * spacing;
          const localY = gy * spacing * 0.9 + (visualRand() - 0.5) * 0.24;
          const x = center.x + localX;
          const y = center.y + localY;
          const z = center.z + localZ;
          positions[index * 3] = x;
          positions[index * 3 + 1] = y;
          positions[index * 3 + 2] = z;
          matrix.position.set(x, y, z);
          const scale = type.kind === 'defense' ? 1.05 : 0.85 + visualRand() * 0.3;
          matrix.scale.setScalar(scale);
          matrix.rotation.set(0, side === 'attacker' ? -Math.PI / 2 : Math.PI / 2, 0);
          matrix.updateMatrix();
          mesh.setMatrixAt(index, matrix.matrix);
          bounds.expandByPoint(new THREE.Vector3(x, y, z));
        }
        mesh.instanceMatrix.needsUpdate = true;
        mesh.count = type.initial;
        root.add(mesh);
        typeVisuals.set(`${side}:${type.id}`, {
          side,
          id: type.id,
          mesh,
          anchor: center.clone(),
          initial: type.initial,
        });
        pickables.push({ side, id: type.id, mesh });
      });
    }

    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const spread = Math.max(size.x, size.z * 1.35, size.y * 1.5, 34);
    const distance = (spread / (2 * Math.tan((camera.fov * Math.PI) / 360))) * 1.18;
    camera.position.set(center.x, center.y + spread * 0.42 + 8, center.z + distance);
    camera.lookAt(center.x, center.y, center.z);

    // Bulles de bouclier par camp.
    const shieldBubbles: {
      side: CombatSide;
      mesh: THREE.Mesh;
      material: THREE.MeshBasicMaterial;
    }[] = [];
    for (const side of ['attacker', 'defender'] as const) {
      const bubbleMaterial = new THREE.MeshBasicMaterial({
        color: sideColor(side),
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), bubbleMaterial);
      bubble.position.set(
        side === 'attacker' ? center.x - spread * 0.22 : center.x + spread * 0.22,
        0,
        center.z,
      );
      bubble.scale.set(spread * 0.3, spread * 0.22, spread * 0.34);
      root.add(bubble);
      shieldBubbles.push({ side, mesh: bubble, material: bubbleMaterial });
    }

    // Faisceaux lasers : pool borné.
    const beamPositions = new Float32Array(MAX_BEAMS * 6);
    const beamColors = new Float32Array(MAX_BEAMS * 6);
    const beamGeometry = new THREE.BufferGeometry();
    beamGeometry.setAttribute('position', new THREE.BufferAttribute(beamPositions, 3));
    beamGeometry.setAttribute('color', new THREE.BufferAttribute(beamColors, 3));
    beamGeometry.setDrawRange(0, 0);
    const beamMesh = new THREE.LineSegments(
      beamGeometry,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    root.add(beamMesh);
    const beams: Beam[] = [];

    // Particules d'explosion : pool borné.
    const particlePositions = new Float32Array(MAX_PARTICLES * 3);
    const particleColors = new Float32Array(MAX_PARTICLES * 3);
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    particleGeometry.setAttribute('color', new THREE.BufferAttribute(particleColors, 3));
    particleGeometry.setDrawRange(0, 0);
    const particleMesh = new THREE.Points(
      particleGeometry,
      new THREE.PointsMaterial({
        size: 0.85,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    root.add(particleMesh);
    const particles: Particle[] = [];
    const effectRand = seeded(record.seed ^ 0x9e3779b9);

    const spawnBeam = (side: CombatSide, shooter: UnitId, target: UnitId, rapid: boolean): void => {
      const from = typeVisuals.get(`${side}:${shooter}`)?.anchor;
      const other: CombatSide = side === 'attacker' ? 'defender' : 'attacker';
      const to = typeVisuals.get(`${other}:${target}`)?.anchor;
      if (from === undefined || to === undefined) return;
      const color = rapid ? new THREE.Color(0x5dffa8) : new THREE.Color(sideColor(side));
      beams.push({
        from: from
          .clone()
          .add(
            new THREE.Vector3(
              (effectRand() - 0.5) * 5,
              (effectRand() - 0.5) * 4,
              (effectRand() - 0.5) * 5,
            ),
          ),
        to: to
          .clone()
          .add(
            new THREE.Vector3(
              (effectRand() - 0.5) * 5,
              (effectRand() - 0.5) * 4,
              (effectRand() - 0.5) * 5,
            ),
          ),
        age: 0,
        ttl: 0.16 + effectRand() * 0.14,
        color,
      });
      if (beams.length > MAX_BEAMS) beams.splice(0, beams.length - MAX_BEAMS);
    };

    const spawnParticles = (side: CombatSide, target: UnitId, exploded: boolean): void => {
      const other: CombatSide = side === 'attacker' ? 'defender' : 'attacker';
      const anchor = typeVisuals.get(`${other}:${target}`)?.anchor;
      if (anchor === undefined) return;
      const count = exploded ? 16 : 7;
      for (let index = 0; index < count; index += 1) {
        const direction = new THREE.Vector3(
          effectRand() * 2 - 1,
          effectRand() * 2 - 0.3,
          effectRand() * 2 - 1,
        ).normalize();
        particles.push({
          position: anchor.clone().add(direction.clone().multiplyScalar(effectRand() * 1.4)),
          velocity: direction.multiplyScalar(2.4 + effectRand() * (exploded ? 8 : 3)),
          age: 0,
          ttl: 0.45 + effectRand() * (exploded ? 0.8 : 0.35),
          color: new THREE.Color(exploded ? 0xffd27a : 0xff8a5c),
        });
      }
      if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
    };

    const spawnEvents = (events: readonly CombatEvent[]): void => {
      if (reducedMotion) return;
      for (const event of events) {
        spawnBeam(event.side, event.shooter, event.target, event.rapid);
        if (event.killed) spawnParticles(event.side, event.target, event.exploded);
      }
    };

    const clearEffects = (): void => {
      beams.length = 0;
      particles.length = 0;
      beamGeometry.setDrawRange(0, 0);
      particleGeometry.setDrawRange(0, 0);
    };

    effectsRef.current = { spawnEvents, clearEffects };
    // Rejoue les événements déjà sélectionnés (reprise après remontage).
    const applied = reel.seek(eventIndexRef.current);
    spawnEvents(applied.slice(-MAX_BEAMS));

    const raycastSelect = (clientX: number, clientY: number): void => {
      if (modeRef.current !== 'analysis') return;
      const rect = canvas.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, camera);
      for (const pickable of pickables) {
        if (!pickable.mesh.visible) continue;
        const hits = raycaster.intersectObject(pickable.mesh, false);
        const hit = hits[0];
        if (hit === undefined || hit.instanceId === undefined) continue;
        if (hit.instanceId >= pickable.mesh.count) continue;
        const next: CombatSelection = {
          side: pickable.side,
          id: pickable.id,
          unitIndex: hit.instanceId,
        };
        selectionRef.current = next;
        setSelection(next);
        setPlaying(false);
        playingRef.current = false;
        if (liveRef.current !== null) {
          liveRef.current.textContent = `${sideLabel(pickable.side)} · ${unitName(pickable.id)} sélectionné.`;
        }
        setUi((value) => value + 1);
        return;
      }
    };

    let down: { x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent): void => {
      down = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent): void => {
      if (down === null) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (moved <= 6) raycastSelect(event.clientX, event.clientY);
    };
    const onContextLost = (event: Event): void => {
      event.preventDefault();
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      setError('contexte WebGL perdu');
      queueMicrotask(() => onFallbackRef.current('Contexte WebGL perdu : journal 2D affiché.'));
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('webglcontextlost', onContextLost);

    const onResize = (): void => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    onResize();
    const observer = new ResizeObserver(onResize);
    observer.observe(host);
    window.addEventListener('resize', onResize);

    const stats = { frames: 0, since: performance.now(), fps: 0 };
    const accRef = { value: 0 };
    const lastUiRef = { value: 0 };
    let lastTime = performance.now();

    const updateEffects = (dt: number): void => {
      if (!reducedMotion) {
        for (let index = beams.length - 1; index >= 0; index -= 1) {
          const beam = beams[index];
          if (beam === undefined) continue;
          beam.age += dt;
          if (beam.age >= beam.ttl) beams.splice(index, 1);
        }
        for (let index = particles.length - 1; index >= 0; index -= 1) {
          const particle = particles[index];
          if (particle === undefined) continue;
          particle.age += dt;
          if (particle.age >= particle.ttl) {
            particles.splice(index, 1);
            continue;
          }
          particle.position.addScaledVector(particle.velocity, dt);
          particle.velocity.y -= 5.5 * dt;
        }
      } else {
        beams.length = 0;
        particles.length = 0;
      }

      for (let index = 0; index < beams.length; index += 1) {
        const beam = beams[index];
        if (beam === undefined) continue;
        const fade = 1 - beam.age / beam.ttl;
        const offset = index * 6;
        beamPositions[offset] = beam.from.x;
        beamPositions[offset + 1] = beam.from.y;
        beamPositions[offset + 2] = beam.from.z;
        beamPositions[offset + 3] = beam.to.x;
        beamPositions[offset + 4] = beam.to.y;
        beamPositions[offset + 5] = beam.to.z;
        for (let c = 0; c < 2; c += 1) {
          beamColors[offset + c * 3] = beam.color.r * fade;
          beamColors[offset + c * 3 + 1] = beam.color.g * fade;
          beamColors[offset + c * 3 + 2] = beam.color.b * fade;
        }
      }
      beamGeometry.setDrawRange(0, beams.length * 2);
      (beamGeometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (beamGeometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;

      for (let index = 0; index < particles.length; index += 1) {
        const particle = particles[index];
        if (particle === undefined) continue;
        const fade = 1 - particle.age / particle.ttl;
        const offset = index * 3;
        particlePositions[offset] = particle.position.x;
        particlePositions[offset + 1] = particle.position.y;
        particlePositions[offset + 2] = particle.position.z;
        particleColors[offset] = particle.color.r * fade;
        particleColors[offset + 1] = particle.color.g * fade;
        particleColors[offset + 2] = particle.color.b * fade;
      }
      particleGeometry.setDrawRange(0, particles.length);
      (particleGeometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (particleGeometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    };

    const updateVisuals = (view: CombatFrame, dt: number): void => {
      for (const visual of typeVisuals.values()) {
        const side = visual.side === 'attacker' ? view.attacker : view.defender;
        const type = side.types.find((item) => item.id === visual.id);
        const alive = type?.alive ?? 0;
        visual.mesh.count = Math.min(visual.initial, alive);
        visual.mesh.visible = alive > 0;
      }
      for (const bubble of shieldBubbles) {
        const side = bubble.side === 'attacker' ? view.attacker : view.defender;
        bubble.material.opacity =
          side.alive === 0 ? 0 : 0.06 + 0.2 * Math.max(0, Math.min(1, side.ratio));
        bubble.material.needsUpdate = true;
      }
      updateEffects(dt);
    };

    const animate = (): void => {
      rafRef.current = requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (playingRef.current && reel.eventCount > 0) {
        const rate = Math.max(4, reel.eventCount / BASE_DURATION_SECONDS) * speedRef.current;
        accRef.value += dt * rate;
        const steps = Math.floor(accRef.value);
        if (steps > 0) {
          accRef.value -= steps;
          const next = Math.min(reel.eventCount, reel.eventIndex + steps);
          const applied = reel.seek(next);
          spawnEvents(applied.slice(-MAX_BEAMS));
          if (reel.eventIndex >= reel.eventCount) {
            playingRef.current = false;
            setPlaying(false);
          }
        }
      }

      const view = reel.frame(selectionRef.current);
      updateVisuals(view, dt);

      stats.frames += 1;
      if (now - stats.since >= 500) {
        stats.fps = Math.round((stats.frames * 1000) / (now - stats.since));
        stats.frames = 0;
        stats.since = now;
        if (fpsRef.current !== null) {
          fpsRef.current.textContent = `${stats.fps} fps · ${renderer.info.render.calls} draw calls`;
        }
      }

      renderer.info.reset();
      renderer.render(scene, camera);
      const info = renderInfoRef.current;
      info.calls = renderer.info.render.calls;
      info.sceneCalls = renderer.info.render.calls;
      info.triangles = renderer.info.render.triangles;
      info.geometries = renderer.info.memory.geometries;
      info.textures = renderer.info.memory.textures;
      info.fps = stats.fps;
      if (roundRef.current !== null) {
        roundRef.current.textContent = `Round ${view.round} / ${reel.rounds.length} · ${reel.eventIndex} / ${reel.eventCount} tirs`;
      }

      if (now - lastUiRef.value > 140) {
        lastUiRef.value = now;
        eventIndexRef.current = reel.eventIndex;
        setEventIndex(reel.eventIndex);
        setUi((value) => value + 1);
      }
    };
    rafRef.current = requestAnimationFrame(animate);

    (window as unknown as { __combat3d?: unknown }).__combat3d = {
      info: () => {
        const view = reel.frame(selectionRef.current);
        const info = renderInfoRef.current;
        return {
          fps: info.fps,
          calls: info.calls,
          sceneCalls: info.sceneCalls,
          triangles: info.triangles,
          geometries: info.geometries,
          textures: info.textures,
          units: view.attacker.alive + view.defender.alive,
          attackerAlive: view.attacker.alive,
          defenderAlive: view.defender.alive,
          eventIndex: reel.eventIndex,
          events: reel.eventCount,
          round: view.round,
          rounds: reel.rounds.length,
          mode: modeRef.current,
          speed: speedRef.current,
          playing: playingRef.current,
          truncated: reel.truncated,
          selected: selectionRef.current,
        };
      },
      setEventIndex: (index: number) => seekTo(index, false),
      setPlaying: (value: boolean) => {
        playingRef.current = value;
        setPlaying(value);
      },
      setSpeed: (value: Speed) => {
        speedRef.current = value;
        setSpeed(value);
      },
      setMode: (value: Mode) => changeMode(value),
      select: (side: CombatSide, id: UnitId, unitIndex = 0) => {
        const next = { side, id, unitIndex };
        selectionRef.current = next;
        setSelection(next);
        setMode('analysis');
        modeRef.current = 'analysis';
        setPlaying(false);
        playingRef.current = false;
        setUi((value) => value + 1);
      },
    };

    return () => {
      cancelAnimationFrame(rafRef.current);
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      writeSaved(record.id, {
        eventIndex: reel.eventIndex,
        speed: speedRef.current,
        mode: modeRef.current,
      });
      disposeCombatObject(root);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      effectsRef.current = null;
      delete (window as unknown as { __combat3d?: unknown }).__combat3d;
    };
    // La scène est construite une fois par combat ; l'état de lecture passe
    // par des refs pour ne pas recréer le renderer à chaque rendu React.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reel, record.id, record.seed, reducedMotion]);

  // Persiste le round courant quand on quitte/réouvre la visionneuse.
  useEffect(() => {
    return () => {
      writeSaved(record.id, {
        eventIndex: eventIndexRef.current,
        speed: speedRef.current,
        mode: modeRef.current,
      });
    };
  }, [record.id]);

  const selectedType: TypeSummary | undefined =
    selection === null
      ? undefined
      : (selection.side === 'attacker' ? frame.attacker : frame.defender).types.find(
          (type) => type.id === selection.id,
        );
  const selectedAlive =
    selection !== null && selectedType !== undefined && selection.unitIndex < selectedType.alive;
  const unitHullMax =
    selectedType !== undefined && selectedType.alive > 0
      ? selectedType.hullMax / selectedType.alive
      : 0;
  const unitShieldMax =
    selectedType !== undefined && selectedType.alive > 0
      ? selectedType.shieldMax / selectedType.alive
      : 0;
  const playerIsAttacker = record.attackerId === playerEmpireId;
  const attackerName = record.attackerId === playerEmpireId ? 'Vous' : 'Attaquant';
  const defenderName = record.defenderId === playerEmpireId ? 'Vous' : 'Défenseur';

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target;
    if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
      return;
    }
    if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      togglePlay();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onCloseRef.current?.();
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (event.shiftKey && mode === 'analysis') seekTo(reel.eventIndex - 1);
      else if (previousRound !== null) selectRound(previousRound);
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (event.shiftKey && mode === 'analysis') seekTo(reel.eventIndex + 1);
      else if (nextRound !== null) selectRound(nextRound);
    }
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      className="combat3d"
      data-combat3d="1"
      role="application"
      aria-label="Visionneuse de combat 3D"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <div className="combat3d__stage">
        <div ref={hostRef} className="combat3d__canvas" />
        <div className="combat3d__hud">
          <span ref={fpsRef} className="combat3d__fps" aria-hidden="true">
            mesure en cours
          </span>
          <span ref={roundRef} className="mono small">
            Round {frame.round} / {reel.rounds.length} · {eventIndex} / {reel.eventCount} tirs
          </span>
        </div>
        {error === null ? null : (
          <div role="alert" className="combat3d__error">
            <p>{error}</p>
            <button
              type="button"
              className="btn"
              onClick={() => onFallbackRef.current(`${error} : journal 2D affiché.`)}
            >
              Revenir au journal 2D
            </button>
          </div>
        )}
        <p ref={liveRef} className="sr-only" aria-live="polite" />
      </div>

      <aside className="combat3d__side">
        <div className="combat3d__forces">
          {[frame.attacker, frame.defender].map((side) => {
            const isPlayer =
              (side.side === 'attacker' && playerIsAttacker) ||
              (side.side === 'defender' && !playerIsAttacker);
            const percent = Math.round(side.ratio * 100);
            return (
              <div key={side.side} className={`combat3d__force combat3d__force--${side.side}`}>
                <div className="combat3d__force-head">
                  <span>
                    {side.side === 'attacker' ? attackerName : defenderName}
                    {isPlayer ? ' (vous)' : ''}
                  </span>
                  <span className="mono">{percent} %</span>
                </div>
                <div
                  className="combat3d__bar"
                  role="progressbar"
                  aria-label={`Force ${sideLabel(side.side)}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                >
                  <span style={{ width: `${percent}%` }} />
                </div>
                <p className="small muted">
                  {side.alive} / {side.initial} unités · coque {Math.round(side.hull / 1_000)} k ·
                  bouclier {Math.round(side.shield / 1_000)} k
                </p>
              </div>
            );
          })}
        </div>

        <div className="combat3d__controls" role="group" aria-label="Lecture du combat">
          <button
            type="button"
            className={`btn ${playing ? 'btn--primary' : ''}`}
            onClick={togglePlay}
            aria-label={playing ? 'Pause' : 'Lecture'}
          >
            {playing ? 'Pause' : 'Lecture'}
          </button>
          <button
            type="button"
            className="btn"
            disabled={previousRound === null}
            onClick={() => previousRound !== null && selectRound(previousRound)}
          >
            Round −
          </button>
          <button
            type="button"
            className="btn"
            disabled={nextRound === null}
            onClick={() => nextRound !== null && selectRound(nextRound)}
          >
            Round +
          </button>
          <div className="combat3d__speeds" role="group" aria-label="Vitesse">
            {SPEEDS.map((value) => (
              <button
                key={value}
                type="button"
                className={`btn btn--ghost ${speed === value ? 'btn--primary' : ''}`}
                aria-pressed={speed === value}
                onClick={() => {
                  setSpeed(value);
                  speedRef.current = value;
                }}
              >
                {value}×
              </button>
            ))}
          </div>
          <div className="combat3d__modes" role="group" aria-label="Mode de lecture">
            <button
              type="button"
              className={`btn btn--ghost ${mode === 'cinematic' ? 'btn--primary' : ''}`}
              aria-pressed={mode === 'cinematic'}
              onClick={() => changeMode('cinematic')}
            >
              Cinématique
            </button>
            <button
              type="button"
              className={`btn btn--ghost ${mode === 'analysis' ? 'btn--primary' : ''}`}
              aria-pressed={mode === 'analysis'}
              onClick={() => changeMode('analysis')}
            >
              Analyse
            </button>
          </div>
          {onClose === undefined ? null : (
            <button type="button" className="btn" onClick={() => onCloseRef.current?.()}>
              Fermer
            </button>
          )}
        </div>

        <input
          type="range"
          className="combat3d__scrub"
          min={0}
          max={Math.max(1, reel.eventCount)}
          value={eventIndex}
          aria-label="Position dans le journal"
          onChange={(event) => seekTo(Number(event.target.value))}
        />

        <div className="combat3d__timeline" role="group" aria-label="Rounds">
          <button
            type="button"
            className={`btn btn--ghost ${currentRound === 0 ? 'btn--primary' : ''}`}
            aria-pressed={currentRound === 0}
            onClick={() => selectRound(0)}
          >
            Début
          </button>
          {reel.rounds.map((round) => (
            <button
              key={round.round}
              type="button"
              className={`btn btn--ghost ${currentRound === round.round ? 'btn--primary' : ''}`}
              aria-pressed={currentRound === round.round}
              onClick={() => selectRound(round.round)}
            >
              R{round.round}
            </button>
          ))}
        </div>

        {reel.truncated ? (
          <p className="warn small" role="status">
            Journal tronqué à {reel.eventCount.toLocaleString('fr-FR')} événements : la lecture
            s’arrête au dernier tir enregistré. Aucun événement n’est inventé ; les totaux finaux
            viennent du rapport.
          </p>
        ) : null}

        <dl className="kv combat3d__report">
          <dt>Vainqueur</dt>
          <dd>{winnerLabel(record.winner)}</dd>
          <dt>Rounds</dt>
          <dd>{record.rounds}</dd>
          <dt>Pertes attaquant</dt>
          <dd>{sumLosses(record.attackerShipLosses)} vaisseau(x)</dd>
          <dt>Pertes défenseur</dt>
          <dd>
            {sumLosses(record.defenderShipLosses)} vaisseau(x) ·{' '}
            {sumLosses(record.defenderDefenseLosses)} défense(s)
          </dd>
          <dt>Défenses reconstruites</dt>
          <dd>{sumLosses(journal.defensesRebuilt)}</dd>
          <dt>Débris</dt>
          <dd>
            {record.debris.metal.toLocaleString('fr-FR')} M /{' '}
            {record.debris.crystal.toLocaleString('fr-FR')} C
          </dd>
        </dl>

        {mode === 'analysis' ? (
          <div className="combat3d__analysis">
            <h3>Analyse</h3>
            <p className="small muted">
              Sélectionnez une unité dans la scène ou dans une liste. Les coques et boucliers
              affichés sont reconstruits depuis le journal ; les pertes finales restent celles du
              rapport.
            </p>
            <div className="combat3d__units">
              {[frame.attacker, frame.defender].map((side) => (
                <div key={side.side}>
                  <h4>{sideLabel(side.side)}</h4>
                  {side.types.filter((type) => type.alive > 0).length === 0 ? (
                    <p className="small muted">Aucune unité vivante.</p>
                  ) : (
                    <ul className="combat3d__unit-list">
                      {side.types
                        .filter((type) => type.alive > 0)
                        .map((type) => (
                          <li key={type.id}>
                            <button
                              type="button"
                              className={`btn btn--ghost ${
                                selection?.side === side.side && selection.id === type.id
                                  ? 'btn--primary'
                                  : ''
                              }`}
                              onClick={() => {
                                const next = { side: side.side, id: type.id, unitIndex: 0 };
                                setSelection(next);
                                selectionRef.current = next;
                                setUi((value) => value + 1);
                              }}
                            >
                              {type.name} ×{type.alive}
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
            {selection === null || selectedType === undefined ? (
              <p className="small muted">Aucune unité sélectionnée.</p>
            ) : (
              <div className="combat3d__card">
                <h4>
                  {selectedType.name} · {sideLabel(selection.side)}
                  {selectedAlive ? '' : ' · détruite'}
                </h4>
                <p className="small muted">
                  Rôle : {selectedType.role} · exemplaire {selection.unitIndex + 1} /{' '}
                  {Math.max(1, selectedType.alive)}
                </p>
                {selectedAlive ? (
                  <dl className="kv">
                    <dt>Coque</dt>
                    <dd>
                      {Math.round((selectedType.unitHull ?? 0) / 1_000)} k /{' '}
                      {Math.round(unitHullMax / 1_000)} k
                    </dd>
                    <dt>Bouclier</dt>
                    <dd>
                      {Math.round((selectedType.unitShield ?? 0) / 1_000)} k /{' '}
                      {Math.round(unitShieldMax / 1_000)} k
                    </dd>
                    <dt>Tirs émis (type)</dt>
                    <dd>{selectedType.shotsFired}</dd>
                    <dt>Dernière cible</dt>
                    <dd>
                      {selectedType.lastTarget === null ? '—' : unitName(selectedType.lastTarget)}
                    </dd>
                  </dl>
                ) : (
                  <p className="small muted">Cet exemplaire n’existe plus à ce point du journal.</p>
                )}
              </div>
            )}
            <div className="combat3d__step">
              <button
                type="button"
                className="btn"
                disabled={eventIndex <= 0}
                onClick={() => seekTo(eventIndex - 1)}
              >
                Tir précédent
              </button>
              <button
                type="button"
                className="btn"
                disabled={eventIndex >= reel.eventCount}
                onClick={() => seekTo(eventIndex + 1)}
              >
                Tir suivant
              </button>
            </div>
          </div>
        ) : (
          <p className="small muted combat3d__hint">
            Mode cinématique : lecture automatique à caméra stable. Passez en mode analyse pour
            sélectionner une unité.
          </p>
        )}
      </aside>
    </div>
  );
}
