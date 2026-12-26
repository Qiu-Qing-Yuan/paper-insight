// 论文星图的数据：由 scripts/build_atlas.py 离线算出，顺序与各卷 JSON 一致
import { CONF_ORDER } from '../conf'
import { toEnglish, wordStart } from '../terms'
import type { Paper } from '../types'
import { site, siteReady } from '../site'

const BASE = '/data/atlas/'
/** 星图包含的年份，从旧到新；读到数据后以 meta.json 为准，所以导入新年份不用改代码 */
export let YEARS = [2023, 2024, 2025]

export interface Region {
  name: string
  group: string
  terms: string[]
  n: number
  x: number
  y: number
  years: number[]
  confs: number[]
  /** 最新一年与最早一年平均占比之比，取 log2：正数升温，负数降温 */
  heat: number
  /** 各年平均占比（先算每个会议内部的占比，再对会议取平均） */
  share: number[]
}

export interface Atlas {
  n: number
  years: number[]
  /** x, y 交错存放，范围 [-1, 1] */
  xy: Float32Array
  region: Uint8Array
  tier: Uint8Array
  /** 卷号 = 会议序号 * 年数 + 年份序号 */
  vol: Uint8Array
  regions: Region[]
  counts: number[]
  offsets: number[]
  yearTotals: number[]
  confTotals: number[]
  /**
   * 每一卷计算占比时实际采用的卷：平常就是自己；某个会议当年的会议录还没上线时，沿用它上一年的那一卷。
   * 不这样做的话，少了 NeurIPS 的年份会显得语言方向突然变热。没有任何数据的会议为 -1
   */
  basis: number[]
  /** 每一卷的会议录是否标明了 Oral / Spotlight / Poster */
  graded: boolean[]
  /** 这一卷里计入占比的论文数 */
  weighed: number[]
  uncategorized: number
  /** 任意两篇论文之间平均、最多相隔几站 */
  hops: [number, number]
}

export interface Titles { ids: string[]; titles: string[]; lower: string[]; /** 站长在后台隐藏的论文 */ hidden: Set<number> }

const once = <T>(job: () => Promise<T>) => {
  let p: Promise<T> | undefined
  return () => {
    if (!p) {
      p = job()
      p.catch(() => { p = undefined }) // 失败后允许重试
    }
    return p
  }
}

async function get(file: string, priority: RequestPriority = 'auto') {
  const r = await fetch(BASE + file, { priority })
  // 开发服务器对不存在的文件会返回 index.html
  if (!r.ok || (r.headers.get('content-type') || '').includes('html')) throw new Error(`星图数据 ${file} 没有加载成功`)
  return r
}

export const loadAtlas = once(async (): Promise<Atlas> => {
  const [meta, buf] = await Promise.all([get('meta.json').then(r => r.json()), get('points.bin').then(r => r.arrayBuffer())])
  const n = buf.byteLength / 6
  const years: number[] = YEARS = meta.years
  const Y = years.length, V = Y * CONF_ORDER.length
  const view = new DataView(buf)
  const xy = new Float32Array(n * 2), region = new Uint8Array(n), tier = new Uint8Array(n), vol = new Uint8Array(n)
  const counts: number[] = meta.counts
  const offsets = counts.map((_, i) => counts.slice(0, i).reduce((a, b) => a + b, 0))
  for (let i = 0, v = 0; i < n; i++) {
    while (v < counts.length - 1 && i >= offsets[v + 1]) v++
    xy[i * 2] = view.getInt16(i * 6, true) / 32000
    xy[i * 2 + 1] = view.getInt16(i * 6 + 2, true) / 32000
    region[i] = view.getUint8(i * 6 + 4)
    tier[i] = view.getUint8(i * 6 + 5)
    vol[i] = v
  }

  // 各会议每年收录的数量差别很大，直接比篇数会失真：先算会议内部占比，再对五个会议取平均
  const R = meta.regions.length
  const cell = new Float64Array(R * V), total = new Float64Array(V)
  for (let i = 0; i < n; i++) {
    if (!counted(vol[i], tier[i])) continue
    cell[region[i] * V + vol[i]]++
    total[vol[i]]++
  }
  const graded = counts.map(() => false)
  for (let i = 0; i < n; i++) if (tier[i] < 3) graded[vol[i]] = true
  const basis = Array.from({ length: V }, (_, v) => {
    const c = Math.floor(v / Y) * Y, y = v - c
    for (let k = y; k >= 0; k--) if (total[c + k]) return c + k
    for (let k = y + 1; k < Y; k++) if (total[c + k]) return c + k
    return -1
  })
  const regions: Region[] = meta.regions.map((r: Omit<Region, 'heat' | 'share'>, i: number) => {
    const share = years.map((_, y) => {
      const from = CONF_ORDER.map((_c, c) => basis[c * Y + y]).filter(v => v >= 0)
      return from.reduce((s, v) => s + cell[i * V + v] / total[v], 0) / from.length
    })
    return { ...r, share, heat: Math.log2((share[Y - 1] + 5e-4) / (share[0] + 5e-4)) }
  })
  return {
    n, years, xy, region, tier, vol, regions, counts, offsets, basis, graded, weighed: [...total], uncategorized: meta.uncategorized, hops: meta.hops,
    yearTotals: years.map((_, y) => counts.reduce((s, c, v) => s + (v % Y === y ? c : 0), 0)),
    confTotals: CONF_ORDER.map((_, c) => counts.slice(c * Y, c * Y + Y).reduce((a, b) => a + b, 0)),
  }
})

export const loadTitles = once(async (): Promise<Titles> => {
  const [d, a] = await Promise.all([get('titles.json', 'low').then(r => r.json()), loadAtlas(), siteReady()])
  const t: Titles = { ids: d.ids, titles: d.titles, lower: [], hidden: new Set() }
  for (const [key, f] of Object.entries(site.fixes)) {
    const i = f.title || f.hidden ? indexOfKey(a, t, key) : -1
    if (i < 0) continue
    if (f.title) t.titles[i] = f.title
    if (f.hidden) t.hidden.add(i)
  }
  t.lower = t.titles.map(s => s.toLowerCase())
  return t
})

/** 标题用词逐年的占比，口径与区域占比相同 */
export interface Word { w: string; n: number[]; share: number[] }
export interface Words { rising: Word[]; falling: Word[]; fresh: Word[]; peaked: Word[] }
export const loadWords = once(async (): Promise<Words> => (await get('words.json')).json())

const NEAR = 8
export const loadNeighbors = once(async () => {
  const [{ n }, buf] = await Promise.all([loadAtlas(), get('neighbors.bin', 'low').then(r => r.arrayBuffer())])
  // 论文超过 65,536 篇后，编号用 4 字节存
  return buf.byteLength === n * NEAR * 4 ? new Uint32Array(buf) : new Uint16Array(buf)
})
/** 内容最接近的 8 篇，由近到远 */
export async function neighborsOf(i: number): Promise<number[]> {
  const all = await loadNeighbors()
  return [...all.subarray(i * NEAR, i * NEAR + NEAR)]
}

export const confIndex = (vol: number) => Math.floor(vol / YEARS.length)
export const yearIndex = (vol: number) => vol % YEARS.length
export const confOf = (vol: number) => CONF_ORDER[confIndex(vol)]
export const yearOf = (vol: number) => YEARS[yearIndex(vol)]
export const volOf = (conf: string, year: number) => {
  const c = CONF_ORDER.indexOf(conf as any), y = YEARS.indexOf(year)
  return c < 0 || y < 0 ? -1 : c * YEARS.length + y
}
/** 是否计入占比：ACL / EMNLP 的 Workshop 与演示只有部分年份收录，不计入 */
export const counted = (vol: number, tier: number) => confIndex(vol) > 1 || tier <= 2

export function indexOf(a: Atlas, t: Titles, id: string, conf: string, year: number): number {
  const v = volOf(conf, year)
  if (v < 0 || !(v in a.offsets)) return -1
  const i = t.ids.indexOf(id, a.offsets[v])
  return i >= 0 && i < a.offsets[v] + a.counts[v] ? i : -1
}

/** 「会议-年份/编号」→ 序号 */
export function indexOfKey(a: Atlas, t: Titles, key: string): number {
  const m = /^([A-Za-z]+)-(\d{4})\/(.+)$/.exec(key)
  return m ? indexOf(a, t, m[3], m[1], Number(m[2])) : -1
}

/** 跳转和列表展示需要的最小题录 */
export function stub(a: Atlas, t: Titles, i: number): Paper {
  return { id: t.ids[i], title: t.titles[i], authors: [], venue: '', source: confOf(a.vol[i]), year: yearOf(a.vol[i]) }
}

export interface Hits { set: Uint8Array; total: number; years: number[]; share: number[]; regions?: string[]; english?: string[] }


/** 英文按词首匹配标题；含中文时匹配区域名，点亮整片区域 */
export function searchAtlas(a: Atlas, t: Titles, query: string): Hits | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const set = new Uint8Array(a.n)
  const years = a.years.map(() => 0)
  let total = 0
  const each = a.counts.map(() => 0)
  const hit = (i: number) => { if (t.hidden.has(i)) return; set[i] = 1; total++; years[yearIndex(a.vol[i])]++; if (counted(a.vol[i], a.tier[i])) each[a.vol[i]]++ }
  // 逐年占比，口径与区域占比相同
  const shares = () => a.years.map((_, y) => {
    const from = CONF_ORDER.map((_c, c) => a.basis[c * a.years.length + y]).filter(v => v >= 0)
    return from.reduce((s, v) => s + each[v] / a.weighed[v], 0) / from.length
  })
  if (/[\u4e00-\u9fff]/.test(q)) {
    const ok = a.regions.map(r => r.name.toLowerCase().includes(q) || r.group.includes(q))
    if (ok.some(Boolean)) {
      for (let i = 0; i < a.n; i++) if (ok[a.region[i]]) hit(i)
      return { set, total, years, share: shares(), regions: a.regions.filter((_, i) => ok[i]).map(r => r.name) }
    }
    // 不是方向名，就换成英文写法到题目里找
    const en = toEnglish(q)
    if (en) {
      const all = en.map(g => wordStart(g, ''))
      for (let i = 0; i < a.n; i++) if (all.every(re => re.test(t.lower[i]))) hit(i)
    }
    return { set, total, years, share: shares(), english: en?.map(g => g[0]) }
  }
  // 三个字母以内多半是缩写，要求整词，避免 rag 命中 leverage、fragment
  const re = new RegExp(`(^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${q.length <= 3 ? '(?![a-z0-9])' : ''}`)
  for (let i = 0; i < a.n; i++) if (re.test(t.lower[i])) hit(i)
  return { set, total, years, share: shares() }
}

/** 在后台线程里取一篇论文的完整题录 */
export function createPaperReader() {
  const worker = new Worker(new URL('./paper.worker.ts', import.meta.url), { type: 'module' })
  const waiting = new Map<number, { ok: (p: Paper | null) => void; no: (e: Error) => void }>()
  let seq = 0
  const fail = (e: Error) => { waiting.forEach(w => w.no(e)); waiting.clear() }
  worker.onmessage = ({ data }) => {
    const w = waiting.get(data.seq)
    waiting.delete(data.seq)
    if (data.error) w?.no(new Error(data.error))
    else w?.ok(data.paper)
  }
  worker.onerror = e => fail(new Error(e.message || '后台线程没有启动'))
  return {
    /** who 是论文编号，或它在这一卷里的位置。给了 count 而这一卷不是这么多篇时返回 null：星图数据与论文数据对不上，位置不可信 */
    read: (conf: string, year: number, who: string | number, count?: number) => new Promise<Paper | null>((ok, no) => {
      waiting.set(++seq, { ok, no })
      worker.postMessage({ seq, conf, year, who, count })
    }),
    close() { worker.terminate(); fail(new Error('已经离开')) },
  }
}
