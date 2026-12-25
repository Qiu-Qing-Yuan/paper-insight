import { reactive, ref, watch } from 'vue'
import type { Paper } from './types'
import { lacksText } from './api'
import { loadText } from './texts'
import rules from './glossary.json'

// 中文译文。来源依次是：随馆藏存好的译文文件、本站的翻译接口、浏览器自带的翻译（Chrome / Edge，在本机完成）。
// 译过的存进 IndexedDB，下次直接显示

export interface Zh { title: string; abstract: string; by: string | null }
type Need = 'consent' | 'none' // consent：浏览器要先下载语言包，得由用户点一下

/** 打开论文时自动译成中文 */
export const autoZh = ref(localStorage.getItem('acl_zh_auto') === '1')
watch(autoZh, on => localStorage.setItem('acl_zh_auto', on ? '1' : '0'))

const RULES = rules.map(r => ({ en: new RegExp(r.en, 'i'), not: r.not ? new RegExp(r.not, 'i') : null, zh: new RegExp(r.zh, 'g'), to: r.to }))
/** 术语修正，与 server/translate.js 同一张表 */
function polish(en: string, zh: string): string {
  let out = zh
  for (const r of RULES) if (r.en.test(en) && !r.not?.test(en)) out = out.replace(r.zh, r.to)
  return out.replace(/([\u4e00-\u9fff])(Transformer|Dropout)/g, '$1 $2').replace(/(Transformer|Dropout)([\u4e00-\u9fff])/g, '$1 $2').trim()
}

// ===== 本机缓存 =====
const db = new Promise<IDBDatabase | null>(ok => {
  try {
    const r = indexedDB.open('paper-insight', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('zh')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => ok(null)
  } catch { ok(null) }
})
const recall = async (key: string) => {
  const d = await db
  return d && new Promise<Zh | null>(ok => {
    const r = d.transaction('zh').objectStore('zh').get(key)
    r.onsuccess = () => ok(r.result || null)
    r.onerror = () => ok(null)
  })
}
const keep = async (key: string, zh: Zh) => { (await db)?.transaction('zh', 'readwrite').objectStore('zh').put({ ...zh }, key) }

// ===== 浏览器自带的翻译 =====
interface LocalTranslator { translate(text: string): Promise<string> }
interface TranslatorApi {
  availability(o: object): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>
  create(o: object): Promise<LocalTranslator>
}
const api = (self as unknown as { Translator?: TranslatorApi }).Translator
const PAIR = { sourceLanguage: 'en', targetLanguage: 'zh' }
let local: Promise<LocalTranslator> | null = null
/** 语言包下载进度，0 到 1；没有在下载时为 null */
export const packProgress = ref<number | null>(null)

// 有的浏览器有这个接口却一直不回应，所以每一步都限时；beat() 表示还有进展，重新计时
function within<T>(ms: number, why: string, run: (beat: () => void) => Promise<T>): Promise<T> {
  return new Promise((ok, no) => {
    let t: ReturnType<typeof setTimeout>
    const beat = () => { clearTimeout(t); t = setTimeout(() => no(new Error(why)), ms) }
    beat()
    run(beat).then(ok, no).finally(() => clearTimeout(t))
  })
}
const STUCK = '浏览器自带的翻译没有回应'

/** 没有回应就当作不能用 */
const localState = async () => (api ? within(4000, STUCK, () => api.availability(PAIR)).catch(() => 'unavailable' as const) : 'unavailable' as const)
function openLocal() {
  local ||= within(60000, STUCK, beat => api!.create({
    ...PAIR,
    monitor(m: EventTarget) { m.addEventListener('downloadprogress', e => { beat(); packProgress.value = (e as ProgressEvent).loaded }) },
  })).finally(() => { packProgress.value = null })
  local.catch(() => { local = null })
  return local
}
const ask = (t: LocalTranslator, text: string) => within(40000, STUCK, () => t.translate(text))
async function viaBrowser(p: Paper): Promise<Zh> {
  const t = await openLocal()
  const title = polish(p.title, await ask(t, p.title))
  const abstract = p.abstract_zh || (p.abstract_en ? polish(p.abstract_en, await ask(t, p.abstract_en)) : '')
  return { title, abstract, by: '浏览器自带的翻译' }
}

async function viaSite(key: string, id: string): Promise<Zh> {
  const r = await within(45000, '翻译服务很久没有回应', () => fetch(`/api/translate?${new URLSearchParams({ v: key, id })}`))
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : null
  if (!r.ok || !data) throw new Error(data?.error || '翻译服务暂时连不上')
  return data
}

// ===== 每篇论文的状态 =====
export interface ZhState { zh: Zh | null; busy: boolean; error: string; need: Need }
const states = reactive(new Map<string, ZhState>())
const volOf = (p: Paper) => `${p.source}-${p.year}`

export function zhOf(p: Paper): ZhState {
  const key = `${volOf(p)}/${p.id}`
  let s = states.get(key)
  if (!s) {
    states.set(key, { zh: p.title_zh || (p.abstract_zh && !p.abstract_en) ? { title: p.title_zh || '', abstract: p.abstract_zh || '', by: null } : null, busy: false, error: '', need: 'none' })
    s = states.get(key)!
    if (!s.zh) recall(key).then(zh => { if (zh && !s!.zh) s!.zh = zh })
  }
  return s
}
const whole = (p: Paper, zh: Zh | null) => !!zh?.title && (!!zh.abstract || !p.abstract_en)

/** 译一篇。byBrowser：用户同意下载语言包后，直接用浏览器自带的翻译 */
export async function translate(p: Paper, byBrowser = false): Promise<void> {
  const s = zhOf(p), key = `${volOf(p)}/${p.id}`
  if (s.busy || (!lacksText(p) && whole(p, s.zh))) return
  s.busy = true
  s.error = ''
  s.need = 'none'
  try {
    await loadText(p)
    if (s.zh && !s.zh.abstract && p.abstract_zh) s.zh = { ...s.zh, abstract: p.abstract_zh }
    if (whole(p, s.zh)) return
    const kept = await recall(key)
    if (whole(p, kept)) { s.zh = kept; return }
    let zh: Zh | null = null, why = '翻译服务暂时连不上'
    if (!byBrowser) zh = await viaSite(volOf(p), p.id).catch(e => { why = e.message; return null })
    if (!zh) {
      const state = await localState()
      if (state === 'unavailable') throw new Error(`${why}，这个浏览器也没有自带翻译`)
      if (state !== 'available' && !byBrowser) { s.need = 'consent'; throw new Error(why) }
      zh = await viaBrowser(p)
    }
    s.zh = zh
    keep(key, zh)
  } catch (e: any) {
    s.error = e?.message || '没有翻译成功'
  } finally {
    s.busy = false
  }
}

/** 列表里的中文题目：只用已有的译文和本机翻译，不逐条去请求接口 */
export async function translateTitles(list: Paper[]): Promise<void> {
  const wait: Paper[] = []
  for (const p of list) {
    const s = zhOf(p)
    if (!s.zh?.title && !(await recall(`${volOf(p)}/${p.id}`))) wait.push(p)
  }
  if (!wait.length || (await localState()) !== 'available') return
  const t = await openLocal()
  for (const p of wait) {
    const s = zhOf(p)
    if (s.zh?.title) continue
    const title = polish(p.title, await ask(t, p.title))
    s.zh = { title, abstract: s.zh?.abstract || '', by: '浏览器自带的翻译' }
  }
}

export const googleUrl = (p: Paper) => `https://translate.google.com/?${new URLSearchParams({ sl: 'en', tl: 'zh-CN', op: 'translate', text: `${p.title}\n\n${p.abstract_en || ''}` })}`
