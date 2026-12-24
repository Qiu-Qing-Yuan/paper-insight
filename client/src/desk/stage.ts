// 后台「现场」的画面：左边是地球，右边是论文星图，中间一列是来源。
// 每一次访问是一粒光：从访客所在的地方出发，穿过来源，落在他读的那篇论文上。没有读论文的，落在他看的页面上。
import { confOf } from '../atlas/data'
import { STAR } from '../atlas/engine'
import type { StarEngine } from '../atlas/engine'
import type { Visit } from './api'
import { landDots, onSphere } from './earth'
import { PAGE_NAME, papersOf, tally } from './stats'

export interface Spot { name: string; n: number; x: number; y: number }
interface Paper { i: number; key: string; n: number }
interface Place { key: string; cc: string; area?: string; v: [number, number, number]; lon: number; n: number }
type Goal = { k: 'place'; p: Place } | { k: 'gate'; i: number } | { k: 'star'; p: Paper } | { k: 'dock'; i: number }
interface Comet { path: Goal[]; age: number; done: number; color: string }
interface Flow { a: Goal; b: Goal; n: number; color: string; gate: number }

const LEG = [.95, .95, .6, .5] // 每一段飞多少秒
const WARM = '255,226,186', PALE = '214,226,221'
const DOCKS = ['/', '/atlas', '/trends', '/papers', '/board', '']
const rgbOf = (hex: string) => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(',')
const TINT: Record<string, string> = Object.fromEntries(Object.entries(STAR).map(([k, v]) => [k, rgbOf(v)]))
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** 预先画好的光斑，比每次现画渐变快得多 */
const sprites = new Map<string, HTMLCanvasElement>()
function glow(color: string) {
  let c = sprites.get(color)
  if (!c) {
    c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.14, `rgba(${color},.95)`); r.addColorStop(.4, `rgba(${color},.28)`); r.addColorStop(1, `rgba(${color},0)`)
    g.fillStyle = r
    g.fillRect(0, 0, 64, 64)
    sprites.set(color, c)
  }
  return c
}

export class Stage {
  /** 播放到的时刻 */
  clock = 0
  playing = false
  gates: Spot[] = []
  docks: Spot[] = []
  /** 只看某个来源时，其余变暗；-1 表示全部 */
  only = -1
  online: Visit[] = []
  onEnd: (() => void) | null = null
  globe = { x: 0, y: 0, r: 1, lon: 105, lat: 24, held: false }

  private list: Visit[] = []
  private next = 0
  private rate = 1
  private from = 0
  private to = 0
  private seen = new Map<string, { v: Visit; papers: number }>()
  private places = new Map<string, Place>()
  private papers = new Map<string, Paper>()
  private flows = new Map<string, Flow>()
  private gateOf = new Map<string, number>()
  private comets: Comet[] = []
  private rings: { goal: Goal; age: number; color: string }[] = []
  private land = landDots()
  private time = 0
  private wide = true
  private want = 105
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(private canvas: HTMLCanvasElement, private engine: StarEngine, private find: (key: string) => number) {}

  /** 换一批访问记录。seconds 是从头放到尾要用的时间 */
  load(list: Visit[], from: number, to: number, seconds: number) {
    this.list = [...list].sort((a, b) => a.t - b.t)
    this.from = from
    this.to = to
    this.rate = (to - from) / seconds
    const top = tally(list.map(v => v.src))
    this.gateOf.clear()
    const most = top.length > 9 ? 8 : 9
    this.gates = top.slice(0, most).map(({ name }, i) => { this.gateOf.set(name, i); return { name, n: 0, x: 0, y: 0 } })
    if (top.length > most) { top.slice(most).forEach(({ name }) => this.gateOf.set(name, most)); this.gates.push({ name: '其他来源', n: 0, x: 0, y: 0 }) }
    this.docks = DOCKS.map(p => ({ name: p ? PAGE_NAME[p] : '其他页面', n: 0, x: 0, y: 0 }))
    this.only = -1
    this.seek(this.still ? to : from)
    this.layout()
  }

  play(on = true) {
    if (this.still) on = false
    if (on && this.clock >= this.to - 1000) this.seek(this.from)
    this.playing = on
    if (!on && this.still) this.seek(this.to)
  }
  /** 直接跳到某一刻：之前的访问全部算上，不放动画 */
  seek(t: number) {
    this.clock = Math.max(this.from, Math.min(this.to, t))
    this.comets = []; this.rings = []
    this.places.clear(); this.papers.clear(); this.flows.clear(); this.seen.clear()
    for (const s of [...this.gates, ...this.docks]) s.n = 0
    for (this.next = 0; this.next < this.list.length && this.list[this.next].t <= this.clock; this.next++) this.enter(this.list[this.next], false)
  }
  /** 到最新一刻，之后转为实时 */
  finish() { this.seek(this.to); this.playing = false; this.onEnd?.() }

  /** 实时：新来的访客飞进来，已经在场的访客读了新论文就再飞一段 */
  arrive(list: Visit[], now: number) {
    this.to = this.clock = now
    this.online = list.filter(v => v.end > now - 3e5)
    for (const v of list) {
      const was = this.seen.get(v.s)
      if (!was) {
        if (v.t < this.from) continue
        this.list.push(v)
        this.next = this.list.length
        if (!this.gateOf.has(v.src)) this.addGate(v.src)
        this.enter(v, true)
      } else {
        const read = papersOf(v), old = read.slice(0, was.papers)
        if (read.length > was.papers) {
          const from: Goal = old.length ? { k: 'star', p: this.paper(old[old.length - 1])! } : { k: 'gate', i: this.gateOf.get(v.src)! }
          const path = [from, ...read.slice(was.papers).map(k => this.paper(k)).filter((p): p is Paper => !!p).map(p => ({ k: 'star' as const, p }))]
          if (path.length > 1) this.comets.push({ path, age: LEG[0], done: 0, color: this.colorOf(path[1]) })
        }
        Object.assign(was.v, v)
        was.papers = read.length
      }
    }
  }
  private addGate(name: string) {
    if (this.gates.length < 9) { this.gateOf.set(name, this.gates.length); this.gates.push({ name, n: 0, x: 0, y: 0 }); this.layout() } else this.gateOf.set(name, this.gates.length - 1)
  }

  private paper(key: string): Paper | null {
    let p = this.papers.get(key)
    if (!p) { const i = this.find(key); if (i < 0) return null; this.papers.set(key, p = { i, key, n: 0 }) }
    return p
  }
  private colorOf(g: Goal) { return g.k === 'star' ? TINT[confOf(this.engine.atlas.vol[g.p.i])] : PALE }

  private enter(v: Visit, fly: boolean) {
    const read = papersOf(v)
    this.seen.set(v.s, { v, papers: read.length })
    const gate = this.gateOf.get(v.src) ?? 0
    this.gates[gate].n++
    const path: Goal[] = []
    if (v.at) {
      const key = `${v.cc}${v.area || ''}${v.at}`
      let p = this.places.get(key)
      if (!p) this.places.set(key, p = { key, cc: v.cc, area: v.area, v: onSphere(...v.at), lon: v.at[1], n: 0 })
      p.n++
      path.push({ k: 'place', p })
      if (fly) this.want = p.lon
    }
    path.push({ k: 'gate', i: gate })
    const stars = read.map(k => this.paper(k)).filter((p): p is Paper => !!p)
    if (stars.length) path.push(...stars.map(p => ({ k: 'star' as const, p })))
    else { const d = DOCKS.indexOf(v.trail[v.trail.length - 1]?.p || ''); path.push({ k: 'dock', i: d < 0 ? DOCKS.length - 1 : d }) }
    const color = this.colorOf(path[path.length - 1])
    if (fly && !this.still && this.comets.length < 260) this.comets.push({ path, age: v.at ? 0 : LEG[0], done: 0, color })
    else for (let i = 1; i < path.length; i++) this.land_(path, i, false)
  }
  /** 光到了第 i 站：记一次，连线加粗 */
  private land_(path: Goal[], i: number, show: boolean) {
    const a = path[i - 1], b = path[i], name = (g: Goal) => (g.k === 'place' || g.k === 'star' ? g.p.key : `${g.k}${g.i}`)
    if (b.k === 'star') b.p.n++
    if (b.k === 'dock') this.docks[b.i].n++
    if (show && b.k !== 'gate') this.rings.push({ goal: b, age: 0, color: this.colorOf(b) })
    if (a.k === 'star') return // 论文之间的跳转不留线，免得画面乱
    const key = `${name(a)}>${name(b)}`, f = this.flows.get(key), gate = a.k === 'gate' ? a.i : b.k === 'gate' ? b.i : -1
    if (f) f.n++
    else this.flows.set(key, { a, b, n: 1, color: a.k === 'place' ? WARM : this.colorOf(b), gate })
  }

  // ===== 排布 =====
  layout() {
    const W = this.engine.width, H = this.engine.height, g = this.globe
    this.wide = W > 860
    const n = this.gates.length
    if (this.wide) {
      g.r = Math.min(W * .138, H * .25)
      g.x = Math.max(g.r + 34, W * .165); g.y = H * .5
      const gap = Math.min(44, H * .52 / Math.max(1, n - 1)), top = H * .485 - gap * (n - 1) / 2
      this.gates.forEach((s, i) => { s.x = W * .435; s.y = top + gap * i })
      this.docks.forEach((s, i) => { s.x = W * (.56 + .4 * i / (DOCKS.length - 1)); s.y = H - 158 })
      this.engine.goal = { x: 0, y: 0, d: this.engine.fit(.46, .68), pitch: .3, yaw: 0, sx: .52, sy: .1 }
    } else {
      g.r = Math.min(W * .21, H * .115)
      g.x = W - g.r - 22; g.y = g.r + 22
      this.gates.forEach((s, i) => { s.x = 26 + (W - 40) * (i + .2) / Math.max(1, n); s.y = H * .335 })
      this.docks.forEach((s, i) => { s.x = 34 + (W - 68) * i / (DOCKS.length - 1); s.y = H - 158 })
      this.engine.goal = { x: 0, y: 0, d: this.engine.fit(.96, .5), pitch: .3, yaw: 0, sx: 0, sy: -.12 }
    }
  }

  private spin(v: ArrayLike<number>, o = 0): [number, number, number] {
    const { x, y, r, lon, lat } = this.globe, a = lon * Math.PI / 180, b = lat * Math.PI / 180
    const X = v[o] * Math.cos(a) - v[o + 2] * Math.sin(a), Z = v[o] * Math.sin(a) + v[o + 2] * Math.cos(a), Y = v[o + 1]
    return [x + X * r, y - (Y * Math.cos(b) - Z * Math.sin(b)) * r, Y * Math.sin(b) + Z * Math.cos(b)]
  }
  /** 目标在画面上的位置；转到地球背面的，从边缘出发 */
  private at(g: Goal): [number, number] {
    if (g.k === 'gate') { const s = this.gates[g.i]; return [s.x, s.y] }
    if (g.k === 'dock') { const s = this.docks[g.i]; return [s.x, s.y - 16] }
    if (g.k === 'star') { const [x, y] = this.engine.star(g.p.i); return [x, y] }
    const [x, y, z] = this.spin(g.p.v)
    if (z >= 0) return [x, y]
    const e = this.globe, d = Math.hypot(x - e.x, y - e.y) || 1
    return [e.x + (x - e.x) / d * e.r, e.y + (y - e.y) / d * e.r]
  }
  /** 两点之间的三次曲线：横着走的先平后弯，论文之间的拱起来 */
  private curve(a: Goal, b: Goal): number[] {
    const [ax, ay] = this.at(a), [bx, by] = this.at(b)
    if (a.k === 'star') { const dx = bx - ax, dy = by - ay, k = .24; return [ax, ay, ax + dx * .25 + dy * k, ay + dy * .25 - Math.abs(dx) * k, ax + dx * .75 + dy * k, ay + dy * .75 - Math.abs(dx) * k, bx, by] }
    return this.wide ? [ax, ay, mix(ax, bx, .5), ay, mix(ax, bx, .45), by, bx, by] : [ax, ay, ax, mix(ay, by, .5), bx, mix(ay, by, .45), bx, by]
  }

  /** 指针附近的论文或地点 */
  feel(px: number, py: number) {
    let best: { kind: 'paper'; key: string; n: number } | { kind: 'place'; cc: string; area?: string; n: number } | null = null, near = 14
    for (const p of this.papers.values()) {
      if (!p.n) continue
      const [x, y] = this.engine.star(p.i), d = Math.hypot(x - px, y - py) - Math.min(6, p.n)
      if (d < near) { near = d; best = { kind: 'paper', key: p.key, n: p.n } }
    }
    for (const p of this.places.values()) {
      const [x, y, z] = this.spin(p.v), d = Math.hypot(x - px, y - py)
      if (z > 0 && d < near) { near = d; best = { kind: 'place', cc: p.cc, area: p.area, n: p.n } }
    }
    return best
  }
  get read() { let n = 0; for (const p of this.papers.values()) if (p.n) n++; return n }
  get entered() { return this.list.slice(0, this.next) }

  // ===== 每一帧 =====
  frame(dt: number) {
    const e = this.engine, el = this.canvas, ctx = el.getContext('2d')!, w = Math.round(e.width * e.dpr), h = Math.round(e.height * e.dpr)
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h }
    this.time += dt
    if (this.playing) {
      this.clock = Math.min(this.to, this.clock + dt * this.rate)
      while (this.next < this.list.length && this.list[this.next].t <= this.clock) this.enter(this.list[this.next++], true)
      if (this.clock >= this.to) { this.playing = false; this.onEnd?.() }
    }
    // 地球朝向最近来人的地方，慢慢转过去
    const g = this.globe
    if (!g.held && !this.still) { const d = ((this.want - g.lon + 540) % 360) - 180; g.lon += d * (1 - Math.exp(-dt * .55)) + Math.sin(this.time * .23) * dt * 1.6 }

    ctx.setTransform(e.dpr, 0, 0, e.dpr, 0, 0)
    ctx.clearRect(0, 0, e.width, e.height)
    this.drawGlobe(ctx)
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = 'round'

    // 走过的路：越多人走越亮
    const flows = [...this.flows.values()], topA = Math.max(1, ...flows.map(f => (f.a.k === 'place' ? f.n : 0))), topB = Math.max(1, ...flows.map(f => (f.a.k === 'gate' ? f.n : 0)))
    flows.sort((a, b) => b.n - a.n)
    for (const f of flows.slice(0, 260)) {
      const k = Math.sqrt(f.n / (f.a.k === 'place' ? topA : topB)), lit = this.only < 0 ? 1 : f.gate === this.only ? 2.6 : .12
      const c = this.curve(f.a, f.b)
      ctx.strokeStyle = `rgba(${f.color},${Math.min(.8, (.035 + .2 * k) * lit).toFixed(3)})`
      ctx.lineWidth = .7 + 1.7 * k
      ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.bezierCurveTo(c[2], c[3], c[4], c[5], c[6], c[7]); ctx.stroke()
    }

    // 被读过的论文
    for (const p of this.papers.values()) {
      if (!p.n) continue
      const [x, y] = e.star(p.i), r = Math.min(26, 6 + 4.6 * Math.sqrt(p.n))
      ctx.globalAlpha = .9
      ctx.drawImage(glow(TINT[confOf(e.atlas.vol[p.i])]), x - r, y - r, r * 2, r * 2)
    }
    ctx.globalAlpha = 1

    // 落地的涟漪
    this.rings = this.rings.filter(r => (r.age += dt) < .9)
    for (const r of this.rings) {
      const [x, y] = this.at(r.goal), k = r.age / .9
      ctx.strokeStyle = `rgba(${r.color},${((1 - k) * .8).toFixed(3)})`
      ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.arc(x, y, 3 + 20 * (1 - (1 - k) ** 2), 0, 7); ctx.stroke()
    }

    // 正在飞的光
    this.comets = this.comets.filter(c => {
      c.age += dt
      let leg = 0, t = c.age
      while (leg < c.path.length - 1 && t >= LEG[Math.min(leg, 3)]) { t -= LEG[Math.min(leg, 3)]; leg++; if (leg > c.done) { c.done = leg; this.land_(c.path, leg, true) } }
      const tail = .34
      for (let l = Math.max(0, leg - 1); l <= leg; l++) {
        if (l >= c.path.length - 1) continue
        const len = LEG[Math.min(l, 3)], end = l < leg ? 1 : t / len, start = l < leg ? 1 - Math.max(0, tail - t) / len : Math.max(0, (t - tail) / len)
        if (end <= start) continue
        const q = this.curve(c.path[l], c.path[l + 1]), N = 9
        let px = 0, py = 0
        for (let i = 0; i <= N; i++) {
          const s = mix(start, end, i / N), o = 1 - s, x = o * o * o * q[0] + 3 * o * o * s * q[2] + 3 * o * s * s * q[4] + s * s * s * q[6], y = o * o * o * q[1] + 3 * o * o * s * q[3] + 3 * o * s * s * q[5] + s * s * s * q[7]
          if (i) {
            const a = l < leg ? Math.max(0, 1 - (t + (1 - s) * len) / tail) : 1 - (end - s) * len / tail
            ctx.strokeStyle = `rgba(${c.color},${Math.max(0, a * a).toFixed(3)})`
            ctx.lineWidth = .8 + 2 * a
            ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke()
          }
          px = x; py = y
        }
        if (l === leg) ctx.drawImage(glow(c.color), px - 9, py - 9, 18, 18)
      }
      return leg < c.path.length - 1 || t < tail
    })

    // 此刻在线的人：在他正读的地方呼吸
    if (!this.playing) for (const v of this.online) {
      const read = papersOf(v), p = read.length ? this.papers.get(read[read.length - 1]) : null, d = DOCKS.indexOf(v.trail[v.trail.length - 1]?.p || '')
      const [x, y] = this.at(p ? { k: 'star', p } : { k: 'dock', i: d < 0 ? DOCKS.length - 1 : d }), k = (this.time * .55 + (v.t % 1000) / 1000) % 1
      for (const o of [k, (k + .5) % 1]) { ctx.strokeStyle = `rgba(255,255,255,${((1 - o) * .75).toFixed(3)})`; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, 5 + o * 20, 0, 7); ctx.stroke() }
    }
    ctx.globalCompositeOperation = 'source-over'
  }

  private drawGlobe(ctx: CanvasRenderingContext2D) {
    const { x, y, r } = this.globe
    const air = ctx.createRadialGradient(x, y, r * .82, x, y, r * 1.28)
    air.addColorStop(0, 'rgba(120,170,190,0)'); air.addColorStop(.38, 'rgba(120,170,190,.17)'); air.addColorStop(1, 'rgba(120,170,190,0)')
    ctx.fillStyle = air
    ctx.fillRect(x - r * 1.3, y - r * 1.3, r * 2.6, r * 2.6)
    const sea = ctx.createRadialGradient(x - r * .3, y - r * .36, 0, x, y, r)
    sea.addColorStop(0, '#13201f'); sea.addColorStop(1, '#070c0d')
    ctx.fillStyle = sea
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill()
    const dot = Math.max(1.1, r / 105), d = this.land
    const near: number[][] = [[], [], []]
    for (let i = 0; i < d.length; i += 3) { const p = this.spin(d, i); if (p[2] > .02) near[p[2] > .66 ? 2 : p[2] > .32 ? 1 : 0].push(p[0], p[1]) }
    near.forEach((list, k) => {
      ctx.fillStyle = `rgba(168,190,182,${[.26, .5, .74][k]})`
      const s = dot * [.8, 1.05, 1.25][k]
      for (let i = 0; i < list.length; i += 2) ctx.fillRect(list[i] - s / 2, list[i + 1] - s / 2, s, s)
    })
    ctx.globalCompositeOperation = 'lighter'
    const top = Math.max(1, ...[...this.places.values()].map(p => p.n))
    for (const p of this.places.values()) {
      const [px, py, z] = this.spin(p.v)
      if (z < 0) continue
      const k = Math.sqrt(p.n / top), s = r * (.055 + .13 * k)
      ctx.globalAlpha = Math.min(1, .4 + z) * (.5 + .3 * k)
      ctx.drawImage(glow(WARM), px - s, py - s, s * 2, s * 2)
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }
}
