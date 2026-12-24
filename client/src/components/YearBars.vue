<script setup lang="ts">
import { computed } from 'vue'
import { YEARS } from '../atlas/data'
import { fmt } from '../conf'

// 逐年走势：条长是占当年收录论文的比例，数字是篇数
const props = defineProps<{ values: number[]; totals: number[] }>()
const rows = computed(() => {
  const share = props.values.map((v, i) => (props.totals[i] ? v / props.totals[i] : 0))
  const top = Math.max(...share, 1e-9)
  return YEARS.map((year, i) => ({ year, n: props.values[i], share: share[i], w: share[i] / top }))
})
</script>

<template>
  <ul class="yb">
    <li v-for="r in rows" :key="r.year"><span class="num">{{ r.year }}</span><i><b :style="{ transform: `scaleX(${r.w})` }"></b></i><span class="num v">{{ fmt(r.n) }} 篇，{{ (r.share * 100).toFixed(r.share < .01 ? 2 : 1) }}%</span></li>
  </ul>
</template>

<style scoped>
.yb { display: grid; gap: 7px; margin-top: 10px; font-size: 13px; color: var(--ink-2); }
li { display: grid; grid-template-columns: 34px 1fr 108px; align-items: center; gap: 10px; }
i { display: block; height: 8px; }
b { display: block; height: 100%; background: var(--ink); border-radius: 0 4px 4px 0; transform-origin: left; transition: transform .5s var(--ease); }
.v { white-space: nowrap; }
</style>
