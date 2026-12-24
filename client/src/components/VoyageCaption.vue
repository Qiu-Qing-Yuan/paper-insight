<script setup lang="ts">
import { computed } from 'vue'
import { confOf, yearOf } from '../atlas/data'
import type { Atlas, Titles } from '../atlas/data'
import { STAR } from '../atlas/engine'
import { sharedWords } from '../atlas/voyage'
import AppIcon from './AppIcon.vue'

// 飞行时的字幕：当前这一站的题目，与上一站共有的词会亮起来
const props = defineProps<{ atlas: Atlas; titles: Titles; route: number[]; stop: number; playing: boolean }>()
const emit = defineEmits<{ jump: [k: number]; toggle: []; skip: [] }>()
const last = computed(() => props.route.length - 1)
const words = computed(() => sharedWords(props.titles.titles[props.route[props.stop]], props.stop ? props.titles.titles[props.route[props.stop - 1]] : ''))
const where = computed(() => { const v = props.atlas.vol[props.route[props.stop]]; return { conf: confOf(v), year: yearOf(v) } })
</script>

<template>
  <div class="caption">
    <Transition name="line" mode="out-in">
      <div :key="stop" class="words" aria-live="polite">
        <p><b>{{ stop === 0 ? '起点' : stop === last ? '终点' : `第 ${stop} 站` }}</b><i :style="{ background: STAR[where.conf] }"></i>{{ where.conf }} <span class="num">{{ where.year }}</span></p>
        <h2 lang="en"><template v-for="(w, k) in words" :key="k"><em v-if="w.hit">{{ w.text }}</em><template v-else>{{ w.text }}</template></template></h2>
      </div>
    </Transition>
    <div class="bar">
      <button class="icon-btn" :aria-label="playing ? '暂停' : '继续飞'" @click="emit('toggle')"><AppIcon :name="playing ? 'pause' : 'play'" /></button>
      <ol><li v-for="(i, k) in route" :key="i"><button :class="{ on: k <= stop, now: k === stop }" :aria-label="k ? `飞到第 ${k} 站` : '回到起点'" :aria-current="k === stop" @click="emit('jump', k)"></button></li></ol>
      <button class="skip" @click="emit('skip')">直接到终点</button>
    </div>
  </div>
</template>

<style scoped>
.caption { position: absolute; z-index: 2; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; align-items: center; padding: 90px 24px 22px; text-align: center; pointer-events: none; background: linear-gradient(transparent, rgb(4 7 8 / .82) 55%, rgb(4 7 8 / .95)); }
.words { min-height: 118px; display: flex; flex-direction: column; justify-content: flex-end; }
p { display: flex; align-items: center; justify-content: center; font-size: 15px; color: var(--ink-2); }
p b { margin-right: 14px; color: var(--ink); font-weight: 650; }
p i { width: 9px; height: 9px; margin-right: 7px; border-radius: 50%; }
p .num { margin-left: 5px; }
h2 { max-width: 24em; margin-top: 8px; font-size: clamp(21px, 2.7vw, 37px); font-weight: 640; line-height: 1.24; color: #f3f7f5; text-shadow: 0 0 24px #050809; overflow-wrap: anywhere; }
em { font-style: normal; color: #ffd98a; }
.bar { display: flex; align-items: center; gap: 14px; margin-top: 14px; pointer-events: auto; }
ol { display: flex; align-items: center; }
li + li::before { content: ''; display: inline-block; vertical-align: middle; width: clamp(8px, 2vw, 26px); height: 1.5px; background: rgb(255 255 255 / .3); }
li button { position: relative; vertical-align: middle; width: 12px; height: 12px; border-radius: 50%; border: 1.5px solid rgb(255 255 255 / .6); transition: background .2s, transform .3s var(--ease); }
li button::after { content: ''; position: absolute; inset: -11px -7px; }
li .on { background: #fff; border-color: #fff; }
li .now { transform: scale(1.35); }
.skip { min-height: 40px; padding: 0 6px; font-size: 14px; color: var(--ink-2); }
.skip:hover { color: #fff; }
.line-enter-active { transition: opacity .5s, transform .6s var(--ease), filter .5s; }
.line-leave-active { transition: opacity .22s; }
.line-enter-from { opacity: 0; transform: translateY(18px); filter: blur(6px); }
.line-leave-to { opacity: 0; }
</style>
