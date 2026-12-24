<script setup lang="ts">
import { computed } from 'vue'
import { YEARS } from '../atlas/data'
import AppIcon from './AppIcon.vue'

// 时间轴：数值是「第几年」，从 0 起，可以停在两年之间
const props = defineProps<{ modelValue: number; playing: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [v: number]; 'update:playing': [v: boolean] }>()
const last = YEARS.length - 1
const year = computed(() => YEARS[Math.round(props.modelValue)])
function set(v: number) {
  emit('update:playing', false)
  emit('update:modelValue', v)
}
</script>

<template>
  <div class="era">
    <button class="icon-btn" :aria-label="playing ? '暂停' : `从 ${YEARS[0]} 年播放到 ${YEARS[last]} 年`" @click="emit('update:playing', !playing)"><AppIcon :name="playing ? 'pause' : 'play'" /></button>
    <b class="num" aria-hidden="true">{{ year }}</b>
    <div class="track" :style="{ '--p': modelValue / last }">
      <input type="range" min="0" :max="last" step="0.01" :value="modelValue" aria-label="年份" :aria-valuetext="`${year} 年`" @input="set(+($event.target as HTMLInputElement).value)" @change="set(Math.round(modelValue))">
      <span v-for="(y, i) in YEARS" :key="y" class="num" :class="{ on: Math.round(modelValue) === i }" :style="{ left: i * 100 / last + '%' }" aria-hidden="true">{{ y }}</span>
    </div>
  </div>
</template>

<style scoped>
.era { display: flex; align-items: center; gap: 4px; padding-right: 26px; }
b { font-size: 30px; font-weight: 720; font-stretch: 82%; line-height: 1; letter-spacing: -.01em; width: 72px; }
.track { position: relative; flex: 1; min-width: 150px; height: 40px; margin: 0 14px; }
input { position: absolute; inset: 0 -9px auto; width: calc(100% + 18px); height: 26px; margin: 0; appearance: none; background: none; cursor: grab; }
input:active { cursor: grabbing; }
input::-webkit-slider-runnable-track { height: 2px; border-radius: 1px; background: linear-gradient(90deg, #fff calc(var(--p) * 100%), rgb(255 255 255 / .24) 0); }
input::-moz-range-track { height: 2px; border-radius: 1px; background: linear-gradient(90deg, #fff calc(var(--p) * 100%), rgb(255 255 255 / .24) 0); }
input::-webkit-slider-thumb { appearance: none; width: 18px; height: 18px; margin-top: -8px; border-radius: 50%; background: #fff; border: 5px solid #0a1011; box-shadow: 0 0 0 1.5px #fff; }
input::-moz-range-thumb { width: 8px; height: 8px; border-radius: 50%; background: #fff; border: 5px solid #0a1011; box-shadow: 0 0 0 1.5px #fff; }
span { position: absolute; bottom: 0; transform: translateX(-50%); font-size: 12.5px; color: var(--ink-3); pointer-events: none; transition: color .2s; }
.on { color: var(--ink); }
</style>
