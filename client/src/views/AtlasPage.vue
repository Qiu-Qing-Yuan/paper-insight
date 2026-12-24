<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { confOf, createPaperReader, indexOf, loadAtlas, loadTitles, neighborsOf, searchAtlas, stub, yearOf } from '../atlas/data'
import type { Atlas, Hits, Titles } from '../atlas/data'
import { HEAT, STAR, StarEngine, WORLD } from '../atlas/engine'
import { Labels } from '../atlas/labels'
import { CONF_ORDER, fmt, parseVolume, tierLabels, volumeKey } from '../conf'
import type { Tier } from '../conf'
import type { Paper } from '../types'
import { useLibraryStore } from '../stores/library'
import { paperTo } from '../utils'
import { setNight } from '../ui'
import AppIcon from '../components/AppIcon.vue'
import YearBars from '../components/YearBars.vue'

const route = useRoute()
const router = useRouter()
const library = useLibraryStore()

const stage = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const lines = ref<HTMLCanvasElement | null>(null)
const labelHost = ref<HTMLElement | null>(null)
const nameHost = ref<HTMLElement | null>(null)
const side = ref<HTMLElement | null>(null)
const card = ref<HTMLElement | null>(null)
const tools = ref<HTMLElement | null>(null)

const atlas = shallowRef<Atlas | null>(null)
const titles = shallowRef<Titles | null>(null)
const error = ref('')
const panel = ref(false) // 窄屏时筛选面板是否展开

// ===== 筛选与着色 =====
const q = ref(String(route.query.q || ''))
const confs = reactive(new Set<number>([0, 1, 2, 3, 4]))
const years = reactive(new Set<number>([0, 1, 2]))
const mode = ref<'conf' | 'heat'>('conf')
const layered = ref(false)
const hits = computed<Hits | null>(() => (atlas.value && titles.value ? searchAtlas(atlas.value, titles.value, q.value) : null))
const confTotals = computed(() => CONF_ORDER.map((_, c) => atlas.value?.counts.slice(c * 3, c * 3 + 3).reduce((a, b) => a + b, 0) || 0))
const yearTotals = computed(() => [0, 1, 2].map(y => atlas.value?.counts.reduce((s, n, v) => s + (v % 3 === y ? n : 0), 0) || 0))

// 全选时点一个表示「只看它」，否则切换；全部取消等于全选
function toggle(set: Set<number>, i: number, size: number) {
  if (set.size === size) { set.clear(); set.add(i) }
  else if (set.has(i)) set.delete(i)
  else set.add(i)
  if (!set.size) for (let k = 0; k < size; k++) set.add(k)
}

const groups = computed(() => {
  const m = new Map<string, { i: number; name: string; n: number; heat: number }[]>()
  atlas.value?.regions.forEach((r, i) => {
    if (!m.has(r.group)) m.set(r.group, [])
    m.get(r.group)!.push({ i, name: r.name, n: r.n, heat: r.heat })
  })
  return [...m].map(([name, list]) => ({ name, list, n: list.reduce((s, r) => s + r.n, 0) })).sort((a, b) => b.n - a.n)
})

// ===== 选中 =====
type Pick = { kind: 'paper'; i: number } | { kind: 'region'; r: number }
const pick = shallowRef<Pick | null>(null)
const hover = ref(-1)
const near = shallowRef<number[]>([])
const detail = shallowRef<Paper | null>(null)
const detailState = ref<'idle' | 'loading' | 'error'>('idle')
const paperIndex = computed(() => (pick.value?.kind === 'paper' ? pick.value.i : -1))
const region = computed(() => (pick.value?.kind === 'region' ? atlas.value!.regions[pick.value.r] : null))

const info = (i: number) => {
  const a = atlas.value!, conf = confOf(a.vol[i])
  return { i, conf, year: yearOf(a.vol[i]), title: titles.value?.titles[i] || '正在载入题目…', tier: tierLabels(conf)[a.tier[i] as Tier], region: a.regions[a.region[i]].name }
}
const current = computed(() => (atlas.value && paperIndex.value >= 0 ? info(paperIndex.value) : null))
const tip = computed(() => (atlas.value && hover.value >= 0 && hover.value !== paperIndex.value ? info(hover.value) : null))
const nearList = computed(() => near.value.map(info))
/** 离区域最稠密处最近的几篇，作为代表 */
const samples = computed(() => {
  const a = atlas.value, r = region.value
  if (!a || !r || pick.value?.kind !== 'region') return []
  const best: [number, number][] = []
  for (let i = 0; i < a.n; i++) {
    if (a.region[i] !== pick.value.r) continue
    best.push([(a.xy[i * 2] - r.x) ** 2 + (a.xy[i * 2 + 1] - r.y) ** 2, i])
  }
  return best.sort((x, y) => x[0] - y[0]).slice(0, 6).map(([, i]) => info(i))
})

let engine: StarEngine | null = null
let labels: Labels | null = null
let reader: ReturnType<typeof createPaperReader> | null = null
let grow = 0 // 星座连线的生长进度

function offsets() {
  if (!engine) return { sx: 0, sy: 0, free: 1 }
  const wide = engine.width > 860
  const left = wide ? (side.value?.offsetWidth || 0) + 16 : 0
  const right = wide && pick.value ? (card.value?.offsetWidth || 380) + 16 : 0
  return { sx: (left - right) / engine.width, sy: !wide && pick.value ? .34 : 0, free: 1 - (left + right) / engine.width }
}
function home(instant = false) {
  if (!engine) return
  const { sx, sy, free } = offsets()
  engine.goal = layered.value
    ? { x: 0, y: 0, d: engine.fit(Math.min(1, free * 1.05), .8), pitch: 1.2, yaw: .22, sx, sy }
    : { x: 0, y: 0, d: engine.fit(Math.min(1, free * 1.1), .92), pitch: .12, yaw: 0, sx, sy }
  if (instant) engine.jump()
}
function flyTo(x: number, y: number, d: number) {
  if (!engine) return
  const { sx, sy } = offsets()
  Object.assign(engine.goal, { x: x * WORLD, y: y * WORLD, d: Math.min(engine.goal.d, d), sx, sy })
}

function repaint() {
  const a = atlas.value
  if (!engine || !a) return
  const only = confs.size === 5 && years.size === 3 ? undefined : (i: number) => confs.has((a.vol[i] / 3) | 0) && years.has(a.vol[i] % 3)
  let lit = hits.value?.set || null
  if (region.value && pick.value?.kind === 'region') {
    const r = pick.value.r
    lit = lit ? lit.map((v, i) => (v && a.region[i] === r ? 1 : 0)) : Uint8Array.from(a.region, v => (v === r ? 1 : 0))
  }
  engine.paint({ mode: mode.value, lit, only })
}

async function selectPaper(i: number, fly = true) {
  const a = atlas.value
  if (!a) return
  pick.value = { kind: 'paper', i }
  hover.value = -1
  grow = 0
  near.value = []
  detail.value = null
  detailState.value = 'loading'
  panel.value = false
  await nextTick()
  if (fly) flyTo(a.xy[i * 2], a.xy[i * 2 + 1], 7)
  else Object.assign(engine!.goal, { sx: offsets().sx, sy: offsets().sy })
  const v = a.vol[i], conf = confOf(v), year = yearOf(v)
  const [list, t] = await Promise.all([neighborsOf(i).catch(() => []), loadTitles()])
  if (paperIndex.value !== i) return
  near.value = list
  // 拉到刚好看得见整个星座；离得最远的两篇可以出画
  if (fly && list.length) {
    const far = list.map(j => Math.hypot(a.xy[j * 2] - a.xy[i * 2], a.xy[j * 2 + 1] - a.xy[i * 2 + 1])).sort((m, n) => m - n)[5] * WORLD
    engine!.goal.d = Math.max(2.4, Math.min(11, engine!.frameRadius(far, .5)))
  }
  router.replace({ query: { ...route.query, at: `${volumeKey(conf, year)}/${t.ids[i]}` } })
  try {
    const p = await reader!.read(conf, year, t.ids[i])
    if (paperIndex.value === i) { detail.value = p; detailState.value = 'idle' }
  } catch { if (paperIndex.value === i) detailState.value = 'error' }
}
async function selectRegion(r: number) {
  const a = atlas.value
  if (!a) return
  pick.value = { kind: 'region', r }
  near.value = []
  hover.value = -1
  panel.value = false
  await nextTick()
  let spread = 0
  for (let i = 0; i < a.n; i++) if (a.region[i] === r) spread += Math.hypot(a.xy[i * 2] - a.regions[r].x, a.xy[i * 2 + 1] - a.regions[r].y)
  engine!.goal.d = Infinity
  flyTo(a.regions[r].x, a.regions[r].y, Math.max(6, (spread / a.regions[r].n) * WORLD * 9))
}
function clear() {
  if (!pick.value) return
  pick.value = null
  near.value = []
  const { at: _at, ...rest } = route.query
  router.replace({ query: rest })
  if (engine) Object.assign(engine.goal, { sx: offsets().sx, sy: 0 })
}
/** 链接可以直接指向某一颗星：?at=ICLR-2025/<论文编号> */
function openAt() {
  const at = String(route.query.at || ''), cut = at.indexOf('/')
  const vol = cut > 0 ? parseVolume(at.slice(0, cut)) : null
  if (!vol || !titles.value || !atlas.value || !engine) return
  const i = indexOf(atlas.value, titles.value, at.slice(cut + 1), vol.conf, vol.year)
  if (i >= 0 && i !== paperIndex.value) selectPaper(i)
}
function random() {
  const a = atlas.value
  if (!a || !engine) return
  for (let k = 0; k < 400; k++) {
    const i = Math.floor(Math.random() * a.n)
    if (engine.brightness(i) > .15) return selectPaper(i)
  }
}

watch([mode, () => [...confs].join(), () => [...years].join(), hits, () => (pick.value?.kind === 'region' ? pick.value.r : -1)], repaint)
watch(layered, on => { if (engine) { engine.strataGoal = on ? 1 : 0; home() } })
// 新的搜索先回到全图，免得命中的星在画面外
watch(hits, (h, was) => { if (h && h !== was && !pick.value) home() })
let typing: ReturnType<typeof setTimeout> | undefined
watch(q, v => {
  clearTimeout(typing)
  typing = setTimeout(() => { const { q: _q, ...rest } = route.query; router.replace({ query: v.trim() ? { ...rest, q: v.trim() } : rest }) }, 400)
})

// 从搜索面板再次进入本页，或前进后退时，跟上地址栏
watch(() => route.query, (now, was) => {
  if (route.path !== '/atlas') return
  if (now.q !== was.q && String(now.q || '') !== q.value.trim()) { q.value = String(now.q || ''); wake() }
  if (now.at !== was.at) openAt()
})

// ===== 每帧：连线、光环、近处的题目 =====
const names: { el: HTMLElement; i: number }[] = []
let nameClock = 0
let named = -1
function updateNames(dt: number) {
  const e = engine!, a = atlas.value!, t = titles.value
  nameClock += dt
  // 拉近以后，亮的星旁边直接写出题目
  if (nameClock > .22) {
    nameClock = 0
    const want: number[] = []
    const kinOf = paperIndex.value
    if (kinOf !== named) { names.splice(0).forEach(n => n.el.remove()); named = kinOf }
    const kin = near.value
    if (t && e.strata < .3 && (e.cam.d < 4.6 || kin.length)) {
      const found: { i: number; x: number; y: number; s: number }[] = []
      for (let i = 0; i < a.n; i++) {
        const rank = kin.indexOf(i)
        // 选中一篇时，先保证它的邻居有名字；它自己的题目已经在卡片里
        if (i === paperIndex.value || (rank < 0 && (e.cam.d >= 4.6 || e.brightness(i) < .12))) continue
        const [x, y, w] = e.star(i)
        if (w <= .1 || x < 0 || y < 20 || x > e.width || y > e.height - 20) continue
        found.push({ i, x, y, s: (rank >= 0 ? rank * .1 - 20 : 0) + a.tier[i] + Math.hypot(x / e.width - .5 - e.cam.sx / 2, y / e.height - .5) * 2.4 - (names.some(n => n.i === i) ? .6 : 0) })
      }
      found.sort((m, n) => m.s - n.s)
      const boxes = [...labels!.avoid]
      if (paperIndex.value >= 0) for (const i of [paperIndex.value, ...kin]) { const [x, y] = e.star(i); boxes.push({ x: x - 5, y: y - 5, w: 10, h: 10 }) }
      for (const f of found) {
        if (want.length >= (e.width > 860 ? 14 : 6)) break
        // 右边放不下就写到星的左边
        const left = f.x + 214 > e.width
        const box = { x: left ? f.x - 212 : f.x + 6, y: f.y - 20, w: 206, h: 42 }
        if (box.x < 0 || boxes.some(b => box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h)) continue
        boxes.push(box)
        want.push(f.i)
      }
    }
    for (let k = names.length - 1; k >= 0; k--) if (!want.includes(names[k].i)) { names[k].el.remove(); names.splice(k, 1) }
    for (const i of want) {
      if (names.some(n => n.i === i)) continue
      const el = document.createElement('span')
      el.className = kin.includes(i) ? 'near-name kin' : 'near-name'
      el.textContent = t!.titles[i]
      nameHost.value!.append(el)
      names.push({ el, i })
    }
  }
  for (const n of names) {
    const [x, y] = e.star(n.i)
    const left = x + 214 > e.width
    n.el.style.textAlign = left ? 'right' : ''
    n.el.style.transform = `translate(${(left ? x - 211 : x + 11).toFixed(1)}px, ${y.toFixed(1)}px) translateY(-50%)`
  }
}

function drawLines(dt: number) {
  const e = engine!, el = lines.value!, ctx = el.getContext('2d')!
  const w = Math.round(e.width * e.dpr), h = Math.round(e.height * e.dpr)
  if (el.width !== w || el.height !== h) { el.width = w; el.height = h }
  ctx.setTransform(e.dpr, 0, 0, e.dpr, 0, 0)
  ctx.clearRect(0, 0, e.width, e.height)
  const ring = (i: number, r: number, width: number, color: string) => {
    const [x, y, d] = e.star(i)
    if (d <= .1) return
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke()
  }
  const p = paperIndex.value
  if (p >= 0) {
    grow = Math.min(1, grow + (near.value.length ? dt * 1.5 : 0))
    const [x0, y0] = e.star(p)
    near.value.forEach((i, k) => {
      const t = Math.max(0, Math.min(1, grow * 1.9 - k * .11)), s = 1 - (1 - t) ** 3
      if (!s) return
      const [x, y] = e.star(i)
      const hot = hover.value === i
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + (x - x0) * s, y0 + (y - y0) * s)
      ctx.lineWidth = hot ? 2.2 : 1.1
      ctx.strokeStyle = hot ? '#fff' : `rgba(226, 238, 233, ${.62 - k * .045})`
      ctx.stroke()
      if (s > .97) ring(i, hot ? 11 : 6.5, hot ? 2.2 : 1.2, hot ? '#fff' : 'rgba(226, 238, 233, .75)')
    })
    ring(p, 11, 2.4, '#fff')
  }
  if (hover.value >= 0 && hover.value !== p) ring(hover.value, 10, 2, '#fff')
}

const tipEl = ref<HTMLElement | null>(null)
let idle = 0
function frame(dt: number) {
  const e = engine!
  const base = stage.value!.getBoundingClientRect()
  labels!.avoid = [side.value, card.value, tools.value].filter((el): el is HTMLElement => !!el && el.offsetWidth > 0).map(el => {
    const r = el.getBoundingClientRect()
    return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height }
  })
  updateNames(dt)
  // 近处的题目优先，区域名让开它们
  for (const n of names) {
    const [x, y] = e.star(n.i)
    labels!.avoid.push({ x: x + 214 > e.width ? x - 212 : x + 6, y: y - 22, w: 208, h: 44 })
  }
  labels!.show = e.cam.d > 4.6 && !(hits.value && !region.value && hits.value.total < 4000)
  labels!.update(dt)
  drawLines(dt)
  if (tipEl.value && hover.value >= 0) {
    const [x, y] = e.star(hover.value)
    const w = tipEl.value.offsetWidth, h = tipEl.value.offsetHeight
    tipEl.value.style.transform = `translate(${Math.max(8, Math.min(e.width - w - 8, x - w / 2)).toFixed(0)}px, ${(y + 18 + h > e.height ? y - h - 18 : y + 18).toFixed(0)}px)`
  }
  // 长时间没有操作就停止渲染，省电
  if ((idle += dt) > 45) e.stop()
}
function wake() { idle = 0; if (engine && !document.hidden) engine.start() }

// ===== 指针 =====
const pointers = new Map<number, { x: number; y: number }>()
let moved = 0
let queued: { x: number; y: number } | null = null
const local = (e: PointerEvent | WheelEvent) => { const r = stage.value!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }

function zoomAt(x: number, y: number, f: number) {
  const g = engine!.goal
  const before = engine!.ground(x, y)
  g.d = Math.max(1.1, Math.min(engine!.fit(.6), g.d * f))
  const after = engine!.ground(x, y)
  g.x = Math.max(-WORLD, Math.min(WORLD, g.x + before[0] - after[0]))
  g.y = Math.max(-WORLD, Math.min(WORLD, g.y + before[1] - after[1]))
}
function onDown(e: PointerEvent) {
  wake()
  pointers.set(e.pointerId, local(e))
  moved = 0
  stage.value!.setPointerCapture(e.pointerId)
}
function onMove(e: PointerEvent) {
  wake()
  const p = local(e), was = pointers.get(e.pointerId)
  if (!was) { if (e.pointerType === 'mouse') queueHover(p); return }
  const eng = engine!
  if (pointers.size === 2) {
    const other = [...pointers].find(([id]) => id !== e.pointerId)![1]
    const f = Math.hypot(was.x - other.x, was.y - other.y) / Math.max(1, Math.hypot(p.x - other.x, p.y - other.y))
    zoomAt((p.x + other.x) / 2, (p.y + other.y) / 2, f)
    moved += 9
  } else {
    moved += Math.abs(p.x - was.x) + Math.abs(p.y - was.y)
    if (e.shiftKey || e.buttons === 2 || layered.value) {
      eng.goal.yaw += (p.x - was.x) * .005
      eng.goal.pitch = Math.max(0, Math.min(1.42, eng.goal.pitch - (p.y - was.y) * .005))
    } else {
      const a = eng.ground(was.x, was.y), b = eng.ground(p.x, p.y)
      eng.goal.x = Math.max(-WORLD, Math.min(WORLD, eng.goal.x + a[0] - b[0]))
      eng.goal.y = Math.max(-WORLD, Math.min(WORLD, eng.goal.y + a[1] - b[1]))
    }
    if (moved > 5) hover.value = -1
  }
  pointers.set(e.pointerId, p)
}
function onUp(e: PointerEvent) {
  const p = pointers.get(e.pointerId)
  pointers.delete(e.pointerId)
  if (!p || moved > 6 || e.button === 2) return
  const i = engine!.pick(p.x, p.y, e.pointerType === 'mouse' ? 13 : 24)
  if (i >= 0) selectPaper(i, engine!.goal.d > 12)
  else clear()
}
function onWheel(e: WheelEvent) {
  wake()
  const p = local(e)
  zoomAt(p.x, p.y, Math.exp(Math.max(-120, Math.min(120, e.deltaMode ? e.deltaY * 30 : e.deltaY)) * .0022))
}
function queueHover(p: { x: number; y: number }) {
  if (!queued) requestAnimationFrame(() => {
    if (queued && engine) hover.value = engine.pick(queued.x, queued.y, 12)
    queued = null
  })
  queued = p
}
const zoomBtn = (f: number) => { wake(); if (engine) zoomAt(engine.width * (.5 + engine.goal.sx / 2), engine.height * (.5 - engine.goal.sy / 2), f) }

function onKey(e: KeyboardEvent) {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || e.ctrlKey || e.metaKey || !engine) return
  const step = engine.goal.d * .06, g = engine.goal
  const acts: Record<string, () => void> = {
    ArrowLeft: () => { g.x -= step }, ArrowRight: () => { g.x += step }, ArrowUp: () => { g.y += step }, ArrowDown: () => { g.y -= step },
    '+': () => zoomBtn(.75), '=': () => zoomBtn(.75), '-': () => zoomBtn(1.33), Escape: clear,
  }
  if (!acts[e.key] || document.querySelector('[aria-modal="true"]')) return
  e.preventDefault()
  wake()
  acts[e.key]()
}

let cleanup: (() => void)[] = []
onMounted(async () => {
  setNight(true)
  try {
    atlas.value = await loadAtlas()
    await nextTick()
    if (!canvas.value) return
    engine = new StarEngine(canvas.value, atlas.value)
  } catch (e: any) {
    console.error(e)
    error.value = e?.message || '星图没有加载成功'
    return
  }
  reader = createPaperReader()
  labels = new Labels(labelHost.value!, engine, selectRegion)
  engine.resize(stage.value!.clientWidth, stage.value!.clientHeight)
  home(true)
  // 开场：从远处推近
  engine.cam.d *= 1.5
  engine.cam.pitch = .7
  repaint()
  engine.onFrame = frame
  const ro = new ResizeObserver(() => {
    engine!.resize(stage.value!.clientWidth, stage.value!.clientHeight)
    if (pick.value) Object.assign(engine!.goal, { sx: offsets().sx, sy: offsets().sy })
    else home()
    wake()
  })
  ro.observe(stage.value!)
  const vis = () => (document.hidden ? engine!.stop() : wake())
  const wheel = (e: WheelEvent) => { e.preventDefault(); onWheel(e) }
  stage.value!.addEventListener('wheel', wheel, { passive: false })
  document.addEventListener('visibilitychange', vis)
  addEventListener('keydown', onKey)
  cleanup = [() => ro.disconnect(), () => document.removeEventListener('visibilitychange', vis), () => removeEventListener('keydown', onKey)]
  engine.start()

  try { titles.value = await loadTitles() } catch (e) { console.error(e) }
  openAt()
})
onUnmounted(() => {
  clearTimeout(typing)
  cleanup.forEach(f => f())
  labels?.dispose()
  reader?.close()
  engine?.dispose()
  engine = null
  setNight(false)
})

const heatWord = (h: number) => (h > .35 ? '升温' : h < -.35 ? '降温' : '持平')
const heatColor = (h: number) => (h > .35 ? HEAT.hot : h < -.35 ? HEAT.cold : undefined)
const pct = (v: number) => (v * 100).toFixed(1) + '%'
</script>

<template>
  <div class="atlas" data-theme="dark">
    <div ref="stage" class="stage" :class="{ hot: hover >= 0 }" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="e => pointers.delete(e.pointerId)" @pointerleave="hover = -1" @contextmenu.prevent>
      <canvas ref="canvas" role="img" :aria-label="`${fmt(atlas?.n || 0)} 篇论文按内容相似度排布的星图。可以用左侧的搜索和星区目录浏览同样的内容`"></canvas>
      <canvas ref="lines" aria-hidden="true"></canvas>
      <div ref="nameHost" class="names" aria-hidden="true"></div>
    </div>
    <div ref="labelHost" class="labels"></div>
    <div v-if="tip" ref="tipEl" class="tip" :data-conf="tip.conf"><strong>{{ tip.title }}</strong><span><i :style="{ background: STAR[tip.conf] }"></i>{{ tip.conf }} <span class="num">{{ tip.year }}</span>，{{ tip.tier }}</span></div>

    <div v-if="error" class="fail"><strong>星图没有显示出来</strong>{{ error }}<br><router-link to="/papers" class="btn">去论文列表</router-link></div>

    <aside v-else ref="side" class="side" :class="{ open: panel }" aria-label="搜索与筛选">
      <h1>论文星图</h1>
      <div class="ask">
        <AppIcon name="search" :size="18" />
        <input v-model="q" type="search" placeholder="标题词，或中文方向名" aria-label="点亮标题包含这个词的论文" autocomplete="off" spellcheck="false" @focus="wake" @input="wake">
        <button v-if="q" class="icon-btn" aria-label="清除搜索" @click="q = ''"><AppIcon name="close" :size="16" /></button>
        <button class="icon-btn more" :aria-expanded="panel" aria-label="筛选与星区目录" @click="panel = !panel"><AppIcon name="filter" :size="18" /></button>
      </div>
      <div v-if="hits" class="found" aria-live="polite">
        <p><b class="num">{{ fmt(hits.total) }}</b> 篇{{ hits.regions ? `在「${hits.regions.slice(0, 2).join('」「')}」${hits.regions.length > 2 ? '等区域' : ''}` : '标题里有它' }}</p>
        <YearBars v-if="hits.total" :values="hits.years" :totals="yearTotals" />
      </div>

      <div class="rest">
        <div class="row">
          <div class="seg" role="group" aria-label="视角"><button :aria-pressed="!layered" @click="layered = false">平面</button><button :aria-pressed="layered" @click="layered = true">分年</button></div>
          <div class="seg" role="group" aria-label="着色"><button :aria-pressed="mode === 'conf'" @click="mode = 'conf'">会议</button><button :aria-pressed="mode === 'heat'" @click="mode = 'heat'">冷热</button></div>
        </div>
        <p v-if="mode === 'heat'" class="ramp"><span>2025 年占比更低</span><i :style="{ background: `linear-gradient(90deg, ${HEAT.cold}, ${HEAT.mid}, ${HEAT.hot})` }"></i><span>更高</span></p>
        <ul class="checks" role="group" aria-label="会议">
          <li v-for="(c, i) in CONF_ORDER" :key="c"><button :aria-pressed="confs.has(i)" @click="toggle(confs, i, 5)"><i :style="{ background: mode === 'heat' ? undefined : STAR[c] }"></i>{{ c }}<span class="num">{{ fmt(confTotals[i]) }}</span></button></li>
        </ul>
        <ul class="checks years" role="group" aria-label="年份">
          <li v-for="(y, i) in [2023, 2024, 2025]" :key="y"><button :aria-pressed="years.has(i)" class="num" @click="toggle(years, i, 3)">{{ y }}</button></li>
        </ul>
        <nav aria-label="星区目录">
          <h2>星区目录</h2>
          <details v-for="g in groups" :key="g.name">
            <summary>{{ g.name }}<span class="num">{{ fmt(g.n) }}</span></summary>
            <button v-for="r in g.list" :key="r.i" :aria-current="pick?.kind === 'region' && pick.r === r.i" @click="wake(); selectRegion(r.i)">{{ r.name }}<em :style="{ color: heatColor(r.heat) }">{{ heatWord(r.heat) }}</em><span class="num">{{ fmt(r.n) }}</span></button>
          </details>
        </nav>
      </div>
    </aside>

    <Transition name="card">
      <section v-if="current || region" ref="card" class="card" :data-conf="current?.conf" aria-live="polite">
        <button class="icon-btn x" aria-label="关闭" @click="clear"><AppIcon name="close" :size="18" /></button>
        <template v-if="current">
          <p class="from"><i :style="{ background: STAR[current.conf] }"></i>{{ current.conf }} <span class="num">{{ current.year }}</span>，{{ current.tier }}</p>
          <h2 lang="en" class="vt-title">{{ current.title }}</h2>
          <p v-if="detail?.authors?.length" class="authors">{{ detail.authors.slice(0, 5).join(', ') }}<template v-if="detail.authors.length > 5"> 等 {{ detail.authors.length }} 人</template></p>
          <div class="acts">
            <router-link v-if="titles && atlas" class="btn btn-solid btn-sm" :to="paperTo(stub(atlas, titles, current.i))">打开论文</router-link>
            <button v-if="detail" class="btn btn-sm" :aria-pressed="library.isFavorite(detail.id)" @click="library.toggleFavorite(detail)"><AppIcon name="star" :size="15" />{{ library.isFavorite(detail.id) ? '已收藏' : '收藏' }}</button>
          </div>
          <p v-if="detail" class="abs">{{ detail.abstract_zh || detail.abstract_en || '这篇论文没有收录摘要。' }}</p>
          <p v-else class="abs wait">{{ detailState === 'error' ? '摘要没有加载成功，可以打开论文页查看。' : '正在取摘要…' }}</p>
          <h3>内容最接近的论文</h3>
          <ol class="list" @mouseleave="hover = -1"><li v-for="r in nearList" :key="r.i"><button @mouseenter="hover = r.i; wake()" @focus="hover = r.i; wake()" @click="selectPaper(r.i, true)"><span lang="en">{{ r.title }}</span><small><i :style="{ background: STAR[r.conf] }"></i>{{ r.conf }} <span class="num">{{ r.year }}</span></small></button></li></ol>
        </template>
        <template v-else-if="region">
          <p class="from">{{ region.group }}</p>
          <h2>{{ region.name }}</h2>
          <p class="sum"><b class="num">{{ fmt(region.n) }}</b> 篇，占比从 <span class="num">{{ pct(region.share[0]) }}</span> 到 <span class="num">{{ pct(region.share[2]) }}</span>，<span :style="{ color: heatColor(region.heat) }">{{ heatWord(region.heat) }}</span></p>
          <YearBars :values="region.years" :totals="yearTotals" />
          <p class="terms" lang="en">{{ region.terms.join(', ') }}</p>
          <h3>这片区域中心的论文</h3>
          <ol class="list" @mouseleave="hover = -1"><li v-for="r in samples" :key="r.i"><button @mouseenter="hover = r.i; wake()" @focus="hover = r.i; wake()" @click="selectPaper(r.i, true)"><span lang="en">{{ r.title }}</span><small><i :style="{ background: STAR[r.conf] }"></i>{{ r.conf }} <span class="num">{{ r.year }}</span></small></button></li></ol>
        </template>
      </section>
    </Transition>

    <div v-if="!error" ref="tools" class="tools">
      <button class="icon-btn" aria-label="随机打开一颗星" title="随机打开一颗星" @click="wake(); random()"><AppIcon name="dice" /></button>
      <button class="icon-btn" aria-label="放大" title="放大" @click="zoomBtn(.6)"><AppIcon name="plus" /></button>
      <button class="icon-btn" aria-label="缩小" title="缩小" @click="zoomBtn(1.6)"><AppIcon name="minus" /></button>
      <button class="icon-btn" aria-label="回到全图" title="回到全图" @click="wake(); clear(); home()"><AppIcon name="whole" /></button>
    </div>
  </div>
</template>

<style scoped>
.atlas { position: relative; height: calc(100dvh - var(--bar-h)); overflow: hidden; color: var(--ink); background: #060a0b; --edge: rgb(255 255 255 / .1); --pane: rgb(10 16 17 / .94); }
.stage, .stage canvas, .labels, .names { position: absolute; inset: 0; }
.stage { cursor: grab; touch-action: none; user-select: none; }
.stage:active { cursor: grabbing; }
.stage.hot { cursor: pointer; }
.stage canvas { width: 100%; height: 100%; }
.stage canvas + canvas, .names, .labels { pointer-events: none; }
.labels :deep(.star-label) { pointer-events: auto; cursor: pointer; }
.names :deep(.near-name) { position: absolute; left: 0; top: 0; width: 200px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-family: var(--serif); font-size: 13.5px; line-height: 1.3; color: #dbe4e0; -webkit-text-stroke: 3px rgb(5 9 10 / .85); paint-order: stroke fill; animation: fade .3s; }
.names :deep(.near-name.kin) { font-size: 14.5px; font-weight: 600; color: #fff; }
@keyframes fade { from { opacity: 0; } }

.tip { position: absolute; left: 0; top: 0; z-index: 3; max-width: min(340px, calc(100% - 16px)); padding: 11px 14px; pointer-events: none; background: rgb(18 27 27 / .96); border: 1px solid var(--edge); border-radius: var(--r); }
.tip strong { display: block; font-family: var(--serif); font-size: 16px; font-weight: 600; line-height: 1.35; margin-bottom: 5px; }
.tip span { font-size: 13px; color: var(--ink-2); }
.tip i, .from i, .checks i, .list i { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 7px; background: var(--ink-3); }

.side, .card { position: absolute; z-index: 2; top: 16px; max-height: calc(100% - 32px); background: var(--pane); border: 1px solid var(--edge); border-radius: var(--r-lg); }
.side { left: 16px; width: 288px; display: flex; flex-direction: column; padding: 16px 16px 0; overflow: hidden; }
h1 { font-size: 21px; }
.ask { display: flex; align-items: center; gap: 9px; margin-top: 10px; border-bottom: 1.5px solid var(--line-2); color: var(--ink-3); transition: border-color .2s; }
.ask:focus-within { border-color: var(--ink); }
.ask input { flex: 1; min-width: 0; height: 42px; border: 0; outline: none; background: none; font-size: 16px; color: var(--ink); }
.ask input::placeholder { color: var(--ink-3); opacity: 1; font-size: 15px; }
.ask input::-webkit-search-cancel-button { display: none; }
.ask .icon-btn { width: 32px; height: 32px; }
.ask .more { display: none; }
.found { margin-top: 12px; font-size: 14px; color: var(--ink-2); }
.found b { font-size: 21px; color: var(--ink); }
.rest { flex: 1; min-height: 0; margin: 16px -16px 0; padding: 0 16px 16px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.row { display: flex; gap: 8px; }
.row .seg { flex: 1; background: none; }
.row .seg button { flex: 1; min-height: 34px; padding: 0; text-align: center; }
.ramp { display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 13px; color: var(--ink-2); white-space: nowrap; }
.ramp i { flex: 1; height: 7px; border-radius: 4px; }
.checks { margin-top: 12px; }
.checks button { display: flex; align-items: center; width: 100%; min-height: 32px; padding: 0 6px; border-radius: var(--r); font-size: 14px; transition: background .15s, opacity .15s; }
.checks button:hover { background: rgb(255 255 255 / .06); }
.checks button[aria-pressed='false'] { opacity: .42; }
.checks .num:not(button) { margin-left: auto; color: var(--ink-3); font-size: 13px; }
.years { display: flex; gap: 4px; margin-top: 4px; }
.years li { flex: 1; }
.years button { justify-content: center; border: 1px solid var(--edge); }
nav h2 { margin: 18px 0 4px; font-size: 16px; }
details { border-top: 1px solid var(--edge); }
summary { display: flex; justify-content: space-between; padding: 8px 6px; font-size: 14px; cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary:hover { color: #fff; }
summary .num { color: var(--ink-3); font-size: 13px; }
details[open] summary { font-weight: 650; }
details button { display: flex; align-items: baseline; gap: 8px; width: 100%; padding: 6px 6px 6px 14px; font-size: 13.5px; color: var(--ink-2); border-radius: var(--r); }
details button:hover, details button[aria-current='true'] { background: rgb(255 255 255 / .07); color: var(--ink); }
details em { font-style: normal; font-size: 12.5px; color: var(--ink-3); margin-left: auto; white-space: nowrap; }
details button .num { width: 40px; text-align: right; color: var(--ink-3); }

.card { right: 16px; width: 372px; padding: 20px 22px 22px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.x { position: absolute; right: 8px; top: 8px; }
.from { font-size: 13.5px; color: var(--ink-2); padding-right: 32px; }
.card h2 { margin-top: 7px; font-size: 22px; font-weight: 640; line-height: 1.3; overflow-wrap: anywhere; }
.authors { margin-top: 8px; font-size: 14px; color: var(--ink-2); }
.acts { display: flex; gap: 8px; margin-top: 14px; }
.acts .btn:not(.btn-solid) { background: none; }
.acts [aria-pressed='true'] :deep(path) { fill: currentColor; }
.abs { margin-top: 16px; font-size: 14.5px; line-height: 1.8; color: #c3cdc9; display: -webkit-box; -webkit-line-clamp: 8; -webkit-box-orient: vertical; overflow: hidden; }
.abs.wait { color: var(--ink-3); }
.sum { margin: 10px 0 4px; font-size: 14.5px; color: var(--ink-2); }
.sum b { font-size: 22px; color: var(--ink); }
.terms { margin-top: 14px; font-family: var(--serif); font-style: italic; font-size: 15px; color: var(--ink-2); }
.card h3 { margin-top: 20px; padding-bottom: 6px; font-size: 15.5px; border-bottom: 1px solid var(--line-2); }
.list li + li { border-top: 1px solid var(--edge); }
.list button { width: 100%; padding: 9px 6px; margin: 0 -6px; box-sizing: content-box; border-radius: var(--r); }
.list button:hover, .list button:focus-visible { background: rgb(255 255 255 / .07); }
.list span[lang] { display: block; font-family: var(--serif); font-size: 15.5px; line-height: 1.35; }
.list small { font-size: 13px; color: var(--ink-3); }
.list i { width: 7px; height: 7px; margin-right: 6px; }
.card-enter-active, .card-leave-active { transition: opacity .2s, transform .35s var(--ease); }
.card-enter-from, .card-leave-to { opacity: 0; transform: translateX(24px); }

.tools { position: absolute; z-index: 1; left: 320px; bottom: 16px; display: flex; background: var(--pane); border: 1px solid var(--edge); border-radius: var(--r); }
.tools .icon-btn + .icon-btn { border-left: 1px solid var(--edge); border-radius: 0; }
.tools .icon-btn:hover { background: rgb(255 255 255 / .09); }
.fail { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; color: var(--ink-2); padding: 24px; }
.fail strong { font-family: var(--serif); font-size: 22px; color: var(--ink); }
.fail .btn { margin-top: 16px; justify-self: center; }

@media (max-width: 860px) {
  .atlas { height: calc(100dvh - var(--bar-h)); }
  .side { left: 8px; right: 8px; top: 8px; width: auto; padding: 4px 12px 0; }
  h1 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .ask { margin: 0; border-color: transparent; }
  .ask input { font-size: 16px; }
  .ask .more { display: inline-grid; width: 42px; height: 42px; }
  .found { margin: 0 0 12px; }
  .rest { display: none; }
  .side.open { max-height: 62%; }
  .side.open .rest { display: block; margin-top: 6px; }
  .checks button, .row .seg button { min-height: 42px; }
  summary, details button { padding-block: 11px; }
  .card { top: auto; bottom: 8px; left: 8px; right: 8px; width: auto; max-height: 46%; padding: 16px 16px 18px; }
  .card h2 { font-size: 19px; }
  .card-enter-from, .card-leave-to { transform: translateY(24px); }
  .tools { left: auto; right: 8px; bottom: 8px; flex-direction: column; }
  .tools .icon-btn { width: 44px; height: 44px; }
  .tools .icon-btn + .icon-btn { border-left: 0; border-top: 1px solid var(--edge); }
  .card ~ .tools { display: none; }
}
@media (max-width: 760px) { .atlas { height: calc(100dvh - var(--bar-h) - 63px - env(safe-area-inset-bottom)); } }
</style>
