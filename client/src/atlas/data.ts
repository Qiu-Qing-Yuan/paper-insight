// 论文星图的数据：由 scripts/build_atlas.py 离线算出，顺序与各卷 JSON 一致
import { CONF_ORDER } from '../conf'
import type { Paper } from '../types'

const BASE = '/data/atlas/'
export const YEARS = [2023, 2024, 2025]

export interface Region {
  name: string
  group: string
  terms: string[]
  n: number
  x: number
  y: number
  years: number[]
  confs: number[]
  /** 2025 年与 2023 年平均占比之比，取 log2：正数升温，负数降温 */
  heat: number
  /** 各年平均占比（先算每个会议内部的占比，再对会议取平均） */
  share: number[]
}

export interface Atlas {
  n: number
  /** x, y 交错存放，范围 [-1, 1] */
  xy: Float32Array
  region: Uint8Array
  tier: Uint8Array
  /** 卷号 = 会议序号 * 3 + 年份序号 */
  vol: Uint8Array
  regions: Region[]
  counts: number[]
  offsets: number[]
  uncategorized: number
}

export interface Titles { ids: string[]; titles: string[]; lower: string[] }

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

async function get(file: string) {
  const r = await fetch(BASE + file)
  // 开发服务器对不存在的文件会返回 index.html
  if (!r.ok || (r.headers.get('content-type') || '').includes('html')) throw new Error(`星图数据 ${file} 没有加载成功`)
  return r
}

export const loadAtlas = once(async (): Promise<Atlas> => {
  const [meta, buf] = await Promise.all([get('meta.json').then(r => r.json()), get('points.bin').then(r => r.arrayBuffer())])
  const n = buf.byteLength / 6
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

  // 各会议每年收录的数量差别很大，直接比篇数会失真：先算会议内部占比，再对五个会议取平均。
  // ACL / EMNLP 的 Workshop 与演示只有部分年份收录，不计入
  const R = meta.regions.length
  const cell = new Float64Array(R * 15), total = new Float64Array(15)
  for (let i = 0; i < n; i++) {
    if (vol[i] < 6 && tier[i] > 2) continue
    cell[region[i] * 15 + vol[i]]++
    total[vol[i]]++
  }
  const regions: Region[] = meta.regions.map((r: Omit<Region, 'heat' | 'share'>, i: number) => {
    const share = YEARS.map((_, y) => CONF_ORDER.reduce((s, _c, c) => s + cell[i * 15 + c * 3 + y] / total[c * 3 + y], 0) / CONF_ORDER.length)
    return { ...r, share, heat: Math.log2((share[2] + 5e-4) / (share[0] + 5e-4)) }
  })
  return { n, xy, region, tier, vol, regions, counts, offsets, uncategorized: meta.uncategorized }
})

export const loadTitles = once(async (): Promise<Titles> => {
  const d = await (await get('titles.json')).json()
  return { ids: d.ids, titles: d.titles, lower: d.titles.map((t: string) => t.toLowerCase()) }
})

const NEAR = 8
const loadNeighbors = once(async () => new Uint16Array(await (await get('neighbors.bin')).arrayBuffer()))
/** 内容最接近的 8 篇，由近到远 */
export async function neighborsOf(i: number): Promise<number[]> {
  const all = await loadNeighbors()
  return [...all.subarray(i * NEAR, i * NEAR + NEAR)]
}

export const confOf = (vol: number) => CONF_ORDER[Math.floor(vol / 3)]
export const yearOf = (vol: number) => YEARS[vol % 3]
export const volOf = (conf: string, year: number) => CONF_ORDER.indexOf(conf as any) * 3 + YEARS.indexOf(year)

export function indexOf(a: Atlas, t: Titles, id: string, conf: string, year: number): number {
  const v = volOf(conf, year)
  if (v < 0 || !(v in a.offsets)) return -1
  const i = t.ids.indexOf(id, a.offsets[v])
  return i >= 0 && i < a.offsets[v] + a.counts[v] ? i : -1
}

/** 跳转和列表展示需要的最小题录 */
export function stub(a: Atlas, t: Titles, i: number): Paper {
  return { id: t.ids[i], title: t.titles[i], authors: [], venue: '', source: confOf(a.vol[i]), year: yearOf(a.vol[i]) }
}

export interface Hits { set: Uint8Array; total: number; years: number[]; regions?: string[] }

/** 英文按词首匹配标题；含中文时匹配区域名，点亮整片区域 */
export function searchAtlas(a: Atlas, t: Titles, query: string): Hits | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const set = new Uint8Array(a.n)
  const years = [0, 0, 0]
  let total = 0
  const hit = (i: number) => { set[i] = 1; total++; years[a.vol[i] % 3]++ }
  if (/[\u4e00-\u9fff]/.test(q)) {
    const ok = a.regions.map(r => r.name.toLowerCase().includes(q) || r.group.includes(q))
    for (let i = 0; i < a.n; i++) if (ok[a.region[i]]) hit(i)
    return { set, total, years, regions: a.regions.filter((_, i) => ok[i]).map(r => r.name) }
  }
  // 三个字母以内多半是缩写，要求整词，避免 rag 命中 leverage、fragment
  const re = new RegExp(`(^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${q.length <= 3 ? '(?![a-z0-9])' : ''}`)
  for (let i = 0; i < a.n; i++) if (re.test(t.lower[i])) hit(i)
  return { set, total, years }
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
    read: (conf: string, year: number, id: string) => new Promise<Paper | null>((ok, no) => {
      waiting.set(++seq, { ok, no })
      worker.postMessage({ seq, conf, year, id })
    }),
    close() { worker.terminate(); waiting.clear() },
  }
}
