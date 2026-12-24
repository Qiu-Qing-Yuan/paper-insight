<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { indexOfKey, loadAtlas, loadTitles } from '../atlas/data'
import { ask, isKeeper } from '../desk/api'
import { dateText, bj } from '../desk/stats'
import SayForm from '../components/SayForm.vue'

// 留言板：站长放出来的留言和回复
interface Note { id: string; t: number; kind: string; text: string; name: string; at: string; paper: string; reply?: string; replied?: number }
const notes = ref<Note[]>([])
const open = ref(true)
const state = ref<'loading' | 'ready' | 'off'>('loading')
const names = shallowRef<Record<string, string>>({})
onMounted(async () => {
  try {
    const r = await ask<{ open: boolean; messages: Note[] }>(isKeeper() ? `board?t=${Date.now()}` : 'board')
    notes.value = r.messages
    open.value = r.open
    state.value = 'ready'
  } catch { state.value = 'off'; return }
  if (!notes.value.some(n => n.paper)) return
  const [a, t] = await Promise.all([loadAtlas(), loadTitles()])
  names.value = Object.fromEntries(notes.value.filter(n => n.paper).map(n => { const i = indexOfKey(a, t, n.paper); return [n.paper, i < 0 ? '' : t.titles[i]] }))
})
const when = (t: number) => (bj(t).getUTCFullYear() === bj(Date.now()).getUTCFullYear() ? '' : `${bj(t).getUTCFullYear()} 年 `) + dateText(t)
const paperTo = (key: string) => ({ path: `/paper/${encodeURIComponent(key.slice(key.indexOf('/') + 1))}`, query: { v: key.slice(0, key.indexOf('/')) } })
</script>

<template>
  <div class="wrap board">
    <aside>
      <h1>留言板</h1>
      <p v-if="open && state !== 'off'" class="hint">想要的功能、发现的错误、读论文时的想法，都可以写在这里。</p>
      <SayForm v-if="open && state === 'ready'" />
      <p v-else-if="state === 'ready'" class="hint">站长暂时关闭了留言。</p>
      <p v-else-if="state === 'off'" class="hint">这个网站现在收不到留言。</p>
    </aside>
    <section aria-label="公开的留言">
      <p v-if="state === 'ready' && !notes.length" class="none">这里还是空的。留言经站长选中后会出现在这里。</p>
      <article v-for="n in notes" :key="n.id">
        <p class="text">{{ n.text }}</p>
        <p class="by"><b>{{ n.name || '匿名' }}</b><time class="num">{{ when(n.t) }}</time><router-link v-if="n.paper && names[n.paper]" class="link" lang="en" :to="paperTo(n.paper)">{{ names[n.paper] }}</router-link></p>
        <div v-if="n.reply" class="reply"><b>站长回复</b><p>{{ n.reply }}</p></div>
      </article>
    </section>
  </div>
</template>

<style scoped>
.board { display: grid; grid-template-columns: minmax(300px, 400px) minmax(0, 1fr); gap: 40px 72px; align-items: start; }
aside { position: sticky; top: calc(var(--bar-h) + 36px); }
h1 { font-size: clamp(34px, 4vw, 52px); font-weight: 800; }
.hint { margin: 10px 0 24px; color: var(--ink-2); }
.none { padding: 20px 0; font-family: var(--serif); font-size: 19px; color: var(--ink-3); }
article { padding: 30px 0; border-bottom: 1px solid var(--line); }
article:first-child { padding-top: 6px; }
.text { font-family: var(--serif); font-size: clamp(19px, 1.8vw, 24px); font-weight: 560; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.by { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; margin-top: 12px; font-size: 14px; color: var(--ink-3); }
.by b { color: var(--ink); font-weight: 620; }
.by .link { font-family: var(--serif); font-size: 15px; }
.reply { margin: 18px 0 0; padding: 14px 18px; background: var(--surface); border-left: 6px solid var(--c); border-radius: var(--r); }
.reply b { font-size: 13.5px; color: var(--c-t); }
.reply p { margin-top: 3px; line-height: 1.75; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 960px) { .board { grid-template-columns: minmax(0, 1fr); } aside { position: static; } }
</style>
