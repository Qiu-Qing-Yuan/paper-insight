<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ui } from '../ui'
import AppIcon from './AppIcon.vue'
import SayForm from './SayForm.vue'

const dialog = ref<HTMLDialogElement | null>(null)
const route = useRoute()

// 原生 dialog 自带焦点管理、Esc 关闭与背景隔离
watch(() => ui.feedback, async open => {
  if (open) {
    await nextTick()
    dialog.value?.showModal()
  } else {
    dialog.value?.close()
  }
})
watch(() => route.path, () => { ui.feedback = false })
</script>

<template>
  <dialog ref="dialog" class="fb" aria-labelledby="fb-title" @close="ui.feedback = false" @click.self="ui.feedback = false">
    <div class="inner">
      <header>
        <h2 id="fb-title">给站长留言</h2>
        <router-link to="/board">看留言板</router-link>
        <button type="button" class="icon-btn" aria-label="关闭" @click="ui.feedback = false"><AppIcon name="close" /></button>
      </header>
      <SayForm v-if="ui.feedback" />
    </div>
  </dialog>
</template>

<style scoped>
.fb { margin: auto; width: min(560px, calc(100vw - 32px)); padding: 0; border: 1px solid var(--line); border-top: 6px solid var(--c); border-radius: var(--r-lg); background: var(--raised); color: var(--ink); box-shadow: var(--shadow); }
.fb::backdrop { background: var(--scrim); }
.inner { padding: 20px 24px 24px; display: grid; gap: 16px; }
header { display: flex; align-items: center; gap: 16px; }
header a { margin-left: auto; font-size: 14px; color: var(--ink-2); text-decoration: underline; text-underline-offset: 4px; }
h2 { font-size: 22px; }
</style>
