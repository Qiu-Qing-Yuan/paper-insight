<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import * as echarts from 'echarts/core'
import { TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import 'echarts-wordcloud'
import { usePapersStore } from '../stores/papers'
import { usePaperFilter } from '../composables/usePaperFilter'
import { useTheme } from '../composables/useTheme'
import type { Words } from '../api'
import { countWords } from '../utils'
import { fmt } from '../conf'
import BarList from '../components/BarList.vue'
import PaperDrawer from '../components/PaperDrawer.vue'
import TextNote from '../components/TextNote.vue'

echarts.use([CanvasRenderer, TooltipComponent])

const store = usePapersStore()
const { isDark } = useTheme()
const { filter, sortedCategories, sortedSubcategories, filtered, isFiltered, resetFilter } = usePaperFilter()

const hasZh = computed(() => store.papers.some(p => (p.has || 0) & 2))
if (!hasZh.value) store.lang = 'en'

// 每篇有哪些术语是事先算好的，不必为了词云下载全部摘要
const words = shallowRef<Words | null>(null)
const wordsFailed = ref(false)
async function readWords() {
  const key = store.activeKey
  words.value = null
  wordsFailed.value = false
  try {
    const w = await store.readWords(store.activeConference, store.activeYear)
    if (store.activeKey === key) words.value = w
  } catch { if (store.activeKey === key) wordsFailed.value = true }
}
watch(() => store.activeKey, readWords, { immediate: true })
const rows = computed(() => words.value?.[store.lang])

const keywords = computed(() => countWords(filtered.value, rows.value))
const top = computed(() => keywords.value.slice(0, 30).map(([k, n]) => ({ key: k, label: k, value: n })))

// 各细分方向论文里最常出现的词，比「关键词数量」更能说明方向特点
const bySub = computed(() => {
  const groups: Record<string, typeof filtered.value> = {}
  for (const p of filtered.value) (groups[p.subcategory || '其他'] ||= []).push(p)
  return Object.entries(groups)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 12)
    .map(([sub, list]) => ({ sub, count: list.length, words: countWords(list, rows.value, 6) }))
    .filter(g => g.words.length)
})

const drawer = ref('')
const drawerWord = ref('')
// 与词云的数字同一口径：列出的就是数进去的那些
const drawerPapers = computed(() => {
  const r = rows.value, w = r ? r.of.indexOf(drawerWord.value) : -1
  return r && w >= 0 ? filtered.value.filter(p => r.rows[p.row!]?.includes(w)) : []
})
function openWord(w: string) {
  drawerWord.value = w
  drawer.value = w
}

// ===== 词云 =====
const el = ref<HTMLElement | null>(null)
let chart: echarts.ECharts | null = null

function render() {
  if (!el.value) return
  const css = getComputedStyle(el.value)
  const [strong, mid, weak, raised, line] = ['--c-t', '--ink', '--ink-3', '--raised', '--line-2'].map(v => css.getPropertyValue(v).trim())
  // 窄屏放不下 120 个词，硬塞会缩到看不清
  const narrow = el.value.clientWidth < 600
  const words = keywords.value.slice(0, narrow ? 60 : 120)
  const fontFamily = store.lang === 'zh' ? "'Noto Serif SC Variable', serif" : "'STIX Two Text Variable', serif"
  chart ||= echarts.init(el.value)
  chart.off('click')
  chart.on('click', (p: any) => p.name && openWord(p.name))
  chart.setOption({
    tooltip: { formatter: '{b}：{c} 篇', backgroundColor: raised, borderColor: line, textStyle: { color: mid, fontSize: 14 } },
    series: [{
      type: 'wordCloud', shape: 'square', left: 'center', top: 'center', width: '98%', height: '96%',
      sizeRange: narrow ? [13, 40] : [15, 92], rotationRange: [0, 0], gridSize: narrow ? 8 : 12, shrinkToFit: !narrow, drawOutOfBound: false,
      // 排版引擎只按系列级字体量尺寸；不写会按默认黑体留位，小词就会叠进大词里
      textStyle: { fontFamily, fontWeight: 700 },
      // 颜色只表达排名：前 10 用当前卷的布面色，其余逐级退后
      data: words.map(([name, value], i) => ({
        name, value,
        textStyle: {
          color: i < 10 ? strong : i < 45 ? mid : weak,
          fontWeight: i < 10 ? 700 : 500,
        },
      })),
      emphasis: { textStyle: { color: strong } },
    }],
  } as any, true)
}

let resize: ResizeObserver | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(render, ms) }

onMounted(async () => {
  // 画布不会自动等待网页字体
  await Promise.all([document.fonts.load("700 40px 'STIX Two Text Variable'"), document.fonts.load("700 40px 'Noto Serif SC Variable'", '语言模型推理')]).catch(() => {})
  render()
  let last = el.value?.clientWidth || 0
  resize = new ResizeObserver(() => {
    const w = el.value?.clientWidth || 0
    if (!w || w === last) return
    last = w
    chart?.resize()
    later(150)
  })
  if (el.value) resize.observe(el.value)
})
onUnmounted(() => {
  clearTimeout(timer)
  resize?.disconnect()
  chart?.dispose()
})
// 换卷时布面色要过渡 450ms，等它停稳再取色
let drawnKey = store.activeKey
watch(keywords, () => {
  later(store.activeKey === drawnKey ? 120 : 480)
  drawnKey = store.activeKey
})
watch(isDark, () => later(480))
watch(() => filter.category, () => {
  if (filter.subcategory && !sortedSubcategories.value.some(([s]) => s === filter.subcategory)) filter.subcategory = ''
})
</script>

<template>
  <div class="wrap">
    <header class="page-head">
      <div><h1>词云分析</h1><p>只统计标题与摘要中的术语名词，数字是包含该词的论文数。点击任一词查看相关论文。</p></div>
      <div v-if="hasZh" class="seg" role="group" aria-label="关键词语言">
        <button :aria-pressed="store.lang === 'en'" @click="store.lang = 'en'">English</button>
        <button :aria-pressed="store.lang === 'zh'" @click="store.lang = 'zh'">中文</button>
      </div>
    </header>

    <div class="filters">
      <select v-model="filter.category" class="select" aria-label="一级方向"><option value="">全部方向</option><option v-for="[c, n] in sortedCategories" :key="c" :value="c">{{ c }} ({{ n }})</option></select>
      <select v-model="filter.subcategory" class="select" aria-label="细分方向"><option value="">全部细分方向</option><option v-for="[s, n] in sortedSubcategories" :key="s" :value="s">{{ s }} ({{ n }})</option></select>
      <select v-if="store.venueFilterOptions.length > 1" v-model="filter.venue" class="select" aria-label="会议类别"><option value="">全部类别</option><option v-for="o in store.venueFilterOptions" :key="o.value" :value="o.value">{{ o.group ? '└ ' : '' }}{{ o.label }} ({{ o.count }})</option></select>
      <input v-model.lazy="filter.search" class="field" type="search" placeholder="限定关键词，回车生效" aria-label="限定关键词">
    </div>
    <p class="status num" role="status">基于 {{ fmt(filtered.length) }} 篇论文<button v-if="isFiltered" class="link" @click="resetFilter">清除条件</button><TextNote v-if="filter.search" /></p>

    <div class="cloud">
      <div ref="el" class="canvas" role="img" :aria-label="`关键词词云，前几名：${top.slice(0, 5).map(t => t.label).join('、')}`"></div>
      <div v-if="wordsFailed" class="empty over"><strong>词云没有加载成功</strong><button class="btn" @click="readWords">重新加载</button></div>
      <div v-else-if="!words" class="empty over" role="status">正在取出术语</div>
      <div v-else-if="!keywords.length && !(filter.search && store.textsBusy)" class="empty over"><strong>没有提取到关键词</strong>放宽筛选条件后再试</div>
    </div>

    <div class="two">
      <section>
        <div class="section-head"><h2>高频术语 Top 30</h2></div>
        <BarList :items="top" action="查看论文" @pick="openWord" />
      </section>
      <section>
        <div class="section-head"><h2>各方向的常用术语</h2></div>
        <div v-for="g in bySub" :key="g.sub" class="sub">
          <h3>{{ g.sub }}<span class="num">{{ fmt(g.count) }} 篇</span></h3>
          <p><button v-for="[w, n] in g.words" :key="w" @click="openWord(w)">{{ w }}<span class="num">{{ n }}</span></button></p>
        </div>
      </section>
    </div>

    <PaperDrawer :title="drawer" :papers="drawerPapers" :q="drawerWord" @close="drawer = ''" />
  </div>
</template>

<style scoped>
.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
.status { display: flex; gap: 14px; margin: 12px 0; font-size: 14px; color: var(--ink-3); }
.cloud { position: relative; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg); }
.canvas { height: clamp(340px, 46vw, 540px); }
.over { position: absolute; inset: 0; display: grid; place-content: center; }
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 48px; margin-top: 56px; }
.sub { padding: 12px 0; border-bottom: 1px solid var(--line); }
.sub:first-of-type { padding-top: 0; }
.sub h3 { font-family: var(--ui); font-size: 15px; font-weight: 650; display: flex; justify-content: space-between; gap: 12px; }
.sub h3 .num { font-weight: 450; font-size: 13.5px; color: var(--ink-3); }
.sub p { display: flex; flex-wrap: wrap; gap: 2px 16px; margin-top: 4px; }
.sub button { padding: 3px 0; font-family: var(--serif); font-size: 15.5px; color: var(--ink-2); }
.sub button:hover { color: var(--c-t); text-decoration: underline; text-underline-offset: 3px; }
.sub button .num { font-family: var(--ui); font-size: 12.5px; color: var(--ink-3); margin-left: 5px; }
@media (max-width: 960px) { .two { grid-template-columns: minmax(0, 1fr); margin-top: 44px; } }
</style>
