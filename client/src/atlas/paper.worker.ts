// 只为取一篇论文就要解析整卷 JSON 并分类，放在后台线程做，星图飞行时不会卡住
import { fetchVolume } from '../api'
import type { Paper } from '../types'
import { categorizeDetailed } from '../utils'

const volumes = new Map<string, Promise<Map<string, Paper>>>()

self.onmessage = async (e: MessageEvent<{ seq: number; conf: string; year: number; id: string }>) => {
  const { seq, conf, year, id } = e.data
  const key = `${conf}-${year}`
  try {
    let job = volumes.get(key)
    if (!job) {
      job = fetchVolume(conf, year).then(list => new Map(list.map(p => [p.id, p])))
      job.catch(() => volumes.delete(key))
      volumes.set(key, job)
    }
    const paper = (await job).get(id) || null
    if (paper) Object.assign(paper, categorizeDetailed(paper.title, paper.abstract_en || ''))
    self.postMessage({ seq, paper })
  } catch (err: any) {
    self.postMessage({ seq, error: err?.message || '加载失败' })
  }
}
