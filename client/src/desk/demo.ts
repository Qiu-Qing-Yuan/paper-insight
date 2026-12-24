// 演示用的假访客：只在浏览器里生成，不会写进记录，界面上始终标明「演示」
import { yearIndex, confOf, yearOf } from '../atlas/data'
import type { Atlas, Titles } from '../atlas/data'
import type { Step, Visit } from './api'
import { bj, dayStart } from './stats'

type Place = [cc: string, area: string | undefined, lat: number, lon: number, weight: number]
const PLACES: Place[] = [
  ['CN', '北京', 40, 116, 16], ['CN', '上海', 31, 121, 13], ['CN', '广东', 23, 113, 12], ['CN', '浙江', 30, 120, 9], ['CN', '江苏', 32, 119, 7], ['CN', '四川', 31, 104, 5], ['CN', '湖北', 31, 114, 5], ['CN', '陕西', 34, 109, 4], ['HK', undefined, 22, 114, 4],
  ['US', undefined, 37, -122, 8], ['US', undefined, 41, -74, 6], ['CA', undefined, 44, -79, 2], ['GB', undefined, 52, 0, 3], ['DE', undefined, 52, 13, 3], ['FR', undefined, 49, 2, 2], ['CH', undefined, 47, 9, 1], ['SG', undefined, 1, 104, 4], ['JP', undefined, 36, 140, 3], ['KR', undefined, 37, 127, 2], ['IN', undefined, 13, 78, 3], ['AU', undefined, -34, 151, 2], ['BR', undefined, -23, -47, 1], ['AE', undefined, 25, 55, 1],
]
const FROM: [string, string, number][] = [['直接打开', '', 24], ['Google', 'google.com', 18], ['GitHub', 'github.com', 15], ['知乎', 'zhihu.com', 13], ['微信', '', 10], ['必应', 'bing.com', 6], ['小红书', 'xiaohongshu.com', 5], ['X', 't.co', 4], ['ChatGPT', 'chatgpt.com', 4], ['B 站', 'bilibili.com', 3]]
const DEV: [string, string, string, number][] = [['电脑', 'Windows', 'Chrome', 30], ['电脑', 'macOS', 'Chrome', 16], ['电脑', 'macOS', 'Safari', 9], ['电脑', 'Windows', 'Edge', 12], ['手机', 'iOS', 'Safari', 14], ['手机', 'Android', 'Chrome', 9], ['手机', 'iOS', '微信', 8], ['平板', 'iOS', 'Safari', 3], ['电脑', 'Linux', 'Firefox', 4]]
const WORDS = ['agent', '智能体', 'diffusion', 'rag', '推理', 'kv cache', 'protein', '扩散模型', 'watermark', 'mamba', 'cvpr', 'long context', '强化学习', 'graph']
const HOURS = [2, 1, 1, .6, .5, .6, 1, 2, 4, 6, 7, 6.5, 5, 6, 7.5, 8, 7.5, 6, 5, 6.5, 8, 9, 7, 4]

export function fakeVisits(a: Atlas, t: Titles, days: number, now: number): Visit[] {
  let seed = 20261224 + days
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296 }
  const draw = <T extends any[]>(list: T[]) => { let k = rnd() * list.reduce((n, x) => n + x[x.length - 1], 0); for (const x of list) if ((k -= x[x.length - 1]) <= 0) return x; return list[0] }
  // 越新、越热的方向被读得越多，少数论文被反复打开
  const Y = a.years.length, pool: number[] = []
  while (pool.length < 420) { const i = Math.floor(rnd() * a.n); if (rnd() < (yearIndex(a.vol[i]) + 1) / Y * Math.min(1, .3 + Math.max(0, a.regions[a.region[i]].heat) / 3)) pool.push(i) }
  const key = (i: number) => `${confOf(a.vol[i])}-${yearOf(a.vol[i])}/${t.ids[i]}`
  const paper = () => key(pool[Math.floor(rnd() ** 2.6 * pool.length)])
  const out: Visit[] = [], start = dayStart(now) - (days - 1) * 86400e3
  for (let d = 0; d < days; d++) {
    const base = start + d * 86400e3, weekend = [0, 6].includes(bj(base).getUTCDay()), total = Math.round((weekend ? 120 : 190) * (.75 + rnd() * .5) * (.7 + .5 * d / Math.max(1, days)))
    for (let k = 0; k < total; k++) {
      let h = 0, r = rnd() * HOURS.reduce((x, y) => x + y, 0)
      while ((r -= HOURS[h]) > 0 && h < 23) h++
      const at = base + (h + rnd()) * 3600e3
      if (at > now) continue
      const p = draw(PLACES), s = draw(FROM), v = draw(DEV)
      const trail: Step[] = [], read = rnd() < .66 ? 1 + Math.floor(rnd() ** 2 * 5) : 0
      let c = at
      const step = (page: string, more: Partial<Step> = {}) => { trail.push({ t: c, p: page, ...more }); c += 8000 + rnd() * 70000 }
      step(rnd() < .7 ? '/' : ['/atlas', '/trends', '/papers', '/paper'][Math.floor(rnd() * 3)])
      if (rnd() < .45) step('/atlas')
      if (rnd() < .3) step('/trends')
      if (rnd() < .34) step('/papers', { q: WORDS[Math.floor(rnd() ** 1.6 * WORDS.length)] })
      for (let n = 0; n < read; n++) step('/paper', { paper: paper() })
      if (rnd() < .06) step('/board')
      out.push({ s: `demo-${d}-${k}`, t: at, end: Math.min(now, c), u: `demo-${d}-${Math.floor(rnd() * total * .86)}`, src: s[0], host: s[1] || undefined, cc: p[0], area: p[1], at: [p[2], p[3]], dev: v[0], os: v[1], br: v[2], old: rnd() < .38 ? 1 : undefined, trail })
    }
  }
  return out.sort((x, y) => x.t - y.t)
}
