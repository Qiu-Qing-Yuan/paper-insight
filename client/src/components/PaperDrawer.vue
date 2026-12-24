<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import type { Paper } from '../types'
import { filterPapers } from '../api'
import { usePagination } from '../composables/usePagination'
import { fmt } from '../conf'
import AppIcon from './AppIcon.vue'
import PagerBar from './PagerBar.vue'
import PaperRow from './PaperRow.vue'

// 从图表 / 词云下钻到论文列表的侧边抽屉
const props = defineProps<{ title: string; papers: Paper[]; q?: string }>()
const emit = defineEmits<{ close: [] }>()

const sort = ref('')
const sorted = computed(() => filterPapers(props.papers, { sort: sort.value }))
const { page, totalPages, pagePapers, goToPage, resetPage } = usePagination(sorted, 20)

const panel = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
let opener: HTMLElement | null = null

watch(() => props.title, async (now, before) => {
  sort.value = ''
  resetPage()
  if (now && !before) {
    opener = document.activeElement as HTMLElement
    document.documentElement.style.overflow = 'hidden'
    await nextTick()
    panel.value?.focus()
  } else if (!now && before) {
    document.documentElement.style.overflow = ''
    opener?.focus?.()
  }
})
onUnmounted(() => { document.documentElement.style.overflow = '' })

function go(p: number) {
  goToPage(p)
  scroller.value?.scrollTo({ top: 0 })
}

// 焦点留在抽屉内循环
function onTab(e: KeyboardEvent) {
  const els = panel.value?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), select, input')
  if (!els?.length) return
  const first = els[0], last = els[els.length - 1]
  if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="drawer">
      <div v-if="title" class="scrim" @pointerdown.self="emit('close')">
        <section ref="panel" class="panel-side" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1" @keydown.esc="emit('close')" @keydown.tab="onTab">
          <header>
            <div class="ttl"><h2>{{ title }}</h2><p class="num">{{ fmt(papers.length) }} 篇论文</p></div>
            <select v-model="sort" class="select" aria-label="排序方式" @change="resetPage">
              <option value="">默认顺序</option>
              <option value="venue">按会议类别</option>
              <option value="title">按标题字母</option>
            </select>
            <button class="icon-btn" aria-label="关闭" @click="emit('close')"><AppIcon name="close" /></button>
          </header>
          <div ref="scroller" class="scroll">
            <PaperRow v-for="(p, i) in pagePapers" :key="p.id" :paper="p" :index="(page - 1) * 20 + i + 1" :q="q" />
            <div v-if="!papers.length" class="empty"><strong>没有相关论文</strong></div>
            <PagerBar :page="page" :total="totalPages" @go="go" />
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.scrim { position: fixed; inset: 0; z-index: 120; background: var(--scrim); }
.panel-side { position: absolute; inset: 0 0 0 auto; width: min(760px, 100%); display: flex; flex-direction: column; background: var(--page); border-left: 6px solid var(--c); box-shadow: var(--shadow); outline: none; }
header { display: flex; align-items: center; gap: 12px; padding: 18px 16px 16px 26px; border-bottom: 1px solid var(--line-2); }
.ttl { flex: 1; min-width: 0; }
h2 { font-size: 22px; overflow-wrap: anywhere; }
.ttl p { font-size: 14px; color: var(--ink-3); }
.select { width: 136px; }
.scroll { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 0 16px 40px 10px; }
.drawer-enter-active, .drawer-leave-active { transition: opacity .2s; }
.drawer-enter-active .panel-side, .drawer-leave-active .panel-side { transition: transform .32s var(--ease); }
.drawer-enter-from, .drawer-leave-to { opacity: 0; }
.drawer-enter-from .panel-side, .drawer-leave-to .panel-side { transform: translateX(48px); }
@media (max-width: 760px) { header { flex-wrap: wrap; padding: 14px 8px 14px 16px; } .ttl { order: -2; } header .icon-btn { order: -1; } .select { width: 100%; margin-right: 8px; } }
</style>
