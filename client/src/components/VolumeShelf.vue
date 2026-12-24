<script setup lang="ts">
import { computed } from 'vue'
import { usePapersStore } from '../stores/papers'
import { fmt, volumeKey } from '../conf'

// 书架：每册书脊的厚度与该卷论文数成正比（flex-grow = 论文数）
defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ pick: [conf: string, year: number]; peek: [key: string | null] }>()
const store = usePapersStore()
const order = computed(() => new Map(store.shelf.flatMap(g => g.entries.map(e => e.key)).map((k, i) => [k, i])))
const widest = computed(() => Math.max(1, ...store.shelf.map(g => g.total)))
</script>

<template>
  <div class="shelf" :class="{ compact }" role="group" aria-label="选择会议录，书脊越厚论文越多" @mouseleave="emit('peek', null)">
    <div v-for="g in store.shelf" :key="g.id" class="bay" :data-conf="g.id" :style="{ flexGrow: g.total, '--part': g.total / widest }">
      <div class="books">
        <button
          v-for="e in g.entries"
          :key="e.key"
          class="spine"
          :data-vol="volumeKey(g.id, e.year)"
          :style="{ flexGrow: e.paperCount, '--i': order.get(e.key) }"
          :aria-pressed="store.activeKey === volumeKey(g.id, e.year)"
          :aria-label="`${g.id} ${e.year}，${fmt(e.paperCount)} 篇论文`"
          @click="emit('pick', g.id, e.year)"
          @mouseenter="emit('peek', volumeKey(g.id, e.year))"
          @focus="emit('peek', volumeKey(g.id, e.year))"
          @blur="emit('peek', null)"
        >
          <span class="spine-name">{{ g.id }}</span>
          <span class="spine-year num">{{ e.year }}</span>
        </button>
      </div>
      <div class="bay-label"><b>{{ g.id }}</b><span class="num">{{ fmt(g.total) }}</span></div>
    </div>
  </div>
</template>

<style scoped>
.shelf { --h: clamp(220px, 27vw, 300px); --lift: 18px; --used: 100px; display: flex; gap: 0 clamp(12px, 2vw, 26px); align-items: flex-start; }
.compact { --h: 150px; --lift: 10px; --used: 70px; }

.bay { flex-basis: 0; min-width: 0; }
.books { display: flex; gap: 2px; align-items: flex-end; height: calc(var(--h) + var(--lift) + 5px); border-bottom: 5px solid var(--ink); }

.spine {
  position: relative; flex-basis: 0; min-width: 0; height: var(--h);
  display: flex; flex-direction: column; align-items: center; justify-content: space-between;
  padding: 22px 0 20px; container-type: inline-size;
  color: #fff; border-radius: 2px 2px 0 0;
  background:
    linear-gradient(90deg, rgb(0 0 0 / .24), transparent 9px, transparent calc(100% - 7px), rgb(0 0 0 / .2)),
    repeating-linear-gradient(0deg, rgb(255 255 255 / .05) 0 1px, transparent 1px 3px),
    var(--cloth);
  transition: height .4s var(--ease), filter .25s;
  animation: shelve .7s var(--ease) backwards;
  animation-delay: calc(var(--i) * 28ms);
}
@keyframes shelve { from { transform: translateY(46px); clip-path: inset(0 0 100% 0); } to { clip-path: inset(-40px 0 0 0); } }

/* 字号同时受书脊宽度和高度约束：最长的 NeurIPS 约 3.2em，--used 是留白加年份的高度 */
.spine { --fit: calc((var(--h) - var(--used)) / 3.3); }

/* 书脊上下的烫印双线 */
.spine::before, .spine::after { content: ''; position: absolute; left: 0; right: 0; height: 5px; border: solid rgb(255 255 255 / .5); border-width: 1px 0; }
.spine::before { top: 11px; }
.spine::after { bottom: 10px; }

.spine-name, .spine-year { writing-mode: vertical-rl; white-space: nowrap; line-height: 1; }
.spine-name { font-size: clamp(13px, 44cqw, min(50px, var(--fit))); font-weight: 680; font-stretch: 76%; letter-spacing: .01em; margin-top: 4px; }
.spine-year { font-size: clamp(13px, 21cqw, 22px); font-weight: 550; font-stretch: 84%; margin-bottom: 4px; }
.compact .spine { padding: 16px 0 14px; }
.compact .spine::before { top: 7px; }
.compact .spine::after { bottom: 6px; }
.compact .spine-year { font-size: 12px; }

/* 抽出一截但仍立在架上：加高而不是上移 */
.spine:hover { height: calc(var(--h) + var(--lift) * .5); filter: brightness(1.08); }
.spine[aria-pressed='true'] { height: calc(var(--h) + var(--lift)); }
.spine:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }

.bay-label { display: flex; justify-content: space-between; gap: 2px 8px; flex-wrap: wrap; padding-top: 9px; font-size: 13px; color: var(--ink-3); }
.bay-label b { color: var(--c-t); font-weight: 650; }

/* 首页滚动时书从上往下散开（--erode 由 AtlasStory 写入），与粒子离开的时刻对齐 */
.eroding .spine { -webkit-mask-image: linear-gradient(transparent calc(var(--erode, 0) * 114% - 14%), #000 calc(var(--erode, 0) * 114%)); mask-image: linear-gradient(transparent calc(var(--erode, 0) * 114% - 14%), #000 calc(var(--erode, 0) * 114%)); animation: none; }
.eroding .books { border-color: color-mix(in srgb, var(--ink) calc((1 - var(--erode, 0)) * 100%), transparent); }
.eroding .bay-label { opacity: calc(1 - var(--erode, 0)); }

/* 窄屏：每个会议占一层，按同一比例尺换算宽度，厚度仍可横向比较 */
@media (max-width: 760px) {
  .shelf { --h: 146px; --lift: 9px; --used: 70px; flex-wrap: wrap; gap: 14px 18px; }
  .compact { --h: 132px; }
  .bay { flex: 0 0 auto; width: calc(var(--part) * 100%); }
  .spine { padding: 15px 0 13px; }
  .spine::before { top: 6px; }
  .spine::after { bottom: 5px; }
  .spine-year { font-size: 12px; }
}
</style>
