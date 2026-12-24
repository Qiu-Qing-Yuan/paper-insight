// 思潮之河：同一批论文沿时间流动。每个研究方向是一条水流，宽度 = 当年平均占比，名次变了就换位置。
// 水流内部的颜色和它自己的多年平均相比：暖色是正在变热，冷色是正在变冷。
import type { Atlas } from './data'

/** 每一年占的长度、整条河的宽度（世界坐标），以及每年取多少个截面 */
export const REACH = 6.6, BREADTH = 14.6, STEPS = 24

export interface Stream { name: string; regions: number[]; share: number[]; rank: number[] }

/** 按大方向汇总成水流 */
export function streamsOf(a: Atlas): Stream[] {
  const map = new Map<string, Stream>()
  a.regions.forEach((r, i) => {
    const name = r.group || r.name
    let s = map.get(name)
    if (!s) map.set(name, s = { name, regions: [], share: a.years.map(() => 0), rank: [] })
    s.regions.push(i)
    r.share.forEach((v, y) => { s!.share[y] += v })
  })
  const list = [...map.values()]
  for (const s of list) s.regions.sort((x, y) => a.regions[y].heat - a.regions[x].heat) // 升温的小方向靠上，顺序固定，水流内部不交叉
  a.years.forEach((_, y) => [...list].sort((p, q) => q.share[y] - p.share[y]).forEach((s, k) => { s.rank[y] = k }))
  return list
}

const ease = (t: number) => { const f = Math.max(0, Math.min(1, (t - .16) / .68)); return f * f * f * (f * (f * 6 - 15) + 10) }

/**
 * 每个小方向在每个截面上的 [中心, 半宽, 高度, 冷热]。focus 是展开的那条水流，-1 表示全景。
 * 展开时用固定的放大倍数，所以它逐年变宽变窄仍然是真实的比例
 */
export function layRiver(a: Atlas, streams: Stream[], focus = -1): Float32Array {
  const Y = a.years.length, R = a.regions.length, cols = Y * STEPS + 1
  const out = new Float32Array(R * cols * 4)
  const S = streams.length, gap = focus < 0 ? .26 : .12
  const big = focus < 0 ? 0 : Math.max(...streams[focus].share), small = focus < 0 ? 0 : Math.max(...streams[focus].share.map(v => 1 - v))
  const scale = (s: number) => (focus < 0 ? BREADTH - gap * (S - 1) : s === focus ? BREADTH * .6 / big : BREADTH * .24 / small)
  const mid = new Float32Array(R * Y), half = new Float32Array(R * Y)
  for (let y = 0; y < Y; y++) {
    const order = streams.map((_, i) => i).sort((p, q) => streams[p].rank[y] - streams[q].rank[y])
    const inner = (s: number) => (s === focus ? .13 : .02)
    const width = (s: number) => streams[s].share[y] * scale(s) + inner(s) * (streams[s].regions.length - 1)
    let top = (order.reduce((n, s) => n + width(s), 0) + gap * (S - 1)) / 2
    for (const s of order) {
      for (const r of streams[s].regions) {
        const w = a.regions[r].share[y] * scale(s)
        mid[r * Y + y] = top - w / 2
        half[r * Y + y] = w / 2
        top -= w + inner(s)
      }
      top -= gap - inner(s)
    }
  }
  streams.forEach(s => s.regions.forEach(r => {
    const share = a.regions[r].share, mean = share.reduce((n, v) => n + v, 0) / Y
    for (let c = 0; c < cols; c++) {
      const u = Math.max(0, Math.min(Y - 1, c / STEPS - .5)), y = Math.min(Math.max(0, Y - 2), Math.floor(u)), f = ease(u - y), z = Math.min(Y - 1, y + 1)
      const mix = (v: ArrayLike<number>, k = 0) => v[k + y] + (v[k + z] - v[k + y]) * f
      const climb = s.rank[y] - s.rank[z] // 正数：名次上升，从别的水流上面越过去；负数：从下面穿过
      const p = (r * cols + c) * 4
      out[p] = mix(mid, r * Y)
      out[p + 1] = mix(half, r * Y)
      out[p + 2] = Math.sin(Math.PI * f) * Math.sign(climb) * Math.min(1.1, .45 + Math.abs(climb) * .22)
      out[p + 3] = Math.max(-1, Math.min(1, Math.log2((mix(share) + 5e-4) / (mean + 5e-4)) / .85))
    }
  }))
  return out
}

/** 冷热色带，与着色器里的 ramp() 一致 */
export const RIVER_GLSL = (Y: number) => `
uniform highp sampler2D uRiver;
uniform vec3 uRamp[3];
uniform float uFront;
const float YEARS = ${Y.toFixed(1)};
vec4 lane(float tau, int r) {
  float c = clamp(tau * ${STEPS.toFixed(1)}, 0., ${(Y * STEPS).toFixed(1)});
  int i = min(int(c), ${Y * STEPS - 1});
  return mix(texelFetch(uRiver, ivec2(i, r), 0), texelFetch(uRiver, ivec2(i + 1, r), 0), c - float(i));
}
float reach(float tau) { return (tau - YEARS * .5) * ${REACH.toFixed(2)}; }
vec3 ramp(float t) { return mix(uRamp[1], t > 0. ? uRamp[2] : uRamp[0], pow(abs(t), .75)); }
`

export const FLOW_VERT = (Y: number, R: number) => `#version 300 es
precision highp float;
uniform mat4 uVP;
uniform vec2 uShift;
uniform float uLane[${R}];
uniform float uTime;
${RIVER_GLSL(Y)}
out vec2 vAt;     // 时间、横向位置（-1..1）
out vec3 vTint;
out float vLit, vHalf;
void main() {
  float tau = float(gl_VertexID >> 1) / ${STEPS.toFixed(1)}, s = float(gl_VertexID & 1) * 2. - 1.;
  vec4 L = lane(tau, gl_InstanceID);
  vec4 c = uVP * vec4(reach(tau), L.x + s * L.y, L.z, 1.);
  c.xy += uShift * c.w;
  vAt = vec2(tau, s);
  vHalf = L.y;
  vTint = ramp(L.w);
  vLit = uLane[gl_InstanceID];
  gl_Position = vec4(c.xy, 0., c.w);
}`

export const FLOW_FRAG = (Y: number) => `#version 300 es
precision highp float;
in vec2 vAt;
in vec3 vTint;
in float vLit, vHalf;
out vec4 o;
uniform float uTime, uFlow, uFront;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float tau = vAt.x, s = vAt.y;
  // 先到的年份先成形；播放时水只流到当前时刻
  float grown = clamp(uFlow * 2.1 - .75 - tau / ${Y.toFixed(1)} * .55, 0., 1.);
  float ahead = uFront - tau;
  grown *= smoothstep(-.02, .05, ahead) * smoothstep(0., .22, tau) * smoothstep(0., .16, ${Y.toFixed(1)} - tau);
  if (grown < .004) discard;
  float side = (1. - abs(s)) / max(fwidth(s), 1e-4);
  float line = smoothstep(1.7, .3, side);
  // 水纹：沿水流方向拉长的亮丝，一直往下游走
  float v = s * vHalf;
  float silk = noise(vec2(tau * 5. - uTime * .22, v * 26.)) * .65 + noise(vec2(tau * 11. - uTime * .4, v * 60. + 9.)) * .35;
  float glint = smoothstep(.56, .9, silk);
  float head = exp(-max(ahead, 0.) * 9.) * step(ahead, YEARS_END);
  vec3 col = vTint * (.045 + .05 * (1. - s * s) + line * .30 + glint * .16 + head * .9);
  o = vec4(col * grown * vLit, (.05 + .06 * line) * grown * vLit);
}`.replace('YEARS_END', `${(Y + .2).toFixed(1)}`)
