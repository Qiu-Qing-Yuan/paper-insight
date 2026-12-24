<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { usePapersStore } from '../stores/papers'
import { useTheme } from '../composables/useTheme'
import { usePickVolume } from '../composables/usePickVolume'
import { fmt } from '../conf'
import { ui } from '../ui'
import AppIcon from './AppIcon.vue'
import VolumeShelf from './VolumeShelf.vue'

const store = usePapersStore()
const route = useRoute()
const { isDark, toggleTheme } = useTheme()
const pickVolume = usePickVolume()

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const count = computed(() => store.paperCount(store.activeConference, store.activeYear))
const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

function pick(conf: string, year: number) {
  open.value = false
  trigger.value?.focus()
  pickVolume(conf, year)
}

function onPointer(e: PointerEvent) {
  if (open.value && !root.value?.contains(e.target as Node)) open.value = false
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) {
    open.value = false
    trigger.value?.focus()
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    ui.palette = !ui.palette
  }
}
onMounted(() => {
  document.addEventListener('pointerdown', onPointer)
  document.addEventListener('keydown', onKey)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', onPointer)
  document.removeEventListener('keydown', onKey)
})
watch(() => route.path, () => { open.value = false })
</script>

<template>
  <header class="bar">
    <div ref="root" class="volume">
      <button ref="trigger" class="chip" :aria-expanded="open" aria-haspopup="dialog" @click="open = !open">
        <span class="chip-spine" aria-hidden="true"></span>
        <span class="chip-name">{{ store.activeConference }} <span class="num">{{ store.activeYear }}</span></span>
        <span v-if="count" class="chip-count num">{{ fmt(count) }} 篇</span>
        <AppIcon name="down" :size="16" class="chev" :class="{ open }" />
      </button>
      <Transition name="drop">
        <div v-if="open" class="pop" role="dialog" aria-label="换一卷会议录">
          <p>换一卷会议录</p>
          <VolumeShelf compact @pick="pick" />
        </div>
      </Transition>
    </div>

    <button class="search" @click="ui.palette = true">
      <AppIcon name="search" :size="18" />
      <span class="search-text">搜索论文、作者或方向</span>
      <kbd>{{ isMac ? '⌘' : 'Ctrl' }} K</kbd>
    </button>

    <div class="actions">
      <button class="icon-btn theme" :aria-label="isDark ? '切换到浅色' : '切换到深色'" :title="isDark ? '切换到浅色' : '切换到深色'" @click="toggleTheme"><AppIcon :name="isDark ? 'sun' : 'moon'" /></button>
      <router-link to="/user" class="icon-btn me" aria-label="用户中心"><AppIcon name="user" /></router-link>
    </div>
  </header>
</template>

<style scoped>
.bar { position: sticky; top: 0; z-index: 50; height: var(--bar-h); display: flex; align-items: center; gap: 16px; padding: 0 32px; background: var(--page); border-bottom: 1px solid var(--line); }
.volume { position: relative; }
.chip { display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 12px 0 0; border-radius: var(--r); background: var(--surface); border: 1px solid var(--line); overflow: hidden; white-space: nowrap; transition: border-color .15s; }
.chip:hover, .chip[aria-expanded='true'] { border-color: var(--line-2); }
.chip-spine { align-self: stretch; width: 12px; background: linear-gradient(90deg, rgb(0 0 0 / .22), transparent 5px), var(--c); }
.chip-name { font-weight: 680; font-size: 15px; }
.chip-count { color: var(--ink-3); font-size: 13.5px; }
.chev { color: var(--ink-3); transition: transform .25s var(--ease); }
.chev.open { transform: rotate(180deg); }

.pop { position: absolute; top: calc(100% + 8px); left: 0; width: min(760px, calc(100vw - var(--nav-w) - 64px)); padding: 18px 22px 20px; background: var(--raised); border: 1px solid var(--line); border-radius: var(--r-lg); box-shadow: var(--shadow); }
.pop p { font-size: 14px; color: var(--ink-2); margin-bottom: 8px; }
.drop-enter-active, .drop-leave-active { transition: opacity .16s, transform .2s var(--ease); }
.drop-enter-from, .drop-leave-to { opacity: 0; transform: translateY(-6px); }

.search { display: flex; align-items: center; gap: 10px; height: 40px; flex: 0 1 340px; margin-left: auto; padding: 0 8px 0 12px; border: 1px solid var(--line-2); border-radius: var(--r); background: var(--surface); color: var(--ink-3); font-size: 14px; transition: border-color .15s, color .15s; white-space: nowrap; overflow: hidden; }
.search:hover { border-color: var(--ink-3); color: var(--ink-2); }
kbd { margin-left: auto; font-family: var(--ui); font-size: 12px; padding: 2px 6px; border: 1px solid var(--line); border-radius: var(--r); background: var(--page); }
.actions { display: flex; }
.me { display: none; }
/* 星图里始终是夜间，切换主题看不到效果 */
:global([data-night] .bar .theme) { visibility: hidden; }

@media (max-width: 760px) {
  .bar { padding: 0 10px 0 16px; gap: 6px; }
  .chip-count { display: none; }
  .search { flex: 0 0 42px; width: 42px; padding: 0; justify-content: center; border-color: transparent; background: none; color: var(--ink-2); }
  .search-text, kbd { display: none; }
  .me { display: inline-grid; }
  .icon-btn { width: 42px; height: 42px; }
  .pop { position: fixed; top: calc(var(--bar-h) + 6px); left: 8px; right: 8px; width: auto; max-height: calc(100dvh - 150px); overflow: auto; padding: 16px; }
}
</style>
