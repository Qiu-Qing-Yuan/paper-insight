<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { RouteLocationRaw } from 'vue-router'
import { usePapersStore } from '../stores/papers'
import { paperTo, SUBCATEGORY_EN } from '../utils'
import { venueLabel } from '../conf'
import { ui } from '../ui'
import AppIcon from './AppIcon.vue'

const store = usePapersStore()
const router = useRouter()

const q = ref('')
const cursor = ref(0)
const input = ref<HTMLInputElement | null>(null)
const list = ref<HTMLElement | null>(null)
let opener: HTMLElement | null = null

interface Item { group: string; title: string; note: string; to: RouteLocationRaw; paper?: boolean }

const pages: Item[] = [
  ['首页', '/'], ['论文星图', '/atlas'], ['规划航线', '/atlas?trip=1'], ['思潮之河', '/trends'], ['馆藏与导入', '/library'], ['数据总览', '/overview'], ['论文列表', '/papers'], ['词云分析', '/wordcloud'], ['统计图表', '/charts'], ['留言板', '/board'],
  ['作者检索', '/tools'], ['我的收藏', '/favorites'], ['浏览历史', '/history'],
].map(([title, to]) => ({ group: '页面', title, note: '', to }))

const items = computed<Item[]>(() => {
  const term = q.value.trim()
  const s = term.toLowerCase()
  if (!s) return pages
  const out: Item[] = [
    { group: '搜索', title: `在 ${store.activeConference} ${store.activeYear} 中搜索“${term}”`, note: '标题、摘要、作者', to: { path: '/papers', query: { search: term } } },
    { group: '搜索', title: `在星图里点亮“${term}”`, note: '全部会议和年份的标题', to: { path: '/atlas', query: { q: term } } },
    { group: '搜索', title: `看“${term}”逐年的涨落`, note: '思潮之河', to: { path: '/trends', query: { q: term } } },
  ]
  if (store.ready) {
    for (const [sub, n] of Object.entries(store.subcategories).sort((a, b) => b[1] - a[1])) {
      if (sub.toLowerCase().includes(s) || (SUBCATEGORY_EN[sub] || '').toLowerCase().includes(s)) {
        out.push({ group: '方向', title: sub, note: `${n} 篇`, to: { path: '/papers', query: { subcategory: sub } } })
      }
      if (out.length >= 7) break
    }
    if (s.length > 1) {
      let n = 0
      for (const p of store.papers) {
        const byTitle = p.title.toLowerCase().includes(s)
        const author = byTitle ? undefined : p.authors?.find(a => a.toLowerCase().includes(s))
        if (!byTitle && !author) continue
        out.push({ group: '论文', title: p.title, note: author || venueLabel(p.venue), to: paperTo(p), paper: true })
        if (++n >= 8) break
      }
    }
  }
  out.push(...pages.filter(p => p.title.includes(term)))
  return out
})

watch(() => ui.palette, async open => {
  document.documentElement.style.overflow = open ? 'hidden' : ''
  if (open) {
    opener = document.activeElement as HTMLElement
    q.value = ''
    cursor.value = 0
    store.ensureLoaded()
    await nextTick()
    input.value?.focus()
  } else {
    opener?.focus?.()
  }
})
watch(q, () => { cursor.value = 0 })

function go(item?: Item) {
  if (!item) return
  ui.palette = false
  router.push(item.to)
}

function move(step: number) {
  cursor.value = (cursor.value + step + items.value.length) % items.value.length
  nextTick(() => list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }))
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); ui.palette = false }
  else if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
  // 输入法组字时的回车是在选词，不应触发跳转
  else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(items.value[cursor.value]) }
  else if (e.key === 'Tab') e.preventDefault()
}
</script>

<template>
  <Teleport to="body">
    <Transition name="pal">
      <div v-if="ui.palette" class="scrim" @pointerdown.self="ui.palette = false">
        <div class="box" role="dialog" aria-modal="true" aria-label="搜索" @keydown="onKey">
          <div class="head">
            <AppIcon name="search" />
            <input ref="input" v-model="q" placeholder="论文标题、作者、研究方向" role="combobox" aria-expanded="true" aria-controls="pal-list" :aria-activedescendant="`pal-${cursor}`" autocomplete="off" spellcheck="false">
            <button class="icon-btn" aria-label="关闭搜索" @click="ui.palette = false"><AppIcon name="close" :size="18" /></button>
          </div>
          <div id="pal-list" ref="list" class="list" role="listbox">
            <template v-for="(it, i) in items" :key="i">
              <div v-if="i === 0 || items[i - 1].group !== it.group" class="group" role="presentation">{{ it.group }}</div>
              <div :id="`pal-${i}`" class="opt" :class="{ paper: it.paper }" role="option" :aria-selected="i === cursor" @pointermove="cursor = i" @click="go(it)">
                <span class="t">{{ it.title }}</span><span class="n">{{ it.note }}</span>
              </div>
            </template>
            <div v-if="q.trim() && !store.ready" class="group">{{ store.error ? '当前卷没有加载成功，只能搜索页面' : '正在载入当前卷的论文…' }}</div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.scrim { position: fixed; inset: 0; z-index: 200; background: var(--scrim); padding: 12vh 16px 16px; }
.box { max-width: 660px; margin: 0 auto; background: var(--raised); border: 1px solid var(--line); border-radius: var(--r-lg); box-shadow: var(--shadow); overflow: hidden; }
.head { display: flex; align-items: center; gap: 12px; padding: 8px 10px 8px 18px; border-bottom: 1px solid var(--line); color: var(--ink-3); }
.head input { flex: 1; min-width: 0; height: 44px; border: 0; background: none; outline: none; font-size: 17px; color: var(--ink); }
.head input::placeholder { color: var(--ink-3); opacity: 1; }
.list { max-height: min(56vh, 520px); overflow-y: auto; padding: 6px 8px 10px; }
.group { padding: 12px 10px 5px; font-size: 13px; color: var(--ink-3); }
.opt { display: flex; align-items: baseline; justify-content: space-between; gap: 20px; padding: 9px 10px; border-radius: var(--r); cursor: pointer; scroll-margin: 40px; }
.opt[aria-selected='true'] { background: color-mix(in oklab, var(--c) 15%, transparent); }
.paper .t { font-family: var(--serif); font-size: 16px; line-height: 1.35; }
.n { font-size: 13px; color: var(--ink-3); white-space: nowrap; }
.pal-enter-active, .pal-leave-active { transition: opacity .16s; }
.pal-enter-active .box { transition: transform .24s var(--ease); }
.pal-enter-from, .pal-leave-to { opacity: 0; }
.pal-enter-from .box { transform: translateY(-10px); }
@media (max-width: 760px) { .scrim { padding: 10px; } .list { max-height: 70dvh; } }
</style>
