<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { ui } from '../ui'
import AppIcon from './AppIcon.vue'

const TYPES = [['suggestion', '建议'], ['bug', '问题反馈'], ['other', '其他']] as const

const type = ref('suggestion')
const text = ref('')
const saved = ref(false)
const dialog = ref<HTMLDialogElement | null>(null)

// 原生 dialog 自带焦点管理、Esc 关闭与背景隔离
watch(() => ui.feedback, async open => {
  if (open) {
    type.value = 'suggestion'
    text.value = ''
    saved.value = false
    await nextTick()
    dialog.value?.showModal()
  } else {
    dialog.value?.close()
  }
})

function submit() {
  if (!text.value.trim()) return
  const all = JSON.parse(localStorage.getItem('acl_feedbacks') || '[]')
  all.push({ type: type.value, text: text.value, time: new Date().toISOString() })
  localStorage.setItem('acl_feedbacks', JSON.stringify(all))
  saved.value = true
  text.value = ''
}
</script>

<template>
  <dialog ref="dialog" class="fb" aria-labelledby="fb-title" @close="ui.feedback = false" @click.self="ui.feedback = false">
    <form class="inner" @submit.prevent="submit">
      <header>
        <h2 id="fb-title">反馈与建议</h2>
        <button type="button" class="icon-btn" aria-label="关闭" @click="ui.feedback = false"><AppIcon name="close" /></button>
      </header>
      <div class="seg" role="group" aria-label="反馈类型">
        <button v-for="[v, l] in TYPES" :key="v" type="button" :aria-pressed="type === v" @click="type = v">{{ l }}</button>
      </div>
      <textarea v-model="text" class="field" rows="5" placeholder="遇到了什么问题，或希望增加什么？" aria-label="反馈内容" @input="saved = false"></textarea>
      <footer>
        <p role="status">{{ saved ? '已保存在本机浏览器。' : '反馈目前只保存在本机浏览器。' }}</p>
        <button class="btn btn-solid" :disabled="!text.trim()">保存反馈</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.fb { margin: auto; width: min(520px, calc(100vw - 32px)); padding: 0; border: 1px solid var(--line); border-top: 6px solid var(--c); border-radius: var(--r-lg); background: var(--raised); color: var(--ink); box-shadow: var(--shadow); }
.fb::backdrop { background: var(--scrim); }
.inner { padding: 20px 24px 24px; display: grid; gap: 16px; justify-items: start; }
header, footer { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
h2 { font-size: 22px; }
textarea.field { padding: 12px; resize: vertical; line-height: 1.6; }
footer p { font-size: 13.5px; color: var(--ink-3); }
</style>
