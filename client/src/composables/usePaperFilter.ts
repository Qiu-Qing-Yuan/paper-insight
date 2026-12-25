import { reactive, computed } from 'vue'
import type { Paper, FilterState } from '../types'
import { usePapersStore } from '../stores/papers'
import { filterPapers } from '../api'
import { useFullText } from './useFullText'

/** 页面内的临时筛选（不写入 URL），用于词云页 */
export function usePaperFilter() {
  const store = usePapersStore()

  const filter = reactive<FilterState>({ category: '', subcategory: '', venue: '', search: '' })

  const byCount = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1])
  const sortedCategories = computed(() => byCount(store.categories))
  // 选定一级方向后，细分方向只列出它下面的
  const sortedSubcategories = computed(() =>
    byCount(filter.category ? store.catSubMap[filter.category] || {} : store.subcategories)
  )

  useFullText(() => !!filter.search)
  const filtered = computed<Paper[]>(() => (store.textsReady, filterPapers(store.papers, { ...filter })))
  const isFiltered = computed(() => Object.values(filter).some(Boolean))

  function resetFilter() {
    Object.assign(filter, { category: '', subcategory: '', venue: '', search: '' })
  }

  return { filter, sortedCategories, sortedSubcategories, filtered, isFiltered, resetFilter }
}
