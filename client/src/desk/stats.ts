// 从一次次访问里算出后台要看的数字。所有数字都由同一份访问记录算出，换时间范围不会对不上
import type { Visit } from './api'

export const PAGE_NAME: Record<string, string> = { '/': '首页', '/atlas': '论文星图', '/trends': '思潮之河', '/library': '馆藏', '/overview': '数据总览', '/papers': '论文列表', '/paper': '论文页', '/wordcloud': '词云分析', '/charts': '统计图表', '/tools': '作者检索', '/favorites': '收藏', '/history': '历史', '/user': '用户中心', '/board': '留言板' }

/** 与服务器相同：按北京时间划分日期 */
const SHIFT = 8 * 3600e3, DAY = 86400e3
export const bj = (t: number) => new Date(t + SHIFT)
export const dayStart = (t: number) => Math.floor((t + SHIFT) / DAY) * DAY - SHIFT
export const clock = (t: number) => bj(t).toISOString().slice(11, 16)
export const dateText = (t: number) => { const d = bj(t); return `${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日` }
export const lasting = (v: Visit) => Math.max(0, v.end - v.t)
export function span(ms: number) {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s} 秒` : s < 3600 ? `${Math.floor(s / 60)} 分${s % 60 ? ` ${s % 60} 秒` : '钟'}` : `${(s / 3600).toFixed(1)} 小时`
}
export function ago(t: number, now = Date.now()) {
  const m = Math.floor((now - t) / 60000)
  return m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : m < 43200 ? `${Math.floor(m / 1440)} 天前` : dateText(t)
}

export interface Count { name: string; n: number }
export function tally(items: Iterable<string | undefined>): Count[] {
  const m = new Map<string, number>()
  for (const k of items) if (k) m.set(k, (m.get(k) || 0) + 1)
  return [...m].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
}
export const people = (list: Visit[]) => new Set(list.map(v => v.u)).size
/** 一次访问里读过的论文，不重复 */
export const papersOf = (v: Visit) => [...new Set(v.trail.map(s => s.paper).filter((p): p is string => !!p))]
export const median = (list: number[]) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0 }

/** 按小时（一天）或按天（多天）数人次与人数 */
export function series(list: Visit[], from: number, now: number, days: number) {
  const step = days === 1 ? 3600e3 : DAY, n = days === 1 ? 24 : days
  const out = Array.from({ length: n }, (_, i) => ({ t: from + i * step, visits: 0, people: new Set<string>(), future: from + i * step > now }))
  for (const v of list) { const b = out[Math.floor((v.t - from) / step)]; if (b) { b.visits++; b.people.add(v.u) } }
  return out.map(b => ({ t: b.t, visits: b.visits, people: b.people.size, future: b.future }))
}
/** 星期 × 小时 */
export function rhythm(list: Visit[]) {
  const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0))
  for (const v of list) { const d = bj(v.t); grid[(d.getUTCDay() + 6) % 7][d.getUTCHours()]++ }
  return grid
}

/** 表格软件能直接打开的 CSV；以 = + - @ 开头的内容前面加引号，防止被当成公式 */
export function toCsv(list: Visit[]) {
  const cell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const rows = list.map(v => [bj(v.t).toISOString().slice(0, 19).replace('T', ' '), v.u, v.src, v.host, v.cc, v.area, v.dev, v.os, v.br, v.old ? '来过' : '第一次', Math.round(lasting(v) / 1000), v.trail.map(s => PAGE_NAME[s.p] || s.p).join(' → '), papersOf(v).join(' '), v.trail.map(s => s.q).filter(Boolean).join(' ')])
  return '\ufeff' + [['时间（北京）', '访客编号', '来源', '来路网站', '国家或地区', '省份', '设备', '系统', '浏览器', '新老', '停留秒数', '足迹', '读过的论文', '站内搜索'], ...rows].map(r => r.map(cell).join(',')).join('\r\n')
}
