import { useEffect, useMemo, useRef, useState, type FC, type MouseEvent, type ReactNode } from 'react';
import { captureEventPoint, type ScreenPoint } from './FloatingNumbers.tsx';

export interface PlanetaryCoreProps {
  readonly planetName: string;
  readonly coords: string;
  readonly headlineValue: string;
  readonly headlineLabel: string;
  readonly satellitesCount: number;
  readonly defensesCount: number;
  readonly shipsCount: number;
  readonly activeFleetsCount: number;
  readonly launchTrigger?: number;
  readonly onPlanetClick?: (point?: ScreenPoint) => void;
}

interface OrbitEntity {
  readonly id: number;
  readonly kind: 'sat' | 'def' | 'ship';
  readonly radius: number;
  readonly speed: number;
  readonly inclination: number;
  readonly phase: number;
}

interface ProjectedEntity {
  readonly id: number;
  readonly kind: 'sat' | 'def' | 'ship';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angleDeg: number;
  readonly scale: number;
}

const CX = 210;
const CY = 170;
const PLANET_R = 84;

function buildEntities(sats: number, defs: number, ships: number): readonly OrbitEntity[] {
  const nSat = Math.min(28, Math.max(0, Math.ceil(Math.sqrt(sats) * 2)));
  const nDef = Math.min(24, Math.max(0, Math.ceil(Math.sqrt(defs) * 1.8)));
  const nShip = Math.min(48, Math.max(4, Math.ceil(Math.sqrt(ships) * 2.4)));

  const list: OrbitEntity[] = [];
  let id = 1;

  for (let i = 0; i < nSat; i += 1) {
    list.push({
      id: id++,
      kind: 'sat',
      radius: PLANET_R + 18 + (i % 3) * 4,
      speed: 0.35 + (i % 4) * 0.04,
      inclination: 0.24,
      phase: (i / Math.max(1, nSat)) * Math.PI * 2,
    });
  }
  for (let i = 0; i < nDef; i += 1) {
    list.push({
      id: id++,
      kind: 'def',
      radius: PLANET_R + 34 + (i % 2) * 5,
      speed: -0.22 - (i % 3) * 0.03,
      inclination: -0.32,
      phase: (i / Math.max(1, nDef)) * Math.PI * 2,
    });
  }
  for (let i = 0; i < nShip; i += 1) {
    list.push({
      id: id++,
      kind: 'ship',
      radius: PLANET_R + 48 + (i % 5) * 11,
      speed: 0.45 + (i % 7) * 0.09,
      inclination: ((i % 7) - 3) * 0.22,
      phase: (i * 2.39996) % (Math.PI * 2),
    });
  }
  return list;
}

function renderEntity(e: ProjectedEntity, isBack: boolean): ReactNode {
  const opacity = isBack ? 0.42 : 0.96;
  if (e.kind === 'sat') {
    return (
      <rect
        key={e.id}
        x={-3.5}
        y={-1.6}
        width={7}
        height={3.2}
        rx={1}
        fill="#ffb547"
        opacity={opacity}
        transform={`translate(${e.x.toFixed(1)},${e.y.toFixed(1)}) rotate(${e.angleDeg.toFixed(1)}) scale(${e.scale.toFixed(2)})`}
      />
    );
  }
  if (e.kind === 'def') {
    return (
      <circle
        key={e.id}
        cx={e.x}
        cy={e.y}
        r={2.2 * e.scale}
        fill="#7dd3fc"
        opacity={opacity}
      />
    );
  }
  return (
    <polygon
      key={e.id}
      points="6,0 -4,-3.2 -2,0 -4,3.2"
      fill="#e8f1ff"
      stroke="#4fd8ff"
      strokeWidth={0.6}
      opacity={opacity}
      transform={`translate(${e.x.toFixed(1)},${e.y.toFixed(1)}) rotate(${e.angleDeg.toFixed(1)}) scale(${e.scale.toFixed(2)})`}
    />
  );
}

/**
 * Cœur Planétaire 3D SVG (projection 2.5D orthographique Z-sorted, 60 FPS).
 */
export const PlanetaryCore: FC<PlanetaryCoreProps> = ({
  planetName,
  coords,
  headlineValue,
  headlineLabel,
  satellitesCount,
  defensesCount,
  shipsCount,
  activeFleetsCount,
  launchTrigger = 0,
  onPlanetClick,
}) => {
  const entities = useMemo(
    () => buildEntities(satellitesCount, defensesCount, shipsCount),
    [satellitesCount, defensesCount, shipsCount],
  );

  const [orbit, setOrbit] = useState<{ readonly time: number; readonly yaw: number }>({
    time: 0,
    yaw: 0,
  });
  const [pulseScale, setPulseScale] = useState(1);
  const [clickRadarKey, setClickRadarKey] = useState(0);

  const timeRef = useRef(0);
  const yawRef = useRef(0);
  const yawVelRef = useRef(0.18);
  const draggingRef = useRef(false);
  const lastXRef = useRef(0);
  const pulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    let rafId = 0;
    let last = performance.now();

    const loop = (now: number): void => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      timeRef.current += dt;
      if (!draggingRef.current) {
        yawRef.current += yawVelRef.current * dt;
        yawVelRef.current += (0.18 - yawVelRef.current) * Math.min(1, dt * 2.5);
      }
      setOrbit({ time: timeRef.current, yaw: yawRef.current });
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    if (launchTrigger <= 0) return;
    const rafId = window.requestAnimationFrame(() => {
      setPulseScale(1.05);
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
      pulseTimerRef.current = window.setTimeout(() => {
        pulseTimerRef.current = null;
        setPulseScale(1);
      }, 180);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [launchTrigger]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const { back, front } = useMemo(() => {
    const t = orbit.time;
    const yaw = orbit.yaw;
    const b: ProjectedEntity[] = [];
    const f: ProjectedEntity[] = [];

    for (const e of entities) {
      const theta = e.phase + t * e.speed + yaw;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const cosI = Math.cos(e.inclination);
      const sinI = Math.sin(e.inclination);

      const x3 = e.radius * cosT;
      const y3 = e.radius * sinT * sinI;
      const z3 = e.radius * sinT * cosI;

      const dx = -e.radius * sinT * Math.sign(e.speed);
      const dy = e.radius * cosT * sinI * Math.sign(e.speed);
      const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

      const depthFactor = (z3 + e.radius) / (2 * e.radius);
      const projected: ProjectedEntity = {
        id: e.id,
        kind: e.kind,
        x: CX + x3,
        y: CY + y3,
        z: z3,
        angleDeg,
        scale: 0.65 + depthFactor * 0.65,
      };

      if (z3 < 0) b.push(projected);
      else f.push(projected);
    }

    b.sort((a, c) => a.z - c.z);
    f.sort((a, c) => a.z - c.z);
    return { back: b, front: f };
  }, [entities, orbit.time, orbit.yaw]);

  const totalOrbit = shipsCount + satellitesCount + defensesCount;
  const radarKey = launchTrigger + clickRadarKey;

  const triggerPing = (ev: MouseEvent<SVGSVGElement>): void => {
    setPulseScale(1.04);
    setClickRadarKey((k) => k + 1);
    if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => {
      pulseTimerRef.current = null;
      setPulseScale(1);
    }, 160);
    onPlanetClick?.(captureEventPoint({ currentTarget: null, clientX: ev.clientX, clientY: ev.clientY }));
  };

  return (
    <section className="hs-core" aria-label={`Cœur planétaire ${planetName}`}>
      <header className="hs-core__hud">
        <div className="hs-core__odometer">{headlineValue}</div>
        <div className="hs-core__sub">
          {headlineLabel} · <strong>{totalOrbit.toLocaleString('fr-FR')}</strong> unité
          {totalOrbit > 1 ? 's' : ''} en orbite
          {activeFleetsCount > 0
            ? ` · ${activeFleetsCount} flotte${activeFleetsCount > 1 ? 's' : ''} en vol`
            : ''}
        </div>
        <div className="hs-core__legend" aria-hidden="true">
          <span className="hs-core__legend-item">
            <span className="hs-core__dot hs-core__dot--sat" /> Satellites ({satellitesCount})
          </span>
          <span className="hs-core__legend-item">
            <span className="hs-core__dot hs-core__dot--def" /> Défenses ({defensesCount})
          </span>
          <span className="hs-core__legend-item">
            <span className="hs-core__dot hs-core__dot--ship" /> Vaisseaux ({shipsCount})
          </span>
        </div>
      </header>

      <svg
        viewBox="0 0 420 340"
        className="hs-core__svg"
        role="img"
        data-pings={radarKey}
        aria-label={`Orbite de ${planetName} [${coords}]`}
        onPointerDown={(ev) => {
          draggingRef.current = true;
          lastXRef.current = ev.clientX;
        }}
        onPointerMove={(ev) => {
          if (!draggingRef.current) return;
          const dx = ev.clientX - lastXRef.current;
          lastXRef.current = ev.clientX;
          yawRef.current += dx * 0.008;
          yawVelRef.current = dx * 0.06;
          setOrbit({ time: timeRef.current, yaw: yawRef.current });
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerLeave={() => {
          draggingRef.current = false;
        }}
        onClick={triggerPing}
      >
        <defs>
          <radialGradient id="hsPlanetGrad" cx="32%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#2e6799" />
            <stop offset="48%" stopColor="#0f2744" />
            <stop offset="88%" stopColor="#050e1c" />
            <stop offset="100%" stopColor="#02060e" />
          </radialGradient>
          <radialGradient id="hsAtmoGlow" cx="50%" cy="50%" r="50%">
            <stop offset="72%" stopColor="#4fd8ff" stopOpacity="0" />
            <stop offset="92%" stopColor="#4fd8ff" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#4fd8ff" stopOpacity="0" />
          </radialGradient>
        </defs>

        <ellipse
          cx={CX}
          cy={CY}
          rx={PLANET_R + 20}
          ry={(PLANET_R + 20) * 0.25}
          fill="none"
          stroke="#ffb547"
          strokeOpacity={0.18}
          strokeDasharray="3 5"
        />
        <ellipse
          cx={CX}
          cy={CY}
          rx={PLANET_R + 58}
          ry={(PLANET_R + 58) * 0.36}
          fill="none"
          stroke="#4fd8ff"
          strokeOpacity={0.14}
          strokeDasharray="4 7"
        />

        <g>{back.map((e) => renderEntity(e, true))}</g>

        <g
          style={{
            transformOrigin: `${CX}px ${CY}px`,
            transform: `scale(${pulseScale})`,
            transition: 'transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1)',
          }}
        >
          <circle cx={CX} cy={CY} r={PLANET_R + 14} fill="url(#hsAtmoGlow)" />
          <circle
            cx={CX}
            cy={CY}
            r={PLANET_R}
            fill="url(#hsPlanetGrad)"
            stroke="#4fd8ff"
            strokeOpacity={0.45}
            strokeWidth={1.5}
          />
          <rect
            x={CX - 72}
            y={CY - 12}
            width={144}
            height={24}
            rx={12}
            fill="rgba(5,12,24,0.85)"
            stroke="#4fd8ff"
            strokeOpacity={0.55}
          />
          <text
            x={CX}
            y={CY + 4}
            textAnchor="middle"
            fill="#f1f5f9"
            fontSize={11}
            fontFamily="'JetBrains Mono', monospace"
          >
            {planetName} [{coords}]
          </text>
        </g>

        {radarKey > 0 ? (
          <circle
            key={radarKey}
            cx={CX}
            cy={CY}
            r={PLANET_R}
            fill="none"
            stroke="#4fd8ff"
            strokeWidth={2}
            className="hs-core__radar"
          />
        ) : null}

        <g>{front.map((e) => renderEntity(e, false))}</g>
      </svg>
    </section>
  );
};
