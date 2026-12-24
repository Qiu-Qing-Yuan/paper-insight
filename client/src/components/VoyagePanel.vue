<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { confOf, indexOf, stub, yearOf } from '../atlas/data'
import type { Atlas, Titles } from '../atlas/data'
import { STAR } from '../atlas/engine'
import { fmt } from '../conf'
import { findPapers } from '../atlas/voyage'
import { parseVolume } from '../conf'
import { paperTo } from '../utils'
import AppIcon from './AppIcon.vue'

// 航线面板：选起点和终点；飞完以后变成一份沿途日志
const props = defineProps<{ atlas: Atlas; titles: Titles; from: number; to: number; route: number[] | null; busy: boolean; error: string }>()
const emit = defineEmits<{ set: [end: 'from' | 'to', i: number]; go: []; random: []; reset: []; replay: []; poster: []; jump: [k: number]; hover: [i: number]; close: [] }>()

const PRESETS: [string, string, string][] = [
  ['从写诗到折叠蛋白质', 'ACL-2023/2023.acl-long.406', 'ICML-2024/rs8Sh2UASt'],
  ['从濒危语言到乐高机器人', 'ACL-2025/2025.acl-short.17', 'NeurIPS-2024/8iytZCnXIu'],
  ['从抹香鲸到自动修 bug', 'NeurIPS-2025/IL1wvzOgqD', 'ICLR-2024/VTF8yNQM66'],
  ['从偏好对齐到三维重建', 'NeurIPS-2023/HPuSIXJaa9', 'NeurIPS-2024/kzJ9P7VPnS'],
]
const locate = (key: string) => {
  const cut = key.indexOf('/'), v = parseVolume(key.slice(0, cut))
  return v ? indexOf(props.atlas, props.titles, key.slice(cut + 1), v.conf, v.year) : -1
}
function preset([, a, b]: [string, string, string]) {
  emit('set', 'from', locate(a))
  emit('set', 'to', locate(b))
  emit('go')
}

const ENDS = [['from', '起点'], ['to', '终点']] as const
const text = reactive({ from: '', to: '' })
const active = ref<'from' | 'to' | ''>('')
const cursor = ref(0)
const options = computed(() => (active.value ? findPapers(props.atlas, props.titles, text[active.value]) : []))
watch(options, () => { cursor.value = 0 })
const label = (i: number) => `${confOf(props.atlas.vol[i])} ${yearOf(props.atlas.vol[i])}`
const color = (i: number) => STAR[confOf(props.atlas.vol[i])]
function choose(end: 'from' | 'to', i: number | undefined) {
  if (i === undefined) return
  text[end] = ''
  active.value = ''
  emit('set', end, i)
}
function key(e: KeyboardEvent, end: 'from' | 'to') {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cursor.value = (cursor.value + (e.key === 'ArrowDown' ? 1 : -1) + options.value.length) % Math.max(1, options.value.length) }
  else if (e.key === 'Enter') { e.preventDefault(); choose(end, options.value[cursor.value]) }
}
</script>

<template>
  <section class="trip" aria-label="航线">
    <button class="icon-btn x" aria-label="关闭航线" @click="emit('close')"><AppIcon name="close" :size="18" /></button>

    <template v-if="!route">
      <h2>在两篇论文之间飞一次</h2>
      <p class="lead">每篇论文都连着内容最接近的 8 篇，{{ fmt(atlas.n) }} 篇就这样连成一张网。任意两篇之间平均只隔 <b class="num">{{ atlas.hops[0].toFixed(1) }}</b> 站，最远 <b class="num">{{ atlas.hops[1] }}</b> 站。</p>
      <div class="ends">
        <div v-for="[end, name] in ENDS" :key="end" class="end">
          <span class="tag">{{ name }}</span>
          <div v-if="props[end] >= 0" class="chosen">
            <p><strong lang="en">{{ titles.titles[props[end]] }}</strong><small><i :style="{ background: color(props[end]) }"></i>{{ label(props[end]) }}</small></p>
            <button class="icon-btn" :aria-label="`重选${name}`" @click="emit('set', end, -1)"><AppIcon name="close" :size="15" /></button>
          </div>
          <template v-else>
            <input v-model="text[end]" class="field" type="search" :placeholder="end === 'from' ? '搜题目，或点图上的星' : '再选一篇'" :aria-label="name" autocomplete="off" spellcheck="false" @focus="active = end" @input="active = end" @blur="active = ''" @keydown="key($event, end)">
            <ul v-if="active === end && text[end].trim()" class="options">
              <li v-for="(i, k) in options" :key="i"><button :class="{ on: k === cursor }" @mousedown.prevent="choose(end, i)" @mouseenter="cursor = k"><span lang="en">{{ titles.titles[i] }}</span><small><i :style="{ background: color(i) }"></i>{{ label(i) }}</small></button></li>
              <li v-if="!options.length" class="none">没有题目包含这些词</li>
            </ul>
          </template>
        </div>
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div class="acts">
        <button class="btn btn-solid" :disabled="from < 0 || to < 0 || busy" @click="emit('go')"><AppIcon name="route" :size="17" />{{ busy ? '正在找路' : '起飞' }}</button>
        <button class="btn" :disabled="busy" @click="emit('random')"><AppIcon name="dice" :size="17" />随机两篇</button>
      </div>
      <h3>先看这几条</h3>
      <ul class="presets"><li v-for="p in PRESETS" :key="p[0]"><button :disabled="busy" @click="preset(p)">{{ p[0] }}<AppIcon name="right" :size="16" /></button></li></ul>
    </template>

    <template v-else>
      <h2>相隔 <span class="num">{{ route.length - 1 }}</span> 站</h2>
      <p class="lead">每一站都是上一站内容最接近的论文之一。</p>
      <div class="acts">
        <button class="btn btn-solid btn-sm" :disabled="busy" @click="emit('poster')"><AppIcon name="image" :size="16" />{{ busy ? '正在印制' : '存成海报' }}</button>
        <button class="btn btn-sm" @click="emit('replay')">再飞一次</button>
        <button class="btn btn-sm" @click="emit('reset')">换一条</button>
      </div>
      <ol class="log" @mouseleave="emit('hover', -1)">
        <li v-for="(i, k) in route" :key="i" :style="{ '--dot': color(i) }" @mouseenter="emit('hover', i)">
          <button class="dot num" :aria-label="`飞到${k ? `第 ${k} 站` : '起点'}`" @click="emit('jump', k)">{{ k === 0 ? '起' : k === route.length - 1 ? '终' : k }}</button>
          <router-link :to="paperTo(stub(atlas, titles, i))"><strong lang="en">{{ titles.titles[i] }}</strong><small>{{ label(i) }}，{{ atlas.regions[atlas.region[i]].name }}</small></router-link>
        </li>
      </ol>
    </template>
  </section>
</template>

<style scoped>
.trip { position: absolute; z-index: 2; top: 16px; right: 16px; width: 372px; max-height: calc(100% - 32px); padding: 20px 22px 22px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; background: var(--pane); border: 1px solid var(--edge); border-radius: var(--r-lg); }
.x { position: absolute; right: 8px; top: 8px; }
h2 { font-size: 23px; padding-right: 32px; }
h3 { margin-top: 24px; padding-bottom: 6px; font-size: 15.5px; border-bottom: 1px solid var(--line-2); }
.lead { margin-top: 8px; font-size: 14.5px; line-height: 1.75; color: var(--ink-2); }
.lead b { color: var(--ink); }
.ends { position: relative; display: grid; gap: 14px; margin-top: 18px; }
.end { position: relative; display: grid; grid-template-columns: 38px minmax(0, 1fr); align-items: start; }
.tag { padding-top: 11px; font-size: 13.5px; font-weight: 600; color: var(--ink-2); }
.field { background: rgb(255 255 255 / .04); }
.field::-webkit-search-cancel-button { display: none; }
.chosen { display: flex; align-items: flex-start; gap: 4px; padding: 9px 2px 10px 12px; border: 1px solid var(--line-2); border-radius: var(--r); }
.chosen p { flex: 1; min-width: 0; }
strong { display: block; font-family: var(--serif); font-size: 15.5px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
small { display: block; margin-top: 3px; font-size: 13px; color: var(--ink-3); }
small i { display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; }
.chosen .icon-btn { width: 30px; height: 30px; }
.options { position: absolute; z-index: 2; left: 38px; right: 0; top: calc(100% + 4px); max-height: 320px; overflow-y: auto; background: #131c1c; border: 1px solid var(--line-2); border-radius: var(--r); box-shadow: 0 18px 40px rgb(0 0 0 / .6); }
.options button { width: 100%; padding: 9px 12px; }
.options button.on { background: rgb(255 255 255 / .09); }
.options span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-family: var(--serif); font-size: 15px; line-height: 1.35; }
.none { padding: 12px; font-size: 14px; color: var(--ink-3); }
.error { margin-top: 12px; font-size: 14px; color: var(--iclr-t); }
.acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
.acts .btn:not(.btn-solid) { background: none; }
.presets button { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 44px; font-family: var(--serif); font-size: 16.5px; font-weight: 600; border-bottom: 1px solid var(--edge); transition: padding .25s var(--ease), color .15s; }
.presets button:hover { padding-left: 6px; color: #fff; }
.presets svg { color: var(--ink-3); }

.log { margin-top: 20px; }
.log li { position: relative; display: grid; grid-template-columns: 26px minmax(0, 1fr); gap: 12px; padding-bottom: 18px; }
.log li:not(:last-child)::before { content: ''; position: absolute; left: 12px; top: 26px; bottom: 0; width: 2px; background: linear-gradient(var(--dot), rgb(255 255 255 / .25)); }
.dot { position: relative; width: 26px; height: 26px; border-radius: 50%; background: #fff; color: #0a1011; border: 3px solid var(--dot); font-size: 12px; font-weight: 700; line-height: 20px; text-align: center; transition: transform .2s var(--ease); }
.dot:hover { transform: scale(1.18); }
.log a:hover strong { text-decoration: underline; text-underline-offset: 3px; }

@media (max-width: 860px) {
  .trip { top: auto; left: 8px; right: 8px; bottom: 8px; width: auto; max-height: 58%; padding: 16px 16px 18px; }
  h2 { font-size: 20px; }
}
</style>
