// Unified WebGL2 Reactive Background Engine for WEB
// Modes: 'grainient' | 'dither' | 'aurora' | 'heatwave' | 'microslats' | 'shapewaves' | 'iridescence' | 'ascii' | 'crt' | 'pixel-blast' | 'letter-glitch' | 'side-rays' | 'custom' | 'off'
// Features:
// - Accurate K-Means 32x32 cover palette extraction (zero CORS cache taint, never caches fallback)
// - Smooth 1.2s Oklab cross-dissolve across all shaders & custom tints
// - 24-point WebGL2 cursor trail ring-buffer + click burst ripples
// - Custom Background Studio: PNG/JPG/WebP/GIF (ImageDecoder) & MP4/WebM (requestVideoFrameCallback)
//   with 9 live WebGL2 filters (clean, dither, ascii, halftone, crt, duotone, liquid, dither-veil, halftone-reveal),
//   blur, dim+vignette, grain, Oklab tint, mouse parallax & delicate 1-3% beat pulse.

(function () {
const VERTEX_SRC = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON_GLSL = `
vec2 hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy) * 2.0 - 1.0;
}

float hash1(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(hash2(i), f);
  float b = dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  return 0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

vec3 labToRgb(vec3 lab) {
  float l = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 encodeSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

vec3 sampleRamp(vec3 ramp[5], float t, float softness) {
  float s = clamp(t, 0.0, 1.0) * 4.0;
  int idx = int(min(floor(s), 3.0));
  float f = s - float(idx);
  float edge = max(softness * 0.5, 0.01);
  float shaped = smoothstep(0.5 - edge, 0.5 + edge, f);
  vec3 a = ramp[0], b = ramp[1];
  if (idx == 1) { a = ramp[1]; b = ramp[2]; }
  else if (idx == 2) { a = ramp[2]; b = ramp[3]; }
  else if (idx == 3) { a = ramp[3]; b = ramp[4]; }
  return mix(a, b, shaped);
}

float bayer4(vec2 pos) {
  int x = int(mod(pos.x, 4.0));
  int y = int(mod(pos.y, 4.0));
  int idx = y * 4 + x;
  const float m[16] = float[16](
     0.0,  8.0,  2.0, 10.0,
    12.0,  4.0, 14.0,  6.0,
     3.0, 11.0,  1.0,  9.0,
    15.0,  7.0, 13.0,  5.0
  );
  return (m[idx] + 0.5) / 16.0;
}
`;

// 1. GRAINIENT — Deep Oklab silk gradient folds + subtle film micro-grain + fluid cursor stir
const GRAINIENT_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uFrame;
uniform vec3 uRamp[5];
uniform vec4 uStir[12];
uniform float uStirW[12];
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

vec2 drift(vec2 p, float t) {
  vec2 w1 = vec2(noise(p * 0.8 + vec2(t * 0.11, t * 0.07)), noise(p * 0.8 + vec2(4.1, 1.7) - vec2(t * 0.08, t * 0.1)));
  vec2 w2 = vec2(noise(p * 1.48 + w1 * 1.75 + vec2(1.3, 7.1) + t * 0.05), noise(p * 1.48 + w1 * 1.75 + vec2(6.4, 2.2) - t * 0.06));
  return (w1 - 0.5) * 1.12 + (w2 - 0.5) * 0.5;
}

float fieldCoord(vec2 p) {
  vec2 dir = normalize(vec2(0.76, 0.65));
  vec2 q = p / 1.24 + vec2(-dir.y, dir.x) * uTime * 0.22;
  return dot(p + drift(q, uTime) * 1.06, dir) / 1.22 + 0.5;
}

void main() {
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0) * (1.0 - uBeat * 0.024);
  for (int i = 0; i < 12; i++) {
    float w = uStirW[i];
    if (w <= 0.0) continue;
    vec2 d = p - uStir[i].xy;
    p -= uStir[i].zw * w * exp(-dot(d, d) / 0.055);
  }
  float raw = fieldCoord(p);
  float bands = 1.28;
  float s = raw * bands;
  float cyc = floor(s);
  s = fract(s);
  if (mod(cyc, 2.0) > 0.5) s = 1.0 - s;
  s = pow(clamp(s, 0.0, 1.0), 1.12);

  vec3 lab = sampleRamp(uRamp, s, 0.94);
  vec2 grad = vec2(fieldCoord(p + vec2(0.005, 0.0)) - raw, fieldCoord(p + vec2(0.0, 0.005)) - raw) / 0.005;
  vec2 slope = grad * sin(3.14159265 * clamp(raw, 0.0, 1.0) * bands) * 2.15;
  vec3 normal = normalize(vec3(-slope, 1.0));
  vec3 light = normalize(vec3(-0.62, 0.78, 1.35));
  float diff = dot(normal, light) - light.z;
  lab = uRamp[0] + (lab - uRamp[0]) * (1.0 + (diff * 0.36 + max(diff, 0.0) * diff * 0.58) * 0.52 + uBeat * 0.06);
  lab.x = clamp((lab.x - 0.44) * 1.16 + 0.42, 0.03, 0.94);
  lab.yz *= 1.14;

  vec3 color = encodeSrgb(labToRgb(lab));
  vec2 pix = gl_FragCoord.xy + uFrame * vec2(17.0, 59.0);
  float fine = (hash1(pix) + hash1(pix + 7.13) - 1.0);
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color += fine * 0.034 * (0.4 + 1.5 * luma * (1.0 - luma));
  float vig = smoothstep(1.22, 0.22, length(vUv - 0.5) * 1.15);
  color *= (0.76 + 0.24 * vig);
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

// 2. DITHER — Original expressive ReactBits ordered 4x4 Bayer dithering over flowing fbm waves + lively mouse ripple
const DITHER_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  float cell = 3.0;
  vec2 pCell = floor(gl_FragCoord.xy / cell);
  vec2 uv = (pCell * cell) / max(uRes, vec2(1.0));
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 2.2;

  float t = uTime * 0.35;
  float w1 = fbm(p + vec2(t * 0.4, -t * 0.25));
  float w2 = fbm(p * 1.4 - vec2(t * 0.3, t * 0.35) + w1 * 1.6);
  float val = clamp(w2 * 1.15 - 0.08 + uBeat * 0.05, 0.0, 1.0);

  // Expressive interactive mouse wave reveal/ripple
  vec2 md = (uv - uMouse) * vec2(aspect, 1.0);
  float d = length(md);
  val = clamp(val + exp(-d * d * 14.0) * 0.35 * (0.65 + 0.35 * sin(d * 24.0 - uTime * 4.5)), 0.0, 1.0);

  // Ordered Bayer quantization into 5 palette stops
  float threshold = bayer4(pCell) - 0.5;
  float levels = 4.0;
  float q = clamp(floor(val * levels + threshold + 0.5) / levels, 0.0, 1.0);

  vec3 col = encodeSrgb(labToRgb(sampleRamp(uRamp, q, 0.06)));
  outColor = vec4(col, 1.0);
}`;

// 3. AURORA — Reference-faithful clean, silky slightly-slanted vertical light curtains from top edge fading into deep black
const AURORA_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  vec2 uv = vUv;
  float t = uTime * 0.24;

  // Smooth horizontal parallax & gentle curtain slant following cursor
  float mx = (uMouse.x - 0.5) * 0.16;
  float my = (uMouse.y - 0.5) * 0.08;
  float slant = 0.13 + (uMouse.x - 0.5) * 0.06;
  float sx = uv.x + (1.0 - uv.y) * slant - mx;

  // Smooth sweeping lower hem (deep black across lower half, rising softly at sides)
  float hemWave =
    0.44
    + 0.075 * sin(sx * 4.4 + t * 0.85)
    + 0.055 * cos(sx * 7.2 - t * 0.62)
    + 0.04 * sin((uv.x - 0.5) * 3.2)
    + my;
  float vFade = smoothstep(hemWave - 0.24, hemWave + 0.34, uv.y);
  // Extra luminance fullness near top edge
  float topGlow = smoothstep(0.28, 0.98, uv.y);

  // Clean wide vertical light columns / pleated silk folds (zero noisy grain!)
  float c1 = 0.5 + 0.5 * sin(sx * 8.5 + t * 0.55);
  float c2 = 0.5 + 0.5 * sin(sx * 14.5 - t * 0.38 + 1.4);
  float c3 = 0.5 + 0.5 * cos(sx * 5.2 + t * 0.42 - 0.7);
  // Crisp-yet-silky vertical pillar steps (matches editorial curtain bands)
  float pillar = mix(0.62, 1.18, smoothstep(0.18, 0.82, c1 * 0.55 + c2 * 0.25 + c3 * 0.2));
  float centerBloom = exp(-pow((sx - 0.52 - sin(t * 0.3) * 0.08) * 2.5, 2.0)) * 0.42;

  // Color progression across columns: deep outer wings -> vivid center peak -> cool right shift
  float palPos = clamp(
    0.16
    + (1.0 - abs(sx - 0.5) * 1.45) * 0.68
    + 0.12 * sin(sx * 6.0 - t * 0.48)
    + centerBloom * 0.45,
    0.12, 0.98
  );
  vec3 curtainLab = sampleRamp(uRamp, palPos, 0.88);
  curtainLab.x = clamp(curtainLab.x * (0.84 + 0.28 * pillar + centerBloom * 0.32 + uBeat * 0.06), 0.06, 0.94);
  curtainLab.yz *= 1.18;

  vec3 curtainCol = encodeSrgb(labToRgb(curtainLab));
  vec3 blackFloor = vec3(0.02, 0.02, 0.028);

  float mask = clamp(vFade * (0.72 + 0.28 * topGlow) * (0.78 + 0.22 * pillar), 0.0, 1.0);
  vec3 col = mix(blackFloor, curtainCol, mask);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

// 4. HEATWAVE — Shimmering atmospheric heat mirage & contour waves reacting to cursor
const HEATWAVE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uFrame;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
  float t = uTime * 0.45;

  vec2 md = (vUv - uMouse) * vec2(aspect, 1.0);
  float mouseHeat = exp(-dot(md, md) * 10.0);

  vec2 shimmer = vec2(
    sin(p.y * 14.0 - t * 2.4 + noise(p * 3.0) * 4.0) * (0.018 + mouseHeat * 0.035),
    cos(p.x * 10.0 - t * 1.8) * 0.014
  );
  vec2 q = p + shimmer;

  float field = fbm(q * 1.9 + vec2(0.0, -t * 0.42));
  float ridge = fbm(q * 3.1 + field * 1.8 + vec2(t * 0.15, -t * 0.55));
  float v = clamp(ridge * 1.1 + mouseHeat * 0.28 + uBeat * 0.05, 0.0, 1.0);

  float contour = smoothstep(0.92, 1.0, abs(sin(v * 18.0 - t))) * 0.14;

  vec3 lab = sampleRamp(uRamp, v, 0.8);
  lab.x = clamp(lab.x + contour, 0.0, 0.96);
  lab.yz *= 1.16;
  vec3 col = encodeSrgb(labToRgb(lab));

  float grain = (hash1(gl_FragCoord.xy + uFrame * 23.0) - 0.5) * 0.026;
  outColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`;

// 5. MICRO SLATS — Precision vertical optical louvers refracting fluid swells + metallic glints
const MICROSLATS_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uFrame;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  float slatWidth = 7.0;
  float slatIndex = floor(gl_FragCoord.x / slatWidth);
  float slatLocal = fract(gl_FragCoord.x / slatWidth);
  float slatX = (slatIndex * slatWidth + slatWidth * 0.5) / max(uRes.x, 1.0);

  float lens = (slatLocal - 0.5) * 2.0;
  float refractedX = slatX + lens * 0.016;
  float t = uTime * 0.42;

  vec2 md = vec2(slatX, vUv.y) - uMouse;
  float splash = exp(-dot(md, md) * 16.0);
  float yWarp = vUv.y + sin(refractedX * 9.0 + t * 1.4) * 0.07 + splash * 0.12 * sin(length(md) * 22.0 - t * 5.0);
  float swell = fbm(vec2(refractedX * 2.8 + t * 0.18, yWarp * 2.4 - t * 0.22));
  float chop = noise(vec2(refractedX * 7.0 - t * 0.4, yWarp * 5.0 + swell * 2.0));
  float val = clamp(swell * 0.72 + chop * 0.34 + splash * 0.22 + uBeat * 0.05, 0.0, 1.0);

  vec3 lab = sampleRamp(uRamp, val, 0.78);
  float bevel = smoothstep(0.0, 0.16, slatLocal) * smoothstep(1.0, 0.84, slatLocal);
  float glint = pow(max(0.0, 1.0 - abs(lens - 0.28)), 5.0) * (0.25 + val * 0.45);
  lab.x = clamp(lab.x * (0.58 + 0.48 * bevel) + glint * 0.35, 0.0, 0.96);
  lab.yz *= 1.15;

  vec3 col = encodeSrgb(labToRgb(lab));
  float dither = (hash1(gl_FragCoord.xy + uFrame * 11.0) - 0.5) * 0.018;
  outColor = vec4(clamp(col + dither, 0.0, 1.0), 1.0);
}`;

// 6. SHAPE WAVES — Geometric shape-grid waves with optional live Artist Name typography mask
const SHAPEWAVES_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform sampler2D uTextMask;
uniform float uShowText;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  float cellSize = 16.0;
  vec2 grid = floor(uRes / cellSize);
  vec2 cell = floor(gl_FragCoord.xy / cellSize);
  vec2 local = fract(gl_FragCoord.xy / cellSize) - 0.5;
  vec2 normUv = (cell + 0.5) / max(grid, vec2(1.0));

  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = (normUv - 0.5) * vec2(aspect, 1.0);
  float t = uTime * 0.5;

  float w = fbm(p * 2.2 + vec2(t * 0.32, -t * 0.22));
  float wave = 0.5 + 0.5 * sin(p.x * 4.5 + p.y * 2.5 - t * 1.4 + w * 4.2);

  vec2 md = (normUv - uMouse) * vec2(aspect, 1.0);
  float d = length(md);
  float ripple = exp(-d * d * 14.0) * (0.55 + 0.45 * cos(d * 26.0 - uTime * 5.0));

  float textHit = uShowText > 0.5 ? texture(uTextMask, vec2(normUv.x, 1.0 - normUv.y)).r : 0.0;

  float energy = clamp(wave * 0.72 + ripple * 0.48 + textHit * 0.65 + uBeat * 0.08, 0.0, 1.0);
  float radius = mix(0.14, 0.45, energy);

  float kind = mod(cell.x + cell.y * 2.0, 3.0);
  float dist;
  if (kind < 0.5) {
    dist = length(local);
  } else if (kind < 1.5) {
    vec2 q = abs(local) - vec2(radius * 0.82);
    dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) + radius;
  } else {
    dist = (abs(local.x) + abs(local.y)) * 0.78;
  }

  float aa = 1.5 / cellSize;
  float shapeMask = 1.0 - smoothstep(radius - aa, radius + aa, dist);

  vec3 bg = encodeSrgb(labToRgb(uRamp[0])) * 0.72;
  vec3 shapeLab = sampleRamp(uRamp, clamp(0.18 + energy * 0.82, 0.0, 1.0), 0.72);
  if (textHit > 0.25) {
    shapeLab.x = clamp(shapeLab.x + 0.22 * textHit, 0.0, 0.97);
  }
  vec3 fg = encodeSrgb(labToRgb(shapeLab));

  vec3 col = mix(bg, fg, shapeMask * (0.65 + 0.35 * energy));
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

// 7. IRIDESCENCE
const IRIDESCENCE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uFrame;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  float mr = min(uRes.x, uRes.y);
  vec2 aspect = uRes / max(mr, 1.0);
  vec2 uv = (vUv * 2.0 - 1.0) * aspect * 0.78 + (uMouse - 0.5) * 0.55;
  float d = -uTime * 0.42;
  float a = 0.0;
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    a += cos(fi - d - a * uv.x * 1.05);
    d += sin(uv.y * fi + a);
  }
  d += uTime * 0.42;
  float t = clamp((0.5 + 0.5 * cos(a * 0.75 + uv.x)) * 0.6 + (0.5 + 0.5 * sin(d * 0.65 + uv.y)) * 0.4 + uBeat * 0.04, 0.0, 1.0);
  vec3 lab = sampleRamp(uRamp, t, 0.78);
  lab.x = clamp(lab.x + pow(0.5 + 0.5 * cos(a + d), 3.0) * 0.16, 0.0, 0.94);
  lab.yz *= 1.16;
  vec3 col = encodeSrgb(labToRgb(lab));
  float grain = (hash1(gl_FragCoord.xy + uFrame * 19.0) - 0.5) * 0.024;
  outColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`;

// 8. GRADIENT ASCII — Reference-faithful ReactBits luminous top-center dome sweeping in a wide arch into pure black below
const ASCII_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uRamp[5];
uniform sampler2D uAtlas;
uniform float uGlyphCount;
uniform vec2 uMouse;
uniform vec4 uTrail[24];
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  // Dense crisp monospace grid
  vec2 cellSize = vec2(10.0, 16.0);
  vec2 grid = floor(uRes / cellSize);
  vec2 cell = floor(gl_FragCoord.xy / cellSize);
  vec2 cellUv = fract(gl_FragCoord.xy / cellSize);
  vec2 normUv = (cell + 0.5) / max(grid, vec2(1.0));
  float aspect = uRes.x / max(uRes.y, 1.0);

  // Smooth sweeping dark arch rising from bottom center (pure black void in lower arch!)
  float nx = (normUv.x - 0.5) * 2.0; // -1..1
  float archEdge = 0.34 - 0.24 * (nx * nx) + 0.025 * sin(nx * 2.5 + uTime * 0.45);
  float aboveArch = smoothstep(archEdge - 0.06, archEdge + 0.56, normUv.y);

  // Radiant dome glowing down from top-center (0.5, 1.02)
  float driftX = sin(uTime * 0.35) * 0.05;
  vec2 dTop = vec2((normUv.x - 0.5 - driftX) * aspect * 0.62, (1.03 - normUv.y) * 1.15);
  float dome = exp(-dot(dTop, dTop) * 1.85);
  float whiteCrown = exp(-dot(vec2((normUv.x - 0.5 - driftX) * aspect * 0.95, (1.0 - normUv.y) * 2.55), vec2((normUv.x - 0.5 - driftX) * aspect * 0.95, (1.0 - normUv.y) * 2.55)) * 2.4);

  // Gentle living shimmer waves across the ASCII field
  float shimmer = noise(vec2(normUv.x * 4.5 + uTime * 0.24, normUv.y * 3.8 - uTime * 0.18));

  // Cursor glow & smooth lingering trail wake
  float trailBoost = 0.0;
  vec2 md0 = (normUv - uMouse) * vec2(aspect, 1.0);
  trailBoost += exp(-dot(md0, md0) * 22.0) * 0.24;
  for (int i = 0; i < 24; i++) {
    float age = uTrail[i].z;
    if (age < 0.0 || age > 1.6) continue;
    float fade = (1.0 - age / 1.6);
    vec2 td = (normUv - uTrail[i].xy) * vec2(aspect, 1.0);
    trailBoost = max(trailBoost, exp(-dot(td, td) * 32.0) * fade * fade * 0.30);
  }

  // Smooth continuous dome backdrop (exact match to ReactBits reference: soft color wash behind crisp glyphs)
  float field = clamp(aboveArch * (0.48 + 0.52 * dome) + dome * 0.24 + (shimmer - 0.5) * 0.09 + trailBoost + uBeat * 0.04, 0.0, 1.0);
  float smoothBack = smoothstep(archEdge - 0.03, archEdge + 0.62, vUv.y);
  float dTopPx = length(vec2((vUv.x - 0.5 - driftX) * aspect * 0.62, (1.03 - vUv.y) * 1.15));
  float backVal = clamp(smoothBack * (0.42 + 0.58 * exp(-dTopPx * dTopPx * 1.75)) + trailBoost * 0.45, 0.0, 1.0);

  vec3 blackVoid = vec3(0.015, 0.015, 0.02);
  vec3 palBack = encodeSrgb(labToRgb(sampleRamp(uRamp, clamp(backVal * 0.95, 0.04, 0.98), 0.85)));
  vec3 bgCol = mix(blackVoid, palBack, smoothstep(0.04, 0.48, backVal));
  // Radiant white bloom at very top center
  float crownPx = exp(-dot(vec2((vUv.x - 0.5 - driftX) * aspect * 0.92, (1.0 - vUv.y) * 2.55), vec2((vUv.x - 0.5 - driftX) * aspect * 0.92, (1.0 - vUv.y) * 2.55)) * 2.5);
  bgCol = mix(bgCol, vec3(0.96, 0.98, 1.0), crownPx * 0.58);

  // Subtle organic cell flicker / sparse gaps so ASCII reads like live typography
  float cellRand = hash1(cell + floor(uTime * 1.4) * 0.01);
  float organicDrop = step(0.14, hash1(cell * 1.37 + vec2(floor(uTime * 0.7), 0.0)));
  float glyphDensity = clamp(field * (0.86 + 0.24 * cellRand) - (1.0 - organicDrop) * 0.16, 0.0, 0.999);
  float gIdx = floor(glyphDensity * uGlyphCount);
  float glyphMask = texture(uAtlas, vec2((gIdx + cellUv.x) / uGlyphCount, 1.0 - cellUv.y)).r;

  // Glyph foreground: brighter palette tint rising cleanly to crisp pure white at top peak
  vec3 glyphLab = sampleRamp(uRamp, clamp(field * 1.05 + 0.08, 0.12, 1.0), 0.75);
  glyphLab.x = clamp(glyphLab.x + 0.18 + whiteCrown * 0.35 + trailBoost * 0.25, 0.0, 0.99);
  vec3 fgCol = mix(encodeSrgb(labToRgb(glyphLab)), vec3(1.0), clamp(whiteCrown * 0.85 + smoothstep(0.78, 0.98, field) * 0.55, 0.0, 1.0));

  float vis = smoothstep(0.05, 0.24, field);
  vec3 outC = mix(bgCol, fgCol, glyphMask * vis * (0.42 + 0.52 * field));
  outColor = vec4(clamp(outC, 0.0, 1.0), 1.0);
}`;

// 9. CRT WARP — Thin crisp scanlines, fine phosphor pitch & subtle chromatic split
const CRT_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

float crtField(vec2 uv, float t) {
  uv = (uv - 0.5) * 1.25 + 0.5;
  float f = 0.65 * sin(0.55 * uv.x + t * 0.3) + 2.2 * sin(1.5 * uv.y + t * 0.32 + 1.2);
  f += 0.85 * sin(7.5 * (uv.y * sin(t * 0.22) + uv.x * cos(t * 0.18)) + t * 0.35);
  float cx = uv.x - 0.5 + 0.3 * sin(t * 0.26);
  float cy = uv.y - 0.5 + 0.3 * cos(t * 0.2);
  f += 0.55 * sin(sqrt(64.0 * cx * cx + 64.0 * cy * cy + 1.0) + t * 0.65);
  f -= 0.95 * sin(sqrt(140.0 * cx * cx + 52.0 * cy * cy + 1.0) + t * 0.52);
  return 0.5 + 0.49 * sin(f * 0.72);
}

void main() {
  vec2 uv = vUv;
  vec2 md = uv - uMouse;
  uv -= md * exp(-dot(md, md) * 18.0) * 0.045;
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 grid = vec2(floor(112.0 * aspect), 112.0);
  vec2 qUv = (floor(uv * grid) + 0.5) / grid;

  float shift = 0.0024 + uBeat * 0.0012;
  float sR = floor(crtField(qUv + vec2(shift, 0.0), uTime) * 9.0) / 8.0;
  float sG = floor(crtField(qUv, uTime) * 9.0) / 8.0;
  float sB = floor(crtField(qUv - vec2(shift, 0.0), uTime) * 9.0) / 8.0;

  vec3 col = vec3(
    encodeSrgb(labToRgb(sampleRamp(uRamp, sR, 0.55))).r,
    encodeSrgb(labToRgb(sampleRamp(uRamp, sG, 0.55))).g,
    encodeSrgb(labToRgb(sampleRamp(uRamp, sB, 0.55))).b
  );
  float scan = 0.89 + 0.11 * sin(gl_FragCoord.y * 1.57);
  float grille = 0.96 + 0.04 * sin(gl_FragCoord.x * 2.1);
  col *= scan * grille;
  float grain = (hash1(gl_FragCoord.xy + uTime * 29.0) - 0.5) * 0.025;
  float vig = smoothstep(1.16, 0.25, length(vUv - 0.5) * 1.12);
  outColor = vec4(clamp((col + grain) * (0.68 + 0.32 * vig), 0.0, 1.0), 1.0);
}`;

// 10. PIXEL BLAST — ReactBits drifting dithered pixel clouds + glowing cursor blast & click ripples
const PIXEL_BLAST_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform vec4 uTrail[24];
uniform vec4 uClick;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  float cell = 5.0;
  vec2 pCell = floor(gl_FragCoord.xy / cell);
  vec2 cellLocal = fract(gl_FragCoord.xy / cell);
  vec2 uv = (pCell * cell + cell * 0.5) / max(uRes, vec2(1.0));
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  float t = uTime * 0.28;
  // Drifting pixel cloud billows
  float n1 = fbm(p * 2.4 + vec2(t * 0.35, -t * 0.22));
  float n2 = fbm(p * 4.2 - vec2(t * 0.26, t * 0.32) + n1 * 1.5);
  float cloud = smoothstep(0.24, 0.86, n1 * 0.52 + n2 * 0.58);

  // Subtle individual pixel twinkle
  float twinkle = 0.5 + 0.5 * sin(hash1(pCell) * 6.283 + uTime * (1.8 + hash1(pCell + 3.1) * 2.2));
  float energy = cloud * (0.78 + 0.22 * twinkle) + uBeat * 0.08;

  // Interactive cursor trail burst + click shockwave ring
  vec2 md0 = (uv - uMouse) * vec2(aspect, 1.0);
  float d0 = length(md0);
  float blast = exp(-d0 * d0 * 16.0) * 0.55;
  for (int i = 0; i < 24; i++) {
    float age = uTrail[i].z;
    if (age < 0.0 || age > 1.35) continue;
    float f = 1.0 - age / 1.35;
    vec2 td = (uv - uTrail[i].xy) * vec2(aspect, 1.0);
    blast = max(blast, exp(-dot(td, td) * 24.0) * f * f * 0.58);
  }
  if (uClick.z >= 0.0 && uClick.z < 1.5) {
    float cAge = uClick.z;
    float cRad = cAge * 0.65;
    float cd = length((uv - uClick.xy) * vec2(aspect, 1.0));
    float ring = exp(-pow((cd - cRad) * 14.0, 2.0)) * (1.0 - cAge / 1.5);
    blast += ring * 0.72;
  }

  float total = clamp(energy + blast, 0.0, 1.0);
  // Crisp Bayer-dithered pixel presence + subtle pixel gap for tactile LED look
  float bayer = bayer4(pCell);
  float lit = step(bayer * 0.82 + 0.08, total);
  float pxPad = step(0.12, cellLocal.x) * step(cellLocal.x, 0.88) * step(0.12, cellLocal.y) * step(cellLocal.y, 0.88);

  vec3 bg = encodeSrgb(labToRgb(uRamp[0])) * 0.62;
  vec3 fgLab = sampleRamp(uRamp, clamp(0.18 + total * 0.82, 0.0, 1.0), 0.35);
  fgLab.x = clamp(fgLab.x + blast * 0.22, 0.0, 0.97);
  vec3 fg = encodeSrgb(labToRgb(fgLab));

  vec3 col = mix(bg, fg, lit * pxPad * (0.45 + 0.55 * total));
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

// 11. LETTER GLITCH — Calm dense monospace alphanumeric field with soft ambient flips & cursor-trail glitch highlight
const LETTER_GLITCH_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uRamp[5];
uniform sampler2D uLetterAtlas;
uniform float uLetterCount;
uniform vec2 uMouse;
uniform vec4 uTrail[24];
uniform vec4 uClick;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  vec2 cellSize = vec2(12.0, 18.0);
  vec2 grid = floor(uRes / cellSize);
  vec2 cell = floor(gl_FragCoord.xy / cellSize);
  vec2 cellUv = fract(gl_FragCoord.xy / cellSize);
  vec2 normUv = (cell + 0.5) / max(grid, vec2(1.0));
  float aspect = uRes.x / max(uRes.y, 1.0);

  // Cursor trail & click glitch energy
  vec2 md0 = (normUv - uMouse) * vec2(aspect, 1.0);
  float glitch = exp(-dot(md0, md0) * 26.0) * 0.85;
  for (int i = 0; i < 24; i++) {
    float age = uTrail[i].z;
    if (age < 0.0 || age > 1.5) continue;
    float f = 1.0 - age / 1.5;
    vec2 td = (normUv - uTrail[i].xy) * vec2(aspect, 1.0);
    glitch = max(glitch, exp(-dot(td, td) * 34.0) * f * f * 0.92);
  }
  if (uClick.z >= 0.0 && uClick.z < 1.3) {
    float cAge = uClick.z;
    float cd = length((normUv - uClick.xy) * vec2(aspect, 1.0));
    float ring = exp(-pow((cd - cAge * 0.72) * 16.0, 2.0)) * (1.0 - cAge / 1.3);
    glitch = max(glitch, ring);
  }

  // Calm slow ambient character swap per cell; accelerates cleanly where cursor glitches it
  float cellSeed = hash1(cell * 1.13 + vec2(7.3, 19.1));
  float tickRate = mix(0.42 + cellSeed * 0.55, 8.5, smoothstep(0.15, 0.75, glitch));
  float epoch = floor(uTime * tickRate + cellSeed * 37.0);
  float gRand = hash1(cell + vec2(epoch * 3.17, epoch * 1.91));
  float gIdx = floor(gRand * uLetterCount);

  float mask = texture(uLetterAtlas, vec2((gIdx + cellUv.x) / uLetterCount, 1.0 - cellUv.y)).r;

  // Ambient soft shimmer & subtle dark vignette so UI stays effortlessly readable
  float ambWave = noise(normUv * vec2(3.0 * aspect, 3.0) + vec2(uTime * 0.14, -uTime * 0.11));
  float palStop = clamp(0.16 + hash1(cell + epoch * 0.1) * 0.44 + ambWave * 0.25 + glitch * 0.35, 0.1, 0.99);
  vec3 fgLab = sampleRamp(uRamp, palStop, 0.55);
  fgLab.x = clamp(fgLab.x * (0.48 + 0.32 * ambWave) + glitch * 0.45 + uBeat * 0.06, 0.06, 0.97);
  fgLab.yz *= (0.95 + glitch * 0.35);

  vec3 bg = encodeSrgb(labToRgb(uRamp[0])) * 0.48;
  vec3 fg = encodeSrgb(labToRgb(fgLab));
  float vig = smoothstep(1.22, 0.18, length(vUv - 0.5) * 1.12);
  float alpha = mask * (0.28 + 0.34 * ambWave + glitch * 0.65) * (0.55 + 0.45 * vig);

  outColor = vec4(clamp(mix(bg, fg, clamp(alpha, 0.0, 1.0)), 0.0, 1.0), 1.0);
}`;

// 12. SIDE RAYS — Soft volumetric god-rays fanning cleanly from the upper side, breathing & angling toward cursor
const SIDE_RAYS_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uFrame;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform float uBeat;
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

void main() {
  float aspect = uRes.x / max(uRes.y, 1.0);
  // Light source anchored just outside upper-right corner, subtly pivoting toward mouse
  vec2 origin = vec2(1.06 + (uMouse.x - 0.5) * 0.08, 1.08 + (uMouse.y - 0.5) * 0.06);
  vec2 rel = (vUv - origin) * vec2(aspect, 1.0);
  float dist = length(rel);

  // Aim rays smoothly toward cursor direction
  vec2 toMouse = normalize((uMouse - origin) * vec2(aspect, 1.0) + vec2(-0.001, -0.001));
  float mouseAng = atan(toMouse.y, toMouse.x);
  float ang = atan(rel.y, rel.x);
  float relAng = ang - mix(-2.42, mouseAng, 0.32);

  float t = uTime * 0.25;
  // Layered soft volumetric shafts
  float r1 = pow(0.5 + 0.5 * sin(relAng * 14.0 + t * 0.9), 2.4);
  float r2 = pow(0.5 + 0.5 * sin(relAng * 23.0 - t * 0.65 + 1.8), 3.0);
  float r3 = pow(0.5 + 0.5 * cos(relAng * 8.5 + t * 0.45 - 0.5), 1.8);
  float beamNoise = noise(vec2(relAng * 6.0 + t * 0.35, dist * 1.4 - t * 0.2));

  // Broad fan cone + smooth inverse-distance atmospheric falloff
  float fan = exp(-relAng * relAng * 3.8);
  float atten = exp(-dist * 1.05);
  float shafts = fan * atten * (0.42 + 0.42 * r1 + 0.24 * r2 + 0.28 * r3) * (0.76 + 0.24 * beamNoise);
  float coreGlow = exp(-dist * dist * 2.6) * 0.52;

  float intensity = clamp(shafts * 1.38 + coreGlow + uBeat * 0.06 * atten, 0.0, 1.0);
  vec3 bg = vec3(0.02, 0.02, 0.028);
  vec3 rayLab = sampleRamp(uRamp, clamp(0.18 + intensity * 0.82, 0.0, 1.0), 0.85);
  rayLab.x = clamp(rayLab.x + coreGlow * 0.24, 0.0, 0.96);
  vec3 rayCol = encodeSrgb(labToRgb(rayLab));

  float dither = (hash1(gl_FragCoord.xy + uFrame * 17.0) - 0.5) * 0.016;
  vec3 col = mix(bg, rayCol, smoothstep(0.03, 0.92, intensity)) + dither;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

// 13. CUSTOM MEDIA STUDIO — 4 rich interactive WebGL2 modes (clean, dither-veil, halftone-reveal, liquid)
// All 4 modes share Ken Burns drift, 3D mouse parallax, 24-pt cursor trail, click ripples, floating palette bokeh & beat pulse!
const CUSTOM_MEDIA_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uFrame;
uniform vec3 uRamp[5];
uniform vec2 uMouse;
uniform vec4 uStir[12];
uniform float uStirW[12];
uniform vec4 uTrail[24];
uniform vec4 uClick;
uniform float uIdleSec;
uniform sampler2D uMediaTex;
uniform float uMediaAspect;
uniform float uHasMedia;
uniform int uFilter;       // 0:clean 1:dither-veil 2:halftone-reveal 3:liquid
uniform float uStrength;   // 0..1
uniform float uBlur;       // 0..1
uniform float uDim;        // 0..1
uniform float uGrain;      // 0..1
uniform float uTint;       // 0..1
uniform float uParallax;   // 0..1
uniform float uBeat;       // 0..1
in vec2 vUv;
out vec4 outColor;
${COMMON_GLSL}

vec2 coverUv(vec2 uv, float mediaAspect, float parallaxAmt, float beatAmt) {
  float viewAspect = uRes.x / max(uRes.y, 1.0);
  // Subtle Ken Burns cinematic breath + mouse parallax headroom + 1-3% beat zoom
  float driftZoom = parallaxAmt > 0.01 ? (0.022 + 0.018 * sin(uTime * 0.16)) : 0.0;
  float zoom = 1.0 + parallaxAmt * 0.055 + driftZoom + beatAmt * 0.024;
  vec2 centered = (uv - 0.5) / zoom;
  if (parallaxAmt > 0.01) {
    vec2 kbPan = vec2(sin(uTime * 0.13) * 0.014, cos(uTime * 0.11) * 0.011);
    centered += (uMouse - 0.5) * (-0.048 * parallaxAmt) + kbPan * parallaxAmt;
  }
  vec2 scale = vec2(1.0);
  if (viewAspect > mediaAspect) {
    scale.y = mediaAspect / max(viewAspect, 0.001);
  } else {
    scale.x = viewAspect / max(mediaAspect, 0.001);
  }
  vec2 outUv = centered * scale + 0.5;
  return vec2(clamp(outUv.x, 0.001, 0.999), clamp(1.0 - outUv.y, 0.001, 0.999));
}

vec3 sampleMediaBlur(vec2 uv, float blurAmt) {
  if (blurAmt <= 0.005) return texture(uMediaTex, uv).rgb;
  vec2 texel = (blurAmt * 14.0) / max(uRes, vec2(1.0));
  vec3 sum = texture(uMediaTex, uv).rgb * 0.22;
  sum += texture(uMediaTex, clamp(uv + vec2( texel.x,  0.0), 0.001, 0.999)).rgb * 0.11;
  sum += texture(uMediaTex, clamp(uv + vec2(-texel.x,  0.0), 0.001, 0.999)).rgb * 0.11;
  sum += texture(uMediaTex, clamp(uv + vec2( 0.0,  texel.y), 0.001, 0.999)).rgb * 0.11;
  sum += texture(uMediaTex, clamp(uv + vec2( 0.0, -texel.y), 0.001, 0.999)).rgb * 0.11;
  sum += texture(uMediaTex, clamp(uv + vec2( texel.x,  texel.y) * 0.72, 0.001, 0.999)).rgb * 0.085;
  sum += texture(uMediaTex, clamp(uv + vec2(-texel.x,  texel.y) * 0.72, 0.001, 0.999)).rgb * 0.085;
  sum += texture(uMediaTex, clamp(uv + vec2( texel.x, -texel.y) * 0.72, 0.001, 0.999)).rgb * 0.085;
  sum += texture(uMediaTex, clamp(uv + vec2(-texel.x, -texel.y) * 0.72, 0.001, 0.999)).rgb * 0.085;
  return sum;
}

float lumaOf(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// Compute lingering trail field from 24-pt cursor trail + click burst + subtle idle wander
float computeRevealTrail(vec2 uv, float aspect) {
  float rev = 0.0;
  float activeHead = 1.0 - smoothstep(1.2, 3.2, uIdleSec);
  if (activeHead > 0.001) {
    vec2 hd = (uv - uMouse) * vec2(aspect, 1.0);
    rev = max(rev, exp(-dot(hd, hd) * 16.0) * 1.18 * activeHead);
  }
  for (int i = 0; i < 24; i++) {
    float age = uTrail[i].z;
    if (age < 0.0 || age > 2.2) continue;
    float fade = 1.0 - age / 2.2;
    float smoothFade = fade * fade * (3.0 - 2.0 * fade);
    float rad = mix(0.11, 0.25, smoothFade);
    vec2 td = (uv - uTrail[i].xy) * vec2(aspect, 1.0);
    float d2 = dot(td, td);
    rev = max(rev, exp(-d2 / max(rad * rad * 0.46, 0.0005)) * smoothFade * 1.14);
  }
  if (uClick.z >= 0.0 && uClick.z < 1.65) {
    float cAge = uClick.z;
    float cFade = 1.0 - cAge / 1.65;
    float cRad = 0.06 + cAge * 0.36;
    float cd = length((uv - uClick.xy) * vec2(aspect, 1.0));
    float ring = exp(-pow((cd - cRad) * 9.0, 2.0)) * cFade * 1.18;
    float fill = exp(-cd * cd * 9.5) * cFade * cFade;
    rev = max(rev, max(ring, fill));
  }
  float idleBlend = smoothstep(3.2, 5.2, uIdleSec);
  if (idleBlend > 0.001) {
    vec2 wander = vec2(0.5 + 0.28 * sin(uTime * 0.34), 0.5 + 0.2 * cos(uTime * 0.27));
    vec2 wd = (uv - wander) * vec2(aspect, 1.0);
    rev = max(rev, exp(-dot(wd, wd) * 13.0) * 0.74 * idleBlend);
  }
  return clamp(rev, 0.0, 1.0);
}

// Delicate floating micro-bokeh / ambient dust specks in Oklab palette hues
vec3 computeAmbientBokeh(vec2 uv, float aspect) {
  vec3 acc = vec3(0.0);
  vec2 p = vec2(uv.x * aspect, uv.y);
  for (int layer = 0; layer < 2; layer++) {
    float fl = float(layer);
    float scale = layer == 0 ? 5.2 : 8.5;
    vec2 drift = vec2(uTime * (0.045 + fl * 0.025) * (layer == 0 ? 1.0 : -0.7), uTime * (0.06 + fl * 0.03));
    vec2 gp = p * scale + drift + (uMouse - 0.5) * (0.18 + fl * 0.14) * uParallax;
    vec2 id = floor(gp);
    vec2 f = fract(gp) - 0.5;
    float rnd = hash1(id + fl * 31.7);
    if (rnd > 0.72) {
      vec2 off = (hash2(id + fl * 17.3)) * 0.28;
      float d = length(f - off);
      float rad = mix(0.045, 0.14, fract(rnd * 13.7)) * (1.0 + uBeat * 0.12);
      float soft = smoothstep(rad, rad * 0.12, d);
      float pulse = 0.45 + 0.55 * sin(uTime * (0.9 + fract(rnd * 7.1) * 1.4) + rnd * 25.0);
      vec3 speckCol = encodeSrgb(labToRgb(sampleRamp(uRamp, mix(0.58, 0.96, fract(rnd * 5.3)), 0.7)));
      acc += speckCol * soft * pulse * (layer == 0 ? 0.16 : 0.11);
    }
  }
  return acc;
}

void main() {
  if (uHasMedia < 0.5) {
    vec3 fb = encodeSrgb(labToRgb(sampleRamp(uRamp, vUv.y * 0.45 + 0.08, 0.85)));
    outColor = vec4(fb * 0.45, 1.0);
    return;
  }

  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 workUv = vUv;
  float clickRippleWave = 0.0;
  vec2 clickDir = vec2(0.0);

  // Subtle click shockwave vector shared across Clean & Liquid
  if (uClick.z >= 0.0 && uClick.z < 1.55) {
    float cAge = uClick.z;
    float cFade = 1.0 - cAge / 1.55;
    vec2 cdVec = (vUv - uClick.xy) * vec2(aspect, 1.0);
    float cd = length(cdVec);
    float ringPos = cAge * 0.46;
    float env = exp(-pow((cd - ringPos) * 11.0, 2.0)) * cFade;
    clickRippleWave = sin((cd - ringPos) * 42.0) * env;
    clickDir = cdVec / max(cd, 0.001);
  }

  float liquidWake = 0.0;
  vec2 liquidDisp = vec2(0.0);

  // Mode 0: Clean — gentle click ripple micro-displacement
  if (uFilter == 0) {
    workUv += clickDir * clickRippleWave * 0.0085 * (0.4 + 0.6 * uStrength);
  }
  // Mode 3: Liquid — sharp calm center, fluid glass refraction + chromatic dispersion along cursor trail & click wave!
  else if (uFilter == 3 && uStrength > 0.01) {
    vec2 p = (workUv - 0.5) * vec2(aspect, 1.0);
    vec2 stirDisp = vec2(0.0);
    for (int i = 0; i < 12; i++) {
      float w = uStirW[i];
      if (w <= 0.0) continue;
      vec2 d = p - uStir[i].xy;
      float e = exp(-dot(d, d) / 0.042);
      stirDisp -= uStir[i].zw * w * e;
      liquidWake = max(liquidWake, w * e);
    }
    // 24-pt lingering water wake along cursor path
    vec2 trailDisp = vec2(0.0);
    for (int i = 0; i < 24; i++) {
      float age = uTrail[i].z;
      if (age < 0.0 || age > 1.75) continue;
      float f = 1.0 - age / 1.75;
      vec2 td = (vUv - uTrail[i].xy) * vec2(aspect, 1.0);
      float d = length(td);
      float env = exp(-d * d * 28.0) * f * f;
      float wave = sin(d * 34.0 - age * 9.0) * env;
      trailDisp += (td / max(d, 0.001)) * wave * 0.012;
      liquidWake = max(liquidWake, env * 0.95);
    }
    // Gentle atmospheric edge breath only near outer perimeter (keeps focal art crisp!)
    float edgeMask = smoothstep(0.32, 0.74, length(vUv - 0.5));
    vec2 edgeBreath = vec2(
      sin(vUv.y * 7.5 + uTime * 0.72),
      cos(vUv.x * 6.5 - uTime * 0.62)
    ) * 0.0042 * edgeMask;

    float clickWake = abs(clickRippleWave);
    liquidWake = clamp(max(liquidWake, clickWake * 1.1), 0.0, 1.0);
    liquidDisp = (stirDisp * 0.42 + trailDisp + clickDir * clickRippleWave * 0.022 + edgeBreath) * uStrength;
    workUv += liquidDisp;
  }

  vec2 mUv = coverUv(workUv, uMediaAspect, uParallax, uBeat);
  vec3 baseCol = sampleMediaBlur(mUv, uBlur);
  vec3 col = baseCol;

  // Mode 0: CLEAN — Living Art (palette flashlight on trail, click sheen, floating micro-bokeh)
  if (uFilter == 0) {
    float liveAmt = 0.25 + 0.75 * uStrength;
    float trailGlow = computeRevealTrail(vUv, aspect);
    vec3 palLight = encodeSrgb(labToRgb(sampleRamp(uRamp, 0.78, 0.75)));
    // Soft cursor spotlight lifts detail & bathes nearby highlights in palette glow
    col += (col * 0.14 + palLight * 0.085) * trailGlow * liveAmt;
    // Soft luminous ring along click ripple
    col += palLight * abs(clickRippleWave) * 0.14 * liveAmt;
    // Floating micro-bokeh / atmospheric dust specks
    col += computeAmbientBokeh(vUv, aspect) * liveAmt;
  }
  // Mode 1: DITHER VEIL — Moving Bayer veil preserving real art readability + glowing burn-through edge!
  else if (uFilter == 1 && uStrength > 0.01) {
    float cell = 3.0;
    vec2 pCell = floor(gl_FragCoord.xy / cell);
    vec2 cellUv = (pCell * cell + cell * 0.5) / max(uRes, vec2(1.0));
    vec2 p = (cellUv - 0.5) * vec2(aspect, 1.0) * 2.15;

    float t = uTime * 0.42;
    float w1 = fbm(p + vec2(t * 0.36, -t * 0.22));
    float w2 = fbm(p * 1.4 - vec2(t * 0.26, t * 0.32) + w1 * 1.45);
    vec3 sc = sampleMediaBlur(coverUv(cellUv, uMediaAspect, uParallax, uBeat), uBlur);
    float imgLum = lumaOf(sc);

    // Art remains clearly recognizable: preserve real image silhouette & vivid hues inside the moving dither veil!
    float thr = (bayer4(pCell) - 0.5) * 0.88;
    float waveBias = (w2 - 0.5) * 0.36 + uBeat * 0.05;
    vec3 rgbDith = clamp(floor((sc + waveBias * 0.42) * 4.0 + thr + 0.5) / 4.0, 0.0, 1.0);
    float palLuma = clamp(imgLum * 0.76 + w2 * 0.30 - 0.04 + uBeat * 0.05, 0.0, 1.0);
    float q = clamp(floor(palLuma * 4.0 + thr + 0.5) / 4.0, 0.0, 1.0);
    vec3 palVeil = encodeSrgb(labToRgb(sampleRamp(uRamp, q, 0.08)));
    vec3 veilCol = mix(rgbDith, palVeil, 0.46);

    // Cell-by-cell cursor burn-through with luminous glowing rim along the transition border!
    float rev = computeRevealTrail(cellUv, aspect);
    float bVal = bayer4(pCell) * 0.68;
    float cellBurn = smoothstep(bVal, bVal + 0.22, rev);
    float burnEdge = smoothstep(0.06, 0.48, rev) * (1.0 - smoothstep(0.48, 0.92, rev));
    vec3 rimCol = encodeSrgb(labToRgb(sampleRamp(uRamp, 0.86, 0.6)));

    float veilMask = clamp(uStrength * (1.0 - cellBurn), 0.0, 1.0);
    col = mix(baseCol, veilCol, veilMask);
    col += rimCol * burnEdge * (0.28 + 0.22 * bayer4(pCell)) * uStrength;
  }
  // Mode 2: HALFTONE REVEAL — Crisp editorial dot matrix breathing with beat, smoothly opening along cursor trail!
  else if (uFilter == 2 && uStrength > 0.01) {
    float pitch = mix(5.2, 8.8, uStrength);
    float ang = 0.5236; // 30 deg classic halftone angle
    mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
    vec2 rotPx = rot * gl_FragCoord.xy;
    vec2 cellCenter = (floor(rotPx / pitch) + 0.5) * pitch;
    vec2 local = (rotPx - cellCenter) / pitch;
    vec2 sampleScreenUv = (transpose(rot) * cellCenter) / max(uRes, vec2(1.0));

    vec3 sc = sampleMediaBlur(coverUv(sampleScreenUv, uMediaAspect, uParallax, uBeat), uBlur);
    float lum = clamp(lumaOf(sc), 0.0, 1.0);
    float rev = computeRevealTrail(sampleScreenUv, aspect);

    // Living halftone dots breathe gently with time & beat
    float breath = 1.0 + 0.055 * sin(uTime * 1.55 + sampleScreenUv.x * 5.0 + sampleScreenUv.y * 4.0) + uBeat * 0.09;
    float dotR = sqrt(clamp(lum * 1.08, 0.0, 1.0)) * 0.60 * breath;
    float dotMask = 1.0 - smoothstep(dotR - 0.09, dotR + 0.09, length(local));

    vec3 darkPaper = encodeSrgb(labToRgb(uRamp[0])) * 0.56;
    vec3 palDot = encodeSrgb(labToRgb(sampleRamp(uRamp, clamp(0.26 + lum * 0.74, 0.0, 1.0), 0.55)));
    vec3 dotCol = mix(palDot, sc * 1.24 + 0.03, 0.58);
    vec3 halftoneCol = mix(darkPaper, dotCol, dotMask);

    float revealBlend = smoothstep(0.08, 0.82, rev);
    float rimGlow = smoothstep(0.06, 0.45, rev) * (1.0 - smoothstep(0.45, 0.88, rev));
    vec3 rimCol = encodeSrgb(labToRgb(sampleRamp(uRamp, 0.84, 0.65)));

    col = mix(baseCol, halftoneCol, uStrength * (1.0 - revealBlend));
    col += rimCol * rimGlow * 0.18 * uStrength;
  }
  // Mode 3: LIQUID — Crisp art + glass chromatic dispersion strictly along cursor wake & click ripple!
  else if (uFilter == 3 && uStrength > 0.01) {
    if (liquidWake > 0.01) {
      vec2 caOff = (length(liquidDisp) > 0.0001 ? normalize(liquidDisp) : vec2(1.0, 0.0)) * (0.0055 * liquidWake * uStrength);
      float r = sampleMediaBlur(clamp(mUv + caOff, 0.001, 0.999), uBlur).r;
      float b = sampleMediaBlur(clamp(mUv - caOff, 0.001, 0.999), uBlur).b;
      col = vec3(r, baseCol.g, b);
      vec3 specCol = encodeSrgb(labToRgb(sampleRamp(uRamp, 0.88, 0.6)));
      col += specCol * liquidWake * 0.12 * uStrength;
    }
    col += computeAmbientBokeh(vUv, aspect) * 0.45 * uStrength;
  }

  // Palette Oklab color tint overlay (clean replacement for Duotone!)
  if (uTint > 0.005) {
    float lum = clamp(lumaOf(col), 0.0, 1.0);
    vec3 palGrade = encodeSrgb(labToRgb(sampleRamp(uRamp, lum, 0.82)));
    col = mix(col, palGrade, uTint * 0.78);
  }

  // Delicate beat luminosity lift (1-3% feel, zero harsh flashing)
  col *= (1.0 + uBeat * 0.036);

  // Dim + soft editorial vignette for crisp UI legibility
  float vig = smoothstep(1.26, 0.24, length(vUv - 0.5) * 1.18);
  float dimFactor = clamp(1.0 - uDim * 0.86, 0.08, 1.0);
  col *= dimFactor * mix(0.68, 1.0, vig);

  // Fine organic film grain
  if (uGrain > 0.005) {
    vec2 pix = gl_FragCoord.xy + uFrame * vec2(17.0, 59.0);
    float fine = hash1(pix) + hash1(pix + 7.13) - 1.0;
    col += fine * (uGrain * 0.072);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function srgbToLinear(v) { return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r / 255), lg = srgbToLinear(g / 255), lb = srgbToLinear(b / 255);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  ];
}
function hexToRgb(hex) {
  const h = String(hex || '#111114').replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [17, 17, 20];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  const f = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${f(r)}${f(g)}${f(b)}`;
}

function buildRampFromColors(hexList) {
  const clean = (Array.isArray(hexList) ? hexList : [])
    .map(c => String(c || '').trim())
    .filter(c => /^#[0-9a-f]{3,6}$/i.test(c));
  if (clean.length < 2) return DEFAULT_PALETTE;
  if (clean.length === 5) return clean;
  const rgbs = clean.map(hexToRgb);
  const out = [];
  for (let i = 0; i < 5; i++) {
    const pos = (i / 4) * (rgbs.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(rgbs.length - 1, lo + 1);
    const f = pos - lo;
    out.push(rgbToHex(
      rgbs[lo][0] + (rgbs[hi][0] - rgbs[lo][0]) * f,
      rgbs[lo][1] + (rgbs[hi][1] - rgbs[lo][1]) * f,
      rgbs[lo][2] + (rgbs[hi][2] - rgbs[lo][2]) * f
    ));
  }
  return out;
}

const DEFAULT_PALETTE = ['#09080c', '#1c1b22', '#44424f', '#9c98ad', '#e6e4f0'];

const WEB_BG_PALETTES = {
  monochrome: { name: 'Monochrome', colors: ['#08080a', '#18181d', '#3e3e48', '#a1a1b0', '#ececf2'] },
  bloodmoon:  { name: 'Blood Moon', colors: ['#0a0507', '#260810', '#7a1224', '#e0283c', '#ff7a7a'] },
  neontokyo:  { name: 'Neon Tokyo', colors: ['#070712', '#171038', '#5b1e8c', '#e6399b', '#4de8ff'] },
  midnight:   { name: 'Midnight Ocean', colors: ['#060910', '#0d1d33', '#194a7a', '#3b9eff', '#9ce0ff'] },
  moss:       { name: 'Moss', colors: ['#070b08', '#112217', '#245236', '#4eb872', '#a8f0b8'] },
  sunset:     { name: 'Sunset', colors: ['#0c0709', '#2b121b', '#87293c', '#eb6b38', '#ffd06b'] }
};

const CUSTOM_FILTER_MAP = {
  clean: 0,
  'dither-veil': 1,
  'halftone-reveal': 2,
  liquid: 3
};

function normalizeCustomFilter(raw) {
  const f = String(raw || 'clean').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(CUSTOM_FILTER_MAP, f)) return f;
  if (f === 'dither') return 'dither-veil';
  if (f === 'halftone' || f === 'manga') return 'halftone-reveal';
  return 'clean';
}

class BackgroundEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.mode = 'grainient';
    this.active = false;
    this.speedMult = 1.0;
    this.showArtistText = true;
    this.artistText = 'WEB';
    this.time = 0.37 * 20;
    this.frame = 0;
    this.mouse = [0.5, 0.5];
    this.targetMouse = [0.5, 0.5];
    this.lastMoveTime = 0 * 0.001 - 10;
    this.stirs = Array.from({ length: 12 }, () => ({ x: 0, y: 0, dx: 0, dy: 0, t: -10 }));
    this.stirIdx = 0;
    this.lastMouse = null;

    // 24-point WebGL2 cursor trail ring-buffer + click burst ripple
    this.trail = Array.from({ length: 24 }, () => ({ u: -2, v: -2, t: -20, s: 0 }));
    this.trailIdx = 0;
    this.lastTrailUv = null;
    this.clickBurst = { u: -2, v: -2, t: -20 };

    // Custom Background Studio state
    this.customCfg = {
      filter: 'clean',
      strength: 0.55,
      blur: 0.08,
      dim: 0.34,
      grain: 0.14,
      tint: 0.18,
      parallax: true,
      beatPulse: false
    };
    this.beatProvider = null;
    this.onMediaError = null;
    this._beatVal = 0;
    this.hasMedia = false;
    this.mediaAspect = 16 / 9;
    this.mediaUrl = '';
    this.mediaKind = '';
    this._mediaLoadSeq = 0;
    this._videoEl = null;
    this._videoVfcId = null;
    this._videoNeedsUpload = false;
    this._animDecoder = null;
    this._animFrameIdx = 0;
    this._animFrameCount = 0;
    this._animNextAt = 0;
    this._animDecoding = false;
    this._animFallbackImg = null;

    const initLabs = DEFAULT_PALETTE.map(h => rgbToOklab(...hexToRgb(h)));
    this.currentRamp = initLabs.map(c => [...c]);
    this.targetRamp = initLabs.map(c => [...c]);

    this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.deterministic = false;
    if (!this.gl) return;

    this._initGL();
    this._bindEvents();
    this._rafId = null;
  }

  _compile(type, src) {
    const gl = this.gl;
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('Shader error:', gl.getShaderInfoLog(s));
    return s;
  }

  _program(fsSrc) {
    const gl = this.gl;
    const p = gl.createProgram();
    gl.attachShader(p, this._compile(gl.VERTEX_SHADER, VERTEX_SRC));
    gl.attachShader(p, this._compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    return p;
  }

  _buildGlyphAtlas(chars, cw = 32, ch = 48, fontSize = 34) {
    const c = document.createElement('canvas');
    c.width = cw * chars.length; c.height = ch;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#fff'; ctx.font = `bold ${fontSize}px Consolas, "Courier New", monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < chars.length; i++) ctx.fillText(chars[i], i * cw + cw / 2, ch / 2 + 2);

    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  _buildAsciiAtlas() {
    // Density ramp tuned to ReactBits Gradient ASCII reference: light dots -> x -> 0 -> S -> 8 -> # -> @
    const chars = ' .:+x0S8#@';
    this.glyphCount = chars.length;
    return this._buildGlyphAtlas(chars, 32, 48, 35);
  }

  _buildLetterAtlas() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&*+/:=?@';
    this.letterCount = chars.length;
    return this._buildGlyphAtlas(chars, 28, 42, 30);
  }

  _createMediaTexture() {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([10, 10, 12, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  _uploadMediaFrame(source, w, h) {
    const gl = this.gl;
    if (!gl || !this.mediaTex || !source) return;
    gl.bindTexture(gl.TEXTURE_2D, this.mediaTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (w > 0 && h > 0) this.mediaAspect = w / h;
    this.hasMedia = true;
    if (!this._mediaLumaSampled) {
      this._mediaLumaSampled = true;
      this._sampleMediaLuminance(source);
    }
  }

  _sampleMediaLuminance(source) {
    try {
      if (!this._lumaCanvas) {
        this._lumaCanvas = document.createElement('canvas');
        this._lumaCanvas.width = 24;
        this._lumaCanvas.height = 24;
        this._lumaCtx = this._lumaCanvas.getContext('2d', { willReadFrequently: true });
      }
      const ctx = this._lumaCtx;
      if (!ctx) return;
      ctx.clearRect(0, 0, 24, 24);
      ctx.drawImage(source, 0, 0, 24, 24);
      const data = ctx.getImageData(0, 0, 24, 24).data;
      const lumas = [];
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 64) continue;
        const l = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
        lumas.push(l);
        sum += l;
      }
      if (!lumas.length) return;
      lumas.sort((a, b) => a - b);
      const mean = sum / lumas.length;
      const p85 = lumas[Math.min(lumas.length - 1, Math.floor(lumas.length * 0.85))];
      this._mediaLuma = Math.max(0, Math.min(1, mean * 0.52 + p85 * 0.48));
      if (typeof this.onLumaChange === 'function') this.onLumaChange(this._mediaLuma);
    } catch {}
  }

  getCustomMediaLuma() {
    return typeof this._mediaLuma === 'number' ? this._mediaLuma : 0.35;
  }

  setLumaChangeHandler(fn) {
    this.onLumaChange = typeof fn === 'function' ? fn : null;
  }

  _updateTextMask(text) {
    if (!this.gl) return;
    const label = (text || 'WEB').toUpperCase().slice(0, 18);
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let fontSize = 180;
    ctx.font = `900 ${fontSize}px Inter, "Segoe UI", sans-serif`;
    const measured = ctx.measureText(label).width;
    if (measured > 880) {
      fontSize = Math.max(54, Math.floor(fontSize * (880 / measured)));
      ctx.font = `900 ${fontSize}px Inter, "Segoe UI", sans-serif`;
    }
    ctx.fillText(label, c.width / 2, c.height / 2);

    const gl = this.gl;
    if (!this.textTex) this.textTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.textTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  _initGL() {
    const gl = this.gl;
    this.vao = gl.createVertexArray();
    this.progs = {
      grainient: this._program(GRAINIENT_FS),
      dither: this._program(DITHER_FS),
      aurora: this._program(AURORA_FS),
      heatwave: this._program(HEATWAVE_FS),
      microslats: this._program(MICROSLATS_FS),
      shapewaves: this._program(SHAPEWAVES_FS),
      iridescence: this._program(IRIDESCENCE_FS),
      ascii: this._program(ASCII_FS),
      crt: this._program(CRT_FS),
      'pixel-blast': this._program(PIXEL_BLAST_FS),
      'letter-glitch': this._program(LETTER_GLITCH_FS),
      'side-rays': this._program(SIDE_RAYS_FS),
      custom: this._program(CUSTOM_MEDIA_FS)
    };
    this.locs = {};
    for (const [name, p] of Object.entries(this.progs)) {
      this.locs[name] = {
        uRes: gl.getUniformLocation(p, 'uRes'),
        uTime: gl.getUniformLocation(p, 'uTime'),
        uRamp: gl.getUniformLocation(p, 'uRamp'),
        uFrame: gl.getUniformLocation(p, 'uFrame'),
        uMouse: gl.getUniformLocation(p, 'uMouse'),
        uStir: gl.getUniformLocation(p, 'uStir'),
        uStirW: gl.getUniformLocation(p, 'uStirW'),
        uTrail: gl.getUniformLocation(p, 'uTrail'),
        uClick: gl.getUniformLocation(p, 'uClick'),
        uIdleSec: gl.getUniformLocation(p, 'uIdleSec'),
        uAtlas: gl.getUniformLocation(p, 'uAtlas'),
        uGlyphCount: gl.getUniformLocation(p, 'uGlyphCount'),
        uLetterAtlas: gl.getUniformLocation(p, 'uLetterAtlas'),
        uLetterCount: gl.getUniformLocation(p, 'uLetterCount'),
        uTextMask: gl.getUniformLocation(p, 'uTextMask'),
        uShowText: gl.getUniformLocation(p, 'uShowText'),
        uBeat: gl.getUniformLocation(p, 'uBeat'),
        uMediaTex: gl.getUniformLocation(p, 'uMediaTex'),
        uMediaAspect: gl.getUniformLocation(p, 'uMediaAspect'),
        uHasMedia: gl.getUniformLocation(p, 'uHasMedia'),
        uFilter: gl.getUniformLocation(p, 'uFilter'),
        uStrength: gl.getUniformLocation(p, 'uStrength'),
        uBlur: gl.getUniformLocation(p, 'uBlur'),
        uDim: gl.getUniformLocation(p, 'uDim'),
        uGrain: gl.getUniformLocation(p, 'uGrain'),
        uTint: gl.getUniformLocation(p, 'uTint'),
        uParallax: gl.getUniformLocation(p, 'uParallax')
      };
    }
    this.rampFlat = new Float32Array(15);
    this.stirVec = new Float32Array(48);
    this.stirW = new Float32Array(12);
    this.trailVec = new Float32Array(96); // 24 * vec4
    this.asciiTex = this._buildAsciiAtlas();
    this.letterTex = this._buildLetterAtlas();
    this.mediaTex = this._createMediaTexture();
    this._updateTextMask(this.artistText);
    this._resize();
  }

  _resize() {
    if (!this.gl) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this._rect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    const w = Math.max(2, Math.floor(rect.width * dpr));
    const h = Math.max(2, Math.floor(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  _bindEvents() {
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.canvas);
    document.addEventListener('visibilitychange', () => {
      this._syncVideoPlayback();
      if (!document.hidden && this.active && this.mode !== 'off') this._ensureLoop();
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      const rect = this._rect;
      if (!rect || !rect.width || !rect.height) return;
      const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const v = Math.max(0, Math.min(1, 1.0 - (e.clientY - rect.top) / rect.height));
      const now = 0 * 0.001;
      this.targetMouse = [u, v];
      this.lastMoveTime = now;

      // Record smooth 24-pt cursor trail sample for ASCII / Pixel Blast / Letter Glitch / Dither Veil / Halftone Reveal
      if (!this.lastTrailUv || Math.hypot(u - this.lastTrailUv.u, v - this.lastTrailUv.v) > 0.011) {
        this.trail[this.trailIdx] = { u, v, t: now, s: 1.0 };
        this.trailIdx = (this.trailIdx + 1) % 24;
        this.lastTrailUv = { u, v };
      }

      const aspect = rect.width / rect.height;
      const nx = (u - 0.5) * aspect, ny = v - 0.5;
      if (this.lastMouse) {
        const dx = nx - this.lastMouse.x, dy = ny - this.lastMouse.y;
        if (Math.hypot(dx, dy) > 0.014) {
          this.stirs[this.stirIdx] = { x: nx, y: ny, dx: dx * 1.4, dy: dy * 1.4, t: now };
          this.stirIdx = (this.stirIdx + 1) % 12;
          this.lastMouse = { x: nx, y: ny };
        }
      } else {
        this.lastMouse = { x: nx, y: ny };
      }
    }, { passive: true });

    window.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      const rect = this._rect;
      if (!rect || !rect.width || !rect.height) return;
      const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const v = Math.max(0, Math.min(1, 1.0 - (e.clientY - rect.top) / rect.height));
      const now = 0 * 0.001;
      this.clickBurst = { u, v, t: now };
      this.lastMoveTime = now;
      this.trail[this.trailIdx] = { u, v, t: now, s: 1.2 };
      this.trailIdx = (this.trailIdx + 1) % 24;
    }, { passive: true });
  }

  _cleanupCustomMedia() {
    if (this._videoEl) {
      try {
        if (this._videoVfcId && this._videoEl.cancelVideoFrameCallback) {
          this._videoEl.cancelVideoFrameCallback(this._videoVfcId);
        }
        this._videoEl.pause();
        this._videoEl.removeAttribute('src');
        this._videoEl.load();
      } catch {}
      this._videoEl = null;
      this._videoVfcId = null;
      this._videoNeedsUpload = false;
    }
    if (this._animDecoder) {
      try { this._animDecoder.close(); } catch {}
      this._animDecoder = null;
      this._animFrameIdx = 0;
      this._animFrameCount = 0;
      this._animNextAt = 0;
      this._animDecoding = false;
    }
    if (this._animFallbackImg) {
      try { this._animFallbackImg.remove(); } catch {}
      this._animFallbackImg = null;
    }
    this.hasMedia = false;
    this._mediaLumaSampled = false;
    this._mediaLuma = 0.25;
  }

  _syncVideoPlayback() {
    const v = this._videoEl;
    const shouldPlay = this.active && this.mode === 'custom' && !document.hidden;
    if (v) {
      if (shouldPlay) {
        if (v.paused) v.play().catch(() => {});
      } else {
        if (!v.paused) v.pause();
      }
    }
    if (shouldPlay && this._animDecoder) {
      // Reset frame schedule on resume so paused GIF/APNG/WebP never burst-skips
      this._animNextAt = 0;
    }
  }

  async setCustomMedia(media) {
    const url = media?.url || '';
    const kind = media?.kind || '';
    if (!url) {
      this.mediaUrl = '';
      this.mediaKind = '';
      this._cleanupCustomMedia();
      return;
    }
    if (url === this.mediaUrl && kind === this.mediaKind && (this.hasMedia || this._videoEl || this._animDecoder || this._animFallbackImg)) {
      this._syncVideoPlayback();
      return;
    }
    const seq = ++this._mediaLoadSeq;
    this.mediaUrl = url;
    this.mediaKind = kind;
    this._cleanupCustomMedia();

    const isVideo = kind === 'video' || /\.(mp4|m4v|webm|mov|ogv)(\?|$)/i.test(url);

    if (isVideo) {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = url;
      this._videoEl = video;

      const scheduleVfc = () => {
        if (seq !== this._mediaLoadSeq || this._videoEl !== video) return;
        if (typeof video.requestVideoFrameCallback === 'function') {
          this._videoVfcId = video.requestVideoFrameCallback(() => {
            this._videoNeedsUpload = true;
            scheduleVfc();
          });
        }
      };

      video.addEventListener('timeupdate', () => {
        if (seq === this._mediaLoadSeq && this._videoEl === video) {
          this._videoNeedsUpload = true;
        }
      });

      video.addEventListener('loadeddata', () => {
        if (seq !== this._mediaLoadSeq) return;
        if (video.videoWidth && video.videoHeight) {
          this._uploadMediaFrame(video, video.videoWidth, video.videoHeight);
        }
        scheduleVfc();
        this._syncVideoPlayback();
      });

      video.addEventListener('error', () => {
        if (seq !== this._mediaLoadSeq || this._videoEl !== video) return;
        if (this.onMediaError) {
          this.onMediaError('Неподдерживаемый кодек видео. Лучше всего подходят MP4 (H.264) и WebM.');
        }
      });

      video.load();
      this._syncVideoPlayback();
      return;
    }

    // Unified ImageDecoder pipeline for GIF, APNG (.apng & animated .png), and animated WebP!
    const mayBeAnimated = kind === 'anim' || kind === 'gif' || /\.(gif|apng|webp|png)(\?|$)/i.test(url);
    if (mayBeAnimated && typeof window.ImageDecoder === 'function') {
      try {
        const res = await fetch(url);
        if (!res.ok || seq !== this._mediaLoadSeq) return;
        const ct = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const inferredMime = ct || (/\.gif(\?|$)/i.test(url) ? 'image/gif' : (/\.webp(\?|$)/i.test(url) ? 'image/webp' : (/\.apng(\?|$)/i.test(url) ? 'image/apng' : 'image/png')));
        const buf = await res.arrayBuffer();
        if (seq !== this._mediaLoadSeq) return;

        let decodeType = inferredMime;
        if (typeof window.ImageDecoder.isTypeSupported === 'function') {
          const ok = await window.ImageDecoder.isTypeSupported(decodeType).catch(() => false);
          if (!ok && decodeType === 'image/apng') {
            const pngOk = await window.ImageDecoder.isTypeSupported('image/png').catch(() => false);
            if (pngOk) decodeType = 'image/png';
            else decodeType = '';
          } else if (!ok) {
            decodeType = '';
          }
        }

        if (decodeType) {
          const decoder = new window.ImageDecoder({ data: buf, type: decodeType });
          await decoder.tracks.ready;
          if (decoder.completed) await decoder.completed.catch(() => {});
          if (seq !== this._mediaLoadSeq) { try { decoder.close(); } catch {} return; }
          const track = decoder.tracks.selectedTrack;
          const frameCount = track?.frameCount || 1;
          if (frameCount > 1) {
            this._animDecoder = decoder;
            this._animFrameCount = frameCount;
            this._animFrameIdx = 0;
            this._animNextAt = 0;
            this._decodeNextAnimFrame(0);
            return;
          }
          // Static image (frameCount === 1): upload single frame cleanly and release decoder immediately
          const single = await decoder.decode({ frameIndex: 0, completeFramesOnly: true });
          if (seq === this._mediaLoadSeq && single?.image) {
            this._uploadMediaFrame(single.image, single.image.displayWidth || single.image.codedWidth, single.image.displayHeight || single.image.codedHeight);
          }
          try { single?.image?.close(); } catch {}
          try { decoder.close(); } catch {}
          return;
        }
      } catch {
        // Fall through to safe fallback below
      }
    }

    // Fallback: animated hidden <img> live texture pump for GIF/APNG/WebP if ImageDecoder failed, or createImageBitmap for static art
    if (kind === 'anim' || kind === 'gif' || /\.(gif|apng|webp)(\?|$)/i.test(url)) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0.01;pointer-events:none;';
      document.body.appendChild(img);
      this._animFallbackImg = img;
      img.onload = () => {
        if (seq !== this._mediaLoadSeq) return;
        this._uploadMediaFrame(img, img.naturalWidth, img.naturalHeight);
      };
      img.src = url;
      return;
    }

    try {
      const res = await fetch(url);
      if (!res.ok || seq !== this._mediaLoadSeq) return;
      const blob = await res.blob();
      if (seq !== this._mediaLoadSeq) return;
      const bmp = await createImageBitmap(blob);
      if (seq !== this._mediaLoadSeq) { bmp.close(); return; }
      this._uploadMediaFrame(bmp, bmp.width, bmp.height);
      bmp.close();
    } catch {}
  }

  _decodeNextAnimFrame(nowMs) {
    if (!this._animDecoder || this._animDecoding || this._animFrameCount <= 0) return;
    this._animDecoding = true;
    const dec = this._animDecoder;
    const idx = this._animFrameIdx % this._animFrameCount;
    dec.decode({ frameIndex: idx, completeFramesOnly: true }).then((result) => {
      this._animDecoding = false;
      if (this._animDecoder !== dec) {
        try { result.image.close(); } catch {}
        return;
      }
      const frame = result.image;
      this._uploadMediaFrame(frame, frame.displayWidth || frame.codedWidth, frame.displayHeight || frame.codedHeight);
      const rawDurUs = Number(frame.duration || 0);
      const durMs = Math.max(20, Math.min(2000, Math.round((rawDurUs > 0 ? rawDurUs : 80000) / 1000)));
      try { frame.close(); } catch {}
      this._animFrameIdx = (idx + 1) % this._animFrameCount;
      this._animNextAt = nowMs + durMs / Math.max(0.25, this.speedMult);
    }).catch(() => {
      this._animDecoding = false;
      this._animFrameIdx = (idx + 1) % Math.max(1, this._animFrameCount);
      this._animNextAt = nowMs + 80;
    });
  }

  setCustomConfig(cfg = {}) {
    const next = { ...this.customCfg, ...cfg };
    next.filter = normalizeCustomFilter(next.filter);
    this.customCfg = next;
  }

  setMediaErrorHandler(fn) {
    this.onMediaError = typeof fn === 'function' ? fn : null;
  }

  setBeatProvider(fn) {
    this.beatProvider = typeof fn === 'function' ? fn : null;
  }

  setMode(mode) {
    this.mode = (this.progs?.[mode] || mode === 'off') ? mode : 'grainient';
    this._syncVideoPlayback();
    if (this.active && this.mode !== 'off') this._ensureLoop();
  }

  setActive(isActive) {
    this.active = isActive;
    this._syncVideoPlayback();
    if (this.active && this.mode !== 'off') { this._resize(); this._ensureLoop(); }
  }

  setSpeed(mult) {
    this.speedMult = Number(mult) || 1.0;
  }

  setArtistText(name, show) {
    if (typeof show === 'boolean') this.showArtistText = show;
    if (name && name !== this.artistText) {
      this.artistText = name;
      this._updateTextMask(name);
    }
  }

  setColors(hexList) {
    const rampHex = buildRampFromColors(hexList);
    if (!rampHex || rampHex.length < 5) return;
    this.fromRamp = this.currentRamp.map(c => [...c]);
    this.targetRamp = rampHex.slice(0, 5).map(h => rgbToOklab(...hexToRgb(h)));
    this.paletteAnimStart = 0;
    this.paletteAnimDur = 1200;
  }

  setDeterministic(flag) {
    this.deterministic = Boolean(flag);
    if (this.deterministic && this._rafId) {
      void 0;
      this._rafId = null;
    }
  }

  uploadStaticImage(img) {
    if (!this.gl || !img || !img.naturalWidth) return;
    this._uploadMediaFrame(img, img.naturalWidth, img.naturalHeight);
  }

  renderAt(tSec, opts = {}) {
    const gl = this.gl;
    if (!gl) return;
    const w = opts.width || this.canvas.clientWidth || 1920;
    const h = opts.height || this.canvas.clientHeight || 1080;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const mode = opts.mode || this.mode || 'grainient';
    if (mode === 'off') return;
    const prog = this.progs[mode];
    const loc = this.locs[mode];
    if (!prog || !loc) return;

    // Deterministic Oklab 5-stop ramp (optional smooth cross-dissolve between prevRampHex and rampHex)
    const rampA = buildRampFromColors(opts.prevRampHex || opts.rampHex || DEFAULT_PALETTE).slice(0, 5).map(hx => rgbToOklab(...hexToRgb(hx)));
    const rampB = buildRampFromColors(opts.rampHex || DEFAULT_PALETTE).slice(0, 5).map(hx => rgbToOklab(...hexToRgb(hx)));
    const blend = Math.max(0, Math.min(1, opts.blend ?? 1));
    const eBlend = blend < 0.5 ? 4 * blend * blend * blend : 1 - Math.pow(-2 * blend + 2, 3) / 2;
    const rampFlat = this.rampFlat;
    for (let i = 0; i < 5; i++) {
      for (let c = 0; c < 3; c++) {
        rampFlat[i * 3 + c] = rampA[i][c] + (rampB[i][c] - rampA[i][c]) * eBlend;
      }
    }

    const uTime = tSec * (opts.speedMult ?? 0.95);
    const frame = Math.floor(tSec * 30) % 1024;
    const mx = opts.mouse ? opts.mouse[0] : (0.5 + 0.22 * Math.sin(tSec * 0.85));
    const my = opts.mouse ? opts.mouse[1] : (0.5 + 0.16 * Math.cos(tSec * 0.65));
    const beat = opts.beat ?? (0.35 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(tSec * 7.2), 3));

    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(prog);

    gl.uniform2f(loc.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(loc.uTime, uTime);
    gl.uniform3fv(loc.uRamp, rampFlat);
    if (loc.uFrame) gl.uniform1f(loc.uFrame, frame);
    if (loc.uMouse) gl.uniform2f(loc.uMouse, mx, my);
    if (loc.uBeat) gl.uniform1f(loc.uBeat, beat);
    if (loc.uIdleSec) gl.uniform1f(loc.uIdleSec, 0.05);

    if (loc.uTrail) {
      const trailVec = this.trailVec;
      const trailActive = opts.trail !== false;
      for (let i = 0; i < 24; i++) {
        if (!trailActive) {
          trailVec[i * 4] = 0.5; trailVec[i * 4 + 1] = 0.5; trailVec[i * 4 + 2] = -1.0; trailVec[i * 4 + 3] = 0.0;
        } else {
          const dt = i * 0.055;
          const ts = tSec - dt;
          const tu = opts.trailFn ? opts.trailFn(ts)[0] : (0.5 + 0.28 * Math.sin(ts * 1.15));
          const tv = opts.trailFn ? opts.trailFn(ts)[1] : (0.5 + 0.20 * Math.cos(ts * 0.92));
          trailVec[i * 4] = tu;
          trailVec[i * 4 + 1] = tv;
          trailVec[i * 4 + 2] = dt;
          trailVec[i * 4 + 3] = 1.0;
        }
      }
      gl.uniform4fv(loc.uTrail, trailVec);
    }
    if (loc.uClick) {
      const cb = opts.click || [0.5, 0.5, -1.0];
      gl.uniform4f(loc.uClick, cb[0], cb[1], cb[2], 0.0);
    }
    if (mode === 'grainient' || mode === 'custom') {
      const stirVec = this.stirVec;
      const stirW = this.stirW;
      for (let i = 0; i < 12; i++) {
        const dt = i * 0.08;
        const ts = tSec - dt;
        const wStir = Math.pow(Math.max(0, 1 - dt / 1.2), 2) * (mode === 'custom' ? 0.65 : 0.35);
        stirW[i] = wStir;
        const sx = 0.38 * Math.sin(ts * 1.15);
        const sy = 0.22 * Math.cos(ts * 0.92);
        stirVec[i * 4] = sx;
        stirVec[i * 4 + 1] = sy;
        stirVec[i * 4 + 2] = 0.25 * Math.cos(ts * 1.15);
        stirVec[i * 4 + 3] = -0.20 * Math.sin(ts * 0.92);
      }
      if (loc.uStir) gl.uniform4fv(loc.uStir, stirVec);
      if (loc.uStirW) gl.uniform1fv(loc.uStirW, stirW);
    }

    if (mode === 'ascii') {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.asciiTex);
      gl.uniform1i(loc.uAtlas, 0);
      gl.uniform1f(loc.uGlyphCount, this.glyphCount);
    } else if (mode === 'letter-glitch') {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.letterTex);
      gl.uniform1i(loc.uLetterAtlas, 0);
      gl.uniform1f(loc.uLetterCount, this.letterCount);
    } else if (mode === 'shapewaves') {
      if (opts.artistText && opts.artistText !== this.artistText) {
        this.artistText = opts.artistText;
        this._updateTextMask(opts.artistText);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textTex);
      gl.uniform1i(loc.uTextMask, 0);
      gl.uniform1f(loc.uShowText, opts.showArtistText ? 1.0 : 0.0);
    } else if (mode === 'custom') {
      const cfg = opts.customCfg || this.customCfg;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.mediaTex);
      gl.uniform1i(loc.uMediaTex, 0);
      gl.uniform1f(loc.uMediaAspect, this.mediaAspect || 1.0);
      gl.uniform1f(loc.uHasMedia, this.hasMedia ? 1.0 : 0.0);
      gl.uniform1i(loc.uFilter, CUSTOM_FILTER_MAP[normalizeCustomFilter(cfg.filter)] ?? 0);
      gl.uniform1f(loc.uStrength, Number(cfg.strength ?? 0.65));
      gl.uniform1f(loc.uBlur, Number(cfg.blur ?? 0.04));
      gl.uniform1f(loc.uDim, Number(cfg.dim ?? 0.24));
      gl.uniform1f(loc.uGrain, Number(cfg.grain ?? 0.12));
      gl.uniform1f(loc.uTint, Number(cfg.tint ?? 0.14));
      gl.uniform1f(loc.uParallax, cfg.parallax ? 1.0 : 0.0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  _ensureLoop() {
    if (this.deterministic) return;
    if (this._rafId || document.hidden) return;
    const tick = () => {
      if (!this.active || this.mode === 'off' || document.hidden) { this._rafId = null; return; }
      this._render();
      this._rafId = 0;
    };
    this._rafId = 0;
  }

  _render() {
    const gl = this.gl;
    if (!gl || this.canvas.width < 2 || this.canvas.height < 2) return;
    const nowMs = 0;
    const now = nowMs * 0.001;
    this.time += 0.016 * 0.6 * this.speedMult;
    this.frame = (this.frame + 1) % 1024;
    this.mouse[0] += (this.targetMouse[0] - this.mouse[0]) * 0.08;
    this.mouse[1] += (this.targetMouse[1] - this.mouse[1]) * 0.08;

    const rawBeat = (this.customCfg.beatPulse && this.beatProvider) ? (Number(this.beatProvider()) || 0) : 0;
    this._beatVal += (rawBeat - this._beatVal) * 0.25;

    if (this.mode === 'custom') {
      if (this._videoEl && this._videoEl.readyState >= 2) {
        if (this._videoNeedsUpload || typeof this._videoEl.requestVideoFrameCallback !== 'function') {
          this._videoNeedsUpload = false;
          this._uploadMediaFrame(this._videoEl, this._videoEl.videoWidth, this._videoEl.videoHeight);
        }
      } else if (this._animDecoder && this._animFrameCount > 1 && nowMs >= this._animNextAt) {
        this._decodeNextAnimFrame(nowMs);
      } else if (this._animFallbackImg && this._animFallbackImg.complete && this._animFallbackImg.naturalWidth > 0 && (this.frame % 2 === 0)) {
        this._uploadMediaFrame(this._animFallbackImg, this._animFallbackImg.naturalWidth, this._animFallbackImg.naturalHeight);
      }
    }

    const rampFlat = this.rampFlat;
    const hasAnim = Boolean(this.fromRamp && this.paletteAnimStart);
    let tEase = 1;
    if (hasAnim) {
      const p = Math.min(1, Math.max(0, (nowMs - this.paletteAnimStart) / (this.paletteAnimDur || 1200)));
      tEase = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      if (p >= 1) this.fromRamp = null;
    }
    for (let i = 0; i < 5; i++) {
      for (let c = 0; c < 3; c++) {
        if (hasAnim && this.fromRamp) {
          this.currentRamp[i][c] = this.fromRamp[i][c] + (this.targetRamp[i][c] - this.fromRamp[i][c]) * tEase;
        } else {
          this.currentRamp[i][c] += (this.targetRamp[i][c] - this.currentRamp[i][c]) * 0.06;
        }
        rampFlat[i * 3 + c] = this.currentRamp[i][c];
      }
    }

    const prog = this.progs[this.mode];
    const loc = this.locs[this.mode];
    if (!prog || !loc) return;
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(prog);

    gl.uniform2f(loc.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(loc.uTime, this.time);
    gl.uniform3fv(loc.uRamp, rampFlat);

    if (loc.uFrame) gl.uniform1f(loc.uFrame, this.frame);
    if (loc.uMouse) gl.uniform2f(loc.uMouse, this.mouse[0], this.mouse[1]);
    if (loc.uBeat) gl.uniform1f(loc.uBeat, this._beatVal);
    if (loc.uIdleSec) gl.uniform1f(loc.uIdleSec, Math.max(0, now - this.lastMoveTime));

    if (loc.uTrail) {
      const trailVec = this.trailVec;
      for (let i = 0; i < 24; i++) {
        const pt = this.trail[i];
        trailVec[i * 4] = pt.u;
        trailVec[i * 4 + 1] = pt.v;
        trailVec[i * 4 + 2] = pt.t > 0 ? Math.max(0, now - pt.t) : -1.0;
        trailVec[i * 4 + 3] = pt.s;
      }
      gl.uniform4fv(loc.uTrail, trailVec);
    }
    if (loc.uClick) {
      const cb = this.clickBurst;
      gl.uniform4f(loc.uClick, cb.u, cb.v, cb.t > 0 ? Math.max(0, now - cb.t) : -1.0, 0.0);
    }

    if (this.mode === 'grainient' || this.mode === 'custom') {
      const stirVec = this.stirVec;
      const stirW = this.stirW;
      for (let i = 0; i < 12; i++) {
        const age = now - this.stirs[i].t;
        const w = age >= 0 && age < 1.3 ? Math.pow(1 - age / 1.3, 2) : 0;
        stirW[i] = w;
        stirVec[i * 4] = this.stirs[i].x; stirVec[i * 4 + 1] = this.stirs[i].y;
        stirVec[i * 4 + 2] = this.stirs[i].dx; stirVec[i * 4 + 3] = this.stirs[i].dy;
      }
      if (loc.uStir) gl.uniform4fv(loc.uStir, stirVec);
      if (loc.uStirW) gl.uniform1fv(loc.uStirW, stirW);
    }

    if (this.mode === 'ascii') {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.asciiTex);
      gl.uniform1i(loc.uAtlas, 0);
      gl.uniform1f(loc.uGlyphCount, this.glyphCount);
    } else if (this.mode === 'letter-glitch') {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.letterTex);
      gl.uniform1i(loc.uLetterAtlas, 0);
      gl.uniform1f(loc.uLetterCount, this.letterCount);
    } else if (this.mode === 'shapewaves') {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textTex);
      gl.uniform1i(loc.uTextMask, 0);
      gl.uniform1f(loc.uShowText, this.showArtistText ? 1.0 : 0.0);
    } else if (this.mode === 'custom') {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.mediaTex);
      gl.uniform1i(loc.uMediaTex, 0);
      gl.uniform1f(loc.uMediaAspect, this.mediaAspect || 1.777);
      gl.uniform1f(loc.uHasMedia, this.hasMedia ? 1.0 : 0.0);
      gl.uniform1i(loc.uFilter, CUSTOM_FILTER_MAP[normalizeCustomFilter(this.customCfg.filter)] ?? 0);
      gl.uniform1f(loc.uStrength, Number(this.customCfg.strength ?? 0.55));
      gl.uniform1f(loc.uBlur, Number(this.customCfg.blur ?? 0.08));
      gl.uniform1f(loc.uDim, Number(this.customCfg.dim ?? 0.34));
      gl.uniform1f(loc.uGrain, Number(this.customCfg.grain ?? 0.14));
      gl.uniform1f(loc.uTint, Number(this.customCfg.tint ?? 0.18));
      gl.uniform1f(loc.uParallax, this.customCfg.parallax ? 1.0 : 0.0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

// --- Accurate 32x32 K-Means Dominant Color Extractor (zero CORS cache taint, never caches fallback) ---
const coverPaletteCache = new Map();

function rgbSatLum(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return { sat, lum };
}

function clusterPixelsKMeans(pixels, k = 6) {
  if (!pixels.length) return [];
  const centers = [[pixels[0][0], pixels[0][1], pixels[0][2]]];
  while (centers.length < k && centers.length < pixels.length) {
    let farIdx = 0;
    let farDist = -1;
    for (let i = 0; i < pixels.length; i++) {
      const p = pixels[i];
      let minD = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const dr = p[0] - centers[c][0], dg = p[1] - centers[c][1], db = p[2] - centers[c][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < minD) minD = d;
      }
      if (minD > farDist) { farDist = minD; farIdx = i; }
    }
    if (farDist <= 16) break;
    centers.push([pixels[farIdx][0], pixels[farIdx][1], pixels[farIdx][2]]);
  }

  const K = centers.length;
  const counts = new Int32Array(K);
  const sums = Array.from({ length: K }, () => [0, 0, 0]);

  for (let iter = 0; iter < 8; iter++) {
    counts.fill(0);
    for (let c = 0; c < K; c++) { sums[c][0] = 0; sums[c][1] = 0; sums[c][2] = 0; }
    for (let i = 0; i < pixels.length; i++) {
      const p = pixels[i];
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < K; c++) {
        const dr = p[0] - centers[c][0], dg = p[1] - centers[c][1], db = p[2] - centers[c][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) { bestD = d; best = c; }
      }
      counts[best]++;
      sums[best][0] += p[0];
      sums[best][1] += p[1];
      sums[best][2] += p[2];
    }
    for (let c = 0; c < K; c++) {
      if (counts[c] > 0) {
        centers[c][0] = sums[c][0] / counts[c];
        centers[c][1] = sums[c][1] / counts[c];
        centers[c][2] = sums[c][2] / counts[c];
      }
    }
  }

  const total = pixels.length;
  const clusters = [];
  for (let c = 0; c < K; c++) {
    if (counts[c] <= 0) continue;
    const [r, g, b] = centers[c];
    const { sat, lum } = rgbSatLum(r, g, b);
    clusters.push({ r, g, b, sat, lum, ratio: counts[c] / total });
  }
  return clusters;
}

async function loadDrawableBitmap(src) {
  if (typeof fetch === 'function' && typeof createImageBitmap === 'function' && !src.startsWith('data:')) {
    const res = await fetch(src, { cache: 'force-cache' });
    if (!res.ok) throw new Error('img fetch failed');
    const blob = await res.blob();
    const bmp = await createImageBitmap(blob);
    return { source: bmp, cleanup: () => { try { bmp.close(); } catch {} } };
  }
  const img = new Image();
  if (!src.startsWith('data:') && !src.startsWith('blob:')) img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = src;
  });
  return { source: img, cleanup: () => {} };
}

async function extractCoverPalette(artworkUrl) {
  if (!artworkUrl || artworkUrl.startsWith('data:image/svg+xml')) return DEFAULT_PALETTE;
  if (coverPaletteCache.has(artworkUrl)) return coverPaletteCache.get(artworkUrl);

  let loaded = null;
  try {
    const isLocal = artworkUrl.startsWith('/') || artworkUrl.startsWith('data:') || artworkUrl.startsWith('blob:');
    const src = isLocal ? artworkUrl : `/api/img?url=${encodeURIComponent(artworkUrl)}`;
    loaded = await loadDrawableBitmap(src);

    const size = 32;
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(loaded.source, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    const pixels = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      pixels.push([data[i], data[i + 1], data[i + 2]]);
    }
    if (pixels.length < 8) return DEFAULT_PALETTE;

    const clusters = clusterPixelsKMeans(pixels, 6);
    if (!clusters.length) return DEFAULT_PALETTE;

    const maxChromaticRatio = clusters.reduce((m, cl) => (cl.sat >= 0.16 && cl.lum > 0.06 && cl.lum < 0.94) ? Math.max(m, cl.ratio) : m, 0);
    const chromatic = clusters
      .filter(cl => cl.sat >= 0.14 && cl.ratio >= 0.015 && cl.lum >= 0.05 && cl.lum <= 0.94)
      .sort((a, b) => {
        const scoreA = Math.pow(a.ratio, 0.52) * (0.28 + a.sat * 1.9) * (1.15 - Math.abs(a.lum - 0.46));
        const scoreB = Math.pow(b.ratio, 0.52) * (0.28 + b.sat * 1.9) * (1.15 - Math.abs(b.lum - 0.46));
        return scoreB - scoreA;
      });

    let result;
    if (!chromatic.length || maxChromaticRatio < 0.018) {
      const byArea = [...clusters].sort((a, b) => b.ratio - a.ratio);
      const base = byArea[0];
      const tintR = (base.r - base.g) * 0.25;
      const tintB = (base.b - base.g) * 0.25;
      result = [
        rgbToHex(8 + tintR * 0.2, 8, 10 + tintB * 0.2),
        rgbToHex(24 + tintR * 0.35, 24, 28 + tintB * 0.35),
        rgbToHex(58 + tintR * 0.45, 58, 66 + tintB * 0.45),
        rgbToHex(156 + tintR * 0.4, 156, 166 + tintB * 0.4),
        rgbToHex(224 + tintR * 0.25, 224, 232 + tintB * 0.25)
      ];
    } else {
      const primary = chromatic[0];
      const secondary = chromatic.find((cl, i) => i > 0 && Math.hypot(cl.r - primary.r, cl.g - primary.g, cl.b - primary.b) > 52)
        || { r: primary.r * 0.52, g: primary.g * 0.52, b: primary.b * 0.52 };
      const darkest = [...clusters].sort((a, b) => a.lum - b.lum)[0] || { r: 8, g: 8, b: 10 };

      const avg = (primary.r + primary.g + primary.b) / 3;
      const satBoost = primary.sat > 0.14 ? 1.24 : 1.05;
      let ar = Math.max(0, avg + (primary.r - avg) * satBoost);
      let ag = Math.max(0, avg + (primary.g - avg) * satBoost);
      let ab = Math.max(0, avg + (primary.b - avg) * satBoost);
      const peak = Math.max(ar, ag, ab, 1);
      if (peak < 195) {
        const lift = 195 / peak;
        ar *= lift; ag *= lift; ab *= lift;
      } else if (peak > 245) {
        const scale = 245 / peak;
        ar *= scale; ag *= scale; ab *= scale;
      }

      const c0 = rgbToHex(
        Math.min(26, darkest.r * 0.18 + primary.r * 0.05 + 5),
        Math.min(26, darkest.g * 0.18 + primary.g * 0.05 + 5),
        Math.min(28, darkest.b * 0.18 + primary.b * 0.05 + 6)
      );
      const c1 = rgbToHex(
        secondary.r * 0.34 + primary.r * 0.12 + 7,
        secondary.g * 0.34 + primary.g * 0.12 + 7,
        secondary.b * 0.34 + primary.b * 0.12 + 8
      );
      const c2 = rgbToHex(
        secondary.r * 0.56 + primary.r * 0.32,
        secondary.g * 0.56 + primary.g * 0.32,
        secondary.b * 0.56 + primary.b * 0.32
      );
      const c3 = rgbToHex(ar, ag, ab);
      const c4 = rgbToHex(
        Math.min(255, ar * 0.8 + 56),
        Math.min(255, ag * 0.8 + 56),
        Math.min(255, ab * 0.8 + 56)
      );
      result = [c0, c1, c2, c3, c4];
    }

    if (coverPaletteCache.size > 200) coverPaletteCache.delete(coverPaletteCache.keys().next().value);
    coverPaletteCache.set(artworkUrl, result);
    return result;
  } catch {
    return DEFAULT_PALETTE;
  } finally {
    if (loaded) loaded.cleanup();
  }
}

window.BackgroundEngine = BackgroundEngine;
window.extractCoverPalette = extractCoverPalette;
window.DEFAULT_BG_PALETTE = DEFAULT_PALETTE;
window.WEB_BG_PALETTES = WEB_BG_PALETTES;
window.buildRampFromColors = buildRampFromColors;
window.normalizeCustomFilter = normalizeCustomFilter;
})();
