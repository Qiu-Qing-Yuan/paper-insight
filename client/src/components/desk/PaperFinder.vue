<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { confOf, loadAtlas, loadTitles, yearOf } from '../../atlas/data'
import type { Atlas, Titles } from '../../atlas/data'
import { STAR } from '../../atlas/engine'

// 在全部论文的题目里找一篇
defineProps<{ label: string }>()
const emit = defineEmits<{ pick: [paper: { key: string; title: string }] }>()
const q = ref(''), at = ref(0), open = ref(false)
const atlas = shallowRef<Atlas | null>(null), titles = shallowRef<Titles | null>(null)
async function wake() {
  open.value = true
  if (!titles.value) [atlas.value, titles.value] = await Promise.all([loadAtlas(), loadTitles()])
}
const found = computed(() => {
  const s = q.value.trim().toLowerCase(), t = titles.value, a = atlas.value
  if (s.length < 2 || !t || !a) return []
  const parts = s.split(/\s+/), out: number[] = []
  // 新的论文先找到
  for (let i = t.lower.length - 1; i >= 0 && out.length < 200; i--) if (parts.every(p => t.lower[i].includes(p)) || t.ids[i].toLowerCase() === s) out.push(i)
  return out.sort((x, y) => Number(t.lower[y].startsWith(s)) - Number(t.lower[x].startsWith(s)) || yearOf(a.vol[y]) - yearOf(a.vol[x])).slice(0, 8).map(i => ({ key: `${confOf(a.vol[i])}-${yearOf(a.vol[i])}/${t.ids[i]}`, title: t.titles[i], conf: confOf(a.vol[i]), year: yearOf(a.vol[i]) }))
})
function take(i: number) {
  const p = found.value[i]
  if (!p) return
  emit('pick', { key: p.key, title: p.title })
  q.value = ''; open.value = false; at.value = 0
}
const id = `find-${Math.random().toString(36).slice(2, 7)}`
</script>

<template>
  <div class="finder" @focusout="e => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) open = false }">
    <input v-model="q" class="field" type="search" role="combobox" :aria-label="label" :placeholder="label" :aria-expanded="open && !!found.length" :aria-controls="id" :aria-activedescendant="found.length ? `${id}-${at}` : undefined" autocomplete="off" spellcheck="false"
      @focus="wake" @input="at = 0; wake()" @keydown.down.prevent="at = Math.min(found.length - 1, at + 1)" @keydown.up.prevent="at = Math.max(0, at - 1)" @keydown.enter.prevent="take(at)" @keydown.esc="open = false">
    <ul v-if="open && q.trim().length > 1" :id="id" role="listbox">
      <li v-for="(p, i) in found" :id="`${id}-${i}`" :key="p.key" role="option" :aria-selected="i === at" tabindex="-1" @mouseenter="at = i" @mousedown.prevent="take(i)"><i :style="{ background: STAR[p.conf] }"></i><span lang="en">{{ p.title }}</span><small class="num">{{ p.conf }} {{ p.year }}</small></li>
      <li v-if="!found.length" class="no">{{ titles ? '没有找到，换几个词试试' : '正在载入题目…' }}</li>
    </ul>
  </div>
</template>

<style scoped>
.finder { position: relative; }
.field { background: rgb(255 255 255 / .04); height: 44px; font-size: 15px; }
.field::-webkit-search-cancel-button { display: none; }
ul { position: absolute; z-index: 6; left: 0; right: 0; top: calc(100% + 4px); max-height: 380px; overflow: auto; background: #131c1c; border: 1px solid var(--line-2); border-radius: var(--r); box-shadow: 0 18px 50px rgb(0 0 0 / .7); }
li { display: grid; grid-template-columns: 9px minmax(0, 1fr) auto; gap: 12px; align-items: baseline; padding: 10px 14px; cursor: pointer; }
li[aria-selected='true'] { background: rgb(255 255 255 / .09); }
li i { width: 9px; height: 9px; border-radius: 50%; }
li span { font-family: var(--serif); font-size: 16px; line-height: 1.35; }
li small { font-size: 13px; color: var(--ink-3); white-space: nowrap; }
.no { display: block; color: var(--ink-3); font-size: 14px; cursor: default; }
</style>
