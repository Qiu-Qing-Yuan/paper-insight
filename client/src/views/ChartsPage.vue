<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Paper } from '../types'
import { usePapersStore } from '../stores/papers'
import { fmt, tierOf, venueLabel } from '../conf'
import BarList from '../components/BarList.vue'
import PaperDrawer from '../components/PaperDrawer.vue'

const store = usePapersStore()

// 「其他」是规则未能归类的论文，在部分卷里占四成以上，混在一起会压扁真正的方向
const unsorted = computed(() => store.subcategories['其他'] || 0)
const topSubs = computed(() => Object.entries(store.subcategories)
  .filter(([k]) => k !== '其他')
  .sort((a, b) => b[1] - a[1]).slice(0, 20)
  .map(([k, n]) => ({ key: k, label: k, value: n })))

const allVenues = computed(() => Object.entries(store.venueCounts).sort((a, b) => b[1] - a[1]))
const venues = computed(() => allVenues.value.slice(0, 12).map(([k, n]) => ({ key: k, label: venueLabel(k), value: n })))

// ACL / EMNLP 看主会占比；OpenReview 系会议全部属于主会，改看 Oral + Spotlight 占比
const MIN = 15
const ratioLabel = computed(() => (store.isOpenReview ? 'Oral + Spotlight 占比' : '主会论文占比'))
const isTop = (p: Paper) => (store.isOpenReview ? tierOf(p.venue) <= 2 : tierOf(p.venue) === 1)
const ratios = computed(() => {
  const m: Record<string, { n: number; top: number }> = {}
  for (const p of store.papers) {
    const r = (m[p.subcategory || '其他'] ||= { n: 0, top: 0 })
    r.n++
    if (isTop(p)) r.top++
  }
  return Object.entries(m)
    .filter(([, r]) => r.n >= MIN)
    .map(([k, r]) => ({ key: k, label: k, value: r.top / r.n, text: (r.top / r.n * 100).toFixed(1) + '%' }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 12)
})
const hasRatio = computed(() => store.tiers.length > 1)
const overall = computed(() => (store.papers.filter(isTop).length / store.papers.length * 100).toFixed(1) + '%')

const heat = computed(() => {
  const cols = allVenues.value.slice(0, 6).map(v => v[0])
  const count: Record<string, number> = {}
  for (const p of store.papers) {
    const k = `${p.subcategory}|${p.venue || '未知'}`
    count[k] = (count[k] || 0) + 1
  }
  const rows = topSubs.value.slice(0, 14).map(s => ({ sub: s.key, cells: cols.map(v => count[`${s.key}|${v}`] || 0) }))
  return { cols, rows, max: Math.max(1, ...rows.flatMap(r => r.cells)) }
})
// 开方拉开低值差异；上限 58%，保证格内数字始终清晰
const shade = (n: number) => (n ? 6 + 52 * Math.sqrt(n / heat.value.max) : 0) + '%'

const drawer = ref('')
const picked = ref<Paper[]>([])
function open(title: string, test: (p: Paper) => boolean) {
  picked.value = store.papers.filter(test)
  drawer.value = title
}
const openSub = (s: string) => open(s, p => p.subcategory === s)
const openVenue = (v: string) => open(venueLabel(v), p => (p.venue || '未知') === v)
const openCell = (s: string, v: string) => open(`${s} × ${venueLabel(v)}`, p => p.subcategory === s && (p.venue || '未知') === v)
</script>

<template>
  <div class="wrap">
    <header class="page-head"><div><h1>统计图表</h1><p>每一条、每一格都可以点开，查看对应的论文。</p></div></header>

    <div class="grid">
      <section class="tall">
        <div class="section-head"><h2>细分方向 Top 20</h2><p v-if="unsorted">另有 <button class="link num" @click="openSub('其他')">{{ fmt(unsorted) }} 篇</button>未归类</p></div>
        <BarList :items="topSubs" action="查看论文" @pick="openSub" />
      </section>
      <section v-if="venues.length > 1">
        <div class="section-head"><h2>会议类别</h2><p>论文数<template v-if="allVenues.length > 12">，前 12 类</template></p></div>
        <BarList :items="venues" action="查看论文" @pick="openVenue" />
      </section>
      <section v-if="hasRatio">
        <div class="section-head"><h2>{{ ratioLabel }}</h2><p>全卷 {{ overall }}，仅列 {{ MIN }} 篇以上的方向</p></div>
        <BarList :items="ratios" :max="1" action="查看论文" @pick="openSub" />
      </section>
    </div>

    <section v-if="heat.cols.length > 1" class="section">
      <div class="section-head"><h2>细分方向 × 会议类别</h2><p>颜色越深，论文越多</p></div>
      <div class="scroll">
        <table class="num">
          <thead><tr><th scope="col"><span class="sr-only">细分方向</span></th><th v-for="v in heat.cols" :key="v" scope="col">{{ venueLabel(v) }}</th></tr></thead>
          <tbody>
            <tr v-for="r in heat.rows" :key="r.sub">
              <th scope="row">{{ r.sub }}</th>
              <td v-for="(n, i) in r.cells" :key="i"><button v-if="n" :style="{ '--s': shade(n) }" :aria-label="`${r.sub}，${venueLabel(heat.cols[i])}，${n} 篇`" @click="openCell(r.sub, heat.cols[i])">{{ n }}</button><span v-else>0</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <PaperDrawer :title="drawer" :papers="picked" @close="drawer = ''" />
  </div>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 48px; align-items: start; }
.tall { grid-row: span 2; }
.scroll { overflow-x: auto; }
table { width: 100%; min-width: 620px; border-collapse: separate; border-spacing: 2px; font-size: 14px; table-layout: fixed; }
th { font-weight: 550; color: var(--ink-2); padding: 4px 6px; }
thead th { font-size: 13.5px; }
thead th:first-child { width: 11em; }
tbody th { text-align: right; padding-right: 12px; white-space: nowrap; }
td { padding: 0; }
td button, td span { display: grid; place-items: center; width: 100%; height: 34px; border-radius: 2px; }
td button { background: color-mix(in oklab, var(--c) var(--s), var(--surface)); font-weight: 600; transition: box-shadow .12s; }
td button:hover { box-shadow: 0 0 0 2px var(--ink); position: relative; z-index: 1; }
td span { color: var(--ink-3); }
@media (max-width: 960px) { .grid { grid-template-columns: minmax(0, 1fr); gap: 44px; } }
</style>
