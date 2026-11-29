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

// Quarter-sawn kaya in a light honey tan: fine, low-contrast straight grain on top, a few faint
// darker streaks, curved rings on the ends.
vec3 kaya(vec3 p, out float late) {
  float warp = fbm(vec3(p.x * 0.05, p.y * 0.05, p.z * 0.014)) - 0.5;
  float r = length(p.xy - vec2(-78.0, -2.5)) + warp * 3.0 + (vnoise(p * vec3(0.4, 0.4, 0.03)) - 0.5) * 0.3;
  float ph = r / 0.21 + 4.0 * fbm(vec3(r * 0.25, p.z * 0.01, 9.0));
  float idx = floor(ph), fr = fract(ph);
  late = smoothstep(0.5, 0.86, fr) * (1.0 - smoothstep(0.9, 1.0, fr)) * (0.3 + 0.7 * hash1(idx));
  float fib = fbm(p * vec3(18.0, 18.0, 0.35));
  float pore = smoothstep(0.82, 0.95, vnoise(p * vec3(60.0, 60.0, 3.0)));
  // About one ring in thirty darkens into a thin streak that wanders with the warp.
  float streak = step(0.9, hash1(idx * 3.7 + 11.0)) * smoothstep(0.35, 0.6, fr) * (1.0 - smoothstep(0.75, 0.95, fr));
  vec3 c = mix(vec3(0.30, 0.182, 0.114), vec3(0.19, 0.105, 0.062), late * 0.85);
  c *= (0.96 + 0.06 * fib - 0.04 * pore) * (1.0 - 0.35 * streak);
  return c * (0.88 + 0.24 * fbm(p * vec3(0.5, 0.5, 0.02)));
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
// A smaller light, lower and off to one side, so stones shade across their faces and cast a
// shadow beside them, not hidden underneath. Its radiance keeps the board's irradiance as before.
const vec3 L_POS = vec3(-75.0, 95.0, -65.0);
const vec2 L_HALF = vec2(40.0, 30.0);
const vec3 L_RAD = vec3(3.3, 2.75, 2.05) * 3.65;
vec3 L_N, L_U, L_V;

// Nothing here is random. Each pixel's k-th sample (see sampleIndex) takes its sub-pixel
// offset and lens point from evenly spread sequences shared by every pixel, so the first
// samples give a clean, slightly aliased picture that only sharpens; there's no grain to
// average away. k counts this pixel's own samples, so a restarted area starts its sequences
// from the beginning, like the first frame, and settles the same way.
int pixelSample;
int sampleIndex() { return pixelSample; }
vec2 r2(int k, vec2 a) { return fract(0.5 + a * float(k)); }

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
    s.c = uPreview.z; s.ghost = true; t = vec4(0);
  } else {
    s.c = t.r > 0.75 ? 2 : 1;
  }
  // Black slate is cut slightly larger so both colours look the same size.
  s.r = (s.c == 1 ? 1.11 : 1.095) * uScale;
  s.h = (s.c == 1 ? 0.47 : 0.44) * uScale;
  vec2 g = vec2(ij) - mid();
  s.p = vec3(g.x * uSpacing.x, 0.0, g.y * uSpacing.y);
  s.rot = t.a * 6.2831853;
  return true;
}

vec2 sphere(vec3 ro, vec3 rd, vec3 c, float R) {
  vec3 oc = ro - c; float b = dot(oc, rd); float q = dot(oc, oc) - R * R;
  float d = b * b - q; if (d < 0.0) return vec2(1e9, -1e9);
  d = sqrt(d); return vec2(-b - d, -b + d);
}

// A stone is a lens, the intersection of two spheres, with a softened rim. The top is domed
// higher than the hidden underside, within the same total thickness 2h, so from above the
// light shades across the whole face rather than only at the rim.
float lens(vec3 ro, vec3 rd, Stone s, out vec3 n) {
  float hu = 1.3 * s.h, hl = 2.0 * s.h - hu;
  float Ru = (s.r * s.r + hu * hu) / (2.0 * hu), Rl = (s.r * s.r + hl * hl) / (2.0 * hl);
  vec3 cu = s.p + vec3(0.0, 2.0 * s.h - Ru, 0.0);
  vec3 cl = s.p + vec3(0.0, Rl, 0.0);
  vec2 a = sphere(ro, rd, cu, Ru), b = sphere(ro, rd, cl, Rl);
  float tn = max(a.x, b.x), tf = min(a.y, b.y);
  if (tn > tf || tn < 1e-4) return 1e9;
  vec3 x = ro + rd * tn;
  float k = smoothstep(-0.09 * uScale, 0.09 * uScale, x.y - s.p.y - hl);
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
      // The preview stone is half there: in a checkerboard of pixels that swaps every sample,
      // rays pass through it. The first sample already shows it half there, not solid or gone.
      ivec2 fc = ivec2(gl_FragCoord.xy);
      if (s.ghost && ((sampleIndex() + fc.x + fc.y) & 1) == 1) continue;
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

// wrap: how far light reaches past the lit side, for shell that lets some light in.
struct Mat { vec3 alb; float rough; float f0; vec3 n; float wrap; };

// Lacquer grid lines and star points, antialiased to the pixel footprint.
float ink(vec2 xz, float foot, bool detail) {
  float m0 = mid(), end = float(uSize - 1);
  vec2 g = xz / uSpacing + m0;
  vec2 gi = clamp(floor(g + 0.5), 0.0, end);
  vec2 c = (gi - m0) * uSpacing;
  vec2 d = abs(xz - c);
  float fw = max(foot, 0.004);
  float hw = 0.045 + (detail ? (vnoise(vec3(xz * 3.0, 1.0)) - 0.5) * 0.004 : 0.0);
  vec2 ext = m0 * uSpacing + 0.045;
  float v = clamp((hw - d.x) / fw + 0.5, 0.0, 1.0) * clamp((ext.y - abs(xz.y)) / fw + 0.5, 0.0, 1.0);
  float h = clamp((hw - d.y) / fw + 0.5, 0.0, 1.0) * clamp((ext.x - abs(xz.x)) / fw + 0.5, 0.0, 1.0);
  float m = max(v, h);
  float inset = uSize == 9 ? 2.0 : 3.0;
  bool sx = gi.x == inset || gi.x == m0 || gi.x == end - inset;
  bool sy = gi.y == inset || gi.y == m0 || gi.y == end - inset;
  bool skip = uSize == 9 && ((gi.x == m0) != (gi.y == m0));
  if (sx && sy && !skip) m = max(m, clamp((0.15 - length(xz - c)) / fw + 0.5, 0.0, 1.0));
  return m * (detail ? 0.95 + 0.04 * vnoise(vec3(xz * 40.0, 2.0)) : 0.97);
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
  Mat m; m.n = h.n; m.f0 = 0.04; m.rough = 0.5; m.alb = vec3(0.5); m.wrap = 0.0;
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
    m.rough = 0.6 - 0.06 * late;
    float rb = 0.35;
    if (h.m == 1) {
      float ex = HX - abs(p.x), ez = HZ - abs(p.z);
      if (ex < rb) { float u = 1.0 - ex / rb; m.n = normalize(m.n * sqrt(1.0 - u * u) + vec3(sign(p.x), 0, 0) * u); }
      if (ez < rb) { float u = 1.0 - ez / rb; m.n = normalize(m.n * sqrt(1.0 - u * u) + vec3(0, 0, sign(p.z)) * u); }
      float k = ink(p.xz, foot, detail);
      m.alb = mix(m.alb, vec3(0.014, 0.01, 0.007), k);
      m.rough = mix(m.rough, 0.5, k);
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
    m.alb = vec3(0.011, 0.011, 0.012) * (0.95 + 0.1 * vnoise(lp * 8.0 + h.s.rot));
    m.rough = 0.38 + 0.05 * vnoise(lp * 5.0 + h.s.rot * 3.0);
    m.f0 = 0.045;
    if (detail) m.n = normalize(m.n + bumpNoise(lp + h.s.rot, 14.0) * 0.004);
    if (h.n.y > 0.3) applyDecal(m, p);
  } else if (h.m == 5) {
    vec3 lp = (p - h.s.p) / uScale;
    float cs = cos(h.s.rot), sn = sin(h.s.rot);
    vec2 q = vec2(cs * lp.x - sn * lp.z, sn * lp.x + cs * lp.z);
    // Clam shell: each stone is cut from a different part of a shell, so its growth lines run
    // across the face at their own angle, bowed like the shell's edge, with their own spacing.
    float r1 = hash1(h.s.rot * 91.0), r2 = hash1(h.s.rot * 37.0 + 5.0);
    float u = q.y + (0.06 + 0.08 * r2) * q.x * q.x + 0.04 * lp.y;
    float ph = u / (0.035 + 0.02 * r1) + 1.4 * vnoise(vec3(q.x * 1.2, u * 3.0, h.s.rot));
    // Fine lines, softened to their average once they're finer than this sample's footprint.
    float fine = smoothstep(0.55, 1.0, 0.5 + 0.5 * cos(ph * 6.2831853));
    float aa = clamp((foot / uScale / (0.035 + 0.02 * r1) - 0.5) * 2.0, 0.0, 1.0);
    fine = mix(fine, 0.2, aa);
    // Broader bands where the lines crowd together, a few millimetres wide, still visible on
    // a small board.
    float zone = smoothstep(0.3, 0.75, vnoise(vec3(u * 4.5, q.x * 0.6, h.s.rot * 7.0)));
    float line = fine * (0.35 + 0.65 * zone);
    // Milky white, from slightly creamy to slightly cool from stone to stone; the lines are a
    // touch greyer.
    vec3 base = mix(vec3(0.66, 0.65, 0.62), vec3(0.62, 0.645, 0.68), r1) * (0.97 + 0.06 * r2);
    m.alb = base * mix(vec3(1.0), vec3(0.86, 0.875, 0.89), 0.75 * zone) * mix(vec3(1.0), vec3(0.86, 0.87, 0.88), line);
    // Polished to a pearly sheen; the lines are a little less glossy, so they catch the
    // highlight.
    m.rough = 0.12 + 0.07 * line;
    m.f0 = 0.05;
    m.wrap = 0.25;
    if (detail) {
      // Faint ridges along the lines.
      float ridge = cos(ph * 6.2831853) * (1.0 - aa);
      vec3 across = vec3(-sn, 0.0, cs);
      m.n = normalize(m.n + across * ridge * 0.012);
    }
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
  // A round lamp, so its reflection in polished stones is round.
  return L_RAD * smoothstep(1.0, 0.9, length(uv));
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

// The lamp seen from p: direction to its centre, the solid angle it fills, its angular
// radius, and its distance.
vec3 lampDir(vec3 p, out float omega, out float ang, out float dist) {
  vec3 L = L_POS - p; dist = length(L); L /= dist;
  omega = PI * L_HALF.x * L_HALF.y * max(-dot(L, L_N), 0.0) / (dist * dist);
  ang = sqrt(omega / PI);
  return L;
}

// Share of a disc of angular radius a covered by a disc of radius b whose centre is c away.
float discCover(float a, float b, float c) {
  if (c >= a + b) return 0.0;
  if (c <= abs(a - b)) return min(1.0, (b * b) / (a * a));
  float a2 = a * a, b2 = b * b, c2 = c * c;
  float lens = a2 * acos(clamp((c2 + a2 - b2) / (2.0 * c * a), -1.0, 1.0))
             + b2 * acos(clamp((c2 + b2 - a2) / (2.0 * c * b), -1.0, 1.0))
             - 0.5 * sqrt(max((a + b - c) * (c + a - b) * (c - a + b) * (a + b + c), 0.0));
  return clamp(lens / (PI * a2), 0.0, 1.0);
}

// Lamp light and room light reaching p past the nearby stones, worked out directly as Red
// Carpet Goban does, not sampled. vis: share of the lamp not hidden by a stone, each stone
// counted as a disc the size of its outline seen from the lamp's direction. ao: share of room
// light not blocked by stones close by, each counted as a sphere. self: the stone p is on.
void stoneShade(vec3 p, vec3 n, vec3 L, float ang, vec3 self, out float vis, out float ao) {
  vis = 1.0; ao = 1.0;
  vec2 g = p.xz / uSpacing + mid();
  ivec2 base = ivec2(floor(g + 0.5));
  float e = clamp(L.y, 0.0, 1.0), ce = sqrt(1.0 - e * e);
  for (int dy = -2; dy <= 2; dy++) for (int dx = -2; dx <= 2; dx++) {
    Stone s;
    if (!getStone(base + ivec2(dx, dy), s)) continue;
    if (distance(s.p.xz, self.xz) < 1e-3) continue;
    float weight = s.ghost ? 0.5 : 1.0;
    vec3 c = s.p + vec3(0.0, s.h, 0.0);
    vec3 dc = c - p; float l = length(dc); dc /= l;
    // A lens r wide and 2h thick, seen from elevation e, has an outline r by
    // sqrt(r²e² + h²(1 − e²)); a disc of the same area stands in for it.
    float rad = sqrt(s.r * sqrt(s.r * s.r * e * e + s.h * s.h * ce * ce));
    float sep = acos(clamp(dot(dc, L), -1.0, 1.0));
    vis *= 1.0 - weight * discCover(ang, rad / l, sep);
    float rr = 0.8 * s.r;
    ao *= 1.0 - weight * clamp(max(dot(n, dc), 0.0) * rr * rr / (l * l), 0.0, 1.0);
  }
}

// Share of the lamp the board hides from a point on the table: the line towards the lamp's
// centre crosses the board-top plane at q, and the edge's penumbra widens with distance.
float boardShade(vec3 p, vec3 L, float ang) {
  if (L.y <= 0.0) return 0.0;
  float t = -p.y / L.y;
  vec2 q = p.xz + L.xz * t;
  vec2 d = abs(q) - vec2(HX, HZ);
  float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  float w = max(t * ang, 1e-3);
  return smoothstep(-w, w, sd);
}

vec3 basis(vec3 n, float x, float y, float z) {
  vec3 t = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0)));
  return normalize(t * x + cross(n, t) * y + n * z);
}

// The light bounced off the board top, which lights the undersides of stones.
const vec3 WOOD_AVG = vec3(0.26, 0.155, 0.095);
vec3 E_BOARD = vec3(-1);

// A cosine-spread direction around n, the i-th of 16 fixed ones.
vec3 spread(vec3 n, int i) {
  float u = (float(i) + 0.5) / 16.0, a = float(i) * 2.39996323, r = sqrt(u);
  return basis(n, r * cos(a), r * sin(a), sqrt(1.0 - u));
}
// Light falling on the open board, the same everywhere, so worked out once per pixel at most.
vec3 boardIrradiance() {
  if (E_BOARD.x < 0.0) {
    float omega, ang, dist;
    vec3 L = lampDir(vec3(0), omega, ang, dist);
    vec3 room = vec3(0);
    for (int i = 0; i < 16; i++) room += env(vec3(0), spread(vec3(0, 1, 0), i), false);
    E_BOARD = L_RAD * omega * L.y + room * (PI / 16.0);
  }
  return E_BOARD;
}

// Room light falling on a surface facing n: the room averaged over 16 fixed directions
// spread by cosine, the same directions everywhere, so it varies smoothly. Seen from a stone,
// directions below the board top see the wood instead of the room.
vec3 envIrradiance(vec3 p, vec3 n, bool onBoard) {
  vec3 sum = vec3(0);
  for (int i = 0; i < 16; i++) {
    vec3 d = spread(n, i);
    sum += onBoard && d.y < 0.0 ? WOOD_AVG * boardIrradiance() / PI : env(p, d, false);
  }
  return sum * (PI / 16.0);
}

// Lamp light and room light on a surface, without reflections. room: the room light
// falling on it, for reuse.
vec3 diffuseLight(Hit h, Mat m, out float vis, out vec3 room) {
  float omega, ang, dist;
  vec3 L = lampDir(h.p, omega, ang, dist);
  float ao = 1.0; vis = 1.0;
  bool onBoard = h.m == 1 || h.m >= 4;
  if (onBoard) stoneShade(h.p, m.n, L, ang, h.m >= 4 ? h.s.p : vec3(1e9), vis, ao);
  else if (h.m == 3) vis = boardShade(h.p, L, ang);
  float nl = max((dot(m.n, L) + m.wrap) / (1.0 + m.wrap), 0.0);
  if (dot(h.n, L) <= -m.wrap) nl = 0.0;
  vec3 lamp = L_RAD * omega * nl * vis;
  room = envIrradiance(h.p, m.n, onBoard);
  return m.alb / PI * (lamp + room * ao);
}

vec3 shadeSimple(Hit h, vec3 rd) {
  if (h.m == 0) return env(h.p, rd, false);
  Mat m = material(h, 0.05, false);
  float vis; vec3 room;
  return diffuseLight(h, m, vis, room);
}

// The lamp's highlight in a glossy surface: GGX lit from the point on the lamp nearest the
// reflected ray, with the lobe widened by the lamp's size to keep its energy (Karis 2013).
vec3 lampSpecular(vec3 p, vec3 n, vec3 v, Mat m, float vis) {
  float omega, ang, dist;
  lampDir(p, omega, ang, dist);
  vec3 R = reflect(-v, n), Lc = L_POS - p;
  float radius = sqrt(L_HALF.x * L_HALF.y);
  vec3 ctr = dot(Lc, R) * R - Lc;
  vec3 l = normalize(Lc + ctr * clamp(radius / max(length(ctr), 1e-4), 0.0, 1.0));
  float nl = dot(n, l);
  if (nl <= 0.0) return vec3(0);
  vec3 hv = normalize(l + v);
  float nh = max(dot(n, hv), 0.0), vh = max(dot(v, hv), 1e-4), nv = max(dot(n, v), 1e-3);
  float a = max(m.rough * m.rough, 1e-3);
  float aw = min(a + radius / (2.0 * dist), 1.0);
  float norm = (a / aw) * (a / aw);
  float dd = nh * nh * (a * a - 1.0) + 1.0;
  float D = a * a / (PI * dd * dd);
  float k = m.rough * m.rough * 0.5;
  float G = nl / (nl * (1.0 - k) + k) * nv / (nv * (1.0 - k) + k);
  float Fh = m.f0 + (1.0 - m.f0) * pow(1.0 - vh, 5.0);
  return L_RAD * omega * D * G * Fh / (4.0 * nv) * norm * vis;
}

// Split-sum reflectance of the room for a GGX surface (Karis's fit, after Lazarov).
vec2 envBRDF(float rough, float nv) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a004 + r.zw;
}

vec3 radiance(vec3 ro, vec3 rd, float foot, out float covered) {
  Hit h = trace(ro, rd);
  covered = h.m == 0 || h.m == 3 ? 0.0 : 1.0;
  if (h.m == 0) return uBackground == 2 ? vec3(0) : env(ro, rd, true);
  Mat m = material(h, foot * h.t, true);
  vec3 v = -rd, n = m.n;
  if (dot(n, v) < 0.02) n = normalize(n + v * (0.02 - dot(n, v)));
  m.n = n;
  float nv = max(dot(n, v), 1e-3);
  float F = m.f0 + (1.0 - m.f0) * pow(1.0 - nv, 5.0);
  float vis; vec3 room;
  vec3 col = (1.0 - F) * diffuseLight(h, m, vis, room);
  col += lampSpecular(h.p, n, v, m, vis);
  // The room in the surface: one traced reflection on polished surfaces, fading to the
  // room's average around the normal as the surface gets rougher.
  vec3 R = reflect(rd, n);
  vec3 sharp = vec3(0);
  float traced = 1.0 - smoothstep(0.15, 0.5, m.rough);
  if (traced > 0.0 && dot(R, h.n) > 0.0) {
    Hit h2 = trace(h.p + h.n * 2e-3, R);
    sharp = h2.m == 0 ? env(h.p, R, false) : shadeSimple(h2, R);
  }
  vec3 blurred = room / PI;
  vec2 ab = envBRDF(m.rough, nv);
  col += mix(blurred, sharp, traced) * (m.f0 * ab.x + ab.y);
  return col;
}

const int FRESH_SAMPLES = 4;

/** One sample of this pixel: the k-th sub-pixel offset and lens point. */
vec3 traceSample(int k, out float covered) {
  vec2 px = gl_FragCoord.xy + r2(k, vec2(0.7548776662, 0.5698402910)) - 0.5;
  vec2 ndc = (px / uRes) * 2.0 - 1.0 - uShift;
  ndc.x *= uRes.x / uRes.y;
  vec3 dir = normalize(uCamRot * vec3(ndc * uTanHalf, -1.0));
  vec3 ro = uCamPos;
  if (uAperture > 0.0) {
    vec3 fwd = uCamRot * vec3(0, 0, -1);
    vec3 fp = ro + dir * (uFocus / dot(dir, fwd));
    // Starts at the lens centre, so a restarted area's first samples line up with the
    // settled picture around it.
    vec2 lens = fract(vec2(0.6180339887, 0.4142135624) * float(k));
    float r = sqrt(lens.x) * uAperture, a = 6.2831853 * lens.y;
    ro += uCamRot * vec3(cos(a) * r, sin(a) * r, 0.0);
    dir = normalize(fp - ro);
  }
  vec3 c = radiance(ro, dir, 2.0 * uTanHalf / uRes.y, covered);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (lum > 24.0) c *= 24.0 / lum;
  return c;
}

void main() {
  L_N = normalize(-L_POS);
  L_U = normalize(cross(L_N, vec3(0, 1, 0))) * L_HALF.x;
  L_V = cross(normalize(L_U), L_N) * L_HALF.y;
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

  // A patch restarted around the pointer takes several samples at once, so it shows up already
  // smoothed, with the preview stone half there and the depth of field blurred, matching the
  // settled picture around it. A full restart takes one, to keep that frame quick.
  int count = fresh && !uResetAll ? FRESH_SAMPLES : 1;
  vec3 sum = vec3(0); float cover = 0.0;
  for (int i = 0; i < FRESH_SAMPLES; i++) {
    if (i >= count) break;
    pixelSample = int(prev.a) + i;
    float covered;
    sum += traceSample(sampleIndex(), covered);
    cover += covered;
  }
  float n = prev.a + float(count);
  outAccum = vec4(mix(prev.rgb, sum / float(count), float(count) / n), n);
  outCoverage = vec4(mix(prevCover, cover / float(count), float(count) / n), 0.0, 0.0, 1.0);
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
