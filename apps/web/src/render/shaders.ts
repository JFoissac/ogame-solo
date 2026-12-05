/**
 * Shaders GLSL haute qualité inspirés d'Elite Dangerous (100 % procédural).
 * - Planètes : 5 archétypes, relief fBm, reflets océaniques, lumières nocturnes,
 *   diffusion atmosphérique Rayleigh/Fresnel.
 * - Nuages rotatifs & anneaux planétaires translucides.
 * - Étoiles : granulation plasma animée + couronne solaire volumétrique.
 * - Bouclier énergétique : grille hexagonale + onde d'impact localisée.
 * - Skybox galactique : bande de Voie Lactée, nuages de poussière ambre/cyan,
 *   étoiles multi-échelles scintillantes.
 */

import * as THREE from 'three';
import type { PlanetArchetype } from './contracts';

const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise3(p);
    p *= 2.04;
    a *= 0.5;
  }
  return v;
}
`;

const PLANET_PALETTES: Record<
  PlanetArchetype,
  { low: number; mid: number; high: number; atmo: number; bands: number; oceanSpec: number }
> = {
  terrestrial: { low: 0x07213c, mid: 0x1e6049, high: 0x8d7b62, atmo: 0x52dcff, bands: 0.0, oceanSpec: 0.65 },
  ocean: { low: 0x041830, mid: 0x0b4c7c, high: 0x56b6cc, atmo: 0x6ce5ff, bands: 0.0, oceanSpec: 0.9 },
  desert: { low: 0x45200e, mid: 0xa65f2a, high: 0xe3ac68, atmo: 0xffb347, bands: 0.15, oceanSpec: 0.05 },
  ice: { low: 0x162e47, mid: 0x6aa7c9, high: 0xe8f7ff, atmo: 0xa6ecff, bands: 0.0, oceanSpec: 0.4 },
  gas: { low: 0x1f2b4a, mid: 0x587aa1, high: 0xd69f66, atmo: 0x8cd6ff, bands: 1.0, oceanSpec: 0.0 },
};

export function createPlanetMaterial(
  archetype: PlanetArchetype,
  inhabited: boolean,
  seed = 1.0,
): THREE.ShaderMaterial {
  const pal = PLANET_PALETTES[archetype];
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uLightDir: { value: new THREE.Vector3(0.8, 0.35, 0.5).normalize() },
      uColorLow: { value: new THREE.Color(pal.low) },
      uColorMid: { value: new THREE.Color(pal.mid) },
      uColorHigh: { value: new THREE.Color(pal.high) },
      uAtmoColor: { value: new THREE.Color(pal.atmo) },
      uBands: { value: pal.bands },
      uOceanSpec: { value: pal.oceanSpec },
      uInhabited: { value: inhabited ? 1.0 : 0.0 },
      uPolar: { value: 0.65 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;

      void main() {
        vLocalPos = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform vec3 uLightDir;
      uniform vec3 uColorLow;
      uniform vec3 uColorMid;
      uniform vec3 uColorHigh;
      uniform vec3 uAtmoColor;
      uniform float uBands;
      uniform float uOceanSpec;
      uniform float uInhabited;
      uniform float uPolar;

      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;

      ${NOISE_GLSL}

      void main() {
        vec3 p = vLocalPos * 2.8 + vec3(uSeed * 3.1, uSeed * 1.7, 0.0);
        if (uBands > 0.5) {
          float swirl = fbm(vLocalPos * 3.5 + vec3(uTime * 0.015, uSeed, 0.0));
          p = vec3(vLocalPos.x * 1.1 + swirl * 0.45, vLocalPos.y * 9.5 + swirl * 1.2, vLocalPos.z * 1.1);
        }
        float h = fbm(p);
        vec3 baseCol = mix(uColorLow, uColorMid, smoothstep(0.34, 0.56, h));
        baseCol = mix(baseCol, uColorHigh, smoothstep(0.58, 0.82, h));

        // Calottes polaires subtiles sur planètes telluriques/océaniques
        if (uBands < 0.2) {
          float polar = smoothstep(0.76, 0.94, abs(vLocalPos.y) + (h - 0.5) * 0.18);
          baseCol = mix(baseCol, vec3(0.86, 0.93, 0.98), polar * uPolar);
        }

        float ndl = dot(vNormalWorld, uLightDir);
        float diffuse = smoothstep(-0.10, 0.88, ndl);
        vec3 color = baseCol * (0.08 + 0.98 * diffuse);

        // Reflet spéculaire sur les océans
        if (uOceanSpec > 0.05 && ndl > 0.0) {
          float waterMask = 1.0 - smoothstep(0.36, 0.50, h);
          vec3 halfVec = normalize(uLightDir + vViewDir);
          float spec = pow(max(0.0, dot(vNormalWorld, halfVec)), 36.0);
          color += vec3(0.85, 0.95, 1.0) * spec * waterMask * uOceanSpec * 0.75;
        }

        // Lumières de cités nocturnes si colonisée
        if (uInhabited > 0.5 && ndl < 0.08) {
          float nightMask = smoothstep(0.08, -0.22, ndl);
          float landMask = smoothstep(0.46, 0.60, h);
          float cities = smoothstep(0.72, 0.85, noise3(vLocalPos * 32.0 + uSeed));
          color += vec3(1.0, 0.68, 0.28) * cities * landMask * nightMask * 1.15;
        }

        // Terminateur chaud + diffusion atmosphérique Rayleigh/Fresnel
        float terminator = exp(-pow(ndl * 6.0, 2.0)) * 0.25;
        float fresnel = pow(1.0 - max(0.0, dot(vNormalWorld, vViewDir)), 3.0);
        color += uAtmoColor * fresnel * (0.35 + 0.85 * max(0.0, ndl + 0.28));
        color += vec3(1.0, 0.45, 0.2) * terminator * fresnel * 0.45;

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

export function createCloudLayerMaterial(seed = 1.0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uLightDir: { value: new THREE.Vector3(0.8, 0.35, 0.5).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = normalize(position);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform vec3 uLightDir;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;
      ${NOISE_GLSL}
      void main() {
        float c = fbm(vLocalPos * 3.8 + vec3(uTime * 0.015, uSeed * 2.1, -uTime * 0.01));
        float alpha = smoothstep(0.52, 0.78, c) * 0.48;
        if (alpha < 0.02) discard;
        float ndl = smoothstep(-0.12, 0.8, dot(vNormalWorld, uLightDir));
        vec3 col = vec3(0.92, 0.96, 1.0) * (0.12 + 0.95 * ndl);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createPlanetRingMaterial(colorHex = 0xc8b08a): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPos;
      void main() {
        vUv = uv;
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vPos;
      void main() {
        float r = length(vPos.xy);
        float bands = 0.55 + 0.45 * sin(r * 28.0) * sin(r * 11.0 + 1.3);
        float gap = smoothstep(0.06, 0.14, abs(fract(r * 0.45) - 0.5));
        float edge = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));
        float alpha = bands * gap * edge * 0.58;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(uColor * (0.8 + 0.4 * bands), alpha);
      }
    `,
  });
}

export function createSunMaterial(colorHex = 0xffc875): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(0xfff9e6) },
      uEdgeColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vPos;
      varying vec3 vViewDir;
      void main() {
        vPos = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec3 vNormal;
      varying vec3 vPos;
      varying vec3 vViewDir;

      ${NOISE_GLSL}

      void main() {
        float n1 = fbm(vPos * 5.2 + vec3(uTime * 0.14, -uTime * 0.09, uTime * 0.06));
        float n2 = fbm(vPos * 11.0 - vec3(uTime * 0.18, uTime * 0.11, 0.0));
        float spots = smoothstep(0.28, 0.78, n1 * 0.65 + n2 * 0.35);
        float rim = pow(1.0 - max(0.0, dot(vNormal, vViewDir)), 1.8);
        vec3 col = mix(uEdgeColor * 0.9, uCoreColor * 1.35, spots);
        col += uEdgeColor * rim * 1.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function createStarCoronaMaterial(colorHex = 0xffb85c): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      ${NOISE_GLSL}
      void main() {
        float viewDot = abs(dot(vNormal, vViewDir));
        float glow = pow(viewDot, 2.8);
        float flare = 0.78 + 0.22 * fbm(vPos * 4.0 + vec3(uTime * 0.2, -uTime * 0.15, 0.0));
        float alpha = glow * flare * 0.75;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * 1.4, alpha);
      }
    `,
  });
}

export function createShieldMaterial(colorHex = 0x4fd8ff): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uHitIntensity: { value: 0 },
      uHitDir: { value: new THREE.Vector3(1, 0, 0) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalDir;
      varying vec3 vViewDir;
      void main() {
        vLocalDir = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uHitIntensity;
      uniform vec3 uHitDir;
      varying vec3 vNormal;
      varying vec3 vLocalDir;
      varying vec3 vViewDir;

      void main() {
        float fresnel = pow(1.0 - abs(dot(vNormal, vViewDir)), 2.5);
        float impactDot = max(0.0, dot(vLocalDir, normalize(uHitDir)));
        float ripple = sin(impactDot * 32.0 - uTime * 18.0) * 0.5 + 0.5;
        float impactSpot = pow(impactDot, 4.5) * uHitIntensity * (0.7 + 0.3 * ripple);
        float hex = abs(sin(vLocalDir.x * 26.0 + vLocalDir.z * 14.0) * sin(vLocalDir.y * 26.0));
        float alpha = (fresnel * 0.22 + impactSpot * 0.95) * (0.72 + 0.28 * hex);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * (1.2 + impactSpot * 1.6), min(0.95, alpha));
      }
    `,
  });
}

export function createNebulaBackdropMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vDir;
      ${NOISE_GLSL}
      void main() {
        // Fond quasi noir, poussière de galaxie à peine bleue. Les étoiles sont
        // des Points ronds à part (createStarfield) : aucune cellule carrée ici.
        vec3 base = vec3(0.004, 0.006, 0.011);
        float plane = abs(vDir.y * 0.86 + vDir.x * 0.35 - vDir.z * 0.22);
        float milkyBand = exp(-plane * 7.5);
        float dust = fbm(vDir * 3.6 + vec3(1.5, uTime * 0.001, 2.3));
        float darkLane = smoothstep(0.38, 0.72, fbm(vDir * 7.0 + vec3(5.2, 0.4, 1.1)));

        vec3 bandGlow = vec3(0.030, 0.036, 0.050) * milkyBand * smoothstep(0.30, 0.85, dust) * (1.0 - darkLane * 0.8);
        vec3 coldDust = vec3(0.006, 0.014, 0.026) * smoothstep(0.50, 0.90, fbm(vDir * 2.5 + vec3(0.0, uTime * 0.002, 0.0)));

        vec3 col = base + bandGlow + coldDust;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Champ d'étoiles de fond : disques ronds anti-aliasés de 0,8 à 2,6 px écran
 * (taille fixe, sans atténuation), couleur selon la température, densité
 * plus forte le long du plan galactique. Un seul draw call.
 */
export function createStarfield(count: number, radius: number, pixelRatio: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  // PRNG déterministe : même ciel à chaque montage.
  let seed = 0x9e3779b9;
  const rand = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const cold = new THREE.Color(0xcad8ff);
  const white = new THREE.Color(0xf4f1ea);
  const warm = new THREE.Color(0xffc58a);
  const tmp = new THREE.Color();
  const dir = new THREE.Vector3();
  const bandNormal = new THREE.Vector3(0.35, 0.86, -0.22).normalize();
  for (let i = 0; i < count; i += 1) {
    // Rejet : 55 % des étoiles tirées près du plan de la Voie lactée.
    for (;;) {
      dir.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
      const len = dir.length();
      if (len < 0.05 || len > 1) continue;
      dir.divideScalar(len);
      if (rand() < 0.45 || Math.abs(dir.dot(bandNormal)) < 0.22) break;
    }
    positions.set([dir.x * radius, dir.y * radius, dir.z * radius], i * 3);
    const temp = rand();
    if (temp < 0.35) tmp.copy(cold).lerp(white, temp / 0.35);
    else tmp.copy(white).lerp(warm, (temp - 0.35) / 0.65);
    // Loi de puissance : beaucoup d'étoiles faibles, très peu de brillantes.
    const mag = Math.pow(rand(), 3.2);
    const intensity = 0.28 + mag * 0.72;
    colors.set([tmp.r * intensity, tmp.g * intensity, tmp.b * intensity], i * 3);
    sizes[i] = 0.8 + mag * 1.8;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uPixelRatio: { value: pixelRatio } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vSize;
      void main() {
        vColor = color;
        vSize = aSize * uPixelRatio;
        // Marge de 2 px pour l'anti-aliasing du bord du disque.
        gl_PointSize = vSize + 2.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vSize;
      void main() {
        float d = length(gl_PointCoord - 0.5) * (vSize + 2.0);
        float r = vSize * 0.5;
        float a = 1.0 - smoothstep(r - 0.75, r + 0.75, d);
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor * a, a);
      }
    `,
    vertexColors: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -1;
  return points;
}
