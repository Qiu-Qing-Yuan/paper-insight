// 日程里的日期只有年月日。截稿类日期带 aoe 标记，以 AoE（UTC−12）当天结束为准；
// 其余按本地时区解析，避免 new Date('2026-01-05') 的 UTC 偏移，到当天结束才算过期。
const DAY = 86400000

export interface ScheduleDate { label: string; date: string; aoe?: boolean }

export function dayStart(s: string): number {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** 节点过期的时刻 */
export function dateEnd({ date, aoe }: ScheduleDate): number {
  const [y, m, d] = date.split('-').map(Number)
  return (aoe ? Date.UTC(y, m - 1, d + 1, 12) : new Date(y, m - 1, d + 1).getTime()) - 1
}

export function monthDay(s: string): string {
  const [, m, d] = s.split('-').map(Number)
  return `${m}月${d}日`
}

/** AoE 截止时刻对应的本地时间，如「1月5日 19:59」 */
export function localEnd(d: ScheduleDate): string {
  const t = new Date(dateEnd(d))
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${t.getMonth() + 1}月${t.getDate()}日 ${pad(t.getHours())}:${pad(t.getMinutes())}`
}

/** 剩余整天数，与倒计时的天数一致；0 表示不足一天 */
export function daysLeft(d: ScheduleDate, now: number): number {
  return Math.floor(Math.max(0, dateEnd(d) - now) / DAY)
}

export function countdown(d: ScheduleDate, now: number) {
  const diff = Math.max(0, dateEnd(d) - now)
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return {
    days: daysLeft(d, now),
    clock: `${pad((diff % DAY) / 3600000)}:${pad((diff % 3600000) / 60000)}:${pad((diff % 60000) / 1000)}`,
  }
}
