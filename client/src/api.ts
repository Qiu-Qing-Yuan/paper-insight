import type { Paper, Conference } from './types'
import type { ScheduleDate } from './dates'
import { CONF_FULL, matchVenue, parseVolume } from './conf'
import { toEnglish, wordStart } from './terms'
import { site, siteReady } from './site'

export interface ScheduleEntry {
  conf: string
  fullName: string
  year: number
  color: string
  website: string
  dates: ScheduleDate[] // 官网尚未公布日期时为空
  location: string
}

export interface QueryParams {
  category?: string
  subcategory?: string
  venue?: string
  search?: string
  sort?: string
}

// ===== 日程数据（每次取最新，日期更新后立即可见；请求失败时退回上次的缓存） =====
const SCHEDULES_CACHE_KEY = 'acl_schedules_cache'

export async function fetchSchedules(): Promise<ScheduleEntry[]> {
  const [list] = await Promise.all([readSchedules(), siteReady()])
  // 站长在后台改过的，以改过的为准
  const out = list.map(s => { const f = site.schedules[`${s.conf}-${s.year}`]; return f ? { ...s, dates: f.dates, location: f.location, website: f.website || s.website } : s })
  for (const [key, f] of Object.entries(site.schedules)) {
    const v = parseVolume(key)
    if (v && !list.some(s => s.conf === v.conf && s.year === v.year)) out.push({ ...v, fullName: CONF_FULL[v.conf], color: '', dates: f.dates, location: f.location, website: f.website })
  }
  return out
}
/** 数据文件里原来的日程 */
export async function readSchedules(): Promise<ScheduleEntry[]> {
  try {
    const r = await fetch('/data/schedules.json')
    if (!r.ok) throw new Error(`日程数据请求失败（${r.status}）`)
    const { schedules } = await r.json()
    try {
      localStorage.setItem(SCHEDULES_CACHE_KEY, JSON.stringify({ data: schedules }))
    } catch { /* 存储已满或被禁用时不影响显示 */ }
    return schedules
  } catch (e) {
    let cached: ScheduleEntry[] | undefined
    try { cached = JSON.parse(localStorage.getItem(SCHEDULES_CACHE_KEY) || '{}').data } catch { /* 缓存损坏 */ }
    if (cached) return cached
    throw e
  }
}

let catalog: Promise<Conference[]> | null = null
export function fetchConferences(fresh = false): Promise<Conference[]> {
  if (fresh) catalog = null
  catalog ||= fetch('/data/conferences.json').then(r => {
    if (!r.ok) throw new Error(`会议目录请求失败（${r.status}）`)
    return r.json()
  })
  catalog.catch(() => { catalog = null })
  return catalog
}

/** 存好的译文：论文编号 → [标题, 摘要]。没有就是空的，不影响读论文 */
async function fetchZh(conf: string, year: number): Promise<Record<string, [string, string]>> {
  try {
    const list = await fetchConferences()
    if (!list.find(c => c.id === conf)?.entries.find(e => e.year === year)?.zh) return {}
    const r = await fetch(`/data/zh/${conf}-${year}.json`)
    return r.ok && (r.headers.get('content-type') || '').includes('json') ? await r.json() : {}
  } catch {
    return {}
  }
}

// ===== 一卷论文 =====
// 列表（题目、作者、方向）、摘要和词表分开下载，由 server/slim.js 从原始文件生成
interface Coded { of: string[]; at: number[] }
interface SlimList { part: number; id: string[]; title: string[]; title_zh?: string[]; authors: string[]; venue: Coded; kind: Coded; pdf_url?: string[]; page_url?: string[]; has: string }
export interface WordRows { of: string[]; rows: number[][] }
export type Words = Partial<Record<'en' | 'zh', WordRows>>

async function readData<T>(path: string, missing: string, priority: RequestPriority = 'high'): Promise<T> {
  const r = await fetch(`/data/${path}`, { priority })
  // 有的服务器对不存在的文件会返回 index.html，需要同时检查类型
  if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) throw new Error(missing)
  return r.json()
}

/** 一卷论文的列表，不带摘要 */
export async function fetchList(conf: string, year: number): Promise<Paper[]> {
  const l = await readData<SlimList>(`list/${conf}-${year}.json`, `没有找到 ${conf} ${year} 的数据文件`)
  const kinds = l.kind.of.map(k => k.split('\t'))
  return l.id.map((id, i) => {
    const [category, subcategory] = kinds[l.kind.at[i]], has = Number(l.has[i]), pdf = l.pdf_url?.[i] || ''
    const p: Paper = {
      id, title: l.title[i], authors: l.authors[i] ? l.authors[i].split('\n') : [], venue: l.venue.of[l.venue.at[i]],
      category, subcategory, source: conf, year, row: i, part: Math.floor(i / l.part), has,
      // OpenReview 导出的是站内相对路径，补全域名后才能打开
      pdf_url: pdf.startsWith('/') ? 'https://openreview.net' + pdf : pdf,
    }
    if (l.title_zh?.[i]) p.title_zh = l.title_zh[i]
    if (l.page_url?.[i]) p.page_url = l.page_url[i]
    if (!has) p.abstract_en = ''
    return p
  })
}

/** 每篇论文出现了哪些术语，词云用 */
export const fetchWords = (conf: string, year: number) => readData<Words>(`words/${conf}-${year}.json`, `没有找到 ${conf} ${year} 的词表`)

type Text = [id: string, en: string, zh: string]
const parts = new Map<string, Promise<Text[]>>()
/** 摘要还没取来 */
export const lacksText = (p: Paper) => p.part !== undefined && p.abstract_en === undefined
// 站长改过的中文摘要已经在 abstract_zh 里，不要盖掉
function fill(p: Paper, en: string, zh: string) { p.abstract_en = en; p.abstract_zh ||= zh }

/** 取一篇论文的摘要 */
export async function fetchText(p: Paper): Promise<void> {
  if (!lacksText(p)) return
  const key = `${p.source}-${p.year}`, path = `text/${key}/${p.part}.json`
  let job = parts.get(path)
  if (!job) {
    job = readData<Text[]>(path, '摘要没有读到')
    job.catch(() => parts.delete(path))
    parts.set(path, job)
  }
  const t = (await job).find(t => t[0] === p.id)
  if (t) return fill(p, t[1], t[2])
  // 网页开着的时候网站更新了，论文换了位置：改从整卷里找
  await fetchTexts([p], p.source!, p.year!)
}

/** 取整卷的摘要，全文搜索用。直接读原始文件，比一份份取省事 */
export async function fetchTexts(list: Paper[], conf: string, year: number): Promise<void> {
  const file = conf === 'ACL' && year === 2025 ? 'papers.json' : `external-${conf}-${year}.json`
  const [data, zh] = await Promise.all([readData<Paper[]>(file, '摘要没有读到', 'low'), fetchZh(conf, year)])
  const all = new Map(data.map(p => [p.id, p]))
  for (const p of list) if (lacksText(p)) { const t = all.get(p.id); fill(p, t?.abstract_en || '', t?.abstract_zh || zh[p.id]?.[1] || '') }
}

/** 重新加载一卷时，取过的摘要也作废 */
export function forgetTexts(key: string) { for (const k of parts.keys()) if (k.startsWith(`text/${key}/`)) parts.delete(k) }

// ===== 客户端筛选与排序 =====
export function filterPapers(data: Paper[], params: QueryParams): Paper[] {
  const { category, subcategory, venue, search, sort } = params
  const q = (search || '').trim().toLowerCase()
  // 用中文搜时，同时按英文写法找
  const en = toEnglish(q)?.map(g => wordStart(g))
  const inEnglish = (p: Paper) => !!en && en.every(re => re.test(p.title) || re.test(p.abstract_en || ''))

  const result = data.filter(p =>
    (!category || p.category === category) &&
    (!subcategory || p.subcategory === subcategory) &&
    (!venue || matchVenue(p.venue, venue)) &&
    (!q ||
      (p.title || '').toLowerCase().includes(q) ||
      (p.abstract_en || '').toLowerCase().includes(q) ||
      (p.title_zh || '').toLowerCase().includes(q) ||
      (p.abstract_zh || '').toLowerCase().includes(q) ||
      inEnglish(p) ||
      (p.authors || []).some(a => a.toLowerCase().includes(q)))
  )

  // filter 已返回新数组，排序不会打乱原始顺序
  if (sort === 'venue') result.sort((a, b) => (a.venue || '').localeCompare(b.venue || ''))
  else if (sort === 'id') result.sort((a, b) => (a.id || '').localeCompare(b.id || '', 'en', { numeric: true }))
  else if (sort === 'title') result.sort((a, b) => (a.title || '').localeCompare(b.title || ''))
  return result
}
