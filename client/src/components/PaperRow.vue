<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Paper } from '../types'
import { useLibraryStore } from '../stores/library'
import { paperLinkUrl, paperTo, scholarUrl, splitHits } from '../utils'
import { tierOf, venueLabel } from '../conf'
import { autoZh, translate, zhOf } from '../zh'
import { useText } from '../texts'
import AppIcon from './AppIcon.vue'
import ZhNote from './ZhNote.vue'

const props = withDefaults(defineProps<{ paper: Paper; index?: number; q?: string; showVolume?: boolean }>(), { q: '' })
const library = useLibraryStore()

const expanded = ref(false)
const zh = computed(() => zhOf(props.paper))
const zhTitle = computed(() => zh.value.zh?.title || '')
const text = useText(() => props.paper)
const { waiting, failed } = text
const zhText = computed(() => text.zh.value || zh.value.zh?.abstract || '')
const chinese = ref(!!props.paper.abstract_zh || ((props.paper.has || 0) & 2) > 0 || autoZh.value)
const abstract = computed(() => (chinese.value && zhText.value) || text.en.value || zhText.value)
async function read() {
  await text.load()
  if (expanded.value && chinese.value && !zhText.value && !failed.value) translate(props.paper)
}
function toggle() {
  expanded.value = !expanded.value
  if (expanded.value) read()
}
function swap() {
  chinese.value = !chinese.value
  if (chinese.value && !zhText.value) translate(props.paper)
}
const authors = computed(() => {
  const a = props.paper.authors || []
  return a.length > 4 ? `${a.slice(0, 4).join(', ')} 等 ${a.length} 人` : a.join(', ')
})
const fav = computed(() => library.isFavorite(props.paper.id))
</script>

<template>
  <article class="row" :data-conf="showVolume ? paper.source : undefined">
    <span v-if="index !== undefined" class="idx num">{{ index }}</span>
    <div class="body">
      <h3 class="vt-source"><router-link :to="paperTo(paper)"><template v-for="(s, i) in splitHits(paper.title, q)" :key="i"><mark v-if="s.hit">{{ s.text }}</mark><template v-else>{{ s.text }}</template></template></router-link></h3>
      <p v-if="zhTitle && (autoZh || expanded)" class="zh-title">{{ zhTitle }}</p>
      <p v-if="authors" class="authors"><template v-for="(s, i) in splitHits(authors, q)" :key="i"><mark v-if="s.hit">{{ s.text }}</mark><template v-else>{{ s.text }}</template></template></p>
      <p v-if="expanded && waiting" class="abs wait" role="status"><template v-if="failed">摘要没有读到。<button class="link" @click="read">再试一次</button></template><template v-else>正在读取摘要</template></p>
      <template v-else-if="abstract && expanded"><p class="abs" :lang="chinese && zhText ? undefined : 'en'">{{ abstract }}</p><ZhNote v-if="chinese" class="note" :paper="paper" /></template>
      <div class="meta">
        <span v-if="showVolume && paper.source" class="vol">{{ paper.source }} <span class="num">{{ paper.year }}</span></span>
        <span v-if="paper.venue" class="tier-tag"><i class="swatch" :data-tier="tierOf(paper.venue)"></i>{{ venueLabel(paper.venue) }}</span>
        <span v-if="paper.subcategory">{{ paper.subcategory }}</span>
        <button v-if="waiting || abstract" class="act" :aria-expanded="expanded" @click="toggle">{{ expanded ? '收起摘要' : '摘要' }}</button>
        <button v-if="expanded && text.en.value" class="act" @click="swap">{{ chinese ? '看英文' : '译成中文' }}</button>
        <a v-if="paperLinkUrl(paper)" class="act" :href="paperLinkUrl(paper)" target="_blank" rel="noopener">PDF</a>
        <a class="act" :href="scholarUrl(paper.title)" target="_blank" rel="noopener">Scholar</a>
      </div>
    </div>
    <button class="icon-btn fav" :class="{ on: fav }" :aria-pressed="fav" :aria-label="fav ? '取消收藏' : '收藏'" :title="fav ? '取消收藏' : '收藏'" @click="library.toggleFavorite(paper)"><AppIcon name="star" /></button>
  </article>
</template>

<style scoped>
.row { position: relative; display: flex; gap: 16px; padding: 18px 12px 18px 16px; border-bottom: 1px solid var(--line); transition: background .15s; }
.row::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--c); transform: scaleY(0); transform-origin: bottom; transition: transform .25s var(--ease); }
.row:hover { background: var(--surface); }
.row:hover::before, .row:focus-within::before { transform: scaleY(1); }
.idx { width: 38px; flex-shrink: 0; padding-top: 3px; font-size: 13px; color: var(--ink-3); text-align: right; }
.body { flex: 1; min-width: 0; }
h3 { font-size: 18px; font-weight: 600; line-height: 1.35; text-wrap: pretty; overflow-wrap: anywhere; }
/* 整行可点：标题链接铺满，其余操作浮在上层 */
h3 a::after { content: ''; position: absolute; inset: 0; }
h3 a:focus-visible { outline: none; }
h3 a:focus-visible::after { outline: 2px solid var(--c-t); outline-offset: -2px; }
.row:hover h3 { color: var(--c-t); }
.zh-title { margin-top: 3px; font-family: var(--serif); font-size: 16px; line-height: 1.5; color: var(--ink-2); }
.note { position: relative; z-index: 1; margin-top: 10px; max-width: 72ch; }
.authors { margin-top: 4px; font-size: 14px; color: var(--ink-2); }
.abs { position: relative; z-index: 1; margin-top: 10px; font-family: var(--serif); font-size: 15.5px; line-height: 1.7; color: var(--ink-2); max-width: 72ch; }
.wait { font-family: var(--ui); font-size: 14px; color: var(--ink-3); }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; margin-top: 9px; font-size: 13px; color: var(--ink-3); }
.vol { font-weight: 650; color: var(--c-t); }
.act { position: relative; z-index: 1; padding: 3px 0; color: var(--ink-2); text-decoration: underline; text-decoration-color: var(--line-2); text-underline-offset: 3px; }
.act:hover { color: var(--c-t); text-decoration-color: currentColor; }
.fav { position: relative; z-index: 1; flex-shrink: 0; color: var(--ink-3); }
.fav.on { color: var(--c-t); }
.fav.on :deep(path) { fill: currentColor; }
@media (max-width: 760px) {
  .row { gap: 6px; padding: 16px 0 14px 12px; }
  .idx { display: none; }
  h3 { font-size: 17px; }
  .act { padding: 8px 0; }
  .fav { width: 44px; height: 44px; margin-top: -8px; }
}
</style>
