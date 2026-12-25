export interface Paper {
  id: string
  title: string
  title_zh?: string
  authors: string[]
  venue: string
  abstract_en?: string
  abstract_zh?: string
  category?: string
  subcategory?: string
  source?: string
  year?: number
  pdf_url?: string
  /** 官方会议录里的页面 */
  page_url?: string
  /** 在这一卷里排第几，从 0 数；从收藏里读出来的没有 */
  row?: number
  /** 摘要在第几份 text/ 文件里 */
  part?: number
  /** 有哪些摘要：1 英文，2 中文，3 都有。摘要要用 texts.ts 另取，取到之前 abstract_en 是 undefined */
  has?: number
}

export interface Progress {
  status: 'idle' | 'loading' | 'done' | 'error' | 'ready'
  current: number
  total: number
  message: string
  percent: number
}

export interface FilterState {
  category: string
  subcategory: string
  venue: string
  search: string
}

export interface ConferenceEntry {
  year: number
  key: string
  paperCount: number
  lastUpdated: string | null
  status: 'not_loaded' | 'fetching' | 'cached' | 'ready' | 'error'
  /** 有存好的中文译文 */
  zh?: boolean
}

export interface Conference {
  id: string
  name: string
  years: number[]
  description: string
  entries: ConferenceEntry[]
}
