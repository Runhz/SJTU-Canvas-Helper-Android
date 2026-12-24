import * as THREE from 'three';

export interface CraneStepsHandle {
  setProgress: (completed: number, total: number) => void;
  hop: () => void;
  setPaused: (paused: boolean) => void;
  setDark?: (dark: boolean) => void;
  resize: () => void;
  dispose: () => void;
}

interface MonochromePalette {
  ink: number;
  paperLit: number;
  midLight: number;
  midShadow: number;
  deepShadow: number;
  mistVeil: number;
  mistTint: number;
  cloudTint: number;
  waterfallBright: number;
  waterfallInk: number;
  hullLit: number;
  hullMid: number;
  hullShadow: number;
  canopyLit: number;
  canopyMid: number;
  canopyShadow: number;
  canopyRib: number;
  hatLit: number;
  hatMid: number;
  hatShadow: number;
  pineLit: number;
  pineMid: number;
  pineShadow: number;
  pavilionLit: number;
  pavilionMid: number;
  pavilionShadow: number;
  washOpacity: number;
  waveOpacity: number;
  isDark: boolean;
}

function isDarkTheme(): boolean {
  return document.documentElement.dataset.theme === 'dark';
}

function getMonochromePalette(dark: boolean): MonochromePalette {
  if (dark) {
    return {
      ink: 0xece8df,
      paperLit: 0xcfc9be,
      midLight: 0x878279,
      midShadow: 0x45423d,
      deepShadow: 0x1c1b19,
      mistVeil: 0x383632,
      mistTint: 0x4a4741,
      cloudTint: 0x9b968c,
      waterfallBright: 0xece8df,
      waterfallInk: 0x5c5952,
      hullLit: 0xd6d1c6,
      hullMid: 0x6e6a62,
      hullShadow: 0x2a2825,
      canopyLit: 0x363430,
      canopyMid: 0x24221f,
      canopyShadow: 0x171614,
      canopyRib: 0xdad5ca,
      hatLit: 0xdad5ca,
      hatMid: 0x736f67,
      hatShadow: 0x2d2b28,
      pineLit: 0x9c978d,
      pineMid: 0x4a4741,
      pineShadow: 0x22201d,
      pavilionLit: 0xdad5ca,
      pavilionMid: 0x6e6a62,
      pavilionShadow: 0x282623,
      washOpacity: 0.30,
      waveOpacity: 0.56,
      isDark: true,
    };
  }
  return {
    ink: 0x181614,
    paperLit: 0xfaf7f0,
    midLight: 0xded9cf,
    midShadow: 0x7d7971,
    deepShadow: 0x1e1c1a,
    mistVeil: 0xe8e4da,
    mistTint: 0xc9c4b9,
    cloudTint: 0xf4f0e7,
    waterfallBright: 0xfaf7f0,
    waterfallInk: 0x8d887f,
    hullLit: 0xfaf7f0,
    hullMid: 0xdad5cb,
    hullShadow: 0x35322e,
    canopyLit: 0x44403c,
    canopyMid: 0x2a2825,
    canopyShadow: 0x161513,
    canopyRib: 0xfaf7f0,
    hatLit: 0xfaf7f0,
    hatMid: 0xdad5cb,
    hatShadow: 0x35322e,
    pineLit: 0x7c786f,
    pineMid: 0x3a3733,
    pineShadow: 0x181614,
    pavilionLit: 0xfaf7f0,
    pavilionMid: 0xdad5cb,
    pavilionShadow: 0x2c2926,
    washOpacity: 0.24,
    waveOpacity: 0.52,
    isDark: false,
  };
}

// Deterministic 2D hash / value noise / ridged FBM for organic Song terrain sculpting
function hash2(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function ridgedFbm2D(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = noise2D(x * freq, z * freq, seed + o * 19.3);
    const ridge = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.08;
  }
  return sum / (norm || 1);
}

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

let cachedWashPoolTex: THREE.CanvasTexture | null = null;
function getInkWashPoolTexture(): THREE.CanvasTexture {
  if (cachedWashPoolTex) return cachedWashPoolTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;
    const blobs = [
      { dx: 0, dy: 0, r: 112, a: 0.60 },
      { dx: -22, dy: 8, r: 86, a: 0.34 },
      { dx: 24, dy: -6, r: 82, a: 0.30 },
    ];
    for (const b of blobs) {
      const grad = ctx.createRadialGradient(
        cx + b.dx,
        cy + b.dy,
        b.r * 0.12,
        cx + b.dx,
        cy + b.dy,
        b.r,
      );
      grad.addColorStop(0, `rgba(255,255,255,${b.a})`);
      grad.addColorStop(0.54, `rgba(255,255,255,${b.a * 0.52})`);
      grad.addColorStop(0.84, `rgba(255,255,255,${b.a * 0.14})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx + b.dx, cy + b.dy, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  cachedWashPoolTex = tex;
  return tex;
}

/**
 * Computes averaged smooth normals per shared vertex position into `aSmoothNormal`
 * for seamless BackSide brush outlines, plus normalized elevation `aNormY` in [0, 1].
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

    normYArr[i] = hasRange
      ? Math.max(0, Math.min(1, (y - normYMin!) / span))
      : 1.0;
  }

  geo.setAttribute('aSmoothNormal', new THREE.BufferAttribute(smoothArr, 3));
  geo.setAttribute('aNormY', new THREE.BufferAttribute(normYArr, 1));
  return geo;
}

// ============================================================================
// GLSL SHADERS: Song-Dynasty "三渲二" Ink-Wash, Pima-cun, & Mist Reveal
// ============================================================================

const GLSL_FBM_LIB = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.04 + vec2(13.7, 7.3);
      a *= 0.5;
    }
    return v;
  }
`;

const SHANSHUI_VERTEX_SHADER = /* glsl */ `
  attribute float aNormY;

  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vNormY;

  void main() {
    vNormY = aNormY;
    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos4.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos4;
  }
`;

const SHANSHUI_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uLitColor;
  uniform vec3 uMidLightColor;
  uniform vec3 uMidShadowColor;
  uniform vec3 uDeepShadowColor;
  uniform vec3 uMistVeilColor;
  uniform vec3 uMistTintColor;
  uniform vec3 uInkColor;
  uniform vec3 uLightDir;
  uniform float uRevealX;
  uniform float uTime;
  uniform float uLayerFade;
  uniform float uMistEdgeWidth;

  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vNormY;

  ${GLSL_FBM_LIB}

  void main() {
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) {
      N = -N;
    }
    vec3 L = normalize(uLightDir);
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Animated billowing FBM mist frontier synced with skiff progression
    float mistNoise = fbm(vec2(vWorldPos.x * 2.1 - uTime * 0.12, vWorldPos.y * 3.0 + vWorldPos.z * 1.7 + uTime * 0.06));
    float frontier = uRevealX + (mistNoise - 0.48) * uMistEdgeWidth;
    float revealMask = 1.0 - smoothstep(frontier - 0.16, frontier + 0.18, vWorldPos.x);

    // 4-tone monochrome cel shading (#faf7f0 -> #ded9cf -> #7d7971 -> #1e1c1a)
    float ndotl = dot(N, L);
    float band1 = smoothstep(0.28, 0.36, ndotl);
    float band2 = smoothstep(-0.04, 0.05, ndotl);
    float band3 = smoothstep(-0.36, -0.26, ndotl);

    vec3 inkCol = mix(uDeepShadowColor, uMidShadowColor, band3);
    inkCol = mix(inkCol, uMidLightColor, band2);
    inkCol = mix(inkCol, uLitColor, band1);

    // Slope steepness & elevation for Pima-cun (披麻皴) anisotropic slope brushwork
    float slope = 1.0 - clamp(abs(N.y), 0.0, 1.0);
    vec2 horiz = normalize(vec2(N.x, N.z) + vec2(0.0005, 0.0003));
    vec2 perp = vec2(-horiz.y, horiz.x);

    // Hemp-fiber undulating slope strokes running along mountain flanks
    float grainWarp = fbm(vWorldPos.xy * 3.4 + vWorldPos.z * 2.1);
    float flowU = dot(vWorldPos.xz, perp) * 14.0 + vWorldPos.x * 4.8 + grainWarp * 1.65;
    float flowV = vWorldPos.y * 2.4;
    float ribWave = abs(fract(flowU + flowV) - 0.5);
    float feibaiBreak = smoothstep(0.24, 0.66, fbm(vec2(vWorldPos.x * 9.0, vWorldPos.y * 14.5)));

    float pimaPrimary = (1.0 - smoothstep(0.055, 0.19, ribWave)) * smoothstep(0.16, 0.50, slope) * feibaiBreak;
    float fineWave = abs(fract(flowU * 1.75 - flowV * 1.4 + 0.31) - 0.5);
    float pimaFine = (1.0 - smoothstep(0.045, 0.15, fineWave)) * smoothstep(0.28, 0.68, slope) * (1.0 - band2);

    float cunStrength = clamp((pimaPrimary * 0.56 * (1.0 - band1 * 0.72) + pimaFine * 0.42), 0.0, 0.76);
    inkCol = mix(inkCol, uInkColor, cunStrength * uLayerFade * revealMask);

    // Delicate rocky ledge strata & dry-brush Xuan grain
    float ledgeWave = abs(fract(vWorldPos.y * 11.0 + grainWarp * 1.1) - 0.5);
    float ledgeInk = (1.0 - smoothstep(0.03, 0.11, ledgeWave)) * smoothstep(0.45, 0.82, slope) * (1.0 - band1);
    inkCol = mix(inkCol, uInkColor, ledgeInk * 0.24 * uLayerFade * revealMask);

    float paperGrain = hash21(floor(gl_FragCoord.xy * 0.75));
    inkCol += (paperGrain - 0.5) * 0.018;

    // View-dependent Fresnel grazing calligraphic rim contours
    float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.65);
    float rimContour = smoothstep(0.36, 0.72, fresnel) * revealMask * uLayerFade;
    inkCol = mix(inkCol, uInkColor, rimContour * 0.68);

    // Atmospheric distance perspective ("三远法 · 近浓远淡")
    vec3 layeredInkCol = mix(uMistVeilColor, inkCol, 0.36 + 0.64 * uLayerFade);

    // Unrevealed serene pale mist-veiled silhouette ("淡墨留白虚影")
    float veilElevation = smoothstep(0.08, 0.85, vNormY);
    vec3 mistSilhouette = mix(uMistTintColor, uMistVeilColor, 0.52 + 0.38 * veilElevation);
    mistSilhouette = mix(mistSilhouette, uMidLightColor, (1.0 - band1) * 0.14 * uLayerFade);

    // Soft mist bloom right along the clearing frontier
    float frontierGlow = smoothstep(0.0, 0.45, revealMask) * (1.0 - smoothstep(0.55, 1.0, revealMask));
    vec3 finalCol = mix(mistSilhouette, layeredInkCol, revealMask);
    finalCol = mix(finalCol, uMistVeilColor, frontierGlow * 0.28);

    // Soft misty base dissolution so mountain feet melt into cloud sea & water
    float baseNoise = fbm(vec2(vWorldPos.x * 4.5, vWorldPos.z * 4.5 + uTime * 0.04));
    float hBand = vNormY + (baseNoise - 0.5) * 0.085;
    float footFade = smoothstep(0.015, 0.21, hBand);
    float baseMistTint = 1.0 - smoothstep(0.03, 0.28, hBand);
    finalCol = mix(finalCol, uMistTintColor, baseMistTint * 0.56);

    // Ghostly translucent alpha in unrevealed mist vs crisp opaque ink in revealed region
    float unrevealedAlpha = mix(0.28, 0.42, uLayerFade) * smoothstep(0.02, 0.24, hBand);
    float revealedAlpha = mix(0.86, 1.0, uLayerFade) * footFade;
    float alpha = mix(unrevealedAlpha, revealedAlpha, revealMask);

    if (alpha < 0.025) {
      discard;
    }

    gl_FragColor = vec4(finalCol, alpha);
    #include <colorspace_fragment>
  }
`;

const SHANSHUI_OUTLINE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aSmoothNormal;
  attribute float aNormY;

  uniform float uThickness;
  uniform float uOrganicAmp;

  varying float vNormY;
  varying vec3 vWorldPos;

  void main() {
    vNormY = aNormY;
    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vec3 wPos = worldPos4.xyz;
    vWorldPos = wPos;

    float camDist = length(cameraPosition - wPos);
    float brushWave = sin(wPos.x * 7.8 + wPos.y * 5.2) * cos(wPos.z * 6.9 - wPos.y * 4.1)
                    + 0.45 * sin(wPos.x * 15.1 - wPos.z * 11.7 + wPos.y * 8.6);
    float distScale = clamp(camDist * 0.19, 0.72, 1.50);
    float thickness = uThickness * distScale * max(0.32, 1.0 + brushWave * uOrganicAmp);

    vec3 extruded = position + normalize(aSmoothNormal) * thickness;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
  }
`;

const SHANSHUI_OUTLINE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uInkColor;
  uniform vec3 uMistOutlineColor;
  uniform float uRevealX;
  uniform float uTime;
  uniform float uLayerFade;
  uniform float uMistEdgeWidth;
  uniform float uOpacity;

  varying float vNormY;
  varying vec3 vWorldPos;

  ${GLSL_FBM_LIB}

  void main() {
    float mistNoise = fbm(vec2(vWorldPos.x * 2.1 - uTime * 0.12, vWorldPos.y * 3.0 + vWorldPos.z * 1.7 + uTime * 0.06));
    float frontier = uRevealX + (mistNoise - 0.48) * uMistEdgeWidth;
    float revealMask = 1.0 - smoothstep(frontier - 0.16, frontier + 0.18, vWorldPos.x);

    float baseNoise = fbm(vec2(vWorldPos.x * 4.5, vWorldPos.z * 4.5 + uTime * 0.04));
    float hBand = vNormY + (baseNoise - 0.5) * 0.085;
    float footFade = smoothstep(0.05, 0.26, hBand);

    vec3 col = mix(uMistOutlineColor, uInkColor, revealMask * (0.45 + 0.55 * uLayerFade));
    float unrevealedOpacity = 0.16 * uLayerFade;
    float revealedOpacity = uOpacity * (0.46 + 0.54 * uLayerFade);
    float alpha = mix(unrevealedOpacity, revealedOpacity, revealMask) * footFade;

    if (alpha < 0.02) {
      discard;
    }

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

const OUTLINE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aSmoothNormal;
  attribute float aNormY;

  uniform float uThickness;
  uniform float uOrganicAmp;

  varying float vNormY;
  varying vec3 vWorldPos;

  void main() {
    vNormY = aNormY;
    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vec3 wPos = worldPos4.xyz;
    vWorldPos = wPos;

    float camDist = length(cameraPosition - wPos);
    float brushWave = sin(wPos.x * 8.2 + wPos.y * 5.7) * cos(wPos.z * 7.4 - wPos.y * 4.5)
                    + 0.45 * sin(wPos.x * 16.3 - wPos.z * 13.1 + wPos.y * 9.2);
    float distScale = clamp(camDist * 0.2, 0.72, 1.55);
    float thickness = uThickness * distScale * max(0.28, 1.0 + brushWave * uOrganicAmp);

    vec3 extruded = position + normalize(aSmoothNormal) * thickness;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
  }
`;

const OUTLINE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uInkColor;
  uniform float uReveal;
  uniform float uRevealX;
  uniform float uUseRevealX;
  uniform float uOpacity;

  varying float vNormY;
  varying vec3 vWorldPos;

  void main() {
    float alpha = uOpacity * uReveal;
    if (uUseRevealX > 0.5) {
      float m = 1.0 - smoothstep(uRevealX - 0.14, uRevealX + 0.18, vWorldPos.x);
      alpha *= mix(0.18, 1.0, m);
    }
    if (alpha < 0.025) {
      discard;
    }
    gl_FragColor = vec4(uInkColor, alpha);
    #include <colorspace_fragment>
  }
`;

const CEL_INK_VERTEX_SHADER = /* glsl */ `
  attribute float aNormY;

  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vNormY;

  void main() {
    vNormY = aNormY;
    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos4.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos4;
  }
`;

const CEL_INK_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uLitColor;
  uniform vec3 uMidColor;
  uniform vec3 uShadowColor;
  uniform vec3 uMistColor;
  uniform vec3 uHatchColor;
  uniform vec3 uLightDir;
  uniform float uReveal;
  uniform float uRevealX;
  uniform float uUseRevealX;
  uniform float uPineStyle;
  uniform float uHatchScale;
  uniform float uHatchIntensity;
  uniform float uOpacity;

  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vNormY;

  ${GLSL_FBM_LIB}

  void main() {
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) {
      N = -N;
    }
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotl = dot(N, normalize(uLightDir));

    float litBand = smoothstep(0.16, 0.24, ndotl);
    float midBand = smoothstep(-0.24, -0.15, ndotl);
    vec3 baseCol = mix(uShadowColor, mix(uMidColor, uLitColor, litBand), midBand);

    float paperGrain = hash21(floor(gl_FragCoord.xy * 0.72));
    float dryBreak = 0.5 + 0.5 * sin(vWorldPos.x * 11.4 + vWorldPos.y * 8.1 + sin(vWorldPos.z * 9.3) * 1.35);
    baseCol += (paperGrain - 0.5) * 0.020;

    if (uPineStyle > 0.5) {
      // Pine-needle fan stippling strokes
      float needleAngle = atan(vWorldPos.z, vWorldPos.x);
      float needles = abs(fract(needleAngle * 8.0 + fbm(vWorldPos.xz * 22.0) * 1.4) - 0.5);
      float needleStroke = (1.0 - smoothstep(0.06, 0.22, needles)) * smoothstep(0.15, 0.65, dryBreak);
      baseCol = mix(baseCol, uHatchColor, needleStroke * 0.45);
    } else {
      float hDiag1 = abs(fract((gl_FragCoord.x + gl_FragCoord.y) * uHatchScale + dryBreak * 0.22) - 0.5);
      float stroke1 = (1.0 - smoothstep(0.05, 0.135, hDiag1)) * smoothstep(0.18, 0.65, dryBreak);
      float midWeight = (1.0 - litBand) * midBand;
      float shadowWeight = 1.0 - midBand;
      float hatchAmount = (stroke1 * midWeight * 0.45 + stroke1 * shadowWeight * 0.68) * uHatchIntensity;
      baseCol = mix(baseCol, uHatchColor, clamp(hatchAmount, 0.0, 0.76));
    }

    // Subtle calligraphic Fresnel rim
    float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.8);
    baseCol = mix(baseCol, uHatchColor, smoothstep(0.45, 0.80, fresnel) * 0.42);

    float alpha = uOpacity * uReveal;
    if (uUseRevealX > 0.5) {
      float mistN = fbm(vec2(vWorldPos.x * 2.1, vWorldPos.y * 3.0 + vWorldPos.z * 1.7));
      float frontier = uRevealX + (mistN - 0.48) * 0.28;
      float revM = 1.0 - smoothstep(frontier - 0.14, frontier + 0.16, vWorldPos.x);
      baseCol = mix(uMistColor, baseCol, revM);
      alpha *= mix(0.28, 1.0, revM);
    }

    if (alpha < 0.025) {
      discard;
    }

    gl_FragColor = vec4(baseCol, alpha);
    #include <colorspace_fragment>
  }
`;

// Dry-Brush Song Pine Bark Shader ("松鳞飞白皴")
const PINE_BARK_VERTEX_SHADER = /* glsl */ `
  attribute float aNormY;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vNormY;

  void main() {
    vUv = uv;
    vNormY = aNormY;
    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos4.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos4;
  }
`;

const PINE_BARK_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uLitColor;
  uniform vec3 uMidColor;
  uniform vec3 uShadowColor;
  uniform vec3 uMistColor;
  uniform vec3 uInkColor;
  uniform vec3 uLightDir;
  uniform float uReveal;
  uniform float uRevealX;
  uniform float uOpacity;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vNormY;

  ${GLSL_FBM_LIB}

  void main() {
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) {
      N = -N;
    }
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndotl = dot(N, normalize(uLightDir));

    float litBand = smoothstep(0.14, 0.28, ndotl);
    float midBand = smoothstep(-0.26, -0.10, ndotl);
    vec3 baseCol = mix(uShadowColor, mix(uMidColor, uLitColor, litBand), midBand);

    // Dry-brush longitudinal feibai streaks + flaky Song pine-bark scales
    float barkGrain = fbm(vec2(vUv.x * 11.0, vUv.y * 28.0));
    float scaleNoise = vnoise(vec2(vUv.x * 16.0 + barkGrain * 1.5, vUv.y * 15.0));
    float scaleCrevice = smoothstep(0.60, 0.79, scaleNoise);
    float dryFeibai = smoothstep(0.45, 0.74, fbm(vec2(vUv.x * 24.0, vUv.y * 46.0)));
    float paperGrain = hash21(floor(gl_FragCoord.xy * 0.72));

    baseCol = mix(baseCol, uLitColor, dryFeibai * litBand * 0.28);
    baseCol = mix(baseCol, uInkColor, scaleCrevice * (0.24 + 0.36 * (1.0 - litBand)));
    baseCol += (paperGrain - 0.5) * 0.018;

    float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.6);
    baseCol = mix(baseCol, uInkColor, smoothstep(0.46, 0.84, fresnel) * 0.36);

    float mistN = fbm(vec2(vWorldPos.x * 2.1, vWorldPos.y * 3.0 + vWorldPos.z * 1.7));
    float frontier = uRevealX + (mistN - 0.48) * 0.28;
    float revM = 1.0 - smoothstep(frontier - 0.14, frontier + 0.16, vWorldPos.x);
    baseCol = mix(uMistColor, baseCol, revM);

    float alpha = uOpacity * uReveal * mix(0.26, 1.0, revM);
    if (alpha < 0.025) {
      discard;
    }

    gl_FragColor = vec4(baseCol, alpha);
    #include <colorspace_fragment>
  }
`;

// Feathery Radiating Song Pine-Needle Fan Spray Shader ("松针扇簇")
const PINE_FAN_VERTEX_SHADER = /* glsl */ `
  attribute float aFanSeed;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vFanSeed;

  void main() {
    vUv = uv;
    vFanSeed = aFanSeed;
    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos4.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos4;
  }
`;

const PINE_FAN_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uLitColor;
  uniform vec3 uMidColor;
  uniform vec3 uShadowColor;
  uniform vec3 uMistColor;
  uniform vec3 uInkColor;
  uniform vec3 uLightDir;
  uniform float uReveal;
  uniform float uRevealX;
  uniform float uOpacity;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vFanSeed;

  ${GLSL_FBM_LIB}

  void main() {
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) {
      N = -N;
    }
    float ndotl = dot(N, normalize(uLightDir));

    // vUv.x in [-1, 1] across fan arc, vUv.y in [0, 1] from bough knot to outer tips
    float ang = vUv.x * 1.52;
    float rad = vUv.y;

    // Multi-frequency polar pine-needle rays radiating from bough knot
    float jitter = fbm(vec2(ang * 9.5 + vFanSeed * 5.1, rad * 2.4));
    float ray1 = sin(ang * 38.0 + vFanSeed * 11.3 + jitter * 1.25);
    float ray2 = sin(ang * 78.0 - vFanSeed * 7.7 + jitter * 0.85);
    float ray3 = sin(ang * 128.0 + vFanSeed * 3.1);
    float rayField = ray1 * 0.56 + ray2 * 0.32 + ray3 * 0.12;
    float needleStrand = smoothstep(-0.22, 0.42, rayField);

    // Angular polar-ray noise breaks outer perimeter into individual spiky needles
    float tipNoise = 0.5
      + 0.24 * sin(ang * 24.0 + vFanSeed * 8.4)
      + 0.26 * (vnoise(vec2(ang * 22.0 + vFanSeed * 13.7, 4.1)) * 2.0 - 1.0);
    float flankTaper = 1.0 - 0.22 * pow(abs(vUv.x), 2.1);
    float maxReach = mix(0.62, 1.0, clamp(tipNoise, 0.0, 1.0)) * flankTaper;

    float coreFill = 1.0 - smoothstep(0.15, 0.38, rad);
    float tipMask = 1.0 - smoothstep(maxReach - 0.19, maxReach, rad);
    float outerBreak = mix(1.0, needleStrand, smoothstep(0.20, 0.54, rad));
    float needleAlpha = max(coreFill * 0.92, needleStrand * tipMask) * outerBreak * tipMask;

    if (needleAlpha < 0.24) {
      discard;
    }

    // Three-tone Song wash: Xuan-paper catchlight -> pale wash -> deep pine-soot underside
    float crestCatch = clamp(rad * 0.62 + cos(ang) * 0.30 + ndotl * 0.36 - 0.16, 0.0, 1.0);
    float shadowMask = 1.0 - smoothstep(0.14, 0.52, crestCatch);
    float highlightMask = smoothstep(0.54, 0.88, crestCatch) * (0.42 + 0.58 * needleStrand);

    vec3 col = mix(uMidColor, uShadowColor, shadowMask);
    col = mix(col, uLitColor, highlightMask);

    // Subtle crisp dark needle-rib strokes + paper texture
    float ribInk = smoothstep(0.42, 0.82, ray2) * smoothstep(0.24, 0.60, rad);
    col = mix(col, uInkColor, ribInk * 0.22);
    float paperGrain = hash21(floor(gl_FragCoord.xy * 0.72));
    col += (paperGrain - 0.5) * 0.018;

    // Mist reveal synced identically to mountain massifs
    float mistN = fbm(vec2(vWorldPos.x * 2.1, vWorldPos.y * 3.0 + vWorldPos.z * 1.7));
    float frontier = uRevealX + (mistN - 0.48) * 0.28;
    float revM = 1.0 - smoothstep(frontier - 0.14, frontier + 0.16, vWorldPos.x);
    col = mix(uMistColor, col, revM);

    float alpha = smoothstep(0.24, 0.56, needleAlpha) * uOpacity * uReveal * mix(0.26, 1.0, revM);
    if (alpha < 0.025) {
      discard;
    }

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// 3D Calligraphic Pine-Needle Line Tuft Shader ("铁画银钩松针")
const PINE_NEEDLE_LINE_VERTEX_SHADER = /* glsl */ `
  attribute float aTipFade;

  varying vec3 vWorldPos;
  varying float vTipFade;

  void main() {
    vTipFade = aTipFade;
    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos4.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos4;
  }
`;

const PINE_NEEDLE_LINE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uInkColor;
  uniform vec3 uMistColor;
  uniform float uReveal;
  uniform float uRevealX;
  uniform float uOpacity;

  varying vec3 vWorldPos;
  varying float vTipFade;

  ${GLSL_FBM_LIB}

  void main() {
    float mistN = fbm(vec2(vWorldPos.x * 2.1, vWorldPos.y * 3.0 + vWorldPos.z * 1.7));
    float frontier = uRevealX + (mistN - 0.48) * 0.28;
    float revM = 1.0 - smoothstep(frontier - 0.14, frontier + 0.16, vWorldPos.x);

    vec3 col = mix(uMistColor, uInkColor, revM);
    float alpha = uOpacity * uReveal * vTipFade * mix(0.20, 1.0, revM);
    if (alpha < 0.025) {
      discard;
    }

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// Flowing FBM Cloud-Sea Mist Ribbon Shader ("流云烟岚")
const CLOUD_MIST_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CLOUD_MIST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uCloudColor;
  uniform vec3 uShadowColor;
  uniform float uTime;
  uniform float uRevealX;
  uniform float uSpeed;
  uniform float uSeed;
  uniform float uOpacity;

  varying vec2 vUv;
  varying vec3 vWorldPos;

  ${GLSL_FBM_LIB}

  void main() {
    // Soft feathered envelope on both U and V so zero rectangular card edges ever appear
    float edgeU = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
    float edgeV = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
    float envelope = pow(edgeU, 1.35) * pow(edgeV, 1.85);

    vec2 q = vec2(vUv.x * 4.4 - uTime * uSpeed + uSeed, vUv.y * 2.4 + uSeed * 0.37);
    float n1 = fbm(q);
    float n2 = fbm(q * 2.1 + vec2(n1 * 1.3, -uTime * uSpeed * 0.4));
    float cloud = smoothstep(0.28, 0.78, n1 * 0.58 + n2 * 0.42);

    // Mist parts lightly behind the boat while remaining denser ahead
    float ahead = smoothstep(uRevealX - 0.35, uRevealX + 0.45, vWorldPos.x);
    float density = mix(0.58, 1.05, ahead);

    vec3 col = mix(uShadowColor, uCloudColor, smoothstep(0.25, 0.85, n2));
    float alpha = cloud * envelope * uOpacity * density;

    if (alpha < 0.015) {
      discard;
    }

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// Cascading Cliff Waterfall Shader ("一线飞瀑")
const WATERFALL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATERFALL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uBrightColor;
  uniform vec3 uInkColor;
  uniform vec3 uMistColor;
  uniform float uTime;
  uniform float uRevealX;
  uniform float uOpacity;

  varying vec2 vUv;
  varying vec3 vWorldPos;

  ${GLSL_FBM_LIB}

  void main() {
    float edgeX = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
    float edgeY = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.82, vUv.y);

    // Cascading vertical silk water threads
    float flow1 = fbm(vec2(vUv.x * 11.0, vUv.y * 4.5 + uTime * 1.45));
    float flow2 = fbm(vec2(vUv.x * 22.0 + 3.1, vUv.y * 7.5 + uTime * 2.1));
    float streak = smoothstep(0.32, 0.78, flow1 * 0.62 + flow2 * 0.38);

    // Crisp ink edge threads framing the white silk torrent
    float borderInk = smoothstep(0.10, 0.24, abs(vUv.x - 0.5) * 2.0) * (1.0 - smoothstep(0.74, 0.96, abs(vUv.x - 0.5) * 2.0));
    vec3 col = mix(uInkColor, uBrightColor, smoothstep(0.28, 0.82, streak));
    col = mix(col, uInkColor, borderInk * 0.32);

    // Mist bloom near base plunge pool
    float bottomFoam = 1.0 - smoothstep(0.0, 0.28, vUv.y);
    col = mix(col, uBrightColor, bottomFoam * 0.45);

    float revMask = 1.0 - smoothstep(uRevealX - 0.18, uRevealX + 0.22, vWorldPos.x);
    col = mix(uMistColor, col, revMask);

    float alpha = (0.35 + 0.65 * streak) * pow(edgeX, 0.75) * edgeY * uOpacity * mix(0.22, 1.0, revMask);
    if (alpha < 0.02) {
      discard;
    }

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// Tapered Brush-Stroke Ribbon / Wake Shader
const WAKE_VERTEX_SHADER = /* glsl */ `
  attribute float aAlpha;
  varying float vAlpha;

  void main() {
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WAKE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;

  void main() {
    float a = vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

// ============================================================================
// MATERIAL FACTORIES
// ============================================================================

function createShanShuiMaterial(pal: MonochromePalette, layerFade: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLitColor: { value: new THREE.Color(pal.paperLit) },
      uMidLightColor: { value: new THREE.Color(pal.midLight) },
      uMidShadowColor: { value: new THREE.Color(pal.midShadow) },
      uDeepShadowColor: { value: new THREE.Color(pal.deepShadow) },
      uMistVeilColor: { value: new THREE.Color(pal.mistVeil) },
      uMistTintColor: { value: new THREE.Color(pal.mistTint) },
      uInkColor: { value: new THREE.Color(pal.ink) },
      uLightDir: { value: new THREE.Vector3(0.45, 0.78, 0.44).normalize() },
      uRevealX: { value: -1.55 },
      uTime: { value: 0 },
      uLayerFade: { value: layerFade },
      uMistEdgeWidth: { value: 0.44 },
    },
    vertexShader: SHANSHUI_VERTEX_SHADER,
    fragmentShader: SHANSHUI_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

function createShanShuiOutlineMaterial(
  pal: MonochromePalette,
  thickness: number,
  layerFade: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInkColor: { value: new THREE.Color(pal.ink) },
      uMistOutlineColor: { value: new THREE.Color(pal.midShadow) },
      uThickness: { value: thickness },
      uOrganicAmp: { value: 0.28 },
      uRevealX: { value: -1.55 },
      uTime: { value: 0 },
      uLayerFade: { value: layerFade },
      uMistEdgeWidth: { value: 0.44 },
      uOpacity: { value: 0.88 },
    },
    vertexShader: SHANSHUI_OUTLINE_VERTEX_SHADER,
    fragmentShader: SHANSHUI_OUTLINE_FRAGMENT_SHADER,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: true,
  });
}

function createBrushOutlineMaterial(
  inkHex: number,
  thickness: number,
  organicAmp = 0.24,
  useRevealX = false,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInkColor: { value: new THREE.Color(inkHex) },
      uThickness: { value: thickness },
      uOrganicAmp: { value: organicAmp },
      uReveal: { value: 1 },
      uRevealX: { value: 2 },
      uUseRevealX: { value: useRevealX ? 1 : 0 },
      uOpacity: { value: 0.92 },
    },
    vertexShader: OUTLINE_VERTEX_SHADER,
    fragmentShader: OUTLINE_FRAGMENT_SHADER,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: true,
  });
}

function createCelInkMaterial(opts: {
  lit: number;
  mid: number;
  shadow: number;
  mist: number;
  hatch: number;
  useRevealX?: boolean;
  pineStyle?: boolean;
  hatchScale?: number;
  hatchIntensity?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLitColor: { value: new THREE.Color(opts.lit) },
      uMidColor: { value: new THREE.Color(opts.mid) },
      uShadowColor: { value: new THREE.Color(opts.shadow) },
      uMistColor: { value: new THREE.Color(opts.mist) },
      uHatchColor: { value: new THREE.Color(opts.hatch) },
      uLightDir: { value: new THREE.Vector3(0.45, 0.78, 0.44).normalize() },
      uReveal: { value: 1 },
      uRevealX: { value: 2 },
      uUseRevealX: { value: opts.useRevealX ? 1 : 0 },
      uPineStyle: { value: opts.pineStyle ? 1 : 0 },
      uHatchScale: { value: opts.hatchScale ?? 0.15 },
      uHatchIntensity: { value: opts.hatchIntensity ?? 0.36 },
      uOpacity: { value: 1 },
    },
    vertexShader: CEL_INK_VERTEX_SHADER,
    fragmentShader: CEL_INK_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

function getPineThemeColors(pal: MonochromePalette) {
  const fanLitColor = new THREE.Color(pal.paperLit).lerp(new THREE.Color(pal.pineLit), 0.32);
  return {
    barkLit: pal.pineMid,
    barkMid: pal.pineShadow,
    barkShadow: pal.deepShadow,
    fanLit: fanLitColor,
    fanMid: pal.isDark ? pal.pineMid : pal.pineLit,
    fanShadow: pal.isDark ? pal.deepShadow : pal.pineShadow,
    mist: pal.mistVeil,
    ink: pal.ink,
    needleLineOpacity: pal.isDark ? 0.78 : 0.90,
  };
}

function createPineBarkMaterial(pal: MonochromePalette): THREE.ShaderMaterial {
  const c = getPineThemeColors(pal);
  return new THREE.ShaderMaterial({
    uniforms: {
      uLitColor: { value: new THREE.Color(c.barkLit) },
      uMidColor: { value: new THREE.Color(c.barkMid) },
      uShadowColor: { value: new THREE.Color(c.barkShadow) },
      uMistColor: { value: new THREE.Color(c.mist) },
      uInkColor: { value: new THREE.Color(c.ink) },
      uLightDir: { value: new THREE.Vector3(0.45, 0.78, 0.44).normalize() },
      uReveal: { value: 1 },
      uRevealX: { value: -1.55 },
      uOpacity: { value: 1 },
    },
    vertexShader: PINE_BARK_VERTEX_SHADER,
    fragmentShader: PINE_BARK_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

function createPineFanMaterial(pal: MonochromePalette): THREE.ShaderMaterial {
  const c = getPineThemeColors(pal);
  return new THREE.ShaderMaterial({
    uniforms: {
      uLitColor: { value: c.fanLit.clone() },
      uMidColor: { value: new THREE.Color(c.fanMid) },
      uShadowColor: { value: new THREE.Color(c.fanShadow) },
      uMistColor: { value: new THREE.Color(c.mist) },
      uInkColor: { value: new THREE.Color(c.ink) },
      uLightDir: { value: new THREE.Vector3(0.45, 0.78, 0.44).normalize() },
      uReveal: { value: 1 },
      uRevealX: { value: -1.55 },
      uOpacity: { value: 0.96 },
    },
    vertexShader: PINE_FAN_VERTEX_SHADER,
    fragmentShader: PINE_FAN_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
  });
}

function createPineNeedleLineMaterial(pal: MonochromePalette): THREE.ShaderMaterial {
  const c = getPineThemeColors(pal);
  return new THREE.ShaderMaterial({
    uniforms: {
      uInkColor: { value: new THREE.Color(c.ink) },
      uMistColor: { value: new THREE.Color(c.mist) },
      uReveal: { value: 1 },
      uRevealX: { value: -1.55 },
      uOpacity: { value: c.needleLineOpacity },
    },
    vertexShader: PINE_NEEDLE_LINE_VERTEX_SHADER,
    fragmentShader: PINE_NEEDLE_LINE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
}

// ============================================================================
// PROCEDURAL GEOMETRY BUILDERS
// ============================================================================

interface PeakLobe {
  u0: number;
  h: number;
  wLeft: number;
  wRight: number;
  sharp: number;
  vShift: number;
}

interface MassifSpec {
  id: 'distant' | 'mid' | 'near';
  spanX: number;
  zCenter: number;
  arcZ: number;
  halfDepth: number;
  seed: number;
  fbmAmp: number;
  fbmFreq: number;
  layerFade: number;
  outlineWidth: number;
  peaks: PeakLobe[];
  summitPlateau?: { u: number; v: number; radius: number };
  waterfallChute?: { u: number; width: number };
}

interface MassifResult {
  geometry: THREE.BufferGeometry;
  ridgeCurves: THREE.Vector3[][];
  samplePoint: (u: number, v: number) => THREE.Vector3;
  maxY: number;
}

/**
 * Builds a high-resolution (64x38) smooth Song-Dynasty Shan Shui ridge massif
 * sculpted by asymmetric peak lobes + multi-octave ridged FBM + concave saddles.
 */
function buildShanShuiMassifGeometry(spec: MassifSpec, baseY: number): MassifResult {
  const nx = 64;
  const nz = 38;

  const evalPosition = (u: number, v: number): THREE.Vector3 => {
    const xBase = (u - 0.5) * spec.spanX;
    const zSpine =
      spec.zCenter +
      Math.sin(u * Math.PI) * spec.arcZ +
      Math.sin(u * Math.PI * 2.2 + spec.seed * 0.3) * 0.055;
    const depthScale = 0.66 + 0.34 * Math.sin(u * Math.PI);
    const z = zSpine + v * spec.halfDepth * depthScale;

    // Asymmetric Song peak lobes blended smoothly
    let peakH = 0;
    let crestOffsetV = 0.07 * Math.sin(u * 7.5 + spec.seed * 0.4);
    for (const pk of spec.peaks) {
      const du = u - pk.u0;
      const w = du < 0 ? pk.wLeft : pk.wRight;
      const lobe = Math.exp(-Math.pow(Math.abs(du) / w, pk.sharp));
      const hVal = pk.h * lobe;
      if (hVal > peakH) {
        // Smooth blend between dominant peak and secondary ridges
        peakH = peakH + (hVal - peakH) * 0.82 + Math.min(peakH, hVal) * 0.18;
      } else {
        peakH += hVal * 0.22;
      }
      crestOffsetV += pk.vShift * lobe;
    }

    const dv = Math.abs(v - crestOffsetV);
    const frontSteep = v < crestOffsetV ? 1.24 : 1.48;
    const crossEnv = Math.pow(Math.max(0, 1 - dv * dv), frontSteep);
    const longEnv = smoothstepJS(0.0, 0.085, u) * smoothstepJS(1.0, 0.915, u);

    // Multi-octave ridged FBM detail attenuated cleanly at water skirt
    const ridgeNoise = ridgedFbm2D(
      xBase * spec.fbmFreq + 4.2,
      z * spec.fbmFreq + 2.7,
      spec.seed,
      4,
    );
    const detail = (ridgeNoise - 0.34) * spec.fbmAmp * Math.pow(crossEnv, 0.72);

    let h = (peakH * crossEnv + detail) * longEnv;

    // Optional carved gorge chute for cascading waterfall
    if (spec.waterfallChute && v < 0.05) {
      const chDist = Math.abs(u - spec.waterfallChute.u) / spec.waterfallChute.width;
      if (chDist < 1.8) {
        const carve = Math.exp(-chDist * chDist * 1.4) * smoothstepJS(0.05, -0.35, v) * smoothstepJS(-0.98, -0.55, v);
        h *= 1 - carve * 0.36;
      }
    }

    // Optional flattened crag plateau on eastern hero summit for the pavilion
    if (spec.summitPlateau) {
      const duP = (u - spec.summitPlateau.u) * spec.spanX;
      const dvP = (v - spec.summitPlateau.v) * spec.halfDepth;
      const distP = Math.hypot(duP, dvP);
      if (distP < spec.summitPlateau.radius * 2.1) {
        const flatW = 1 - smoothstepJS(spec.summitPlateau.radius * 0.45, spec.summitPlateau.radius * 2.1, distP);
        // Sample target peak height cleanly at plateau center
        const targetH = spec.peaks[spec.peaks.length - 1].h * 0.94;
        h = h * (1 - flatW * 0.85) + targetH * (flatW * 0.85);
      }
    }

    const y = baseY - 0.02 + Math.max(0, h);
    return new THREE.Vector3(xBase, y, z);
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

  // Extract sweeping calligraphic crest spine curve (highest point along each x slice)
  const mainSpine: THREE.Vector3[] = [];
  for (let ix = 3; ix <= nx - 3; ix++) {
    let bestPt = grid[ix][0];
    for (let iz = 1; iz <= nz; iz++) {
      if (grid[ix][iz].y > bestPt.y) bestPt = grid[ix][iz];
    }
    if (bestPt.y > baseY + 0.08) {
      mainSpine.push(bestPt.clone().add(new THREE.Vector3(0, 0.005, 0.005)));
    }
  }

  // Extract 2 subtle front-shoulder spur lines for Song mountain rib structure
  const spurLeft: THREE.Vector3[] = [];
  const spurRight: THREE.Vector3[] = [];
  for (let iz = Math.floor(nz * 0.14); iz <= Math.floor(nz * 0.5); iz++) {
    const ixL = Math.floor(nx * 0.25 + (iz - nz * 0.5) * 0.35);
    if (ixL >= 2 && ixL <= nx - 2) {
      const pt = grid[ixL][iz];
      if (pt.y > baseY + 0.06) spurLeft.push(pt.clone().add(new THREE.Vector3(0, 0.004, 0.005)));
    }
    const ixR = Math.floor(nx * 0.72 - (iz - nz * 0.5) * 0.28);
    if (ixR >= 2 && ixR <= nx - 2) {
      const pt = grid[ixR][iz];
      if (pt.y > baseY + 0.06) spurRight.push(pt.clone().add(new THREE.Vector3(0, 0.004, 0.005)));
    }
  }

  const ridgeCurves = [mainSpine, spurLeft, spurRight].filter(arr => arr.length >= 4);

  return {
    geometry: geo,
    ridgeCurves,
    samplePoint: evalPosition,
    maxY,
  };
}

/**
 * Smoothly lofted 40-segment traditional Jiangnan Wupeng sampan hull (~25% larger & sleeker).
 */
function buildSmoothWupengHullGeometry(): {
  hullGeo: THREE.BufferGeometry;
  gunwaleCurveLeft: THREE.Vector3[];
  gunwaleCurveRight: THREE.Vector3[];
  ribCurves: THREE.Vector3[][];
} {
  const stations = [
    { z: -0.32, halfW: 0.014, bottomY: 0.032, gunwaleY: 0.076 },
    { z: -0.22, halfW: 0.066, bottomY: 0.002, gunwaleY: 0.058 },
    { z: -0.10, halfW: 0.102, bottomY: -0.018, gunwaleY: 0.052 },
    { z: 0.02, halfW: 0.112, bottomY: -0.022, gunwaleY: 0.050 },
    { z: 0.15, halfW: 0.094, bottomY: -0.015, gunwaleY: 0.054 },
    { z: 0.26, halfW: 0.052, bottomY: 0.006, gunwaleY: 0.068 },
    { z: 0.36, halfW: 0.009, bottomY: 0.038, gunwaleY: 0.098 },
  ];

  const halfWCurve = new THREE.CatmullRomCurve3(
    stations.map(s => new THREE.Vector3(s.z, s.halfW, 0)),
  );
  const bottomYCurve = new THREE.CatmullRomCurve3(
    stations.map(s => new THREE.Vector3(s.z, s.bottomY, 0)),
  );
  const gunwaleYCurve = new THREE.CatmullRomCurve3(
    stations.map(s => new THREE.Vector3(s.z, s.gunwaleY, 0)),
  );

  const segs = 40;
  // Cross-section profile points per station (7 points from port gunwale -> keel -> starboard gunwale)
  const profileU = [-1.0, -0.78, -0.44, 0.0, 0.44, 0.78, 1.0];
  const rows: THREE.Vector3[][] = [];
  const gunwaleCurveLeft: THREE.Vector3[] = [];
  const gunwaleCurveRight: THREE.Vector3[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const hwPt = halfWCurve.getPoint(t);
    const botPt = bottomYCurve.getPoint(t);
    const gunPt = gunwaleYCurve.getPoint(t);

    const z = hwPt.x;
    const hw = Math.max(0.007, hwPt.y);
    const by = botPt.y;
    const gy = gunPt.y;

    const row: THREE.Vector3[] = [];
    for (const u of profileU) {
      const absU = Math.abs(u);
      const x = u * hw;
      // Smooth curved chine hull cross-section
      const y = by + (gy - by) * Math.pow(absU, 1.85);
      row.push(new THREE.Vector3(x, y, z));
    }
    rows.push(row);
    gunwaleCurveLeft.push(row[0].clone().add(new THREE.Vector3(-0.001, 0.002, 0)));
    gunwaleCurveRight.push(row[row.length - 1].clone().add(new THREE.Vector3(0.001, 0.002, 0)));
  }

  const positions: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  for (let i = 0; i < segs; i++) {
    const r0 = rows[i];
    const r1 = rows[i + 1];
    // Outer hull shell
    for (let j = 0; j < profileU.length - 1; j++) {
      pushTri(r0[j], r0[j + 1], r1[j + 1]);
      pushTri(r0[j], r1[j + 1], r1[j]);
    }
    // Recessed interior deck plank
    const d0L = new THREE.Vector3(r0[1].x * 0.92, r0[1].y + 0.005, r0[1].z);
    const d0R = new THREE.Vector3(r0[5].x * 0.92, r0[5].y + 0.005, r0[5].z);
    const d1L = new THREE.Vector3(r1[1].x * 0.92, r1[1].y + 0.005, r1[1].z);
    const d1R = new THREE.Vector3(r1[5].x * 0.92, r1[5].y + 0.005, r1[5].z);
    pushTri(d0L, d1L, d1R);
    pushTri(d0L, d1R, d0R);
  }

  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  hullGeo.computeVertexNormals();
  prepareInkGeometry(hullGeo);

  // Curved interior hull rib lines
  const ribCurves: THREE.Vector3[][] = [];
  for (const frac of [0.24, 0.38, 0.52, 0.66, 0.78]) {
    const idx = Math.round(frac * segs);
    const r = rows[idx];
    ribCurves.push([
      r[0].clone(),
      r[1].clone().add(new THREE.Vector3(0, 0.004, 0)),
      r[3].clone().add(new THREE.Vector3(0, 0.012, 0)),
      r[5].clone().add(new THREE.Vector3(0, 0.004, 0)),
      r[6].clone(),
    ]);
  }

  return { hullGeo, gunwaleCurveLeft, gunwaleCurveRight, ribCurves };
}

/**
 * Builds high-segment arched Wupeng bamboo canopy with longitudinal camber.
 */
function buildSmoothWupengCanopyGeometry(): THREE.BufferGeometry {
  const segU = 22;
  const segV = 12;
  const length = 0.255;
  const radiusX = 0.092;
  const radiusY = 0.112;
  const positions: number[] = [];

  const grid: THREE.Vector3[][] = [];
  for (let v = 0; v <= segV; v++) {
    const vf = v / segV;
    const z = -length * 0.5 + vf * length;
    const crown = Math.sin(vf * Math.PI) * 0.009;
    const taper = 0.96 + 0.04 * Math.sin(vf * Math.PI);
    const row: THREE.Vector3[] = [];
    for (let u = 0; u <= segU; u++) {
      const theta = Math.PI * (u / segU);
      const x = -Math.cos(theta) * radiusX * taper;
      const y = 0.045 + Math.sin(theta) * (radiusY + crown);
      row.push(new THREE.Vector3(x, y, z));
    }
    grid.push(row);
  }

  for (let v = 0; v < segV; v++) {
    for (let u = 0; u < segU; u++) {
      const a = grid[v][u];
      const b = grid[v][u + 1];
      const c = grid[v + 1][u + 1];
      const d = grid[v + 1][u];
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      positions.push(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return prepareInkGeometry(geo);
}

/**
 * Builds an octagonal concave-profiled Chinese flying-eave roof ("重檐飞檐翘角").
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
    const t = r / rings; // 0 = apex, 1 = flying eave edge
    const rad = Math.max(0.003, outerRadius * t);
    // Concave downward sweep then graceful upturned flare at the outer corners
    const droopY = height * (1 - Math.pow(t, 0.72));
    const flareY = upturn * Math.pow(Math.max(0, t - 0.52) / 0.48, 2.0);
    const row: THREE.Vector3[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + Math.PI / sides;
      // Corner hip ridges flare slightly farther outward & upward than mid-eave edges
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
      pts.push(grid[r][s].clone().add(new THREE.Vector3(0, 0.0025, 0)));
    }
    ridgeCurves.push(pts);
  }
  // Eave perimeter ink rim curve
  const rimPts = [...grid[rings], grid[rings][0]].map(p => p.clone());
  ridgeCurves.push(rimPts);

  return { geometry: geo, ridgeCurves };
}

/**
 * Merges an array of indexed BufferGeometries sharing the given attribute list,
 * disposing the temporary input geometries after copying.
 */
function mergeIndexedGeometries(
  geos: THREE.BufferGeometry[],
  attrNames: string[],
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : 0;
  }

  const merged = new THREE.BufferGeometry();
  for (const name of attrNames) {
    const itemSize = geos[0].attributes[name].itemSize;
    const arr = new Float32Array(totalVerts * itemSize);
    let offset = 0;
    for (const g of geos) {
      const src = g.attributes[name] as THREE.BufferAttribute;
      arr.set(src.array as Float32Array, offset);
      offset += src.count * itemSize;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(arr, itemSize));
  }

  const indices = new Uint32Array(totalIndices);
  let vertBase = 0;
  let idxOffset = 0;
  for (const g of geos) {
    const idxAttr = g.index!;
    for (let i = 0; i < idxAttr.count; i++) {
      indices[idxOffset + i] = idxAttr.getX(i) + vertBase;
    }
    idxOffset += idxAttr.count;
    vertBase += g.attributes.position.count;
    g.dispose();
  }
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Builds a variable-radius tapered organic tube along a CatmullRomCurve3
 * with gnarled bark knots and guaranteed outward normals for BackSide outlines.
 */
function buildTaperedTubeGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegments: number,
  radialSegments: number,
  rStart: number,
  rEnd: number,
  knotSeed: number,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const stride = radialSegments + 1;
  const vertCount = (tubularSegments + 1) * stride;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  let p0Center: THREE.Vector3 | null = null;
  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    const pt = curve.getPointAt(t);
    if (i === 0) p0Center = pt.clone();
    const N = frames.normals[i];
    const B = frames.binormals[i];

    const baseR = rStart + (rEnd - rStart) * Math.pow(t, 0.78);
    const knotWave = 1 + 0.11 * Math.sin(t * Math.PI * 5.0 + knotSeed) * (1 - t * 0.45);
    const r = Math.max(0.0007, baseR * knotWave);

    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const theta = u * Math.PI * 2;
      const cos = -Math.cos(theta);
      const sin = Math.sin(theta);

      const idx = i * stride + j;
      positions[idx * 3] = pt.x + r * (cos * N.x + sin * B.x);
      positions[idx * 3 + 1] = pt.y + r * (cos * N.y + sin * B.y);
      positions[idx * 3 + 2] = pt.z + r * (cos * N.z + sin * B.z);
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = t;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Verify outward normal orientation so BackSide brush outlines never invert
  const nAttr = geo.attributes.normal as THREE.BufferAttribute;
  if (p0Center) {
    const dx = positions[0] - p0Center.x;
    const dy = positions[1] - p0Center.y;
    const dz = positions[2] - p0Center.z;
    const dot = dx * nAttr.getX(0) + dy * nAttr.getY(0) + dz * nAttr.getZ(0);
    if (dot < 0) {
      const flipped: number[] = [];
      for (let i = 0; i < indices.length; i += 3) {
        flipped.push(indices[i], indices[i + 2], indices[i + 1]);
      }
      geo.setIndex(flipped);
      geo.computeVertexNormals();
    }
  }

  return prepareInkGeometry(geo);
}

/**
 * Builds an irregular scalloped crescent pine-needle fan mesh in 3D space.
 */
function buildPineFanLayerGeometry(
  center: THREE.Vector3,
  radius: number,
  yaw: number,
  pitchX: number,
  rollZ: number,
  fanHalfAngle: number,
  seed: number,
): THREE.BufferGeometry {
  const angSteps = 20;
  const radSteps = 6;
  const stride = radSteps + 1;
  const vertCount = (angSteps + 1) * stride;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const seeds = new Float32Array(vertCount);
  const euler = new THREE.Euler(pitchX, yaw, rollZ, 'YXZ');
  const tmp = new THREE.Vector3();

  for (let ia = 0; ia <= angSteps; ia++) {
    const u = ia / angSteps;
    const uSigned = u * 2 - 1;
    const phi = uSigned * fanHalfAngle;
    const scallop =
      1.0 +
      0.14 * Math.sin(u * Math.PI * 3.0 + seed * 1.9) +
      0.08 * Math.cos(u * Math.PI * 7.0 + seed * 3.7);
    const flankTaper = 0.78 + 0.22 * Math.sin(u * Math.PI);

    for (let ir = 0; ir <= radSteps; ir++) {
      const v = ir / radSteps;
      const r = (0.04 + 0.96 * v) * radius * scallop * flankTaper;

      tmp.set(
        Math.sin(phi) * r,
        Math.cos(phi) * r * 0.70 + Math.sin(v * Math.PI) * radius * 0.13,
        Math.sin(v * Math.PI * 0.85) * radius * 0.24 - Math.abs(Math.sin(phi)) * radius * 0.14,
      );
      tmp.applyEuler(euler).add(center);

      const idx = ia * stride + ir;
      positions[idx * 3] = tmp.x;
      positions[idx * 3 + 1] = tmp.y;
      positions[idx * 3 + 2] = tmp.z;
      uvs[idx * 2] = uSigned;
      uvs[idx * 2 + 1] = v;
      seeds[idx] = seed;
    }
  }

  const indices: number[] = [];
  for (let ia = 0; ia < angSteps; ia++) {
    for (let ir = 0; ir < radSteps; ir++) {
      const a = ia * stride + ir;
      const b = (ia + 1) * stride + ir;
      const c = (ia + 1) * stride + (ir + 1);
      const d = ia * stride + (ir + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aFanSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Appends 18-26 delicate upward-radiating 3D calligraphic pine-needle strokes
 * for a bough tip node into LineSegments buffers.
 */
function appendPineNeedleTuftLines(
  positions: number[],
  tipFades: number[],
  center: THREE.Vector3,
  radius: number,
  yaw: number,
  pitchX: number,
  needleCount: number,
  seed: number,
): void {
  const euler = new THREE.Euler(pitchX, yaw, 0, 'YXZ');
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();

  for (let k = 0; k < needleCount; k++) {
    const r1 = hash2(k, seed, 11.3);
    const r2 = hash2(k, seed, 27.9);
    const r3 = hash2(k, seed, 43.1);

    const frac = (k + 0.5) / needleCount;
    const phi = (frac - 0.5) * 3.04 + (r1 - 0.5) * 0.14;
    const len = radius * (0.86 + 0.36 * r2);
    const zSplay = (r3 - 0.5) * radius * 0.46;

    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    p0.set(sinP * radius * 0.06, cosP * radius * 0.05, zSplay * 0.10)
      .applyEuler(euler)
      .add(center);
    p1.set(sinP * len * 0.54, cosP * len * 0.50 + radius * 0.04, zSplay * 0.56)
      .applyEuler(euler)
      .add(center);
    p2.set(sinP * len, cosP * len * 0.78 + radius * 0.07, zSplay)
      .applyEuler(euler)
      .add(center);

    positions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    tipFades.push(0.88, 1.0);

    positions.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    tipFades.push(1.0, 0.42);
  }
}

// ============================================================================
// MAIN SCENE ENTRY
// ============================================================================

export function createCraneStepsScene(
  container: HTMLElement,
  initialCompleted: number,
  initialTotal: number,
  onFallback: () => void,
): CraneStepsHandle {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    onFallback();
    return {
      setProgress: () => {},
      hop: () => {},
      setPaused: () => {},
      setDark: () => {},
      resize: () => {},
      dispose: () => {},
    };
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(29, 1.45, 0.1, 45);
  const baseCamPos = new THREE.Vector3(0.0, 1.88, 5.05);
  const camLookAt = new THREE.Vector3(0.0, 0.36, -0.34);
  camera.position.copy(baseCamPos);
  camera.lookAt(camLookAt);

  const world = new THREE.Group();
  world.position.set(0, -0.26, 0.06);
  scene.add(world);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  let darkMode = isDarkTheme();
  let palette = getMonochromePalette(darkMode);
  const WATER_Y = 0.04;

  // Shared monochrome ink line materials
  const primaryInkLineMat = new THREE.LineBasicMaterial({
    color: palette.ink,
    transparent: true,
    opacity: 0.90,
  });
  const subtleInkLineMat = new THREE.LineBasicMaterial({
    color: palette.ink,
    transparent: true,
    opacity: palette.waveOpacity,
  });
  const canopyRibMat = new THREE.LineBasicMaterial({
    color: palette.canopyRib,
    transparent: true,
    opacity: 0.88,
  });
  const ridgeLineMat = new THREE.LineBasicMaterial({
    color: palette.ink,
    transparent: true,
    opacity: 0.44,
  });
  const mistRidgeLineMat = new THREE.LineBasicMaterial({
    color: palette.midShadow,
    transparent: true,
    opacity: 0.24,
  });
  materials.push(primaryInkLineMat, subtleInkLineMat, canopyRibMat, ridgeLineMat, mistRidgeLineMat);

  const addCreaseEdges = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    thresholdDeg: number,
    lineMat: THREE.LineBasicMaterial,
  ) => {
    const edgeGeo = new THREE.EdgesGeometry(geo, thresholdDeg);
    geometries.push(edgeGeo);
    const segs = new THREE.LineSegments(edgeGeo, lineMat);
    segs.renderOrder = 2;
    parent.add(segs);
    return segs;
  };

  // --------------------------------------------------------------------------
  // 1. Floating Monochrome Ink-Wash Pools & Invisible Water Raycast Plane
  // --------------------------------------------------------------------------
  const washTex = getInkWashPoolTexture();
  const mainWashGeo = new THREE.PlaneGeometry(3.85, 2.05);
  const mainWashMat = new THREE.MeshBasicMaterial({
    map: washTex,
    color: palette.mistTint,
    transparent: true,
    opacity: palette.washOpacity,
    depthWrite: false,
  });
  const skiffWashGeo = new THREE.PlaneGeometry(1.35, 0.72);
  const skiffWashMat = new THREE.MeshBasicMaterial({
    map: washTex,
    color: palette.mistTint,
    transparent: true,
    opacity: palette.washOpacity * 1.15,
    depthWrite: false,
  });
  geometries.push(mainWashGeo, skiffWashGeo);
  materials.push(mainWashMat, skiffWashMat);

  const mainWashMesh = new THREE.Mesh(mainWashGeo, mainWashMat);
  mainWashMesh.rotation.x = -Math.PI / 2;
  mainWashMesh.position.set(0.0, WATER_Y - 0.008, -0.28);
  world.add(mainWashMesh);

  const skiffWashMesh = new THREE.Mesh(skiffWashGeo, skiffWashMat);
  skiffWashMesh.rotation.x = -Math.PI / 2;
  skiffWashMesh.position.set(0, WATER_Y - 0.004, 0);
  world.add(skiffWashMesh);

  const waterHitGeo = new THREE.PlaneGeometry(5.6, 3.8);
  waterHitGeo.rotateX(-Math.PI / 2);
  const waterHitMat = new THREE.MeshBasicMaterial({ visible: false });
  geometries.push(waterHitGeo);
  materials.push(waterHitMat);
  const waterHitPlane = new THREE.Mesh(waterHitGeo, waterHitMat);
  waterHitPlane.position.set(0, WATER_Y, -0.15);
  world.add(waterHitPlane);

  // Expressive tapered S-curve calligraphic water current lines
  interface WaveStroke {
    line: THREE.Line;
    baseX: number;
    baseZ: number;
    speed: number;
    phase: number;
  }
  const waveStrokes: WaveStroke[] = [];
  const waveConfigs = [
    { x: -1.16, z: 0.36, len: 0.76, amp: 0.022, speed: 0.62, phase: 0.2 },
    { x: -0.52, z: 0.48, len: 0.96, amp: 0.018, speed: 0.50, phase: 1.4 },
    { x: 0.16, z: 0.40, len: 0.88, amp: 0.020, speed: 0.58, phase: 2.5 },
    { x: 0.86, z: 0.30, len: 0.70, amp: 0.016, speed: 0.72, phase: 3.8 },
    { x: -0.84, z: -0.02, len: 0.66, amp: 0.015, speed: 0.48, phase: 4.4 },
    { x: 0.48, z: -0.06, len: 0.82, amp: 0.017, speed: 0.55, phase: 5.1 },
    { x: -0.14, z: 0.20, len: 0.64, amp: 0.014, speed: 0.64, phase: 0.9 },
    { x: 1.18, z: 0.12, len: 0.56, amp: 0.014, speed: 0.60, phase: 2.1 },
  ];
  for (const cfg of waveConfigs) {
    const pts: THREE.Vector3[] = [];
    const segs = 22;
    for (let i = 0; i <= segs; i++) {
      const s = i / segs;
      const lx = (s - 0.5) * cfg.len;
      const lz = Math.sin(s * Math.PI * 2.1) * cfg.amp;
      pts.push(new THREE.Vector3(lx, 0, lz));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    geometries.push(geo);
    const line = new THREE.Line(geo, subtleInkLineMat);
    line.position.set(cfg.x, WATER_Y + 0.002, cfg.z);
    world.add(line);
    waveStrokes.push({
      line,
      baseX: cfg.x,
      baseZ: cfg.z,
      speed: cfg.speed,
      phase: cfg.phase,
    });
  }

  // --------------------------------------------------------------------------
  // 2. Continuous Multi-Layer Song Shan Shui Panorama ("三远法 · 近浓远淡")
  // --------------------------------------------------------------------------
  const massifSpecs: MassifSpec[] = [
    // Distant Far Peaks (淡墨远山)
    {
      id: 'distant',
      spanX: 3.65,
      zCenter: -1.32,
      arcZ: -0.12,
      halfDepth: 0.48,
      seed: 17,
      fbmAmp: 0.24,
      fbmFreq: 1.55,
      layerFade: 0.44,
      outlineWidth: 0.011,
      peaks: [
        { u0: 0.22, h: 0.92, wLeft: 0.16, wRight: 0.19, sharp: 1.55, vShift: 0.04 },
        { u0: 0.50, h: 1.18, wLeft: 0.18, wRight: 0.20, sharp: 1.65, vShift: -0.05 },
        { u0: 0.78, h: 1.04, wLeft: 0.17, wRight: 0.16, sharp: 1.58, vShift: 0.03 },
      ],
    },
    // Midground Hero Panorama Massif (中景主峰 · 飞瀑 · 登阶 · 亭台)
    {
      id: 'mid',
      spanX: 3.25,
      zCenter: -0.72,
      arcZ: -0.08,
      halfDepth: 0.42,
      seed: 43,
      fbmAmp: 0.22,
      fbmFreq: 1.95,
      layerFade: 0.90,
      outlineWidth: 0.013,
      peaks: [
        { u0: 0.18, h: 0.68, wLeft: 0.14, wRight: 0.16, sharp: 1.62, vShift: -0.04 },
        { u0: 0.41, h: 0.80, wLeft: 0.15, wRight: 0.14, sharp: 1.72, vShift: 0.05 },
        { u0: 0.62, h: 0.62, wLeft: 0.11, wRight: 0.13, sharp: 1.50, vShift: -0.06 },
        { u0: 0.81, h: 1.08, wLeft: 0.16, wRight: 0.14, sharp: 1.78, vShift: 0.02 },
      ],
      summitPlateau: { u: 0.81, v: 0.02, radius: 0.11 },
      waterfallChute: { u: 0.59, width: 0.045 },
    },
    // Near Foreground Framing Spurs (近景山麓 · 焦墨迎客松)
    {
      id: 'near',
      spanX: 2.95,
      zCenter: -0.28,
      arcZ: 0.04,
      halfDepth: 0.28,
      seed: 89,
      fbmAmp: 0.16,
      fbmFreq: 2.45,
      layerFade: 1.0,
      outlineWidth: 0.012,
      peaks: [
        { u0: 0.16, h: 0.48, wLeft: 0.12, wRight: 0.14, sharp: 1.65, vShift: -0.04 },
        { u0: 0.65, h: 0.42, wLeft: 0.13, wRight: 0.14, sharp: 1.55, vShift: 0.03 },
      ],
    },
  ];

  const mountainGroup = new THREE.Group();
  world.add(mountainGroup);

  const massifMaterials: {
    surf: THREE.ShaderMaterial;
    outline: THREE.ShaderMaterial;
    layerFade: number;
  }[] = [];

  const massifResults: Record<MassifSpec['id'], MassifResult> = {} as Record<MassifSpec['id'], MassifResult>;

  for (const spec of massifSpecs) {
    const res = buildShanShuiMassifGeometry(spec, WATER_Y);
    massifResults[spec.id] = res;
    geometries.push(res.geometry);

    const surfMat = createShanShuiMaterial(palette, spec.layerFade);
    const outMat = createShanShuiOutlineMaterial(palette, spec.outlineWidth, spec.layerFade);
    materials.push(surfMat, outMat);
    massifMaterials.push({ surf: surfMat, outline: outMat, layerFade: spec.layerFade });

    const mesh = new THREE.Mesh(res.geometry, surfMat);
    const outMesh = new THREE.Mesh(res.geometry, outMat);
    outMesh.renderOrder = 1;
    mountainGroup.add(mesh, outMesh);

    // Delicate calligraphic spine accent curves (no polygonal wireframes)
    const rMat = spec.layerFade < 0.6 ? mistRidgeLineMat : ridgeLineMat;
    for (const pts of res.ridgeCurves) {
      const rGeo = new THREE.BufferGeometry().setFromPoints(pts);
      geometries.push(rGeo);
      const rLine = new THREE.Line(rGeo, rMat);
      rLine.renderOrder = 2;
      mountainGroup.add(rLine);
    }
  }

  // --------------------------------------------------------------------------
  // 3. Cascading Cliff Waterfall ("一线飞瀑") + Base Mist Plunge Ring
  // --------------------------------------------------------------------------
  const midRes = massifResults.mid;
  const wfTop = midRes.samplePoint(0.59, -0.04);
  const wfMid = midRes.samplePoint(0.59, -0.45);
  const wfBot = midRes.samplePoint(0.59, -0.86);
  wfBot.y = WATER_Y + 0.006;

  const wfCurve = new THREE.CatmullRomCurve3([
    wfTop.clone().add(new THREE.Vector3(0, -0.02, 0.015)),
    wfMid.clone().add(new THREE.Vector3(0, 0.02, 0.025)),
    wfBot.clone().add(new THREE.Vector3(0, 0.01, 0.025)),
  ]);
  const wfFrames = 26;
  const wfWidth = 0.048;
  const wfPos: number[] = [];
  const wfUv: number[] = [];
  const wfIdx: number[] = [];
  for (let i = 0; i <= wfFrames; i++) {
    const t = i / wfFrames;
    const pt = wfCurve.getPoint(t);
    const w = wfWidth * (0.76 + 0.45 * t);
    wfPos.push(pt.x - w, pt.y, pt.z, pt.x + w, pt.y, pt.z);
    wfUv.push(0, 1 - t, 1, 1 - t);
    if (i < wfFrames) {
      const b = i * 2;
      wfIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const waterfallGeo = new THREE.BufferGeometry();
  waterfallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wfPos, 3));
  waterfallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wfUv, 2));
  waterfallGeo.setIndex(wfIdx);
  geometries.push(waterfallGeo);

  const waterfallMat = new THREE.ShaderMaterial({
    uniforms: {
      uBrightColor: { value: new THREE.Color(palette.waterfallBright) },
      uInkColor: { value: new THREE.Color(palette.waterfallInk) },
      uMistColor: { value: new THREE.Color(palette.mistVeil) },
      uTime: { value: 0 },
      uRevealX: { value: -1.55 },
      uOpacity: { value: 0.92 },
    },
    vertexShader: WATERFALL_VERTEX_SHADER,
    fragmentShader: WATERFALL_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  materials.push(waterfallMat);

  const waterfallMesh = new THREE.Mesh(waterfallGeo, waterfallMat);
  waterfallMesh.renderOrder = 3;
  mountainGroup.add(waterfallMesh);

  // --------------------------------------------------------------------------
  // 4. Sculpted Cantilevered Huangshan Yingke Pines ("精雕迎客古松")
  // --------------------------------------------------------------------------
  const pineTrunkMat = createPineBarkMaterial(palette);
  const pineFanMat = createPineFanMaterial(palette);
  const pineNeedleLineMat = createPineNeedleLineMaterial(palette);
  const pineOutlineMat = createBrushOutlineMaterial(palette.ink, 0.0068, 0.24, true);
  materials.push(pineTrunkMat, pineFanMat, pineNeedleLineMat, pineOutlineMat);

  interface PinePlacement {
    anchor: THREE.Vector3;
    leanX: 1 | -1;
    yaw: number;
    scale: number;
    seed: number;
    isHero: boolean;
  }

  interface TuftNode {
    pos: THREE.Vector3;
    radius: number;
    yaw: number;
    pitchX: number;
    needleCount: number;
    seed: number;
  }

  const addHuangshanPine = (spec: PinePlacement) => {
    const pineGroup = new THREE.Group();
    pineGroup.position.copy(spec.anchor).add(new THREE.Vector3(0, -0.014, 0));
    pineGroup.rotation.y = spec.yaw;
    pineGroup.scale.setScalar(spec.scale);

    const { leanX, seed, isHero } = spec;
    const jx = (hash2(seed, 1.7, 3.1) - 0.5) * 0.012;
    const jz = (hash2(seed, 5.3, 8.9) - 0.5) * 0.012;

    // 1. Gnarled sinuous S-curve main trunk tapering cleanly into crown apex
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-leanX * 0.018, 0.036, 0.011 + jz * 0.4),
      new THREE.Vector3(leanX * 0.034 + jx, 0.078, -0.010),
      new THREE.Vector3(leanX * 0.088 + jx, 0.120, 0.013 + jz * 0.5),
      new THREE.Vector3(leanX * 0.128 + jx * 0.5, 0.152, 0.004),
      new THREE.Vector3(leanX * 0.150, 0.172, -0.008),
    ]);

    const woodGeos: THREE.BufferGeometry[] = [
      buildTaperedTubeGeometry(trunkCurve, 22, 8, 0.0155, 0.0038, seed),
    ];
    const tufts: TuftNode[] = [
      {
        pos: trunkCurve.getPointAt(1.0),
        radius: isHero ? 0.066 : 0.058,
        yaw: leanX * 0.16,
        pitchX: -0.14,
        needleCount: isHero ? 25 : 22,
        seed: seed + 1.1,
      },
    ];

    const addBoughWithTwigs = (
      tFork: number,
      midOffset: THREE.Vector3,
      tipOffset: THREE.Vector3,
      rStart: number,
      rEnd: number,
      tuftRadius: number,
      tuftYaw: number,
      needleCount: number,
      boughSeed: number,
      twigConfigs: Array<{
        tSub: number;
        midOff: THREE.Vector3;
        tipOff: THREE.Vector3;
        r0: number;
        r1: number;
        rad: number;
        yaw: number;
        needles: number;
      }>,
    ) => {
      const origin = trunkCurve.getPointAt(tFork);
      const midPt = origin.clone().add(midOffset);
      const tipPt = origin.clone().add(tipOffset);
      const boughCurve = new THREE.CatmullRomCurve3([origin, midPt, tipPt]);
      woodGeos.push(buildTaperedTubeGeometry(boughCurve, 14, 7, rStart, rEnd, boughSeed));

      tufts.push({
        pos: tipPt,
        radius: tuftRadius,
        yaw: tuftYaw,
        pitchX: -0.16,
        needleCount,
        seed: boughSeed + 2.3,
      });

      twigConfigs.forEach((tw, idx) => {
        const subOrigin = boughCurve.getPointAt(tw.tSub);
        const subMid = subOrigin.clone().add(tw.midOff);
        const subTip = subOrigin.clone().add(tw.tipOff);
        const twigCurve = new THREE.CatmullRomCurve3([subOrigin, subMid, subTip]);
        woodGeos.push(
          buildTaperedTubeGeometry(twigCurve, 9, 5, tw.r0, tw.r1, boughSeed + (idx + 1) * 3.1),
        );
        tufts.push({
          pos: subTip,
          radius: tw.rad,
          yaw: tw.yaw,
          pitchX: -0.20,
          needleCount: tw.needles,
          seed: boughSeed + (idx + 1) * 4.7,
        });
      });
    };

    // Bough 1: Primary cantilevered horizontal "Welcoming Arm" ("迎客主枝")
    addBoughWithTwigs(
      0.44,
      new THREE.Vector3(leanX * 0.088, -0.008, 0.012),
      new THREE.Vector3(leanX * 0.165, 0.018, 0.024),
      0.0088,
      0.0022,
      isHero ? 0.064 : 0.056,
      leanX * 0.24,
      isHero ? 24 : 21,
      seed + 3.4,
      [
        {
          tSub: 0.54,
          midOff: new THREE.Vector3(leanX * 0.020, 0.022, 0.014),
          tipOff: new THREE.Vector3(leanX * 0.038, 0.038, 0.026),
          r0: 0.0034,
          r1: 0.0010,
          rad: 0.044,
          yaw: leanX * 0.38,
          needles: 20,
        },
        ...(isHero
          ? [
              {
                tSub: 0.74,
                midOff: new THREE.Vector3(leanX * 0.022, 0.014, -0.012),
                tipOff: new THREE.Vector3(leanX * 0.044, 0.028, -0.022),
                r0: 0.0028,
                r1: 0.0009,
                rad: 0.046,
                yaw: -leanX * 0.22,
                needles: 20,
              },
            ]
          : []),
      ],
    );

    // Bough 2: Counter-balance back sweeping bough ("回望枝")
    addBoughWithTwigs(
      0.54,
      new THREE.Vector3(-leanX * 0.058, 0.004, 0.018),
      new THREE.Vector3(-leanX * 0.112, 0.026, 0.026),
      0.0074,
      0.0020,
      isHero ? 0.056 : 0.050,
      -leanX * 0.28,
      isHero ? 22 : 19,
      seed + 6.8,
      [
        {
          tSub: 0.56,
          midOff: new THREE.Vector3(-leanX * 0.016, 0.020, -0.010),
          tipOff: new THREE.Vector3(-leanX * 0.030, 0.036, -0.020),
          r0: 0.0030,
          r1: 0.0009,
          rad: 0.041,
          yaw: -leanX * 0.42,
          needles: 19,
        },
      ],
    );

    // Bough 3: Upper-mid stepped tier bough ("中层叠枝")
    addBoughWithTwigs(
      0.70,
      new THREE.Vector3(leanX * 0.052, 0.006, -0.016),
      new THREE.Vector3(leanX * 0.102, 0.028, -0.030),
      0.0062,
      0.0018,
      isHero ? 0.052 : 0.046,
      leanX * 0.18,
      isHero ? 21 : 19,
      seed + 10.2,
      [
        {
          tSub: 0.58,
          midOff: new THREE.Vector3(leanX * 0.014, 0.018, 0.010),
          tipOff: new THREE.Vector3(leanX * 0.026, 0.032, 0.018),
          r0: 0.0026,
          r1: 0.0009,
          rad: 0.038,
          yaw: leanX * 0.10,
          needles: 18,
        },
      ],
    );

    // Bough 4: Lower cliff-hugging spur ("垂崖侧枝")
    addBoughWithTwigs(
      0.30,
      new THREE.Vector3(leanX * 0.038, -0.010, 0.024),
      new THREE.Vector3(leanX * 0.076, 0.006, 0.042),
      0.0064,
      0.0018,
      0.047,
      leanX * 0.45,
      20,
      seed + 13.5,
      isHero
        ? [
            {
              tSub: 0.60,
              midOff: new THREE.Vector3(-leanX * 0.012, 0.014, 0.012),
              tipOff: new THREE.Vector3(-leanX * 0.024, 0.026, 0.020),
              r0: 0.0025,
              r1: 0.0009,
              rad: 0.036,
              yaw: -leanX * 0.18,
              needles: 18,
            },
          ]
        : [],
    );

    // Bough 5 (hero pines): Crown shoulder counter-bough for 3D silhouette richness
    if (isHero) {
      addBoughWithTwigs(
        0.80,
        new THREE.Vector3(-leanX * 0.032, 0.006, -0.018),
        new THREE.Vector3(-leanX * 0.064, 0.024, -0.034),
        0.0050,
        0.0015,
        0.045,
        -leanX * 0.34,
        20,
        seed + 17.1,
        [],
      );
    }

    const woodGeo = mergeIndexedGeometries(woodGeos, [
      'position',
      'normal',
      'uv',
      'aSmoothNormal',
      'aNormY',
    ]);
    geometries.push(woodGeo);

    const woodMesh = new THREE.Mesh(woodGeo, pineTrunkMat);
    const woodOutline = new THREE.Mesh(woodGeo, pineOutlineMat);
    woodOutline.renderOrder = 1;
    pineGroup.add(woodMesh, woodOutline);

    // 2. Layered scalloped pine-needle fan sprays + overlaid 3D calligraphic LineSegments
    const fanGeos: THREE.BufferGeometry[] = [];
    const linePositions: number[] = [];
    const lineTipFades: number[] = [];

    for (const t of tufts) {
      // Primary wide Song crescent fan
      fanGeos.push(
        buildPineFanLayerGeometry(t.pos, t.radius, t.yaw, t.pitchX, 0.0, 1.48, t.seed),
      );
      // Secondary staggered depth crescent fan so 3D silhouette holds from all orbit angles
      const upperOffset = t.pos.clone().add(new THREE.Vector3(0.003, t.radius * 0.14, -0.007));
      fanGeos.push(
        buildPineFanLayerGeometry(
          upperOffset,
          t.radius * 0.78,
          t.yaw + 0.58,
          t.pitchX - 0.14,
          0.08,
          1.42,
          t.seed + 5.9,
        ),
      );

      appendPineNeedleTuftLines(
        linePositions,
        lineTipFades,
        t.pos,
        t.radius,
        t.yaw,
        t.pitchX,
        t.needleCount,
        t.seed,
      );
    }

    const fanGeo = mergeIndexedGeometries(fanGeos, ['position', 'normal', 'uv', 'aFanSeed']);
    geometries.push(fanGeo);
    const fanMesh = new THREE.Mesh(fanGeo, pineFanMat);
    fanMesh.renderOrder = 2;
    pineGroup.add(fanMesh);

    const needleLineGeo = new THREE.BufferGeometry();
    needleLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    needleLineGeo.setAttribute('aTipFade', new THREE.Float32BufferAttribute(lineTipFades, 1));
    geometries.push(needleLineGeo);

    const needleLines = new THREE.LineSegments(needleLineGeo, pineNeedleLineMat);
    needleLines.renderOrder = 3;
    pineGroup.add(needleLines);

    mountainGroup.add(pineGroup);
  };

  // Anchor 5 sculptural Huangshan pines: 3 foreground/cliff/summit hero + 2 midground ridge
  const nearRes = massifResults.near;
  addHuangshanPine({
    anchor: nearRes.samplePoint(0.16, -0.20),
    leanX: 1,
    yaw: 0.14,
    scale: 1.14,
    seed: 1.3,
    isHero: true,
  });
  addHuangshanPine({
    anchor: nearRes.samplePoint(0.66, -0.18),
    leanX: -1,
    yaw: -0.18,
    scale: 0.98,
    seed: 4.7,
    isHero: true,
  });
  addHuangshanPine({
    anchor: midRes.samplePoint(0.88, -0.05),
    leanX: 1,
    yaw: -0.12,
    scale: 0.95,
    seed: 8.2,
    isHero: true,
  });
  addHuangshanPine({
    anchor: midRes.samplePoint(0.41, -0.20),
    leanX: -1,
    yaw: 0.16,
    scale: 0.92,
    seed: 11.9,
    isHero: false,
  });
  addHuangshanPine({
    anchor: midRes.samplePoint(0.18, -0.15),
    leanX: 1,
    yaw: -0.10,
    scale: 0.85,
    seed: 15.4,
    isHero: false,
  });

  // --------------------------------------------------------------------------
  // 5. Flowing FBM Cloud-Sea Mist Ribbons ("流云烟岚")
  // --------------------------------------------------------------------------
  interface CloudRibbon {
    mesh: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    baseY: number;
    phase: number;
  }
  const cloudRibbons: CloudRibbon[] = [];
  const cloudConfigs = [
    { x: -0.45, y: 0.24, z: -0.48, w: 2.35, h: 0.56, curveZ: 0.14, speed: 0.045, seed: 1.2, op: 0.52 },
    { x: 0.38, y: 0.34, z: -0.98, w: 2.65, h: 0.64, curveZ: -0.16, speed: 0.036, seed: 3.7, op: 0.58 },
    { x: -0.12, y: 0.52, z: -1.12, w: 2.90, h: 0.60, curveZ: 0.12, speed: 0.028, seed: 6.4, op: 0.44 },
    { x: 0.65, y: 0.18, z: -0.46, w: 1.85, h: 0.44, curveZ: 0.10, speed: 0.052, seed: 9.1, op: 0.48 },
  ];

  for (const cc of cloudConfigs) {
    const geo = new THREE.PlaneGeometry(cc.w, cc.h, 28, 6);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const u = lx / (cc.w * 0.5);
      pos.setZ(i, Math.cos(u * Math.PI * 0.5) * cc.curveZ);
    }
    geo.computeVertexNormals();
    geometries.push(geo);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uCloudColor: { value: new THREE.Color(palette.cloudTint) },
        uShadowColor: { value: new THREE.Color(palette.mistTint) },
        uTime: { value: 0 },
        uRevealX: { value: -1.55 },
        uSpeed: { value: cc.speed },
        uSeed: { value: cc.seed },
        uOpacity: { value: cc.op },
      },
      vertexShader: CLOUD_MIST_VERTEX_SHADER,
      fragmentShader: CLOUD_MIST_FRAGMENT_SHADER,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    });
    materials.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cc.x, cc.y, cc.z);
    mesh.rotation.x = -0.22;
    mesh.renderOrder = 4;
    world.add(mesh);
    cloudRibbons.push({ mesh, mat, baseY: cc.y, phase: cc.seed });
  }

  // --------------------------------------------------------------------------
  // 6. Double-Eave Summit Pavilion ("重檐歇山飞檐亭") & Winding Stone Steps
  // --------------------------------------------------------------------------
  const summitAnchor = midRes.samplePoint(0.81, 0.02);
  const summitGroup = new THREE.Group();
  summitGroup.position.set(summitAnchor.x, summitAnchor.y - 0.008, summitAnchor.z);
  summitGroup.visible = false;
  mountainGroup.add(summitGroup);

  const pavMat = createCelInkMaterial({
    lit: palette.pavilionLit,
    mid: palette.pavilionMid,
    shadow: palette.pavilionShadow,
    mist: palette.mistVeil,
    hatch: palette.ink,
    hatchScale: 0.17,
    hatchIntensity: 0.30,
  });
  const pavOutlineMat = createBrushOutlineMaterial(palette.ink, 0.0085, 0.20, false);
  materials.push(pavMat, pavOutlineMat);

  const addPavPiece = (geo: THREE.BufferGeometry, pos: [number, number, number]) => {
    const mesh = new THREE.Mesh(geo, pavMat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    const outline = new THREE.Mesh(geo, pavOutlineMat);
    outline.position.copy(mesh.position);
    outline.renderOrder = 1;
    addCreaseEdges(mesh, geo, 28, primaryInkLineMat);
    summitGroup.add(mesh, outline);
    return mesh;
  };

  // Stone terrace plinth + wrap-around balustrade railing ("围栏")
  const pavBaseGeo = prepareInkGeometry(new THREE.CylinderGeometry(0.088, 0.098, 0.022, 8));
  const pavPillarGeo = prepareInkGeometry(new THREE.CylinderGeometry(0.0046, 0.0052, 0.072, 6));
  const pavUpperBodyGeo = prepareInkGeometry(new THREE.CylinderGeometry(0.044, 0.048, 0.032, 8));
  const pavFinialGeo = prepareInkGeometry(new THREE.OctahedronGeometry(0.012, 0));
  const postGeo = prepareInkGeometry(new THREE.CylinderGeometry(0.0026, 0.0026, 0.022, 5));
  geometries.push(pavBaseGeo, pavPillarGeo, pavUpperBodyGeo, pavFinialGeo, postGeo);

  addPavPiece(pavBaseGeo, [0, 0.011, 0]);
  for (let p = 0; p < 8; p++) {
    const a = (p / 8) * Math.PI * 2 + Math.PI / 8;
    addPavPiece(pavPillarGeo, [Math.cos(a) * 0.058, 0.058, Math.sin(a) * 0.058]);
    // Balustrade corner posts
    addPavPiece(postGeo, [Math.cos(a) * 0.080, 0.033, Math.sin(a) * 0.080]);
  }
  // Balustrade rail line
  const railPts: THREE.Vector3[] = [];
  for (let p = 0; p <= 8; p++) {
    const a = (p / 8) * Math.PI * 2 + Math.PI / 8;
    railPts.push(new THREE.Vector3(Math.cos(a) * 0.080, 0.041, Math.sin(a) * 0.080));
  }
  const railGeo = new THREE.BufferGeometry().setFromPoints(railPts);
  geometries.push(railGeo);
  const railLine = new THREE.Line(railGeo, primaryInkLineMat);
  railLine.renderOrder = 3;
  summitGroup.add(railLine);

  // Lower & Upper Concave Upturned Flying-Eave Roofs
  const lowerRoof = buildCurvedEaveRoofGeometry(0.128, 0.048, 0.026);
  const upperRoof = buildCurvedEaveRoofGeometry(0.088, 0.052, 0.022);
  geometries.push(lowerRoof.geometry, upperRoof.geometry);

  const lowerRoofMesh = addPavPiece(lowerRoof.geometry, [0, 0.088, 0]);
  for (const pts of lowerRoof.ridgeCurves) {
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    geometries.push(g);
    const l = new THREE.Line(g, primaryInkLineMat);
    l.renderOrder = 3;
    lowerRoofMesh.add(l);
  }

  addPavPiece(pavUpperBodyGeo, [0, 0.132, 0]);

  const upperRoofMesh = addPavPiece(upperRoof.geometry, [0, 0.144, 0]);
  for (const pts of upperRoof.ridgeCurves) {
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    geometries.push(g);
    const l = new THREE.Line(g, primaryInkLineMat);
    l.renderOrder = 3;
    upperRoofMesh.add(l);
  }

  addPavPiece(pavFinialGeo, [0, 0.205, 0]);

  // Delicate winding ink stone step path ("青石登阶小径") curving up to summit pavilion
  const stepsGroup = new THREE.Group();
  stepsGroup.visible = false;
  mountainGroup.add(stepsGroup);

  const stepGeo = prepareInkGeometry(new THREE.BoxGeometry(0.036, 0.008, 0.022));
  geometries.push(stepGeo);
  const numSteps = 13;
  for (let i = 0; i < numSteps; i++) {
    const t = i / (numSteps - 1);
    const u = 0.69 + t * 0.105;
    const v = -0.54 + Math.sin(t * Math.PI * 1.4) * 0.10 + t * 0.44;
    const pt = midRes.samplePoint(u, v);
    const stepMesh = new THREE.Mesh(stepGeo, pavMat);
    stepMesh.position.set(pt.x, pt.y + 0.004, pt.z);
    stepMesh.rotation.y = Math.cos(t * Math.PI) * 0.45;
    const stepOut = new THREE.Mesh(stepGeo, pavOutlineMat);
    stepOut.position.copy(stepMesh.position);
    stepOut.rotation.copy(stepMesh.rotation);
    stepOut.renderOrder = 1;
    stepsGroup.add(stepMesh, stepOut);
  }

  // --------------------------------------------------------------------------
  // 7. Sleek Lofted Wupeng Skiff, Boatman, Swaying Monochrome Lantern & Wake
  // --------------------------------------------------------------------------
  const skiffRoot = new THREE.Group();
  const skiffTilt = new THREE.Group();
  skiffRoot.add(skiffTilt);
  world.add(skiffRoot);

  const hullMat = createCelInkMaterial({
    lit: palette.hullLit,
    mid: palette.hullMid,
    shadow: palette.hullShadow,
    mist: palette.mistVeil,
    hatch: palette.ink,
    hatchScale: 0.16,
    hatchIntensity: 0.30,
  });
  const hullOutlineMat = createBrushOutlineMaterial(palette.ink, 0.0115, 0.22, false);

  const canopyMat = createCelInkMaterial({
    lit: palette.canopyLit,
    mid: palette.canopyMid,
    shadow: palette.canopyShadow,
    mist: palette.mistVeil,
    hatch: palette.canopyRib,
    hatchScale: 0.18,
    hatchIntensity: 0.20,
  });
  const canopyOutlineMat = createBrushOutlineMaterial(palette.ink, 0.0105, 0.20, false);

  const hatMat = createCelInkMaterial({
    lit: palette.hatLit,
    mid: palette.hatMid,
    shadow: palette.hatShadow,
    mist: palette.mistVeil,
    hatch: palette.ink,
    hatchScale: 0.18,
    hatchIntensity: 0.26,
  });
  const cloakMat = createCelInkMaterial({
    lit: palette.canopyLit,
    mid: palette.canopyMid,
    shadow: palette.canopyShadow,
    mist: palette.mistVeil,
    hatch: palette.canopyRib,
    hatchScale: 0.18,
    hatchIntensity: 0.25,
  });
  const lanternPaperMat = createCelInkMaterial({
    lit: palette.paperLit,
    mid: palette.midLight,
    shadow: palette.midLight,
    mist: palette.mistVeil,
    hatch: palette.ink,
    hatchIntensity: 0.08,
  });
  materials.push(hullMat, hullOutlineMat, canopyMat, canopyOutlineMat, hatMat, cloakMat, lanternPaperMat);

  const hullData = buildSmoothWupengHullGeometry();
  geometries.push(hullData.hullGeo);
  const hullMesh = new THREE.Mesh(hullData.hullGeo, hullMat);
  const hullOutline = new THREE.Mesh(hullData.hullGeo, hullOutlineMat);
  hullOutline.renderOrder = 1;
  skiffTilt.add(hullMesh, hullOutline);

  // Clean gunwale & interior hull rib lines (no wireframe polygon clutter)
  for (const curvePts of [hullData.gunwaleCurveLeft, hullData.gunwaleCurveRight, ...hullData.ribCurves]) {
    const g = new THREE.BufferGeometry().setFromPoints(curvePts);
    geometries.push(g);
    const l = new THREE.Line(g, primaryInkLineMat);
    l.renderOrder = 3;
    skiffTilt.add(l);
  }

  // Smooth arched Wupeng canopy ("乌篷") + 5 curved rib lines + rolled front curtain
  const canopyGeo = buildSmoothWupengCanopyGeometry();
  geometries.push(canopyGeo);
  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  canopyMesh.position.z = 0.015;
  const canopyOutline = new THREE.Mesh(canopyGeo, canopyOutlineMat);
  canopyOutline.position.z = 0.015;
  canopyOutline.renderOrder = 1;
  skiffTilt.add(canopyMesh, canopyOutline);

  for (const ribZ of [-0.10, -0.05, 0.0, 0.05, 0.10]) {
    const ribPts: THREE.Vector3[] = [];
    for (let u = 0; u <= 18; u++) {
      const theta = (u / 18) * Math.PI;
      ribPts.push(
        new THREE.Vector3(-Math.cos(theta) * 0.094, 0.046 + Math.sin(theta) * 0.119, ribZ),
      );
    }
    const arcGeo = new THREE.BufferGeometry().setFromPoints(ribPts);
    geometries.push(arcGeo);
    const arcLine = new THREE.Line(arcGeo, canopyRibMat);
    arcLine.renderOrder = 3;
    canopyMesh.add(arcLine);
  }

  // Rolled bamboo front curtain ("卷帘")
  const curtainGeo = prepareInkGeometry(new THREE.CylinderGeometry(0.011, 0.011, 0.132, 10));
  curtainGeo.rotateZ(Math.PI / 2);
  geometries.push(curtainGeo);
  const curtainMesh = new THREE.Mesh(curtainGeo, hatMat);
  curtainMesh.position.set(0, 0.132, 0.125);
  const curtainOut = new THREE.Mesh(curtainGeo, hullOutlineMat);
  curtainOut.position.copy(curtainMesh.position);
  curtainOut.renderOrder = 1;
  canopyMesh.add(curtainMesh, curtainOut);

  // Cloaked Hooded Boatman ("斗笠蓑衣舟子") + Curved Bamboo Punting Pole ("竹篙")
  const boatmanGroup = new THREE.Group();
  boatmanGroup.position.set(0.0, 0.048, -0.185);
  skiffTilt.add(boatmanGroup);

  const torsoGeo = prepareInkGeometry(new THREE.ConeGeometry(0.044, 0.095, 14));
  const headGeo = prepareInkGeometry(new THREE.SphereGeometry(0.019, 14, 10));
  const hatGeo = prepareInkGeometry(new THREE.ConeGeometry(0.070, 0.032, 22));
  geometries.push(torsoGeo, headGeo, hatGeo);

  const torsoMesh = new THREE.Mesh(torsoGeo, cloakMat);
  torsoMesh.position.y = 0.046;
  const torsoOutline = new THREE.Mesh(torsoGeo, canopyOutlineMat);
  torsoOutline.position.y = 0.046;
  torsoOutline.renderOrder = 1;

  const headMesh = new THREE.Mesh(headGeo, hatMat);
  headMesh.position.y = 0.098;

  const hatMesh = new THREE.Mesh(hatGeo, hatMat);
  hatMesh.position.y = 0.120;
  const hatOutline = new THREE.Mesh(hatGeo, hullOutlineMat);
  hatOutline.position.y = 0.120;
  hatOutline.renderOrder = 1;

  boatmanGroup.add(torsoMesh, torsoOutline, headMesh, hatMesh, hatOutline);

  // Slender curved bamboo punting pole
  const oarPivot = new THREE.Group();
  oarPivot.position.set(0.045, 0.068, 0.012);
  boatmanGroup.add(oarPivot);

  const poleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.005, 0.115, -0.11),
    new THREE.Vector3(0.048, -0.015, 0.045),
    new THREE.Vector3(0.088, -0.135, 0.195),
  ]);
  const poleGeo = prepareInkGeometry(new THREE.TubeGeometry(poleCurve, 14, 0.004, 6, false));
  geometries.push(poleGeo);
  const poleMesh = new THREE.Mesh(poleGeo, cloakMat);
  poleMesh.renderOrder = 3;
  oarPivot.add(poleMesh);

  // Swaying Monochrome Ink-Drawn Bow Lantern (strictly paper-white & ink outline — ZERO color)
  const lanternPoleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.082, 0.295),
    new THREE.Vector3(0, 0.155, 0.345),
    new THREE.Vector3(0, 0.185, 0.382),
  ]);
  const lanternPoleGeo = prepareInkGeometry(new THREE.TubeGeometry(lanternPoleCurve, 10, 0.0032, 5, false));
  geometries.push(lanternPoleGeo);
  const lanternPoleMesh = new THREE.Mesh(lanternPoleGeo, cloakMat);
  skiffTilt.add(lanternPoleMesh);

  const lanternPivot = new THREE.Group();
  lanternPivot.position.set(0, 0.185, 0.382);
  skiffTilt.add(lanternPivot);

  const lanternCordGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, -0.022, 0),
  ]);
  const lanternBodyGeo = prepareInkGeometry(new THREE.CylinderGeometry(0.017, 0.015, 0.036, 8));
  const lanternCapGeo = prepareInkGeometry(new THREE.CylinderGeometry(0.019, 0.019, 0.006, 8));
  geometries.push(lanternCordGeo, lanternBodyGeo, lanternCapGeo);

  const lanternCord = new THREE.Line(lanternCordGeo, primaryInkLineMat);
  const lanternBody = new THREE.Mesh(lanternBodyGeo, lanternPaperMat);
  lanternBody.position.y = -0.042;
  const lanternBodyOut = new THREE.Mesh(lanternBodyGeo, hullOutlineMat);
  lanternBodyOut.position.copy(lanternBody.position);
  lanternBodyOut.renderOrder = 1;
  addCreaseEdges(lanternBody, lanternBodyGeo, 35, primaryInkLineMat);

  const lanternTopCap = new THREE.Mesh(lanternCapGeo, cloakMat);
  lanternTopCap.position.y = -0.022;
  const lanternBotCap = new THREE.Mesh(lanternCapGeo, cloakMat);
  lanternBotCap.position.y = -0.062;
  lanternPivot.add(lanternCord, lanternBody, lanternBodyOut, lanternTopCap, lanternBotCap);

  // Twin Gracefully Curving Calligraphic V-Wake Ribbons (tapered triangle strips)
  const wakeUniforms = {
    uColor: { value: new THREE.Color(palette.ink) },
    uOpacity: { value: 0.68 },
  };
  const wakeMat = new THREE.ShaderMaterial({
    uniforms: wakeUniforms,
    vertexShader: WAKE_VERTEX_SHADER,
    fragmentShader: WAKE_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  materials.push(wakeMat);

  const wakeSegs = 22;
  const buildWakeRibbon = (side: -1 | 1) => {
    const vertCount = wakeSegs * 2;
    const pos = new Float32Array(vertCount * 3);
    const alpha = new Float32Array(vertCount);
    const indices: number[] = [];
    for (let i = 0; i < wakeSegs; i++) {
      const s = i / (wakeSegs - 1);
      const a = Math.pow(1 - s, 1.4) * Math.sin(Math.min(1, s * 5) * Math.PI * 0.5);
      alpha[i * 2] = a;
      alpha[i * 2 + 1] = a;
      if (i < wakeSegs - 1) {
        const b = i * 2;
        indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    geo.setIndex(indices);
    geometries.push(geo);

    const mesh = new THREE.Mesh(geo, wakeMat);
    mesh.renderOrder = 2;
    skiffRoot.add(mesh);
    return { geo, side };
  };
  const leftWake = buildWakeRibbon(-1);
  const rightWake = buildWakeRibbon(1);

  const updateWakeTrails = (t: number, speedFactor: number) => {
    const spread = 0.095 + speedFactor * 0.065;
    const length = 0.56 + speedFactor * 0.28;
    for (const wk of [leftWake, rightWake]) {
      const attr = wk.geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < wakeSegs; i++) {
        const s = i / (wakeSegs - 1);
        const z = -0.28 - s * length;
        const wave = Math.sin(s * 7.2 - t * 4.8 + wk.side * 0.9) * 0.014 * s;
        const cx = wk.side * (0.036 + Math.pow(s, 0.85) * spread) + wave;
        const halfThick = 0.0055 * Math.sin(Math.min(1, s * 3.5) * Math.PI * 0.5) * (1 - s * 0.72);
        attr.setXYZ(i * 2, cx - halfThick, 0.005, z);
        attr.setXYZ(i * 2 + 1, cx + halfThick, 0.005, z);
      }
      attr.needsUpdate = true;
    }
    wakeUniforms.uOpacity.value = Math.min(0.76, 0.36 + speedFactor * 0.40);
  };

  // S-curve river fairway synced with mist-clearing uRevealX
  const fairwayCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.12, WATER_Y, 0.36),
    new THREE.Vector3(-0.56, WATER_Y, 0.14),
    new THREE.Vector3(0.02, WATER_Y, 0.34),
    new THREE.Vector3(0.58, WATER_Y, 0.10),
    new THREE.Vector3(1.08, WATER_Y, 0.28),
  ]);

  // --------------------------------------------------------------------------
  // 8. Animated Two-Stroke Flying Ink Birds ("水墨飞雁")
  // --------------------------------------------------------------------------
  interface InkBird {
    line: THREE.Line;
    geo: THREE.BufferGeometry;
    baseY: number;
    z: number;
    x: number;
    speed: number;
    scale: number;
    phase: number;
  }
  const birds: InkBird[] = [];
  const birdConfigs = [
    { x: -0.92, y: 1.18, z: -0.98, speed: 0.068, scale: 0.056, phase: 0.2 },
    { x: -0.76, y: 1.25, z: -1.06, speed: 0.064, scale: 0.046, phase: 1.4 },
    { x: -0.62, y: 1.29, z: -1.14, speed: 0.060, scale: 0.038, phase: 2.5 },
    { x: 0.22, y: 1.32, z: -1.18, speed: 0.052, scale: 0.044, phase: 3.6 },
    { x: 0.38, y: 1.38, z: -1.24, speed: 0.050, scale: 0.035, phase: 4.8 },
  ];
  for (const bc of birdConfigs) {
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(7 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geometries.push(geo);
    const line = new THREE.Line(geo, primaryInkLineMat);
    line.position.set(bc.x, bc.y, bc.z);
    world.add(line);
    birds.push({
      line,
      geo,
      baseY: bc.y,
      z: bc.z,
      x: bc.x,
      speed: bc.speed,
      scale: bc.scale,
      phase: bc.phase,
    });
  }

  const updateBirds = (t: number, dt: number) => {
    for (const b of birds) {
      b.x += dt * b.speed;
      if (b.x > 1.56) b.x = -1.56;
      const yBob = b.baseY + Math.sin(t * 0.85 + b.phase) * 0.024;
      b.line.position.set(b.x, yBob, b.z);

      const flap = Math.sin(t * 4.2 + b.phase);
      const wingTipY = (0.24 + flap * 0.40) * b.scale;
      const wingMidY = (0.46 + flap * 0.16) * b.scale;
      const wingInnerY = (0.28 + flap * 0.08) * b.scale;
      const s = b.scale;
      const attr = b.geo.attributes.position as THREE.BufferAttribute;
      attr.setXYZ(0, -s, wingTipY, 0);
      attr.setXYZ(1, -s * 0.56, wingMidY, 0);
      attr.setXYZ(2, -s * 0.24, wingInnerY, 0);
      attr.setXYZ(3, 0, 0, 0);
      attr.setXYZ(4, s * 0.24, wingInnerY, 0);
      attr.setXYZ(5, s * 0.56, wingMidY, 0);
      attr.setXYZ(6, s, wingTipY, 0);
      attr.needsUpdate = true;
    }
  };

  // --------------------------------------------------------------------------
  // 9. Expanding Crisp Concentric Ink Ring Ripples
  // --------------------------------------------------------------------------
  interface InkRippleRing {
    line: THREE.LineLoop;
    material: THREE.LineBasicMaterial;
    age: number;
    delay: number;
    maxAge: number;
    maxScale: number;
  }
  const rippleRings: InkRippleRing[] = [];
  const rippleUnitPts: THREE.Vector3[] = [];
  const rippleSegs = 44;
  for (let i = 0; i < rippleSegs; i++) {
    const a = (i / rippleSegs) * Math.PI * 2;
    rippleUnitPts.push(new THREE.Vector3(Math.cos(a) * 0.055, 0, Math.sin(a) * 0.055));
  }
  const sharedRippleGeo = new THREE.BufferGeometry().setFromPoints(rippleUnitPts);
  geometries.push(sharedRippleGeo);

  const spawnConcentricRipples = (pos: THREE.Vector3, count = 3, maxScale = 4.2) => {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.LineBasicMaterial({
        color: palette.ink,
        transparent: true,
        opacity: 0,
      });
      const line = new THREE.LineLoop(sharedRippleGeo, mat);
      line.position.set(pos.x, WATER_Y + 0.004, pos.z);
      line.visible = false;
      world.add(line);
      rippleRings.push({
        line,
        material: mat,
        age: 0,
        delay: i * 0.16,
        maxAge: 1.3 + i * 0.15,
        maxScale: maxScale - i * 0.36,
      });
    }
  };

  // --------------------------------------------------------------------------
  // Theme Synchronization (Light <-> Dark Monochrome)
  // --------------------------------------------------------------------------
  const applyTheme = () => {
    palette = getMonochromePalette(darkMode);

    primaryInkLineMat.color.setHex(palette.ink);
    subtleInkLineMat.color.setHex(palette.ink);
    subtleInkLineMat.opacity = palette.waveOpacity;
    canopyRibMat.color.setHex(palette.canopyRib);
    ridgeLineMat.color.setHex(palette.ink);
    mistRidgeLineMat.color.setHex(palette.midShadow);

    mainWashMat.color.setHex(palette.mistTint);
    mainWashMat.opacity = palette.washOpacity;
    skiffWashMat.color.setHex(palette.mistTint);
    skiffWashMat.opacity = palette.washOpacity * 1.15;

    wakeUniforms.uColor.value.setHex(palette.ink);

    for (const mm of massifMaterials) {
      mm.surf.uniforms.uLitColor.value.setHex(palette.paperLit);
      mm.surf.uniforms.uMidLightColor.value.setHex(palette.midLight);
      mm.surf.uniforms.uMidShadowColor.value.setHex(palette.midShadow);
      mm.surf.uniforms.uDeepShadowColor.value.setHex(palette.deepShadow);
      mm.surf.uniforms.uMistVeilColor.value.setHex(palette.mistVeil);
      mm.surf.uniforms.uMistTintColor.value.setHex(palette.mistTint);
      mm.surf.uniforms.uInkColor.value.setHex(palette.ink);

      mm.outline.uniforms.uInkColor.value.setHex(palette.ink);
      mm.outline.uniforms.uMistOutlineColor.value.setHex(palette.midShadow);
    }

    waterfallMat.uniforms.uBrightColor.value.setHex(palette.waterfallBright);
    waterfallMat.uniforms.uInkColor.value.setHex(palette.waterfallInk);
    waterfallMat.uniforms.uMistColor.value.setHex(palette.mistVeil);

    for (const cr of cloudRibbons) {
      cr.mat.uniforms.uCloudColor.value.setHex(palette.cloudTint);
      cr.mat.uniforms.uShadowColor.value.setHex(palette.mistTint);
    }

    const setCelUniforms = (
      mat: THREE.ShaderMaterial,
      lit: number,
      mid: number,
      shadow: number,
      hatch: number,
    ) => {
      mat.uniforms.uLitColor.value.setHex(lit);
      mat.uniforms.uMidColor.value.setHex(mid);
      mat.uniforms.uShadowColor.value.setHex(shadow);
      mat.uniforms.uMistColor.value.setHex(palette.mistVeil);
      mat.uniforms.uHatchColor.value.setHex(hatch);
    };

    setCelUniforms(hullMat, palette.hullLit, palette.hullMid, palette.hullShadow, palette.ink);
    hullOutlineMat.uniforms.uInkColor.value.setHex(palette.ink);

    setCelUniforms(canopyMat, palette.canopyLit, palette.canopyMid, palette.canopyShadow, palette.canopyRib);
    canopyOutlineMat.uniforms.uInkColor.value.setHex(palette.ink);

    setCelUniforms(hatMat, palette.hatLit, palette.hatMid, palette.hatShadow, palette.ink);
    setCelUniforms(cloakMat, palette.canopyLit, palette.canopyMid, palette.canopyShadow, palette.canopyRib);
    setCelUniforms(lanternPaperMat, palette.paperLit, palette.midLight, palette.midLight, palette.ink);

    const pineColors = getPineThemeColors(palette);
    pineTrunkMat.uniforms.uLitColor.value.setHex(pineColors.barkLit);
    pineTrunkMat.uniforms.uMidColor.value.setHex(pineColors.barkMid);
    pineTrunkMat.uniforms.uShadowColor.value.setHex(pineColors.barkShadow);
    pineTrunkMat.uniforms.uMistColor.value.setHex(pineColors.mist);
    pineTrunkMat.uniforms.uInkColor.value.setHex(pineColors.ink);

    pineFanMat.uniforms.uLitColor.value.copy(pineColors.fanLit);
    pineFanMat.uniforms.uMidColor.value.setHex(pineColors.fanMid);
    pineFanMat.uniforms.uShadowColor.value.setHex(pineColors.fanShadow);
    pineFanMat.uniforms.uMistColor.value.setHex(pineColors.mist);
    pineFanMat.uniforms.uInkColor.value.setHex(pineColors.ink);

    pineNeedleLineMat.uniforms.uInkColor.value.setHex(pineColors.ink);
    pineNeedleLineMat.uniforms.uMistColor.value.setHex(pineColors.mist);
    pineNeedleLineMat.uniforms.uOpacity.value = pineColors.needleLineOpacity;

    pineOutlineMat.uniforms.uInkColor.value.setHex(palette.ink);

    setCelUniforms(pavMat, palette.pavilionLit, palette.pavilionMid, palette.pavilionShadow, palette.ink);
    pavOutlineMat.uniforms.uInkColor.value.setHex(palette.ink);

    for (const r of rippleRings) {
      r.material.color.setHex(palette.ink);
    }
  };

  const themeObserver = new MutationObserver(() => {
    darkMode = isDarkTheme();
    applyTheme();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  // --------------------------------------------------------------------------
  // Fairway Locomotion & Mist-Clearing Reveal State
  // --------------------------------------------------------------------------
  const computeScaledStep = (completed: number, total: number, steps: number) => {
    const rawTotal = Math.max(0, Math.round(total));
    if (rawTotal <= 0) return 0;
    const clampedCompleted = Math.max(0, Math.min(rawTotal, Math.round(completed) || 0));
    if (clampedCompleted >= rawTotal) return steps;
    return Math.min(steps - 1e-4, (clampedCompleted / rawTotal) * steps);
  };

  let stepCount = 8;
  let completedStep = computeScaledStep(initialCompleted, initialTotal, stepCount);

  const uForStep = (step: number, total: number) => 0.04 + (step / Math.max(1, total)) * 0.92;
  const revealXForStep = (step: number, total: number) => {
    const frac = step / Math.max(1, total);
    if (frac <= 0) return -1.58;
    if (frac >= 1) return 1.82;
    return -1.25 + frac * 2.85;
  };

  let boatU = uForStep(completedStep, stepCount);
  let targetBoatU = boatU;
  let revealX = revealXForStep(completedStep, stepCount);
  let targetRevealX = revealX;
  let summitReveal = completedStep >= stepCount ? 1 : 0;
  let currentBoatYaw = 0;
  let skiffSwayImpulse = 0;
  let wakeCooldown = 0;

  const updateRevealUniforms = (rx: number, timeSec: number) => {
    for (const mm of massifMaterials) {
      mm.surf.uniforms.uRevealX.value = rx;
      mm.surf.uniforms.uTime.value = timeSec;
      mm.outline.uniforms.uRevealX.value = rx;
      mm.outline.uniforms.uTime.value = timeSec;
    }
    waterfallMat.uniforms.uRevealX.value = rx;
    waterfallMat.uniforms.uTime.value = timeSec;
    pineTrunkMat.uniforms.uRevealX.value = rx;
    pineFanMat.uniforms.uRevealX.value = rx;
    pineNeedleLineMat.uniforms.uRevealX.value = rx;
    pineOutlineMat.uniforms.uRevealX.value = rx;
    for (const cr of cloudRibbons) {
      cr.mat.uniforms.uRevealX.value = rx;
      cr.mat.uniforms.uTime.value = timeSec;
    }
  };

  const syncProgress = (completed: number, total: number, animateLeap: boolean) => {
    stepCount = 8;
    const clamped = computeScaledStep(completed, total, stepCount);
    const prevCompleted = completedStep;
    const changed = Math.abs(clamped - prevCompleted) > 1e-4;
    completedStep = clamped;
    targetBoatU = uForStep(clamped, stepCount);
    targetRevealX = revealXForStep(clamped, stepCount);

    if (!animateLeap) {
      boatU = targetBoatU;
      revealX = targetRevealX;
      summitReveal = completedStep >= stepCount ? 1 : 0;
      updateRevealUniforms(revealX, 0);

      const showSummit = summitReveal > 0.02;
      summitGroup.visible = showSummit;
      stepsGroup.visible = showSummit;
      pavMat.uniforms.uReveal.value = summitReveal;
      pavOutlineMat.uniforms.uReveal.value = summitReveal;

      const pt = fairwayCurve.getPointAt(Math.max(0.01, Math.min(0.99, boatU)));
      const tan = fairwayCurve.getTangentAt(Math.max(0.01, Math.min(0.99, boatU)));
      currentBoatYaw = Math.atan2(tan.x, tan.z);
      skiffRoot.position.copy(pt);
      skiffRoot.rotation.y = currentBoatYaw;
      skiffWashMesh.position.set(pt.x, WATER_Y - 0.004, pt.z);
    } else if (changed) {
      skiffSwayImpulse = Math.max(skiffSwayImpulse, 0.52);
      spawnConcentricRipples(skiffRoot.position, 2, 3.6);
    }
  };

  const triggerHop = () => {
    const pt = fairwayCurve.getPointAt(Math.max(0.01, Math.min(0.99, boatU)));
    skiffSwayImpulse = 0.85;
    spawnConcentricRipples(pt, 3, 4.4);
  };

  syncProgress(initialCompleted, initialTotal, false);
  applyTheme();

  // --------------------------------------------------------------------------
  // Smooth 360° Pointer Drag-Orbit + Idle Camera Breathing + Water Ripples
  // --------------------------------------------------------------------------
  const heroYaw = -0.10;
  const heroPitch = 0.03;
  let yaw = heroYaw;
  let pitch = heroPitch;
  let yawVel = 0;
  let pitchVel = 0;
  let dragging = false;
  let dragDistance = 0;
  let lastPointer = { x: 0, y: 0 };

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  const handleCanvasTap = (clientX: number, clientY: number) => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      triggerHop();
      return;
    }
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);

    const hits = raycaster.intersectObject(waterHitPlane, false);
    if (hits.length > 0) {
      const localHit = world.worldToLocal(hits[0].point.clone());
      localHit.y = WATER_Y;
      spawnConcentricRipples(localHit, 3, 4.5);
      skiffSwayImpulse = Math.max(skiffSwayImpulse, 0.56);
    } else {
      triggerHop();
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    dragDistance = 0;
    yawVel = 0;
    pitchVel = 0;
    lastPointer = { x: e.clientX, y: e.clientY };
    renderer.domElement.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastPointer.x;
    const dy = e.clientY - lastPointer.y;
    dragDistance += Math.hypot(dx, dy);
    lastPointer = { x: e.clientX, y: e.clientY };
    const dyaw = dx * 0.0082;
    const dpitch = dy * 0.0052;
    yaw += dyaw; // Full unconstrained 360-degree orbit
    pitch = Math.max(-0.18, Math.min(0.48, pitch + dpitch));
    yawVel = dyaw * 0.72;
    pitchVel = dpitch * 0.65;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    renderer.domElement.releasePointerCapture?.(e.pointerId);
    if (dragDistance < 6) {
      handleCanvasTap(e.clientX, e.clientY);
    }
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointercancel', onPointerUp);

  // --------------------------------------------------------------------------
  // Resize & Animation Loop
  // --------------------------------------------------------------------------
  let raf = 0;
  let frameCount = 0;
  let lastTime = performance.now();
  let disposed = false;
  let paused = false;
  let lastW = 0;
  let lastH = 0;

  const resize = () => {
    if (disposed) return;
    if (container.clientWidth === 0 || container.clientHeight === 0) return;
    const w = Math.max(160, container.clientWidth);
    const h = Math.max(140, container.clientHeight);
    if (w === lastW && h === lastH) return;
    lastW = w;
    lastH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!paused && frameCount > 0) {
      renderer.render(scene, camera);
    }
  };
  resize();
  const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  resizeObs?.observe(container);

  const tick = (now: number) => {
    if (disposed || paused) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const t = now / 1000;

    if (!dragging) {
      yaw += yawVel;
      pitch = Math.max(-0.18, Math.min(0.48, pitch + pitchVel));
      const damp = Math.exp(-dt * 4.5);
      yawVel *= damp;
      pitchVel *= damp;
    }
    world.rotation.y = yaw + Math.sin(t * 0.36) * 0.025;
    world.rotation.x = pitch + Math.cos(t * 0.31) * 0.010;

    // Subtle idle camera breathing
    camera.position.set(
      baseCamPos.x + Math.sin(t * 0.28) * 0.065,
      baseCamPos.y + Math.cos(t * 0.24) * 0.026,
      baseCamPos.z,
    );
    camera.lookAt(camLookAt);

    // Smooth mist-clearing progress frontier synced with boat advance
    revealX += (targetRevealX - revealX) * Math.min(1, dt * 1.95);
    updateRevealUniforms(revealX, t);

    // Gentle vertical breath on floating FBM cloud-mist ribbons
    for (const cr of cloudRibbons) {
      cr.mesh.position.y = cr.baseY + Math.sin(t * 0.42 + cr.phase) * 0.015;
    }

    // Smooth summit double-eave pavilion + winding stone steps reveal at 100%
    const targetSummit = completedStep >= stepCount ? 1 : 0;
    summitReveal += (targetSummit - summitReveal) * Math.min(1, dt * 2.6);
    if (summitReveal <= 0.015) {
      summitReveal = targetSummit === 0 ? 0 : summitReveal;
      summitGroup.visible = false;
      stepsGroup.visible = false;
    } else {
      const e = 1 - Math.pow(1 - summitReveal, 3);
      summitGroup.visible = true;
      stepsGroup.visible = true;
      summitGroup.scale.setScalar(0.75 + 0.25 * e);
      pavMat.uniforms.uReveal.value = e;
      pavOutlineMat.uniforms.uReveal.value = e;
    }

    // Gentle wave current drift
    for (const ws of waveStrokes) {
      ws.line.position.x = ws.baseX + Math.sin(t * ws.speed + ws.phase) * 0.065;
      ws.line.position.z = ws.baseZ + Math.cos(t * ws.speed * 0.8 + ws.phase) * 0.012;
    }

    // Wupeng skiff S-curve progression, bobbing, swaying lantern, & twin V-wake ribbons
    const prevU = boatU;
    boatU += (targetBoatU - boatU) * Math.min(1, dt * 2.15);
    const moveSpeed = Math.abs(boatU - prevU) / dt;
    const clampedU = Math.max(0.01, Math.min(0.99, boatU));
    const boatPos = fairwayCurve.getPointAt(clampedU);
    const boatTan = fairwayCurve.getTangentAt(clampedU);
    const desiredYaw = Math.atan2(boatTan.x, boatTan.z);

    let yawDiff = desiredYaw - currentBoatYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    currentBoatYaw += yawDiff * Math.min(1, dt * 5.0);

    skiffSwayImpulse = Math.max(0, skiffSwayImpulse - dt * 1.12);
    const heave = Math.sin(t * 2.2) * 0.006 + Math.sin(t * 9.0) * skiffSwayImpulse * 0.014;
    const pitchWave = Math.sin(t * 1.9 + 0.5) * 0.028 + Math.cos(t * 8.2) * skiffSwayImpulse * 0.068;
    const rollWave =
      Math.cos(t * 1.65) * 0.032 -
      Math.max(-0.18, Math.min(0.18, yawDiff * 0.48)) +
      Math.sin(t * 9.4) * skiffSwayImpulse * 0.10;

    skiffRoot.position.set(boatPos.x, WATER_Y + heave, boatPos.z);
    skiffRoot.rotation.y = currentBoatYaw;
    skiffTilt.rotation.x = pitchWave;
    skiffTilt.rotation.z = rollWave;
    skiffWashMesh.position.set(boatPos.x, WATER_Y - 0.004, boatPos.z);

    // Lantern gentle pendulum sway
    lanternPivot.rotation.z = -rollWave * 1.35 + Math.sin(t * 2.6) * 0.07;
    lanternPivot.rotation.x = -pitchWave * 1.2 + Math.cos(t * 2.1) * 0.05;

    // Punting pole rhythmic stroke
    const oarRate = 2.2 + Math.min(3.2, moveSpeed * 7.5);
    oarPivot.rotation.y = Math.sin(t * oarRate) * 0.26;
    oarPivot.rotation.z = -0.16 + Math.cos(t * oarRate) * 0.09;
    oarPivot.rotation.x = 0.24 + Math.sin(t * oarRate * 2) * 0.05;
    boatmanGroup.rotation.x = Math.sin(t * oarRate) * 0.045;

    updateWakeTrails(t, Math.min(1, moveSpeed * 1.45));

    wakeCooldown -= dt;
    if (moveSpeed > 0.05 && wakeCooldown <= 0) {
      const sternPos = boatPos.clone().addScaledVector(boatTan, -0.32);
      spawnConcentricRipples(sternPos, 1, 2.8);
      wakeCooldown = 0.34;
    }

    // Update expanding concentric ink ring ripples
    for (let i = rippleRings.length - 1; i >= 0; i--) {
      const r = rippleRings[i];
      r.age += dt;
      if (r.age < r.delay) continue;
      const activeAge = r.age - r.delay;
      const p = activeAge / r.maxAge;
      if (p >= 1) {
        world.remove(r.line);
        r.material.dispose();
        rippleRings.splice(i, 1);
      } else {
        r.line.visible = true;
        const s = 1 + p * r.maxScale;
        r.line.scale.set(s, 1, s * 0.72);
        r.material.opacity = 0.85 * Math.pow(1 - p, 1.55);
      }
    }

    updateBirds(t, dt);

    frameCount += 1;
    renderer.domElement.dataset.craneFrames = String(frameCount);
    renderer.render(scene, camera);
    if (!disposed && !paused) {
      raf = requestAnimationFrame(tick);
    }
  };
  raf = requestAnimationFrame(tick);

  return {
    setProgress(completed: number, total: number) {
      syncProgress(completed, total, true);
    },
    hop() {
      triggerHop();
    },
    setPaused(next: boolean) {
      if (disposed || next === paused) return;
      paused = next;
      cancelAnimationFrame(raf);
      raf = 0;
      if (paused) {
      } else {
        lastTime = performance.now();
        skiffSwayImpulse = Math.max(skiffSwayImpulse, 0.16);
        raf = requestAnimationFrame(tick);
      }
    },
    setDark(dark: boolean) {
      if (disposed || dark === darkMode) return;
      darkMode = dark;
      applyTheme();
      if (!paused && frameCount > 0) {
        renderer.render(scene, camera);
      }
    },
    resize,
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      resizeObs?.disconnect();
      themeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerUp);

      for (const r of rippleRings) {
        world.remove(r.line);
        r.material.dispose();
      }
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();

      renderer.domElement.remove();
      renderer.dispose();
    },
  };
}
