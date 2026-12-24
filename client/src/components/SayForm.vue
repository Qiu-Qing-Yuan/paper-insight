<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { usePapersStore } from '../stores/papers'
import { ask } from '../desk/api'

// 写留言。弹窗和留言板共用；发不出去时内容留在输入框里，不会丢
const emit = defineEmits<{ sent: [] }>()
const route = useRoute()
const store = usePapersStore()
const KINDS = ['建议', '问题', '想法']
const kind = ref('建议'), text = ref(''), name = ref(localStorage.getItem('pi_name') || ''), contact = ref(''), open = ref(true), trap = ref('')
const state = ref<'idle' | 'busy' | 'sent'>('idle'), error = ref('')

/** 正在看某篇论文时，留言会带上这篇论文 */
const about = computed(() => {
  if (!route.path.startsWith('/paper/')) return null
  const p = store.papers.find(p => p.id === route.params.id)
  return p ? { key: `${store.activeConference}-${store.activeYear}/${p.id}`, title: p.title } : null
})
const tied = ref(true)

async function send() {
  if (text.value.trim().length < 2) return
  state.value = 'busy'
  error.value = ''
  try {
    await ask('say', { kind: kind.value, text: text.value, name: name.value, contact: contact.value, open: open.value, site: trap.value, page: about.value ? '/paper' : route.path, paper: tied.value ? about.value?.key : undefined, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })
    if (name.value.trim()) localStorage.setItem('pi_name', name.value.trim())
    text.value = ''
    state.value = 'sent'
    emit('sent')
  } catch (e: any) {
    error.value = e.status === 404 || e.status === 503 ? '网站现在收不到留言，内容还在输入框里' : e.message
    state.value = 'idle'
  }
}
</script>

<template>
  <div v-if="state === 'sent'" class="sent" role="status">
    <strong>收到了，谢谢</strong>
    <p>{{ open ? '站长看过以后，可能会放到留言板上。' : '只有站长能看到。' }}</p>
    <button class="btn" @click="state = 'idle'">再写一条</button>
  </div>
  <form v-else @submit.prevent="send">
    <div class="seg" role="group" aria-label="类型"><button v-for="k in KINDS" :key="k" type="button" :aria-pressed="kind === k" @click="kind = k">{{ k }}</button></div>
    <label v-if="about" class="check"><input v-model="tied" type="checkbox"><span>关于这篇论文：<i lang="en">{{ about.title }}</i></span></label>
    <textarea v-model="text" class="field" rows="5" maxlength="2000" required placeholder="遇到了什么问题，或希望增加什么？" aria-label="留言内容"></textarea>
    <div class="who">
      <label>怎么称呼你<input v-model="name" class="field" maxlength="30" autocomplete="nickname" placeholder="可以不填"></label>
      <label>联系方式<input v-model="contact" class="field" maxlength="100" autocomplete="email" placeholder="可以不填，只有站长能看到"></label>
    </div>
    <label class="trap" aria-hidden="true">网站<input v-model="trap" tabindex="-1" autocomplete="off"></label>
    <label class="check"><input v-model="open" type="checkbox"><span>可以公开显示在留言板上</span></label>
    <footer><p class="error" role="alert">{{ error }}</p><button class="btn btn-solid" :disabled="state === 'busy' || text.trim().length < 2">{{ state === 'busy' ? '正在发送' : '发送' }}</button></footer>
  </form>
</template>

<style scoped>
form { display: grid; gap: 16px; justify-items: start; width: 100%; }
textarea.field { padding: 12px; resize: vertical; line-height: 1.65; font-size: 15.5px; }
.who { display: grid; grid-template-columns: 2fr 3fr; gap: 14px; width: 100%; }
.who label { display: grid; gap: 5px; font-size: 13.5px; font-weight: 550; color: var(--ink-2); }
.check { display: flex; align-items: baseline; gap: 9px; font-size: 14.5px; }
.check input { width: 16px; height: 16px; accent-color: var(--c); transform: translateY(2px); }
.check i { font-family: var(--serif); font-style: normal; font-size: 15.5px; }
.trap { position: absolute; left: -9999px; }
footer { display: flex; align-items: center; justify-content: space-between; gap: 16px; width: 100%; }
.error { font-size: 14px; font-weight: 550; color: var(--iclr-t); }
.sent { padding: 10px 0; }
.sent strong { font-family: var(--serif); font-size: 24px; }
.sent p { margin: 6px 0 18px; color: var(--ink-2); }
@media (max-width: 520px) { .who { grid-template-columns: minmax(0, 1fr); } }
</style>
