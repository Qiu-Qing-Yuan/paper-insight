import { computed, ref } from 'vue'
import { fetchText, fetchTexts, lacksText } from './api'
import type { Paper } from './types'

// 摘要不随论文列表下载：打开哪篇取哪篇，全文搜索时再取整卷。
// 论文对象不是响应式的，摘要到了就拨一下 arrived，用到摘要的地方跟着更新

const arrived = ref(0)

export async function loadText(p: Paper): Promise<void> {
  if (!lacksText(p)) return
  await fetchText(p)
  arrived.value++
}
export async function loadTexts(list: Paper[], conf: string, year: number): Promise<void> {
  if (!list.some(lacksText)) return
  await fetchTexts(list, conf, year)
  arrived.value++
}

/** 组件里用某一篇的摘要：waiting 还没取到，failed 没有取成 */
export function useText(get: () => Paper | null | undefined) {
  const failed = ref(false)
  async function load() {
    const p = get()
    failed.value = false
    if (!p) return
    try { await loadText(p) } catch { if (get() === p) failed.value = true }
  }
  const en = computed(() => (arrived.value, get()?.abstract_en || ''))
  const zh = computed(() => (arrived.value, get()?.abstract_zh || ''))
  const waiting = computed(() => { arrived.value; const p = get(); return !!p && lacksText(p) })
  return { en, zh, waiting, failed, load }
}
