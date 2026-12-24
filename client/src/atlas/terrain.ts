// 论文地形：把每一年论文的密集程度变成山的高度。
// 每篇论文的权重 = 1 / 所在会议当年的篇数，再对五个会议取平均（与区域冷热同一套口径），
// 所以每一年的总量相等，某处升高就意味着别处降低。
import { CONF_ORDER } from '../conf'
import { confIndex, counted } from './data'
import type { Atlas } from './data'

export const GRID = 256
/** 地形覆盖的范围，比论文所在的 [-1, 1] 略大，让山脚自然落到零 */
export const EXTENT = 1.12
/** 最高峰的高度（世界坐标） */
export const PEAK = 5.2
/** 高度拉伸：大于 1 时山峰更突出，平地更平 */
const STRETCH = 1.35

export interface Terrain {
  /** 每年一张高度图，最后再加一张多年平均 */
  height: Float32Array[]
  /** 按会议构成混合的颜色，与星点同色 */
  conf: Uint8Array
  /** 按区域冷热混合的颜色 */
  heat: Uint8Array
}

function blur(src: Float32Array, sigma: number): Float32Array {
  const N = GRID, r = Math.ceil(sigma * 2.6), k = new Float32Array(r * 2 + 1)
  let sum = 0
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma))
  for (let i = 0; i < k.length; i++) k[i] /= sum
  const mid = new Float32Array(N * N), out = new Float32Array(N * N)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = src[y * N + x]
    if (!v) continue
    for (let i = Math.max(-r, -x); i <= Math.min(r, N - 1 - x); i++) mid[y * N + x + i] += v * k[i + r]
  }
  for (let y = 0; y < N; y++) for (let i = Math.max(-r, -y); i <= Math.min(r, N - 1 - y); i++) {
    const w = k[i + r], a = y * N, b = (y + i) * N
    for (let x = 0; x < N; x++) out[b + x] += mid[a + x] * w
  }
  return out
}

export function buildTerrain(a: Atlas, conf: number[][], heat: number[][]): Terrain {
  const N = GRID, cell = (2 * EXTENT) / N
  const at = (i: number) => {
    const x = Math.min(N - 1, ((a.xy[i * 2] + EXTENT) / cell) | 0), y = Math.min(N - 1, ((a.xy[i * 2 + 1] + EXTENT) / cell) | 0)
    return y * N + x
  }
  // 一卷论文算进哪些年：自己那年，以及同一会议还没出会议录、暂时沿用它的那些年
  const Y = a.years.length, used = a.counts.map((_, v) => a.basis.flatMap((b, w) => (b === v ? [w % Y] : [])))
  const years = a.years.map(() => new Float32Array(N * N))
  const tint = Array.from({ length: 6 }, () => new Float32Array(N * N))
  for (let i = 0; i < a.n; i++) {
    const p = at(i)
    const v = a.vol[i]
    if (counted(v, a.tier[i])) for (const y of used[v]) years[y][p] += 1 / (CONF_ORDER.length * a.weighed[v])
    const c = conf[confIndex(v)], h = heat[a.region[i]]
    for (let k = 0; k < 3; k++) { tint[k][p] += c[k]; tint[k + 3][p] += h[k] }
  }

  const dens = years.map(y => {
    const fine = blur(y, .036 / cell), broad = blur(y, .1 / cell)
    return fine.map((v, i) => v * .76 + broad[i] * .24)
  })
  let max = 0
  for (const d of dens) for (const v of d) if (v > max) max = v
  const lift = (v: number) => Math.pow(v / max, STRETCH) * PEAK
  const height = dens.map(d => d.map(lift))
  height.push(new Float32Array(N * N).map((_, p) => lift(dens.reduce((sum, d) => sum + d[p], 0) / Y)))

  const colour = (rgb: Float32Array[]) => {
    const soft = rgb.map(c => blur(c, .03 / cell)), out = new Uint8Array(N * N * 4)
    for (let p = 0; p < N * N; p++) {
      const top = Math.max(soft[0][p], soft[1][p], soft[2][p], 1e-9), mean = (soft[0][p] + soft[1][p] + soft[2][p]) / 3
      // 几种颜色混在一起会发灰，拉开饱和度再归一到同样的亮度
      for (let k = 0; k < 3; k++) out[p * 4 + k] = Math.max(0, Math.min(255, (mean + (soft[k][p] - mean) * 1.5) / (mean + (top - mean) * 1.5) * 235))
      out[p * 4 + 3] = 255
    }
    return out
  }
  return { height, conf: colour(tint.slice(0, 3)), heat: colour(tint.slice(3)) }
}

/** 地形高度，x、y 为星图坐标（-1..1）。与着色器里的双线性取样一致 */
export function sampleHeight(h: Float32Array, x: number, y: number): number {
  const N = GRID
  const u = Math.max(0, Math.min(N - 1.001, ((x + EXTENT) / (2 * EXTENT)) * N - .5)), v = Math.max(0, Math.min(N - 1.001, ((y + EXTENT) / (2 * EXTENT)) * N - .5))
  const i = u | 0, j = v | 0, fx = u - i, fy = v - j, p = j * N + i
  const a = h[p] + (h[p + 1] - h[p]) * fx, b = h[p + N] + (h[p + N + 1] - h[p + N]) * fx
  return a + (b - a) * fy
}

/** 每个区域在地形上的山顶：本区论文里地势最高、且周围多数是本区论文的位置 */
export function findSummits(a: Atlas, height: Float32Array[]): { x: number; y: number }[] {
  const { n, xy, region, regions } = a, S = 60
  const cell = (v: number) => Math.min(S - 1, ((v * .5 + .5) * S) | 0)
  const all = new Uint16Array(S * S), own = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const c = cell(xy[i * 2 + 1]) * S + cell(xy[i * 2]), k = c * 256 + region[i]
    all[c]++
    own.set(k, (own.get(k) || 0) + 1)
  }
  const best = regions.map(r => ({ x: r.x, y: r.y, s: -1 }))
  for (let i = 0; i < n; i++) {
    const c = cell(xy[i * 2 + 1]) * S + cell(xy[i * 2]), x = xy[i * 2], y = xy[i * 2 + 1]
    const pure = (own.get(c * 256 + region[i]) || 0) / all[c]
    if (pure < .5) continue
    let top = 0
    for (let y2 = 0; y2 < a.years.length; y2++) top = Math.max(top, sampleHeight(height[y2], x, y))
    const s = top * pure, b = best[region[i]]
    if (s > b.s) { b.s = s; b.x = x; b.y = y }
  }
  return best
}

const HEAD = `#version 300 es
precision highp float;
uniform sampler2D uH;
float H(vec2 p) { return texture(uH, p / ${(EXTENT * 2).toFixed(2)} + .5).r; }
`

export const LAND_VERT = `${HEAD}
uniform mat4 uVP;
uniform vec2 uShift, uZ;
uniform float uRelief, uWorld;
out vec2 vP;
out float vW;
void main() {
  vP = (vec2(gl_VertexID % ${GRID}, gl_VertexID / ${GRID}) / ${(GRID - 1).toFixed(1)} * 2. - 1.) * ${EXTENT.toFixed(2)};
  vec4 c = uVP * vec4(vP * uWorld, H(vP) * uRelief, 1.);
  c.xy += uShift * c.w;
  vW = c.w;
  c.z = uZ.x * c.w + uZ.y;
  gl_Position = c;
}`

export const LAND_FRAG = `${HEAD}
in vec2 vP;
in float vW;
out vec4 o;
uniform sampler2D uConf, uHeatTex;
uniform float uRelief, uHeat, uWorld, uRef, uDim, uTime, uDpr;
uniform vec3 uEye;
uniform vec4 uPulse;
const float CELL = ${((EXTENT * 2) / GRID).toFixed(6)};
// 三次 B 样条取样：等高线放大后仍是圆滑的曲线，看不出网格
float smoothH(vec2 p) {
  vec2 t = p / CELL + ${(GRID / 2).toFixed(1)} - .5, f = fract(t);
  t -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6., w2 = 1. - w0 - w1 - w3;
  vec2 a = w0 + w1, b = w2 + w3, ta = (t - .5 + w1 / a) , tb = (t + 1.5 + w3 / b);
  const float S = 1. / ${GRID.toFixed(1)};
  return mix(mix(texture(uH, vec2(tb.x, tb.y) * S).r, texture(uH, vec2(ta.x, tb.y) * S).r, a.x), mix(texture(uH, vec2(tb.x, ta.y) * S).r, texture(uH, vec2(ta.x, ta.y) * S).r, a.x), a.y);
}
float contour(float lv, float width) {
  float fw = fwidth(lv);
  float d = abs(fract(lv - .5) - .5) / max(fw, 1e-5);
  return (1. - smoothstep(width * .35, width + .55, d)) * (1. - smoothstep(.22, .62, fw));
}
void main() {
  float h = smoothH(vP);
  float cover = smoothstep(.012, .11, h) * smoothstep(0., .35, uRelief);
  if (cover < .01) discard;
  vec2 e = vec2(CELL * 1.2, 0.);
  vec2 g = vec2(H(vP + e.xy) - H(vP - e.xy), H(vP + e.yx) - H(vP - e.yx)) / (2. * e.x * uWorld) * uRelief;
  vec3 n = normalize(vec3(-g, 1.));
  vec3 at = vec3(vP * uWorld, h * uRelief), v = normalize(uEye - at);
  vec2 uv = vP / ${(EXTENT * 2).toFixed(2)} + .5;
  vec3 tint = mix(texture(uConf, uv).rgb, texture(uHeatTex, uv).rgb, uHeat);
  float top = h / ${PEAK.toFixed(1)};
  float moon = max(0., dot(n, normalize(vec3(-.5, .45, .55))));
  float rim = pow(1. - max(0., dot(n, v)), 3.);
  // 山体近乎全黑，只由月光和边缘光勾出体积
  vec3 col = tint * (.010 + .085 * moon * moon) + tint * rim * (.05 + .2 * top);
  float lv = h * 5.6;
  float fine = contour(lv, .55 * uDpr), bold = contour(lv / 5., .95 * uDpr);
  // 一圈光沿着等高线从山脚爬到山顶
  float climb = exp(-pow((top - fract(uTime * .07) * 1.25) * 11., 2.));
  float ring = uPulse.w * exp(-pow((length(at.xy - uPulse.xy) - uPulse.z) * 1.5, 2.));
  col += tint * fine * (.13 + .62 * top + climb * .5 + ring * 1.8);
  col += mix(tint, vec3(1.), .25 + .4 * top) * bold * (.26 + .95 * top + climb * .6 + ring * 2.4);
  col += tint * ring * .16;
  col += mix(tint, vec3(1.), .5) * smoothstep(.55, 1., top) * .16;
  // 海岸线
  col += tint * (1. - smoothstep(0., 1.6 * uDpr, abs(h - .06) / max(fwidth(h), 1e-5))) * .5;
  col *= uDim * clamp(1.55 - vW / uRef * .72, .12, 1.15);
  o = vec4(col * cover, cover);
}`
