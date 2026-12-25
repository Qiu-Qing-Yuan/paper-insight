<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePapersStore } from '../stores/papers'
import { fmt } from '../conf'
import BarList from '../components/BarList.vue'
import PaperRow from '../components/PaperRow.vue'
import { useFullText } from '../composables/useFullText'

const store = usePapersStore()
const text = ref('')
const mode = ref<'author' | 'title' | 'abstract'>('author')
const MODES = [['author', '作者'], ['title', '标题'], ['abstract', '摘要']] as const

useFullText(() => mode.value === 'abstract')
const results = computed(() => {
  const q = text.value.toLowerCase().trim()
  if (!q || (mode.value === 'abstract' && !store.textsReady)) return []
  return store.papers.filter(p => {
    if (mode.value === 'title') return (p.title || '').toLowerCase().includes(q)
    if (mode.value === 'author') return (p.authors || []).some(a => a.toLowerCase().includes(q))
    return (p.abstract_en || '').toLowerCase().includes(q) || (p.abstract_zh || '').toLowerCase().includes(q)
  })
})

const topAuthors = computed(() => {
  const n: Record<string, number> = {}
  for (const p of store.papers) for (const a of p.authors || []) n[a] = (n[a] || 0) + 1
  return Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => ({ key: k, label: k, value: v }))
})

function pickAuthor(a: string) {
  mode.value = 'author'
  text.value = a
  window.scrollTo({ top: 0 })
}
</script>

<template>
  <div class="wrap">
    <header class="page-head"><div><h1>作者检索</h1><p>在 {{ store.activeConference }} {{ store.activeYear }} 中按作者、标题或摘要单独检索。</p></div></header>
    <div class="tools">
      <div class="seg" role="group" aria-label="检索范围"><button v-for="[v, l] in MODES" :key="v" :aria-pressed="mode === v" @click="mode = v">{{ l }}</button></div>
      <input v-model="text" class="field" type="search" :placeholder="mode === 'author' ? '作者姓名，如 Iryna Gurevych' : '输入关键词'" aria-label="检索词">
    </div>
    <template v-if="text.trim()">
      <p v-if="mode === 'abstract' && !store.textsReady" class="status" role="status"><template v-if="store.textsFailed">摘要没有读到。<button class="link" @click="store.loadTexts()">再试一次</button></template><template v-else>正在读取摘要</template></p>
      <p v-else class="status num" role="status">找到 {{ fmt(results.length) }} 篇<template v-if="results.length > 50">，显示前 50 篇</template></p>
      <PaperRow v-for="p in results.slice(0, 50)" :key="p.id" :paper="p" :q="mode === 'abstract' ? '' : text" />
      <div v-if="!results.length" class="empty"><strong>没有匹配的论文</strong>检查拼写，或换一个检索范围</div>
    </template>
    <section class="section">
      <div class="section-head"><h2>发表最多的作者</h2><p>按姓名统计，同名作者会合并计数</p></div>
      <BarList :items="topAuthors" action="查看论文" @pick="pickAuthor" />
    </section>
  </div>
</template>

<style scoped>
.tools { display: flex; gap: 10px; }
.tools .field { flex: 1; }
.status { padding: 14px 0; font-size: 14px; color: var(--ink-3); border-bottom: 1px solid var(--line-2); }
@media (max-width: 760px) { .tools { flex-direction: column; } .tools .seg button { flex: 1; text-align: center; } }
</style>
