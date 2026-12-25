<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { usePaperQuery } from '../composables/usePaperQuery'
import { usePapersStore } from '../stores/papers'
import { fmt } from '../conf'
import AppIcon from '../components/AppIcon.vue'
import PagerBar from '../components/PagerBar.vue'
import PaperRow from '../components/PaperRow.vue'
import TextNote from '../components/TextNote.vue'
import { toEnglish } from '../terms'
import { autoZh, translateTitles } from '../zh'

const store = usePapersStore()
const { filter, total, totalPages, page, offset, items, searchText, onSearchInput, setFilter, goToPage, reset } = usePaperQuery()

const facetsOpen = ref(false)
/** 用中文搜索时，实际去找的英文写法 */
const english = computed(() => toEnglish(filter.value.search)?.map(g => g[0]).join(' + ') || '')
watch([items, autoZh], () => { if (autoZh.value) translateTitles(items.value).catch(console.error) }, { immediate: true })

const byCount = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1])
const cats = computed(() => byCount(store.categories).sort((a, b) => Number(a[0] === '其他') - Number(b[0] === '其他')))
// 只按细分方向进入时（如从搜索面板），同样展开它所属的一级方向
const openCat = computed(() => filter.value.category
  || Object.keys(store.catSubMap).find(c => filter.value.subcategory in store.catSubMap[c]) || '')

const chips = computed(() => {
  const f = filter.value
  return [
    f.category && { label: f.category, clear: () => setFilter({ category: '', subcategory: '' }) },
    f.subcategory && { label: f.subcategory, clear: () => setFilter({ subcategory: '' }) },
    f.venue && { label: store.venueFilterOptions.find(o => o.value === f.venue)?.label || f.venue, clear: () => setFilter({ venue: '' }) },
    f.search && { label: `“${f.search}”`, clear: () => { searchText.value = ''; setFilter({ search: '' }) } },
  ].filter((c): c is { label: string; clear: () => void } => !!c)
})

function pickCategory(c: string) {
  setFilter({ category: filter.value.category === c && !filter.value.subcategory ? '' : c, subcategory: '' })
}
function pickSub(c: string, s: string) {
  setFilter(filter.value.subcategory === s ? { category: c, subcategory: '' } : { category: c, subcategory: s })
}
</script>

<template>
  <div class="wrap">
    <header class="page-head"><h1>论文列表</h1></header>

    <div class="cols">
      <aside class="facets" :class="{ open: facetsOpen }" aria-label="筛选">
        <section v-if="store.venueFilterOptions.length > 1">
          <h2>会议类别</h2>
          <button v-for="o in store.venueFilterOptions" :key="o.value" class="facet" :class="{ nested: o.group }" :aria-pressed="filter.venue === o.value" @click="setFilter({ venue: filter.venue === o.value ? '' : o.value })">
            <i v-if="!o.group" class="swatch" :data-tier="o.tier"></i><span>{{ o.label }}</span><span class="num">{{ fmt(o.count) }}</span>
          </button>
        </section>
        <section>
          <h2>研究方向</h2>
          <template v-for="[c, n] in cats" :key="c">
            <button class="facet" :aria-pressed="filter.category === c && !filter.subcategory" :aria-expanded="openCat === c" @click="pickCategory(c)"><span>{{ c }}</span><span class="num">{{ fmt(n) }}</span></button>
            <div v-if="openCat === c && Object.keys(store.catSubMap[c]).length > 1" class="subs">
              <button v-for="[s, k] in byCount(store.catSubMap[c])" :key="s" class="facet" :aria-pressed="filter.subcategory === s" @click="pickSub(c, s)"><span>{{ s }}</span><span class="num">{{ fmt(k) }}</span></button>
            </div>
          </template>
        </section>
      </aside>

      <div class="main">
        <div class="tools">
          <label class="find"><AppIcon name="search" :size="18" /><span class="sr-only">搜索</span><input v-model="searchText" class="field" type="search" placeholder="搜索标题、摘要、作者" @input="onSearchInput"></label>
          <button class="btn facet-toggle" :aria-expanded="facetsOpen" @click="facetsOpen = !facetsOpen"><AppIcon name="filter" :size="18" />筛选</button>
          <select class="select sort" aria-label="排序方式" :value="filter.sort" @change="setFilter({ sort: ($event.target as HTMLSelectElement).value })">
            <option value="">默认顺序</option>
            <option value="venue">按会议类别</option>
            <option value="id">按论文序号</option>
            <option value="title">按标题字母</option>
          </select>
        </div>

        <div class="status">
          <p class="num" role="status"><b>{{ fmt(total) }}</b> 篇<template v-if="totalPages > 1">，第 {{ page }} / {{ totalPages }} 页</template></p>
          <TextNote v-if="filter.search" />
          <p v-if="english" class="also">同时按英文 <span lang="en">{{ english }}</span> 查找</p>
          <button v-for="c in chips" :key="c.label" class="chip" :aria-label="`移除筛选 ${c.label}`" @click="c.clear">{{ c.label }}<AppIcon name="close" :size="13" /></button>
          <button v-if="chips.length > 1" class="link" @click="reset">全部清除</button>
          <label class="zh-on"><input v-model="autoZh" type="checkbox">显示中文题目</label>
        </div>

        <PaperRow v-for="(p, i) in items" :key="p.id" :paper="p" :index="offset + i + 1" :q="filter.search" />
        <div v-if="!total && !(filter.search && store.textsBusy)" class="empty"><strong>没有符合条件的论文</strong>放宽筛选条件，或换一个关键词<br><button class="btn" @click="reset">清除全部条件</button></div>
        <PagerBar :page="page" :total="totalPages" @go="goToPage" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.page-head { margin-bottom: 20px; }
.cols { display: grid; grid-template-columns: 224px minmax(0, 1fr); gap: 40px; align-items: start; }
.facets { position: sticky; top: calc(var(--bar-h) + 20px); max-height: calc(100vh - var(--bar-h) - 40px); overflow-y: auto; display: grid; gap: 26px; padding: 2px 8px 2px 2px; scrollbar-width: thin; }
.facets h2 { font-size: 16px; padding-bottom: 7px; border-bottom: 1px solid var(--line-2); margin-bottom: 4px; }
.facet { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 31px; padding: 3px 8px; border-radius: var(--r); font-size: 14px; color: var(--ink-2); }
.facet span:first-of-type { flex: 1; }
.facet .num { font-size: 13px; color: var(--ink-3); }
.facet:hover { background: var(--sunken); color: var(--ink); }
.facet[aria-pressed='true'] { background: color-mix(in oklab, var(--c) 20%, transparent); color: var(--ink); font-weight: 650; }
.facet[aria-pressed='true'] .num { color: var(--ink-2); }
.facet.nested { padding-left: 26px; }
.subs { margin: 2px 0 6px 10px; padding-left: 6px; border-left: 2px solid var(--c); }

.tools { display: flex; gap: 10px; }
.find { position: relative; flex: 1; }
.find svg { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--ink-3); pointer-events: none; }
.find .field { padding-left: 38px; }
.sort { width: 136px; }
.facet-toggle { display: none; }
.status { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; min-height: 52px; padding: 10px 0; border-bottom: 1px solid var(--line-2); font-size: 14px; color: var(--ink-3); }
.status b { color: var(--ink); font-size: 16px; }
.status p { margin-right: 6px; }
.zh-on { display: inline-flex; align-items: center; gap: 7px; margin-left: auto; cursor: pointer; color: var(--ink-2); }
.zh-on input { accent-color: var(--c); width: 15px; height: 15px; }
.also span { color: var(--ink-2); }
.chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 9px; border-radius: var(--r); font-size: 13px; color: var(--ink); background: color-mix(in oklab, var(--c) 20%, transparent); }
.chip:hover { background: color-mix(in oklab, var(--c) 32%, transparent); }

@media (max-width: 900px) {
  .cols { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .facets { display: none; position: static; max-height: none; padding: 0 0 24px; }
  .facets.open { display: grid; }
  .facet { min-height: 42px; }
  .facet-toggle { display: inline-flex; }
}
@media (max-width: 760px) {
  .tools { flex-wrap: wrap; }
  .find { flex-basis: 100%; }
  .facet-toggle, .sort { flex: 1; width: auto; }
  .chip { height: 36px; }
}
</style>
