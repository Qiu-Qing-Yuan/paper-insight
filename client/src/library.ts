// 馆藏接口。只有用 npm start 在本机运行时才有；在线版本是静态网站，论文随部署更新

export interface Volume { conf: string; year: number; bytes: number; count: number; /** 已有译文的 [标题, 摘要] 篇数 */ zh?: [number, number] }
export interface Found { conf: string; year: number; site: string; ready: boolean; count?: number; error?: string }
export interface Job {
  kind?: 'zh'
  state: 'running' | 'confirm' | 'done' | 'error' | 'cancelled'
  items: { conf: string; year: number; state: 'wait' | 'running' | 'done' | 'error'; count?: number; error?: string }[]
  at: number; current: number; total: number; message: string; startedAt: number; endedAt?: number
  evict?: number[]; need?: number; evicted?: number[]; atlasError?: string
}
export interface Library {
  volumes: Volume[]
  capacity: { used: number; limit: number; free: number | null; reserve: number }
  settings: { auto: boolean; limitMB: number }
  found: Found[]
  checkedAt: string | null
  checking: boolean
  defaultScope: Record<string, string>
  /** 当前可用的翻译引擎；全都用不了时为 null */
  engine: string | null
  job: Job | null
}

/** 在线版本没有这个接口，返回 null */
export async function fetchLibrary(): Promise<Library | null> {
  try {
    const r = await fetch('/api/library')
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return null
    return await r.json()
  } catch {
    return null
  }
}

async function send(method: string, path: string, body?: unknown): Promise<Library> {
  const text = typeof body === 'string'
  const r = await fetch(`/api/library${path}`, {
    method,
    headers: { 'Content-Type': text ? 'text/plain' : 'application/json' },
    body: text ? (body as string) : JSON.stringify(body ?? {}),
  })
  const data = await r.json().catch(() => null)
  if (!r.ok || !data) throw new Error(data?.error || `请求失败（${r.status}）`)
  return data
}

export const checkNew = () => send('POST', '/check')
export const importVolumes = (items: { conf: string; year: number; scope?: string }[]) => send('POST', '/import', { items })
export const importFile = (conf: string, year: number, text: string) => send('POST', `/file?conf=${conf}&year=${year}`, text)
export const translateVolume = (conf: string, year: number, abstracts: boolean) => send('POST', '/translate', { conf, year, abstracts })
export const answerEviction = (ok: boolean) => send('POST', '/confirm', { ok })
export const cancelImport = () => send('POST', '/cancel')
export const saveSettings = (patch: { auto?: boolean; limitMB?: number }) => send('PUT', '/settings', patch)

export const megabytes = (n: number) => (n >= 1024 ** 3 * 10 ? `${Math.round(n / 1024 ** 3)} GB` : n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1).replace(/\.0$/, '')} GB` : `${n >= 10 * 1024 ** 2 ? Math.round(n / 1024 ** 2) : (n / 1024 ** 2).toFixed(1)} MB`)
