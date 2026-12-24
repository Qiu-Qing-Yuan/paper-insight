<script setup lang="ts">
import { computed } from 'vue'

// 单色横向条形图：数值直接标注，每一行都是可点击、可用键盘到达的按钮
export interface BarItem { key: string; label: string; value: number; text?: string }
const props = defineProps<{ items: BarItem[]; max?: number; action?: string }>()
const emit = defineEmits<{ pick: [key: string] }>()
const top = computed(() => props.max || Math.max(1, ...props.items.map(i => i.value)))
</script>

<template>
  <ol class="bars">
    <li v-for="(it, i) in items" :key="it.key">
      <button class="bar" :title="action ? `${action}：${it.label}` : undefined" @click="emit('pick', it.key)">
        <span class="name">{{ it.label }}</span>
        <span class="track"><i :style="{ width: Math.max(it.value / top * 100, .6) + '%', animationDelay: i * 18 + 'ms' }"></i></span>
        <span class="val num">{{ it.text ?? it.value.toLocaleString('en-US') }}</span>
      </button>
    </li>
  </ol>
</template>

<style scoped>
.bar { display: grid; grid-template-columns: 10em 1fr 3.6em; align-items: center; gap: 12px; width: 100%; min-height: 30px; padding: 0 6px; border-radius: var(--r); font-size: 14px; }
.bar:hover { background: var(--sunken); }
.name { color: var(--ink-2); text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar:hover .name { color: var(--ink); }
.track { display: block; height: 14px; border-left: 1px solid var(--line-2); }
.track i { display: block; height: 100%; background: var(--c); border-radius: 0 4px 4px 0; animation: grow .6s var(--ease) backwards; }
@keyframes grow { from { width: 0; } }
.val { font-weight: 600; text-align: right; }
@media (max-width: 760px) { .bar { grid-template-columns: 7.6em 1fr 3.2em; gap: 8px; min-height: 38px; font-size: 13.5px; } }
</style>
