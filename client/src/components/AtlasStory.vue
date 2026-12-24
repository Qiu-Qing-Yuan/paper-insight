<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { loadAtlas, loadTitles, searchAtlas, volOf } from '../atlas/data'
import type { Atlas, Hits } from '../atlas/data'
import { HEAT, STAR, StarEngine, WORLD } from '../atlas/engine'
import { Labels } from '../atlas/labels'
import { CONF_ORDER, fmt } from '../conf'
import { setNight } from '../ui'
import AppIcon from './AppIcon.vue'
import YearBars from './YearBars.vue'

// 首页的滚动叙事：书架 → 散成星空 → 按年分层 → 冷热变化 → 搜索点亮。
// 画布固定在背后，前景的文字按正常文档流滚动；不支持 WebGL2 时整段不出现，书架照常可用
const props = defineProps<{ peek: { conf: string; year: number } | null }>()
const router = useRouter()

const root = ref<HTMLElement | null>(null)
const sky = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const labelHost = ref<HTMLElement | null>(null)
const shade = ref<HTMLElement | null>(null)
const sheets = ref<HTMLElement[]>([])
const atlas = shallowRef<Atlas | null>(null)
const failed = ref(false)
const scene = ref(0)

const yearTotals = computed(() => [0, 1, 2].map(y => atlas.value?.counts.reduce((s, c, v) => s + (v % 3 === y ? c : 0), 0) || 0))
const confTotals = computed(() => CONF_ORDER.map((_, c) => atlas.value?.counts.slice(c * 3, c * 3 + 3).reduce((a, b) => a + b, 0) || 0))
// 太小的区域涨跌不稳定，不进榜
const ranked = computed(() => (atlas.value?.regions || []).filter(r => r.n >= 300).sort((a, b) => b.heat - a.heat))
const rising = computed(() => ranked.value.slice(0, 5))
const falling = computed(() => ranked.value.slice(-4).reverse())
const beam = computed(() => atlas.value?.regions.find(r => r.name === '智能体'))
const beamEl = ref<HTMLElement | null>(null)
const pct = (v: number) => (v * 100).toFixed(1) + '%'

const q = ref('')
const hits = shallowRef<Hits | null>(null)
const searching = ref(false)
const WORDS = ['diffusion', 'agent', 'reasoning', 'protein', 'watermark']

let engine: StarEngine | null = null
let labels: Labels | null = null
let spines: HTMLElement[] = []
let scenes: HTMLElement[] = []
let shelf: HTMLElement | null = null
let cleanup: (() => void)[] = []
const still = matchMedia('(prefers-reduced-motion: reduce)').matches

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const smooth = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t) }

function aim(s: number) {
  if (!engine) return
  const wide = engine.width > 860
  const sx = wide ? .34 : 0, sy = wide ? 0 : .34
  const d = wide ? engine.fit(.68, .92) : engine.fit(1.12)
  engine.strataGoal = s === 2 ? 1 : 0
  engine.goal = [
    { x: 0, y: 0, d: d * 1.05, pitch: .42, yaw: -.16, sx, sy },
    { x: 0, y: 0, d, pitch: .34, yaw: -.1, sx, sy },
    { x: 0, y: 0, d: engine.fit(wide ? .74 : 1.02, wide ? .8 : .62), pitch: 1.2, yaw: .22, sx: wide ? .42 : .08, sy: wide ? 0 : .42 },
    { x: 1.8, y: 2.2, d: d * .86, pitch: .5, yaw: .1, sx, sy },
    { x: 0, y: 0, d, pitch: .18, yaw: 0, sx, sy },
  ][s]
}

function repaint() {
  if (!engine) return
  if (scene.value === 3) engine.paint({ mode: 'heat' })
  else engine.paint({ mode: 'conf', lit: scene.value === 4 ? hits.value?.set : null })
}

let seek = 0
async function run(word: string) {
  q.value = word
  const id = ++seek
  if (!word.trim()) { hits.value = null; return repaint() }
  searching.value = true
  try {
    const t = await loadTitles()
    if (id !== seek || !atlas.value) return
    hits.value = searchAtlas(atlas.value, t, word)
    repaint()
  } catch (e) { console.error(e) } finally { if (id === seek) searching.value = false }
}

/** 把滚动位置换算成散开的程度与当前场景 */
function sync() {
  if (!engine || !root.value || !sky.value || !scenes.length) return
  const H = engine.height
  const skyBox = sky.value.getBoundingClientRect()
  const top = skyBox.top
  const first = scenes[0].getBoundingClientRect().top - top
  const travelled = top - root.value.getBoundingClientRect().top
  const start = H * .04, end = travelled + first - H * .42
  let t = clamp((travelled - start) / Math.max(1, end - start))
  if (still) t = t > .35 ? 1 : 0
  engine.morph = t
  engine.night = smooth((t - .2) / .32)
  shelf?.style.setProperty('--erode', clamp(t / .5).toFixed(4))
  root.value.style.setProperty('--gone', clamp(t * 3.2).toFixed(3))
  if (shade.value) shade.value.style.opacity = smooth((t - .6) / .4).toFixed(3)

  if (t < 1) {
    for (const el of spines) {
      const r = el.getBoundingClientRect(), v = Number(el.dataset.slot)
      engine.books.set([
        (r.left - skyBox.left) / engine.width * 2 - 1, 1 - (r.bottom - top) / H * 2,
        (r.right - skyBox.left) / engine.width * 2 - 1, 1 - (r.top - top) / H * 2,
      ], v * 4)
    }
  }
  let s = 0
  scenes.forEach((el, i) => { if (el.getBoundingClientRect().top - top < H * .62) s = i + 1 })
  if (s !== scene.value) scene.value = s
  // 舞台底部离开视口过半时天亮
  setNight(engine.night > .5 && root.value.getBoundingClientRect().bottom - top > H * .55)
}

function frame(dt: number) {
  if (!engine) return
  sync()
  if (labels) {
    const box = scenes[scene.value - 1]?.firstElementChild?.getBoundingClientRect(), base = sky.value!.getBoundingClientRect()
    labels.avoid = box ? [{ x: box.left - base.left, y: box.top - base.top, w: box.width, h: box.height }] : []
    labels.show = engine.morph > .96 && scene.value > 0 && scene.value !== 2 && !(scene.value === 4 && hits.value)
    labels.update(dt)
  }
  const open = smooth((engine.strata - .6) / .35) * (scene.value === 2 ? 1 : 0)
  sheets.value.forEach((el, y) => {
    const yaw = engine!.cam.yaw
    const [x, py] = engine!.project(-9.4 * Math.cos(yaw), 9.4 * Math.sin(yaw), engine!.sheetZ(y))
    el.style.opacity = open.toFixed(3)
    // 窄屏左边没有空位时，贴着画面左缘写
    el.style.transform = `translate(${Math.max(x, el.offsetWidth + 8).toFixed(1)}px, ${py.toFixed(1)}px) translate(-100%, -50%)`
  })
  // 一根竖线把同一片区域在三层里的位置串起来
  const r = beam.value
  if (r && beamEl.value) {
    beamEl.value.style.opacity = open.toFixed(3)
    if (open > .01) {
      const at = [0, 1, 2].map(y => engine!.project(r.x * WORLD, r.y * WORLD, engine!.sheetZ(y)))
      beamEl.value.querySelector('path')!.setAttribute('d', `M${at.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`)
      beamEl.value.querySelectorAll<HTMLElement>('.stop').forEach((el, y) => { el.style.transform = `translate(${at[y][0].toFixed(1)}px, ${at[y][1].toFixed(1)}px) translate(14px, -50%)` })
    }
  }
}

watch(scene, s => {
  aim(s)
  repaint()
  if (s >= 2) loadTitles().catch(() => {})
})
watch(() => props.peek, p => { if (engine) engine.peekGoal = p ? volOf(p.conf, p.year) : -1 })

function collect() {
  shelf = root.value?.querySelector('.shelf') || null
  scenes = [...(root.value?.querySelectorAll<HTMLElement>('.scene') || [])]
  spines = [...(root.value?.querySelectorAll<HTMLElement>('.spine') || [])]
  spines.forEach(el => { const [c, y] = (el.dataset.vol || '').split('-'); el.dataset.slot = String(volOf(c, Number(y))) })
}

onMounted(async () => {
  try {
    atlas.value = await loadAtlas()
    await nextTick()
    if (!canvas.value || !sky.value || !root.value) return
    engine = new StarEngine(canvas.value, atlas.value)
  } catch (e) {
    console.error(e)
    failed.value = true
    return
  }
  engine.morph = 0
  engine.night = 0
  labels = new Labels(labelHost.value!, engine)
  const measure = () => {
    engine!.resize(sky.value!.clientWidth, sky.value!.clientHeight)
    collect()
    aim(scene.value)
  }
  measure()
  engine.jump()
  engine.onFrame = frame
  const ro = new ResizeObserver(measure)
  ro.observe(sky.value)
  const books = new MutationObserver(collect) // 书架数据可能比星图晚到
  books.observe(root.value, { childList: true, subtree: true })
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) engine!.start(); else { engine!.stop(); setNight(false) } })
  io.observe(sky.value)
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    engine!.pointer.x += ((e.clientX / innerWidth - .5) * 2 - engine!.pointer.x) * .12
    engine!.pointer.y += ((e.clientY / innerHeight - .5) * 2 - engine!.pointer.y) * .12
  }
  addEventListener('pointermove', move, { passive: true })
  cleanup = [() => ro.disconnect(), () => books.disconnect(), () => io.disconnect(), () => removeEventListener('pointermove', move)]
})
onUnmounted(() => {
  cleanup.forEach(f => f())
  labels?.dispose()
  engine?.dispose()
  setNight(false)
})
</script>

<template>
  <section ref="root" class="story" :class="{ failed }">
    <div v-if="!failed" ref="sky" class="sky" aria-hidden="true">
      <canvas ref="canvas"></canvas>
      <div ref="shade" class="shade"></div>
      <div ref="labelHost" class="labels" data-theme="dark"></div>
      <div v-for="(y, i) in [2023, 2024, 2025]" :key="y" ref="sheets" class="sheet num">{{ y }}<span>{{ fmt(yearTotals[i]) }} 篇</span></div>
      <div v-if="beam" ref="beamEl" class="beam"><svg><path /></svg><span v-for="(n, i) in beam.years" :key="i" class="stop"><template v-if="i === 2">{{ beam.name }}&nbsp;</template><b class="num">{{ n }}</b> 篇</span></div>
    </div>

    <div class="flow">
      <div class="hero"><slot /></div>

      <template v-if="!failed">
        <div class="gap"></div>
        <article class="scene" data-theme="dark">
          <div class="words">
            <h2>书拆开以后，<br>论文自己找到了位置</h2>
            <p>每个光点是一篇论文，没有一颗是装饰。位置只由标题和摘要决定：写的内容越像，离得越近。不看会议，也不看年份。</p>
            <ul class="legend"><li v-for="(c, i) in CONF_ORDER" :key="c"><i :style="{ background: STAR[c] }"></i>{{ c }} <span class="num">{{ fmt(confTotals[i]) }}</span></li></ul>
            <p v-if="atlas?.uncategorized" class="aside">按标题关键词分类时，有 <b class="num">{{ fmt(atlas.uncategorized) }}</b> 篇论文只能归进「其他」。在这里，它们都有了邻居。</p>
          </div>
        </article>

        <article class="scene" data-theme="dark">
          <div class="words">
            <h2>把三年一层层拉开</h2>
            <p>从下往上是 2023、2024、2025。同一片区域上下对着看，就能分辨哪里变密，哪里变稀。</p>
            <p v-if="beam" class="aside">竖线穿过的是「{{ beam.name }}」：三年里从 <b class="num">{{ beam.years[0] }}</b> 篇长到 <b class="num">{{ beam.years[2] }}</b> 篇。</p>
          </div>
        </article>

        <article class="scene tall" data-theme="dark">
          <div class="words">
            <h2>研究的重心正在移动</h2>
            <p><b :style="{ color: HEAT.hot }">暖色</b>区域 2025 年的占比高于 2023 年，<b :style="{ color: HEAT.cold }">冷色</b>区域低于 2023 年。</p>
            <div class="moves">
              <table>
                <caption>升温最快</caption>
                <tbody><tr v-for="r in rising" :key="r.name"><th scope="row">{{ r.name }}</th><td class="num">{{ pct(r.share[0]) }}</td><td class="arrow" :style="{ color: HEAT.hot }" aria-label="升至">→</td><td class="num"><b>{{ pct(r.share[2]) }}</b></td></tr></tbody>
              </table>
              <table>
                <caption>降温最快</caption>
                <tbody><tr v-for="r in falling" :key="r.name"><th scope="row">{{ r.name }}</th><td class="num">{{ pct(r.share[0]) }}</td><td class="arrow" :style="{ color: HEAT.cold }" aria-label="降至">→</td><td class="num"><b>{{ pct(r.share[2]) }}</b></td></tr></tbody>
              </table>
            </div>
            <p class="foot">2023 年到 2025 年，先算每个会议内部的占比，再对五个会议取平均，按变化倍数排序。不含 Workshop 和不足 300 篇的区域。</p>
          </div>
        </article>

        <article class="scene last" data-theme="dark">
          <div class="words">
            <h2>说一个词，<br>看它亮在哪里</h2>
            <form class="ask" role="search" @submit.prevent="router.push({ path: '/atlas', query: q ? { q } : {} })">
              <AppIcon name="search" />
              <input :value="q" type="search" placeholder="英文标题词，或中文方向名" aria-label="在星图中点亮一个词" autocomplete="off" spellcheck="false" @input="run(($event.target as HTMLInputElement).value)">
            </form>
            <div class="chips"><button v-for="w in WORDS" :key="w" lang="en" :aria-pressed="q === w" @click="run(q === w ? '' : w)">{{ w }}</button></div>
            <div class="result" aria-live="polite">
              <template v-if="hits"><p><b class="num">{{ fmt(hits.total) }}</b> 篇{{ hits.regions ? '论文在这片区域' : '论文的标题里有它' }}</p><YearBars :values="hits.years" :totals="yearTotals" /></template>
              <p v-else-if="searching">正在载入标题…</p>
            </div>
            <router-link :to="{ path: '/atlas', query: q ? { q } : {} }" class="enter">走进星图<AppIcon name="right" :size="18" /></router-link>
          </div>
        </article>
      </template>
    </div>
  </section>
</template>

<style scoped>
.story { --stage: calc(100dvh - var(--bar-h)); position: relative; }
.sky { position: sticky; top: var(--bar-h); height: var(--stage); overflow: hidden; pointer-events: none; }
.failed .flow { margin-top: 0; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.shade { position: absolute; inset: 0; opacity: 0; background: linear-gradient(90deg, rgb(5 9 10 / .92), rgb(5 9 10 / .8) 30%, transparent 58%); }
.labels { position: absolute; inset: 0; }
.beam { position: absolute; inset: 0; opacity: 0; }
.beam svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.beam path { fill: none; stroke: #fff; stroke-width: 1.5; stroke-dasharray: 2 5; stroke-linecap: round; }
.stop { position: absolute; left: 0; top: 0; padding: 3px 9px; background: rgb(6 10 11 / .84); border-radius: var(--r); font-size: 13.5px; color: #dfe6e3; white-space: nowrap; }
.stop b { font-size: 16px; color: #fff; }
.sheet { position: absolute; left: 0; top: 0; opacity: 0; padding-right: 14px; text-align: right; white-space: nowrap; color: #e8edea; font-size: 24px; font-weight: 700; line-height: 1.2; text-shadow: 0 0 14px #060a0b, 0 0 4px #060a0b; }
.sheet span { display: block; font-size: 13px; font-weight: 450; color: #aeb9b5; }

.flow { position: relative; margin-top: calc(-1 * var(--stage)); }
.hero { min-height: var(--stage); }
.gap { height: 34vh; }
.scene { min-height: 150vh; color: var(--ink); max-width: 1320px; margin: 0 auto; padding: 0 clamp(20px, 4vw, 56px); }
.scene.tall { min-height: 165vh; }
.scene.last { min-height: calc(var(--stage) + 20vh); }
.words { position: sticky; top: calc(var(--bar-h) + 13vh); width: min(410px, 100%); }
h2 { font-size: clamp(28px, 3vw, 43px); font-weight: 680; line-height: 1.22; letter-spacing: -.005em; text-shadow: 0 0 30px #060a0b; }
.words > p { margin-top: 18px; font-size: 16.5px; line-height: 1.85; color: #c5cfcb; }
.words > .aside { font-size: 15px; color: var(--ink-2); }
.words > .aside b { color: var(--ink); }
.words > .foot { font-size: 13px; line-height: 1.7; color: var(--ink-3); }
.legend { display: grid; grid-template-columns: repeat(3, auto); justify-content: start; gap: 8px 22px; margin-top: 24px; font-size: 14px; }
.legend li { display: flex; align-items: center; gap: 8px; }
.legend i { width: 9px; height: 9px; border-radius: 50%; }
.legend .num { color: var(--ink-3); }

.moves { display: grid; gap: 22px; margin-top: 24px; }
table { width: 100%; border-collapse: collapse; font-size: 14.5px; }
caption { text-align: left; font-size: 13px; color: var(--ink-3); padding-bottom: 6px; }
th { text-align: left; font-weight: 550; padding: 6px 0; }
td { text-align: right; width: 54px; color: var(--ink-2); }
td b { color: var(--ink); }
.arrow { width: 26px; text-align: center; font-weight: 700; }
tr + tr { border-top: 1px solid rgb(255 255 255 / .09); }

.ask { display: flex; align-items: center; gap: 12px; margin-top: 26px; padding-bottom: 8px; border-bottom: 2px solid var(--line-2); color: var(--ink-3); transition: border-color .2s; }
.ask:focus-within { border-color: var(--ink); }
.ask input { flex: 1; min-width: 0; height: 44px; border: 0; background: none; outline: none; font-family: var(--serif); font-size: 26px; color: var(--ink); }
.ask input::placeholder { font-family: var(--ui); font-size: 16px; color: var(--ink-3); opacity: 1; }
.ask input::-webkit-search-cancel-button { display: none; }
.chips { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 12px; }
.chips button { padding: 5px 0; font-family: var(--serif); font-size: 17px; font-style: italic; color: var(--ink-2); border-bottom: 1px solid var(--line-2); transition: color .15s, border-color .15s; }
.chips button:hover, .chips button[aria-pressed='true'] { color: #fff; border-color: #fff; }
.result { min-height: 142px; margin: 22px 0 20px; }
.result p { font-size: 15px; color: var(--ink-2); }
.result p b { font-size: 30px; font-weight: 700; color: var(--ink); margin-right: 4px; }
.enter { display: inline-flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 20px 0 24px; border-radius: var(--r); background: #f2f5f3; color: #0b1011; font-size: 16px; font-weight: 650; transition: background .15s, transform .2s var(--ease); }
.enter:hover { background: #fff; transform: translateX(4px); }

@media (min-width: 901px) { .scene.last { padding-bottom: 72px; } }
@media (max-width: 900px) {
  .shade { background: linear-gradient(0deg, rgb(4 7 8 / .94), rgb(4 7 8 / .8) 44%, transparent 68%); }
  .words { position: sticky; top: auto; bottom: 0; width: auto; max-width: 560px; }
  .scene { display: flex; flex-direction: column; justify-content: flex-end; min-height: 140vh; padding-bottom: 92px; }
  .scene .words { top: 46vh; bottom: auto; margin-top: 40vh; }
  .scene.last { min-height: 130vh; }
  .words > p { font-size: 15.5px; line-height: 1.75; margin-top: 12px; }
  .legend { margin-top: 16px; }
  .moves { gap: 14px; margin-top: 14px; }
  th { padding: 4px 0; }
  .result { min-height: 112px; margin-top: 14px; }
}
@media (max-width: 480px) { .legend { grid-template-columns: repeat(2, auto); gap: 6px 28px; } }
</style>
