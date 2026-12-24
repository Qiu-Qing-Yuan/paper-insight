<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { confOf, loadAtlas, loadTitles, loadWords, searchAtlas, stub, yearOf } from '../atlas/data'
import type { Atlas, Hits, Titles, Word, Words } from '../atlas/data'
import { HEAT, STAR, StarEngine } from '../atlas/engine'
import { BREADTH, REACH } from '../atlas/river'
import type { Stream } from '../atlas/river'
import { CONF_ORDER, fmt, yearSpan } from '../conf'
import { paperTo } from '../utils'
import { setNight } from '../ui'
import AppIcon from '../components/AppIcon.vue'

// 思潮之河：全部论文沿时间流动，看研究方向和用词逐年的涨落。
// 有几年数据就有几段河，导入新一年后自动变长
const route = useRoute()
const router = useRouter()
const still = matchMedia('(prefers-reduced-motion: reduce)').matches

const stage = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const tipEl = ref<HTMLElement | null>(null)
const ends = ref<HTMLElement[]>([])
const starts = ref<HTMLElement[]>([])
const ticks = ref<HTMLElement[]>([])
const twigs = ref<HTMLElement[]>([])
const atlas = shallowRef<Atlas | null>(null)
const titles = shallowRef<Titles | null>(null)
const words = shallowRef<Words | null>(null)
const streams = shallowRef<Stream[]>([])
const error = ref('')
const wide = ref(true)

const years = computed(() => atlas.value?.years || [])
const last = computed(() => Math.max(1, years.value.length - 1))
const pct = (v: number, d = 1) => (v * 100).toFixed(d) + '%'
/** 当年的会议录还没上线、占比沿用上一年的会议 */
const pending = computed(() => (atlas.value ? atlas.value.counts.flatMap((n, v) => (n ? [] : [`${confOf(v)} ${yearOf(v)}`])) : []))

// ===== 一句话结论，由数据生成 =====
const moves = computed(() => streams.value.map(s => ({ s, d: s.share[last.value] - s.share[0] })).sort((a, b) => b.d - a.d))
const headline = computed(() => {
  const up = moves.value[0], down = moves.value[moves.value.length - 1]
  if (!up || up.d <= 0) return null
  const passed = streams.value.filter(s => s !== up.s && s.rank[0] < up.s.rank[0] && s.rank[last.value] > up.s.rank[last.value])
  return { up, down, passed }
})
const times = (a: number, b: number) => { const k = b / Math.max(a, 1e-9); return k >= 100 ? '百倍以上' : k >= 10 ? `${Math.round(k)} 倍` : `${k.toFixed(1)} 倍` }

// ===== 用词 =====
type Kind = keyof Words
const KINDS: [Kind, string, string][] = [['rising', '涨得最快', '占比涨幅最大的标题用词'], ['falling', '退得最快', '占比跌幅最大的标题用词'], ['fresh', '新出现', '最早一年几乎没有人用'], ['peaked', '来了又走', '中间冲高，最新一年回落']]
const kind = ref<Kind>('rising')
const q = ref(String(route.query.q || ''))
const hits = computed<Hits | null>(() => (atlas.value && titles.value ? searchAtlas(atlas.value, titles.value, q.value) : null))
const peak = computed(() => Math.max(...(hits.value?.share || [0]), 1e-9))
const spark = (w: Word) => { const top = Math.max(...w.share, 1e-9); return w.share.map(v => Math.max(.05, v / top)) }
const change = (w: Word) => (w.n[0] <= 1 && w.share[last.value] > w.share[0] ? `${w.n[last.value]} 篇` : w.share[last.value] >= w.share[0] ? `×${(w.share[last.value] / Math.max(w.share[0], 1e-9)).toFixed(1)}` : `−${Math.round((1 - w.share[last.value] / w.share[0]) * 100)}%`)
const verdict = computed(() => {
  const h = hits.value
  if (!h || !h.total) return ''
  const a = h.share[0], b = h.share[last.value], top = h.share.indexOf(Math.max(...h.share))
  const by = h.english ? `按英文 ${h.english.join(' + ')} 查找，` : h.regions ? `取「${h.regions.slice(0, 2).join('」「')}」${h.regions.length > 2 ? '等' : ''}方向的论文，` : ''
  return by + trend(h, a, b, top)
})
function trend(h: Hits, a: number, b: number, top: number) {
  if (h.years[0] <= 1) return `${years.value[0]} 年几乎没有，${years.value[last.value]} 年到了 ${pct(b, 2)}`
  if (top > 0 && top < last.value && h.share[top] > Math.max(a, b) * 1.35) return `${years.value[top]} 年最热，之后回落`
  return b > a * 1.15 ? `${yearSpan(years.value.length)}里涨到 ${times(a, b)}` : b < a * .87 ? `${yearSpan(years.value.length)}里跌掉 ${Math.round((1 - b / a) * 100)}%` : '基本持平'
}
function say(w: string) { q.value = q.value === w ? '' : w }

// ===== 展开一条水流 =====
const focus = ref(-1)
const hover = ref<{ s: number; r: number; tau: number; i: number } | null>(null)
const table = ref(false)
const inner = computed(() => (focus.value >= 0 && atlas.value ? streams.value[focus.value].regions.map(r => ({ r, ...atlas.value!.regions[r] })) : []))
const tip = computed(() => {
  const h = hover.value, a = atlas.value
  if (!h || !a) return null
  const y = Math.max(0, Math.min(last.value, Math.floor(h.tau))), s = streams.value[h.s], r = a.regions[h.r]
  return { year: years.value[y], stream: s.name, share: s.share[y], rank: s.rank[y] + 1, region: r.name, part: r.share[y], paper: h.i >= 0 && titles.value ? { title: titles.value.titles[h.i], conf: confOf(a.vol[h.i]), year: yearOf(a.vol[h.i]) } : null }
})
function open(s: number) {
  if (ride.value) stopRide()
  focus.value = focus.value === s ? -1 : s
}

let engine: StarEngine | null = null
let owner: Int16Array // 小方向 → 所属水流

/** 全景：宽屏时间从左到右，窄屏从下到上 */
function home(instant = false) {
  if (!engine) return
  const W = engine.width, H = engine.height, fov = Math.tan(Math.PI / 9), aspect = W / H, L = years.value.length * REACH
  const pad = wide.value ? { l: 182, r: 214, t: 96, b: 200 } : { l: 14, r: 14, t: 128, b: 196 }
  const fx = 1 - (pad.l + pad.r) / W, fy = 1 - (pad.t + pad.b) / H, pitch = wide.value ? .5 : .42
  const [along, across] = wide.value ? [L, BREADTH] : [BREADTH, L]
  const lean = across / 2 * Math.sin(pitch)
  const d = Math.max(along / 2 / (fov * aspect * fx) + lean * (wide.value ? 1 : .35), (across / 2 * Math.cos(pitch) + .8) / (fov * fy) + lean * .3)
  engine.goal = { x: 0, y: 0, d, pitch, yaw: wide.value ? 0 : Math.PI / 2, sx: (pad.l - pad.r) / W, sy: (pad.b - pad.t) / H }
  if (instant) engine.jump()
}

function light() {
  if (!engine) return
  const on = focus.value >= 0 ? focus.value : hover.value?.s ?? -1
  for (let r = 0; r < engine.laneGoal.length; r++) {
    const mine = on < 0 || owner[r] === on
    engine.laneGoal[r] = mine ? (focus.value >= 0 && hover.value && hover.value.s === on && hover.value.r !== r ? .62 : 1) : focus.value >= 0 ? .2 : .3
  }
  wake()
}
watch([focus, hover], light)
watch(focus, s => {
  engine?.lay(s)
  hover.value = null
  router.replace({ query: { ...route.query, s: s >= 0 ? streams.value[s].name : undefined } })
})
let typing: ReturnType<typeof setTimeout> | undefined
watch(hits, h => {
  engine?.paint({ mode: 'conf', lit: h?.set || null })
  wake()
  clearTimeout(typing)
  typing = setTimeout(() => router.replace({ query: { ...route.query, q: q.value || undefined } }), 400)
})

// ===== 顺流而下：镜头贴着水面，从最早一年漂到最新一年 =====
const ride = ref(false)
const front = ref(0)
const chapter = computed(() => Math.max(0, Math.min(last.value, Math.floor(front.value))))
/** 每一年的字幕：涨得最多的方向、名次变化，以及当年窜得最快的词 */
const captions = computed(() => years.value.map((year, y) => {
  const list = [...streams.value].sort((a, b) => a.rank[y] - b.rank[y])
  if (!y) return { year, text: `${list[0].name}是最宽的一条，占 ${pct(list[0].share[0])}；${list[1].name}和${list[2].name}紧随其后。`, words: [] as string[] }
  const gain = [...streams.value].sort((a, b) => (b.share[y] - b.share[y - 1]) - (a.share[y] - a.share[y - 1]))
  const up = gain[0], down = gain[gain.length - 1], climbed = up.rank[y - 1] - up.rank[y]
  const pool = words.value ? [...words.value.rising, ...words.value.fresh, ...words.value.peaked] : []
  const hot = [...new Map(pool.map(w => [w.w, w])).values()].filter(w => w.n[y] >= 15).sort((a, b) => Math.log2((b.share[y] + 4e-4) / (b.share[y - 1] + 4e-4)) - Math.log2((a.share[y] + 4e-4) / (a.share[y - 1] + 4e-4))).slice(0, 4).map(w => w.w)
  return { year, text: `${up.name}从 ${pct(up.share[y - 1])} 涨到 ${pct(up.share[y])}${climbed > 0 ? `，升到第 ${up.rank[y] + 1}` : ''}；${down.name}从 ${pct(down.share[y - 1])} 落到 ${pct(down.share[y])}。`, words: hot }
}))
function startRide() {
  if (!engine) return
  focus.value = -1
  hover.value = null
  if (still) { front.value = years.value.length; return }
  ride.value = true
  front.value = 0
  engine.front = 0
  wake()
}
function stopRide() {
  ride.value = false
  if (!engine) return
  engine.front = years.value.length + 1
  engine.signGoal = 0
  home()
}

// ===== 每帧 =====
let idle = 0
let settled = 0 // 河流成形后标注才淡入
function wake() { idle = 0; if (engine && !document.hidden) engine.start() }
function frame(dt: number) {
  const e = engine!, Y = years.value.length
  if (ride.value) {
    front.value = Math.min(Y + .35, front.value + dt / 4.6 * (front.value < .12 ? .5 : 1))
    e.front = front.value
    const at = Math.min(Y - .3, front.value)
    e.goal = { x: e.reach(at) - .6, y: Math.sin(at * 1.3) * 1.6, d: wide.value ? 10.5 : 13, pitch: 1.13, yaw: Math.PI / 2 - .16 * Math.cos(at * 1.1), sx: 0, sy: wide.value ? -.16 : .06 }
    e.era = Math.max(0, Math.min(Y - 1, front.value - .5))
    e.signGoal = 1
    e.signAt = { x: .5, y: wide.value ? .84 : .82, w: Math.min(.84, .5 * e.height / e.width * 2) }
    if (front.value >= Y + .35) stopRide()
    idle = 0
  }
  settled += ((e.flow > .985 && !ride.value ? 1 : 0) - settled) * Math.min(1, dt * (ride.value ? 9 : 3.4))
  place(e)
  if (tipEl.value && hover.value) {
    const w = tipEl.value.offsetWidth, h = tipEl.value.offsetHeight, { x, y } = pointer
    tipEl.value.style.transform = `translate(${Math.max(8, Math.min(e.width - w - 8, x + 18 + w > e.width ? x - w - 14 : x + 18)).toFixed(0)}px, ${Math.max(8, Math.min(e.height - h - 8, y - h / 2)).toFixed(0)}px)`
  }
  if ((idle += dt) > 60) e.stop()
}

/** 水流两端的名字、年份刻度。相邻的名字挤在一起时互相推开 */
function place(e: StarEngine) {
  const Y = years.value.length, show = settled.toFixed(3)
  const spread = (list: { el: HTMLElement; x: number; y: number; h: number }[]) => {
    list.sort((a, b) => a.y - b.y)
    for (let k = 0; k < 24; k++) for (let i = 1; i < list.length; i++) {
      const over = (list[i - 1].h + list[i].h) / 2 - (list[i].y - list[i - 1].y)
      if (over > 0) { list[i - 1].y -= over / 2; list[i].y += over / 2 }
    }
    for (const l of list) l.el.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translateY(-50%)`
  }
  const mids = streams.value.map((s, k) => [0.02, Y - .02].map(tau => {
    const edge = s.regions.map(r => e.lane(r, tau)), hi = Math.max(...edge.map(l => l[0] + l[1])), lo = Math.min(...edge.map(l => l[0] - l[1]))
    return { y: (hi + lo) / 2, k }
  }))
  if (wide.value) {
    for (const [side, els] of [[0, starts.value], [1, ends.value]] as const) {
      const list = els.map((el, k) => {
        const [x, y] = e.project(e.reach(side ? Y - .02 : .02), mids[k][side].y)
        el.style.opacity = focus.value >= 0 && focus.value !== k ? String(.35 * settled) : show
        return { el, x: side ? x + 14 : x - 14 - el.offsetWidth, y, h: focus.value >= 0 && side && focus.value === k ? inner.value.length * 23 + 34 : el.offsetHeight + 1 }
      })
      spread(list)
    }
    // 展开时，小方向的名字贴着各自的水流
    const base = ends.value[focus.value]?.getBoundingClientRect(), top = stage.value!.getBoundingClientRect()
    twigs.value.forEach((el, i) => {
      el.style.opacity = show
      if (base) el.style.transform = `translate(${(base.left - top.left).toFixed(1)}px, ${(base.top - top.top + base.height / 2 + (i - (inner.value.length - 1) / 2) * 23 + 14).toFixed(1)}px) translateY(-50%)`
    })
    if (base && inner.value.length) ends.value[focus.value].style.transform += ` translateY(${(-inner.value.length * 23 / 2 - 4).toFixed(0)}px)`
  } else {
    // 窄屏：名字竖排在最新一年的水流里
    ends.value.forEach((el, k) => {
      const [x, y] = e.project(e.reach(Y - .42), mids[k][1].y), [a] = e.project(e.reach(Y - .42), mids[k][1].y + streams.value[k].share[last.value] * (BREADTH - 3) / 2)
      const room = Math.abs(a - x) * 2
      el.style.opacity = String((room > 13 || focus.value === k ? 1 : 0) * settled * (focus.value >= 0 && focus.value !== k ? .3 : 1))
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`
    })
    twigs.value.forEach((el, i) => {
      // 太细的水流写不下名字，点它时提示里有
      const at = Y - Math.min(1.75, Y * .55), [mid, half] = e.lane(inner.value[i].r, at), [x, y] = e.project(e.reach(at), mid), [a] = e.project(e.reach(at), mid + half)
      el.style.opacity = Math.abs(a - x) * 2 > 12.5 ? show : '0'
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`
    })
  }
  ticks.value.forEach((el, y) => {
    const [x, py] = wide.value ? e.project(e.reach(y + .5), -BREADTH / 2 - 1.05) : e.project(e.reach(y + .5), BREADTH / 2 + .1)
    el.style.opacity = show
    el.style.transform = wide.value ? `translate(${x.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -30%)` : `translate(${Math.max(4, x - 30).toFixed(1)}px, ${py.toFixed(1)}px) translateY(-50%)`
  })
}

// ===== 指针 =====
const pointer = { x: 0, y: 0 }
let drag: { x: number; y: number; far: number } | null = null
let queued = false
function look(e: PointerEvent) {
  const r = stage.value!.getBoundingClientRect()
  pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top
  if (drag) {
    drag.far += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y)
    if (engine && !ride.value) {
      engine.goal.yaw += (e.clientX - drag.x) * .003
      engine.goal.pitch = Math.max(0, Math.min(1.3, engine.goal.pitch - (e.clientY - drag.y) * .003))
    }
    drag.x = e.clientX; drag.y = e.clientY
  }
  wake()
  if (queued || e.pointerType !== 'mouse' || ride.value || (drag && drag.far > 6)) return
  queued = true
  requestAnimationFrame(() => { queued = false; feel() })
}
function feel(reachPx = 7) {
  if (!engine || !atlas.value) return
  const at = settled > .5 ? engine.wade(pointer.x, pointer.y) : null
  if (!at) { if (hover.value) hover.value = null; return }
  const i = engine.pick(pointer.x, pointer.y, reachPx), r = i >= 0 ? atlas.value.region[i] : at.region
  hover.value = { s: owner[r], r, tau: at.tau, i }
}
function onDown(e: PointerEvent) { drag = { x: e.clientX, y: e.clientY, far: 0 }; wake() }
function onUp(e: PointerEvent) {
  const d = drag
  drag = null
  if (!d || d.far > 6 || ride.value) return
  look(e)
  feel(e.pointerType === 'mouse' ? 7 : 10)
  const h = hover.value
  if (!h) { focus.value = -1; return }
  // 全景里点水流先展开它；展开后再点到某篇论文就打开
  if (focus.value === h.s && h.i >= 0 && titles.value) router.push(paperTo(stub(atlas.value!, titles.value, h.i)))
  else if (focus.value !== h.s) focus.value = h.s
}
function zoom(f: number) { if (engine && !ride.value) { engine.goal.d = Math.max(9, Math.min(90, engine.goal.d * f)); wake() } }
function onKey(e: KeyboardEvent) {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || e.ctrlKey || e.metaKey || document.querySelector('[aria-modal="true"], dialog[open]')) return
  if (e.key === 'Escape') { if (ride.value) stopRide(); else if (table.value) table.value = false; else if (focus.value >= 0) focus.value = -1; else q.value = '' }
  else if (e.key === ' ' && !(e.target as HTMLElement).closest?.('button, a, summary')) { e.preventDefault(); if (ride.value) stopRide(); else startRide() }
}

let cleanup: (() => void)[] = []
let opening: ReturnType<typeof setTimeout> | undefined
onMounted(async () => {
  setNight(true)
  try {
    atlas.value = await loadAtlas()
    await nextTick()
    if (!canvas.value) return
    engine = new StarEngine(canvas.value, atlas.value)
  } catch (e: any) {
    console.error(e)
    error.value = e?.message || '数据没有加载成功'
    return
  }
  streams.value = engine.streams
  owner = new Int16Array(atlas.value.regions.length)
  streams.value.forEach((s, k) => s.regions.forEach(r => { owner[r] = k }))
  engine.drift = false
  const measure = () => {
    wide.value = stage.value!.clientWidth > 860
    engine!.resize(stage.value!.clientWidth, stage.value!.clientHeight)
  }
  measure()
  // 开场：先是熟悉的星图，接着整片星空倾斜、流成一条河
  engine.goal = { x: 0, y: 0, d: engine.fit(1, .95), pitch: .1, yaw: 0, sx: 0, sy: 0 }
  engine.jump()
  engine.cam.d *= 1.25
  engine.lay()
  await nextTick()
  engine.onFrame = frame
  engine.start()
  opening = setTimeout(() => {
    if (!engine) return
    engine.flowGoal = 1
    home()
    const s = streams.value.findIndex(v => v.name === route.query.s)
    if (s >= 0) focus.value = s
  }, still ? 0 : 900)
  const ro = new ResizeObserver(() => { measure(); if (engine!.flowGoal && !ride.value) home(); wake() })
  ro.observe(stage.value!)
  const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * .0016)) }
  stage.value!.addEventListener('wheel', wheel, { passive: false })
  const vis = () => (document.hidden ? engine!.stop() : wake())
  document.addEventListener('visibilitychange', vis)
  addEventListener('keydown', onKey)
  cleanup = [() => ro.disconnect(), () => document.removeEventListener('visibilitychange', vis), () => removeEventListener('keydown', onKey)]
  loadWords().then(w => { words.value = w }).catch(console.error)
  loadTitles().then(t => { titles.value = t }).catch(console.error)
})
onUnmounted(() => {
  clearTimeout(opening)
  clearTimeout(typing)
  cleanup.forEach(f => f())
  engine?.dispose()
  engine = null
  setNight(false)
})
watch(() => route.query.q, v => { if (String(v || '') !== q.value) q.value = String(v || '') })
</script>

<template>
  <div class="trends" :class="{ riding: ride, narrow: !wide }" data-theme="dark">
    <div ref="stage" class="stage" :class="{ hot: hover }" @pointerdown="onDown" @pointermove="look" @pointerup="onUp" @pointercancel="drag = null" @pointerleave="hover = null; drag = null">
      <canvas ref="canvas" role="img" :aria-label="`${fmt(atlas?.n || 0)} 篇论文按年份流动的河，每条水流是一个研究方向，宽度是当年占比。点「看数字」可以得到同样内容的表格`"></canvas>
    </div>
    <div v-if="error" class="fail"><strong>思潮之河没有显示出来</strong>{{ error }}<br><router-link to="/papers" class="btn">去论文列表</router-link></div>

    <template v-else>
      <header class="head">
        <h1>思潮之河</h1>
        <p v-if="headline"><b>{{ headline.up.s.name }}</b>从 {{ pct(headline.up.s.share[0], 0) }} 涨到 {{ pct(headline.up.s.share[last], 0) }}<template v-if="headline.passed.length">，{{ yearSpan(years.length) }}里越过了{{ headline.passed.map(s => s.name).join('、') }}</template>；<b>{{ headline.down.s.name }}</b>从 {{ pct(headline.down.s.share[0], 0) }} 退到 {{ pct(headline.down.s.share[last], 0) }}。</p>
      </header>

      <div class="marks">
        <template v-if="wide">
          <button v-for="(s, k) in streams" :key="'a' + s.name" ref="starts" class="mark start" tabindex="-1" aria-hidden="true" @click="open(k)">{{ s.name }}<span class="num">{{ pct(s.share[0]) }}</span></button>
        </template>
        <button v-for="(s, k) in streams" :key="'b' + s.name" ref="ends" class="mark end" :aria-pressed="focus === k" :aria-label="`${s.name}，${years[0]} 年 ${pct(s.share[0])}，${years[last]} 年 ${pct(s.share[last])}`" @click="open(k)" @mouseenter="hover = { s: k, r: s.regions[0], tau: last + .5, i: -1 }; wake()" @mouseleave="hover = null">
          {{ s.name }}<span v-if="wide" class="num">{{ pct(s.share[last]) }}</span><em v-if="wide" class="num" :style="{ color: s.share[last] > s.share[0] ? HEAT.hot : HEAT.cold }">{{ s.share[last] > s.share[0] ? '+' : '−' }}{{ Math.abs((s.share[last] - s.share[0]) * 100).toFixed(1) }}</em>
        </button>
        <span v-for="r in inner" :key="r.name" ref="twigs" class="twig" :class="{ on: hover?.r === r.r }">{{ r.name }}<span v-if="wide" class="num">{{ pct(r.share[last]) }}</span></span>
        <span v-for="y in years" :key="y" ref="ticks" class="tick num">{{ y }}</span>
      </div>

      <div v-if="tip && hover && !ride" ref="tipEl" class="tip">
        <template v-if="tip.paper"><strong lang="en">{{ tip.paper.title }}</strong><span><i :style="{ background: STAR[tip.paper.conf] }"></i>{{ tip.paper.conf }} <span class="num">{{ tip.paper.year }}</span></span></template>
        <p><b>{{ tip.stream }}</b><span class="num">{{ tip.year }}</span> 年占 <span class="num">{{ pct(tip.share) }}</span>，第 {{ tip.rank }}</p>
        <p>{{ tip.region }}占 <span class="num">{{ pct(tip.part) }}</span></p>
      </div>

      <Transition name="fade">
        <div v-if="ride && captions[chapter]" :key="chapter" class="caption" aria-live="polite">
          <p>{{ captions[chapter].text }}</p>
          <p v-if="captions[chapter].words.length" class="new">标题里窜得最快的词：<i v-for="w in captions[chapter].words" :key="w" lang="en">{{ w }}</i></p>
        </div>
      </Transition>

      <div class="acts">
        <button class="launch" @click="ride ? stopRide() : startRide()"><AppIcon :name="ride ? 'close' : 'play'" :size="18" />{{ ride ? '回到全景' : '顺流而下' }}</button>
        <button v-if="focus >= 0 && !ride" class="btn" @click="focus = -1"><AppIcon name="whole" :size="16" />看全部方向</button>
        <button v-if="!ride" class="btn" :aria-expanded="table" @click="table = !table">看数字</button>
      </div>

      <section class="deck" aria-label="标题用词的逐年变化">
        <div class="ask">
          <AppIcon name="search" :size="19" />
          <input v-model="q" type="search" placeholder="说一个词，看它逐年涨落" aria-label="标题词，或中文方向名" autocomplete="off" spellcheck="false" @focus="wake">
          <button v-if="q" class="icon-btn" aria-label="清除" @click="q = ''"><AppIcon name="close" :size="16" /></button>
        </div>

        <div v-if="hits" class="answer" aria-live="polite">
          <template v-if="hits.total">
            <p class="verdict"><b lang="en">{{ q.trim() }}</b>{{ verdict }}</p>
            <ol class="bars"><li v-for="(y, i) in years" :key="y"><span class="num v">{{ pct(hits.share[i], hits.share[i] < .01 ? 2 : 1) }}</span><i :style="{ height: `${Math.max(2, hits.share[i] / peak * 100)}%` }"></i><span class="num">{{ y }}</span><small class="num">{{ fmt(hits.years[i]) }} 篇</small></li></ol>
            <router-link class="more" :to="{ path: '/atlas', query: { q } }">在星图里看这 {{ fmt(hits.total) }} 篇<AppIcon name="right" :size="14" /></router-link>
          </template>
          <p v-else class="verdict">标题里没有出现过这个词，换个说法试试。</p>
        </div>
        <template v-else>
          <div class="tabs" role="group" aria-label="词的类型"><button v-for="[k, name, note] in KINDS" :key="k" :aria-pressed="kind === k" :title="note" @click="kind = k">{{ name }}</button></div>
          <ul v-if="words" class="words">
            <li v-for="w in words[kind]" :key="w.w"><button lang="en" @click="say(w.w)"><span class="spark" aria-hidden="true"><i v-for="(h, i) in spark(w)" :key="i" :style="{ height: h * 100 + '%' }"></i></span>{{ w.w }}<em class="num">{{ change(w) }}</em></button></li>
          </ul>
        </template>
      </section>

      <p class="foot">宽度是当年占比：先算每个会议内部的占比，再对{{ ['', '一', '两', '三', '四', '五'][CONF_ORDER.length] }}个会议取平均。<b :style="{ color: HEAT.hot }">暖色</b>高于这个方向自己的多年平均，<b :style="{ color: HEAT.cold }">冷色</b>低于平均。<template v-if="pending.length">{{ pending.join('、') }} 的会议录还没上线，占比沿用上一年。</template></p>

      <Transition name="card">
        <section v-if="table && !ride" class="sheet" aria-label="各方向逐年占比">
          <button class="icon-btn x" aria-label="关闭" @click="table = false"><AppIcon name="close" :size="18" /></button>
          <h2>各方向逐年占比</h2>
          <table>
            <thead><tr><th scope="col">方向</th><th v-for="y in years" :key="y" scope="col" class="num">{{ y }}</th><th scope="col">变化</th></tr></thead>
            <tbody>
              <template v-for="(s, k) in streams" :key="s.name">
                <tr class="g"><th scope="row"><button @click="open(k)">{{ s.name }}</button></th><td v-for="(v, y) in s.share" :key="y" class="num">{{ pct(v) }}</td><td class="num" :style="{ color: s.share[last] > s.share[0] ? HEAT.hot : HEAT.cold }">{{ s.share[last] > s.share[0] ? '+' : '−' }}{{ Math.abs((s.share[last] - s.share[0]) * 100).toFixed(1) }}</td></tr>
                <template v-if="focus === k"><tr v-for="r in inner" :key="r.name"><th scope="row">{{ r.name }}</th><td v-for="(v, y) in r.share" :key="y" class="num">{{ pct(v) }}</td><td class="num">{{ r.share[last] > r.share[0] ? '+' : '−' }}{{ Math.abs((r.share[last] - r.share[0]) * 100).toFixed(1) }}</td></tr></template>
              </template>
            </tbody>
          </table>
        </section>
      </Transition>
    </template>
  </div>
</template>

<style scoped>
.trends { position: relative; height: calc(100dvh - var(--bar-h)); min-height: 520px; overflow: hidden; color: var(--ink); background: #060a0b; --edge: rgb(255 255 255 / .1); --pane: rgb(10 16 17 / .94); }
.stage, .stage canvas, .marks { position: absolute; inset: 0; }
.stage { cursor: grab; touch-action: none; user-select: none; }
.stage.hot { cursor: pointer; }
.stage canvas { width: 100%; height: 100%; }
.marks { pointer-events: none; overflow: hidden; }

.head { position: absolute; left: 28px; top: 20px; max-width: min(760px, calc(100% - 56px)); pointer-events: none; transition: opacity .4s; }
h1 { font-size: clamp(26px, 2.6vw, 36px); line-height: 1.15; }
.head p { margin-top: 7px; font-size: 16px; color: #c5cfcb; text-shadow: 0 0 14px #060a0b, 0 0 4px #060a0b; }
.head b { color: #fff; }

.mark, .twig, .tick { position: absolute; left: 0; top: 0; opacity: 0; white-space: nowrap; line-height: 1.25; will-change: transform; }
.mark { pointer-events: auto; font-size: 15px; font-weight: 650; color: #eef3f0; }
.mark .num { margin-left: 8px; font-size: 13.5px; font-weight: 500; color: var(--ink-2); }
.mark em { margin-left: 7px; font-style: normal; font-size: 13px; font-weight: 650; }
.mark:hover, .mark[aria-pressed='true'] { color: #fff; text-decoration: underline; text-underline-offset: 4px; }
.start { font-size: 14px; font-weight: 550; color: #b9c6c1; }
.twig { font-size: 13.5px; color: #b9c6c1; transition: color .15s; }
.twig .num { margin-left: 7px; color: var(--ink-3); }
.twig.on { color: #fff; }
.tick { font-size: 21px; font-weight: 700; color: #dfe7e3; text-shadow: 0 0 12px #060a0b; }

.tip { position: absolute; left: 0; top: 0; z-index: 3; width: max-content; max-width: min(330px, calc(100% - 16px)); padding: 11px 14px; pointer-events: none; background: rgb(18 27 27 / .96); border: 1px solid var(--edge); border-radius: var(--r); font-size: 13.5px; color: var(--ink-2); }
.tip strong { display: block; font-family: var(--serif); font-size: 16px; font-weight: 600; line-height: 1.35; color: var(--ink); }
.tip strong + span { display: block; margin: 4px 0 8px; padding-bottom: 8px; border-bottom: 1px solid var(--edge); }
.tip i { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 7px; }
.tip b { color: var(--ink); margin-right: 8px; }

.acts { position: absolute; right: 28px; top: 22px; display: flex; gap: 8px; }
.acts .btn, .launch { min-height: 40px; }
.acts .btn { background: var(--pane); }
.launch { display: inline-flex; align-items: center; gap: 8px; padding: 0 17px 0 13px; border-radius: var(--r); font-size: 14.5px; font-weight: 650; background: #f2f5f3; color: #0b1011; transition: background .15s; }
.launch:hover { background: #fff; }

.deck { position: absolute; left: 28px; right: 28px; bottom: 38px; height: 118px; display: grid; grid-template-columns: 300px minmax(0, 1fr); grid-template-rows: 34px minmax(0, 1fr); gap: 10px 34px; transition: opacity .35s, transform .5s var(--ease); }
.ask { grid-row: 1 / 3; align-self: start; display: flex; align-items: center; gap: 10px; border-bottom: 2px solid var(--line-2); color: var(--ink-3); transition: border-color .2s; }
.ask:focus-within { border-color: var(--ink); }
.ask input { flex: 1; min-width: 0; height: 46px; border: 0; outline: none; background: none; font-family: var(--serif); font-size: 23px; color: var(--ink); }
.ask input::placeholder { font-family: var(--ui); font-size: 15.5px; color: var(--ink-3); opacity: 1; }
.ask input::-webkit-search-cancel-button { display: none; }
.tabs { display: flex; gap: 22px; }
.tabs button { font-size: 15px; font-weight: 600; color: var(--ink-3); border-bottom: 2px solid transparent; transition: color .15s, border-color .15s; }
.tabs button:hover { color: var(--ink); }
.tabs button[aria-pressed='true'] { color: var(--ink); border-color: var(--ink); }
.words { display: flex; flex-flow: column wrap; align-content: flex-start; gap: 2px 26px; height: 74px; overflow: auto hidden; overscroll-behavior-x: contain; scrollbar-width: thin; }
.words button { display: flex; align-items: center; gap: 9px; height: 34px; font-family: var(--serif); font-size: 17px; white-space: nowrap; color: #d8e0dc; transition: color .15s; }
.words button:hover { color: #fff; }
.words em { font-family: var(--ui); font-style: normal; font-size: 12.5px; color: var(--ink-3); }
.spark { display: flex; align-items: flex-end; gap: 1.5px; height: 18px; }
.spark i { width: 4px; background: currentColor; border-radius: 1px 1px 0 0; opacity: .75; }

.answer { grid-row: 1 / 3; grid-column: 2; display: flex; align-items: flex-end; gap: 40px; }
.verdict { align-self: center; max-width: 15em; font-size: 16px; line-height: 1.5; color: var(--ink-2); }
.verdict b { display: block; font-family: var(--serif); font-size: 27px; line-height: 1.2; color: #fff; overflow-wrap: anywhere; }
.bars { display: flex; gap: 14px; height: 118px; }
.bars li { display: grid; grid-template-rows: 18px minmax(0, 1fr) 20px 16px; justify-items: center; align-items: end; width: 62px; }
.bars i { width: 100%; min-height: 2px; background: linear-gradient(#fff, #9fb0aa); border-radius: 3px 3px 0 0; transition: height .5s var(--ease); }
.bars .v { font-size: 13px; font-weight: 650; }
.bars span { font-size: 13px; color: var(--ink-2); }
.bars small { font-size: 12px; line-height: 1; color: var(--ink-3); }
.more { display: inline-flex; align-items: center; gap: 4px; font-size: 14.5px; font-weight: 600; text-decoration: underline; text-decoration-color: rgb(255 255 255 / .35); text-underline-offset: 5px; }
.more:hover { text-decoration-color: #fff; }
.foot { position: absolute; left: 28px; right: 28px; bottom: 10px; font-size: 12.5px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: opacity .35s; }

.caption { position: absolute; left: 50%; bottom: 52px; width: min(760px, calc(100% - 48px)); transform: translateX(-50%); text-align: center; text-shadow: 0 0 18px #04080a, 0 0 5px #04080a; }
.caption p { font-family: var(--serif); font-size: clamp(19px, 2vw, 27px); font-weight: 640; line-height: 1.5; text-wrap: balance; }
.caption .new { margin-top: 8px; font-family: var(--ui); font-size: 15px; font-weight: 450; color: #c5cfcb; }
.caption i { font-family: var(--serif); font-size: 18px; margin-right: 14px; color: #fff; }
.riding .head, .riding .foot { opacity: 0; }
.riding .deck { opacity: 0; transform: translateY(30px); visibility: hidden; transition: opacity .35s, transform .5s var(--ease), visibility 0s .4s; }

.sheet { position: absolute; z-index: 4; right: 28px; top: 76px; max-height: calc(100% - 96px); padding: 18px 22px; overflow: auto; background: var(--pane); border: 1px solid var(--edge); border-radius: var(--r-lg); }
.sheet h2 { font-size: 18px; margin-bottom: 8px; }
.x { position: absolute; right: 8px; top: 8px; }
table { border-collapse: collapse; font-size: 14px; }
th { font-weight: 450; text-align: left; padding: 5px 18px 5px 0; color: var(--ink-2); }
td, thead th + th { text-align: right; padding: 5px 0 5px 16px; }
.g th { font-weight: 650; color: var(--ink); }
.g button:hover { text-decoration: underline; text-underline-offset: 4px; }
tbody tr { border-top: 1px solid var(--edge); }

.fail { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; color: var(--ink-2); padding: 24px; }
.fail strong { font-family: var(--serif); font-size: 22px; color: var(--ink); }
.fail .btn { margin-top: 16px; justify-self: center; }
.fade-enter-active, .fade-leave-active { transition: opacity .5s; }
.fade-leave-active.caption { position: absolute; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
.card-enter-active, .card-leave-active { transition: opacity .2s, transform .35s var(--ease); }
.card-enter-from, .card-leave-to { opacity: 0; transform: translateX(24px); }

@media (max-width: 860px) {
  .head { left: 16px; right: 16px; top: 12px; max-width: none; }
  .head p { font-size: 14.5px; line-height: 1.55; }
  h1 { font-size: 24px; }
  .acts { right: 16px; top: auto; bottom: 178px; }
  .riding .acts { bottom: 16px; }
  .mark { writing-mode: vertical-rl; font-size: 13.5px; text-shadow: 0 0 6px #04080a, 0 0 3px #04080a; }
  .twig { writing-mode: vertical-rl; font-size: 12.5px; color: #fff; text-shadow: 0 0 6px #04080a, 0 0 3px #04080a; }
  .tick { font-size: 15px; }
  .deck { left: 16px; right: 16px; bottom: 10px; height: 156px; grid-template-columns: minmax(0, 1fr); grid-template-rows: 44px 28px minmax(0, 1fr); gap: 6px; }
  .ask, .answer { grid-row: auto; grid-column: auto; }
  .ask input { height: 42px; font-size: 19px; }
  .answer { grid-row: 2 / 4; gap: 14px; align-items: center; }
  .verdict { flex: 1; font-size: 14px; }
  .verdict b { font-size: 21px; }
  .bars { height: 100px; gap: 7px; }
  .bars li { width: 42px; }
  .bars small { font-size: 12px; }
  .more { display: none; }
  .tabs { gap: 16px; }
  .words { height: 72px; }
  .foot { display: none; }
  .caption { bottom: 78px; }
  .sheet { left: 8px; right: 8px; top: 8px; max-height: calc(100% - 16px); padding: 16px; }
  th { padding-right: 6px; }
  td, thead th + th { padding-left: 9px; font-size: 13px; }
}
@media (max-width: 760px) { .trends { height: calc(100dvh - var(--bar-h) - 63px - env(safe-area-inset-bottom)); } }
</style>
