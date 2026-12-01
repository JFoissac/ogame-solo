import { useEffect, useRef, type JSX } from 'react';
import type * as ThreeTypes from 'three';
import type { Points, WebGLRenderer } from 'three';

/**
 * Fond spatial animé (three.js) : nébuleuse fournie en couche CSS sous le
 * canvas, champ d'étoiles en parallaxe et planète lointaine.
 *
 * Contraintes tenues ici :
 * - décor purement visuel : aria-hidden, aucun focus, aucun son ;
 * - écriture d'image plafonnée (dpr ≤ 1,75) et scène légère (un Points, une
 *   sphère, aucun post-traitement) ;
 * - animation coupée quand l'onglet est caché ;
 * - `html[data-motion='reduced']` ou prefers-reduced-motion : rendu unique
 *   statique, aucune boucle ;
 * - sans WebGL : le composant ne rend rien, la nébuleuse CSS reste visible.
 */
export function Background3D(): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    let disposed = false;
    let frame = 0;
    let renderer: WebGLRenderer | null = null;
    let onVisibility: (() => void) | null = null;
    let onPointer: ((event: PointerEvent) => void) | null = null;

    const prefersReduced =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : true;
    const reduced = document.documentElement.dataset['motion'] === 'reduced' || prefersReduced;

    const boot = async (): Promise<void> => {
      // Sans WebGL (poste verrouillé, VM, test), on ne charge même pas three :
      // la nébuleuse CSS reste le fond et rien ne casse au montage.
      const probe = document.createElement('canvas');
      const hasWebgl = probe.getContext('webgl2') !== null || probe.getContext('webgl') !== null;
      if (!hasWebgl) return;
      let THREE: typeof ThreeTypes;
      try {
        THREE = await import('three');
      } catch {
        return;
      }
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
      camera.position.set(0, 0, 12);

      try {
        renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'low-power' });
      } catch {
        renderer = null;
        return; // pas de WebGL : le fond CSS suffit
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
      renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
      host.appendChild(renderer.domElement);

      // Champ d'étoiles : trois profondeurs pour une parallaxe douce.
      const layers: { points: Points; depth: number }[] = [];
      const makeStars = (count: number, spread: number, size: number, z: number): void => {
        const positions = new Float32Array(count * 3);
        for (let i = 0; i < count; i += 1) {
          positions[i * 3] = (Math.random() - 0.5) * spread;
          positions[i * 3 + 1] = (Math.random() - 0.5) * spread * 0.7;
          positions[i * 3 + 2] = -z + (Math.random() - 0.5) * 6;
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const material = new THREE.PointsMaterial({
          color: 0xbfe9ff,
          size,
          sizeAttenuation: true,
          transparent: true,
          opacity: z > 8 ? 0.55 : 0.85,
          depthWrite: false,
        });
        const points = new THREE.Points(geometry, material);
        scene.add(points);
        layers.push({ points, depth: z });
      };
      makeStars(900, 42, 0.035, 14);
      makeStars(420, 34, 0.05, 9);
      makeStars(160, 26, 0.08, 5);

      // Planète : disque sombre cerclé d'une lumière rasante, hors du centre.
      const planet = new THREE.Mesh(
        new THREE.SphereGeometry(2.6, 40, 28),
        new THREE.MeshBasicMaterial({ color: 0x0e2233 }),
      );
      planet.position.set(7.4, -3.4, -6);
      scene.add(planet);
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(2.62, 3.05, 64),
        new THREE.MeshBasicMaterial({ color: 0x2f8fa5, transparent: true, opacity: 0.28, side: THREE.DoubleSide }),
      );
      halo.position.copy(planet.position);
      halo.rotation.x = Math.PI / 2.35;
      scene.add(halo);

      const resize = (): void => {
        const width = window.innerWidth;
        const height = window.innerHeight;
        renderer?.setSize(width, height, false);
        camera.aspect = width / Math.max(1, height);
        camera.updateProjectionMatrix();
      };
      resize();
      window.addEventListener('resize', resize);

      let pointerX = 0;
      let pointerY = 0;
      onPointer = (event: PointerEvent): void => {
        pointerX = (event.clientX / window.innerWidth - 0.5) * 2;
        pointerY = (event.clientY / window.innerHeight - 0.5) * 2;
      };
      window.addEventListener('pointermove', onPointer, { passive: true });

      const draw = (): void => {
        camera.position.x += (pointerX * 0.35 - camera.position.x) * 0.02;
        camera.position.y += (-pointerY * 0.22 - camera.position.y) * 0.02;
        camera.lookAt(0, 0, 0);
        renderer?.render(scene, camera);
      };

      if (reduced) {
        draw();
        return; // image fixe : aucune boucle, aucune consommation GPU continue
      }

      let last = performance.now();
      const loop = (now: number): void => {
        if (disposed) return;
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        for (const layer of layers) {
          layer.points.rotation.y += dt * 0.006 * (14 / layer.depth);
          layer.points.rotation.x = Math.sin(now / 24000) * 0.03;
        }
        planet.rotation.y += dt * 0.02;
        draw();
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);

      onVisibility = (): void => {
        if (document.hidden) {
          cancelAnimationFrame(frame);
          frame = 0;
        } else if (!disposed && frame === 0) {
          last = performance.now();
          frame = requestAnimationFrame(loop);
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
    };

    void boot();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      if (onVisibility !== null) document.removeEventListener('visibilitychange', onVisibility);
      if (onPointer !== null) window.removeEventListener('pointermove', onPointer);
      host.replaceChildren();
      renderer?.dispose();
    };
  }, []);

  return <div ref={hostRef} className="bg3d" aria-hidden="true" data-testid="bg3d" />;
}
