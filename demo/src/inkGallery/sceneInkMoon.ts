import * as THREE from 'three';
import { getInkGalleryColors, type InkGalleryPalette, type InkPrototypeHandle } from './inkTypes';

interface CloudBankEntry {
  group: THREE.Group;
  surfaceMaterials: THREE.ShaderMaterial[];
  outlineMaterials: THREE.ShaderMaterial[];
  mistMaterials: THREE.ShaderMaterial[];
  basePos: THREE.Vector3;
  driftAmpX: number;
  floatAmpY: number;
  speed: number;
  phase: number;
}

interface PinePadEntry {
  group: THREE.Group;
  materials: THREE.ShaderMaterial[];
  baseRotZ: number;
  swayPhase: number;
}

interface InkBirdEntry {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  material: THREE.ShaderMaterial;
  baseOffset: THREE.Vector3;
  speed: number;
  phase: number;
  flapSpeed: number;
  scale: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2JS(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2JS(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2JS(ix, iz, seed);
  const b = hash2JS(ix + 1, iz, seed);
  const c = hash2JS(ix, iz + 1, seed);
  const d = hash2JS(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function ridgedFbm2JS(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = noise2JS(x * freq, z * freq, seed + o * 19.3);
    const ridge = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.08;
  }
  return sum / (norm || 1);
}

/**
 * Averages normals across coincident vertices into `aSmoothNormal` for seamless
 * BackSide brush outlines, plus normalized elevation `aNormY` in [0, 1].
 */
function prepareInkGeometry(
  geo: THREE.BufferGeometry,
  normYMin?: number,
  normYMax?: number,
): THREE.BufferGeometry {
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const count = posAttr.count;

  const accum = new Map<string, [number, number, number]>();
  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = `${Math.round(x * 1e4)}_${Math.round(y * 1e4)}_${Math.round(z * 1e4)}`;
    let sum = accum.get(key);
    if (!sum) {
      sum = [0, 0, 0];
      accum.set(key, sum);
    }
    sum[0] += normAttr.getX(i);
    sum[1] += normAttr.getY(i);
    sum[2] += normAttr.getZ(i);
  }

  const smoothArr = new Float32Array(count * 3);
  const normYArr = new Float32Array(count);
  const hasRange = normYMin !== undefined && normYMax !== undefined && normYMax > normYMin;
  const span = hasRange ? normYMax! - normYMin! : 1;

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = `${Math.round(x * 1e4)}_${Math.round(y * 1e4)}_${Math.round(z * 1e4)}`;
    const sum = accum.get(key)!;
    const len = Math.hypot(sum[0], sum[1], sum[2]) || 1;
    smoothArr[i * 3] = sum[0] / len;
    smoothArr[i * 3 + 1] = sum[1] / len;
    smoothArr[i * 3 + 2] = sum[2] / len;

    normYArr[i] = hasRange ? clamp((y - normYMin!) / span, 0, 1) : 1.0;
  }

  geo.setAttribute('aSmoothNormal', new THREE.BufferAttribute(smoothArr, 3));
  geo.setAttribute('aNormY', new THREE.BufferAttribute(normYArr, 1));
  return geo;
}

// ============================================================================
// GLSL SHADER LIBRARY (WebGL1/WebGL2-safe, sRGB-accurate)
// ============================================================================

const GLSL_NOISE = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise2(p);
    p = rot * p * 2.04 + vec2(13.1, 7.7);
    a *= 0.5;
  }
  return v;
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise3(p);
    p = p * 2.06 + vec3(11.3, 5.7, 19.1);
    a *= 0.5;
  }
  return v;
}
`;

// ============================================================================
// PROCEDURAL 2048x1024 (2:1 EQUIRECTANGULAR) SONG INK-WASH LUNAR MAPS
// ============================================================================

let cachedLunarAlbedoCanvas: HTMLCanvasElement | null = null;
let cachedLunarHeightCanvas: HTMLCanvasElement | null = null;

function paintLunarCanvases(
  albedoCanvas: HTMLCanvasElement,
  heightCanvas: HTMLCanvasElement,
): void {
  const W = 1024;
  const H = 512;
  albedoCanvas.width = W;
  albedoCanvas.height = H;
  heightCanvas.width = W;
  heightCanvas.height = H;

  const aCtx = albedoCanvas.getContext('2d');
  const hCtx = heightCanvas.getContext('2d');
  if (!aCtx || !hCtx) return;

  // 5 subtle Song sumi-ink tones (#fbf8f2 -> #eee9df -> #dad4c8 -> #bab3a5 -> #8a847a)
  const TONE_0 = '#fbf8f2';
  const TONE_1 = '#eee9df';
  const TONE_2 = '#dad4c8';
  const TONE_3 = '#bab3a5';
  const TONE_4 = '#8a847a';

  const hexToRgba = (hex: string, alpha: number): string => {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
  };

  const lonLatToPx = (lonDeg: number, latDeg: number): [number, number, number] => {
    const cx = (0.5 + lonDeg / 360) * W;
    const cy = (0.5 - latDeg / 180) * H;
    const hScale = 1 / Math.max(0.28, Math.cos((latDeg * Math.PI) / 180));
    return [cx, cy, hScale];
  };

  const traceOrganicBlob = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    seed: number,
    steps = 40,
    rough = 0.28,
  ) => {
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const n1 = noise2JS(ca * 1.9 + 3.1, sa * 1.9 + 1.7, seed);
      const n2 = noise2JS(ca * 4.3 - 1.4, sa * 4.3 + 2.6, seed + 13.7);
      const mod = 1 - rough * 0.42 + rough * (n1 * 0.68 + n2 * 0.32);
      const lx = ca * rx * mod;
      const ly = sa * ry * mod;
      const px = cx + lx * cosR - ly * sinR;
      const py = cy + lx * sinR + ly * cosR;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  const drawWrapped = (drawAt: (ox: number) => void) => {
    drawAt(0);
    drawAt(-W);
    drawAt(W);
  };

  // -------------------------------------------------------------------------
  // 1. Base Grounds: Song Xuan-paper Albedo + Neutral Highland Height (142)
  // -------------------------------------------------------------------------
  aCtx.fillStyle = TONE_0;
  aCtx.fillRect(0, 0, W, H);

  hCtx.fillStyle = 'rgb(142,142,142)';
  hCtx.fillRect(0, 0, W, H);

  // Broad atmospheric highland paper washes (Albedo)
  for (let i = 0; i < 32; i++) {
    const lon = (hash2JS(i, 1.3, 4.2) - 0.5) * 356;
    const lat = (hash2JS(i, 2.7, 8.9) - 0.5) * 148;
    const [cx, cy, hScale] = lonLatToPx(lon, lat);
    const r = 80 + hash2JS(i, 5.1, 2.3) * 135;
    drawWrapped((ox) => {
      const x = cx + ox;
      if (x + r * hScale < 0 || x - r * hScale > W) return;
      aCtx.save();
      aCtx.translate(x, cy);
      aCtx.scale(hScale, 1);
      const grad = aCtx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
      grad.addColorStop(0, hexToRgba(TONE_1, 0.30));
      grad.addColorStop(0.65, hexToRgba(TONE_1, 0.12));
      grad.addColorStop(1, hexToRgba(TONE_1, 0));
      aCtx.fillStyle = grad;
      aCtx.beginPath();
      aCtx.arc(0, 0, r, 0, Math.PI * 2);
      aCtx.fill();
      aCtx.restore();
    });
  }

  // Terraced highland plateaus on Height Canvas (rgb(156..178))
  for (let i = 0; i < 34; i++) {
    const lon = (hash2JS(i, 3.1, 17.6) - 0.5) * 356;
    const lat = (hash2JS(i, 4.4, 17.6) - 0.5) * 144;
    const [cx, cy, hScale] = lonLatToPx(lon, lat);
    const rx = (10 + hash2JS(i, 5.8, 17.6) * 18) * (W / 360) * hScale;
    const ry = (8 + hash2JS(i, 6.9, 17.6) * 14) * (H / 180);
    const rot = (hash2JS(i, 7.5, 17.6) - 0.5) * Math.PI;
    const val = Math.round(156 + hash2JS(i, 8.3, 17.6) * 22);
    drawWrapped((ox) => {
      const x = cx + ox;
      if (x + rx * 1.4 < 0 || x - rx * 1.4 > W) return;
      traceOrganicBlob(hCtx, x, cy, rx, ry, rot, 200 + i * 3.1, 32, 0.32);
      hCtx.fillStyle = `rgba(${val},${val},${val},0.52)`;
      hCtx.fill();
    });
  }

  // -------------------------------------------------------------------------
  // 2. Full-360° Lunar Maria & Far-Side Basins ([-180°, +180°])
  // -------------------------------------------------------------------------
  interface MariaSpec {
    lon: number;
    lat: number;
    rxDeg: number;
    ryDeg: number;
    rot: number;
    seed: number;
    depth: number;
    floorVal: number;
  }

  const mariaBasins: MariaSpec[] = [
    // Near-side: Oceanus Procellarum
    { lon: -48, lat: 28, rxDeg: 22, ryDeg: 18, rot: -0.32, seed: 11.1, depth: 0.86, floorVal: 94 },
    { lon: -43, lat: 6, rxDeg: 21, ryDeg: 22, rot: 0.22, seed: 12.4, depth: 0.94, floorVal: 90 },
    { lon: -36, lat: -12, rxDeg: 16, ryDeg: 15, rot: -0.18, seed: 13.7, depth: 0.80, floorVal: 96 },
    { lon: -56, lat: 14, rxDeg: 13, ryDeg: 15, rot: 0.14, seed: 14.2, depth: 0.78, floorVal: 98 },
    // Near-side: Mare Imbrium, Sinus Iridum & Mare Frigoris
    { lon: -19, lat: 34, rxDeg: 21, ryDeg: 19, rot: 0.16, seed: 21.3, depth: 0.98, floorVal: 86 },
    { lon: -32, lat: 44, rxDeg: 9.5, ryDeg: 7.5, rot: -0.36, seed: 22.8, depth: 0.84, floorVal: 94 },
    { lon: -5, lat: 56, rxDeg: 27, ryDeg: 7.5, rot: 0.08, seed: 23.5, depth: 0.74, floorVal: 102 },
    { lon: 22, lat: 54, rxDeg: 14, ryDeg: 6.0, rot: -0.10, seed: 24.1, depth: 0.70, floorVal: 105 },
    // Near-side: Mare Serenitatis & Lacus Somniorum
    { lon: 17, lat: 27, rxDeg: 16.5, ryDeg: 15, rot: -0.14, seed: 31.2, depth: 0.94, floorVal: 88 },
    { lon: 29, lat: 38, rxDeg: 9.5, ryDeg: 7, rot: 0.28, seed: 32.6, depth: 0.72, floorVal: 104 },
    // Near-side: Mare Tranquillitatis & Mare Vaporum
    { lon: 29, lat: 9, rxDeg: 17.5, ryDeg: 14.5, rot: 0.28, seed: 41.5, depth: 0.96, floorVal: 88 },
    { lon: 5, lat: 12, rxDeg: 11, ryDeg: 9, rot: -0.10, seed: 42.9, depth: 0.78, floorVal: 102 },
    // Near-side: Mare Crisium
    { lon: 56, lat: 17, rxDeg: 9.8, ryDeg: 8.6, rot: 0.12, seed: 51.4, depth: 0.96, floorVal: 86 },
    // Near-side: Mare Fecunditatis & Mare Nectaris
    { lon: 48, lat: -7, rxDeg: 13.5, ryDeg: 15.5, rot: -0.18, seed: 61.1, depth: 0.88, floorVal: 94 },
    { lon: 33, lat: -15, rxDeg: 10.5, ryDeg: 10, rot: 0.12, seed: 62.3, depth: 0.86, floorVal: 92 },
    // Near-side: Mare Nubium, Mare Cognitum & Mare Humorum
    { lon: -15, lat: -21, rxDeg: 16.5, ryDeg: 14, rot: 0.22, seed: 71.2, depth: 0.86, floorVal: 94 },
    { lon: -24, lat: -10, rxDeg: 10.5, ryDeg: 9.5, rot: -0.24, seed: 72.6, depth: 0.82, floorVal: 96 },
    { lon: -38, lat: -24, rxDeg: 10, ryDeg: 9.5, rot: 0.10, seed: 73.9, depth: 0.88, floorVal: 92 },
    // Limb & Far-side basins
    { lon: -95, lat: -19, rxDeg: 14.5, ryDeg: 14.5, rot: 0.08, seed: 81.2, depth: 0.64, floorVal: 104 }, // Mare Orientale outer basin
    { lon: -95, lat: -19, rxDeg: 7.4, ryDeg: 7.4, rot: 0.06, seed: 81.9, depth: 0.92, floorVal: 86 }, // Mare Orientale inner basalt
    { lon: 172, lat: -52, rxDeg: 32, ryDeg: 22, rot: 0.14, seed: 83.7, depth: 0.72, floorVal: 92 }, // South Pole–Aitken
    { lon: 148, lat: 27, rxDeg: 11, ryDeg: 10, rot: -0.20, seed: 82.4, depth: 0.90, floorVal: 88 }, // Mare Moscoviense
    { lon: -151, lat: -36, rxDeg: 12.5, ryDeg: 11.5, rot: 0.16, seed: 84.3, depth: 0.78, floorVal: 92 }, // Apollo
    { lon: -129, lat: 2, rxDeg: 14, ryDeg: 13.5, rot: -0.10, seed: 85.1, depth: 0.56, floorVal: 108 }, // Hertzsprung
    { lon: -157, lat: -4, rxDeg: 11, ryDeg: 10.5, rot: 0.08, seed: 86.4, depth: 0.52, floorVal: 110 }, // Korolev
    { lon: 141, lat: 6, rxDeg: 10.5, ryDeg: 10, rot: -0.12, seed: 87.8, depth: 0.54, floorVal: 108 }, // Mendeleev
    { lon: 129, lat: -20, rxDeg: 5.4, ryDeg: 5.2, rot: 0.05, seed: 88.6, depth: 0.98, floorVal: 84 }, // Tsiolkovskiy dark basalt floor
  ];

  // Pass 2a: Soft watercolor halo bleeds (Albedo) + outer basin depression (Height)
  for (const b of mariaBasins) {
    const [cx, cy, hScale] = lonLatToPx(b.lon, b.lat);
    const rx = (b.rxDeg / 360) * W * hScale;
    const ry = (b.ryDeg / 180) * H;
    const outerHeight = Math.min(114, b.floorVal + 18);

    drawWrapped((ox) => {
      const x = cx + ox;
      if (x + rx * 1.4 < 0 || x - rx * 1.4 > W) return;

      traceOrganicBlob(aCtx, x, cy, rx * 1.18, ry * 1.18, b.rot, b.seed, 40, 0.30);
      aCtx.fillStyle = hexToRgba(TONE_1, 0.46);
      aCtx.fill();

      traceOrganicBlob(aCtx, x + rx * 0.04, cy - ry * 0.03, rx * 0.98, ry * 0.98, b.rot, b.seed + 1.9, 40, 0.32);
      aCtx.fillStyle = hexToRgba(TONE_2, 0.48 * b.depth);
      aCtx.fill();

      traceOrganicBlob(hCtx, x, cy, rx * 1.04, ry * 1.04, b.rot, b.seed + 1.9, 36, 0.28);
      hCtx.fillStyle = `rgba(${outerHeight},${outerHeight},${outerHeight},0.68)`;
      hCtx.fill();
    });
  }

  // Pass 2b: Deeper settled ink pools + watercolor drying edge (水痕) & sunken mare floor
  for (const b of mariaBasins) {
    const [cx, cy, hScale] = lonLatToPx(b.lon, b.lat);
    const rx = (b.rxDeg / 360) * W * hScale;
    const ry = (b.ryDeg / 180) * H;

    drawWrapped((ox) => {
      const x = cx + ox;
      if (x + rx * 1.3 < 0 || x - rx * 1.3 > W) return;

      traceOrganicBlob(aCtx, x - rx * 0.05, cy + ry * 0.04, rx * 0.80, ry * 0.78, b.rot + 0.12, b.seed + 4.3, 38, 0.34);
      aCtx.fillStyle = hexToRgba(TONE_3, 0.46 * b.depth);
      aCtx.fill();

      traceOrganicBlob(aCtx, x + rx * 0.07, cy + ry * 0.06, rx * 0.54, ry * 0.50, b.rot - 0.15, b.seed + 7.7, 32, 0.38);
      aCtx.fillStyle = hexToRgba(TONE_4, 0.28 * b.depth);
      aCtx.fill();

      // Delicate watercolor drying rim ("水痕")
      traceOrganicBlob(aCtx, x, cy, rx * 0.94, ry * 0.94, b.rot, b.seed + 1.9, 40, 0.32);
      aCtx.strokeStyle = hexToRgba(TONE_4, 0.20 * b.depth);
      aCtx.lineWidth = 1.8;
      aCtx.stroke();

      // Sunken lowland basin floor on Height Canvas (rgb(84..110))
      traceOrganicBlob(hCtx, x, cy, rx * 0.84, ry * 0.82, b.rot + 0.08, b.seed + 4.3, 34, 0.30);
      hCtx.fillStyle = `rgba(${b.floorVal},${b.floorVal},${b.floorVal},0.82)`;
      hCtx.fill();
    });
  }

  // -------------------------------------------------------------------------
  // 3. Poetic Guihua (桂影) Osmanthus Ink-Mottling (Near-Side + Far-Side)
  // -------------------------------------------------------------------------
  const guihuaClusters = [
    { lon: -20, lat: 32, span: 19, seed: 101 },
    { lon: -42, lat: 8, span: 20, seed: 102 },
    { lon: 18, lat: 25, span: 15, seed: 103 },
    { lon: 29, lat: 8, span: 16, seed: 104 },
    { lon: -16, lat: -19, span: 14, seed: 105 },
    { lon: -95, lat: -19, span: 12, seed: 106 },
    { lon: 148, lat: 27, span: 11, seed: 107 },
    { lon: 172, lat: -50, span: 22, seed: 108 },
    { lon: -151, lat: -36, span: 12, seed: 109 },
  ];

  for (const gc of guihuaClusters) {
    const [cx, cy, hScale] = lonLatToPx(gc.lon, gc.lat);
    const pxSpan = (gc.span / 180) * H;

    for (let k = 0; k < 12; k++) {
      const a0 = hash2JS(k, 1.1, gc.seed) * Math.PI * 2;
      const dist0 = hash2JS(k, 2.3, gc.seed) * pxSpan * 0.35;
      const sx = cx + Math.cos(a0) * dist0 * hScale;
      const sy = cy + Math.sin(a0) * dist0;
      const len = pxSpan * (0.28 + hash2JS(k, 3.7, gc.seed) * 0.46);
      const bend = (hash2JS(k, 4.9, gc.seed) - 0.5) * 0.9;
      const ex = sx + Math.cos(a0 + bend) * len * hScale;
      const ey = sy + Math.sin(a0 + bend) * len;
      const ctrlX = (sx + ex) * 0.5 + (hash2JS(k, 6.1, gc.seed) - 0.5) * 26 * hScale;
      const ctrlY = (sy + ey) * 0.5 + (hash2JS(k, 7.3, gc.seed) - 0.5) * 26;

      const isPaleHighlight = k % 3 === 0;
      drawWrapped((ox) => {
        const minX = Math.min(sx, ex, ctrlX) + ox;
        const maxX = Math.max(sx, ex, ctrlX) + ox;
        if (maxX + 24 < 0 || minX - 24 > W) return;

        aCtx.beginPath();
        aCtx.moveTo(sx + ox, sy);
        aCtx.quadraticCurveTo(ctrlX + ox, ctrlY, ex + ox, ey);
        aCtx.strokeStyle = isPaleHighlight
          ? hexToRgba(TONE_0, 0.26)
          : hexToRgba(TONE_4, 0.20);
        aCtx.lineWidth = isPaleHighlight ? 2.6 : 2.0;
        aCtx.lineCap = 'round';
        aCtx.stroke();

        for (let m = 0; m < 5; m++) {
          const t = (m + 0.5) / 5;
          const bx = (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * ctrlX + t * t * ex;
          const by = (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * ctrlY + t * t * ey;
          const jx = (hash2JS(k * 7 + m, 8.2, gc.seed) - 0.5) * 16 * hScale;
          const jy = (hash2JS(k * 7 + m, 9.4, gc.seed) - 0.5) * 16;
          const rad = 2.2 + hash2JS(k * 7 + m, 10.6, gc.seed) * 4.8;
          aCtx.fillStyle = isPaleHighlight
            ? hexToRgba(TONE_1, 0.24)
            : hexToRgba(TONE_3, 0.26);
          aCtx.beginPath();
          aCtx.ellipse(bx + jx + ox, by + jy, rad * hScale, rad, 0, 0, Math.PI * 2);
          aCtx.fill();
        }
      });
    }
  }

  // -------------------------------------------------------------------------
  // 4. Mountain Chains (Apennines, Caucasus, Alps, Jura, Carpathians,
  //    Altai Scarp, Orientale Rook/Cordillera) — Albedo Highlights + Height Ridges
  // -------------------------------------------------------------------------
  interface MountainArcSpec {
    lon0: number;
    lat0: number;
    lon1: number;
    lat1: number;
    bendLon: number;
    bendLat: number;
    width: number;
    heightVal: number;
    seed: number;
  }

  const mountainArcs: MountainArcSpec[] = [
    // Apennines
    { lon0: -9, lat0: 14, lon1: 4, lat1: 28, bendLon: -1, bendLat: 20, width: 11, heightVal: 236, seed: 201 },
    // Caucasus
    { lon0: 5, lat0: 30, lon1: 12, lat1: 41, bendLon: 8, bendLat: 36, width: 9.5, heightVal: 230, seed: 202 },
    // Alps
    { lon0: -7, lat0: 44, lon1: 6, lat1: 50, bendLon: 0, bendLat: 48, width: 9.0, heightVal: 224, seed: 203 },
    // Jura (Sinus Iridum rim)
    { lon0: -38, lat0: 41, lon1: -26, lat1: 48, bendLon: -33, bendLat: 46, width: 8.0, heightVal: 222, seed: 204 },
    // Carpathians
    { lon0: -28, lat0: 14, lon1: -14, lat1: 16, bendLon: -21, bendLat: 16, width: 8.0, heightVal: 214, seed: 205 },
    // Altai Scarp
    { lon0: 18, lat0: -30, lon1: 28, lat1: -18, bendLon: 22, bendLat: -24, width: 8.5, heightVal: 220, seed: 206 },
    // Mare Orientale Inner Rook Ring
    { lon0: -106, lat0: -12, lon1: -105, lat1: -27, bendLon: -109, bendLat: -19, width: 7.5, heightVal: 228, seed: 207 },
    { lon0: -85, lat0: -12, lon1: -85, lat1: -27, bendLon: -82, bendLat: -19, width: 7.5, heightVal: 228, seed: 208 },
    // Mare Orientale Outer Cordillera Ring
    { lon0: -108, lat0: -7, lon1: -82, lat1: -8, bendLon: -95, bendLat: -4, width: 9.5, heightVal: 242, seed: 209 },
    { lon0: -108, lat0: -31, lon1: -82, lat1: -31, bendLon: -95, bendLat: -35, width: 9.5, heightVal: 240, seed: 210 },
    { lon0: -112, lat0: -9, lon1: -110, lat1: -30, bendLon: -115, bendLat: -19, width: 9.5, heightVal: 244, seed: 211 },
    { lon0: -79, lat0: -9, lon1: -80, lat1: -30, bendLon: -76, bendLat: -19, width: 9.5, heightVal: 244, seed: 212 },
    // Far-side highland basin rims (Hertzsprung, Korolev, Mendeleev, SPA)
    { lon0: -143, lat0: 6, lon1: -135, lat1: -10, bendLon: -144, bendLat: -2, width: 8.0, heightVal: 218, seed: 213 },
    { lon0: -116, lat0: 9, lon1: -121, lat1: -10, bendLon: -114, bendLat: 1, width: 8.0, heightVal: 216, seed: 214 },
    { lon0: 148, lat0: -36, lon1: 172, lat1: -29, bendLon: 160, bendLat: -31, width: 9.0, heightVal: 224, seed: 215 },
    { lon0: 132, lat0: 14, lon1: 150, lat1: 13, bendLon: 141, bendLat: 16, width: 7.5, heightVal: 212, seed: 216 },
  ];

  for (const arc of mountainArcs) {
    const [x0, y0] = lonLatToPx(arc.lon0, arc.lat0);
    const [x1, y1] = lonLatToPx(arc.lon1, arc.lat1);
    const [xb, yb] = lonLatToPx(arc.bendLon, arc.bendLat);
    const shoulderVal = Math.round(arc.heightVal * 0.82);

    drawWrapped((ox) => {
      const minX = Math.min(x0, x1, xb) + ox;
      const maxX = Math.max(x0, x1, xb) + ox;
      if (maxX + 28 < 0 || minX - 28 > W) return;

      // Height Canvas: broad terraced mountain shoulder -> jagged ridge crest
      hCtx.lineCap = 'round';
      hCtx.strokeStyle = `rgba(${shoulderVal},${shoulderVal},${shoulderVal},0.72)`;
      hCtx.lineWidth = arc.width * 2.2;
      hCtx.beginPath();
      hCtx.moveTo(x0 + ox, y0);
      hCtx.quadraticCurveTo(xb + ox, yb, x1 + ox, y1);
      hCtx.stroke();

      hCtx.strokeStyle = `rgb(${arc.heightVal},${arc.heightVal},${arc.heightVal})`;
      hCtx.lineWidth = arc.width * 0.78;
      hCtx.beginPath();
      hCtx.moveTo(x0 + ox, y0);
      hCtx.quadraticCurveTo(xb + ox, yb, x1 + ox, y1);
      hCtx.stroke();

      // Sculpted peak spurs (斧劈/披麻) along mountain spine
      for (let s = 0; s < 9; s++) {
        const t = (s + 0.5) / 9;
        const px = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * xb + t * t * x1;
        const py = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * yb + t * t * y1;
        const jx = (hash2JS(s, 1.7, arc.seed) - 0.5) * 9;
        const jy = (hash2JS(s, 3.1, arc.seed) - 0.5) * 9;
        const spurR = arc.width * (0.45 + hash2JS(s, 4.9, arc.seed) * 0.45);
        const spurH = Math.min(245, arc.heightVal + Math.round((hash2JS(s, 6.2, arc.seed) - 0.3) * 14));

        const g = hCtx.createRadialGradient(px + jx + ox, py + jy, 0, px + jx + ox, py + jy, spurR);
        g.addColorStop(0, `rgba(${spurH},${spurH},${spurH},0.92)`);
        g.addColorStop(1, `rgba(${shoulderVal},${shoulderVal},${shoulderVal},0)`);
        hCtx.fillStyle = g;
        hCtx.beginPath();
        hCtx.arc(px + jx + ox, py + jy, spurR, 0, Math.PI * 2);
        hCtx.fill();

        // Delicate Albedo ridge brush highlights (斧劈/披麻) without fake directional shadow
        aCtx.strokeStyle = s % 2 === 0 ? hexToRgba(TONE_0, 0.44) : hexToRgba(TONE_2, 0.34);
        aCtx.lineWidth = 1.7;
        aCtx.lineCap = 'round';
        aCtx.beginPath();
        aCtx.moveTo(px + jx + ox - spurR * 0.4, py + jy - spurR * 0.25);
        aCtx.lineTo(px + jx + ox + spurR * 0.4, py + jy + spurR * 0.25);
        aCtx.stroke();
      }
    });
  }

  // -------------------------------------------------------------------------
  // 5. Radiating Bright Ray Systems (Tycho, Copernicus, Kepler, Aristarchus,
  //    Giordano Bruno, Jackson)
  // -------------------------------------------------------------------------
  const rayCraters = [
    { lon: -11, lat: -43, rays: 11, len: 74, seed: 301 }, // Tycho
    { lon: -20, lat: 10, rays: 9, len: 52, seed: 302 },   // Copernicus
    { lon: -38, lat: 8, rays: 7, len: 34, seed: 303 },    // Kepler
    { lon: -47, lat: 23, rays: 6, len: 30, seed: 304 },   // Aristarchus
    { lon: 103, lat: 36, rays: 9, len: 54, seed: 305 },   // Giordano Bruno
    { lon: -163, lat: 22, rays: 8, len: 46, seed: 306 },  // Jackson
  ];
  for (const rc of rayCraters) {
    const [cx, cy, hScale] = lonLatToPx(rc.lon, rc.lat);
    for (let r = 0; r < rc.rays; r++) {
      const ang = (r / rc.rays) * Math.PI * 2 + hash2JS(r, 1.5, rc.seed) * 0.42;
      const rLen = rc.len * (0.55 + hash2JS(r, 2.8, rc.seed) * 0.80);
      const dx = Math.cos(ang) * rLen * hScale;
      const dy = Math.sin(ang) * rLen;
      drawWrapped((ox) => {
        const sx = cx + ox;
        const ex = sx + dx;
        const ey = cy + dy;
        if (Math.max(sx, ex) < 0 || Math.min(sx, ex) > W) return;
        const grad = aCtx.createLinearGradient(sx, cy, ex, ey);
        grad.addColorStop(0, hexToRgba(TONE_0, 0.52));
        grad.addColorStop(0.45, hexToRgba(TONE_0, 0.22));
        grad.addColorStop(1, hexToRgba(TONE_0, 0));
        aCtx.strokeStyle = grad;
        aCtx.lineWidth = 1.9;
        aCtx.lineCap = 'round';
        aCtx.beginPath();
        aCtx.moveTo(sx, cy);
        aCtx.lineTo(ex, ey);
        aCtx.stroke();
      });
    }
  }

  // -------------------------------------------------------------------------
  // 6. Craters: 38 Featured Named (Near + Far), 140 Medium, 420 Micro
  //    - Albedo: Mineral floors & rim collars (NO fake directional shadows!)
  //    - Height: Ejecta collar (175..215), concave floor (70..108),
  //              rim crest (218..250), central peak for radiusPx >= 11
  // -------------------------------------------------------------------------
  const drawCraterDual = (
    lon: number,
    lat: number,
    radiusPx: number,
    seed: number,
    darkFloor = false,
  ) => {
    const [cx, cy, hScale] = lonLatToPx(lon, lat);
    const rx = radiusPx * hScale;
    const ry = radiusPx;

    const ejectaVal = Math.round(175 + hash2JS(seed, 1.3, 12.1) * 40);
    const floorVal = Math.round(70 + hash2JS(seed, 2.7, 12.1) * 38);
    const rimVal = Math.round(218 + hash2JS(seed, 4.1, 12.1) * 32);

    drawWrapped((ox) => {
      const x = cx + ox;
      if (x + rx * 2.1 < 0 || x - rx * 2.1 > W) return;

      // --- Albedo Canvas (radial mineral tone, ZERO directional shadow) ---
      aCtx.save();
      aCtx.translate(x, cy);
      aCtx.scale(hScale, 1);

      const haloGrad = aCtx.createRadialGradient(0, 0, ry * 0.72, 0, 0, ry * 1.95);
      haloGrad.addColorStop(0, hexToRgba(darkFloor ? TONE_2 : TONE_1, 0.34));
      haloGrad.addColorStop(0.55, hexToRgba(TONE_1, 0.14));
      haloGrad.addColorStop(1, hexToRgba(TONE_1, 0));
      aCtx.fillStyle = haloGrad;
      aCtx.beginPath();
      aCtx.arc(0, 0, ry * 1.95, 0, Math.PI * 2);
      aCtx.fill();

      const floorTint = darkFloor ? TONE_4 : radiusPx > 12 ? TONE_2 : TONE_1;
      aCtx.fillStyle = hexToRgba(floorTint, darkFloor ? 0.42 : 0.28);
      aCtx.beginPath();
      aCtx.arc(0, 0, ry * 0.90, 0, Math.PI * 2);
      aCtx.fill();

      // Subtle mineral rim collar (uniform around circumference)
      aCtx.strokeStyle = hexToRgba(TONE_0, 0.56);
      aCtx.lineWidth = clamp(radiusPx * 0.14, 0.8, 2.1);
      aCtx.beginPath();
      aCtx.arc(0, 0, ry * 0.98, 0, Math.PI * 2);
      aCtx.stroke();

      aCtx.strokeStyle = hexToRgba(TONE_3, 0.24);
      aCtx.lineWidth = clamp(radiusPx * 0.08, 0.6, 1.3);
      aCtx.beginPath();
      aCtx.arc(0, 0, ry * 0.88, 0, Math.PI * 2);
      aCtx.stroke();

      if (radiusPx >= 11) {
        aCtx.fillStyle = hexToRgba(TONE_0, 0.55);
        aCtx.beginPath();
        aCtx.arc(0, 0, Math.max(1.4, ry * 0.14), 0, Math.PI * 2);
        aCtx.fill();
      }
      aCtx.restore();

      // --- Height Canvas ---
      hCtx.save();
      hCtx.translate(x, cy);
      hCtx.scale(hScale, 1);

      const ejGrad = hCtx.createRadialGradient(0, 0, ry * 0.88, 0, 0, ry * 1.82);
      ejGrad.addColorStop(0, `rgba(${ejectaVal},${ejectaVal},${ejectaVal},0.88)`);
      ejGrad.addColorStop(0.52, `rgba(${ejectaVal},${ejectaVal},${ejectaVal},0.34)`);
      ejGrad.addColorStop(1, `rgba(${ejectaVal},${ejectaVal},${ejectaVal},0)`);
      hCtx.fillStyle = ejGrad;
      hCtx.beginPath();
      hCtx.arc(0, 0, ry * 1.82, 0, Math.PI * 2);
      hCtx.fill();

      const midFloor = Math.min(130, floorVal + 18);
      const wallFloor = Math.min(176, floorVal + 56);
      const fGrad = hCtx.createRadialGradient(0, 0, 0, 0, 0, ry * 0.95);
      fGrad.addColorStop(0, `rgb(${floorVal},${floorVal},${floorVal})`);
      fGrad.addColorStop(0.68, `rgb(${midFloor},${midFloor},${midFloor})`);
      fGrad.addColorStop(1, `rgb(${wallFloor},${wallFloor},${wallFloor})`);
      hCtx.fillStyle = fGrad;
      hCtx.beginPath();
      hCtx.arc(0, 0, ry * 0.95, 0, Math.PI * 2);
      hCtx.fill();

      hCtx.strokeStyle = `rgb(${rimVal},${rimVal},${rimVal})`;
      hCtx.lineWidth = clamp(radiusPx * 0.18, 1.0, 3.2);
      hCtx.beginPath();
      hCtx.arc(0, 0, ry * 0.97, 0, Math.PI * 2);
      hCtx.stroke();

      if (radiusPx >= 11) {
        const peakVal = Math.min(246, rimVal - 4);
        const peakR = Math.max(2.2, ry * 0.25);
        const pGrad = hCtx.createRadialGradient(0, 0, 0, 0, 0, peakR);
        pGrad.addColorStop(0, `rgba(${peakVal},${peakVal},${peakVal},0.96)`);
        pGrad.addColorStop(0.55, `rgba(${peakVal - 22},${peakVal - 22},${peakVal - 22},0.54)`);
        pGrad.addColorStop(1, `rgba(${floorVal},${floorVal},${floorVal},0)`);
        hCtx.fillStyle = pGrad;
        hCtx.beginPath();
        hCtx.arc(0, 0, peakR, 0, Math.PI * 2);
        hCtx.fill();
      }
      hCtx.restore();
    });
  };

  // 38 Featured Named Craters (Near-Side + Far-Side)
  const featuredCraters: [number, number, number, boolean][] = [
    [-11, -43, 17.5, false],  // Tycho
    [-20, 10, 19.0, false],   // Copernicus
    [-9, 51, 15.5, true],     // Plato
    [-38, 8, 11.5, false],    // Kepler
    [-47, 23, 10.5, false],   // Aristarchus
    [-2, -13, 17.5, false],   // Ptolemaeus
    [-3, -18, 14.5, false],   // Alphonsus
    [-4, -22, 13.0, false],   // Arzachel
    [27, -23, 13.5, false],   // Catharina
    [24, -18, 12.5, false],   // Cyrillus
    [26, -11, 14.5, false],   // Theophilus
    [13, 44, 13.0, false],    // Aristoteles
    [16, 39, 11.2, false],    // Eudoxus
    [-14, -58, 21.0, false],  // Clavius
    [-6, -50, 16.5, false],   // Maginus
    [-21, -49, 15.5, false],  // Longomontanus
    [59, -15, 14.0, false],   // Langrenus
    [61, -24, 14.5, false],   // Petavius
    [-68, -5, 15.5, true],    // Grimaldi
    [-55, -44, 17.0, false],  // Schickard
    [-40, -17, 13.0, false],  // Gassendi
    [30, 32, 12.5, false],    // Posidonius
    [-4, 30, 12.0, true],     // Archimedes
    [-11, 14, 11.5, false],   // Eratosthenes
    [57, 54, 13.5, true],     // Endymion
    [-69, -67, 19.0, false],  // Bailly
    [129, -20, 18.5, true],   // Tsiolkovskiy
    [103, 36, 11.2, false],   // Giordano Bruno
    [-163, 22, 12.5, false],  // Jackson
    [179, -6, 13.5, false],   // Daedalus (straddles ±180°)
    [173, -17, 15.0, false],  // Aitken
    [-129, 2, 20.5, false],   // Hertzsprung inner ring
    [-157, -4, 19.5, false],  // Korolev
    [141, 6, 18.0, false],    // Mendeleev
    [-151, -36, 19.0, true],  // Apollo
    [-172, -69, 14.5, false], // Antoniadi
    [147, -35, 14.0, true],   // Jules Verne
    [152, 45, 15.5, false],   // Campbell
  ];
  featuredCraters.forEach(([lon, lat, r, dark], idx) =>
    drawCraterDual(lon, lat, r, 400 + idx, dark),
  );

  // 140 Medium Craters across all 360°
  for (let i = 0; i < 140; i++) {
    const lon = (hash2JS(i, 1.7, 501.2) - 0.5) * 356;
    const lat = (hash2JS(i, 3.9, 501.2) - 0.5) * 150;
    const r = 4.2 + hash2JS(i, 6.4, 501.2) * 6.5;
    drawCraterDual(lon, lat, r, 500 + i, false);
  }

  // 420 Micro-Craters across all 360°
  for (let i = 0; i < 420; i++) {
    const lon = (hash2JS(i, 2.2, 701.5) - 0.5) * 358;
    const lat = (hash2JS(i, 4.8, 701.5) - 0.5) * 158;
    const rad = 1.8 + hash2JS(i, 7.1, 701.5) * 2.2;
    drawCraterDual(lon, lat, rad, 800 + i, false);
  }

  // -------------------------------------------------------------------------
  // 7. Lightweight Xuan-Paper Fiber Strokes (~700 strokes, wrapped cleanly)
  //    (Fine pixel grain is rendered in GLSL for instant startup)
  // -------------------------------------------------------------------------
  aCtx.lineCap = 'round';
  for (let i = 0; i < 700; i++) {
    const fx = hash2JS(i, 1.3, 812.4) * W;
    const fy = hash2JS(i, 2.9, 812.4) * H;
    const ang = hash2JS(i, 4.7, 812.4) * Math.PI * 2;
    const len = 7 + hash2JS(i, 6.1, 812.4) * 15;
    const mx = fx + Math.cos(ang + 0.35) * len * 0.5;
    const my = fy + Math.sin(ang + 0.35) * len * 0.5;
    const ex = fx + Math.cos(ang) * len;
    const ey = fy + Math.sin(ang) * len;
    const strokeCol = i % 2 === 0 ? hexToRgba(TONE_0, 0.14) : hexToRgba(TONE_3, 0.12);
    drawWrapped((ox) => {
      const minX = Math.min(fx, ex) + ox;
      const maxX = Math.max(fx, ex) + ox;
      if (maxX < 0 || minX > W) return;
      aCtx.strokeStyle = strokeCol;
      aCtx.lineWidth = 0.7;
      aCtx.beginPath();
      aCtx.moveTo(fx + ox, fy);
      aCtx.quadraticCurveTo(mx + ox, my, ex + ox, ey);
      aCtx.stroke();
    });
  }
}

function createLunarInkTextures(maxAnisotropy = 1): {
  albedoTex: THREE.Texture;
  heightTex: THREE.Texture;
} {
  if (typeof document === 'undefined') {
    const albedoFallback = new THREE.DataTexture(
      new Uint8Array([251, 248, 242, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    albedoFallback.colorSpace = THREE.SRGBColorSpace;
    albedoFallback.needsUpdate = true;

    const heightFallback = new THREE.DataTexture(
      new Uint8Array([142, 142, 142, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    heightFallback.colorSpace = THREE.NoColorSpace;
    heightFallback.needsUpdate = true;

    return { albedoTex: albedoFallback, heightTex: heightFallback };
  }

  if (!cachedLunarAlbedoCanvas || !cachedLunarHeightCanvas) {
    cachedLunarAlbedoCanvas = document.createElement('canvas');
    cachedLunarHeightCanvas = document.createElement('canvas');
    paintLunarCanvases(cachedLunarAlbedoCanvas, cachedLunarHeightCanvas);
  }

  const configureTex = (
    canvas: HTMLCanvasElement,
    colorSpace: THREE.ColorSpace,
  ): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = colorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedoTex: configureTex(cachedLunarAlbedoCanvas, THREE.SRGBColorSpace),
    heightTex: configureTex(cachedLunarHeightCanvas, THREE.NoColorSpace),
  };
}

// ----------------------------------------------------------------------------
// 1. Opaque Song-Dynasty "三渲二" Lunar Sphere (Tangent Relief + Earthshine)
// ----------------------------------------------------------------------------

const MOON_VERT = /* glsl */ `
varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vAxisX;
varying vec3 vAxisY;
varying vec3 vAxisZ;

void main() {
  vLocalDir = normalize(position);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  mat3 nm = mat3(modelMatrix);
  vWorldNormal = normalize(nm * normal);
  vAxisX = normalize(nm * vec3(1.0, 0.0, 0.0));
  vAxisY = normalize(nm * vec3(0.0, 1.0, 0.0));
  vAxisZ = normalize(nm * vec3(0.0, 0.0, 1.0));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const MOON_FRAG = /* glsl */ `
uniform float uPhase;
uniform float uTime;
uniform float uIsDark;
uniform sampler2D uLunarMap;
uniform sampler2D uHeightMap;
uniform vec3 uLitColor;
uniform vec3 uMariaColor;
uniform vec3 uDeepMariaColor;
uniform vec3 uPenumbraColor;
uniform vec3 uEarthshineColor;
uniform vec3 uInkColor;
uniform vec3 uSunAxis;

varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vAxisX;
varying vec3 vAxisY;
varying vec3 vAxisZ;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunAxis);

  float ndotl = dot(N, L);
  float ndotv = max(0.0, dot(N, V));

  // Seamless spherical UV centered on front hemisphere (+Z), guarded against pole atan(0,0)
  vec3 d = normalize(vLocalDir);
  float safeZ = abs(d.z) < 1e-5 && abs(d.x) < 1e-5 ? 1e-5 : d.z;
  float lon = atan(d.x, safeZ);
  float lat = asin(clamp(d.y, -1.0, 1.0));
  vec2 lunarUv = vec2(0.5 + lon / 6.28318530718, 0.5 + lat / 3.14159265359);

  float xzLen = length(d.xz);
  vec3 localT = xzLen > 1e-4
    ? normalize(vec3(d.z, 0.0, -d.x))
    : vec3(1.0, 0.0, 0.0);
  vec3 localB = normalize(cross(d, localT));
  // Ensure +B points toward +d.y (northward) consistently with +v UV coordinate
  if (dot(localB, vec3(0.0, 1.0, 0.0)) < 0.0) localB = -localB;
  mat3 worldBasis = mat3(normalize(vAxisX), normalize(vAxisY), normalize(vAxisZ));
  vec3 T = normalize(worldBasis * localT);
  vec3 B = normalize(worldBasis * localB);

  // 4-tap central-difference relief sampling + regolith micro-texture
  float cosLat = max(0.32, cos(lat));
  float du = (1.5 / 1024.0) / cosLat;
  float dv = 1.5 / 512.0;

  float hC = texture2D(uHeightMap, lunarUv).r;
  float hU1 = texture2D(uHeightMap, lunarUv + vec2(du, 0.0)).r;
  float hU0 = texture2D(uHeightMap, lunarUv - vec2(du, 0.0)).r;
  float hV1 = texture2D(uHeightMap, lunarUv + vec2(0.0, dv)).r;
  float hV0 = texture2D(uHeightMap, lunarUv - vec2(0.0, dv)).r;

  float regolith = fbm3(d * 18.0);
  float reg0 = vnoise3(d * 34.0);
  float regU = vnoise3(d * 34.0 + localT * 0.35);
  float regV = vnoise3(d * 34.0 + localB * 0.35);

  float dHdu = (hU1 - hU0) + (regU - reg0) * 0.09;
  float dHdv = (hV1 - hV0) + (regV - reg0) * 0.09;
  float poleAtten = smoothstep(0.06, 0.22, cos(lat));
  float reliefStrength = 0.98 * poleAtten;
  vec3 N_relief = normalize(N + T * (-dHdu * reliefStrength) + B * (-dHdv * reliefStrength));
  float ndotlRelief = dot(N_relief, L);

  // Albedo wash luminance (linear space after WebGL sRGB decode)
  vec3 mapRgb = texture2D(uLunarMap, lunarUv).rgb;
  float mapLum = dot(mapRgb, vec3(0.299, 0.587, 0.114));
  float washDepth = clamp((0.935 - mapLum) / 0.70, 0.0, 1.0);
  float elev = clamp((hC - 0.34) / 0.58, 0.0, 1.0);

  // Fine Xuan-paper fiber tooth & dry-brush cun texture
  float grain = fbm3(d * 24.0);
  float cun = fbm3(d * 13.0 + vec3(0.0, d.y * 4.5, 0.0));
  float fullLift = smoothstep(0.76, 1.0, uPhase) * 0.26;
  float fullPhase = smoothstep(0.76, 1.0, uPhase);

  // Illuminated hemisphere: luminous Song Xuan-paper ivory showing painted maria & craters
  vec3 lightMapTint = mapRgb * (uLitColor / vec3(0.955, 0.925, 0.865));
  vec3 darkMapTint = mix(uLitColor, uMariaColor, smoothstep(0.04, 0.86, washDepth));
  darkMapTint = mix(darkMapTint, uDeepMariaColor, smoothstep(0.58, 1.0, washDepth) * 0.50);
  vec3 baseSurface = mix(lightMapTint, darkMapTint, uIsDark);

  // "三渲二" stepped ink-wash relief strongest along grazing terminator, gently sculpted at 6/6
  float terminatorZone = smoothstep(-0.08, 0.14, ndotl) * (1.0 - smoothstep(0.26, 0.58, ndotl));
  float sculptWeight = mix(0.30, 1.0, terminatorZone) * mix(1.0, 0.56, fullPhase);

  float slopeDiff = ndotlRelief - ndotl;
  float rimCatch = smoothstep(0.04, 0.22, slopeDiff) * smoothstep(-0.04, 0.18, ndotlRelief);
  float slopeShadow = smoothstep(0.01, -0.14, slopeDiff) + smoothstep(0.18, 0.02, ndotlRelief) * terminatorZone * 0.65;

  float band1 = smoothstep(0.15, 0.22, slopeShadow);
  float band2 = smoothstep(0.41, 0.49, slopeShadow);
  float band3 = smoothstep(0.69, 0.77, slopeShadow);

  vec3 celMid = mix(uMariaColor, uDeepMariaColor, 0.36);
  vec3 celDeep = mix(uDeepMariaColor, uPenumbraColor, 0.46);

  vec3 litSurface = baseSurface;
  litSurface = mix(litSurface, celMid, band1 * sculptWeight * 0.36);
  litSurface = mix(litSurface, celDeep, band2 * sculptWeight * 0.44);
  litSurface = mix(litSurface, uPenumbraColor, band3 * sculptWeight * 0.46);
  litSurface = mix(litSurface, uLitColor * 1.038, rimCatch * mix(0.62, 0.34, fullPhase) * (0.42 + 0.58 * elev));
  litSurface = mix(litSurface, uDeepMariaColor, (1.0 - smoothstep(0.28, 0.64, cun)) * slopeShadow * sculptWeight * 0.14);
  litSurface *= mix(0.978, 1.018, grain * 0.75 + regolith * 0.25);

  // Subtle silver-ivory inner rim along illuminated limb
  float innerRim = pow(1.0 - ndotv, 2.8) * smoothstep(-0.02, 0.24, ndotl + fullLift * 0.4);
  litSurface = mix(litSurface, uLitColor * 1.032, innerRim * 0.28);

  // Stepped dry-brush feibai (飞白) breakups & topographic terminator shift
  float feibaiNoise = fbm3(d * 15.0 + vec3(d.y * 3.0, 0.0, d.x * 2.0));
  float feibaiSteps = floor(clamp(feibaiNoise, 0.0, 0.999) * 4.0) / 3.0;
  float reliefTermShift = (hC - 0.55) * 0.042 + slopeDiff * 0.16;
  float termSignal = ndotl + fullLift + reliefTermShift + (feibaiSteps - 0.5) * 0.032 + (grain - 0.5) * 0.014;

  float penumbraMask = smoothstep(-0.095, -0.015, termSignal);
  float litMask = smoothstep(-0.018, 0.052, termSignal);
  float feibaiBreak = smoothstep(0.30, 0.70, feibaiNoise)
                    * smoothstep(-0.05, 0.01, termSignal)
                    * (1.0 - smoothstep(0.01, 0.06, termSignal));

  // Solid opaque Song earthshine (night hemisphere, ZERO transparency)
  float limbFactor = pow(1.0 - ndotv, 1.85);
  vec3 earthshineLimbCol = mix(uEarthshineColor, uLitColor, mix(0.20, 0.08, uIsDark));
  vec3 earthshineCol = mix(uEarthshineColor, earthshineLimbCol, limbFactor * 0.74);
  vec3 earthshineWashCol = mix(uPenumbraColor, uDeepMariaColor, 0.34);
  earthshineCol = mix(earthshineCol, earthshineWashCol, washDepth * 0.28);
  earthshineCol *= mix(0.96, 1.03, elev * 0.45 + grain * 0.55);

  // Gentle cool-ivory Fresnel limb rim on the night side
  float nightRim = pow(1.0 - ndotv, 3.2) * (1.0 - litMask);
  earthshineCol = mix(earthshineCol, earthshineLimbCol * 1.12, nightRim * 0.38);

  // Sumi-ink penumbra band at the terminator
  vec3 penumbraCol = mix(uPenumbraColor, earthshineWashCol, washDepth * 0.32);
  penumbraCol = mix(penumbraCol, litSurface * 0.84, feibaiBreak * 0.44);

  vec3 finalCol = mix(earthshineCol, penumbraCol, penumbraMask);
  finalCol = mix(finalCol, litSurface, litMask);

  gl_FragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
  #include <colorspace_fragment>
}
`;

const MOON_OUTLINE_VERT = /* glsl */ `
uniform float uThickness;
varying vec3 vWorldNormal;
varying vec3 vLocalDir;

void main() {
  vLocalDir = normalize(position);
  float brushVar = 0.99 + 0.19 * sin(position.x * 7.3 + position.y * 5.1) * cos(position.z * 4.9);
  vec3 extruded = position + normalize(normal) * (uThickness * brushVar);
  vec4 wp = modelMatrix * vec4(extruded, 1.0);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const MOON_OUTLINE_FRAG = /* glsl */ `
uniform float uPhase;
uniform float uIsDark;
uniform vec3 uInkColor;
uniform vec3 uSoftInkColor;
uniform vec3 uSunAxis;

varying vec3 vWorldNormal;
varying vec3 vLocalDir;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uSunAxis);
  float ndotl = dot(N, L);

  float inkGrain = fbm3(vLocalDir * 12.5);
  float litArc = smoothstep(-0.12, 0.18, ndotl + smoothstep(0.76, 1.0, uPhase) * 0.36);

  // Clean calligraphic dark-ink outer brush rim on lit limb;
  // serene soft ink contour on opaque earthshine limb
  float litStroke = smoothstep(0.08, 0.54, inkGrain + 0.44);
  float shadowStroke = smoothstep(0.10, 0.58, inkGrain + 0.42);
  float alpha = mix(0.42 * shadowStroke, 0.78 * litStroke, litArc);
  if (uIsDark > 0.5) {
    alpha *= mix(0.78, 0.90, litArc);
  }
  vec3 col = mix(uSoftInkColor, uInkColor, litArc * 0.90);
  alpha = clamp(alpha, 0.0, 0.82);
  if (alpha < 0.012) discard;

  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

const HALO_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const HALO_FRAG = /* glsl */ `
uniform float uTime;
uniform float uPhase;
uniform float uIsDark;
uniform float uGustImpulse;
uniform vec3 uHaloColor;
uniform vec3 uRimColor;

varying vec2 vUv;

${GLSL_NOISE}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r >= 1.0) discard;

  float angle = atan(p.y, p.x);
  float fullBoost = smoothstep(0.35, 1.0, uPhase);
  float breath = 1.0 + sin(uTime * 1.0) * (0.022 + 0.028 * fullBoost) + uGustImpulse * 0.032;

  float rn = r / breath;
  vec2 mistUv = vec2(cos(angle), sin(angle)) * (rn * 2.1) + vec2(uTime * 0.03, -uTime * 0.02);
  float mist = fbm2(mistUv);
  float fineMist = fbm2(mistUv * 2.3 - vec2(uTime * 0.048, 0.0));

  float innerGlow = exp(-pow(max(0.0, rn - 0.30) * 3.6, 2.0));
  float outerMist = smoothstep(0.98, 0.30, rn) * (0.38 + 0.62 * mist);
  float ringEcho = exp(-pow((rn - (0.52 + 0.08 * fullBoost)) * 8.2, 2.0)) * (0.34 + 0.66 * fineMist);

  float strength = innerGlow * 0.52 + outerMist * 0.28 + ringEcho * (0.10 + 0.24 * fullBoost);
  strength *= mix(0.28, 1.0, smoothstep(0.0, 0.92, uPhase) * 0.74 + 0.26);

  float alpha = strength * mix(0.18, 0.34, fullBoost) * mix(1.0, 0.84, uIsDark);
  vec3 col = mix(uHaloColor, uRimColor, innerGlow * 0.68 + ringEcho * 0.22);

  if (alpha < 0.008) discard;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.42));
  #include <colorspace_fragment>
}
`;

const STAR_VERT = /* glsl */ `
attribute float aSize;
attribute float aSeed;

uniform float uPixelRatio;
uniform float uTime;
uniform float uPhase;

varying float vTwinkle;
varying float vSeed;

void main() {
  vSeed = aSeed;
  float phaseLift = mix(0.55, 1.0, smoothstep(0.08, 1.0, uPhase));
  vTwinkle = (0.72 + 0.28 * sin(uTime * (0.9 + fract(aSeed * 0.37) * 0.8) + aSeed * 4.2)) * phaseLift;

  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPos;
  gl_PointSize = aSize * uPixelRatio * mix(0.88, 1.12, phaseLift);
}
`;

const STAR_FRAG = /* glsl */ `
uniform vec3 uStarColor;
uniform float uPhase;
uniform float uIsDark;

varying float vTwinkle;
varying float vSeed;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  if (r2 >= 1.0) discard;

  float core = exp(-r2 * 11.0);
  float halo = exp(-r2 * 3.4) * 0.42;
  float crossTip = exp(-abs(c.x) * 26.0) * exp(-abs(c.y) * 7.5)
                 + exp(-abs(c.y) * 26.0) * exp(-abs(c.x) * 7.5);
  float phaseGlow = mix(0.32, 1.0, smoothstep(0.0, 1.0, uPhase));

  float alpha = (core + halo + crossTip * 0.28 * phaseGlow) * vTwinkle * phaseGlow * mix(0.46, 0.68, uIsDark);
  if (alpha < 0.015) discard;

  gl_FragColor = vec4(uStarColor, clamp(alpha, 0.0, 0.72));
  #include <colorspace_fragment>
}
`;

// ----------------------------------------------------------------------------
// 2. Sculpted Rocky Song Promontory & Pima-cun (披麻皴) Shaders
// ----------------------------------------------------------------------------

const SHANSHUI_VERT = /* glsl */ `
attribute float aNormY;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vNormY;

void main() {
  vNormY = aNormY;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SHANSHUI_FRAG = /* glsl */ `
uniform vec3 uLitColor;
uniform vec3 uMidLightColor;
uniform vec3 uMidShadowColor;
uniform vec3 uDeepShadowColor;
uniform vec3 uMistTintColor;
uniform vec3 uInkColor;
uniform vec3 uLightDir;
uniform float uTime;
uniform float uLayerFade;
uniform float uMoonBoost;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vNormY;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);

  // 3-tone crisp monochrome cel shading (with deep crevice accent)
  float ndotl = dot(N, L) + uMoonBoost * 0.08;
  float band1 = smoothstep(0.24, 0.33, ndotl);
  float band2 = smoothstep(-0.08, 0.02, ndotl);
  float band3 = smoothstep(-0.38, -0.26, ndotl);

  vec3 inkCol = mix(uDeepShadowColor, uMidShadowColor, band3);
  inkCol = mix(inkCol, uMidLightColor, band2);
  inkCol = mix(inkCol, uLitColor, band1);

  // Anisotropic Pima-cun (披麻皴) hemp-fiber slope brushwork
  float slope = 1.0 - clamp(abs(N.y), 0.0, 1.0);
  vec2 horiz = normalize(vec2(N.x, N.z) + vec2(0.0005, 0.0003));
  vec2 perp = vec2(-horiz.y, horiz.x);

  float grainWarp = fbm2(vWorldPos.xy * 3.2 + vWorldPos.z * 2.0);
  float flowU = dot(vWorldPos.xz, perp) * 13.5 + vWorldPos.x * 4.4 + grainWarp * 1.6;
  float flowV = vWorldPos.y * 2.4;
  float ribWave = abs(fract(flowU + flowV) - 0.5);
  float feibaiBreak = smoothstep(0.24, 0.66, fbm2(vec2(vWorldPos.x * 8.5, vWorldPos.y * 14.0)));

  float pimaPrimary = (1.0 - smoothstep(0.055, 0.19, ribWave)) * smoothstep(0.16, 0.48, slope) * feibaiBreak;
  float fineWave = abs(fract(flowU * 1.75 - flowV * 1.4 + 0.31) - 0.5);
  float pimaFine = (1.0 - smoothstep(0.045, 0.15, fineWave)) * smoothstep(0.28, 0.66, slope) * (1.0 - band2);

  float cunStrength = clamp((pimaPrimary * 0.54 * (1.0 - band1 * 0.72) + pimaFine * 0.40), 0.0, 0.74);
  inkCol = mix(inkCol, uInkColor, cunStrength * uLayerFade);

  // Rocky ledge strata & dry Xuan grain
  float ledgeWave = abs(fract(vWorldPos.y * 10.5 + grainWarp * 1.1) - 0.5);
  float ledgeInk = (1.0 - smoothstep(0.03, 0.11, ledgeWave)) * smoothstep(0.42, 0.80, slope) * (1.0 - band1);
  inkCol = mix(inkCol, uInkColor, ledgeInk * 0.22 * uLayerFade);

  float paperGrain = hash21(floor(gl_FragCoord.xy * 0.75));
  inkCol += (paperGrain - 0.5) * 0.016;

  // View-dependent Fresnel ink rim contour
  float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.65);
  float rimContour = smoothstep(0.38, 0.74, fresnel) * uLayerFade;
  inkCol = mix(inkCol, uInkColor, rimContour * 0.68);

  // Smoky mist-dissolve at base so cliff foot melts into cloud sea
  float baseNoise = fbm2(vec2(vWorldPos.x * 4.2, vWorldPos.z * 4.2 + uTime * 0.035));
  float hBand = vNormY + (baseNoise - 0.5) * 0.095;
  float footFade = smoothstep(0.02, 0.24, hBand);
  float baseMistTint = 1.0 - smoothstep(0.04, 0.30, hBand);

  vec3 finalCol = mix(uMistTintColor, inkCol, 0.40 + 0.60 * uLayerFade);
  finalCol = mix(finalCol, uMistTintColor, baseMistTint * 0.58);

  float alpha = mix(0.55, 1.0, uLayerFade) * footFade;
  if (alpha < 0.025) discard;

  gl_FragColor = vec4(finalCol, alpha);
  #include <colorspace_fragment>
}
`;

const SHANSHUI_OUTLINE_VERT = /* glsl */ `
attribute vec3 aSmoothNormal;
attribute float aNormY;

uniform float uThickness;
uniform float uOrganicAmp;

varying float vNormY;
varying vec3 vWorldPos;

void main() {
  vNormY = aNormY;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 wPos = wp.xyz;
  vWorldPos = wPos;

  float camDist = length(cameraPosition - wPos);
  float brushWave = sin(wPos.x * 7.8 + wPos.y * 5.2) * cos(wPos.z * 6.9 - wPos.y * 4.1)
                  + 0.45 * sin(wPos.x * 15.1 - wPos.z * 11.7 + wPos.y * 8.6);
  float distScale = clamp(camDist * 0.14, 0.72, 1.45);
  float thickness = uThickness * distScale * max(0.32, 1.0 + brushWave * uOrganicAmp);

  vec3 extruded = position + normalize(aSmoothNormal) * thickness;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
}
`;

const SHANSHUI_OUTLINE_FRAG = /* glsl */ `
uniform vec3 uInkColor;
uniform vec3 uMistOutlineColor;
uniform float uTime;
uniform float uLayerFade;
uniform float uOpacity;

varying float vNormY;
varying vec3 vWorldPos;

${GLSL_NOISE}

void main() {
  float baseNoise = fbm2(vec2(vWorldPos.x * 4.2, vWorldPos.z * 4.2 + uTime * 0.035));
  float hBand = vNormY + (baseNoise - 0.5) * 0.095;
  float footFade = smoothstep(0.06, 0.28, hBand);

  vec3 col = mix(uMistOutlineColor, uInkColor, 0.45 + 0.55 * uLayerFade);
  float alpha = uOpacity * (0.46 + 0.54 * uLayerFade) * footFade;

  if (alpha < 0.02) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

// ----------------------------------------------------------------------------
// 3. Cel-Ink Shaders for Pavilion, Scholar & Pine Trunk + Outline
// ----------------------------------------------------------------------------

const CEL_INK_VERT = /* glsl */ `
attribute float aNormY;

uniform float uSwayAmp;
uniform float uTime;
uniform float uGustImpulse;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vNormY;

void main() {
  vNormY = aNormY;
  vec3 pos = position;
  if (uSwayAmp > 0.0) {
    float tip = smoothstep(0.05, 1.0, uv.x);
    float sway = sin(uTime * 1.25 + pos.x * 1.4) * 0.012 + sin(uTime * 6.5) * uGustImpulse * 0.032;
    pos.y += sway * tip * uSwayAmp;
    pos.z += sway * 0.45 * tip * uSwayAmp;
  }
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CEL_INK_FRAG = /* glsl */ `
uniform vec3 uLitColor;
uniform vec3 uMidColor;
uniform vec3 uShadowColor;
uniform vec3 uHatchColor;
uniform vec3 uLightDir;
uniform float uHatchScale;
uniform float uHatchIntensity;
uniform float uMoonBoost;
uniform float uOpacity;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vNormY;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotl = dot(N, normalize(uLightDir)) + uMoonBoost * 0.12;

  float litBand = smoothstep(0.16, 0.25, ndotl);
  float midBand = smoothstep(-0.24, -0.15, ndotl);
  vec3 baseCol = mix(uShadowColor, mix(uMidColor, uLitColor, litBand), midBand);

  float paperGrain = hash21(floor(gl_FragCoord.xy * 0.72));
  float dryBreak = 0.5 + 0.5 * sin(vWorldPos.x * 11.4 + vWorldPos.y * 8.1 + sin(vWorldPos.z * 9.3) * 1.35);
  baseCol += (paperGrain - 0.5) * 0.018;

  float hDiag = abs(fract((gl_FragCoord.x + gl_FragCoord.y) * uHatchScale + dryBreak * 0.22) - 0.5);
  float stroke = (1.0 - smoothstep(0.05, 0.135, hDiag)) * smoothstep(0.18, 0.65, dryBreak);
  float midWeight = (1.0 - litBand) * midBand;
  float shadowWeight = 1.0 - midBand;
  float hatchAmount = (stroke * midWeight * 0.42 + stroke * shadowWeight * 0.64) * uHatchIntensity;
  baseCol = mix(baseCol, uHatchColor, clamp(hatchAmount, 0.0, 0.74));

  float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.8);
  baseCol = mix(baseCol, uHatchColor, smoothstep(0.46, 0.80, fresnel) * 0.42);

  gl_FragColor = vec4(baseCol, uOpacity);
  #include <colorspace_fragment>
}
`;

const BRUSH_OUTLINE_VERT = /* glsl */ `
attribute vec3 aSmoothNormal;

uniform float uThickness;
uniform float uOrganicAmp;
uniform float uSwayAmp;
uniform float uTime;
uniform float uGustImpulse;

varying vec3 vWorldPos;

void main() {
  vec3 pos = position;
  if (uSwayAmp > 0.0) {
    float tip = smoothstep(0.05, 1.0, uv.x);
    float sway = sin(uTime * 1.25 + pos.x * 1.4) * 0.012 + sin(uTime * 6.5) * uGustImpulse * 0.032;
    pos.y += sway * tip * uSwayAmp;
    pos.z += sway * 0.45 * tip * uSwayAmp;
  }
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vec3 wPos = wp.xyz;
  vWorldPos = wPos;

  float camDist = length(cameraPosition - wPos);
  float brushWave = sin(wPos.x * 8.2 + wPos.y * 5.7) * cos(wPos.z * 7.4 - wPos.y * 4.5)
                  + 0.45 * sin(wPos.x * 16.3 - wPos.z * 13.1 + wPos.y * 9.2);
  float distScale = clamp(camDist * 0.14, 0.72, 1.45);
  float thickness = uThickness * distScale * max(0.30, 1.0 + brushWave * uOrganicAmp);

  vec3 extruded = pos + normalize(aSmoothNormal) * thickness;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
}
`;

const BRUSH_OUTLINE_FRAG = /* glsl */ `
uniform vec3 uInkColor;
uniform float uOpacity;

void main() {
  gl_FragColor = vec4(uInkColor, uOpacity);
  #include <colorspace_fragment>
}
`;

// ----------------------------------------------------------------------------
// 4. Thin Layered Pine Needle Cloud-Pad Shader (松针云团 · Airy Stippled Wash)
// ----------------------------------------------------------------------------

const PINE_PAD_VERT = /* glsl */ `
uniform float uTime;
uniform float uGustImpulse;
uniform float uSwayPhase;

varying vec3 vLocalPos;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vLocalPos = position;
  vec3 pos = position;
  float edgeMask = smoothstep(0.15, 1.0, length(position.xz) * 4.0);
  float flutter = sin(uTime * 1.55 + uSwayPhase + pos.x * 4.0) * 0.008
                + sin(uTime * 7.0 + uSwayPhase) * uGustImpulse * 0.022;
  pos.y += flutter * edgeMask;

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PINE_PAD_FRAG = /* glsl */ `
uniform vec3 uLitColor;
uniform vec3 uMidColor;
uniform vec3 uShadowColor;
uniform vec3 uInkColor;
uniform vec3 uLightDir;
uniform vec2 uPadSize;
uniform float uSeed;
uniform float uIsDark;

varying vec3 vLocalPos;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotl = dot(N, normalize(uLightDir));

  // Soft 3-tone monochrome ink wash
  float litBand = smoothstep(0.14, 0.28, ndotl);
  float midBand = smoothstep(-0.24, -0.10, ndotl);
  vec3 baseCol = mix(uShadowColor, mix(uMidColor, uLitColor, litBand), midBand);

  // Radial pine-needle fan stippling (细密松针云絮) — never a heavy solid blob
  vec2 normXZ = vLocalPos.xz / max(uPadSize, vec2(0.01));
  float angle = atan(normXZ.y, normXZ.x);
  float rad = length(normXZ);
  float tuft = fbm2(vLocalPos.xz * 28.0 + vec2(uSeed * 3.1, uSeed * 1.7));
  float needles = abs(fract(angle * 11.0 + tuft * 1.5) - 0.5);
  float needleStroke = (1.0 - smoothstep(0.06, 0.24, needles)) * smoothstep(0.22, 0.72, tuft);

  baseCol = mix(baseCol, uInkColor, needleStroke * mix(0.46, 0.38, uIsDark));

  // Airy feathered pine-tuft alpha at rim so pads dissolve into delicate needle clusters
  float radialNorm = clamp(rad, 0.0, 1.0);
  float tuftRim = 0.76 + 0.26 * tuft + 0.10 * cos(angle * 5.0 + uSeed);
  float edgeAlpha = 1.0 - smoothstep(tuftRim - 0.30, tuftRim, radialNorm);

  // Subtle dark-ink rim accent on upper silhouette without thick black outline
  float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.6);
  baseCol = mix(baseCol, uInkColor, smoothstep(0.48, 0.85, fresnel) * 0.35);

  float alpha = edgeAlpha * mix(0.86, 0.82, uIsDark) * (0.68 + 0.32 * needleStroke);
  if (alpha < 0.04) discard;

  gl_FragColor = vec4(baseCol, clamp(alpha, 0.0, 0.92));
  #include <colorspace_fragment>
}
`;

// ----------------------------------------------------------------------------
// 5. Sculpted 3D Cel-Shaded Billowing Cloud Cushions (三渲二立体流云)
// ----------------------------------------------------------------------------

const CLOUD_3D_VERT = /* glsl */ `
attribute float aNormY;

uniform float uTime;
uniform float uGustImpulse;
uniform float uGustPhase;
uniform float uBankSeed;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vNormY;

void main() {
  vNormY = aNormY;
  vec3 pos = position;

  float billow = sin(uTime * 0.75 + pos.x * 2.2 + uBankSeed) * 0.016
               + sin(pos.x * 2.4 - uGustPhase * 3.2 + uBankSeed) * uGustImpulse * 0.038;
  pos.y += billow * smoothstep(0.15, 0.9, aNormY);
  pos.x += uGustImpulse * 0.032 * smoothstep(0.2, 1.0, aNormY);

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CLOUD_3D_FRAG = /* glsl */ `
uniform vec3 uCrestColor;
uniform vec3 uMidColor;
uniform vec3 uBellyColor;
uniform vec3 uInkColor;
uniform vec3 uLightDir;
uniform float uTime;
uniform float uBankSeed;
uniform float uIsDark;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vNormY;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uLightDir);

  float ndotl = dot(N, L);
  float crestShade = clamp(ndotl * 0.58 + vNormY * 0.52, -0.5, 1.0);

  // 3-tone monochrome cel-shading: #faf7f0 cloud crest -> mid -> #dfd9ce soft ash belly
  float bandTop = smoothstep(0.32, 0.44, crestShade);
  float bandMid = smoothstep(-0.02, 0.10, crestShade);

  vec3 col = mix(uBellyColor, uMidColor, bandMid);
  col = mix(col, uCrestColor, bandTop);

  // Subtle Xuan paper grain
  float paperGrain = hash21(floor(gl_FragCoord.xy * 0.75));
  col += (paperGrain - 0.5) * 0.012;

  // Delicate dark-ink rim accent strictly along upper billowing crests
  float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.5);
  float upperMask = smoothstep(0.36, 0.72, vNormY);
  col = mix(col, uInkColor, smoothstep(0.46, 0.80, fresnel) * upperMask * mix(0.44, 0.38, uIsDark));

  // Softly dissolve underside into transparent mist
  float edgeNoise = fbm2(vec2(vWorldPos.x * 2.6 - uTime * 0.05, vWorldPos.z * 2.4 + uBankSeed));
  float bottomFade = smoothstep(0.04, 0.34 + 0.12 * edgeNoise, vNormY);

  if (bottomFade < 0.08) discard;
  gl_FragColor = vec4(col, clamp(bottomFade, 0.0, 0.98));
  #include <colorspace_fragment>
}
`;

const CLOUD_3D_OUTLINE_VERT = /* glsl */ `
attribute vec3 aSmoothNormal;
attribute float aNormY;

uniform float uThickness;
uniform float uTime;
uniform float uGustImpulse;
uniform float uGustPhase;
uniform float uBankSeed;

varying float vNormY;
varying vec3 vWorldPos;

void main() {
  vNormY = aNormY;
  vec3 pos = position;

  float billow = sin(uTime * 0.75 + pos.x * 2.2 + uBankSeed) * 0.016
               + sin(pos.x * 2.4 - uGustPhase * 3.2 + uBankSeed) * uGustImpulse * 0.038;
  pos.y += billow * smoothstep(0.15, 0.9, aNormY);
  pos.x += uGustImpulse * 0.032 * smoothstep(0.2, 1.0, aNormY);

  // Taper outline smoothly away toward bottom mist skirt
  float upperWeight = smoothstep(0.22, 0.62, aNormY);
  vec3 extruded = pos + normalize(aSmoothNormal) * (uThickness * upperWeight);

  vec4 wp = modelMatrix * vec4(extruded, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CLOUD_3D_OUTLINE_FRAG = /* glsl */ `
uniform vec3 uInkColor;
uniform float uOpacity;

varying float vNormY;
varying vec3 vWorldPos;

void main() {
  // Crisp smooth dark-ink upper edge contours fading seamlessly before the cloud belly
  float upperFade = smoothstep(0.26, 0.56, vNormY);
  float alpha = uOpacity * upperFade;
  if (alpha < 0.03) discard;

  gl_FragColor = vec4(uInkColor, alpha);
  #include <colorspace_fragment>
}
`;

const CLOUD_MIST_BED_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CLOUD_MIST_BED_FRAG = /* glsl */ `
uniform float uTime;
uniform float uBankSeed;
uniform float uGustImpulse;
uniform vec3 uMistColor;
uniform float uOpacity;

varying vec2 vUv;

${GLSL_NOISE}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r >= 1.0) discard;

  float n = fbm2(vUv * 4.2 + vec2(-uTime * 0.05 - uGustImpulse * 0.2, uBankSeed));
  float radial = smoothstep(1.0, 0.22, r);
  float alpha = radial * (0.48 + 0.52 * n) * uOpacity;
  if (alpha < 0.01) discard;

  gl_FragColor = vec4(uMistColor, clamp(alpha, 0.0, 0.55));
  #include <colorspace_fragment>
}
`;

// ----------------------------------------------------------------------------
// 6. Tranquil Lake Moonlight Shimmer & Concentric Calligraphic Ink Ripples
// ----------------------------------------------------------------------------

const WATER_VERT = /* glsl */ `
varying vec2 vWorldXZ;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldXZ = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FRAG = /* glsl */ `
uniform float uTime;
uniform float uPhase;
uniform float uIsDark;
uniform float uGustImpulse;
uniform float uMoonCenterX;
uniform vec3 uMoonLitColor;
uniform vec3 uInkColor;
uniform vec3 uSoftInkColor;
uniform vec4 uRipple0;
uniform vec4 uRipple1;
uniform vec4 uRipple2;

varying vec2 vWorldXZ;

${GLSL_NOISE}

float evalRipple(vec2 xz, vec4 rip) {
  if (rip.w < 0.5) return 0.0;
  float age = rip.z;
  float d = length((xz - rip.xy) * vec2(1.0, 1.65));
  float front = age * 1.28;
  float ring = exp(-pow((d - front) * 7.2, 2.0));
  float echo = exp(-pow((d - max(0.0, front - 0.34)) * 8.2, 2.0)) * 0.62;
  float third = exp(-pow((d - max(0.0, front - 0.66)) * 9.0, 2.0)) * 0.34;
  float life = smoothstep(0.0, 0.14, age) * exp(-age * 0.68);
  float brushBreak = smoothstep(0.24, 0.72, fbm2(vec2(xz.x * 3.6, xz.y * 5.4)));
  return (ring + echo + third) * life * (0.46 + 0.54 * brushBreak);
}

void main() {
  vec2 xz = vWorldXZ;

  // Soft vignette into blank Xuan paper
  float edgeFade = smoothstep(4.6, 1.8, abs(xz.x)) * smoothstep(2.9, 0.85, abs(xz.y));
  if (edgeFade < 0.01) discard;

  float rip0 = evalRipple(xz, uRipple0);
  float rip1 = evalRipple(xz, uRipple1);
  float rip2 = evalRipple(xz, uRipple2);
  float rippleSignal = clamp(rip0 + rip1 + rip2, 0.0, 1.35);

  // Shimmering broken horizontal moonlight reflection path beneath the moon
  float phaseWidth = mix(0.22, 0.92, smoothstep(0.0, 1.0, uPhase));
  float phaseCenterX = uMoonCenterX + mix(0.22, 0.0, smoothstep(0.0, 0.85, uPhase));
  float rippleJitter = (fbm2(vec2(xz.x * 1.6, xz.y * 5.2 - uTime * 0.45)) - 0.5) * 0.32
                     + rippleSignal * 0.16
                     + sin(xz.y * 12.0 + uTime * 1.65) * (0.03 + 0.05 * uGustImpulse);

  float colDist = abs((xz.x - phaseCenterX) + rippleJitter) / max(0.16, phaseWidth);
  float zCol = smoothstep(2.2, -0.1, xz.y) * smoothstep(-2.4, -0.5, xz.y);

  // Fine calligraphic broken horizontal moonlight strokes
  float horizBands = sin(xz.y * 22.0 - uTime * 1.25 + fbm2(xz * 1.9) * 3.4);
  float brokenStrokes = fbm2(vec2(xz.x * 2.8 - uTime * 0.22, xz.y * 10.5));
  float pulse = 0.78 + 0.22 * sin(uTime * 1.8 + xz.y * 3.0);

  float moonReflection = smoothstep(1.10, 0.14, colDist)
                       * zCol
                       * smoothstep(0.05, 0.56, horizBands)
                       * smoothstep(0.34, 0.74, brokenStrokes)
                       * mix(0.45, 1.0, uPhase)
                       * pulse;

  // Delicate ink water-ripple strokes
  float inkWave = sin(xz.y * 14.0 + uTime * 0.82 + fbm2(xz * 1.3) * 2.8);
  float inkStrokeMask = smoothstep(0.80, 0.95, inkWave)
                      * smoothstep(0.40, 0.78, fbm2(vec2(xz.x * 1.6 + uTime * 0.12, xz.y * 6.0)));

  vec3 col = mix(uSoftInkColor, uInkColor, clamp(inkStrokeMask * 0.55 + rippleSignal * 0.48, 0.0, 1.0));
  col = mix(col, uMoonLitColor, clamp(moonReflection * 1.15, 0.0, 1.0));

  float inkAlpha = inkStrokeMask * 0.28 + rippleSignal * mix(0.46, 0.38, uIsDark);
  float glintAlpha = moonReflection * mix(0.78, 0.68, uIsDark);

  float alpha = max(inkAlpha, glintAlpha) * edgeFade;
  if (alpha < 0.01) discard;

  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.86));
  #include <colorspace_fragment>
}
`;

// ----------------------------------------------------------------------------
// 7. Delicate Ink Birds Gliding Across the Full Moon
// ----------------------------------------------------------------------------

const BIRD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BIRD_FRAG = /* glsl */ `
uniform vec3 uInkColor;
uniform float uOpacity;

varying vec2 vUv;

void main() {
  float wingTaper = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.16, vUv.x);
  float widthFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
  float alpha = uOpacity * wingTaper * widthFade;
  if (alpha < 0.01) discard;

  gl_FragColor = vec4(uInkColor, clamp(alpha, 0.0, 0.92));
  #include <colorspace_fragment>
}
`;

// ============================================================================
// PROCEDURAL 3D GEOMETRY BUILDERS
// ============================================================================

interface PeakLobe {
  u0: number;
  h: number;
  wLeft: number;
  wRight: number;
  sharp: number;
  vShift: number;
}

interface TerrainSpec {
  centerX: number;
  spanX: number;
  zCenter: number;
  arcZ: number;
  halfDepth: number;
  seed: number;
  fbmAmp: number;
  fbmFreq: number;
  nx: number;
  nz: number;
  peaks: PeakLobe[];
  plateau?: { u: number; v: number; radius: number; targetH: number };
}

interface TerrainResult {
  geometry: THREE.BufferGeometry;
  ridgeCurves: THREE.Vector3[][];
  samplePoint: (u: number, v: number) => THREE.Vector3;
}

function buildSculptedTerrainGeometry(spec: TerrainSpec, baseY: number): TerrainResult {
  const { nx, nz } = spec;

  const evalPosition = (u: number, v: number): THREE.Vector3 => {
    const xBase = spec.centerX + (u - 0.5) * spec.spanX;
    const zSpine =
      spec.zCenter +
      Math.sin(u * Math.PI) * spec.arcZ +
      Math.sin(u * Math.PI * 2.1 + spec.seed * 0.3) * 0.04;
    const depthScale = 0.65 + 0.35 * Math.sin(u * Math.PI);
    const z = zSpine + v * spec.halfDepth * depthScale;

    let peakH = 0;
    let crestOffsetV = 0.05 * Math.sin(u * 7.2 + spec.seed * 0.4);
    for (const pk of spec.peaks) {
      const du = u - pk.u0;
      const w = du < 0 ? pk.wLeft : pk.wRight;
      const lobe = Math.exp(-Math.pow(Math.abs(du) / w, pk.sharp));
      const hVal = pk.h * lobe;
      if (hVal > peakH) {
        peakH = peakH + (hVal - peakH) * 0.82 + Math.min(peakH, hVal) * 0.18;
      } else {
        peakH += hVal * 0.22;
      }
      crestOffsetV += pk.vShift * lobe;
    }

    const dv = Math.abs(v - crestOffsetV);
    const frontSteep = v < crestOffsetV ? 1.26 : 1.48;
    const crossEnv = Math.pow(Math.max(0, 1 - dv * dv), frontSteep);
    const longEnv = smoothstepJS(0.0, 0.09, u) * smoothstepJS(1.0, 0.91, u);

    const ridgeNoise = ridgedFbm2JS(
      xBase * spec.fbmFreq + 4.2,
      z * spec.fbmFreq + 2.7,
      spec.seed,
      4,
    );
    const detail = (ridgeNoise - 0.34) * spec.fbmAmp * Math.pow(crossEnv, 0.72);

    let h = (peakH * crossEnv + detail) * longEnv;

    if (spec.plateau) {
      const duP = (u - spec.plateau.u) * spec.spanX;
      const dvP = (v - spec.plateau.v) * spec.halfDepth;
      const distP = Math.hypot(duP, dvP);
      if (distP < spec.plateau.radius * 2.1) {
        const flatW = 1 - smoothstepJS(spec.plateau.radius * 0.42, spec.plateau.radius * 2.1, distP);
        h = h * (1 - flatW * 0.88) + spec.plateau.targetH * (flatW * 0.88);
      }
    }

    return new THREE.Vector3(xBase, baseY - 0.02 + Math.max(0, h), z);
  };

  const vertsX = nx + 1;
  const vertsZ = nz + 1;
  const positions = new Float32Array(vertsX * vertsZ * 3);
  const uvs = new Float32Array(vertsX * vertsZ * 2);
  const grid: THREE.Vector3[][] = [];

  let maxY = baseY;
  for (let ix = 0; ix <= nx; ix++) {
    const u = ix / nx;
    const col: THREE.Vector3[] = [];
    for (let iz = 0; iz <= nz; iz++) {
      const v = (iz / nz) * 2 - 1;
      const p = evalPosition(u, v);
      col.push(p);
      if (p.y > maxY) maxY = p.y;

      const idx = ix * vertsZ + iz;
      positions[idx * 3] = p.x;
      positions[idx * 3 + 1] = p.y;
      positions[idx * 3 + 2] = p.z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = iz / nz;
    }
    grid.push(col);
  }

  const indices: number[] = [];
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const a = ix * vertsZ + iz;
      const b = (ix + 1) * vertsZ + iz;
      const c = (ix + 1) * vertsZ + (iz + 1);
      const d = ix * vertsZ + (iz + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  prepareInkGeometry(geo, baseY, maxY);

  const mainSpine: THREE.Vector3[] = [];
  for (let ix = 3; ix <= nx - 3; ix++) {
    let bestPt = grid[ix][0];
    for (let iz = 1; iz <= nz; iz++) {
      if (grid[ix][iz].y > bestPt.y) bestPt = grid[ix][iz];
    }
    if (bestPt.y > baseY + 0.08) {
      mainSpine.push(bestPt.clone().add(new THREE.Vector3(0, 0.006, 0.006)));
    }
  }

  const spurLeft: THREE.Vector3[] = [];
  const spurRight: THREE.Vector3[] = [];
  for (let iz = Math.floor(nz * 0.16); iz <= Math.floor(nz * 0.54); iz++) {
    const ixL = Math.floor(nx * 0.24 + (iz - nz * 0.5) * 0.30);
    if (ixL >= 2 && ixL <= nx - 2) {
      const pt = grid[ixL][iz];
      if (pt.y > baseY + 0.08) spurLeft.push(pt.clone().add(new THREE.Vector3(0, 0.005, 0.005)));
    }
    const ixR = Math.floor(nx * 0.72 - (iz - nz * 0.5) * 0.24);
    if (ixR >= 2 && ixR <= nx - 2) {
      const pt = grid[ixR][iz];
      if (pt.y > baseY + 0.08) spurRight.push(pt.clone().add(new THREE.Vector3(0, 0.005, 0.005)));
    }
  }

  const ridgeCurves = [mainSpine, spurLeft, spurRight].filter(arr => arr.length >= 4);
  return { geometry: geo, ridgeCurves, samplePoint: evalPosition };
}

/**
 * Octagonal concave flying-eave Chinese pavilion roof ("重檐翘角").
 */
function buildCurvedEaveRoofGeometry(
  outerRadius: number,
  height: number,
  upturn: number,
): { geometry: THREE.BufferGeometry; ridgeCurves: THREE.Vector3[][] } {
  const sides = 8;
  const rings = 7;
  const grid: THREE.Vector3[][] = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const rad = Math.max(0.004, outerRadius * t);
    const droopY = height * (1 - Math.pow(t, 0.72));
    const flareY = upturn * Math.pow(Math.max(0, t - 0.52) / 0.48, 2.0);
    const row: THREE.Vector3[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + Math.PI / sides;
      const cornerRad = rad * 1.04;
      row.push(
        new THREE.Vector3(
          Math.cos(a) * cornerRad,
          droopY + flareY,
          Math.sin(a) * cornerRad,
        ),
      );
    }
    grid.push(row);
  }

  const positions: number[] = [];
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const sNext = (s + 1) % sides;
      const a = grid[r][s];
      const b = grid[r][sNext];
      const c = grid[r + 1][sNext];
      const d = grid[r + 1][s];
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      positions.push(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  prepareInkGeometry(geo);

  const ridgeCurves: THREE.Vector3[][] = [];
  for (let s = 0; s < sides; s++) {
    const pts: THREE.Vector3[] = [];
    for (let r = 0; r <= rings; r++) {
      pts.push(grid[r][s].clone().add(new THREE.Vector3(0, 0.003, 0)));
    }
    ridgeCurves.push(pts);
  }
  ridgeCurves.push([...grid[rings], grid[rings][0]].map(p => p.clone()));

  return { geometry: geo, ridgeCurves };
}

function makeTaperedTubeGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  tubularSegments: number,
  radiusStart: number,
  radiusEnd: number,
  radialSegments: number,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const vPos = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);
    const normal = frames.normals[i];
    const binormal = frames.binormals[i];
    const knotWave = 1.0 + 0.08 * Math.sin(t * 20.0);
    const radius = THREE.MathUtils.lerp(radiusStart, radiusEnd, Math.pow(t, 0.78)) * knotWave;

    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = -Math.cos(v);

      N.x = cos * normal.x + sin * binormal.x;
      N.y = cos * normal.y + sin * binormal.y;
      N.z = cos * normal.z + sin * binormal.z;
      N.normalize();

      vPos.x = P.x + radius * N.x;
      vPos.y = P.y + radius * N.y;
      vPos.z = P.z + radius * N.z;

      positions.push(vPos.x, vPos.y, vPos.z);
      normals.push(N.x, N.y, N.z);
      uvs.push(t, j / radialSegments);
    }
  }

  for (let j = 1; j <= tubularSegments; j++) {
    for (let i = 1; i <= radialSegments; i++) {
      const a = (radialSegments + 1) * (j - 1) + (i - 1);
      const b = (radialSegments + 1) * j + (i - 1);
      const c = (radialSegments + 1) * j + i;
      const d = (radialSegments + 1) * (j - 1) + i;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setIndex(indices);
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return prepareInkGeometry(geom);
}

/**
 * Thin layered scalloped Song pine-needle cloud pad ("松针云团"), never a heavy oval blob.
 */
function makePineCloudPadGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 22, 12);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const ang = Math.atan2(z, x);
    const scallop = 0.88 + 0.14 * Math.sin(ang * 5.0 + seed) + 0.08 * Math.cos(ang * 9.0 + seed * 1.7);
    const dome = y > 0 ? y * 1.0 : y * 0.28;
    const crown = Math.sin(ang * 3.0 + seed) * 0.12 * Math.max(0, y);

    x *= rx * scallop;
    z *= rz * scallop;
    y = (dome + crown) * ry;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return prepareInkGeometry(geo);
}

/**
 * Organic sculpted 3D billowing cloud dome ("三渲二立体流云") with flat mist belly
 * and billowing rounded upper lobes.
 */
function makeSculptedCloudDomeGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 24, 16);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const n = noise2JS(x * 2.2, z * 2.2 + y * 1.4, seed);
    const billow = 0.86 + 0.28 * n;

    // Rounded billowing upper cushion, gently flattened soft underside
    const shapedY = y >= 0 ? Math.pow(y, 0.82) * billow : y * 0.22;

    x *= rx * (0.94 + 0.12 * n);
    z *= rz * (0.94 + 0.12 * n);
    y = shapedY * ry;

    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return prepareInkGeometry(geo, minY, maxY);
}

function makeInkBirdWingGeometry(sideSign: number): THREE.BufferGeometry {
  const segsU = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segsU; i++) {
    const t = i / segsU;
    const x = sideSign * t * 0.22;
    const y = Math.sin(t * Math.PI * 0.85) * 0.068 - t * t * 0.04;
    const z = -t * 0.042;
    const halfWidth = 0.022 * (1 - t * 0.88) * (0.55 + 0.45 * Math.sin(t * Math.PI));

    positions.push(x, y, z - halfWidth);
    uvs.push(t, 0);
    positions.push(x, y + halfWidth * 0.35, z + halfWidth);
    uvs.push(t, 1);
  }

  for (let i = 0; i < segsU; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    indices.push(a, c, b);
    indices.push(c, d, b);
  }

  const geom = new THREE.BufferGeometry();
  geom.setIndex(indices);
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

// ============================================================================
// PALETTE & SCENE ENTRY
// ============================================================================

interface SceneTones {
  ink: THREE.Color;
  inkSoft: THREE.Color;
  moonLit: THREE.Color;
  moonMaria: THREE.Color;
  moonDeepMaria: THREE.Color;
  moonPenumbra: THREE.Color;
  moonEarthshine: THREE.Color;
  starColor: THREE.Color;
  haloColor: THREE.Color;
  haloRim: THREE.Color;
  cliffLit: THREE.Color;
  cliffMidLight: THREE.Color;
  cliffMidShadow: THREE.Color;
  cliffDeepShadow: THREE.Color;
  mistTint: THREE.Color;
  pavLit: THREE.Color;
  pavMid: THREE.Color;
  pavShadow: THREE.Color;
  pineLit: THREE.Color;
  pineMid: THREE.Color;
  pineShadow: THREE.Color;
  cloudCrest: THREE.Color;
  cloudMid: THREE.Color;
  cloudBelly: THREE.Color;
}

function resolveTones(p: InkGalleryPalette): SceneTones {
  if (p.isDark) {
    return {
      ink: new THREE.Color(0xece8df),
      inkSoft: new THREE.Color(0xa6a095),
      moonLit: new THREE.Color(0xf0ece2),
      moonMaria: new THREE.Color(0xcbc4b7),
      moonDeepMaria: new THREE.Color(0x9b9488),
      moonPenumbra: new THREE.Color(0x1b1a17),
      moonEarthshine: new THREE.Color(0x282622),
      starColor: new THREE.Color(0xece8df),
      haloColor: new THREE.Color(0x7c766b),
      haloRim: new THREE.Color(0xdad4c8),
      cliffLit: new THREE.Color(0xcfc9be),
      cliffMidLight: new THREE.Color(0x7e7970),
      cliffMidShadow: new THREE.Color(0x423f3a),
      cliffDeepShadow: new THREE.Color(0x1b1a18),
      mistTint: new THREE.Color(0x3a3833),
      pavLit: new THREE.Color(0xdad5ca),
      pavMid: new THREE.Color(0x6e6a62),
      pavShadow: new THREE.Color(0x282623),
      pineLit: new THREE.Color(0x9a958b),
      pineMid: new THREE.Color(0x4d4a44),
      pineShadow: new THREE.Color(0x23211e),
      cloudCrest: new THREE.Color(0xcbc5b9),
      cloudMid: new THREE.Color(0x78736a),
      cloudBelly: new THREE.Color(0x46433e),
    };
  }
  return {
    ink: new THREE.Color(0x161513),
    inkSoft: new THREE.Color(0x646058),
    moonLit: new THREE.Color(0xfaf7f0),
    moonMaria: new THREE.Color(0xdad4c8),
    moonDeepMaria: new THREE.Color(0x8a847a),
    moonPenumbra: new THREE.Color(0x938d82),
    moonEarthshine: new THREE.Color(0xbdb7aa),
    starColor: new THREE.Color(0x524e47),
    haloColor: new THREE.Color(0xe8e3d8),
    haloRim: new THREE.Color(0xfcf9f2),
    cliffLit: new THREE.Color(0xfaf7f0),
    cliffMidLight: new THREE.Color(0xdcd7cd),
    cliffMidShadow: new THREE.Color(0x747068),
    cliffDeepShadow: new THREE.Color(0x22201d),
    mistTint: new THREE.Color(0xe5e0d5),
    pavLit: new THREE.Color(0xfaf7f0),
    pavMid: new THREE.Color(0xd8d3c8),
    pavShadow: new THREE.Color(0x2c2926),
    pineLit: new THREE.Color(0x7e7970),
    pineMid: new THREE.Color(0x423f3a),
    pineShadow: new THREE.Color(0x211f1c),
    cloudCrest: new THREE.Color(0xfaf7f0),
    cloudMid: new THREE.Color(0xebe6dc),
    cloudBelly: new THREE.Color(0xdfd9ce),
  };
}

export function createInkMoonScene(
  host: HTMLElement,
  completed: number,
  total: number,
  dark = false,
): InkPrototypeHandle {
  let isDark = dark;
  let palette: InkGalleryPalette = getInkGalleryColors(isDark);
  let tones = resolveTones(palette);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return {
      setProgress: () => {},
      triggerInteract: () => {},
      setPaused: () => {},
      setDark: () => {},
      resize: () => {},
      dispose: () => {},
    };
  }
  const gl = renderer.getContext();
  if (!gl) {
    renderer.dispose();
    return {
      setProgress: () => {},
      triggerInteract: () => {},
      setPaused: () => {},
      setDark: () => {},
      resize: () => {},
      dispose: () => {},
    };
  }
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));

  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 60);

  const world = new THREE.Group();
  scene.add(world);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const WATER_Y = -0.96;
  const MOON_POS = new THREE.Vector3(0.76, 1.04, -0.44);

  const initTotal = Math.max(0, Math.round(total) || 0);
  let isComplete = initTotal > 0 && completed >= initTotal;
  let targetPhase = initTotal > 0 ? clamp(completed / initTotal, 0, 1) : 0;
  let currentPhase = targetPhase;

  const primaryInkLineMat = trackMat(
    new THREE.LineBasicMaterial({
      color: tones.ink,
      transparent: true,
      opacity: 0.88,
    }),
  );
  const ridgeLineMat = trackMat(
    new THREE.LineBasicMaterial({
      color: tones.ink,
      transparent: true,
      opacity: 0.42,
    }),
  );

  // =========================================================================
  // 1. Opaque Song-Dynasty "三渲二" Lunar Sphere (2048x1024 Albedo + Height)
  // =========================================================================
  const moonGroup = new THREE.Group();
  moonGroup.position.copy(MOON_POS);
  world.add(moonGroup);

  const computeSunAxis = (phase: number): THREE.Vector3 => {
    const p = clamp(phase, 0, 1);
    // 0/6 -> crescent sickle (蛾眉新月); 3/6 -> ~0.49*PI bisect; 6/6 -> ~0.06*PI full face lit
    const angle = (0.835 - 0.605 * p - 0.17 * p * p) * Math.PI;
    const y = 0.06 + 0.02 * p + 0.06 * p * p;
    return new THREE.Vector3(Math.sin(angle), y, Math.cos(angle)).normalize();
  };

  const { albedoTex: lunarAlbedoTex, heightTex: lunarHeightTex } = createLunarInkTextures(
    renderer.capabilities.getMaxAnisotropy(),
  );
  trackTex(lunarAlbedoTex);
  trackTex(lunarHeightTex);

  const moonGeom = trackGeom(new THREE.SphereGeometry(1.14, 96, 72));
  const moonMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: MOON_VERT,
      fragmentShader: MOON_FRAG,
      transparent: false,
      depthWrite: true,
      depthTest: true,
      uniforms: {
        uPhase: { value: currentPhase },
        uTime: { value: 0 },
        uIsDark: { value: isDark ? 1 : 0 },
        uLunarMap: { value: lunarAlbedoTex },
        uHeightMap: { value: lunarHeightTex },
        uLitColor: { value: tones.moonLit.clone() },
        uMariaColor: { value: tones.moonMaria.clone() },
        uDeepMariaColor: { value: tones.moonDeepMaria.clone() },
        uPenumbraColor: { value: tones.moonPenumbra.clone() },
        uEarthshineColor: { value: tones.moonEarthshine.clone() },
        uInkColor: { value: tones.ink.clone() },
        uSunAxis: { value: computeSunAxis(currentPhase) },
      },
    }),
  );
  const moonMesh = new THREE.Mesh(moonGeom, moonMat);
  moonGroup.add(moonMesh);

  // Clean calligraphic dark-ink outer brush rim on lit arc & serene soft ink on earthshine arc
  const moonOutlineMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: MOON_OUTLINE_VERT,
      fragmentShader: MOON_OUTLINE_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      uniforms: {
        uThickness: { value: 0.0085 },
        uPhase: { value: currentPhase },
        uIsDark: { value: isDark ? 1 : 0 },
        uInkColor: { value: tones.ink.clone() },
        uSoftInkColor: { value: tones.inkSoft.clone() },
        uSunAxis: { value: computeSunAxis(currentPhase) },
      },
    }),
  );
  const moonOutlineMesh = new THREE.Mesh(moonGeom, moonOutlineMat);
  moonOutlineMesh.renderOrder = 4;
  moonGroup.add(moonOutlineMesh);

  // Soft breathing translucent mist halo behind moon (月晕)
  const haloGeom = trackGeom(new THREE.PlaneGeometry(6.2, 6.2));
  const haloMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: currentPhase },
        uIsDark: { value: isDark ? 1 : 0 },
        uGustImpulse: { value: 0 },
        uHaloColor: { value: tones.haloColor.clone() },
        uRimColor: { value: tones.haloRim.clone() },
      },
    }),
  );
  const haloMesh = new THREE.Mesh(haloGeom, haloMat);
  haloMesh.renderOrder = 1;
  world.add(haloMesh);

  // Sparse handful of ultra-delicate tiny distant ink star-specks (疏星几点) on parallax sky backdrop
  const starGroup = new THREE.Group();
  scene.add(starGroup);

  const starSpecs: [number, number, number, number][] = [
    [-3.38, 2.38, -5.8, 4.4],
    [-2.72, 1.85, -5.5, 3.3],
    [-1.94, 2.72, -6.0, 4.8],
    [-1.24, 2.18, -5.7, 3.1],
    [-0.66, 2.86, -6.1, 3.8],
    [-0.30, 1.78, -5.4, 2.9],
    [0.18, 3.16, -6.0, 4.1],
    [2.42, 3.04, -5.9, 3.6],
    [3.12, 2.48, -5.7, 4.7],
    [3.56, 1.78, -5.5, 3.4],
    [3.82, 0.94, -5.8, 4.0],
    [2.92, 0.38, -5.4, 3.2],
    [-3.62, 1.42, -5.7, 3.5],
    [-1.58, 1.54, -5.6, 2.8],
    [1.88, 3.24, -6.2, 3.4],
    [3.36, 2.90, -6.1, 3.0],
  ];
  const starPositions = new Float32Array(starSpecs.length * 3);
  const starSizes = new Float32Array(starSpecs.length);
  const starSeeds = new Float32Array(starSpecs.length);
  starSpecs.forEach(([x, y, z, sz], idx) => {
    starPositions[idx * 3] = x;
    starPositions[idx * 3 + 1] = y;
    starPositions[idx * 3 + 2] = z;
    starSizes[idx] = sz;
    starSeeds[idx] = idx * 1.73 + 0.5;
  });
  const starGeom = trackGeom(new THREE.BufferGeometry());
  starGeom.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeom.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeom.setAttribute('aSeed', new THREE.BufferAttribute(starSeeds, 1));

  const starMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      uniforms: {
        uPixelRatio: { value: renderer.getPixelRatio() },
        uTime: { value: 0 },
        uPhase: { value: currentPhase },
        uIsDark: { value: isDark ? 1 : 0 },
        uStarColor: { value: tones.starColor.clone() },
      },
    }),
  );
  const starPoints = new THREE.Points(starGeom, starMat);
  starPoints.renderOrder = 0;
  starGroup.add(starPoints);

  // =========================================================================
  // 2. Subtle Far Pale-Ink Ridge Behind Cloud Sea (San Yuan Depth, Low Profile)
  // =========================================================================
  const farRidgeRes = buildSculptedTerrainGeometry(
    {
      centerX: -0.35,
      spanX: 3.4,
      zCenter: -1.65,
      arcZ: -0.10,
      halfDepth: 0.42,
      seed: 19,
      fbmAmp: 0.16,
      fbmFreq: 1.65,
      nx: 44,
      nz: 22,
      peaks: [
        { u0: 0.24, h: 0.62, wLeft: 0.18, wRight: 0.20, sharp: 1.55, vShift: 0.03 },
        { u0: 0.52, h: 0.78, wLeft: 0.18, wRight: 0.22, sharp: 1.62, vShift: -0.04 },
      ],
    },
    WATER_Y,
  );
  trackGeom(farRidgeRes.geometry);

  const farRidgeMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: SHANSHUI_VERT,
      fragmentShader: SHANSHUI_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uLitColor: { value: tones.mistTint.clone() },
        uMidLightColor: { value: tones.mistTint.clone() },
        uMidShadowColor: { value: tones.cliffMidLight.clone() },
        uDeepShadowColor: { value: tones.cliffMidShadow.clone() },
        uMistTintColor: { value: tones.mistTint.clone() },
        uInkColor: { value: tones.inkSoft.clone() },
        uLightDir: { value: new THREE.Vector3(0.56, 0.72, 0.42).normalize() },
        uTime: { value: 0 },
        uLayerFade: { value: 0.34 },
        uMoonBoost: { value: currentPhase },
      },
    }),
  );
  const farRidgeMesh = new THREE.Mesh(farRidgeRes.geometry, farRidgeMat);
  farRidgeMesh.renderOrder = 1;
  world.add(farRidgeMesh);

  // =========================================================================
  // 3. Sculpted Foreground Cliff Promontory (Lower-Left, 48x32 Pima-cun Mesh)
  // =========================================================================
  const cliffRes = buildSculptedTerrainGeometry(
    {
      centerX: -1.32,
      spanX: 2.30,
      zCenter: 0.44,
      arcZ: 0.06,
      halfDepth: 0.64,
      seed: 67,
      fbmAmp: 0.20,
      fbmFreq: 2.25,
      nx: 48,
      nz: 32,
      peaks: [
        { u0: 0.26, h: 1.18, wLeft: 0.16, wRight: 0.18, sharp: 1.68, vShift: -0.06 },
        { u0: 0.58, h: 0.96, wLeft: 0.18, wRight: 0.16, sharp: 1.62, vShift: 0.04 },
        { u0: 0.80, h: 0.56, wLeft: 0.14, wRight: 0.13, sharp: 1.50, vShift: 0.06 },
      ],
      plateau: { u: 0.60, v: 0.04, radius: 0.24, targetH: 0.94 },
    },
    WATER_Y,
  );
  trackGeom(cliffRes.geometry);

  const cliffMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: SHANSHUI_VERT,
      fragmentShader: SHANSHUI_FRAG,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      uniforms: {
        uLitColor: { value: tones.cliffLit.clone() },
        uMidLightColor: { value: tones.cliffMidLight.clone() },
        uMidShadowColor: { value: tones.cliffMidShadow.clone() },
        uDeepShadowColor: { value: tones.cliffDeepShadow.clone() },
        uMistTintColor: { value: tones.mistTint.clone() },
        uInkColor: { value: tones.ink.clone() },
        uLightDir: { value: new THREE.Vector3(0.58, 0.72, 0.40).normalize() },
        uTime: { value: 0 },
        uLayerFade: { value: 1.0 },
        uMoonBoost: { value: currentPhase },
      },
    }),
  );

  const cliffOutlineMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: SHANSHUI_OUTLINE_VERT,
      fragmentShader: SHANSHUI_OUTLINE_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uInkColor: { value: tones.ink.clone() },
        uMistOutlineColor: { value: tones.mistTint.clone() },
        uThickness: { value: 0.014 },
        uOrganicAmp: { value: 0.24 },
        uTime: { value: 0 },
        uLayerFade: { value: 1.0 },
        uOpacity: { value: 0.90 },
      },
    }),
  );

  const cliffMesh = new THREE.Mesh(cliffRes.geometry, cliffMat);
  cliffMesh.renderOrder = 5;
  const cliffOutlineMesh = new THREE.Mesh(cliffRes.geometry, cliffOutlineMat);
  cliffOutlineMesh.renderOrder = 5;
  world.add(cliffMesh, cliffOutlineMesh);

  for (const pts of cliffRes.ridgeCurves) {
    const rGeo = trackGeom(new THREE.BufferGeometry().setFromPoints(pts));
    const rLine = new THREE.Line(rGeo, ridgeLineMat);
    rLine.renderOrder = 6;
    world.add(rLine);
  }

  // =========================================================================
  // 4. Miniature Curving Double-Eave Song Pavilion ("望月亭") + Scholar
  // =========================================================================
  const pavAnchor = cliffRes.samplePoint(0.60, 0.04);
  const pavGroup = new THREE.Group();
  pavGroup.position.set(pavAnchor.x, pavAnchor.y - 0.015, pavAnchor.z);
  pavGroup.rotation.y = 0.22;
  world.add(pavGroup);

  const pavMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: CEL_INK_VERT,
      fragmentShader: CEL_INK_FRAG,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      uniforms: {
        uLitColor: { value: tones.pavLit.clone() },
        uMidColor: { value: tones.pavMid.clone() },
        uShadowColor: { value: tones.pavShadow.clone() },
        uHatchColor: { value: tones.ink.clone() },
        uLightDir: { value: new THREE.Vector3(0.58, 0.72, 0.40).normalize() },
        uHatchScale: { value: 0.18 },
        uHatchIntensity: { value: 0.28 },
        uMoonBoost: { value: currentPhase },
        uOpacity: { value: 1.0 },
        uSwayAmp: { value: 0 },
        uTime: { value: 0 },
        uGustImpulse: { value: 0 },
      },
    }),
  );

  const pillarMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: CEL_INK_VERT,
      fragmentShader: CEL_INK_FRAG,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      uniforms: {
        uLitColor: { value: tones.pineMid.clone() },
        uMidColor: { value: tones.pineShadow.clone() },
        uShadowColor: { value: tones.cliffDeepShadow.clone() },
        uHatchColor: { value: tones.ink.clone() },
        uLightDir: { value: new THREE.Vector3(0.58, 0.72, 0.40).normalize() },
        uHatchScale: { value: 0.20 },
        uHatchIntensity: { value: 0.20 },
        uMoonBoost: { value: currentPhase },
        uOpacity: { value: 1.0 },
        uSwayAmp: { value: 0 },
        uTime: { value: 0 },
        uGustImpulse: { value: 0 },
      },
    }),
  );

  const pavOutlineMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: BRUSH_OUTLINE_VERT,
      fragmentShader: BRUSH_OUTLINE_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uInkColor: { value: tones.ink.clone() },
        uThickness: { value: 0.0085 },
        uOrganicAmp: { value: 0.18 },
        uSwayAmp: { value: 0 },
        uTime: { value: 0 },
        uGustImpulse: { value: 0 },
        uOpacity: { value: 0.90 },
      },
    }),
  );

  const addPavPiece = (
    geo: THREE.BufferGeometry,
    pos: [number, number, number],
    mat: THREE.ShaderMaterial = pavMat,
    addCreases = true,
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.renderOrder = 6;
    const outline = new THREE.Mesh(geo, pavOutlineMat);
    outline.position.copy(mesh.position);
    outline.renderOrder = 6;
    if (addCreases) {
      const edgeGeo = trackGeom(new THREE.EdgesGeometry(geo, 28));
      const edges = new THREE.LineSegments(edgeGeo, primaryInkLineMat);
      edges.renderOrder = 6;
      mesh.add(edges);
    }
    pavGroup.add(mesh, outline);
    return mesh;
  };

  // Stone terrace plinth + balustrade posts + slender pillars + upper body + finial
  const plinthGeo = trackGeom(prepareInkGeometry(new THREE.CylinderGeometry(0.185, 0.215, 0.048, 8)));
  const pillarGeo = trackGeom(prepareInkGeometry(new THREE.CylinderGeometry(0.0095, 0.011, 0.155, 6)));
  const postGeo = trackGeom(prepareInkGeometry(new THREE.CylinderGeometry(0.0055, 0.0055, 0.046, 5)));
  const upperDrumGeo = trackGeom(prepareInkGeometry(new THREE.CylinderGeometry(0.092, 0.102, 0.068, 8)));
  const finialGeo = trackGeom(prepareInkGeometry(new THREE.OctahedronGeometry(0.024, 0)));

  addPavPiece(plinthGeo, [0, 0.024, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addPavPiece(pillarGeo, [Math.cos(a) * 0.124, 0.122, Math.sin(a) * 0.124], pillarMat, false);
    addPavPiece(postGeo, [Math.cos(a) * 0.168, 0.068, Math.sin(a) * 0.168], pillarMat, false);
  }

  // Wrap-around balustrade rails
  for (const railY of [0.062, 0.086]) {
    const railPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      railPts.push(new THREE.Vector3(Math.cos(a) * 0.168, railY, Math.sin(a) * 0.168));
    }
    const railGeo = trackGeom(new THREE.BufferGeometry().setFromPoints(railPts));
    const railLine = new THREE.Line(railGeo, primaryInkLineMat);
    railLine.renderOrder = 6;
    pavGroup.add(railLine);
  }

  // Lower & Upper Concave Flying-Eave Roofs
  const lowerRoof = buildCurvedEaveRoofGeometry(0.275, 0.098, 0.056);
  const upperRoof = buildCurvedEaveRoofGeometry(0.190, 0.106, 0.048);
  trackGeom(lowerRoof.geometry);
  trackGeom(upperRoof.geometry);

  const lowerRoofMesh = addPavPiece(lowerRoof.geometry, [0, 0.188, 0], pavMat, false);
  for (const pts of lowerRoof.ridgeCurves) {
    const rg = trackGeom(new THREE.BufferGeometry().setFromPoints(pts));
    const rl = new THREE.Line(rg, primaryInkLineMat);
    rl.renderOrder = 6;
    lowerRoofMesh.add(rl);
  }

  addPavPiece(upperDrumGeo, [0, 0.282, 0]);

  const upperRoofMesh = addPavPiece(upperRoof.geometry, [0, 0.308, 0], pavMat, false);
  for (const pts of upperRoof.ridgeCurves) {
    const rg = trackGeom(new THREE.BufferGeometry().setFromPoints(pts));
    const rl = new THREE.Line(rg, primaryInkLineMat);
    rl.renderOrder = 6;
    upperRoofMesh.add(rl);
  }

  addPavPiece(finialGeo, [0, 0.436, 0]);

  // Tiny ink silhouette of a solitary scholar looking toward the moon (高士望月)
  const scholarGroup = new THREE.Group();
  scholarGroup.position.set(0.085, 0.048, 0.045);
  scholarGroup.rotation.y = 0.52;
  pavGroup.add(scholarGroup);

  const robeGeo = trackGeom(prepareInkGeometry(new THREE.ConeGeometry(0.022, 0.072, 10)));
  const scholarHeadGeo = trackGeom(prepareInkGeometry(new THREE.SphereGeometry(0.011, 10, 8)));
  const scholarCapGeo = trackGeom(prepareInkGeometry(new THREE.CylinderGeometry(0.008, 0.010, 0.012, 8)));

  const robeMesh = new THREE.Mesh(robeGeo, pillarMat);
  robeMesh.position.y = 0.036;
  robeMesh.renderOrder = 6;
  const scholarHead = new THREE.Mesh(scholarHeadGeo, pillarMat);
  scholarHead.position.set(0.003, 0.078, 0);
  scholarHead.renderOrder = 6;
  const scholarCap = new THREE.Mesh(scholarCapGeo, pillarMat);
  scholarCap.position.set(0.003, 0.090, 0);
  scholarCap.renderOrder = 6;
  scholarGroup.add(robeMesh, scholarHead, scholarCap);

  // =========================================================================
  // 5. Delicate Airy Cliff Pine Extending Past Pavilion Corner
  //    (Sinuous TubeGeometry + Thin Layered 松针云团 Pads, ZERO solid blobs)
  // =========================================================================
  const pineAnchor = cliffRes.samplePoint(0.32, -0.02);
  const pineRoot = new THREE.Group();
  pineRoot.position.set(pineAnchor.x, pineAnchor.y - 0.025, pineAnchor.z - 0.02);
  world.add(pineRoot);

  const barkMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: CEL_INK_VERT,
      fragmentShader: CEL_INK_FRAG,
      transparent: true,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      uniforms: {
        uLitColor: { value: tones.pineLit.clone() },
        uMidColor: { value: tones.pineMid.clone() },
        uShadowColor: { value: tones.pineShadow.clone() },
        uHatchColor: { value: tones.ink.clone() },
        uLightDir: { value: new THREE.Vector3(0.58, 0.72, 0.40).normalize() },
        uHatchScale: { value: 0.22 },
        uHatchIntensity: { value: 0.34 },
        uMoonBoost: { value: currentPhase },
        uOpacity: { value: 1.0 },
        uSwayAmp: { value: 0.85 },
        uTime: { value: 0 },
        uGustImpulse: { value: 0 },
      },
    }),
  );

  const barkOutlineMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: BRUSH_OUTLINE_VERT,
      fragmentShader: BRUSH_OUTLINE_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uInkColor: { value: tones.ink.clone() },
        uThickness: { value: 0.0052 },
        uOrganicAmp: { value: 0.22 },
        uSwayAmp: { value: 0.85 },
        uTime: { value: 0 },
        uGustImpulse: { value: 0 },
        uOpacity: { value: 0.88 },
      },
    }),
  );

  const pineBranches = [
    {
      // Main gnarled trunk rising beside pavilion & sweeping past eave corner
      pts: [
        new THREE.Vector3(0.0, 0.0, 0.0),
        new THREE.Vector3(-0.08, 0.22, -0.04),
        new THREE.Vector3(0.06, 0.44, -0.02),
        new THREE.Vector3(0.42, 0.56, 0.04),
        new THREE.Vector3(0.84, 0.54, 0.08),
      ],
      r0: 0.036,
      r1: 0.008,
    },
    {
      // Upper arching crown bough
      pts: [
        new THREE.Vector3(0.10, 0.45, -0.02),
        new THREE.Vector3(0.28, 0.66, -0.05),
        new THREE.Vector3(0.52, 0.74, -0.04),
      ],
      r0: 0.018,
      r1: 0.006,
    },
    {
      // Left-leaning counterbalance twig
      pts: [
        new THREE.Vector3(-0.04, 0.32, -0.03),
        new THREE.Vector3(-0.26, 0.44, 0.02),
        new THREE.Vector3(-0.42, 0.48, 0.05),
      ],
      r0: 0.015,
      r1: 0.005,
    },
    {
      // Slender dipping tip twig extending toward center
      pts: [
        new THREE.Vector3(0.62, 0.55, 0.06),
        new THREE.Vector3(0.82, 0.46, 0.10),
        new THREE.Vector3(1.02, 0.49, 0.12),
      ],
      r0: 0.011,
      r1: 0.004,
    },
  ];

  for (const b of pineBranches) {
    const curve = new THREE.CatmullRomCurve3(b.pts);
    const tubeGeo = trackGeom(makeTaperedTubeGeometry(curve, 24, b.r0, b.r1, 8));
    const mesh = new THREE.Mesh(tubeGeo, barkMat);
    mesh.renderOrder = 6;
    const outline = new THREE.Mesh(tubeGeo, barkOutlineMat);
    outline.renderOrder = 6;
    pineRoot.add(mesh, outline);
  }

  // Thin layered 松针云团 soft ink-wash needle pads
  const padTierSpecs = [
    {
      pos: new THREE.Vector3(0.52, 0.75, -0.04),
      rotZ: -0.04,
      layers: [
        { dx: 0, dy: 0, dz: 0, rx: 0.21, ry: 0.024, rz: 0.14, seed: 1.1 },
        { dx: 0.07, dy: -0.024, dz: 0.03, rx: 0.15, ry: 0.020, rz: 0.11, seed: 2.3 },
      ],
    },
    {
      pos: new THREE.Vector3(0.26, 0.65, -0.05),
      rotZ: 0.06,
      layers: [
        { dx: 0, dy: 0, dz: 0, rx: 0.17, ry: 0.022, rz: 0.12, seed: 3.5 },
        { dx: -0.06, dy: -0.020, dz: 0.02, rx: 0.12, ry: 0.018, rz: 0.09, seed: 4.7 },
      ],
    },
    {
      pos: new THREE.Vector3(0.84, 0.55, 0.08),
      rotZ: -0.05,
      layers: [
        { dx: 0, dy: 0, dz: 0, rx: 0.19, ry: 0.022, rz: 0.13, seed: 5.9 },
        { dx: -0.08, dy: 0.022, dz: -0.02, rx: 0.14, ry: 0.018, rz: 0.10, seed: 6.8 },
      ],
    },
    {
      pos: new THREE.Vector3(1.03, 0.50, 0.12),
      rotZ: -0.08,
      layers: [
        { dx: 0, dy: 0, dz: 0, rx: 0.16, ry: 0.020, rz: 0.11, seed: 7.4 },
      ],
    },
    {
      pos: new THREE.Vector3(-0.42, 0.49, 0.05),
      rotZ: 0.08,
      layers: [
        { dx: 0, dy: 0, dz: 0, rx: 0.16, ry: 0.021, rz: 0.12, seed: 8.9 },
        { dx: 0.06, dy: -0.020, dz: -0.02, rx: 0.12, ry: 0.017, rz: 0.09, seed: 9.6 },
      ],
    },
  ];

  const pinePads: PinePadEntry[] = [];

  padTierSpecs.forEach((tier, idx) => {
    const pGroup = new THREE.Group();
    pGroup.position.copy(tier.pos);
    pGroup.rotation.z = tier.rotZ;
    pineRoot.add(pGroup);

    const tierMats: THREE.ShaderMaterial[] = [];

    for (const l of tier.layers) {
      const padGeo = trackGeom(makePineCloudPadGeometry(l.rx, l.ry, l.rz, l.seed));
      const padMat = trackMat(
        new THREE.ShaderMaterial({
          vertexShader: PINE_PAD_VERT,
          fragmentShader: PINE_PAD_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: {
            uLitColor: { value: tones.pineLit.clone() },
            uMidColor: { value: tones.pineMid.clone() },
            uShadowColor: { value: tones.pineShadow.clone() },
            uInkColor: { value: tones.ink.clone() },
            uLightDir: { value: new THREE.Vector3(0.58, 0.72, 0.40).normalize() },
            uPadSize: { value: new THREE.Vector2(l.rx, l.rz) },
            uTime: { value: 0 },
            uGustImpulse: { value: 0 },
            uSwayPhase: { value: idx * 1.15 },
            uSeed: { value: l.seed },
            uIsDark: { value: isDark ? 1 : 0 },
          },
        }),
      );
      const padMesh = new THREE.Mesh(padGeo, padMat);
      padMesh.position.set(l.dx, l.dy, l.dz);
      padMesh.renderOrder = 7;
      pGroup.add(padMesh);
      tierMats.push(padMat);
    }

    pinePads.push({
      group: pGroup,
      materials: tierMats,
      baseRotZ: tier.rotZ,
      swayPhase: idx * 1.3,
    });
  });

  // =========================================================================
  // 6. Sculpted 3D Cel-Shaded Billowing Clouds ("三渲二立体流云")
  // =========================================================================
  interface CloudDomeSpec {
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    rz: number;
    seed: number;
  }

  interface CloudBankSpec {
    pos: THREE.Vector3;
    driftAmpX: number;
    floatAmpY: number;
    speed: number;
    phase: number;
    bedRx: number;
    bedRz: number;
    domes: CloudDomeSpec[];
  }

  const cloudBankSpecs: CloudBankSpec[] = [
    // Bank 1: Wrapping gently around the lower-left cliff foot
    {
      pos: new THREE.Vector3(-0.72, -0.78, 0.78),
      driftAmpX: 0.065,
      floatAmpY: 0.022,
      speed: 0.46,
      phase: 0.4,
      bedRx: 1.85,
      bedRz: 0.95,
      domes: [
        { x: -0.58, y: 0.04, z: 0.06, rx: 0.48, ry: 0.24, rz: 0.30, seed: 1.2 },
        { x: -0.18, y: 0.10, z: 0.10, rx: 0.56, ry: 0.30, rz: 0.34, seed: 2.4 },
        { x: 0.28, y: 0.06, z: 0.04, rx: 0.50, ry: 0.25, rz: 0.28, seed: 3.7 },
        { x: 0.68, y: 0.00, z: -0.04, rx: 0.40, ry: 0.19, rz: 0.24, seed: 4.9 },
        { x: -0.36, y: 0.02, z: -0.14, rx: 0.42, ry: 0.22, rz: 0.26, seed: 5.5 },
      ],
    },
    // Bank 2: Sculpted billowing cloud sea drifting below the moon
    {
      pos: new THREE.Vector3(0.74, -0.44, -0.58),
      driftAmpX: 0.095,
      floatAmpY: 0.026,
      speed: 0.38,
      phase: 1.9,
      bedRx: 2.35,
      bedRz: 1.15,
      domes: [
        { x: -0.82, y: 0.02, z: 0.04, rx: 0.54, ry: 0.24, rz: 0.30, seed: 6.1 },
        { x: -0.34, y: 0.10, z: 0.08, rx: 0.64, ry: 0.33, rz: 0.35, seed: 7.3 },
        { x: 0.22, y: 0.14, z: 0.06, rx: 0.68, ry: 0.36, rz: 0.36, seed: 8.6 },
        { x: 0.76, y: 0.06, z: -0.02, rx: 0.54, ry: 0.26, rz: 0.30, seed: 9.8 },
        { x: 1.18, y: 0.00, z: -0.08, rx: 0.42, ry: 0.18, rz: 0.24, seed: 10.7 },
        { x: -0.06, y: 0.06, z: -0.16, rx: 0.58, ry: 0.28, rz: 0.30, seed: 11.4 },
      ],
    },
    // Bank 3: Mid-valley mist bank cradling rear cliff flank
    {
      pos: new THREE.Vector3(-1.55, -0.46, -0.32),
      driftAmpX: 0.075,
      floatAmpY: 0.020,
      speed: 0.42,
      phase: 3.3,
      bedRx: 1.95,
      bedRz: 0.96,
      domes: [
        { x: -0.62, y: 0.02, z: 0.02, rx: 0.48, ry: 0.22, rz: 0.28, seed: 12.1 },
        { x: -0.14, y: 0.11, z: 0.06, rx: 0.58, ry: 0.30, rz: 0.32, seed: 13.4 },
        { x: 0.42, y: 0.06, z: -0.02, rx: 0.52, ry: 0.25, rz: 0.28, seed: 14.8 },
        { x: 0.88, y: 0.00, z: -0.06, rx: 0.38, ry: 0.18, rz: 0.24, seed: 15.6 },
      ],
    },
    // Bank 4: Foreground right drifting cloud cushion
    {
      pos: new THREE.Vector3(1.88, -0.74, 0.28),
      driftAmpX: 0.080,
      floatAmpY: 0.018,
      speed: 0.50,
      phase: 4.7,
      bedRx: 1.45,
      bedRz: 0.80,
      domes: [
        { x: -0.40, y: 0.02, z: 0.04, rx: 0.40, ry: 0.19, rz: 0.25, seed: 16.2 },
        { x: 0.06, y: 0.08, z: 0.06, rx: 0.48, ry: 0.25, rz: 0.28, seed: 17.5 },
        { x: 0.48, y: 0.02, z: -0.02, rx: 0.38, ry: 0.18, rz: 0.24, seed: 18.9 },
      ],
    },
  ];

  const cloudBanks: CloudBankEntry[] = [];

  for (const bank of cloudBankSpecs) {
    const cGroup = new THREE.Group();
    cGroup.position.copy(bank.pos);
    world.add(cGroup);

    const surfMat = trackMat(
      new THREE.ShaderMaterial({
        vertexShader: CLOUD_3D_VERT,
        fragmentShader: CLOUD_3D_FRAG,
        transparent: true,
        depthWrite: true,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
        uniforms: {
          uCrestColor: { value: tones.cloudCrest.clone() },
          uMidColor: { value: tones.cloudMid.clone() },
          uBellyColor: { value: tones.cloudBelly.clone() },
          uInkColor: { value: tones.ink.clone() },
          uLightDir: { value: new THREE.Vector3(0.45, 0.80, 0.38).normalize() },
          uTime: { value: 0 },
          uGustImpulse: { value: 0 },
          uGustPhase: { value: 0 },
          uBankSeed: { value: bank.phase },
          uIsDark: { value: isDark ? 1 : 0 },
        },
      }),
    );

    const outMat = trackMat(
      new THREE.ShaderMaterial({
        vertexShader: CLOUD_3D_OUTLINE_VERT,
        fragmentShader: CLOUD_3D_OUTLINE_FRAG,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: true,
        uniforms: {
          uInkColor: { value: tones.inkSoft.clone() },
          uThickness: { value: 0.011 },
          uTime: { value: 0 },
          uGustImpulse: { value: 0 },
          uGustPhase: { value: 0 },
          uBankSeed: { value: bank.phase },
          uOpacity: { value: 0.58 },
        },
      }),
    );

    const mistGeo = trackGeom(new THREE.PlaneGeometry(bank.bedRx, bank.bedRz));
    mistGeo.rotateX(-Math.PI / 2);
    const mistMat = trackMat(
      new THREE.ShaderMaterial({
        vertexShader: CLOUD_MIST_BED_VERT,
        fragmentShader: CLOUD_MIST_BED_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uBankSeed: { value: bank.phase },
          uGustImpulse: { value: 0 },
          uMistColor: { value: tones.cloudBelly.clone() },
          uOpacity: { value: 0.42 },
        },
      }),
    );
    const mistBed = new THREE.Mesh(mistGeo, mistMat);
    mistBed.position.set(0, -0.02, 0);
    mistBed.renderOrder = 6;
    cGroup.add(mistBed);

    for (const d of bank.domes) {
      const domeGeo = trackGeom(makeSculptedCloudDomeGeometry(d.rx, d.ry, d.rz, d.seed));
      const domeMesh = new THREE.Mesh(domeGeo, surfMat);
      domeMesh.position.set(d.x, d.y, d.z);
      domeMesh.renderOrder = 8;

      const domeOut = new THREE.Mesh(domeGeo, outMat);
      domeOut.position.copy(domeMesh.position);
      domeOut.renderOrder = 8;

      cGroup.add(domeMesh, domeOut);
    }

    cloudBanks.push({
      group: cGroup,
      surfaceMaterials: [surfMat],
      outlineMaterials: [outMat],
      mistMaterials: [mistMat],
      basePos: bank.pos.clone(),
      driftAmpX: bank.driftAmpX,
      floatAmpY: bank.floatAmpY,
      speed: bank.speed,
      phase: bank.phase,
    });
  }

  // =========================================================================
  // 7. Tranquil Lake Shimmer & Concentric Calligraphic Ink-Water Ripples
  // =========================================================================
  const waterGeom = trackGeom(new THREE.PlaneGeometry(9.6, 6.2, 1, 1));
  waterGeom.rotateX(-Math.PI / 2);

  const rippleSlots: THREE.Vector4[] = [
    new THREE.Vector4(0.45, 0.25, 0, 0),
    new THREE.Vector4(0.45, 0.25, 0, 0),
    new THREE.Vector4(0.45, 0.25, 0, 0),
  ];
  let nextRippleSlot = 0;

  const waterMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: currentPhase },
        uIsDark: { value: isDark ? 1 : 0 },
        uGustImpulse: { value: 0 },
        uMoonCenterX: { value: MOON_POS.x },
        uMoonLitColor: { value: tones.moonLit.clone() },
        uInkColor: { value: tones.ink.clone() },
        uSoftInkColor: { value: tones.inkSoft.clone() },
        uRipple0: { value: rippleSlots[0] },
        uRipple1: { value: rippleSlots[1] },
        uRipple2: { value: rippleSlots[2] },
      },
    }),
  );

  const waterMesh = new THREE.Mesh(waterGeom, waterMat);
  waterMesh.position.set(0, WATER_Y, 0.05);
  waterMesh.renderOrder = 2;
  world.add(waterMesh);

  const spawnConcentricRipples = (centerX: number, centerZ: number) => {
    const slot = rippleSlots[nextRippleSlot];
    slot.set(clamp(centerX, -2.6, 2.6), clamp(centerZ, -1.6, 1.8), 0.001, 1);
    nextRippleSlot = (nextRippleSlot + 1) % rippleSlots.length;
  };

  // =========================================================================
  // 8. Two Delicate Ink Birds Gliding Across the Full Moon at 6/6
  // =========================================================================
  const birdGroup = new THREE.Group();
  world.add(birdGroup);

  const leftWingGeom = trackGeom(makeInkBirdWingGeometry(-1));
  const rightWingGeom = trackGeom(makeInkBirdWingGeometry(1));
  const birdBodyGeom = trackGeom(new THREE.PlaneGeometry(0.028, 0.076));
  birdBodyGeom.rotateX(-Math.PI / 2);

  const inkBirds: InkBirdEntry[] = [];
  let birdVisibility = isComplete ? 1 : 0;

  const birdSpecs = [
    { offset: new THREE.Vector3(0.76, 1.18, 1.12), speed: 0.24, phase: 0.45, flapSpeed: 3.2, scale: 0.92 },
    { offset: new THREE.Vector3(1.02, 1.02, 1.04), speed: 0.22, phase: 0.95, flapSpeed: 3.5, scale: 0.76 },
  ];

  for (const bs of birdSpecs) {
    const bGroup = new THREE.Group();
    bGroup.scale.setScalar(bs.scale);
    bGroup.visible = birdVisibility > 0.005;
    birdGroup.add(bGroup);

    const birdMat = trackMat(
      new THREE.ShaderMaterial({
        vertexShader: BIRD_VERT,
        fragmentShader: BIRD_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uInkColor: { value: tones.ink.clone() },
          uOpacity: { value: 0 },
        },
      }),
    );

    const lw = new THREE.Mesh(leftWingGeom, birdMat);
    const rw = new THREE.Mesh(rightWingGeom, birdMat);
    const body = new THREE.Mesh(birdBodyGeom, birdMat);
    lw.renderOrder = 9;
    rw.renderOrder = 9;
    body.renderOrder = 9;

    bGroup.add(lw, rw, body);

    inkBirds.push({
      group: bGroup,
      leftWing: lw,
      rightWing: rw,
      material: birdMat,
      baseOffset: bs.offset,
      speed: bs.speed,
      phase: bs.phase,
      flapSpeed: bs.flapSpeed,
      scale: bs.scale,
    });
  }

  // =========================================================================
  // 9. Interaction State: 360° Drag-Orbit with Inertia + Ripples & Cloud Breeze
  // =========================================================================
  let yaw = 0;
  let pitch = 0.08;
  let yawVel = 0;
  let pitchVel = 0;
  let dragging = false;
  let activePointerId = -1;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let pointerTravel = 0;

  let gustImpulse = 0;
  let gustPhase = 0;
  let ambientRippleTimer = 1.8;

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const waterHitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y);
  const hitPoint = new THREE.Vector3();

  const triggerCloudAndWaterInteract = (clickX = 0.45, clickZ = 0.25) => {
    gustImpulse = 1.0;
    spawnConcentricRipples(clickX, clickZ);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragging = true;
    activePointerId = e.pointerId;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    pointerTravel = 0;
    yawVel = 0;
    pitchVel = 0;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore environments without pointer capture support
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    pointerTravel += Math.hypot(dx, dy);

    const dYaw = dx * 0.0075;
    const dPitch = dy * 0.0052;
    yaw += dYaw;
    pitch = clamp(pitch + dPitch, -0.36, 0.58);
    yawVel = dYaw * 52;
    pitchVel = dPitch * 52;
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    dragging = false;
    activePointerId = -1;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (pointerTravel < 6) {
      const rect = canvas.getBoundingClientRect();
      let rx = 0.45;
      let rz = 0.25;
      if (rect.width > 0 && rect.height > 0) {
        pointerNdc.set(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
        raycaster.setFromCamera(pointerNdc, camera);
        const worldHit = raycaster.ray.intersectPlane(waterHitPlane, hitPoint);
        if (worldHit) {
          world.worldToLocal(worldHit);
          rx = worldHit.x;
          rz = worldHit.z;
        }
      }
      triggerCloudAndWaterInteract(rx, rz);
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  // =========================================================================
  // 10. Sizing & Clean Monochrome Light / Dark Inversion
  // =========================================================================
  let lastW = 0, lastH = 0, lastDpr = 0;
  const resize = () => {
    if (host.clientWidth === 0 || host.clientHeight === 0) return;
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    const aspect = width / height;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    if (width === lastW && height === lastH && dpr === lastDpr) return;
    lastW = width; lastH = height; lastDpr = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    starMat.uniforms.uPixelRatio.value = dpr;
    camera.aspect = aspect;
    const camZ = aspect < 1.45 ? 8.1 + (1.45 - aspect) * 2.4 : 8.1;
    camera.position.set(0, 0.62, camZ);
    camera.lookAt(0, 0.22, 0);
    camera.updateProjectionMatrix();
  };

  resize();
  const resizeObs =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  resizeObs?.observe(host);

  const applyThemeColors = (nextDark: boolean) => {
    isDark = nextDark;
    palette = getInkGalleryColors(isDark);
    tones = resolveTones(palette);
    const darkFlag = isDark ? 1 : 0;

    primaryInkLineMat.color.copy(tones.ink);
    ridgeLineMat.color.copy(tones.ink);

    moonMat.uniforms.uIsDark.value = darkFlag;
    moonMat.uniforms.uLitColor.value.copy(tones.moonLit);
    moonMat.uniforms.uMariaColor.value.copy(tones.moonMaria);
    moonMat.uniforms.uDeepMariaColor.value.copy(tones.moonDeepMaria);
    moonMat.uniforms.uPenumbraColor.value.copy(tones.moonPenumbra);
    moonMat.uniforms.uEarthshineColor.value.copy(tones.moonEarthshine);
    moonMat.uniforms.uInkColor.value.copy(tones.ink);

    moonOutlineMat.uniforms.uIsDark.value = darkFlag;
    moonOutlineMat.uniforms.uInkColor.value.copy(tones.ink);
    moonOutlineMat.uniforms.uSoftInkColor.value.copy(tones.inkSoft);

    haloMat.uniforms.uIsDark.value = darkFlag;
    haloMat.uniforms.uHaloColor.value.copy(tones.haloColor);
    haloMat.uniforms.uRimColor.value.copy(tones.haloRim);

    starMat.uniforms.uIsDark.value = darkFlag;
    starMat.uniforms.uStarColor.value.copy(tones.starColor);

    farRidgeMat.uniforms.uLitColor.value.copy(tones.mistTint);
    farRidgeMat.uniforms.uMidLightColor.value.copy(tones.mistTint);
    farRidgeMat.uniforms.uMidShadowColor.value.copy(tones.cliffMidLight);
    farRidgeMat.uniforms.uDeepShadowColor.value.copy(tones.cliffMidShadow);
    farRidgeMat.uniforms.uMistTintColor.value.copy(tones.mistTint);
    farRidgeMat.uniforms.uInkColor.value.copy(tones.inkSoft);

    cliffMat.uniforms.uLitColor.value.copy(tones.cliffLit);
    cliffMat.uniforms.uMidLightColor.value.copy(tones.cliffMidLight);
    cliffMat.uniforms.uMidShadowColor.value.copy(tones.cliffMidShadow);
    cliffMat.uniforms.uDeepShadowColor.value.copy(tones.cliffDeepShadow);
    cliffMat.uniforms.uMistTintColor.value.copy(tones.mistTint);
    cliffMat.uniforms.uInkColor.value.copy(tones.ink);

    cliffOutlineMat.uniforms.uInkColor.value.copy(tones.ink);
    cliffOutlineMat.uniforms.uMistOutlineColor.value.copy(tones.mistTint);

    pavMat.uniforms.uLitColor.value.copy(tones.pavLit);
    pavMat.uniforms.uMidColor.value.copy(tones.pavMid);
    pavMat.uniforms.uShadowColor.value.copy(tones.pavShadow);
    pavMat.uniforms.uHatchColor.value.copy(tones.ink);

    pillarMat.uniforms.uLitColor.value.copy(tones.pineMid);
    pillarMat.uniforms.uMidColor.value.copy(tones.pineShadow);
    pillarMat.uniforms.uShadowColor.value.copy(tones.cliffDeepShadow);
    pillarMat.uniforms.uHatchColor.value.copy(tones.ink);

    pavOutlineMat.uniforms.uInkColor.value.copy(tones.ink);

    barkMat.uniforms.uLitColor.value.copy(tones.pineLit);
    barkMat.uniforms.uMidColor.value.copy(tones.pineMid);
    barkMat.uniforms.uShadowColor.value.copy(tones.pineShadow);
    barkMat.uniforms.uHatchColor.value.copy(tones.ink);
    barkOutlineMat.uniforms.uInkColor.value.copy(tones.ink);

    for (const pp of pinePads) {
      for (const m of pp.materials) {
        m.uniforms.uLitColor.value.copy(tones.pineLit);
        m.uniforms.uMidColor.value.copy(tones.pineMid);
        m.uniforms.uShadowColor.value.copy(tones.pineShadow);
        m.uniforms.uInkColor.value.copy(tones.ink);
        m.uniforms.uIsDark.value = darkFlag;
      }
    }

    for (const cb of cloudBanks) {
      for (const m of cb.surfaceMaterials) {
        m.uniforms.uCrestColor.value.copy(tones.cloudCrest);
        m.uniforms.uMidColor.value.copy(tones.cloudMid);
        m.uniforms.uBellyColor.value.copy(tones.cloudBelly);
        m.uniforms.uInkColor.value.copy(tones.ink);
        m.uniforms.uIsDark.value = darkFlag;
      }
      for (const om of cb.outlineMaterials) {
        om.uniforms.uInkColor.value.copy(tones.inkSoft);
      }
      for (const mm of cb.mistMaterials) {
        mm.uniforms.uMistColor.value.copy(tones.cloudBelly);
      }
    }

    waterMat.uniforms.uIsDark.value = darkFlag;
    waterMat.uniforms.uMoonLitColor.value.copy(tones.moonLit);
    waterMat.uniforms.uInkColor.value.copy(tones.ink);
    waterMat.uniforms.uSoftInkColor.value.copy(tones.inkSoft);

    for (const b of inkBirds) {
      b.material.uniforms.uInkColor.value.copy(tones.ink);
    }
  };

  // =========================================================================
  // 11. Animation Loop
  // =========================================================================
  let raf = 0;
  let disposed = false;
  let paused = false;
  let simTime = 0;
  let frameCount = 0;
  let lastTime = performance.now();

  const camLocalPos = new THREE.Vector3();
  const moonToCamDir = new THREE.Vector3();

  const tick = (now: number) => {
    if (disposed || paused) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    simTime += dt;

    currentPhase += (targetPhase - currentPhase) * Math.min(1, dt * 3.8);
    const sunAxis = computeSunAxis(currentPhase);

    moonMat.uniforms.uPhase.value = currentPhase;
    moonMat.uniforms.uTime.value = simTime;
    moonMat.uniforms.uSunAxis.value.copy(sunAxis);

    moonOutlineMat.uniforms.uPhase.value = currentPhase;
    moonOutlineMat.uniforms.uSunAxis.value.copy(sunAxis);

    moonGroup.position.y = MOON_POS.y + Math.sin(simTime * 0.65) * 0.024;

    if (!dragging) {
      const damp = Math.exp(-dt * 4.0);
      yaw += yawVel * dt;
      pitch = clamp(pitch + pitchVel * dt, -0.36, 0.58);
      yawVel *= damp;
      pitchVel *= damp;
    }

    world.rotation.y = yaw + Math.sin(simTime * 0.28) * 0.036;
    world.rotation.x = pitch + Math.cos(simTime * 0.22) * 0.014;
    world.updateMatrixWorld();

    // Billboard radial mist halo cleanly behind the moon at any 360° orbit angle
    camLocalPos.copy(camera.position);
    world.worldToLocal(camLocalPos);
    moonToCamDir.subVectors(camLocalPos, moonGroup.position).normalize();
    haloMesh.position.copy(moonGroup.position).addScaledVector(moonToCamDir, -1.28);
    haloMesh.lookAt(camera.position);

    starGroup.position.x = -Math.sin(world.rotation.y) * 0.40;

    gustImpulse = Math.max(0, gustImpulse - dt * 0.72);
    gustPhase += dt * (0.85 + gustImpulse * 2.2);

    haloMat.uniforms.uTime.value = simTime;
    haloMat.uniforms.uPhase.value = currentPhase;
    haloMat.uniforms.uGustImpulse.value = gustImpulse;

    starMat.uniforms.uTime.value = simTime;
    starMat.uniforms.uPhase.value = currentPhase;

    farRidgeMat.uniforms.uTime.value = simTime;
    farRidgeMat.uniforms.uMoonBoost.value = currentPhase;
    cliffMat.uniforms.uTime.value = simTime;
    cliffMat.uniforms.uMoonBoost.value = currentPhase;
    cliffOutlineMat.uniforms.uTime.value = simTime;
    pavMat.uniforms.uMoonBoost.value = currentPhase;
    pillarMat.uniforms.uMoonBoost.value = currentPhase;

    barkMat.uniforms.uTime.value = simTime;
    barkMat.uniforms.uGustImpulse.value = gustImpulse;
    barkMat.uniforms.uMoonBoost.value = currentPhase;
    barkOutlineMat.uniforms.uTime.value = simTime;
    barkOutlineMat.uniforms.uGustImpulse.value = gustImpulse;

    for (const pp of pinePads) {
      for (const m of pp.materials) {
        m.uniforms.uTime.value = simTime;
        m.uniforms.uGustImpulse.value = gustImpulse;
      }
      pp.group.rotation.z =
        pp.baseRotZ +
        Math.sin(simTime * 1.15 + pp.swayPhase) * 0.015 +
        Math.sin(simTime * 6.8 + pp.swayPhase) * gustImpulse * 0.032;
    }

    for (const cb of cloudBanks) {
      cb.group.position.x =
        cb.basePos.x +
        Math.sin(simTime * cb.speed + cb.phase) * cb.driftAmpX +
        Math.sin(gustPhase * 1.8 + cb.phase) * gustImpulse * 0.08;
      cb.group.position.y =
        cb.basePos.y + Math.sin(simTime * (cb.speed * 1.25) + cb.phase) * cb.floatAmpY;

      for (const sm of cb.surfaceMaterials) {
        sm.uniforms.uTime.value = simTime;
        sm.uniforms.uGustImpulse.value = gustImpulse;
        sm.uniforms.uGustPhase.value = gustPhase;
      }
      for (const om of cb.outlineMaterials) {
        om.uniforms.uTime.value = simTime;
        om.uniforms.uGustImpulse.value = gustImpulse;
        om.uniforms.uGustPhase.value = gustPhase;
      }
      for (const mm of cb.mistMaterials) {
        mm.uniforms.uTime.value = simTime;
        mm.uniforms.uGustImpulse.value = gustImpulse;
      }
    }

    waterMat.uniforms.uTime.value = simTime;
    waterMat.uniforms.uPhase.value = currentPhase;
    waterMat.uniforms.uGustImpulse.value = gustImpulse;

    for (const slot of rippleSlots) {
      if (slot.w > 0.5) {
        slot.z += dt;
        if (slot.z > 3.6) {
          slot.z = 0;
          slot.w = 0;
        }
      }
    }

    ambientRippleTimer -= dt;
    if (ambientRippleTimer <= 0) {
      spawnConcentricRipples(
        MOON_POS.x * 0.55 + Math.sin(simTime * 0.65) * 0.45,
        0.18 + Math.cos(simTime * 0.48) * 0.24,
      );
      ambientRippleTimer = 2.9;
    }

    // 2 delicate ink birds gliding across the moon at 6/6
    birdVisibility += ((isComplete ? 1 : 0) - birdVisibility) * Math.min(1, dt * 2.2);
    for (const b of inkBirds) {
      if (birdVisibility <= 0.005) {
        b.group.visible = false;
        continue;
      }
      b.group.visible = true;
      const cycle = ((simTime * b.speed + b.phase) % 2.4) / 2.4;
      const glideEnvelope = Math.sin(cycle * Math.PI);
      const x = b.baseOffset.x + (cycle - 0.5) * 1.95;
      const y = b.baseOffset.y + Math.sin(cycle * Math.PI) * 0.22 + Math.sin(simTime * 1.2 + b.phase) * 0.025;
      const z = b.baseOffset.z + Math.cos(cycle * Math.PI) * 0.16;

      b.group.position.set(x, y, z);
      b.group.rotation.z = -0.06 + Math.cos(cycle * Math.PI) * 0.10;
      b.group.rotation.y = -0.32;

      const flap = Math.sin(simTime * b.flapSpeed + b.phase) * 0.42;
      b.leftWing.rotation.z = flap;
      b.rightWing.rotation.z = -flap;
      b.material.uniforms.uOpacity.value = birdVisibility * glideEnvelope * (isDark ? 0.70 : 0.80);
    }

    frameCount += 1;
    canvas.dataset.inkFrames = String(frameCount);
    renderer.render(scene, camera);

    if (!disposed && !paused) {
      raf = requestAnimationFrame(tick);
    }
  };

  raf = requestAnimationFrame(tick);

  return {
    setProgress(nextCompleted: number, nextTotal: number) {
      const denom = Math.max(0, Math.round(nextTotal) || 0);
      targetPhase = denom > 0 ? clamp(nextCompleted / denom, 0, 1) : 0;
      isComplete = denom > 0 && nextCompleted >= denom;
    },
    triggerInteract() {
      triggerCloudAndWaterInteract(0.42, 0.22);
    },
    setPaused(nextPaused: boolean) {
      if (nextPaused === paused || disposed) return;
      paused = nextPaused;
      if (paused) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else {
        lastTime = performance.now();
        raf = requestAnimationFrame(tick);
      }
    },
    setDark(nextDark: boolean) {
      if (nextDark === isDark || disposed) return;
      applyThemeColors(nextDark);
    },
    resize,
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      resizeObs?.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);

      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();

      canvas.remove();
      renderer.dispose();
    },
  };
}
