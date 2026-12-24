<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ScheduleEntry } from '../api'
import { CONF_ORDER, fmt } from '../conf'
import { usePapersStore } from '../stores/papers'
import { dateEnd, dayStart, daysLeft, monthDay } from '../dates'
import type { ScheduleDate } from '../dates'
import AppIcon from './AppIcon.vue'

// 会议日程：每个会议一条泳道，共用同一根时间轴，截稿与会期的先后一眼可比
const props = defineProps<{ schedules: ScheduleEntry[]; now: number }>()
const store = usePapersStore()

const years = computed(() => [...new Set(props.schedules.map(s => s.year))].sort((a, b) => b - a))
const picked = ref<number | null>(null)
// 默认停在下一个节点所在的那一届
const coming = computed(() => { let at = Infinity, y = years.value[0]; for (const s of props.schedules) for (const d of s.dates) { const t = dateEnd(d); if (t > props.now && t < at) { at = t; y = s.year } } return y })
const year = computed(() => picked.value ?? coming.value)

const lanes = computed(() => props.schedules
  .filter(s => s.year === year.value)
  .sort((a, b) => CONF_ORDER.indexOf(a.conf as any) - CONF_ORDER.indexOf(b.conf as any)))

const range = computed(() => {
  const all = lanes.value.flatMap(l => l.dates.map(d => dayStart(d.date)))
  const a = new Date(Math.min(...all)), b = new Date(Math.max(...all))
  const start = new Date(a.getFullYear(), a.getMonth(), 1).getTime()
  const end = new Date(b.getFullYear(), b.getMonth() + 1, 1).getTime()
  const months: { at: number; label: string; year: number; major: boolean; quarter: boolean }[] = []
  for (let d = new Date(start); d.getTime() < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    months.push({
      at: (d.getTime() - start) / (end - start) * 100,
      label: `${d.getMonth() + 1}月`,
      year: d.getFullYear(),
      major: !months.length || d.getMonth() === 0,
      quarter: months.length > 1 && d.getMonth() % 3 === 0, // 窄屏只标季度首月
    })
  }
  return { start, end, months }
})
const pos = (t: number) => Math.max(0, Math.min(100, (t - range.value.start) / (range.value.end - range.value.start) * 100))
const today = computed(() => (props.now >= range.value.start && props.now <= range.value.end ? pos(props.now) : null))

function status(l: ScheduleEntry) {
  if (!l.dates.length) return '待公布'
  if (past(l.dates[l.dates.length - 1])) return '已结束'
  return past(l.dates[0]) ? '进行中' : '征稿中'
}
const past = (d: ScheduleDate) => props.now > dateEnd(d)
const hasAoe = computed(() => lanes.value.some(l => l.dates.some(d => d.aoe && !past(d))))
</script>

<template>
  <div v-if="lanes.length">
    <div class="tools">
      <div class="seg" role="group" aria-label="年份"><button v-for="y in years" :key="y" class="num" :aria-pressed="y === year" @click="picked = y">{{ y }}</button></div>
    </div>
    <div class="lanes">
      <div class="axis" aria-hidden="true">
        <span v-for="m in range.months" :key="m.at" :class="{ major: m.major, quarter: m.quarter }" :style="{ left: m.at + '%' }"><b v-if="m.major" class="num">{{ m.year }}</b>{{ m.label }}</span>
      </div>
      <article v-for="l in lanes" :key="l.conf" class="lane" :data-conf="l.conf">
        <div class="who">
          <h3>{{ l.conf }} <span class="num">{{ l.year }}</span></h3>
          <p>{{ l.location }}<template v-if="store.paperCount(l.conf, l.year)">，{{ fmt(store.paperCount(l.conf, l.year)) }} 篇</template></p>
          <a class="link" :href="l.website" target="_blank" rel="noopener" :aria-label="`${l.conf} ${l.year} 官网`">官网 <AppIcon name="external" :size="13" /></a>
        </div>
        <div class="when">
          <p v-if="!l.dates.length" class="none">官网尚未公布日期</p>
          <template v-else>
          <div class="track">
            <i v-for="m in range.months" :key="m.at" class="tick" :class="{ major: m.major }" :style="{ left: m.at + '%' }"></i>
            <i class="line" :style="{ left: pos(dayStart(l.dates[0].date)) + '%', right: 100 - pos(dayStart(l.dates[l.dates.length - 1].date)) + '%' }"></i>
            <i v-if="today !== null" class="today" :style="{ left: today + '%' }"></i>
            <span v-for="(d, i) in l.dates" :key="d.label" class="dot" :class="{ past: past(d), last: i === l.dates.length - 1 }" :style="{ left: pos(dayStart(d.date)) + '%' }" :title="`${d.label} ${monthDay(d.date)}`"></span>
          </div>
          <ul>
            <li v-for="d in l.dates" :key="d.label" :class="{ past: past(d) }">{{ d.label }} <b class="num">{{ monthDay(d.date) }}</b><em v-if="!past(d)" class="num">{{ daysLeft(d, now) ? `还有 ${daysLeft(d, now)} 天` : '不足 1 天' }}</em></li>
          </ul>
          </template>
        </div>
        <span class="state" :class="{ live: l.dates.length && status(l) !== '已结束' }">{{ status(l) }}</span>
      </article>
    </div>
    <p v-if="hasAoe" class="note">官网注明 AoE（UTC−12）的截稿日期按该时区计算剩余天数，其余按你的本地时间。</p>
  </div>
</template>

<style scoped>
.tools { display: flex; justify-content: flex-end; margin-bottom: 14px; }
.lanes { --who: 190px; --state: 74px; }
.axis { position: relative; height: 46px; margin: 0 var(--state) 0 var(--who); font-size: 13px; color: var(--ink-3); }
.axis span { position: absolute; bottom: 4px; line-height: 20px; white-space: nowrap; }
.axis b { display: block; color: var(--ink); font-weight: 650; }
.lane { display: grid; grid-template-columns: var(--who) 1fr var(--state); padding: 18px 0; border-top: 1px solid var(--line); }
.who h3 { font-family: var(--ui); font-size: 18px; font-weight: 700; color: var(--c-t); }
.who h3 .num { color: var(--ink); font-weight: 500; }
.who p { font-size: 13.5px; color: var(--ink-3); padding-right: 14px; }
.who .link { display: inline-flex; align-items: center; gap: 4px; font-size: 13.5px; }
.track { position: relative; height: 26px; }
.tick { position: absolute; top: -18px; bottom: -4px; width: 1px; background: var(--line); opacity: .7; }
.tick.major { background: var(--line-2); }
.line { position: absolute; top: 11px; height: 4px; background: color-mix(in oklab, var(--c) 38%, var(--page)); }
.dot { position: absolute; top: 6px; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: var(--c); border: 2px solid var(--page); }
.dot.last { border-radius: 2px; width: 12px; height: 26px; top: 0; margin-left: -6px; }
.dot:not(.past) { box-shadow: 0 0 0 2px var(--c); }
.today { position: absolute; top: -18px; bottom: -4px; width: 2px; background: var(--ink); z-index: 1; }
ul { display: flex; flex-wrap: wrap; gap: 2px 20px; margin-top: 8px; font-size: 13.5px; color: var(--ink-2); }
li b { font-weight: 600; color: var(--ink); }
li.past, li.past b { color: var(--ink-3); font-weight: 450; }
li em { font-style: normal; font-weight: 600; color: var(--c-t); margin-left: 6px; }
.none { font-size: 14px; color: var(--ink-3); line-height: 26px; }
.note { padding-top: 14px; border-top: 1px solid var(--line); font-size: 13.5px; color: var(--ink-3); }
.state { justify-self: end; font-size: 13.5px; color: var(--ink-3); }
.state.live { color: var(--c-t); font-weight: 650; }
@media (max-width: 760px) {
  .axis { margin: 0; }
  .axis span:not(.quarter):not(.major) { visibility: hidden; }
  .lane { grid-template-columns: 1fr auto; row-gap: 14px; }
  .when { grid-row: 2; grid-column: 1 / -1; }
  .who p { display: inline; padding-right: 10px; }
  .tick { top: 0; }
  .today { top: 0; }
}
</style>
