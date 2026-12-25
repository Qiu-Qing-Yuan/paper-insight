// 只为取一篇论文就要解析整卷列表，放在后台线程做，星图飞行时不会卡住
import { fetchList, fetchText } from '../api'
import type { Paper } from '../types'

const volumes = new Map<string, Promise<Paper[]>>()

self.onmessage = async (e: MessageEvent<{ seq: number; conf: string; year: number; who: string | number; count?: number }>) => {
  const { seq, conf, year, who, count } = e.data
  const key = `${conf}-${year}`
  try {
    let job = volumes.get(key)
    if (!job) {
      job = fetchList(conf, year)
      job.catch(() => volumes.delete(key))
      volumes.set(key, job)
    }
    const list = await job
    const paper = (count === undefined || count === list.length) && (typeof who === 'number' ? list[who] : list.find(p => p.id === who)) || null
    if (paper) await fetchText(paper)
    self.postMessage({ seq, paper })
  } catch (err: any) {
    self.postMessage({ seq, error: err?.message || '加载失败' })
  }
}
