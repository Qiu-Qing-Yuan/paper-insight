// 「现场」和「访客」两页共用的访问记录
import { reactive, watch } from 'vue'
import { loadAtlas, loadTitles } from '../atlas/data'
import { ask } from './api'
import type { Visit } from './api'
import { fakeVisits } from './demo'
import { dayStart } from './stats'

export const RANGES: [number, string][] = [[1, '今天'], [7, '近 7 天'], [30, '近 30 天'], [90, '近 90 天']]
export const log = reactive({
  days: 1, demo: false, loading: false, error: '',
  /** 上一段同样长的时间也一并取来，用来比较涨跌 */
  list: [] as Visit[], before: [] as Visit[],
  from: 0, now: 0, total: 0, stamp: 0,
})
let turn = 0
export async function refresh() {
  const mine = ++turn, { days, demo } = log
  log.loading = true
  log.error = ''
  try {
    let all: Visit[], now = Date.now(), total: number
    if (demo) {
      const [a, t] = await Promise.all([loadAtlas(), loadTitles()])
      all = fakeVisits(a, t, days * 2, now)
      total = all.length
    } else {
      const r = await ask<{ now: number; total: number; visits: Visit[] }>(`visits?days=${days * 2}`)
      all = r.visits; now = r.now; total = r.total
    }
    if (mine !== turn) return
    const from = dayStart(now) - (days - 1) * 86400e3
    // 与上一段比较时，只比到同样的时刻，不拿半天去比一整天
    Object.assign(log, { list: all.filter(v => v.t >= from), before: all.filter(v => v.t < from && v.t >= from - days * 86400e3 && v.t < now - days * 86400e3), from, now, total, stamp: log.stamp + 1 })
  } catch (e: any) {
    if (mine === turn) log.error = e.message
  } finally { if (mine === turn) log.loading = false }
}
watch(() => [log.days, log.demo], refresh)
