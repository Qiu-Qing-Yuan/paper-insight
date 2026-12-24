<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { indexOfKey, loadAtlas, loadTitles } from '../../atlas/data'
import type { Atlas, Titles } from '../../atlas/data'
import { StarEngine } from '../../atlas/engine'
import { Labels } from '../../atlas/labels'
import { ask, desk } from '../../desk/api'
import type { Visit } from '../../desk/api'
import { countryName } from '../../desk/earth'
import { Stage } from '../../desk/stage'
import { clock, dateText, people, series } from '../../desk/stats'
import { log, RANGES, refresh } from '../../desk/visits'
import { fmt } from '../../conf'
import AppIcon from '../AppIcon.vue'

// 现场：先把这段时间的访问重放一遍，放到此刻就接着看实时
const host = ref<HTMLElement | null>(null)
const stars = ref<HTMLCanvasElement | null>(null)
const over = ref<HTMLCanvasElement | null>(null)
const labelHost = ref<HTMLElement | null>(null)
const tipEl = ref<HTMLElement | null>(null)
const atlas = shallowRef<Atlas | null>(null)
const titles = shallowRef<Titles | null>(null)
const error = ref('')
const view = reactive({ clock: 0, playing: false, visits: 0, people: 0, read: 0, online: 0, gates: [] as { name: string; n: number; x: number; y: number }[], docks: [] as { name: string; n: number; x: number; y: number }[], globe: { x: 0, y: 0, r: 0 }, wide: true, only: -1 })
const live = computed(() => !view.playing && log.now > 0 && view.clock >= log.now - 2000)
const bars = computed(() => {
  const step = log.days === 1 ? 1800e3 : log.days === 7 ? 7200e3 : log.days === 30 ? 43200e3 : 86400e3, end = log.from + log.days * 86400e3, n = Math.round((end - log.from) / step)
  const out = new Array<number>(n).fill(0)
  for (const v of log.list) out[Math.min(n - 1, Math.floor((v.t - log.from) / step))]++
  const top = Math.max(1, ...out)
  return out.map((v, i) => ({ v, h: v / top, t: log.from + i * step }))
})
const whole = computed(() => log.days * 86400e3)
const at = computed(() => (view.clock - log.from) / whole.value)
const marks = computed(() => (log.days === 1 ? [0, 6, 12, 18].map(h => ({ x: h / 24, text: `${h}:00` })) : series([], log.from, 0, log.days).filter((_, i) => i % Math.ceil(log.days / 7) === 0).map(b => ({ x: (b.t - log.from) / whole.value, text: dateText(b.t) }))))

let engine: StarEngine | null = null
let labels: Labels | null = null
let stage: Stage | null = null
let poll: ReturnType<typeof setInterval> | undefined
let cleanup: (() => void)[] = []

function copy() {
  if (!stage || !engine) return
  const list = stage.entered
  Object.assign(view, { clock: stage.clock, playing: stage.playing, visits: list.length, people: people(list), read: stage.read, online: stage.online.length, gates: stage.gates.map(g => ({ ...g })), docks: stage.docks.map(g => ({ ...g })), globe: { ...stage.globe }, wide: engine.width > 860, only: stage.only })
}
let slow = 0
function frame(dt: number) {
  stage!.frame(dt)
  labels!.update(dt)
  if ((slow += dt) > .12) { slow = 0; copy() }
}
function begin() {
  if (!stage || !log.now) return
  stage.load(log.list, log.from, log.now, log.days === 1 ? 20 : 32)
  stage.online = log.list.filter(v => v.end > log.now - 3e5)
  if (log.list.length) stage.play()
  else stage.finish()
  copy()
}
watch(() => log.stamp, begin)

/** 放到此刻以后，每隔几秒问一次有没有新访客 */
async function beat() {
  if (document.hidden) return
  try {
    if (log.demo) return pretend()
    const r = await ask<{ now: number; visits: Visit[]; unread: number }>('live')
    desk.unread = r.unread
    if (stage && !stage.playing && live.value) { stage.arrive(r.visits, r.now); log.now = r.now }
  } catch { /* 下一次再问 */ }
}
/** 演示里也不断有人来 */
function pretend() {
  if (!stage || stage.playing || !live.value || !log.list.length) return
  const now = Date.now(), v = log.list[Math.floor(Math.random() * log.list.length)]
  const fresh: Visit = { ...v, s: `demo-now-${now}`, u: `demo-now-${now}`, t: now, end: now + 2e5 }
  stage.arrive([...stage.online.filter(o => o.end > now), fresh], now)
  log.now = now
}

// ===== 指针 =====
const tip = shallowRef<{ title: string; note: string; latin?: boolean } | null>(null)
const mouse = { x: 0, y: 0 }
let spin: { x: number; y: number } | null = null
function move(e: PointerEvent) {
  const r = host.value!.getBoundingClientRect()
  mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top
  if (!stage) return
  if (spin) {
    stage.globe.lon -= (e.clientX - spin.x) * .4
    stage.globe.lat = Math.max(-60, Math.min(70, stage.globe.lat + (e.clientY - spin.y) * .3))
    spin = { x: e.clientX, y: e.clientY }
    return
  }
  const f = stage.feel(mouse.x, mouse.y)
  tip.value = !f ? null : f.kind === 'place' ? { title: `${countryName(f.cc)}${f.area ? ` ${f.area}` : ''}`, note: `${f.n} 次访问` } : { title: titles.value?.titles[indexOfKey(atlas.value!, titles.value, f.key)] || f.key, note: `被读了 ${f.n} 次`, latin: true }
  if (tipEl.value) tipEl.value.style.transform = `translate(${Math.min(r.width - 330, mouse.x + 16)}px, ${Math.max(8, mouse.y - 20)}px)`
}
function down(e: PointerEvent) {
  const g = stage?.globe, r = host.value!.getBoundingClientRect()
  if (g && Math.hypot(e.clientX - r.left - g.x, e.clientY - r.top - g.y) < g.r) { spin = { x: e.clientX, y: e.clientY }; g.held = true; (e.target as HTMLElement).setPointerCapture(e.pointerId) }
}
function up() { if (spin && stage) { spin = null; const g = stage.globe; setTimeout(() => { g.held = false }, 6000) } }
const pickGate = (i: number) => { if (stage) { stage.only = stage.only === i ? -1 : i; copy() } }
function scrub(e: Event) { const v = Number((e.target as HTMLInputElement).value); stage?.seek(log.from + v * whole.value); if (stage) stage.playing = false; copy() }
function toggle() { if (stage) { if (stage.playing) stage.playing = false; else stage.play(); copy() } }

onMounted(async () => {
  try {
    const [a, t] = await Promise.all([loadAtlas(), loadTitles()])
    if (!stars.value) return
    atlas.value = a; titles.value = t
    engine = new StarEngine(stars.value, a)
  } catch (e: any) { error.value = e.message; return }
  engine.paint({ mode: 'conf', lit: new Uint8Array(engine.atlas.n) }, true)
  const cache = new Map<string, number>()
  stage = new Stage(over.value!, engine, k => { let i = cache.get(k); if (i === undefined) cache.set(k, i = indexOfKey(atlas.value!, titles.value!, k)); return i })
  labels = new Labels(labelHost.value!, engine)
  const measure = () => {
    engine!.resize(host.value!.clientWidth, host.value!.clientHeight)
    stage!.layout()
    // 区域名避开来源、数字和时间轴
    const W = engine!.width, H = engine!.height
    labels!.avoid = W > 860 ? [{ x: 0, y: 0, w: W * .53, h: H }, { x: 0, y: H - 190, w: W, h: 190 }, { x: 0, y: 0, w: W, h: 74 }] : [{ x: 0, y: 0, w: W, h: H * .42 }, { x: 0, y: H - 190, w: W, h: 190 }]
    copy()
  }
  measure()
  engine.jump()
  engine.onFrame = frame
  engine.start()
  const ro = new ResizeObserver(measure)
  ro.observe(host.value!)
  const vis = () => (document.hidden ? engine!.stop() : engine!.start())
  document.addEventListener('visibilitychange', vis)
  cleanup = [() => ro.disconnect(), () => document.removeEventListener('visibilitychange', vis)]
  if (log.stamp && Date.now() - log.now < 60000) begin()
  else refresh()
  poll = setInterval(beat, 6000)
  await nextTick()
})
onUnmounted(() => { clearInterval(poll); cleanup.forEach(f => f()); labels?.dispose(); engine?.dispose(); engine = null; stage = null })
</script>

<template>
  <div ref="host" class="live" :class="{ narrow: !view.wide }" @pointermove="move" @pointerdown="down" @pointerup="up" @pointerleave="tip = null; up()">
    <canvas ref="stars" aria-hidden="true"></canvas>
    <div ref="labelHost" class="labels" aria-hidden="true"></div>
    <canvas ref="over" role="img" :aria-label="`${view.visits} 次访问从哪里来、读了什么。同样的数字在「访客」页有列表`"></canvas>

    <header>
      <div class="big"><b class="num">{{ fmt(view.people) }}</b><span>位访客</span></div>
      <dl><div><dt>访问</dt><dd class="num">{{ fmt(view.visits) }}</dd></div><div><dt>读过的论文</dt><dd class="num">{{ fmt(view.read) }}</dd></div><div><dt>此刻在线</dt><dd class="num">{{ live ? view.online : '…' }}</dd></div></dl>
    </header>
    <div v-if="log.demo" class="demo">演示数据，随机生成，不是真实访客<button @click="log.demo = false">退出演示</button></div>

    <button v-for="(g, i) in view.gates" :key="'g' + g.name" class="gate" :class="{ off: view.only >= 0 && view.only !== i }" :aria-pressed="view.only === i" :style="{ left: `${g.x}px`, top: `${g.y}px` }" @click="pickGate(i)"><i></i><span>{{ g.name }}</span><b class="num">{{ g.n }}</b></button>
    <span v-for="d in view.docks" :key="'d' + d.name" class="dock" :class="{ none: !d.n }" :style="{ left: `${d.x}px`, top: `${d.y}px` }">{{ d.name }}<b class="num">{{ d.n }}</b></span>

    <div v-show="tip" ref="tipEl" class="tip"><strong :lang="tip?.latin ? 'en' : undefined">{{ tip?.title }}</strong>{{ tip?.note }}</div>

    <div v-if="error || log.error" class="empty"><strong>没有加载成功</strong>{{ error || log.error }}<br><button class="btn" @click="refresh">再试一次</button></div>
    <div v-else-if="!log.loading && log.stamp && !log.list.length" class="empty"><strong>{{ log.days === 1 ? '今天' : '这段时间' }}还没有访客</strong>有人打开网站时，会有一粒光从他所在的地方飞过来。你自己登录过后台，不会被计入。<br><button class="btn" @click="log.demo = true"><AppIcon name="play" :size="16" />看看有访客时的样子</button></div>

    <footer>
      <button class="launch" :disabled="!log.list.length" :aria-label="view.playing ? '暂停' : '重放'" @click="toggle"><AppIcon :name="view.playing ? 'pause' : 'play'" :size="20" /></button>
      <div class="now"><b class="num">{{ clock(view.clock || log.from) }}</b><span>{{ dateText(view.clock || log.from) }}<em v-if="live">实时</em></span></div>
      <div class="track" :style="{ '--at': at }">
        <div class="bars" aria-hidden="true"><i v-for="(b, i) in bars" :key="i" :class="{ past: b.t <= view.clock }" :style="{ height: `${b.v ? 6 + b.h * 94 : 2}%` }"></i></div>
        <span v-for="m in marks" :key="m.x" class="mark num" :style="{ left: `${m.x * 100}%` }">{{ m.text }}</span>
        <u aria-hidden="true"></u>
        <input type="range" min="0" :max="log.now ? (log.now - log.from) / whole : 1" step="0.001" :value="at" aria-label="时间" :style="{ width: `${log.now ? (log.now - log.from) / whole * 100 : 100}%` }" @input="scrub">
      </div>
      <div class="seg" role="group" aria-label="时间范围"><button v-for="[n, name] in RANGES" :key="n" :aria-pressed="log.days === n" @click="log.days = n">{{ view.wide ? name : name.replace('近 ', '') }}</button></div>
    </footer>
  </div>
</template>

<style scoped>
.live { position: relative; height: calc(100dvh - 60px); min-height: 560px; overflow: hidden; touch-action: pan-y; }
canvas, .labels { position: absolute; inset: 0; width: 100%; height: 100%; }
canvas, .labels, header, .dock { pointer-events: none; }
.labels { opacity: .72; }

header { position: absolute; left: 28px; top: 20px; }
.big { display: flex; align-items: baseline; gap: 12px; }
.big b { font-size: clamp(54px, 7vw, 104px); font-weight: 760; font-stretch: 76%; line-height: .92; letter-spacing: -.01em; }
.big span { font-family: var(--serif); font-size: clamp(18px, 1.7vw, 25px); font-weight: 650; }
dl { display: flex; gap: 26px; margin-top: 14px; }
dl div { display: flex; align-items: baseline; gap: 8px; }
dt { font-size: 14px; color: var(--ink-2); }
dd { font-size: 19px; font-weight: 680; }

.gate { position: absolute; display: flex; align-items: baseline; gap: 9px; padding: 3px 14px 3px 0; background: linear-gradient(90deg, transparent 11px, #050a0b 14px, #050a0b calc(100% - 9px), transparent); transform: translate(-5px, -50%); white-space: nowrap; font-size: 15px; font-weight: 620; text-shadow: 0 0 8px #04080a, 0 0 3px #04080a; transition: opacity .2s; }
.gate i { align-self: center; width: 9px; height: 9px; border-radius: 50%; background: #fff; box-shadow: 0 0 12px 2px rgb(255 226 186 / .7); }
.gate b { font-size: 14px; font-weight: 550; color: #b9c6c1; }
.gate.off { opacity: .35; }
.gate:hover span, .gate[aria-pressed='true'] span { text-decoration: underline; text-underline-offset: 4px; }
.dock { position: absolute; transform: translate(-50%, -4px); white-space: nowrap; font-size: 14px; color: #dbe3df; }
.dock b { margin-left: 6px; font-weight: 550; color: #9fb0aa; }
.dock.none { opacity: .4; }

.demo { position: absolute; left: 50%; top: 18px; transform: translateX(-50%); display: flex; align-items: center; gap: 14px; padding: 8px 8px 8px 16px; background: #ffb454; color: #1b1002; border-radius: var(--r); font-size: 14px; font-weight: 620; white-space: nowrap; }
.demo button { padding: 5px 11px; border-radius: 2px; background: #1b1002; color: #ffdca8; font-weight: 620; }

.tip { position: absolute; left: 0; top: 0; max-width: 314px; padding: 10px 13px; background: rgb(18 27 27 / .96); border: 1px solid var(--edge); border-radius: var(--r); font-size: 13.5px; color: var(--ink-2); pointer-events: none; }
.tip strong { display: block; font-family: var(--serif); font-size: 16px; line-height: 1.35; color: var(--ink); }

.empty { position: absolute; left: 50%; top: 45%; transform: translate(-50%, -50%); width: min(400px, calc(100% - 40px)); padding: 60px 46px; background: radial-gradient(closest-side, rgb(5 9 10 / .96) 55%, transparent); }
.empty strong { font-size: 25px; }

footer { position: absolute; left: 0; right: 0; bottom: 0; display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto; align-items: end; gap: 0 20px; padding: 0 28px 22px; background: linear-gradient(transparent, rgb(4 7 8 / .9) 40%); }
.launch { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%; background: #f2f5f3; color: #0b1011; transition: background .15s; }
.launch:hover { background: #fff; }
.launch:disabled { opacity: .35; pointer-events: none; }
.now { width: 118px; line-height: 1.15; }
.now b { display: block; font-size: 33px; font-weight: 700; font-stretch: 82%; }
.now span { font-size: 13px; color: var(--ink-2); white-space: nowrap; }
.now em { margin-left: 7px; font-style: normal; font-weight: 700; color: #ffb454; }
.track { position: relative; height: 78px; padding-bottom: 20px; }
.bars { display: flex; align-items: flex-end; gap: 2px; height: 58px; }
.bars i { flex: 1; min-height: 1px; background: #3c4946; border-radius: 1.5px 1.5px 0 0; }
.bars i.past { background: #ffe2ba; }
.mark { position: absolute; bottom: -2px; font-size: 12.5px; color: var(--ink-3); white-space: nowrap; }
u { position: absolute; left: calc(var(--at) * 100%); top: -6px; bottom: 20px; width: 2px; margin-left: -1px; background: #fff; box-shadow: 0 0 10px rgb(255 226 186 / .9); }
input { position: absolute; left: 0; top: 0; height: 58px; opacity: 0; cursor: ew-resize; }
input:focus-visible ~ *, .track:focus-within u { outline: 2px solid #fff; outline-offset: 3px; }
.seg { margin-bottom: 12px; }

@media (max-width: 1180px) and (min-width: 861px) { footer { grid-template-columns: auto auto minmax(0, 1fr); } .seg { grid-column: 1 / -1; justify-self: end; grid-row: 1; margin-bottom: 8px; } }
@media (max-width: 860px) {
  .live { height: calc(100dvh - 96px); }
  header { left: 16px; top: 14px; }
  dl { display: grid; gap: 1px; margin-top: 8px; }
  dd { font-size: 16px; }
  .gate { gap: 5px; align-items: center; padding: 0 0 6px; background: linear-gradient(transparent 11px, rgb(5 10 11 / .85) 14px); font-size: 12.5px; writing-mode: vertical-rl; transform: translate(-50%, -5px); }
  .gate b { font-size: 12px; }
  .dock { font-size: 12px; white-space: normal; width: 56px; text-align: center; line-height: 1.3; }
  .dock b { display: block; margin: 0; }
  .demo { top: auto; bottom: 190px; font-size: 12.5px; }
  footer { grid-template-columns: auto auto 1fr; padding: 0 16px 14px; gap: 0 14px; }
  .track { grid-column: 1 / -1; grid-row: 2; height: 58px; }
  .bars, input { height: 38px; }
  .seg { margin: 0 0 6px; justify-self: end; }
  .seg button { padding: 0 8px; font-size: 13px; min-height: 36px; white-space: nowrap; }
  .now { width: auto; margin-bottom: 4px; }
  .now b { font-size: 24px; }
  .launch { width: 42px; height: 42px; margin-bottom: 6px; }
}
@media (max-width: 760px) { .live { height: calc(100dvh - 96px); } }
</style>
