import * as THREE from 'three';
import { getInkGalleryColors, type InkGalleryPalette, type InkPrototypeHandle } from './inkTypes';

interface SharedInkUniforms {
  uTime: { value: number };
  uInk: { value: THREE.Color };
  uInkSoft: { value: THREE.Color };
  uPaperLit: { value: THREE.Color };
  uMidWash: { value: THREE.Color };
  uShadow: { value: THREE.Color };
  uMistWash: { value: THREE.Color };
  uCinnabar: { value: THREE.Color };
  uIsDark: { value: number };
  uLightDir: { value: THREE.Vector3 };
}

interface PetalPivot {
  pivot: THREE.Group;
  azimuth: number;
  baseTwist: number;
  scaleJitter: number;
  phase: number;
}

interface PlumBlossomSlot {
  root: THREE.Group;
  head: THREE.Group;
  baseQuat: THREE.Quaternion;
  petals: PetalPivot[];
  sepalsGroup: THREE.Group;
  stamenLines: THREE.LineSegments;
  pistilMesh: THREE.Mesh;
  antherPoints: THREE.Points;
  progress: number;
  velocity: number;
  target: number;
  phase: number;
  anchorLocal: THREE.Vector3;
}

interface FallingPetal {
  group: THREE.Group;
  celMat: THREE.ShaderMaterial;
  outlineMat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  orbitRadius: number;
  orbitFreq: number;
  orbitPhase: number;
  rotEuler: THREE.Euler;
  rotSpeed: THREE.Vector3;
  landed: boolean;
  fadeTimer: number;
}

interface WaterRipple {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  age: number;
  duration: number;
  maxScale: number;
}

interface BlossomAnchorSpec {
  curveIndex: number; // 0 = main bough, 1..3 = sub-twigs
  t: number;
  normalBias: THREE.Vector3;
  scale: number;
}

const DEFAULT_BLOSSOM_SPECS: BlossomAnchorSpec[] = [
  { curveIndex: 1, t: 0.86, normalBias: new THREE.Vector3(-0.22, 0.55, 0.82), scale: 1.02 },
  { curveIndex: 0, t: 0.44, normalBias: new THREE.Vector3(0.08, 0.65, 0.78), scale: 1.12 },
  { curveIndex: 2, t: 0.72, normalBias: new THREE.Vector3(0.32, 0.48, 0.85), scale: 0.96 },
  { curveIndex: 0, t: 0.68, normalBias: new THREE.Vector3(-0.14, 0.52, 0.84), scale: 1.08 },
  { curveIndex: 3, t: 0.88, normalBias: new THREE.Vector3(0.18, 0.60, 0.76), scale: 0.94 },
  { curveIndex: 0, t: 0.94, normalBias: new THREE.Vector3(0.26, 0.45, 0.82), scale: 0.90 },
];
const MAX_PLUM_SLOTS = DEFAULT_BLOSSOM_SPECS.length;

const WATER_LEVEL_Y = -1.26;
const FALLING_PETAL_COUNT = 22;
const RIPPLE_POOL_COUNT = 14;

function createNoopHandle(): InkPrototypeHandle {
  return {
    setProgress: () => {},
    triggerInteract: () => {},
    setPaused: () => {},
    setDark: () => {},
    resize: () => {},
    dispose: () => {},
  };
}

/**
 * Averages vertex normals across shared spatial positions so inverted-hull
 * outlines never split along UV or hard-edge seams.
 */
function addSmoothNormalsAttribute(geometry: THREE.BufferGeometry): void {
  geometry.computeVertexNormals();
  const posAttr = geometry.getAttribute('position');
  const normAttr = geometry.getAttribute('normal');
  if (!posAttr || !normAttr) return;

  const accum = new Map<string, THREE.Vector3>();
  const keyBuf = (i: number): string => {
    const x = Math.round(posAttr.getX(i) * 10000);
    const y = Math.round(posAttr.getY(i) * 10000);
    const z = Math.round(posAttr.getZ(i) * 10000);
    return `${x}_${y}_${z}`;
  };

  for (let i = 0; i < posAttr.count; i++) {
    const key = keyBuf(i);
    let vec = accum.get(key);
    if (!vec) {
      vec = new THREE.Vector3();
      accum.set(key, vec);
    }
    vec.x += normAttr.getX(i);
    vec.y += normAttr.getY(i);
    vec.z += normAttr.getZ(i);
  }

  for (const vec of accum.values()) {
    if (vec.lengthSq() > 1e-10) {
      vec.normalize();
    } else {
      vec.set(0, 1, 0);
    }
  }

  const smoothArray = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    const vec = accum.get(keyBuf(i))!;
    smoothArray[i * 3] = vec.x;
    smoothArray[i * 3 + 1] = vec.y;
    smoothArray[i * 3 + 2] = vec.z;
  }

  geometry.setAttribute('aSmoothNormal', new THREE.BufferAttribute(smoothArray, 3));
}

/**
 * Builds a gnarled, organically tapered Song plum branch along a CatmullRomCurve3
 * with knot swells, bark fluting, and a sealed tapered tip.
 */
function createTaperedBranchGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegments: number,
  radialSegments: number,
  baseRadius: number,
  tipRadius: number,
  knotSeed: number,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const ringStride = radialSegments + 1;
  const pt = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const offset = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, pt);
    normal.copy(frames.normals[i]);
    binormal.copy(frames.binormals[i]);

    // Natural taper + ancient plum knot swells
    const taper = THREE.MathUtils.lerp(baseRadius, tipRadius, Math.pow(t, 0.78));
    const knot =
      1.0 +
      0.16 * Math.sin(t * 14.0 + knotSeed) * (1.0 - t * 0.65) +
      0.09 * Math.sin(t * 29.0 + knotSeed * 2.3);
    const tipCapScale = i === tubularSegments ? 0.08 : 1.0;
    const radius = Math.max(0.002, taper * knot * tipCapScale);

    for (let j = 0; j <= radialSegments; j++) {
      const v = j / radialSegments;
      const theta = v * Math.PI * 2;
      const flute = 1.0 + 0.08 * Math.sin(theta * 3.0 + t * 9.0 + knotSeed);
      const r = radius * flute;

      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      offset
        .copy(normal)
        .multiplyScalar(cosT * r)
        .addScaledVector(binormal, sinT * r);

      positions.push(pt.x + offset.x, pt.y + offset.y, pt.z + offset.z);
      uvs.push(t * 4.0, v);
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  // Seal base & tip with center vertices so BackSide outline stays airtight
  const baseCenterIdx = positions.length / 3;
  const startPt = curve.getPointAt(0);
  positions.push(startPt.x, startPt.y, startPt.z);
  uvs.push(0, 0.5);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(baseCenterIdx, j + 1, j);
  }

  const tipCenterIdx = positions.length / 3;
  const endPt = curve.getPointAt(1);
  const endTan = frames.tangents[tubularSegments];
  positions.push(
    endPt.x + endTan.x * tipRadius * 0.4,
    endPt.y + endTan.y * tipRadius * 0.4,
    endPt.z + endTan.z * tipRadius * 0.4,
  );
  uvs.push(4.0, 0.5);
  const lastRingStart = tubularSegments * ringStride;
  for (let j = 0; j < radialSegments; j++) {
    indices.push(tipCenterIdx, lastRingStart + j, lastRingStart + j + 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  addSmoothNormalsAttribute(geometry);
  return geometry;
}

/**
 * Builds a genuine closed 3D sculpted Song-style plum petal (front & back faces
 * joined seamlessly along the rounded perimeter) with radial cupping and tip curl.
 * Pivot is at the claw base (0, 0, 0), extending along +Y, facing +Z.
 */
function createCuppedPetalGeometry(): THREE.BufferGeometry {
  const segU = 10;
  const segV = 12;
  const stride = segU + 1;
  const layerVerts = stride * (segV + 1);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const evalPetalPoint = (
    uNorm: number, // -1 .. +1
    vNorm: number, // 0 .. 1
    sideSign: number, // +1 front, -1 back
  ): [number, number, number] => {
    // Classic rounded Song plum petal width silhouette
    const envelope = Math.sin(vNorm * Math.PI);
    const roundedTop = Math.pow(Math.max(0, envelope), 0.62) * (0.28 + 0.72 * Math.sin(vNorm * Math.PI * 0.52));
    const maxHalfW = 0.095;
    const x = uNorm * maxHalfW * roundedTop;
    const length = 0.22;
    const y = vNorm * length;

    // Gentle 3D bowl cupping + subtle outward lip curl near tip
    const transverseCup = (1.0 - uNorm * uNorm) * 0.022 * Math.sin(vNorm * Math.PI);
    const longitudinalArch = Math.sin(vNorm * Math.PI) * 0.024;
    const tipCurl = Math.pow(Math.max(0, vNorm - 0.55) / 0.45, 2.0) * -0.014;

    // Thin sculpted shell with slight edge thickness so stitched rim carries crisp outward normals
    const edgeMask = Math.max(0, 1.0 - uNorm * uNorm) * Math.sin(vNorm * Math.PI);
    const halfThickness = 0.0022 + 0.0075 * Math.pow(edgeMask, 0.55);

    const z = transverseCup + longitudinalArch + tipCurl + sideSign * halfThickness;
    return [x, y, z];
  };

  // Front layer (sideSign = +1)
  for (let iv = 0; iv <= segV; iv++) {
    const vNorm = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const uNorm = (iu / segU) * 2 - 1;
      const [x, y, z] = evalPetalPoint(uNorm, vNorm, 1);
      positions.push(x, y, z);
      uvs.push(iu / segU, vNorm);
    }
  }

  // Back layer (sideSign = -1)
  for (let iv = 0; iv <= segV; iv++) {
    const vNorm = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const uNorm = (iu / segU) * 2 - 1;
      const [x, y, z] = evalPetalPoint(uNorm, vNorm, -1);
      positions.push(x, y, z);
      uvs.push(iu / segU, vNorm);
    }
  }

  // Front faces (CCW facing +Z)
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  // Back faces (CCW facing -Z)
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = layerVerts + iv * stride + iu;
      const b = a + 1;
      const c = layerVerts + (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, d, b);
      indices.push(a, c, d);
    }
  }

  // Stitch closed perimeter bevel wall so BackSide outline extrudes cleanly outward in XY
  const stitchQuad = (f0: number, f1: number, b0: number, b1: number): void => {
    indices.push(f0, b0, b1);
    indices.push(f0, b1, f1);
  };
  // Bottom edge (iv = 0, iu: 0 -> segU)
  for (let iu = 0; iu < segU; iu++) {
    const f0 = iu;
    const f1 = iu + 1;
    stitchQuad(f0, f1, layerVerts + f0, layerVerts + f1);
  }
  // Right edge (iu = segU, iv: 0 -> segV)
  for (let iv = 0; iv < segV; iv++) {
    const f0 = iv * stride + segU;
    const f1 = (iv + 1) * stride + segU;
    stitchQuad(f0, f1, layerVerts + f0, layerVerts + f1);
  }
  // Top edge (iv = segV, iu: segU -> 0)
  for (let iu = segU; iu > 0; iu--) {
    const f0 = segV * stride + iu;
    const f1 = segV * stride + (iu - 1);
    stitchQuad(f0, f1, layerVerts + f0, layerVerts + f1);
  }
  // Left edge (iu = 0, iv: segV -> 0)
  for (let iv = segV; iv > 0; iv--) {
    const f0 = iv * stride;
    const f1 = (iv - 1) * stride;
    stitchQuad(f0, f1, layerVerts + f0, layerVerts + f1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  addSmoothNormalsAttribute(geometry);
  return geometry;
}

/**
 * Builds a compact pointed calyx sepal geometry for the blossom base.
 */
function createSepalGeometry(): THREE.BufferGeometry {
  const geom = new THREE.ConeGeometry(0.022, 0.068, 6, 2);
  geom.translate(0, 0.028, 0);
  geom.scale(1.0, 1.0, 0.45);
  addSmoothNormalsAttribute(geom);
  return geom;
}

const OUTLINE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aSmoothNormal;
  uniform float uOutlineWidth;
  uniform float uTime;
  varying float vWave;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float viewDist = length(mvPos.xyz);
    float brushWave = 0.85 + 0.22 * sin(position.x * 11.0 + position.y * 13.0 + position.z * 9.0 + uTime * 0.45);
    float distFactor = clamp(0.68 + viewDist * 0.11, 0.65, 1.45);
    vec3 smoothN = normalize(aSmoothNormal);
    vec3 extruded = position + smoothN * (uOutlineWidth * brushWave * distFactor);
    vWave = brushWave;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
  }
`;

const OUTLINE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uInk;
  uniform float uAlpha;

  void main() {
    if (uAlpha <= 0.01) discard;
    gl_FragColor = vec4(uInk, uAlpha);
    #include <colorspace_fragment>
  }
`;

const BARK_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec2 vUv;
  varying vec3 vLocalPos;

  void main() {
    vUv = uv;
    vLocalPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BARK_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uInk;
  uniform vec3 uPaperLit;
  uniform vec3 uMidWash;
  uniform vec3 uShadow;
  uniform vec3 uLightDir;
  uniform float uIsDark;

  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec2 vUv;
  varying vec3 vLocalPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize((viewMatrix * vec4(uLightDir, 0.0)).xyz);

    // Anisotropic bark cunfa (皴法) & dry-brush feibai (飞白) along branch grain
    vec2 grainUv = vec2(vUv.x * 2.4, vUv.y * 14.0);
    float grain1 = valueNoise(grainUv);
    float grain2 = valueNoise(grainUv * vec2(2.6, 3.8) + 4.1);
    float cunfa = grain1 * 0.65 + grain2 * 0.35;

    float ndl = dot(N, L) * 0.5 + 0.5;
    float litFactor = ndl + (cunfa - 0.5) * 0.28;

    // Song-ink cel bands
    float bandMid = smoothstep(0.36, 0.43, litFactor);
    float bandLit = smoothstep(0.66, 0.73, litFactor);

    vec3 darkBark = mix(uInk, uShadow, 0.58);
    vec3 midBark = mix(uShadow, uMidWash, 0.45);
    vec3 litRidge = mix(uMidWash, uPaperLit, uIsDark > 0.5 ? 0.32 : 0.48);

    vec3 col = mix(darkBark, midBark, bandMid);
    col = mix(col, litRidge, bandLit);

    // Dry-brush feibai streaks on lit upper ridges
    float feibai = smoothstep(0.68, 0.88, grain2) * bandLit;
    col = mix(col, uPaperLit, feibai * (uIsDark > 0.5 ? 0.25 : 0.42));

    // Deep bark fissure ink strokes
    float fissure = smoothstep(0.26, 0.14, grain1);
    col = mix(col, uInk, fissure * 0.58);

    // Directional rim ink contour
    float fresnel = 1.0 - max(dot(N, V), 0.0);
    float rim = smoothstep(0.62, 0.86, fresnel);
    col = mix(col, uInk, rim * 0.82);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const PETAL_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PETAL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uInk;
  uniform vec3 uInkSoft;
  uniform vec3 uPaperLit;
  uniform vec3 uMidWash;
  uniform vec3 uCinnabar;
  uniform vec3 uLightDir;
  uniform float uAlpha;
  uniform float uIsDark;

  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec2 vUv;

  void main() {
    if (uAlpha <= 0.01) discard;
    vec3 N = normalize(vNormalView);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(vViewPos);
    vec3 L = normalize((viewMatrix * vec4(uLightDir, 0.0)).xyz);

    float ndl = dot(N, L) * 0.5 + 0.5;
    // Delicate radial petal veins from base (vUv.y = 0) toward rim
    float radialFan = sin((vUv.x - 0.5) * 34.0) * 0.5 + 0.5;
    float veinMask = radialFan * smoothstep(0.05, 0.55, vUv.y) * (1.0 - smoothstep(0.7, 0.98, vUv.y));

    float celStep = smoothstep(0.38, 0.48, ndl + (1.0 - vUv.y) * 0.06);
    vec3 col = mix(uMidWash, uPaperLit, celStep);

    // Subtle ink-wash shading at petal claw base & delicate veins
    float clawWash = (1.0 - smoothstep(0.0, 0.34, vUv.y));
    col = mix(col, uMidWash, clawWash * 0.55);
    col = mix(col, uInkSoft, veinMask * (uIsDark > 0.5 ? 0.14 : 0.11));
    // Whisper of cinnabar warmth near the very throat of the petal
    col = mix(col, uCinnabar, (1.0 - smoothstep(0.0, 0.16, vUv.y)) * 0.12);

    // Directional rim ink contour
    float fresnel = 1.0 - max(dot(N, V), 0.0);
    float rim = smoothstep(0.64, 0.90, fresnel);
    col = mix(col, uInk, rim * 0.62);

    gl_FragColor = vec4(col, uAlpha);
    #include <colorspace_fragment>
  }
`;

const CINNABAR_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CINNABAR_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uCinnabar;
  uniform vec3 uInk;
  uniform vec3 uLightDir;

  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize((viewMatrix * vec4(uLightDir, 0.0)).xyz);

    float ndl = dot(N, L) * 0.5 + 0.5;
    float cel = smoothstep(0.38, 0.52, ndl);
    vec3 shadowVermilion = mix(uCinnabar, uInk, 0.42);
    vec3 litVermilion = uCinnabar * 1.16;
    vec3 col = mix(shadowVermilion, litVermilion, cel);

    float rim = smoothstep(0.68, 0.92, 1.0 - max(dot(N, V), 0.0));
    col = mix(col, uInk, rim * 0.55);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const MIST_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MIST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uMistWash;
  uniform float uTime;
  uniform float uSeed;

  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec2 p = vUv * vec2(2.4, 3.6) + vec2(sin(uTime * 0.18 + uSeed) * 0.25, -uTime * 0.14);
    float n = noise(p) * 0.65 + noise(p * 2.3 + 2.7) * 0.35;
    float edgeX = smoothstep(0.0, 0.35, vUv.x) * (1.0 - smoothstep(0.65, 1.0, vUv.x));
    float edgeY = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
    float alpha = smoothstep(0.38, 0.85, n) * edgeX * edgeY * 0.24;
    if (alpha <= 0.005) discard;
    gl_FragColor = vec4(uMistWash, alpha);
    #include <colorspace_fragment>
  }
`;

const WATER_POOL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WATER_POOL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uInk;
  uniform vec3 uMidWash;
  uniform float uTime;
  uniform float uIsDark;

  varying vec2 vUv;

  void main() {
    vec2 c = (vUv - 0.5) * vec2(1.75, 2.55);
    float r = length(c);
    float wash = exp(-r * r * 2.8);
    float innerPool = smoothstep(0.95, 0.15, r);
    float inkRipple = 0.92 + 0.08 * sin(r * 26.0 - uTime * 1.1);
    vec3 col = mix(uMidWash, uInk, 0.38 * innerPool);
    float alpha = wash * inkRipple * (uIsDark > 0.5 ? 0.22 : 0.16);
    if (alpha <= 0.004) discard;
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

const RIPPLE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIPPLE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uInk;
  uniform float uProgress;

  varying vec2 vUv;

  void main() {
    vec2 c = (vUv - 0.5) * 2.0;
    float d = length(c);
    float ring1 = exp(-pow((d - 0.84) * 18.0, 2.0));
    float ring2 = exp(-pow((d - 0.56) * 20.0, 2.0)) * 0.65;
    float fade = (1.0 - uProgress) * smoothstep(0.0, 0.14, uProgress);
    float alpha = (ring1 + ring2) * fade * 0.58;
    if (alpha <= 0.005) discard;
    gl_FragColor = vec4(uInk, alpha);
    #include <colorspace_fragment>
  }
`;

export function createInkPlumScene(
  host: HTMLElement,
  completed: number,
  total: number,
  dark = false,
): InkPrototypeHandle {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return createNoopHandle();
  }

  const gl = renderer.getContext();
  if (!gl) {
    renderer.dispose();
    return createNoopHandle();
  }

  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));

  const canvas = renderer.domElement;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.touchAction = 'none';
  canvas.style.cursor = 'grab';
  let frameCount = 0;
  canvas.dataset.inkFrames = '0';
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);

  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometriesToDispose.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materialsToDispose.push(m);
    return m;
  };

  let currentPalette: InkGalleryPalette = getInkGalleryColors(dark);

  const sharedUniforms: SharedInkUniforms = {
    uTime: { value: 0 },
    uInk: { value: new THREE.Color(currentPalette.ink) },
    uInkSoft: { value: new THREE.Color(currentPalette.inkSoft) },
    uPaperLit: { value: new THREE.Color(currentPalette.paperLit) },
    uMidWash: { value: new THREE.Color(currentPalette.midWash) },
    uShadow: { value: new THREE.Color(currentPalette.charcoalShadow) },
    uMistWash: { value: new THREE.Color(currentPalette.mistWash) },
    uCinnabar: { value: new THREE.Color(currentPalette.cinnabar) },
    uIsDark: { value: currentPalette.isDark ? 1 : 0 },
    uLightDir: { value: new THREE.Vector3(0.55, 0.82, 0.48).normalize() },
  };

  const applyPalette = (palette: InkGalleryPalette): void => {
    currentPalette = palette;
    sharedUniforms.uInk.value.setHex(palette.ink);
    sharedUniforms.uInkSoft.value.setHex(palette.inkSoft);
    sharedUniforms.uPaperLit.value.setHex(palette.paperLit);
    sharedUniforms.uMidWash.value.setHex(palette.midWash);
    sharedUniforms.uShadow.value.setHex(palette.charcoalShadow);
    sharedUniforms.uMistWash.value.setHex(palette.mistWash);
    sharedUniforms.uCinnabar.value.setHex(palette.cinnabar);
    sharedUniforms.uIsDark.value = palette.isDark ? 1 : 0;
  };

  const createOutlineMaterial = (width: number, alpha = 1.0): THREE.ShaderMaterial =>
    trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uInk: sharedUniforms.uInk,
          uTime: sharedUniforms.uTime,
          uOutlineWidth: { value: width },
          uAlpha: { value: alpha },
        },
        vertexShader: OUTLINE_VERTEX_SHADER,
        fragmentShader: OUTLINE_FRAGMENT_SHADER,
        side: THREE.BackSide,
        transparent: alpha < 1.0,
        depthWrite: alpha >= 1.0,
      }),
    );

  const barkMaterial = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uInk: sharedUniforms.uInk,
        uPaperLit: sharedUniforms.uPaperLit,
        uMidWash: sharedUniforms.uMidWash,
        uShadow: sharedUniforms.uShadow,
        uLightDir: sharedUniforms.uLightDir,
        uIsDark: sharedUniforms.uIsDark,
      },
      vertexShader: BARK_VERTEX_SHADER,
      fragmentShader: BARK_FRAGMENT_SHADER,
    }),
  );

  const boughOutlineMaterial = createOutlineMaterial(0.015);
  const twigOutlineMaterial = createOutlineMaterial(0.011);
  const blossomPetalMaterial = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uInk: sharedUniforms.uInk,
        uInkSoft: sharedUniforms.uInkSoft,
        uPaperLit: sharedUniforms.uPaperLit,
        uMidWash: sharedUniforms.uMidWash,
        uCinnabar: sharedUniforms.uCinnabar,
        uLightDir: sharedUniforms.uLightDir,
        uAlpha: { value: 1.0 },
        uIsDark: sharedUniforms.uIsDark,
      },
      vertexShader: PETAL_VERTEX_SHADER,
      fragmentShader: PETAL_FRAGMENT_SHADER,
    }),
  );
  const petalOutlineMaterial = createOutlineMaterial(0.0065);
  const sepalMaterial = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uInk: sharedUniforms.uInk,
        uPaperLit: sharedUniforms.uMidWash,
        uMidWash: sharedUniforms.uShadow,
        uShadow: sharedUniforms.uInk,
        uLightDir: sharedUniforms.uLightDir,
        uIsDark: sharedUniforms.uIsDark,
      },
      vertexShader: BARK_VERTEX_SHADER,
      fragmentShader: BARK_FRAGMENT_SHADER,
    }),
  );
  const sepalOutlineMaterial = createOutlineMaterial(0.0045);
  const cinnabarMaterial = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uCinnabar: sharedUniforms.uCinnabar,
        uInk: sharedUniforms.uInk,
        uLightDir: sharedUniforms.uLightDir,
      },
      vertexShader: CINNABAR_VERTEX_SHADER,
      fragmentShader: CINNABAR_FRAGMENT_SHADER,
    }),
  );

  const stamenLineMaterial = trackMat(
    new THREE.LineBasicMaterial({
      color: currentPalette.inkSoft,
      transparent: true,
      opacity: 0.85,
    }),
  );
  const antherPointMaterial = trackMat(
    new THREE.PointsMaterial({
      color: currentPalette.cinnabar,
      size: 0.022,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.92,
    }),
  );

  // --- Stage Root & Branch Sculpture ---
  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  // Branch Pivot at lower-left origin so tremor rocks naturally from root
  const branchPivot = new THREE.Group();
  branchPivot.position.set(-1.35, -0.92, -0.1);
  stageGroup.add(branchPivot);

  const branchSpace = new THREE.Group();
  branchSpace.position.set(1.35, 0.92, 0.1);
  branchPivot.add(branchSpace);

  // Sweeping S-curved Song Primary Bough
  const mainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.42, -0.96, -0.14),
    new THREE.Vector3(-0.92, -0.52, 0.06),
    new THREE.Vector3(-0.28, -0.02, 0.16),
    new THREE.Vector3(0.32, 0.34, -0.04),
    new THREE.Vector3(0.86, 0.72, 0.14),
    new THREE.Vector3(1.36, 1.06, -0.06),
  ]);

  // 3 Asymmetric Twisting Sub-Twigs
  const twig1Start = mainCurve.getPointAt(0.35);
  const twig1Curve = new THREE.CatmullRomCurve3([
    twig1Start.clone(),
    twig1Start.clone().add(new THREE.Vector3(-0.24, 0.32, -0.14)),
    twig1Start.clone().add(new THREE.Vector3(-0.46, 0.72, 0.16)),
    twig1Start.clone().add(new THREE.Vector3(-0.34, 1.04, 0.24)),
  ]);

  const twig2Start = mainCurve.getPointAt(0.55);
  const twig2Curve = new THREE.CatmullRomCurve3([
    twig2Start.clone(),
    twig2Start.clone().add(new THREE.Vector3(0.34, -0.14, 0.22)),
    twig2Start.clone().add(new THREE.Vector3(0.76, -0.22, 0.36)),
    twig2Start.clone().add(new THREE.Vector3(1.06, -0.05, 0.18)),
  ]);

  const twig3Start = mainCurve.getPointAt(0.76);
  const twig3Curve = new THREE.CatmullRomCurve3([
    twig3Start.clone(),
    twig3Start.clone().add(new THREE.Vector3(-0.18, 0.24, -0.22)),
    twig3Start.clone().add(new THREE.Vector3(-0.22, 0.54, -0.12)),
    twig3Start.clone().add(new THREE.Vector3(0.06, 0.76, 0.08)),
  ]);

  const curves = [mainCurve, twig1Curve, twig2Curve, twig3Curve];

  const addBranchSegment = (
    curve: THREE.CatmullRomCurve3,
    tubularSegs: number,
    radialSegs: number,
    rBase: number,
    rTip: number,
    seed: number,
    outlineMat: THREE.ShaderMaterial,
  ): void => {
    const geom = trackGeo(
      createTaperedBranchGeometry(curve, tubularSegs, radialSegs, rBase, rTip, seed),
    );
    const mesh = new THREE.Mesh(geom, barkMaterial);
    const outline = new THREE.Mesh(geom, outlineMat);
    branchSpace.add(mesh, outline);
  };

  addBranchSegment(mainCurve, 64, 12, 0.086, 0.017, 1.1, boughOutlineMaterial);
  addBranchSegment(twig1Curve, 36, 10, 0.036, 0.009, 2.7, twigOutlineMaterial);
  addBranchSegment(twig2Curve, 36, 10, 0.034, 0.008, 4.3, twigOutlineMaterial);
  addBranchSegment(twig3Curve, 32, 9, 0.026, 0.007, 6.1, twigOutlineMaterial);

  // Carved Ink Moss-Dots (苔点) along ancient bends
  const mossGeo = trackGeo(new THREE.DodecahedronGeometry(0.022, 1));
  mossGeo.scale(1.25, 0.65, 1.0);
  addSmoothNormalsAttribute(mossGeo);
  const mossOutlineMat = createOutlineMaterial(0.004);
  const mossPlacements: Array<[number, number, number]> = [
    [0, 0.14, 0.9],
    [0, 0.22, 1.05],
    [0, 0.29, 0.8],
    [0, 0.36, 1.15],
    [0, 0.48, 0.85],
    [0, 0.56, 1.1],
    [0, 0.65, 0.75],
    [0, 0.77, 0.95],
    [1, 0.24, 0.72],
    [1, 0.48, 0.68],
    [2, 0.28, 0.75],
    [2, 0.54, 0.65],
    [3, 0.32, 0.66],
  ];
  for (let i = 0; i < mossPlacements.length; i++) {
    const [ci, t, sc] = mossPlacements[i];
    const p = curves[ci].getPointAt(t);
    const tan = curves[ci].getTangentAt(t);
    const radialOffset = new THREE.Vector3(Math.sin(i * 2.1), Math.cos(i * 1.7) * 0.6 + 0.5, Math.cos(i * 2.9))
      .cross(tan)
      .normalize()
      .multiplyScalar(ci === 0 ? 0.048 * (1.0 - t * 0.5) : 0.022);

    const mossGroup = new THREE.Group();
    mossGroup.position.copy(p).add(radialOffset);
    mossGroup.rotation.set(i * 0.7, i * 1.3, i * 0.4);
    mossGroup.scale.setScalar(sc);
    const mMesh = new THREE.Mesh(mossGeo, sepalMaterial);
    const mOut = new THREE.Mesh(mossGeo, mossOutlineMat);
    mossGroup.add(mMesh, mOut);
    branchSpace.add(mossGroup);
  }

  // Delicate Rising Misty Ink Tendrils
  const mistGeo = trackGeo(new THREE.PlaneGeometry(1.1, 1.65));
  const mistPositions: Array<[number, number, number, number]> = [
    [-0.75, 0.15, -0.52, 0.4],
    [0.25, 0.42, -0.62, 2.1],
    [0.95, 0.20, -0.45, 4.3],
  ];
  for (const [mx, my, mz, seed] of mistPositions) {
    const mistMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uMistWash: sharedUniforms.uMistWash,
          uTime: sharedUniforms.uTime,
          uSeed: { value: seed },
        },
        vertexShader: MIST_VERTEX_SHADER,
        fragmentShader: MIST_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      }),
    );
    const mistMesh = new THREE.Mesh(mistGeo, mistMat);
    mistMesh.position.set(mx, my, mz);
    stageGroup.add(mistMesh);
  }

  // --- Shared Blossom Geometries ---
  const petalGeo = trackGeo(createCuppedPetalGeometry());
  const sepalGeo = trackGeo(createSepalGeometry());
  const pistilGeo = trackGeo(new THREE.SphereGeometry(0.022, 12, 10));
  addSmoothNormalsAttribute(pistilGeo);

  const stamenCount = 14;
  const sharedStamenPositions = new Float32Array(stamenCount * 2 * 3);
  const sharedAntherPositions = new Float32Array(stamenCount * 3);
  for (let s = 0; s < stamenCount; s++) {
    const a = (s / stamenCount) * Math.PI * 2 + (s % 2) * 0.14;
    const rRing = s % 2 === 0 ? 0.095 : 0.068;
    const zTip = s % 2 === 0 ? 0.065 : 0.082;
    const tx = Math.cos(a) * rRing;
    const ty = Math.sin(a) * rRing;

    sharedStamenPositions[s * 6] = 0;
    sharedStamenPositions[s * 6 + 1] = 0;
    sharedStamenPositions[s * 6 + 2] = 0.014;
    sharedStamenPositions[s * 6 + 3] = tx;
    sharedStamenPositions[s * 6 + 4] = ty;
    sharedStamenPositions[s * 6 + 5] = zTip;

    sharedAntherPositions[s * 3] = tx;
    sharedAntherPositions[s * 3 + 1] = ty;
    sharedAntherPositions[s * 3 + 2] = zTip;
  }
  const sharedStamenGeo = trackGeo(new THREE.BufferGeometry());
  sharedStamenGeo.setAttribute('position', new THREE.BufferAttribute(sharedStamenPositions, 3));
  const sharedAntherGeo = trackGeo(new THREE.BufferGeometry());
  sharedAntherGeo.setAttribute('position', new THREE.BufferAttribute(sharedAntherPositions, 3));

  // --- Dynamic Blossom Builder ("一业一花") ---
  const blossomsGroup = new THREE.Group();
  branchSpace.add(blossomsGroup);
  let blossomSlots: PlumBlossomSlot[] = [];

  const getAnchorSpecs = (): BlossomAnchorSpec[] => DEFAULT_BLOSSOM_SPECS;

  const buildBlossomSlot = (
    spec: BlossomAnchorSpec,
    index: number,
    initialProgress: number,
  ): PlumBlossomSlot => {
    const curve = curves[spec.curveIndex];
    const pos = curve.getPointAt(spec.t);
    const tangent = curve.getTangentAt(spec.t);

    const root = new THREE.Group();
    root.position.copy(pos);
    root.scale.setScalar(spec.scale);

    // Orient blossom outward from twig toward viewer/sky
    const aimDir = spec.normalBias.clone().cross(tangent).cross(tangent).negate();
    if (aimDir.lengthSq() < 0.01) aimDir.set(0, 0.6, 0.8);
    aimDir.addScaledVector(spec.normalBias, 0.9).normalize();

    const baseQuat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      aimDir,
    );
    root.quaternion.copy(baseQuat);

    const head = new THREE.Group();
    // Slight stalk offset off twig surface
    head.position.set(0, 0, 0.025);
    root.add(head);

    // Calyx sepals (5-fold)
    const sepalsGroup = new THREE.Group();
    for (let s = 0; s < 5; s++) {
      const angle = (s / 5) * Math.PI * 2 + 0.31;
      const sepalPivot = new THREE.Group();
      sepalPivot.rotation.z = angle;
      const sepalMesh = new THREE.Mesh(sepalGeo, sepalMaterial);
      const sepalOut = new THREE.Mesh(sepalGeo, sepalOutlineMaterial);
      sepalMesh.rotation.x = 0.72;
      sepalOut.rotation.x = 0.72;
      sepalPivot.add(sepalMesh, sepalOut);
      sepalsGroup.add(sepalPivot);
    }
    head.add(sepalsGroup);

    // 5 Individually Cupped Curved 3D Oval Petals
    const petals: PetalPivot[] = [];
    for (let p = 0; p < 5; p++) {
      const azimuth = (p / 5) * Math.PI * 2 + index * 0.27;
      const pivot = new THREE.Group();
      pivot.rotation.z = azimuth;

      const petalMesh = new THREE.Mesh(petalGeo, blossomPetalMaterial);
      const petalOut = new THREE.Mesh(petalGeo, petalOutlineMaterial);
      const scaleJitter = 0.94 + ((p + index) % 3) * 0.05;
      petalMesh.scale.setScalar(scaleJitter);
      petalOut.scale.setScalar(scaleJitter);

      pivot.add(petalMesh, petalOut);
      head.add(pivot);

      petals.push({
        pivot,
        azimuth,
        baseTwist: (p % 2 === 0 ? 1 : -1) * 0.07,
        scaleJitter,
        phase: index * 1.3 + p * 0.9,
      });
    }

    // Delicate Radial Stamen Filaments (LineSegments) + Cinnabar Anther Tips
    const stamenLines = new THREE.LineSegments(sharedStamenGeo, stamenLineMaterial);
    head.add(stamenLines);

    const antherPoints = new THREE.Points(sharedAntherGeo, antherPointMaterial);
    head.add(antherPoints);

    // Glowing Tiny Cinnabar Pistil Center Bead ("万墨一点朱")
    const pistilMesh = new THREE.Mesh(pistilGeo, cinnabarMaterial);
    pistilMesh.position.set(0, 0, 0.032);
    head.add(pistilMesh);

    blossomsGroup.add(root);

    const clampedInitial = THREE.MathUtils.clamp(initialProgress, 0, 1);
    return {
      root,
      head,
      baseQuat,
      petals,
      sepalsGroup,
      stamenLines,
      pistilMesh,
      antherPoints,
      progress: clampedInitial,
      velocity: 0,
      target: clampedInitial,
      phase: index * 1.47,
      anchorLocal: pos.clone(),
    };
  };

  let currentCompleted = completed;
  let currentTotal = Math.max(0, Math.round(total || 0));

  const syncBlossoms = (nextCompleted: number, nextTotal: number, immediate: boolean): void => {
    const rawTotal = Math.max(0, Math.round(nextTotal));
    const clampedCompleted =
      rawTotal > 0 ? THREE.MathUtils.clamp(Math.round(nextCompleted), 0, rawTotal) : 0;
    const ratio = rawTotal > 0 ? clampedCompleted / rawTotal : 0;
    const scaledBloom = ratio * MAX_PLUM_SLOTS;

    currentTotal = rawTotal;
    currentCompleted = clampedCompleted;

    if (blossomSlots.length !== MAX_PLUM_SLOTS) {
      while (blossomsGroup.children.length > 0) {
        blossomsGroup.remove(blossomsGroup.children[0]);
      }
      const specs = getAnchorSpecs();
      blossomSlots = specs.map((spec, idx) =>
        buildBlossomSlot(spec, idx, THREE.MathUtils.clamp(scaledBloom - idx, 0, 1)),
      );
    }

    for (let i = 0; i < blossomSlots.length; i++) {
      const slot = blossomSlots[i];
      const tgt = THREE.MathUtils.clamp(scaledBloom - i, 0, 1);
      slot.target = tgt;
      if (immediate) {
        slot.progress = tgt;
        slot.velocity = 0;
      }
    }
  };

  const applyBlossomPose = (slot: PlumBlossomSlot, time: number): void => {
    // Clamp slightly above 1.0 to allow natural spring overshoot without inversion
    const p = THREE.MathUtils.clamp(slot.progress, 0, 1.08);
    // Bud (~22 deg cone = 0.38 rad from flower +Z axis -> tilt toward +Z means rotation.x = -(PI/2 - cone))
    // Wait: petal geometry extends along +Y and faces +Z.
    // At rotation.x = 0, petal lies flat at 90 deg (1.57 rad) from +Z!
    // Positive rotation.x tilts +Y tip toward +Z (closing into a bud!).
    // Bud ~22 deg cone from +Z => tilt = PI/2 - 0.38 = +1.19 rad.
    // Open Song blossom ~78 deg from +Z => tilt = PI/2 - 1.36 = +0.21 rad.
    const budTilt = Math.PI * 0.5 - 0.38; // ~22° cone
    const openTilt = Math.PI * 0.5 - 1.36; // ~78° flat Song blossom
    const petalTilt = THREE.MathUtils.lerp(budTilt, openTilt, p);

    for (let k = 0; k < slot.petals.length; k++) {
      const pt = slot.petals[k];
      const breathe = Math.sin(time * 1.45 + pt.phase) * 0.022 * p;
      pt.pivot.rotation.order = 'ZXY';
      pt.pivot.rotation.z = pt.azimuth;
      pt.pivot.rotation.x = petalTilt + breathe;
      // Subtle overlapping spiral tuck when folded as bud
      pt.pivot.rotation.y = pt.baseTwist + (1.0 - p) * 0.22;
    }

    const stamenScale = THREE.MathUtils.lerp(0.18, 1.0, THREE.MathUtils.clamp(p, 0, 1));
    slot.stamenLines.scale.setScalar(stamenScale);
    slot.antherPoints.scale.setScalar(stamenScale);
    slot.stamenLines.visible = p > 0.08;
    slot.antherPoints.visible = p > 0.14;

    const pistilReveal = THREE.MathUtils.smoothstep(p, 0.12, 0.72);
    const pistilPulse = 1.0 + 0.08 * Math.sin(time * 2.1 + slot.phase);
    slot.pistilMesh.scale.setScalar(Math.max(0.001, pistilReveal * pistilPulse));
    slot.pistilMesh.visible = pistilReveal > 0.02;

    slot.sepalsGroup.scale.setScalar(THREE.MathUtils.lerp(0.85, 1.05, Math.min(p, 1)));
  };

  syncBlossoms(currentCompleted, currentTotal, true);
  for (const slot of blossomSlots) {
    applyBlossomPose(slot, 0);
  }

  // --- Water/Paper Shadow Pool + Poetic Horizontal Reflection Line ---
  const poolGeo = trackGeo(new THREE.PlaneGeometry(3.5, 2.2));
  const poolMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uInk: sharedUniforms.uInk,
        uMidWash: sharedUniforms.uMidWash,
        uTime: sharedUniforms.uTime,
        uIsDark: sharedUniforms.uIsDark,
      },
      vertexShader: WATER_POOL_VERTEX_SHADER,
      fragmentShader: WATER_POOL_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    }),
  );
  const poolMesh = new THREE.Mesh(poolGeo, poolMat);
  poolMesh.rotation.x = -Math.PI / 2;
  poolMesh.position.set(0.08, WATER_LEVEL_Y, 0.05);
  stageGroup.add(poolMesh);

  // Poetic horizontal ink reflection line
  const reflectionPoints = [
    new THREE.Vector3(-1.35, WATER_LEVEL_Y + 0.004, 0.12),
    new THREE.Vector3(1.45, WATER_LEVEL_Y + 0.004, 0.12),
  ];
  const reflectionGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(reflectionPoints));
  const reflectionMat = trackMat(
    new THREE.LineBasicMaterial({
      color: currentPalette.inkSoft,
      transparent: true,
      opacity: 0.14,
    }),
  );
  const reflectionLine = new THREE.Line(reflectionGeo, reflectionMat);
  stageGroup.add(reflectionLine);

  // --- Concentric Ink-Water Ripples Pool ---
  const rippleGeo = trackGeo(new THREE.PlaneGeometry(0.45, 0.45));
  const ripples: WaterRipple[] = [];
  for (let i = 0; i < RIPPLE_POOL_COUNT; i++) {
    const rMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uInk: sharedUniforms.uInk,
          uProgress: { value: 0 },
        },
        vertexShader: RIPPLE_VERTEX_SHADER,
        fragmentShader: RIPPLE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      }),
    );
    const rMesh = new THREE.Mesh(rippleGeo, rMat);
    rMesh.rotation.x = -Math.PI / 2;
    rMesh.position.set(0, WATER_LEVEL_Y + 0.006, 0);
    rMesh.visible = false;
    stageGroup.add(rMesh);
    ripples.push({
      mesh: rMesh,
      mat: rMat,
      active: false,
      age: 0,
      duration: 1.5,
      maxScale: 1.4,
    });
  }

  let rippleCursor = 0;
  const spawnRipple = (x: number, z: number): void => {
    const r = ripples[rippleCursor];
    rippleCursor = (rippleCursor + 1) % ripples.length;
    r.active = true;
    r.age = 0;
    r.duration = 1.35 + Math.random() * 0.45;
    r.maxScale = 1.15 + Math.random() * 0.65;
    r.mesh.position.set(x, WATER_LEVEL_Y + 0.006, z);
    r.mesh.scale.setScalar(0.2);
    r.mesh.visible = true;
    r.mat.uniforms.uProgress.value = 0;
  };

  // --- 22 Sculpted Monochrome Ink-Outlined Falling 3D Petals ---
  const fallingPetals: FallingPetal[] = [];
  for (let i = 0; i < FALLING_PETAL_COUNT; i++) {
    const celMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uInk: sharedUniforms.uInk,
          uInkSoft: sharedUniforms.uInkSoft,
          uPaperLit: sharedUniforms.uPaperLit,
          uMidWash: sharedUniforms.uMidWash,
          uCinnabar: sharedUniforms.uCinnabar,
          uLightDir: sharedUniforms.uLightDir,
          uAlpha: { value: 1.0 },
          uIsDark: sharedUniforms.uIsDark,
        },
        vertexShader: PETAL_VERTEX_SHADER,
        fragmentShader: PETAL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      }),
    );
    const outlineMat = createOutlineMaterial(0.0065, 1.0);

    const pGroup = new THREE.Group();
    const pMesh = new THREE.Mesh(petalGeo, celMat);
    const pOut = new THREE.Mesh(petalGeo, outlineMat);
    const sc = 0.72 + (i % 4) * 0.09;
    pGroup.scale.setScalar(sc);
    pGroup.add(pMesh, pOut);
    pGroup.visible = false;
    stageGroup.add(pGroup);

    fallingPetals.push({
      group: pGroup,
      celMat,
      outlineMat,
      active: false,
      age: 0,
      life: 4.0,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      orbitRadius: 0.25,
      orbitFreq: 1.8,
      orbitPhase: i * 0.6,
      rotEuler: new THREE.Euler(),
      rotSpeed: new THREE.Vector3(),
      landed: false,
      fadeTimer: 0,
    });
  }

  // --- Elastic Branch Tremor + Interaction Trigger ---
  let tremorAmp = 0;
  let tremorPhase = 0;
  const worldPosTmp = new THREE.Vector3();

  const triggerInteract = (): void => {
    tremorAmp = Math.min(0.11, tremorAmp + 0.075);
    tremorPhase = 0;

    // Launch all 22 sculpted falling petals from blossom & twig anchors
    for (let i = 0; i < fallingPetals.length; i++) {
      const fp = fallingPetals[i];
      const slot = blossomSlots[i % blossomSlots.length];
      slot.root.getWorldPosition(worldPosTmp);

      fp.active = true;
      fp.landed = false;
      fp.age = -(i * 0.025); // gentle staggered burst
      fp.fadeTimer = 0;
      fp.life = 3.2 + Math.random() * 1.5;
      fp.pos.copy(worldPosTmp).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.28,
          (Math.random() - 0.5) * 0.16,
          (Math.random() - 0.5) * 0.28,
        ),
      );
      fp.vel.set(
        (Math.random() - 0.5) * 0.35 + 0.08,
        0.18 + Math.random() * 0.24,
        (Math.random() - 0.5) * 0.32,
      );
      fp.orbitRadius = 0.16 + Math.random() * 0.26;
      fp.orbitFreq = 1.6 + Math.random() * 1.3;
      fp.orbitPhase = Math.random() * Math.PI * 2;
      fp.rotEuler.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      fp.rotSpeed.set(
        (Math.random() - 0.5) * 2.6,
        (Math.random() - 0.5) * 2.4,
        (Math.random() - 0.5) * 2.2,
      );
      fp.celMat.uniforms.uAlpha.value = 1.0;
      fp.outlineMat.uniforms.uAlpha.value = 1.0;
      fp.group.position.copy(fp.pos);
      fp.group.visible = false;
    }
  };

  // --- 360° Pointer Drag-Orbit with Inertia ---
  const targetCenter = new THREE.Vector3(0.02, 0.12, 0.02);
  let orbitRadius = 4.65;
  let azimuth = 0.16;
  let elevation = 0.14;
  let velAzimuth = 0;
  let velElevation = 0;

  let isDragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let totalDragDist = 0;

  const onPointerDown = (e: PointerEvent): void => {
    isDragging = true;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    totalDragDist = 0;
    canvas.style.cursor = 'grabbing';
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active pointerId
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (!isDragging) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    totalDragDist += Math.hypot(dx, dy);

    const sens = 0.0068;
    azimuth -= dx * sens;
    elevation = THREE.MathUtils.clamp(elevation + dy * sens, -0.45, 0.98);
    velAzimuth = -dx * sens * 0.45;
    velElevation = dy * sens * 0.45;
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (!isDragging) return;
    isDragging = false;
    canvas.style.cursor = 'grab';
    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer events
    }

    if (totalDragDist < 6) {
      triggerInteract();
    }
  };

  const onPointerCancel = (): void => {
    isDragging = false;
    canvas.style.cursor = 'grab';
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);

  // --- Responsive Sizing ---
  let lastW = 0, lastH = 0, lastDpr = 0;
  const resize = (): void => {
    if (host.clientWidth === 0 || host.clientHeight === 0) return;
    const w = Math.max(1, host.clientWidth || canvas.clientWidth || 320);
    const h = Math.max(1, host.clientHeight || canvas.clientHeight || 240);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    if (w === lastW && h === lastH && dpr === lastDpr) return;
    lastW = w; lastH = h; lastDpr = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Slight distance pull-back on portrait and dashboard card aspect ratios so branch never clips
    orbitRadius = w / h < 1.0 ? 5.35 : w / h < 1.5 ? 4.95 : 4.65;
    camera.updateProjectionMatrix();
  };

  resize();

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(host);
  }

  // --- Animation Loop ---
  let rafId = 0;
  let isPaused = false;
  let isDisposed = false;
  let lastNow = performance.now();
  let elapsedTime = 0;

  const renderFrame = (now: number): void => {
    if (isDisposed || isPaused) return;

    const rawDt = (now - lastNow) * 0.001;
    lastNow = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    if (!isPaused) {
      elapsedTime += dt;
      sharedUniforms.uTime.value = elapsedTime;

      // Inertial orbit damping + gentle ambient drift when idle
      if (!isDragging) {
        azimuth += velAzimuth + dt * 0.045;
        elevation = THREE.MathUtils.clamp(elevation + velElevation, -0.45, 0.98);
        velAzimuth *= Math.pow(0.04, dt);
        velElevation *= Math.pow(0.04, dt);
      }

      // Gentle breeze sway + elastic damped branch tremor
      const breezeZ = Math.sin(elapsedTime * 0.95) * 0.016 + Math.sin(elapsedTime * 1.7) * 0.006;
      const breezeX = Math.cos(elapsedTime * 0.78) * 0.011;

      let tremorZ = 0;
      let tremorX = 0;
      if (tremorAmp > 0.0004) {
        tremorPhase += dt * 16.5;
        tremorZ = Math.sin(tremorPhase) * tremorAmp;
        tremorX = Math.cos(tremorPhase * 0.85) * tremorAmp * 0.65;
        tremorAmp *= Math.pow(0.09, dt);
      } else {
        tremorAmp = 0;
      }

      branchPivot.rotation.z = breezeZ + tremorZ;
      branchPivot.rotation.x = breezeX + tremorX;

      // Smooth spring-eased blossom blooming & subtle wind nod per blossom
      for (let i = 0; i < blossomSlots.length; i++) {
        const slot = blossomSlots[i];
        const stiffness = 22.0;
        const damping = 7.2;
        const accel = (slot.target - slot.progress) * stiffness - slot.velocity * damping;
        slot.velocity += accel * dt;
        slot.progress += slot.velocity * dt;

        applyBlossomPose(slot, elapsedTime);

        const flutter = Math.sin(elapsedTime * 1.9 + slot.phase) * (0.025 + tremorAmp * 1.8);
        slot.head.rotation.y = flutter;
        slot.head.rotation.x = Math.cos(elapsedTime * 1.5 + slot.phase) * (0.018 + tremorAmp * 1.4);
      }

      // Update 22 falling petals along elliptical wind paths
      for (let i = 0; i < fallingPetals.length; i++) {
        const fp = fallingPetals[i];
        if (!fp.active) continue;

        fp.age += dt;
        if (fp.age < 0) continue;

        if (!fp.group.visible) {
          fp.group.visible = true;
        }

        if (!fp.landed) {
          fp.vel.y = Math.max(-0.42, fp.vel.y - 0.55 * dt);
          fp.vel.x *= Math.pow(0.45, dt);
          fp.vel.z *= Math.pow(0.45, dt);

          const swirlVx = Math.cos(elapsedTime * fp.orbitFreq + fp.orbitPhase) * fp.orbitRadius;
          const swirlVz = Math.sin(elapsedTime * fp.orbitFreq * 0.82 + fp.orbitPhase) * fp.orbitRadius * 0.72;

          fp.pos.x += (fp.vel.x + swirlVx) * dt;
          fp.pos.y += fp.vel.y * dt;
          fp.pos.z += (fp.vel.z + swirlVz) * dt;

          fp.rotEuler.x += fp.rotSpeed.x * dt;
          fp.rotEuler.y += fp.rotSpeed.y * dt;
          fp.rotEuler.z += fp.rotSpeed.z * dt;

          if (fp.pos.y <= WATER_LEVEL_Y + 0.014) {
            fp.pos.y = WATER_LEVEL_Y + 0.014;
            fp.landed = true;
            fp.fadeTimer = 0;
            spawnRipple(fp.pos.x, fp.pos.z);
          }

          fp.group.position.copy(fp.pos);
          fp.group.rotation.copy(fp.rotEuler);
        } else {
          fp.fadeTimer += dt;
          const fadeAlpha = Math.max(0, 1.0 - fp.fadeTimer / 0.85);
          fp.celMat.uniforms.uAlpha.value = fadeAlpha;
          fp.outlineMat.uniforms.uAlpha.value = fadeAlpha;
          // Gently flatten onto water surface as it dissolves
          fp.group.rotation.x = THREE.MathUtils.lerp(fp.group.rotation.x, -Math.PI * 0.5, dt * 4.5);
          if (fadeAlpha <= 0.01) {
            fp.active = false;
            fp.group.visible = false;
          }
        }
      }

      // Update concentric ink-water ripples
      for (let i = 0; i < ripples.length; i++) {
        const r = ripples[i];
        if (!r.active) continue;
        r.age += dt;
        const p = r.age / r.duration;
        if (p >= 1.0) {
          r.active = false;
          r.mesh.visible = false;
        } else {
          r.mat.uniforms.uProgress.value = p;
          const easeOut = 1.0 - Math.pow(1.0 - p, 2.2);
          r.mesh.scale.setScalar(0.25 + easeOut * r.maxScale);
        }
      }
    }

    // Update spherical camera position
    const cosEl = Math.cos(elevation);
    camera.position.set(
      targetCenter.x + orbitRadius * cosEl * Math.sin(azimuth),
      targetCenter.y + orbitRadius * Math.sin(elevation),
      targetCenter.z + orbitRadius * cosEl * Math.cos(azimuth),
    );
    camera.lookAt(targetCenter);

    renderer.render(scene, camera);
    frameCount += 1;
    canvas.dataset.inkFrames = String(frameCount);

    rafId = requestAnimationFrame(renderFrame);
  };

  rafId = requestAnimationFrame(renderFrame);

  return {
    setProgress: (nextCompleted: number, nextTotal: number) => {
      syncBlossoms(nextCompleted, nextTotal, false);
    },
    triggerInteract,
    setPaused: (paused: boolean) => {
      if (isDisposed || isPaused === paused) return;
      isPaused = paused;
      if (paused) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      } else {
        lastNow = performance.now();
        rafId = requestAnimationFrame(renderFrame);
      }
    },
    setDark: (nextDark: boolean) => {
      const pal = getInkGalleryColors(nextDark);
      applyPalette(pal);
      stamenLineMaterial.color.setHex(pal.inkSoft);
      antherPointMaterial.color.setHex(pal.cinnabar);
      reflectionMat.color.setHex(pal.inkSoft);
    },
    resize,
    dispose: () => {
      if (isDisposed) return;
      isDisposed = true;
      cancelAnimationFrame(rafId);
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);

      for (const geo of geometriesToDispose) {
        geo.dispose();
      }
      for (const mat of materialsToDispose) {
        mat.dispose();
      }
      renderer.dispose();
      if (canvas.parentElement === host) {
        host.removeChild(canvas);
      }
    },
  };
}
