// 航线：把「内容最接近的 8 篇」连成一张网，在任意两篇论文之间找一条路，再让镜头沿着它飞过去。
// 每一站都是真实的相似关系，路线不经过任何人工挑选
import type { Atlas, Titles } from './data'
import { confOf, loadNeighbors } from './data'
import { STAR, WORLD } from './engine'
import type { StarEngine } from './engine'

const NEAR = 8
interface Graph { ptr: Uint32Array; to: Uint32Array; cost: Float32Array }
let graph: Promise<Graph> | undefined

function loadGraph(a: Atlas): Promise<Graph> {
  graph ??= loadNeighbors().then(near => {
    // 相似关系当作双向：A 认 B 为近邻，从 B 也能走回 A
    const ptr = new Uint32Array(a.n + 1)
    for (let i = 0; i < a.n; i++) for (let k = 0; k < NEAR; k++) { ptr[i + 1]++; ptr[near[i * NEAR + k] + 1]++ }
    for (let i = 0; i < a.n; i++) ptr[i + 1] += ptr[i]
    const fill = ptr.slice(), to = new Uint32Array(ptr[a.n]), cost = new Float32Array(ptr[a.n])
    for (let i = 0; i < a.n; i++) for (let k = 0; k < NEAR; k++) {
      const j = near[i * NEAR + k]
      // 站数优先；站数相近时选更相似、在星图上跨度更小的
      const c = 1 + k * .06 + Math.hypot(a.xy[i * 2] - a.xy[j * 2], a.xy[i * 2 + 1] - a.xy[j * 2 + 1]) * 2.2
      to[fill[i]] = j; cost[fill[i]++] = c
      to[fill[j]] = i; cost[fill[j]++] = c
    }
    return { ptr, to, cost }
  })
  graph.catch(() => { graph = undefined })
  return graph
}

/** 两篇论文之间的路线（含起点和终点）；没有路时返回空数组 */
export async function findRoute(a: Atlas, from: number, goal: number): Promise<number[]> {
  const { ptr, to, cost } = await loadGraph(a)
  const dist = new Float32Array(a.n).fill(Infinity), prev = new Int32Array(a.n).fill(-1), done = new Uint8Array(a.n)
  // 二叉堆，存 [代价, 编号]
  const keys: number[] = [0], ids: number[] = [from]
  const push = (k: number, v: number) => {
    let i = keys.length
    keys.push(k); ids.push(v)
    while (i) { const p = (i - 1) >> 1; if (keys[p] <= k) break; keys[i] = keys[p]; ids[i] = ids[p]; i = p }
    keys[i] = k; ids[i] = v
  }
  const pop = () => {
    const top = ids[0], k = keys.pop()!, v = ids.pop()!, n = keys.length
    if (n) {
      let i = 0
      for (let c = 1; c < n; c = i * 2 + 1) { if (c + 1 < n && keys[c + 1] < keys[c]) c++; if (keys[c] >= k) break; keys[i] = keys[c]; ids[i] = ids[c]; i = c }
      keys[i] = k; ids[i] = v
    }
    return top
  }
  dist[from] = 0
  while (keys.length) {
    const u = pop()
    if (done[u]) continue
    done[u] = 1
    if (u === goal) break
    for (let e = ptr[u]; e < ptr[u + 1]; e++) {
      const v = to[e], d = dist[u] + cost[e]
      if (d < dist[v]) { dist[v] = d; prev[v] = u; push(d, v) }
    }
  }
  if (goal !== from && prev[goal] < 0) return []
  const route = [goal]
  while (route[0] !== from) route.unshift(prev[route[0]])
  return route
}

const SMALL = new Set('with from that this these those into over under your their more than less when what which does them they between through towards toward across based using beyond without within after before large model models language learning'.split(' '))
/** 把题目拆成片段，标出与上一站题目共有的词 */
export function sharedWords(title: string, before = ''): { text: string; hit: boolean }[] {
  const stem = (w: string) => w.toLowerCase().replace(/(ing|ed|es|s)$/, '')
  const old = new Set((before.match(/[A-Za-z]{4,}/g) || []).filter(w => !SMALL.has(w.toLowerCase())).map(stem))
  return title.split(/([A-Za-z]{4,})/).filter(Boolean).map(text => ({ text, hit: /^[A-Za-z]{4,}$/.test(text) && old.has(stem(text)) }))
}

/** 输入几个词，按标题找论文；中文按区域名，给出那片区域中心的论文 */
export function findPapers(a: Atlas, t: Titles, query: string, max = 6): number[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  if (/[\u4e00-\u9fff]/.test(q)) {
    const out: number[] = []
    a.regions.forEach((r, k) => {
      if (out.length >= max || !r.name.toLowerCase().includes(q)) return
      const best: [number, number][] = []
      for (let i = 0; i < a.n; i++) if (a.region[i] === k) best.push([Math.hypot(a.xy[i * 2] - r.x, a.xy[i * 2 + 1] - r.y) + a.tier[i] * .004, i])
      out.push(...best.sort((x, y) => x[0] - y[0]).slice(0, 3).map(b => b[1]))
    })
    return out.slice(0, max)
  }
  const words = q.split(/\s+/)
  const found: [number, number][] = []
  for (let i = 0; i < a.n; i++) {
    const s = t.lower[i]
    if (!words.every(w => s.includes(w))) continue
    const at = s.indexOf(q)
    // 整句命中、出现得早、题目短、层级高的排前面
    found.push([(at < 0 ? 200 : at) + s.length * .5 + a.tier[i] * 12, i])
  }
  return found.sort((x, y) => x[0] - y[0]).slice(0, max).map(f => f[1])
}

const PER = 36 // 每一段取样的点数
const ease = (u: number) => { const s = u * u * (3 - 2 * u); return s * .82 + u * .18 }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export class Flight {
  /** 已经到达的站（0 是起点） */
  stop = 0
  u = 0
  hold = 0
  /** 三个阶段：先看全程，再起飞，抵达后回到全程 */
  phase: 'survey' | 'fly' | 'done' = 'survey'
  playing = true
  /** 暂停后用户自己转动过视角，镜头不再跟随 */
  free = false
  onStop: ((i: number) => void) | null = null
  /** 看全程时航线已经画出的比例；首页由滚动位置控制 */
  reveal = 0
  /** 为 true 时 reveal 由外部给定，不自动起飞 */
  held = false
  private wait = 2.1
  private yaw = NaN
  private framed = false
  private readonly xs: Float32Array
  private readonly ys: Float32Array
  private readonly dist: number[]

  constructor(private readonly engine: StarEngine, readonly stops: number[]) {
    const { xy } = engine.atlas, P = stops.map(i => [xy[i * 2] * WORLD, xy[i * 2 + 1] * WORLD])
    const n = P.length
    this.xs = new Float32Array((n - 1) * PER + 1)
    this.ys = new Float32Array((n - 1) * PER + 1)
    this.dist = P.slice(1).map((p, i) => Math.hypot(p[0] - P[i][0], p[1] - P[i][1]))
    for (let s = 0; s < this.xs.length; s++) {
      const i = Math.min(n - 2, (s / PER) | 0), u = s / PER - i
      const at = (k: number, c: 0 | 1) => P[clamp(k, 0, n - 1)][c]
      const spline = (c: 0 | 1) => {
        // 张力随段长收紧，长短悬殊的两段之间不会甩出大弯
        const p1 = at(i, c), p2 = at(i + 1, c), len = this.dist[i]
        const m = (k: number) => { const a = this.dist[k - 1] ?? this.dist[k], b = this.dist[k] ?? a; return ((at(k + 1, c) - at(k - 1, c)) / Math.max(.01, a + b)) * len * .7 }
        const m1 = m(i), m2 = m(i + 1), u2 = u * u, u3 = u2 * u
        return (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * p2 + (u3 - u2) * m2
      }
      this.xs[s] = spline(0); this.ys[s] = spline(1)
    }
  }

  get last() { return this.stops.length - 1 }
  private get s() { return Math.min(this.last, this.stop + (this.stop < this.last ? ease(this.u) : 0)) }

  /** 样条上的平面位置，s 的整数部分是第几站 */
  private at(s: number): [number, number] {
    const f = clamp(s, 0, this.last) * PER, i = Math.min(this.xs.length - 2, f | 0), t = f - i
    return [this.xs[i] + (this.xs[i + 1] - this.xs[i]) * t, this.ys[i] + (this.ys[i + 1] - this.ys[i]) * t]
  }
  /** 航线高度：在两站之间拱起，始终高于地面 */
  private high(s: number): number {
    const i = Math.min(this.last - 1, s | 0), u = clamp(s - i, 0, 1), e = this.engine
    const [x0, y0] = this.at(i), [x1, y1] = this.at(i + 1), [x, y] = this.at(s)
    const a = e.groundAt(x0, y0) + .14, b = e.groundAt(x1, y1) + .14
    return Math.max(e.groundAt(x, y) + .16, a + (b - a) * u + Math.sin(Math.PI * u) * Math.min(2.3, .25 + this.dist[i] * .3))
  }

  /** 跳到某一站 */
  jump(i: number) {
    this.stop = clamp(i, 0, this.last)
    this.u = 0
    this.hold = 1.4
    this.phase = 'fly'
    this.playing = true
    this.free = false
    this.arrive()
  }
  /** 画面尺寸变了，重新取景 */
  reframe() { this.framed = false }
  finish() { this.framed = this.free = false; this.stop = this.last; this.u = 0; this.phase = 'done'; this.engine.focusZ = null; this.onStop?.(this.stop) }
  private arrive() {
    const [x, y] = this.at(this.stop)
    this.engine.ripple(x, y)
    this.onStop?.(this.stop)
  }

  /** free：左右留白后的画面比例；sx、sy：画面中心偏移 */
  step(dt: number, view: { sx: number; sy: number; free: number }) {
    const e = this.engine, g = e.goal
    if (!this.held) this.reveal = Math.min(1, this.reveal + dt * .75)
    if (this.phase === 'survey') {
      this.survey(view)
      if (!this.held && this.playing && (this.wait -= dt) < 0) { this.phase = 'fly'; this.hold = 1.5; this.arrive() }
      return
    }
    if (this.phase === 'done') {
      if (!this.framed) { this.framed = true; this.survey(view) }
      return
    }
    if (this.playing) {
      if (this.hold > 0) this.hold -= dt
      else if (this.stop >= this.last) return this.finish()
      else {
        this.u += dt / (2.1 + Math.min(2.6, this.dist[this.stop] * .42))
        if (this.u >= 1) { this.u = 0; this.stop++; this.hold = this.stop === this.last ? 2.6 : 1.25; this.arrive() }
      }
    }
    if (this.free) return
    const s = this.s, [x, y] = this.at(s)
    const a = this.at(s - .06), b = this.at(s + .1)
    const want = Math.atan2(b[0] - a[0], b[1] - a[1])
    if (Number.isNaN(this.yaw)) this.yaw = want
    let turn = (want - this.yaw) % (Math.PI * 2)
    if (turn > Math.PI) turn -= Math.PI * 2
    if (turn < -Math.PI) turn += Math.PI * 2
    this.yaw += turn * (1 - Math.exp(-dt * 1.7))
    const z = this.high(s), arch = this.stop < this.last ? Math.sin(Math.PI * ease(this.u)) * Math.min(4, this.dist[this.stop] * .4) : 0
    // 相机的转角与当前值取最近的一圈，避免绕远
    const around = Math.round((e.cam.yaw - this.yaw) / (Math.PI * 2)) * Math.PI * 2
    Object.assign(g, { x, y, d: 5.2 + arch, pitch: 1.13, yaw: this.yaw + around, sx: 0, sy: .16 })
    e.focusZ = z
  }

  /** 整条航线入画，起点在左、终点在右 */
  private survey({ sx, sy, free }: { sx: number; sy: number; free: number }) {
    const e = this.engine
    e.focusZ = null
    const n = this.xs.length, [ax, ay] = this.at(0), [bx, by] = this.at(this.last)
    const yaw = Math.atan2(-(by - ay), bx - ax), c = Math.cos(yaw), s = Math.sin(yaw)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (let i = 0; i < n; i++) {
      const u = c * this.xs[i] - s * this.ys[i], v = s * this.xs[i] + c * this.ys[i]
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v)
    }
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, aspect = e.width / e.height
    const d = Math.max(9, e.frameRadius((x1 - x0) / 2 + 1.2, aspect * free * .82), e.frameRadius((y1 - y0) / 2 + 1.6, .8))
    const around = Math.round((e.cam.yaw - yaw) / (Math.PI * 2)) * Math.PI * 2
    Object.assign(e.goal, { x: c * mx + s * my, y: -s * mx + c * my, d, pitch: .86, yaw: yaw + around, sx, sy })
  }

  /** 竖幅海报的机位：起点在下、终点在上，整条航线落在标题与站点列表之间 */
  portrait(aspect: number, room: { top: number; bottom: number; height: number }) {
    const e = this.engine, n = this.xs.length, [ax, ay] = this.at(0), [bx, by] = this.at(this.last)
    const yaw = Math.atan2(bx - ax, by - ay) + .42, c = Math.cos(yaw), s = Math.sin(yaw)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (let i = 0; i < n; i++) {
      const u = c * this.xs[i] - s * this.ys[i], v = s * this.xs[i] + c * this.ys[i]
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v)
    }
    const free = 1 - (room.top + room.bottom) / room.height, mx = (x0 + x1) / 2, my = (y0 + y1) / 2
    const d = Math.max(13, e.frameRadius((x1 - x0) / 2 + 1.5, aspect * .8), e.frameRadius((y1 - y0) / 2 * .8 + 1.4, free * .8))
    // 往整片地形的中心挪一点，画面两侧不至于一边空一边满
    return { x: (c * mx + s * my) * .72, y: (-s * mx + c * my) * .86, d, pitch: .84, yaw, sx: 0, sy: (room.bottom - room.top) / room.height }
  }

  /** 各站在画面上的位置 */
  nodes() { return this.stops.map((_, k) => { const [x, y] = this.at(k); return this.engine.project(x, y, this.high(k)) }) }

  draw(ctx: CanvasRenderingContext2D, scale = 1) {
    const e = this.engine, { vol } = e.atlas, n = this.xs.length, head = this.phase === 'fly' ? this.s * PER : this.phase === 'done' ? n : -1
    const upto = this.phase === 'survey' ? this.reveal * n : n
    const tint = this.stops.map(i => STAR[confOf(vol[i])])
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    let from: [number, number, number] | null = null
    for (let i = 0; i < upto; i++) {
      const z = this.high(i / PER), p = e.project(this.xs[i], this.ys[i], z), was = from
      from = p
      if (!was || p[2] < .3 || was[2] < .3) continue
      const gone = i <= head, thick = clamp(11 / p[2], .9, 3.4) * scale
      const veil = i % 3 === 0 && e.hidden(this.xs[i], this.ys[i], z) ? .3 : 1
      const line = (w: number, color: string, alpha: number, cap: CanvasLineCap = 'butt') => { ctx.lineCap = cap; ctx.globalAlpha = alpha * veil; ctx.lineWidth = w; ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(was[0], was[1]); ctx.lineTo(p[0], p[1]); ctx.stroke() }
      if (gone || this.phase === 'survey') {
        line(thick * 6, tint[Math.round(i / PER)], .13)
        line(thick * 2.6, tint[Math.round(i / PER)], .4)
        line(thick, '#ffffff', .95, 'round')
      } else if (i % 4 < 2) line(thick * .7, '#dfe9e5', .5)
    }
    ctx.globalCompositeOperation = 'source-over'
    if (this.phase === 'fly') {
      const [x, y] = this.at(this.s), p = e.project(x, y, this.high(this.s))
      if (p[2] > .3) {
        const r = clamp(170 / p[2], 14, 44) * scale, glow = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r)
        glow.addColorStop(0, '#fff'); glow.addColorStop(.14, 'rgba(255,255,255,.9)'); glow.addColorStop(.3, 'rgba(235,245,240,.22)'); glow.addColorStop(1, 'rgba(235,245,240,0)')
        ctx.globalAlpha = 1
        ctx.fillStyle = glow
        ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 7); ctx.fill()
      }
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    this.stops.forEach((_, k) => {
      if (k * PER > upto) return
      const [x, y] = this.at(k), p = e.project(x, y, this.high(k))
      if (p[2] < .3) return
      const reached = this.phase !== 'fly' || k <= this.stop, end = k === 0 || k === this.last
      const r = (this.phase === 'fly' ? clamp(50 / p[2], 5, 11) : end ? 12 : 10) * scale
      ctx.globalAlpha = 1
      ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 7)
      ctx.fillStyle = reached ? '#fff' : '#0b1213'
      ctx.fill()
      ctx.lineWidth = 2 * scale
      ctx.strokeStyle = reached ? tint[k] : '#dfe9e5'
      ctx.stroke()
      if (this.phase !== 'fly') {
        ctx.fillStyle = '#0a1011'
        ctx.font = `700 ${12 * scale}px "Archivo Variable", sans-serif`
        ctx.fillText(k === 0 ? '起' : k === this.last ? '终' : String(k), p[0], p[1] + .5 * scale)
      }
    })
    ctx.restore()
  }
}
