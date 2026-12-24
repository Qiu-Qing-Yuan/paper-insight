// 会议与「卷」（某会议某一年的会议录）的公共定义

/** 书架顺序。相邻两种布色经过色觉障碍可分辨性校验，调整顺序前请重新校验 */
export const CONF_ORDER = ['ACL', 'EMNLP', 'NeurIPS', 'ICML', 'ICLR'] as const

export const CONF_FULL: Record<string, string> = {
  ACL: 'Annual Meeting of the Association for Computational Linguistics',
  EMNLP: 'Conference on Empirical Methods in Natural Language Processing',
  NeurIPS: 'Conference on Neural Information Processing Systems',
  ICML: 'International Conference on Machine Learning',
  ICLR: 'International Conference on Learning Representations',
}

const OPENREVIEW = new Set(['NeurIPS', 'ICML', 'ICLR'])
export const isOpenReviewConf = (conf: string) => OPENREVIEW.has(conf)

export const DEFAULT_VOLUME = 'ACL-2025'

export function volumeKey(conf: string, year: number): string {
  return `${conf}-${year}`
}

export function parseVolume(key: unknown): { conf: string; year: number } | null {
  if (typeof key !== 'string') return null
  const m = key.match(/^([A-Za-z]+)-(\d{4})$/)
  if (!m) return null
  const conf = CONF_ORDER.find(c => c.toLowerCase() === m[1].toLowerCase())
  return conf ? { conf, year: Number(m[2]) } : null
}

// ===== 论文层级 =====
// 同一套由深到浅的色阶表达「选拔程度」，而不是给每个类别分配一种颜色
export type Tier = 1 | 2 | 3 | 4

const OTHER_VENUES = ['系统演示', '学生研讨会', '教程', '工业Track']

// 「录用」：官方会议录没有标明 Oral / Spotlight / Poster 的年份
export function tierOf(venue: string | undefined): Tier {
  if (!venue) return 4
  if (venue === 'Oral' || venue.startsWith('主会')) return 1
  if (venue === 'Spotlight' || venue === 'Findings') return 2
  if (venue === 'Poster' || venue === '录用' || venue.startsWith('Workshop')) return 3
  return 4
}

/** graded：这一卷是否区分了 Oral / Spotlight / Poster */
export function tierLabels(conf: string, graded = true): Record<Tier, string> {
  return isOpenReviewConf(conf)
    ? { 1: 'Oral', 2: 'Spotlight', 3: graded ? 'Poster' : '录用', 4: '其他' }
    : { 1: '主会', 2: 'Findings', 3: 'Workshop', 4: '其他' }
}

export function venueLabel(venue: string | undefined): string {
  if (!venue) return '未知'
  if (venue === '主会-长文') return '长文'
  if (venue === '主会-短文') return '短文'
  return venue.replace(/^Workshop-/, '')
}

/** 会议类别筛选：主会 / 其他 / Workshop 是分组，其余按原值精确匹配 */
export function matchVenue(venue: string | undefined, wanted: string): boolean {
  const v = venue || ''
  if (!wanted) return true
  if (wanted === '主会') return v.startsWith('主会') || ['Oral', 'Spotlight', 'Poster', '录用'].includes(v)
  if (wanted === '其他') return OTHER_VENUES.includes(v)
  if (wanted === 'Workshop') return v.startsWith('Workshop')
  return v === wanted
}

export const fmt = (n: number) => n.toLocaleString('en-US')
/** 三年、四年…… */
export const yearSpan = (n: number) => (['零', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十'][n] || n) + '年'
