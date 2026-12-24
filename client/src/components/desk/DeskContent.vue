<script setup lang="ts">
import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePapersStore } from '../../stores/papers'
import { fetchVolume, readSchedules } from '../../api'
import type { ScheduleEntry } from '../../api'
import { categorizeDetailed } from '../../utils'
import { CONF_ORDER, fmt } from '../../conf'
import { ask } from '../../desk/api'
import { ago } from '../../desk/stats'
import { loadSite } from '../../site'
import type { Fix, Pick, SiteContent } from '../../site'
import type { Paper } from '../../types'
import AppIcon from '../AppIcon.vue'
import PaperFinder from './PaperFinder.vue'

const route = useRoute()
const router = useRouter()
const store = usePapersStore()
const saved = ref<SiteContent | null>(null)
const error = ref('')
const said = reactive<Record<string, string>>({})
const busy = ref('')

/** 只提交改动的那一部分；成功后让本页面里的网站内容也跟着更新 */
async function save(part: string, body: object, done = '已保存，网站上马上生效') {
  busy.value = part
  said[part] = ''
  try {
    saved.value = await ask<SiteContent>('content', body)
    await loadSite(true)
    said[part] = done
    return true
  } catch (e: any) { said[part] = e.message; return false } finally { busy.value = '' }
}

// ===== 公告 =====
const notice = reactive({ text: '', link: '', until: '', on: true })
const fillNotice = () => { const n = saved.value?.notice; Object.assign(notice, n ? { text: n.text, link: n.link, until: n.until, on: n.on } : { text: '', link: '', until: '', on: true }) }

// ===== 推荐 =====
const picks = ref<Pick[]>([])
const picksDirty = computed(() => JSON.stringify(picks.value) !== JSON.stringify(saved.value?.picks || []))
const add = (p: { key: string; title: string }) => { if (!picks.value.some(x => x.key === p.key)) picks.value.push({ ...p, note: '' }) }
const shift = (i: number, d: number) => { const [p] = picks.value.splice(i, 1); picks.value.splice(i + d, 0, p) }

// ===== 论文修正 =====
const editing = shallowRef<{ key: string; raw: Paper; cats: string[]; subs: string[] } | null>(null)
const form = reactive<Required<Omit<Fix, 'was' | 't'>>>({ title: '', title_zh: '', abstract_zh: '', category: '', subcategory: '', hidden: false })
const opening = ref(false)
async function edit(key: string) {
  const m = /^(\w+)-(\d{4})\/(.+)$/.exec(key)
  if (!m) return
  opening.value = true
  said.fix = ''
  try {
    const list = await fetchVolume(m[1], Number(m[2])), raw = list.find(p => p.id === m[3])
    if (!raw) throw new Error('没有找到这篇论文，它所在的那一卷可能已经移除')
    for (const p of list) if (!p.category || p === raw) { const c = categorizeDetailed(p.title, p.abstract_en || ''); p.category = c.category; p.subcategory = c.subcategory }
    const uniq = (k: 'category' | 'subcategory') => [...new Set(list.map(p => p[k] || ''))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh'))
    editing.value = { key, raw, cats: uniq('category'), subs: uniq('subcategory') }
    const f = saved.value?.fixes[key] || {}
    Object.assign(form, { title: f.title || raw.title, title_zh: f.title_zh || raw.title_zh || '', abstract_zh: f.abstract_zh || raw.abstract_zh || '', category: f.category || raw.category, subcategory: f.subcategory || raw.subcategory, hidden: !!f.hidden })
  } catch (e: any) { said.fix = e.message } finally { opening.value = false }
}
async function saveFix(undo = false) {
  const { key, raw } = editing.value!, fix: Record<string, unknown> = { key, was: raw.title }
  if (!undo) {
    for (const k of ['title', 'title_zh', 'abstract_zh', 'category', 'subcategory'] as const) if (form[k].trim() && form[k].trim() !== (raw[k] || '')) fix[k] = form[k]
    if (form.hidden) fix.hidden = true
  }
  if (await save('fix', { fix }, undo ? '已恢复原样' : '已保存。星图里的题目刷新网页后更新')) {
    const [conf, year] = key.slice(0, key.indexOf('/')).split('-')
    store.forget(conf, Number(year))
    if (undo) await edit(key).then(() => { said.fix = '已恢复原样' })
  }
}
const fixes = computed(() => Object.entries(saved.value?.fixes || {}).sort((a, b) => (b[1].t || 0) - (a[1].t || 0)))
const changed = (f: Fix) => [f.hidden && '已隐藏', f.title && '英文题目', f.title_zh && '中文题目', f.abstract_zh && '中文摘要', (f.category || f.subcategory) && '分类'].filter(Boolean).join('、')

// ===== 会议日程 =====
const base = ref<ScheduleEntry[]>([])
const which = ref('')
const plan = reactive<{ dates: { label: string; date: string; aoe: boolean }[]; location: string; website: string }>({ dates: [], location: '', website: '' })
const fresh = reactive({ conf: 'NeurIPS', year: new Date().getFullYear() + 1 })
const keys = computed(() => [...new Set([...base.value.map(s => `${s.conf}-${s.year}`), ...Object.keys(saved.value?.schedules || {}), ...(which.value ? [which.value] : [])])].sort((a, b) => Number(b.slice(-4)) - Number(a.slice(-4)) || CONF_ORDER.indexOf(a.slice(0, -5) as any) - CONF_ORDER.indexOf(b.slice(0, -5) as any)))
const byYear = computed(() => { const m = new Map<string, string[]>(); for (const k of keys.value) m.set(k.slice(-4), [...(m.get(k.slice(-4)) || []), k]); return [...m] })
function openPlan(key: string) {
  which.value = key
  said.plan = ''
  const b = base.value.find(s => `${s.conf}-${s.year}` === key), f = saved.value?.schedules[key]
  const s = f || b
  Object.assign(plan, { dates: (s?.dates || []).map(d => ({ label: d.label, date: d.date, aoe: !!d.aoe })), location: s?.location || '', website: s?.website || '' })
}
async function savePlan(undo = false) {
  const key = which.value
  if (await save('plan', { schedule: { key, entry: undo ? null : { ...plan } } }, undo ? '已恢复成数据文件里的日程' : undefined)) { const s = said.plan; openPlan(key); said.plan = s }
}

async function load() {
  error.value = ''
  try {
    const [c, s] = await Promise.all([ask<SiteContent>('content'), readSchedules().catch(() => [])])
    saved.value = c
    base.value = s
    fillNotice()
    picks.value = c.picks.map(p => ({ ...p }))
    if (typeof route.query.paper === 'string') { edit(route.query.paper); setTimeout(() => document.getElementById('fix')?.scrollIntoView(), 60) }
  } catch (e: any) { error.value = e.message }
}
onMounted(load)
watch(() => editing.value?.key, k => { if (route.query.tab === 'content') router.replace({ query: { tab: 'content', ...(k ? { paper: k } : {}) } }) })
const total = computed(() => store.shelf.flatMap(g => g.entries).length)
</script>

<template>
  <div class="content">
    <nav aria-label="内容分区"><a v-for="[id, name] in [['notice', '公告'], ['picks', '推荐论文'], ['fix', '论文修正'], ['plan', '会议日程'], ['shelf', '馆藏']]" :key="id" :href="`#${id}`" @click.prevent="(e: Event) => (e.currentTarget as HTMLElement).ownerDocument.getElementById(id)?.scrollIntoView()">{{ name }}</a></nav>
    <p v-if="error" class="fail">{{ error }}。<button class="link" @click="load">再试一次</button></p>
    <main v-else-if="saved">
      <section id="notice">
        <h2>公告</h2>
        <p class="hint">显示在每一页的最上面，访客可以关掉。</p>
        <form @submit.prevent="save('notice', { notice })">
          <label class="wide">内容<textarea v-model="notice.text" rows="2" maxlength="200" placeholder="例如：NeurIPS 2026 已经上架"></textarea></label>
          <label>点开后去哪里<input v-model="notice.link" class="field" placeholder="#/papers?v=NeurIPS-2026 或 https://…"></label>
          <label>显示到哪一天<input v-model="notice.until" class="field" type="date"></label>
          <label class="check wide"><input v-model="notice.on" type="checkbox">现在显示</label>
          <div v-if="notice.text.trim()" class="wide look"><p>{{ notice.text }}<span v-if="notice.link">看看</span></p></div>
          <div class="acts wide"><button class="btn btn-solid" :disabled="busy === 'notice'">保存公告</button><button v-if="saved.notice" type="button" class="btn" @click="save('notice', { notice: null }, '公告已撤下').then(fillNotice)">撤下</button><span role="status">{{ said.notice }}</span></div>
        </form>
      </section>

      <section id="picks">
        <h2>推荐论文</h2>
        <p class="hint">显示在首页日程的上方，可以给每篇写一句推荐的话。</p>
        <PaperFinder label="用题目里的词找一篇论文加进来" @pick="add" />
        <ol v-if="picks.length" class="picks">
          <li v-for="(p, i) in picks" :key="p.key">
            <b class="num">{{ i + 1 }}</b>
            <div><strong lang="en">{{ p.title }}</strong><small>{{ p.key.slice(0, p.key.indexOf('/')).replace('-', ' ') }}</small><input v-model="p.note" class="field" maxlength="200" placeholder="推荐的话，可以不写" :aria-label="`${p.title} 的推荐语`"></div>
            <span class="ops"><button class="icon-btn" :disabled="!i" aria-label="上移" @click="shift(i, -1)"><AppIcon name="down" :size="17" class="flip" /></button><button class="icon-btn" :disabled="i === picks.length - 1" aria-label="下移" @click="shift(i, 1)"><AppIcon name="down" :size="17" /></button><button class="icon-btn" aria-label="移除" @click="picks.splice(i, 1)"><AppIcon name="close" :size="17" /></button></span>
          </li>
        </ol>
        <p v-else class="hint blank">还没有推荐论文，首页不会出现这一栏。</p>
        <div class="acts"><button class="btn btn-solid" :disabled="!picksDirty || busy === 'picks'" @click="save('picks', { picks }).then(ok => { if (ok) picks = saved!.picks.map(p => ({ ...p })) })">保存推荐</button><span role="status">{{ picksDirty ? '有改动还没保存' : said.picks }}</span></div>
      </section>

      <section id="fix">
        <h2>论文修正</h2>
        <p class="hint">改题目、译文和分类，或者把一篇论文藏起来。原始数据文件不动，随时可以恢复。</p>
        <PaperFinder label="用题目里的词，或论文编号，找到要改的论文" @pick="p => edit(p.key)" />
        <p v-if="opening" class="hint" role="status">正在打开…</p>
        <form v-if="editing" class="sheet" @submit.prevent="saveFix()">
          <label class="wide">英文题目<input v-model="form.title" class="field" lang="en" maxlength="400" required></label>
          <label class="wide">中文题目<input v-model="form.title_zh" class="field" maxlength="400"></label>
          <label class="wide">中文摘要<textarea v-model="form.abstract_zh" rows="7" maxlength="6000"></textarea></label>
          <details v-if="editing.raw.abstract_en" class="wide"><summary>对照英文摘要</summary><p lang="en">{{ editing.raw.abstract_en }}</p></details>
          <label>研究方向<select v-model="form.category" class="select"><option v-for="c in editing.cats" :key="c">{{ c }}</option></select></label>
          <label>细分方向<select v-model="form.subcategory" class="select"><option v-for="c in editing.subs" :key="c">{{ c }}</option></select></label>
          <label class="check wide"><input v-model="form.hidden" type="checkbox">在网站上隐藏这篇论文</label>
          <div class="acts wide"><button class="btn btn-solid" :disabled="busy === 'fix'">保存修正</button><button v-if="saved.fixes[editing.key]" type="button" class="btn" @click="saveFix(true)">恢复原样</button><button type="button" class="btn" @click="editing = null; said.fix = ''">关闭</button><span role="status">{{ said.fix }}</span></div>
        </form>
        <p v-else-if="said.fix" class="hint" role="alert">{{ said.fix }}</p>
        <ul v-if="fixes.length" class="done">
          <li v-for="[key, f] in fixes" :key="key"><button @click="edit(key)"><span lang="en">{{ f.title || f.was || key }}</span><small>{{ changed(f) }}，{{ ago(f.t || 0) }}</small></button></li>
        </ul>
      </section>

      <section id="plan">
        <h2>会议日程</h2>
        <p class="hint">改过的以这里为准，首页的倒计时跟着变。截稿日期按 AoE 算的请打勾。</p>
        <div v-for="[year, list] in byYear" :key="year" class="year"><b class="num">{{ year }}</b><button v-for="k in list" :key="k" :aria-pressed="which === k" @click="openPlan(k)">{{ k.slice(0, -5) }}<i v-if="saved.schedules[k]" title="改过"></i></button></div>
        <form class="new" @submit.prevent="openPlan(`${fresh.conf}-${fresh.year}`)"><select v-model="fresh.conf" class="select" aria-label="会议"><option v-for="c in CONF_ORDER" :key="c">{{ c }}</option></select><input v-model.number="fresh.year" class="field" type="number" min="2023" max="2040" aria-label="年份"><button class="btn">加一届</button></form>
        <form v-if="which" class="sheet" @submit.prevent="savePlan()">
          <h3 class="wide">{{ which.replace('-', ' ') }}</h3>
          <div v-for="(d, i) in plan.dates" :key="i" class="node wide"><input v-model="d.label" class="field" maxlength="30" required placeholder="节点名称" :aria-label="`第 ${i + 1} 个节点的名称`"><input v-model="d.date" class="field" type="date" required :aria-label="`${d.label || '节点'}的日期`"><label class="check"><input v-model="d.aoe" type="checkbox">AoE</label><button type="button" class="icon-btn" :aria-label="`删除${d.label}`" @click="plan.dates.splice(i, 1)"><AppIcon name="close" :size="17" /></button></div>
          <button type="button" class="btn wide more" @click="plan.dates.push({ label: '', date: '', aoe: false })"><AppIcon name="plus" :size="16" />加一个节点</button>
          <label>地点<input v-model="plan.location" class="field" maxlength="80"></label>
          <label>官网<input v-model="plan.website" class="field" type="url" maxlength="300"></label>
          <div class="acts wide"><button class="btn btn-solid" :disabled="busy === 'plan'">保存日程</button><button v-if="saved.schedules[which]" type="button" class="btn" @click="savePlan(true)">恢复原样</button><span role="status">{{ said.plan }}</span></div>
        </form>
      </section>

      <section id="shelf">
        <h2>馆藏</h2>
        <p class="hint">现在有 {{ total }} 卷，{{ fmt(store.shelfTotal) }} 篇论文。导入新会议录、设置容量和整卷翻译在馆藏页。</p>
        <router-link to="/library" class="btn"><AppIcon name="shelf" :size="17" />打开馆藏</router-link>
      </section>
    </main>
    <p v-else class="fail" role="status">正在读取…</p>
  </div>
</template>

<style scoped>
.content { display: grid; grid-template-columns: 150px minmax(0, 780px); gap: 0 60px; max-width: 1100px; margin: 0 auto; padding: 38px 28px 120px; }
nav { position: sticky; top: 98px; align-self: start; display: grid; gap: 2px; }
nav a { padding: 7px 0; font-size: 15px; color: var(--ink-2); }
nav a:hover { color: #fff; }
main { min-width: 0; }
section { scroll-margin-top: 90px; }
section + section { margin-top: 72px; padding-top: 34px; border-top: 1px solid var(--edge); }
h2 { font-size: 29px; }
h3 { font-size: 20px; }
.hint { margin: 6px 0 18px; font-size: 14.5px; color: var(--ink-2); }
.blank { color: var(--ink-3); margin-top: 16px; }
.fail { grid-column: 1 / -1; color: var(--ink-2); }
form:not(.new) { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px 22px; }
.wide { grid-column: 1 / -1; }
label { display: grid; gap: 6px; align-content: start; font-size: 14px; font-weight: 550; color: var(--ink-2); }
.field, .select, textarea { background-color: rgb(255 255 255 / .04); font-size: 15.5px; font-weight: 450; color: var(--ink); min-height: 44px; }
textarea { width: 100%; padding: 11px 12px; border: 1px solid var(--line-2); border-radius: var(--r); line-height: 1.65; resize: vertical; outline: none; }
.field:focus, .select:focus, textarea:focus { border-color: #fff; box-shadow: none; }
.check { display: flex; align-items: center; gap: 10px; font-size: 15px; color: var(--ink); min-height: 32px; }
input[type='checkbox'] { width: 18px; height: 18px; accent-color: #f2f5f3; }
input[type='date'] { color-scheme: dark; }
.acts { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.acts span { font-size: 14px; color: #ffd9a3; }
.look p { padding: 9px 14px; background: var(--c); color: #fff; border-radius: var(--r); font-size: 14.5px; font-weight: 550; }
.look span { margin-left: 12px; text-decoration: underline; text-underline-offset: 3px; }

.picks { margin: 18px 0; }
.picks li { display: grid; grid-template-columns: 26px minmax(0, 1fr) auto; gap: 12px; padding: 16px 0; border-bottom: 1px solid var(--edge); }
.picks li > b { font-size: 20px; line-height: 1.3; }
.picks strong { font-family: var(--serif); font-size: 17.5px; line-height: 1.35; }
.picks small { display: block; margin: 2px 0 9px; font-size: 13px; color: var(--ink-3); }
.ops { display: flex; }
.ops :disabled { opacity: .25; }
.flip { transform: rotate(180deg); }

.sheet { margin-top: 22px; padding: 22px; background: rgb(255 255 255 / .035); border-radius: var(--r-lg); }
details { font-size: 15px; color: var(--ink-2); }
summary { cursor: pointer; font-size: 14px; font-weight: 550; }
details p { margin-top: 8px; font-family: var(--serif); font-size: 16px; line-height: 1.65; }
.done { margin-top: 20px; }
.done button { display: flex; justify-content: space-between; align-items: baseline; gap: 20px; width: 100%; padding: 11px 0; border-bottom: 1px solid var(--edge); }
.done span { font-family: var(--serif); font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.done button:hover span { text-decoration: underline; text-underline-offset: 4px; }
.done small { font-size: 13px; color: var(--ink-3); white-space: nowrap; }

.year { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 0; }
.year b { width: 60px; font-size: 17px; }
.year button { position: relative; min-height: 38px; padding: 0 15px; border: 1px solid var(--line-2); border-radius: var(--r); font-size: 14.5px; }
.year button:hover { border-color: #fff; }
.year button[aria-pressed='true'] { background: #f2f5f3; color: #0b1011; font-weight: 620; }
.year i { position: absolute; right: -4px; top: -4px; width: 9px; height: 9px; border-radius: 50%; background: #ffb454; }
.new { display: flex; gap: 8px; margin: 12px 0 0 66px; }
.new .select { width: 130px; }
.new .field { width: 100px; }
.new > * { min-height: 40px; }
.node { display: grid; grid-template-columns: minmax(0, 1fr) 170px auto 38px; gap: 12px; align-items: center; }
.more { justify-self: start; }
@media (max-width: 860px) {
  .content { grid-template-columns: minmax(0, 1fr); padding: 12px 16px 90px; }
  nav { position: static; display: flex; gap: 18px; overflow-x: auto; margin-bottom: 22px; }
  nav a { white-space: nowrap; }
  form:not(.new) { grid-template-columns: minmax(0, 1fr); }
  .sheet { margin-inline: -16px; border-radius: 0; padding: 20px 16px; }
  .new { margin-left: 0; }
  .node { grid-template-columns: minmax(0, 1fr) 38px; }
  .node .field[type='date'] { grid-row: 2; }
  .node .check { grid-row: 2; }
  .picks li { grid-template-columns: 22px minmax(0, 1fr); }
  .ops { grid-column: 2; }
  .done button { display: grid; gap: 2px; }
}
</style>
