<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ page: number; total: number }>()
const emit = defineEmits<{ go: [page: number] }>()

const jump = ref('')
const pages = computed(() => {
  const end = Math.min(props.total, Math.max(1, props.page - 2) + 4)
  const start = Math.max(1, end - 4)
  return Array.from({ length: end - start + 1 }, (_, i) => start + i)
})

function doJump() {
  const p = parseInt(jump.value)
  if (p >= 1 && p <= props.total) {
    emit('go', p)
    jump.value = ''
  }
}
</script>

<template>
  <nav v-if="total > 1" class="pager" aria-label="分页">
    <button class="pg" :disabled="page <= 1" aria-label="上一页" @click="emit('go', page - 1)"><AppIcon name="left" :size="16" /></button>
    <button v-for="p in pages" :key="p" class="pg num" :aria-current="p === page ? 'page' : undefined" @click="emit('go', p)">{{ p }}</button>
    <button class="pg" :disabled="page >= total" aria-label="下一页" @click="emit('go', page + 1)"><AppIcon name="right" :size="16" /></button>
    <form class="jump" @submit.prevent="doJump">
      <label>跳到 <input v-model="jump" class="field num" inputmode="numeric" :placeholder="String(page)" aria-label="页码"> / {{ total }} 页</label>
    </form>
  </nav>
</template>

<style scoped>
.pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px; margin-top: 28px; }
.pg { display: grid; place-items: center; min-width: 38px; height: 38px; padding: 0 8px; border-radius: var(--r); font-size: 14px; color: var(--ink-2); transition: background .15s; }
.pg:hover { background: var(--sunken); color: var(--ink); }
.pg:disabled { opacity: .3; pointer-events: none; }
.pg[aria-current] { background: var(--ink); color: var(--page); font-weight: 650; }
.jump { margin-left: 16px; font-size: 14px; color: var(--ink-3); }
.jump .field { width: 58px; min-height: 36px; text-align: center; margin: 0 4px; padding: 0 6px; }
@media (max-width: 760px) { .pg { min-width: 42px; height: 42px; } .jump { flex-basis: 100%; margin: 10px 0 0; text-align: center; } }
</style>
