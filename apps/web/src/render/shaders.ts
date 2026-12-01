/**
 * Shaders GLSL maison : 0 téléchargement réseau, 100 % procédural.
 * - Planètes (5 archétypes + atmosphère Fresnel + lumières nocturnes)
 * - Soleil (plasma animé + corona)
 * - Bouclier énergétique (grille hexagonale + onde d'impact Fresnel)
 * - Fond étoilé & nébuleuse (bleu nuit / cyan / ambre)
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
  for (int i = 0; i < 4; i++) {
    v += a * noise3(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}
`;

const PLANET_PALETTES: Record<
  PlanetArchetype,
  { low: number; mid: number; high: number; atmo: number; bands: number }
> = {
  terrestrial: { low: 0x0a2540, mid: 0x1c5d4c, high: 0x7a6a53, atmo: 0x4fd8ff, bands: 0.0 },
  ocean: { low: 0x061b33, mid: 0x0e4d78, high: 0x4aa3b8, atmo: 0x6ce5ff, bands: 0.0 },
  desert: { low: 0x4a2511, mid: 0x9c5a2c, high: 0xd9a05b, atmo: 0xffb547, bands: 0.15 },
  ice: { low: 0x1c344d, mid: 0x6ea6c4, high: 0xdff4ff, atmo: 0x9be7ff, bands: 0.0 },
  gas: { low: 0x1a2847, mid: 0x3b638c, high: 0xc29563, atmo: 0x7dd3fc, bands: 1.0 },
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
      uInhabited: { value: inhabited ? 1.0 : 0.0 },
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
      uniform float uInhabited;

      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;

      ${NOISE_GLSL}

      void main() {
        vec3 p = vLocalPos * 2.6 + vec3(uSeed * 3.1, uSeed * 1.7, 0.0);
        if (uBands > 0.5) {
          p = vec3(vLocalPos.x * 1.2, vLocalPos.y * 8.0, vLocalPos.z * 1.2) + vec3(uTime * 0.02, uSeed, 0.0);
        }
        float h = fbm(p);
        vec3 baseCol = mix(uColorLow, uColorMid, smoothstep(0.32, 0.58, h));
        baseCol = mix(baseCol, uColorHigh, smoothstep(0.60, 0.84, h));

        float ndl = dot(vNormalWorld, uLightDir);
        float diffuse = smoothstep(-0.12, 0.85, ndl);
        vec3 color = baseCol * (0.10 + 0.95 * diffuse);

        // Lumières nocturnes sur la face ombre si planète colonisée
        if (uInhabited > 0.5 && ndl < 0.08) {
          float nightMask = smoothstep(0.08, -0.25, ndl);
          float landMask = smoothstep(0.48, 0.62, h);
          float cities = smoothstep(0.74, 0.86, noise3(vLocalPos * 28.0 + uSeed));
          color += vec3(1.0, 0.72, 0.32) * cities * landMask * nightMask * 0.9;
        }

        // Diffusion atmosphérique Fresnel
        float fresnel = pow(1.0 - max(0.0, dot(vNormalWorld, vViewDir)), 3.2);
        color += uAtmoColor * fresnel * (0.32 + 0.65 * max(0.0, ndl + 0.25));

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

export function createSunMaterial(colorHex = 0xffc875): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(0xfff5d6) },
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
        float n = fbm(vPos * 4.5 + vec3(uTime * 0.12, -uTime * 0.08, uTime * 0.05));
        float rim = pow(1.0 - max(0.0, dot(vNormal, vViewDir)), 2.0);
        vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.25, 0.8, n));
        col += uEdgeColor * rim * 1.1;
        gl_FragColor = vec4(col, 1.0);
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
        float fresnel = pow(1.0 - abs(dot(vNormal, vViewDir)), 2.4);
        float impactDot = max(0.0, dot(vLocalDir, normalize(uHitDir)));
        float ripple = sin(impactDot * 28.0 - uTime * 14.0) * 0.5 + 0.5;
        float impactSpot = pow(impactDot, 5.0) * uHitIntensity * (0.7 + 0.3 * ripple);
        float grid = abs(sin(vLocalDir.x * 24.0) * sin(vLocalDir.y * 24.0));
        float alpha = (fresnel * 0.25 + impactSpot * 0.85) * (0.75 + 0.25 * grid);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * (1.1 + impactSpot * 1.2), min(0.9, alpha));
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
        vec3 base = vec3(0.015, 0.032, 0.068);
        float n1 = fbm(vDir * 2.5 + vec3(0.0, uTime * 0.002, 0.0));
        float n2 = fbm(vDir * 5.0 + vec3(4.2, 1.3, 0.0));
        vec3 teal = vec3(0.03, 0.16, 0.24) * smoothstep(0.45, 0.82, n1);
        vec3 amber = vec3(0.18, 0.09, 0.03) * smoothstep(0.62, 0.90, n2) * 0.45;
        float stars = pow(hash31(floor(vDir * 320.0)), 22.0) * 1.4;
        vec3 col = base + teal + amber + vec3(0.8, 0.92, 1.0) * stars;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
