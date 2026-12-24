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

/** 读取一卷论文。ACL 2025 是内置的 papers.json，其余为 external-*.json */
export async function fetchVolume(conf: string, year: number): Promise<Paper[]> {
  const file = conf === 'ACL' && year === 2025 ? 'papers.json' : `external-${conf}-${year}.json`
  const [r, zh] = await Promise.all([fetch(`/data/${file}`), fetchZh(conf, year)])
  // 开发服务器对不存在的文件会返回 index.html，需要同时检查类型
  if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) {
    throw new Error(`没有找到 ${conf} ${year} 的数据文件`)
  }
  const data: Paper[] = await r.json()
  for (const p of data) {
    p.source = p.source || conf
    p.year = p.year || year
    if (zh[p.id]) {
      p.title_zh = zh[p.id][0]
      p.abstract_zh = p.abstract_zh || zh[p.id][1]
    }
    // OpenReview 导出的是站内相对路径，补全域名后才能打开
    if (p.pdf_url?.startsWith('/')) p.pdf_url = 'https://openreview.net' + p.pdf_url
  }
  return data
}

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
