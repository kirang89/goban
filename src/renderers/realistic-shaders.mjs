// Shaders for the realistic renderer: a progressive path tracer for a kaya board, slate and
// shell stones, and a warm, softly lit room. Units are centimetres; the board top is y = 0.

export const vertexShader = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// Noise and the kaya wood pattern, shared by the tracer and the wood pre-render.
const woodSource = `
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }

// Quarter-sawn kaya: fine straight lines on top, curved rings on the ends.
vec3 kaya(vec3 p, out float late) {
  float warp = fbm(vec3(p.x * 0.05, p.y * 0.05, p.z * 0.014)) - 0.5;
  float r = length(p.xy - vec2(-78.0, -2.5)) + warp * 3.0 + (vnoise(p * vec3(0.4, 0.4, 0.03)) - 0.5) * 0.3;
  float ph = r / 0.21 + 4.0 * fbm(vec3(r * 0.25, p.z * 0.01, 9.0));
  float idx = floor(ph), fr = fract(ph);
  late = smoothstep(0.5, 0.86, fr) * (1.0 - smoothstep(0.9, 1.0, fr)) * (0.3 + 0.7 * hash1(idx));
  float fib = fbm(p * vec3(18.0, 18.0, 0.35));
  float pore = smoothstep(0.82, 0.95, vnoise(p * vec3(60.0, 60.0, 3.0)));
  vec3 c = mix(vec3(0.80, 0.52, 0.215), vec3(0.60, 0.31, 0.095), late * 0.8);
  c *= 0.95 + 0.1 * fib - 0.06 * pore;
  return c * (0.88 + 0.22 * fbm(p * vec3(0.06, 0.06, 0.025)));
}

vec3 tableAt(vec3 p, int background) {
  if (background == 1) {
    // Pale linen.
    float weave = 0.5 + 0.5 * sin(p.x * 40.0) * sin(p.z * 40.0);
    return vec3(0.6, 0.56, 0.5) * (0.92 + 0.06 * weave + 0.06 * vnoise(vec3(p.xz * 0.2, 2.0)));
  }
  // Dark walnut.
  float v = p.z + 9.0 * fbm(vec3(p.x * 0.012, p.z * 0.03, 3.0));
  float ph = v / 1.7, fr = fract(ph);
  float band = smoothstep(0.3, 0.9, fr) * (1.0 - smoothstep(0.9, 1.0, fr)) * (0.2 + 0.8 * hash1(floor(ph) + 7.0));
  vec3 c = mix(vec3(0.07, 0.036, 0.019), vec3(0.045, 0.021, 0.011), band);
  c *= 0.8 + 0.4 * fbm(vec3(p.x * 0.03, p.z * 0.1, 5.0));
  return c * (0.9 + 0.2 * vnoise(vec3(p.x * 0.4, p.z * 12.0, 1.0)));
}
`;

export const traceShader = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uAccum;      // rgb: mean radiance, a: sample count
uniform sampler2D uCoverage;   // r: share of samples that hit the board or a stone
uniform sampler2D uStones;
uniform sampler2D uDecal;      // marks, drawn in board centimetres
uniform sampler2D uWood;       // the board top's wood, rendered once (see woodShader)
uniform float uWoodTexels;     // wood texels per centimetre
uniform sampler2D uTable;      // the table around the board, rendered once
uniform float uTableHalf;      // half the pre-rendered table square, in centimetres
uniform vec4 uDecalMap;        // u = x * a + b, v = z * c + d
uniform vec2 uRes;
uniform int uFrame;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uTanHalf;
uniform vec2 uShift;           // lens shift, in NDC
uniform float uAperture, uFocus;
uniform int uSize;
uniform vec2 uSpacing;         // grid spacing along x and z
uniform float uScale;          // stone scale relative to a 19x19 board
uniform ivec3 uPreview;        // x, y, colour (0 none, 1 black, 2 white)
uniform int uBackground;       // 0 dark, 1 light, 2 transparent
uniform bool uResetAll;
uniform int uResetCount;
uniform vec4 uReset[16];       // pixel rectangles to start again: x0, y0, x1, y1
uniform int uStride;           // trace one in this many 8x8 blocks this pass, to bound frame time
uniform int uPhase;            // which of those blocks
layout(location = 0) out vec4 outAccum;
layout(location = 1) out vec4 outCoverage;

const float PI = 3.14159265;
const float HX = 21.2, HZ = 22.75, TH = 5.0;
const vec3 L_POS = vec3(-17.2, 150.0, -24.6);
const vec3 L_RAD = vec3(3.3, 2.75, 2.05);
vec3 L_N, L_U, L_V;

uint seed;
uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float rnd() { seed = pcg(seed); return float(seed) * (1.0 / 4294967296.0); }

${woodSource}
struct Stone { int c; vec3 p; float r; float h; float rot; bool ghost; };
struct Hit { float t; vec3 n; int m; vec3 p; Stone s; };
// m: 0 nothing, 1 board top, 2 board side, 3 table, 4 black stone, 5 white stone

float mid() { return float(uSize - 1) * 0.5; }
float layer() { return 0.98 * uScale; }

bool getStone(ivec2 ij, out Stone s) {
  s = Stone(0, vec3(0), 1.0, 0.5, 0.0, false);
  if (ij.x < 0 || ij.y < 0 || ij.x >= uSize || ij.y >= uSize) return false;
  vec4 t = texelFetch(uStones, ij, 0);
  if (t.r < 0.25) {
    if (uPreview.z == 0 || ij != uPreview.xy) return false;
    s.c = uPreview.z; s.ghost = true; t = vec4(0, 0.5, 0.5, 0);
  } else {
    s.c = t.r > 0.75 ? 2 : 1;
  }
  // Black slate is cut slightly larger so both colours look the same size.
  s.r = (s.c == 1 ? 1.11 : 1.095) * uScale;
  s.h = (s.c == 1 ? 0.47 : 0.44) * uScale;
  vec2 g = vec2(ij) - mid();
  s.p = vec3(g.x * uSpacing.x + (t.g - 0.5) * 0.18 * uScale, 0.0, g.y * uSpacing.y + (t.b - 0.5) * 0.18 * uScale);
  s.rot = t.a * 6.2831853;
  return true;
}

vec2 sphere(vec3 ro, vec3 rd, vec3 c, float R) {
  vec3 oc = ro - c; float b = dot(oc, rd); float q = dot(oc, oc) - R * R;
  float d = b * b - q; if (d < 0.0) return vec2(1e9, -1e9);
  d = sqrt(d); return vec2(-b - d, -b + d);
}

// A stone is a biconvex lens, the intersection of two spheres, with a softened rim.
float lens(vec3 ro, vec3 rd, Stone s, out vec3 n) {
  float R = (s.r * s.r + s.h * s.h) / (2.0 * s.h);
  vec3 cu = s.p + vec3(0.0, 2.0 * s.h - R, 0.0);
  vec3 cl = s.p + vec3(0.0, R, 0.0);
  vec2 a = sphere(ro, rd, cu, R), b = sphere(ro, rd, cl, R);
  float tn = max(a.x, b.x), tf = min(a.y, b.y);
  if (tn > tf || tn < 1e-4) return 1e9;
  vec3 x = ro + rd * tn;
  float k = smoothstep(-0.09 * uScale, 0.09 * uScale, x.y - s.p.y - s.h);
  n = normalize(mix(normalize(x - cl), normalize(x - cu), k));
  return tn;
}

float traceStones(vec3 ro, vec3 rd, out vec3 n, out Stone hs) {
  float best = 1e9, L = layer();
  float t0, t1;
  if (abs(rd.y) < 1e-6) { if (ro.y < 0.0 || ro.y > L) return best; t0 = 0.0; t1 = 400.0; }
  else {
    float ta = -ro.y / rd.y, tb = (L - ro.y) / rd.y;
    t0 = max(min(ta, tb), 0.0); t1 = max(ta, tb);
  }
  if (t0 >= t1) return best;
  vec3 a = ro + rd * t0, b = ro + rd * t1;
  vec2 ga = a.xz / uSpacing + mid(), gb = b.xz / uSpacing + mid();
  vec2 dg = gb - ga;
  float f0 = 0.0, f1 = 1.0, hi = float(uSize);
  for (int k = 0; k < 2; k++) {
    if (abs(dg[k]) < 1e-6) { if (ga[k] < -1.0 || ga[k] > hi) return best; }
    else {
      float u = (-1.0 - ga[k]) / dg[k], v = (hi - ga[k]) / dg[k];
      f0 = max(f0, min(u, v)); f1 = min(f1, max(u, v));
    }
  }
  if (f0 > f1) return best;
  vec2 gs = ga + dg * f0, ge = ga + dg * f1;
  int steps = int(min(ceil(length(ge - gs) / 0.4), 48.0));
  int found = -1;
  for (int i = 0; i <= 48; i++) {
    if (i > steps || (found >= 0 && i > found + 1)) break;
    vec2 g = mix(gs, ge, steps == 0 ? 0.0 : float(i) / float(steps));
    ivec2 base = ivec2(floor(g));
    for (int dy = 0; dy < 2; dy++) for (int dx = 0; dx < 2; dx++) {
      Stone s;
      if (!getStone(base + ivec2(dx, dy), s)) continue;
      // The preview stone is half there: half of all rays pass through it.
      if (s.ghost && rnd() < 0.5) continue;
      vec3 nn; float t = lens(ro, rd, s, nn);
      if (t < best) { best = t; n = nn; hs = s; found = i; }
    }
  }
  return best;
}

float box(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax, out vec3 n) {
  vec3 inv = 1.0 / rd;
  vec3 ta = (bmin - ro) * inv, tb = (bmax - ro) * inv;
  vec3 tmn = min(ta, tb), tmx = max(ta, tb);
  float tn = max(max(tmn.x, tmn.y), tmn.z), tf = min(min(tmx.x, tmx.y), tmx.z);
  if (tn > tf || tn < 1e-4) return 1e9;
  n = -sign(rd) * step(tmn.yzx, tmn) * step(tmn.zxy, tmn);
  return tn;
}

Hit trace(vec3 ro, vec3 rd) {
  Hit h; h.t = 1e9; h.m = 0; h.n = vec3(0, 1, 0); h.s = Stone(0, vec3(0), 1.0, 0.5, 0.0, false);
  vec3 n; Stone s;
  float t = traceStones(ro, rd, n, s);
  if (t < h.t) { h.t = t; h.n = n; h.m = s.c == 1 ? 4 : 5; h.s = s; }
  float tb = box(ro, rd, vec3(-HX, -TH, -HZ), vec3(HX, 0.0, HZ), n);
  if (tb < h.t) { h.t = tb; h.n = n; h.m = n.y > 0.5 ? 1 : 2; }
  if (uBackground != 2 && rd.y < 0.0) {
    float tp = (-TH - ro.y) / rd.y;
    if (tp > 1e-4 && tp < h.t) { h.t = tp; h.n = vec3(0, 1, 0); h.m = 3; }
  }
  h.p = ro + rd * h.t;
  return h;
}

struct Mat { vec3 alb; float rough; float f0; vec3 n; };

// Lacquer grid lines and star points, antialiased to the pixel footprint.
float ink(vec2 xz, float foot, bool detail) {
  float m0 = mid(), end = float(uSize - 1);
  vec2 g = xz / uSpacing + m0;
  vec2 gi = clamp(floor(g + 0.5), 0.0, end);
  vec2 c = (gi - m0) * uSpacing;
  vec2 d = abs(xz - c);
  float fw = max(foot, 0.004);
  float hw = 0.048 + (detail ? (vnoise(vec3(xz * 3.0, 1.0)) - 0.5) * 0.008 : 0.0);
  vec2 ext = m0 * uSpacing + 0.048;
  float v = clamp((hw - d.x) / fw + 0.5, 0.0, 1.0) * clamp((ext.y - abs(xz.y)) / fw + 0.5, 0.0, 1.0);
  float h = clamp((hw - d.y) / fw + 0.5, 0.0, 1.0) * clamp((ext.x - abs(xz.x)) / fw + 0.5, 0.0, 1.0);
  float m = max(v, h);
  float inset = uSize == 9 ? 2.0 : 3.0;
  bool sx = gi.x == inset || gi.x == m0 || gi.x == end - inset;
  bool sy = gi.y == inset || gi.y == m0 || gi.y == end - inset;
  bool skip = uSize == 9 && ((gi.x == m0) != (gi.y == m0));
  if (sx && sy && !skip) m = max(m, clamp((0.2 - length(xz - c)) / fw + 0.5, 0.0, 1.0));
  return m * (detail ? 0.9 + 0.08 * vnoise(vec3(xz * 40.0, 2.0)) : 0.94);
}

vec3 bumpNoise(vec3 p, float f) { return vec3(vnoise(p * f), vnoise(p * f + 31.7), vnoise(p * f + 71.3)) - 0.5; }

void applyDecal(inout Mat m, vec3 p) {
  vec2 uv = vec2(p.x * uDecalMap.x + uDecalMap.y, p.z * uDecalMap.z + uDecalMap.w);
  if (any(lessThan(uv, vec2(0))) || any(greaterThan(uv, vec2(1)))) return;
  vec4 d = texture(uDecal, uv);
  if (d.a <= 0.0) return;
  // Canvas textures upload un-premultiplied; mark colours are sRGB.
  vec3 c = pow(d.rgb, vec3(2.2));
  m.alb = mix(m.alb, c, d.a);
  m.rough = mix(m.rough, 0.5, d.a);
}

// detail: surface noise finer than light bounced off a surface can show (wood and stone bumps,
// wobble in the grid lines). Only hits seen directly by the camera need it.
Mat material(Hit h, float foot, bool detail) {
  Mat m; m.n = h.n; m.f0 = 0.04; m.rough = 0.5; m.alb = vec3(0.5);
  vec3 p = h.p;
  if (h.m == 1 || h.m == 2) {
    float late;
    if (h.m == 1) {
      // The top is pre-rendered; pick the mip level from this sample's footprint on the board.
      float lod = max(0.0, log2(max(foot, 1e-4) * uWoodTexels));
      vec4 w = textureLod(uWood, vec2(p.x / (2.0 * HX) + 0.5, p.z / (2.0 * HZ) + 0.5), lod);
      m.alb = w.rgb * w.rgb;
      late = w.a;
    } else {
      m.alb = kaya(p, late);
    }
    m.rough = 0.44 - 0.1 * late;
    float rb = 0.35;
    if (h.m == 1) {
      float ex = HX - abs(p.x), ez = HZ - abs(p.z);
      if (ex < rb) { float u = 1.0 - ex / rb; m.n = normalize(m.n * sqrt(1.0 - u * u) + vec3(sign(p.x), 0, 0) * u); }
      if (ez < rb) { float u = 1.0 - ez / rb; m.n = normalize(m.n * sqrt(1.0 - u * u) + vec3(0, 0, sign(p.z)) * u); }
      float k = ink(p.xz, foot, detail);
      m.alb = mix(m.alb, vec3(0.012, 0.011, 0.01), k);
      m.rough = mix(m.rough, 0.3, k);
      applyDecal(m, p);
    } else {
      float ey = -p.y;
      if (ey < rb) { float u = 1.0 - ey / rb; m.n = normalize(m.n * sqrt(1.0 - u * u) + vec3(0, 1, 0) * u); }
      if (abs(h.n.z) > 0.5) m.alb *= 0.8;
    }
    if (detail) m.n = normalize(m.n + bumpNoise(p * vec3(1.0, 1.0, 0.05), 40.0) * 0.012);
  } else if (h.m == 3) {
    // Near the board the table is pre-rendered; further out only reflections reach it.
    vec2 tuv = p.xz / (2.0 * uTableHalf) + 0.5;
    if (uBackground != 2 && all(greaterThan(tuv, vec2(0))) && all(lessThan(tuv, vec2(1)))) {
      float lod = max(0.0, log2(max(foot, 1e-4) * float(textureSize(uTable, 0).x) / (2.0 * uTableHalf)));
      vec3 t = textureLod(uTable, tuv, lod).rgb;
      m.alb = t * t;
    } else {
      m.alb = tableAt(p, uBackground);
    }
    m.rough = uBackground == 1 ? 0.85 : 0.36;
  } else if (h.m == 4) {
    vec3 lp = (p - h.s.p) / uScale;
    m.alb = vec3(0.021, 0.021, 0.023) * (0.85 + 0.3 * vnoise(lp * 8.0 + h.s.rot));
    m.rough = 0.4 + 0.08 * vnoise(lp * 5.0 + h.s.rot * 3.0);
    m.f0 = 0.045;
    if (detail) m.n = normalize(m.n + bumpNoise(lp + h.s.rot, 14.0) * 0.014);
    if (h.n.y > 0.3) applyDecal(m, p);
  } else if (h.m == 5) {
    vec3 lp = (p - h.s.p) / uScale;
    float cs = cos(h.s.rot), sn = sin(h.s.rot);
    vec2 q = vec2(cs * lp.x - sn * lp.z, sn * lp.x + cs * lp.z);
    // Growth stripes of a clam shell: fine, gently curved, uneven bands.
    float u = q.y + 0.09 * q.x * q.x + 0.04 * lp.y;
    float ph = u / 0.05 + 1.6 * vnoise(vec3(q.x * 1.5, u * 4.0, h.s.rot));
    float band = pow(0.5 + 0.5 * cos(ph * 6.2831853), 3.0);
    float zone = smoothstep(0.25, 0.8, vnoise(vec3(u * 3.0, h.s.rot * 7.0, 0.5)));
    vec3 base = vec3(0.80, 0.785, 0.74) * (0.97 + 0.06 * hash1(h.s.rot * 91.0));
    m.alb = mix(base, vec3(0.64, 0.65, 0.64), band * (0.16 + 0.45 * zone));
    m.rough = 0.11;
    m.f0 = 0.05;
    if (detail) m.n = normalize(m.n + bumpNoise(lp + h.s.rot, 18.0) * 0.008);
    if (h.n.y > 0.3) applyDecal(m, p);
  }
  return m;
}

vec3 lightHit(vec3 ro, vec3 rd) {
  float dn = dot(rd, L_N);
  if (dn >= 0.0) return vec3(0);
  float t = dot(L_POS - ro, L_N) / dn;
  if (t <= 0.0) return vec3(0);
  vec3 q = ro + rd * t - L_POS;
  vec2 uv = vec2(dot(q, normalize(L_U)) / length(L_U), dot(q, normalize(L_V)) / length(L_V));
  vec2 e = smoothstep(1.0, 0.8, abs(uv));
  return L_RAD * e.x * e.y;
}

// A warm, quiet playing room: pale ceiling, wood-and-paper walls, tatami below.
vec3 env(vec3 ro, vec3 rd, bool withLight) {
  vec3 c = mix(vec3(0.07, 0.055, 0.035), vec3(0.15, 0.115, 0.08), smoothstep(-0.35, 0.05, rd.y));
  c = mix(c, vec3(0.26, 0.215, 0.165), smoothstep(0.25, 0.85, rd.y));
  vec3 wd = normalize(vec3(0.85, 0.22, 0.3));
  c += vec3(0.42, 0.34, 0.24) * smoothstep(0.55, 0.9, dot(rd, wd)) * smoothstep(-0.05, 0.15, rd.y);
  if (uBackground == 1) c *= 1.7;
  if (withLight) c += lightHit(ro, rd);
  return c;
}

vec3 directDiffuse(vec3 p, vec3 gn, Mat m) {
  vec3 lp = L_POS + L_U * (2.0 * rnd() - 1.0) + L_V * (2.0 * rnd() - 1.0);
  vec3 L = lp - p; float d2 = dot(L, L); float d = sqrt(d2); L /= d;
  float cosL = -dot(L, L_N);
  float nl = dot(m.n, L);
  if (cosL <= 0.0 || nl <= 0.0 || dot(gn, L) <= 0.0) return vec3(0);
  Hit s = trace(p + gn * 2e-3, L);
  if (s.t < d) return vec3(0);
  float area = 4.0 * length(L_U) * length(L_V);
  return L_RAD * m.alb / PI * nl * cosL * area / d2;
}

vec3 basis(vec3 n, float x, float y, float z) {
  vec3 t = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0)));
  return normalize(t * x + cross(n, t) * y + n * z);
}
vec3 cosineDir(vec3 n) { float u = rnd(), a = 6.2831853 * rnd(), r = sqrt(u); return basis(n, r * cos(a), r * sin(a), sqrt(1.0 - u)); }
vec3 ggxHalf(vec3 n, float rough) {
  float a = rough * rough, u = rnd(), ph = 6.2831853 * rnd();
  float ct = sqrt((1.0 - u) / (1.0 + (a * a - 1.0) * u)), st = sqrt(1.0 - ct * ct);
  return basis(n, st * cos(ph), st * sin(ph), ct);
}

vec3 secondary(Hit h, vec3 rd) {
  if (h.m == 0) return vec3(0);
  Mat m = material(h, 0.05, false);
  vec3 c = directDiffuse(h.p, h.n, m) + m.alb * vec3(0.2, 0.165, 0.12) * (uBackground == 1 ? 1.7 : 1.0);
  vec3 r = reflect(rd, m.n);
  float nv = max(dot(m.n, -rd), 0.0);
  float F = m.f0 + (1.0 - m.f0) * pow(1.0 - nv, 5.0);
  return c + F * env(h.p, r, true) * (1.0 - m.rough);
}

vec3 radiance(vec3 ro, vec3 rd, float foot, out float covered) {
  Hit h = trace(ro, rd);
  covered = h.m == 0 || h.m == 3 ? 0.0 : 1.0;
  if (h.m == 0) return uBackground == 2 ? vec3(0) : env(ro, rd, true);
  Mat m = material(h, foot * h.t, true);
  vec3 v = -rd, n = m.n;
  if (dot(n, v) < 0.02) n = normalize(n + v * (0.02 - dot(n, v)));
  float nv = max(dot(n, v), 1e-3);
  float F = m.f0 + (1.0 - m.f0) * pow(1.0 - nv, 5.0);
  vec3 o = h.p + h.n * 2e-3;
  vec3 col = (1.0 - F) * directDiffuse(h.p, h.n, m);
  // Trace one bounce per sample, diffuse or glossy, chosen by how much each matters here,
  // and divide by the chance of choosing it so the mean is unchanged. Tracing both cost
  // twice the rays for little less noise. The floor keeps glossy highlights converging.
  float diffuseWeight = (1.0 - F) * dot(m.alb, vec3(0.2126, 0.7152, 0.0722));
  float glossyWeight = max(F, m.f0);
  float pGlossy = clamp(glossyWeight / (diffuseWeight + glossyWeight), 0.25, 0.85);
  if (rnd() >= pGlossy) {
    vec3 dd = cosineDir(n);
    if (dot(dd, h.n) > 0.0) {
      Hit h2 = trace(o, dd);
      col += (1.0 - F) * m.alb * (h2.m == 0 ? env(o, dd, false) : secondary(h2, dd)) / (1.0 - pGlossy);
    }
  } else {
    vec3 hv = ggxHalf(n, m.rough);
    vec3 l = reflect(rd, hv);
    float nl = dot(n, l);
    if (nl > 0.0 && dot(l, h.n) > 0.0) {
      float nh = max(dot(n, hv), 1e-4), vh = max(dot(v, hv), 1e-4);
      float k = m.rough * m.rough * 0.5;
      float G = nl / (nl * (1.0 - k) + k) * nv / (nv * (1.0 - k) + k);
      float Fh = m.f0 + (1.0 - m.f0) * pow(1.0 - vh, 5.0);
      Hit h3 = trace(o, l);
      col += Fh * G * vh / (nh * nv) * (h3.m == 0 ? env(o, l, true) : secondary(h3, l)) / pGlossy;
    }
  }
  return col;
}

void main() {
  L_N = normalize(-L_POS);
  L_U = normalize(cross(L_N, vec3(0, 1, 0))) * 60.0;
  L_V = cross(normalize(L_U), L_N) * 45.0;
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  vec4 prev = texelFetch(uAccum, pixel, 0);
  float prevCover = texelFetch(uCoverage, pixel, 0).r;
  bool fresh = uResetAll;
  for (int i = 0; i < 16; i++) {
    if (i >= uResetCount) break;
    vec4 r = uReset[i];
    if (gl_FragCoord.x >= r.x && gl_FragCoord.x <= r.z && gl_FragCoord.y >= r.y && gl_FragCoord.y <= r.w) fresh = true;
  }
  if (fresh) { prev = vec4(0); prevCover = 0.0; }
  // Skip the blocks outside this pass's share; they keep their current mean. Whole 8x8 blocks
  // keep neighbouring GPU threads together. Restarted pixels are always traced, so they never
  // show up empty.
  ivec2 block = pixel >> 3;
  if (!fresh && uStride > 1 && (block.x + block.y * 7) % uStride != uPhase) {
    outAccum = prev;
    outCoverage = vec4(prevCover, 0.0, 0.0, 1.0);
    return;
  }

  seed = pcg(uint(pixel.x) * 1973u + uint(pixel.y) * 9277u + uint(uFrame) * 26699u);
  vec2 px = gl_FragCoord.xy + vec2(rnd(), rnd()) - 0.5;
  vec2 ndc = (px / uRes) * 2.0 - 1.0 - uShift;
  ndc.x *= uRes.x / uRes.y;
  vec3 dir = normalize(uCamRot * vec3(ndc * uTanHalf, -1.0));
  vec3 ro = uCamPos;
  if (uAperture > 0.0) {
    vec3 fwd = uCamRot * vec3(0, 0, -1);
    vec3 fp = ro + dir * (uFocus / dot(dir, fwd));
    float r = sqrt(rnd()) * uAperture, a = 6.2831853 * rnd();
    ro += uCamRot * vec3(cos(a) * r, sin(a) * r, 0.0);
    dir = normalize(fp - ro);
  }
  float covered;
  vec3 c = radiance(ro, dir, 2.0 * uTanHalf / uRes.y, covered);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (lum > 24.0) c *= 24.0 / lum;
  float n = prev.a + 1.0;
  outAccum = vec4(mix(prev.rgb, c, 1.0 / n), n);
  outCoverage = vec4(mix(prevCover, covered, 1.0 / n), 0.0, 0.0, 1.0);
}
`;

// Renders the board top's wood once, into a texture the tracer samples. Each texel averages
// four jittered points, as refinement would. rgb: square root of the albedo (more precision
// in the dark latewood); a: how much latewood, which sets the roughness.
export const woodShader = `#version 300 es
precision highp float;
uniform vec2 uSize;
out vec4 outWood;
const float HX = 21.2, HZ = 22.75;
${woodSource}
void main() {
  vec3 sum = vec3(0);
  float lateSum = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 q = (gl_FragCoord.xy + vec2(float(i & 1), float(i >> 1)) * 0.5 - 0.25) / uSize;
    float late;
    sum += kaya(vec3((q.x - 0.5) * 2.0 * HX, 0.0, (q.y - 0.5) * 2.0 * HZ), late);
    lateSum += late;
  }
  outWood = vec4(sqrt(sum * 0.25), lateSum * 0.25);
}
`;

// Renders the table around the board once, like the wood. rgb: square root of the albedo.
export const tableShader = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uHalf;
uniform int uBackground;
out vec4 outTable;
${woodSource}
void main() {
  vec3 sum = vec3(0);
  for (int i = 0; i < 4; i++) {
    vec2 q = (gl_FragCoord.xy + vec2(float(i & 1), float(i >> 1)) * 0.5 - 0.25) / uSize;
    sum += tableAt(vec3((q.x - 0.5) * 2.0 * uHalf, -5.0, (q.y - 0.5) * 2.0 * uHalf), uBackground);
  }
  outTable = vec4(sqrt(sum * 0.25), 1.0);
}
`;

export const displayShader = `#version 300 es
precision highp float;
uniform sampler2D uAccum;
uniform sampler2D uCoverage;
uniform float uExposure;
uniform bool uTransparent;
out vec4 outColor;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uAccum, p, 0);
  float alpha = uTransparent ? clamp(texelFetch(uCoverage, p, 0).r, 0.0, 1.0) : 1.0;
  // Uncovered samples add no light, so the mean is premultiplied by coverage.
  vec3 c = alpha > 0.0 ? a.rgb / alpha : vec3(0);
  vec3 o = srgb(aces(c * uExposure));
  float d = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  outColor = vec4((o + (d - 0.5) / 255.0) * alpha, alpha);
}
`;
