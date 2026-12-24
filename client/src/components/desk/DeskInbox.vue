<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { indexOfKey, loadAtlas, loadTitles } from '../../atlas/data'
import { ask, desk } from '../../desk/api'
import type { Message } from '../../desk/api'
import { countryName } from '../../desk/earth'
import { ago, clock, dateText, PAGE_NAME } from '../../desk/stats'
import AppIcon from '../AppIcon.vue'

const all = ref<Message[]>([])
const state = ref<'loading' | 'ready' | 'error'>('loading')
const error = ref('')
const BOXES = [['new', '未读'], ['all', '全部'], ['shown', '已公开'], ['gone', '已归档']] as const
const box = ref<'new' | 'all' | 'shown' | 'gone'>('all')
const open = ref('')
const inBox = (m: Message, b: string) => (b === 'gone' ? !!m.gone : !m.gone && (b === 'all' || (b === 'new' ? !m.read : !!m.shown)))
/** 刚读过的那条先留在「未读」里，不会一点开就从眼前消失 */
const list = computed(() => all.value.filter(m => inBox(m, box.value) || (m.id === open.value && !m.gone)))
const count = (b: string) => all.value.filter(m => inBox(m, b)).length
const now = computed(() => all.value.find(m => m.id === open.value))
watch(all, () => { desk.unread = count('new') }, { deep: true })

async function load() {
  state.value = 'loading'
  try {
    all.value = (await ask<{ messages: Message[] }>('inbox')).messages
    if (count('new')) box.value = 'new'
    state.value = 'ready'
  } catch (e: any) { error.value = e.message; state.value = 'error' }
}
const names = shallowRef<Record<string, string>>({})
onMounted(async () => {
  await load()
  if (!all.value.some(m => m.paper)) return
  try {
    const [a, t] = await Promise.all([loadAtlas(), loadTitles()])
    names.value = Object.fromEntries(all.value.filter(m => m.paper).map(m => { const i = indexOfKey(a, t, m.paper); return [m.paper, i < 0 ? m.paper : t.titles[i]] }))
  } catch { /* 查不到题目就显示编号 */ }
})

const busy = ref(false), sure = ref(false), reply = ref(''), note = ref('')
async function patch(m: Message, change: Partial<Message>, done = '') {
  busy.value = true
  note.value = ''
  try {
    Object.assign(m, { replied: undefined }, await ask<Message>('mark', { id: m.id, ...change }))
    note.value = done
  } catch (e: any) { note.value = e.message } finally { busy.value = false }
}
function show(m: Message) {
  open.value = m.id
  reply.value = m.reply || ''
  sure.value = false
  note.value = ''
  if (!m.read) patch(m, { read: true })
}
async function drop(m: Message) {
  if (!sure.value) { sure.value = true; return }
  busy.value = true
  try { await ask('drop', { id: m.id }); all.value = all.value.filter(x => x.id !== m.id); open.value = '' } catch (e: any) { note.value = e.message } finally { busy.value = false; sure.value = false }
}
const paperTo = (key: string) => ({ path: `/paper/${encodeURIComponent(key.slice(key.indexOf('/') + 1))}`, query: { v: key.slice(0, key.indexOf('/')) } })
const mail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)
</script>

<template>
  <div class="inbox" :class="{ reading: now }">
    <aside>
      <div class="boxes" role="group" aria-label="筛选留言"><button v-for="[id, label] in BOXES" :key="id" :aria-pressed="box === id" @click="box = id">{{ label }}<b class="num">{{ count(id) }}</b></button></div>
      <p v-if="state === 'loading'" class="hint" role="status">正在读取…</p>
      <p v-else-if="state === 'error'" class="hint">{{ error }}。<button class="link" @click="load">再试一次</button></p>
      <p v-else-if="!list.length" class="hint">{{ all.length ? '这里没有留言。' : '还没有人留言。访客可以从侧栏的「留言」写给你。' }}</p>
      <ul v-else>
        <li v-for="m in list" :key="m.id"><button :aria-current="open === m.id" :class="{ fresh: !m.read }" @click="show(m)">
          <span class="top"><b>{{ m.name || '匿名' }}</b><i>{{ m.kind }}</i><time>{{ ago(m.t) }}</time></span>
          <span class="cut">{{ m.text }}</span>
          <span v-if="m.shown || m.reply" class="tags"><template v-if="m.shown">已公开</template><template v-if="m.shown && m.reply">，</template><template v-if="m.reply">已回复</template></span>
        </button></li>
      </ul>
    </aside>

    <article v-if="now" :key="now.id">
      <button class="back" @click="open = ''"><AppIcon name="left" :size="17" />全部留言</button>
      <p class="text">{{ now.text }}</p>
      <dl>
        <div><dt>来自</dt><dd>{{ now.name || '匿名' }}，{{ countryName(now.cc) }}，用{{ now.dev }}</dd></div>
        <div><dt>时间</dt><dd class="num">{{ dateText(now.t) }} {{ clock(now.t) }}</dd></div>
        <div v-if="now.contact"><dt>联系方式</dt><dd><a v-if="mail(now.contact)" class="link" :href="`mailto:${now.contact}`">{{ now.contact }}</a><template v-else>{{ now.contact }}</template><small>只有你能看到</small></dd></div>
        <div v-if="now.paper || now.at"><dt>写在</dt><dd><router-link v-if="now.paper" class="link" lang="en" :to="paperTo(now.paper)">{{ names[now.paper] || now.paper }}</router-link><router-link v-else class="link" :to="now.at">{{ PAGE_NAME[now.at] }}</router-link></dd></div>
      </dl>

      <form @submit.prevent="patch(now, { reply }, reply.trim() ? '回复已保存' : '回复已删除')">
        <label for="reply">回复<span v-if="now.open">公开后会和留言一起显示在留言板上</span><span v-else>对方没有同意公开，回复只留给自己看<template v-if="now.contact">；要联系对方请用上面的联系方式</template></span></label>
        <textarea id="reply" v-model="reply" rows="4" maxlength="2000"></textarea>
        <div class="acts">
          <button class="btn btn-solid" :disabled="busy || reply.trim() === (now.reply || '')">保存回复</button>
          <button v-if="now.open" type="button" class="btn" :disabled="busy" @click="patch(now, { shown: !now.shown }, now.shown ? '已从留言板撤下' : '已放到留言板上')">{{ now.shown ? '从留言板撤下' : '放到留言板' }}</button>
          <button type="button" class="btn" :disabled="busy" @click="patch(now, { gone: !now.gone }, now.gone ? '已移回' : '已归档')">{{ now.gone ? '移出归档' : '归档' }}</button>
          <button type="button" class="btn del" :disabled="busy" @click="drop(now)" @blur="sure = false">{{ sure ? '确认删除，不能恢复' : '删除' }}</button>
          <span role="status">{{ note }}</span>
        </div>
      </form>
    </article>
    <div v-else class="none"><p v-if="list.length">选一条留言来读。</p></div>
  </div>
</template>

<style scoped>
.inbox { display: grid; grid-template-columns: minmax(300px, 400px) minmax(0, 1fr); min-height: calc(100dvh - 60px); }
aside { border-right: 1px solid var(--edge); }
.boxes { position: sticky; top: 60px; z-index: 2; display: flex; gap: 4px; padding: 14px 20px; background: #060a0b; border-bottom: 1px solid var(--edge); }
.boxes button { display: inline-flex; align-items: baseline; gap: 6px; min-height: 34px; padding: 5px 10px; border-radius: var(--r); font-size: 14.5px; color: var(--ink-2); white-space: nowrap; }
.boxes button:hover { color: #fff; }
.boxes button[aria-pressed='true'] { background: #f2f5f3; color: #0b1011; font-weight: 620; }
.boxes b { font-size: 13px; font-weight: 550; opacity: .75; }
.hint { padding: 26px 28px; color: var(--ink-2); }
li button { display: grid; gap: 4px; width: 100%; padding: 15px 28px; border-bottom: 1px solid var(--edge); transition: background .15s; }
li button:hover { background: rgb(255 255 255 / .035); }
li button[aria-current='true'] { background: rgb(255 255 255 / .075); }
.top { display: flex; align-items: baseline; gap: 10px; font-size: 14px; color: var(--ink-3); }
.top b { color: var(--ink-2); font-weight: 600; }
.top i { font-style: normal; }
.top time { margin-left: auto; font-size: 13px; }
.cut { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-family: var(--serif); font-size: 16px; line-height: 1.5; color: var(--ink-2); overflow-wrap: anywhere; }
.fresh .cut, .fresh .top b { color: #fff; font-weight: 680; }
.fresh .top b::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 8px; border-radius: 50%; background: #ff8a3d; }
.tags { font-size: 13px; color: var(--ink-3); }

article { padding: clamp(28px, 5vh, 60px) clamp(24px, 5vw, 80px) 60px; max-width: 900px; animation: in .35s var(--ease); }
@keyframes in { from { opacity: 0; transform: translateY(8px); } }
.back { display: none; }
.text { font-family: var(--serif); font-size: clamp(21px, 2vw, 28px); font-weight: 560; line-height: 1.62; white-space: pre-wrap; overflow-wrap: anywhere; }
dl { display: grid; gap: 7px; margin: 30px 0; padding: 18px 0; border-block: 1px solid var(--edge); font-size: 14.5px; }
dl div { display: grid; grid-template-columns: 5.5em minmax(0, 1fr); }
dt { color: var(--ink-3); }
dd small { margin-left: 10px; font-size: 13px; color: var(--ink-3); }
.link { color: #fff; text-decoration-color: rgb(255 255 255 / .4); }
label { display: block; font-size: 15px; font-weight: 620; }
label span { margin-left: 12px; font-size: 13.5px; font-weight: 450; color: var(--ink-3); }
textarea { width: 100%; margin-top: 10px; padding: 14px; border: 1px solid var(--line-2); border-radius: var(--r); background: rgb(255 255 255 / .03); font-size: 16px; line-height: 1.65; resize: vertical; outline: none; }
textarea:focus { border-color: #fff; }
.acts { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 14px; }
.acts span { font-size: 14px; color: #ffd9a3; }
.del { color: #ff9d86; }
.none { display: grid; place-items: center; color: var(--ink-3); }
@media (max-width: 860px) {
  .inbox { grid-template-columns: minmax(0, 1fr); min-height: 0; }
  .none, .reading aside { display: none; }
  aside { border: 0; }
  .boxes { top: 96px; padding: 10px 12px; }
  .boxes button { padding: 5px 9px; }
  li button { padding: 14px 18px; }
  article { padding: 14px 18px 60px; }
  .back { display: inline-flex; align-items: center; gap: 6px; min-height: 42px; margin-bottom: 14px; color: var(--ink-2); }
  label span { display: block; margin: 2px 0 0; }
}
</style>
