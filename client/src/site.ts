// 站长在后台改的内容：公告、推荐论文、论文修正、会议日程。拿不到时网站照常使用自带的数据
import { reactive } from 'vue'
import { isKeeper } from './desk/api'
import type { ScheduleDate } from './dates'
import type { Paper } from './types'

export interface Notice { id: string; text: string; link: string; until: string; on: boolean }
export interface Pick { key: string; title: string; note: string }
export interface Fix { title?: string; title_zh?: string; abstract_zh?: string; category?: string; subcategory?: string; hidden?: boolean; was?: string; t?: number }
export interface ScheduleFix { dates: ScheduleDate[]; location: string; website: string; t?: number }
export interface SiteContent { notice: Notice | null; picks: Pick[]; fixes: Record<string, Fix>; schedules: Record<string, ScheduleFix> }

export const site = reactive<SiteContent>({ notice: null, picks: [], fixes: {}, schedules: {} })

let job: Promise<void> | null = null
export function loadSite(fresh = false) {
  if (fresh) job = null
  return job ||= (async () => {
    try {
      // 站长自己要马上看到改动，绕开各级缓存
      const r = await fetch('/api/desk/site' + (fresh || isKeeper() ? `?t=${Date.now()}` : ''))
      if (r.ok && (r.headers.get('content-type') || '').includes('json')) Object.assign(site, await r.json())
    } catch { /* 没有后台 */ }
  })()
}
/** 内容最多等这么久，不让后台的快慢拖住读论文 */
export const siteReady = () => Promise.race([loadSite(), new Promise<void>(r => setTimeout(r, 1500))])

export const paperKeyOf = (p: Pick2) => `${p.source}-${p.year}/${p.id}`
type Pick2 = { source?: string; year?: number; id: string }

/** 把修正套到一卷论文上，隐藏的论文直接去掉 */
export function applyFixes(list: Paper[]): Paper[] {
  if (!Object.keys(site.fixes).length) return list
  return list.filter(p => {
    const f = site.fixes[paperKeyOf(p)]
    if (!f) return true
    for (const k of ['title', 'title_zh', 'abstract_zh', 'category', 'subcategory'] as const) if (f[k]) p[k] = f[k]!
    return !f.hidden
  })
}
