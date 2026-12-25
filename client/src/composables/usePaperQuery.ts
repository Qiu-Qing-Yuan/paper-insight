import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePapersStore } from '../stores/papers'
import { filterPapers } from '../api'
import { useFullText } from './useFullText'

const PAGE_SIZE = 20
type Field = 'category' | 'subcategory' | 'venue' | 'search' | 'sort'

/** 论文列表的筛选状态。URL 是唯一数据源，因此刷新、后退、分享链接都能还原 */
export function usePaperQuery() {
  const store = usePapersStore()
  const route = useRoute()
  const router = useRouter()

  const read = (key: string) => (typeof route.query[key] === 'string' ? (route.query[key] as string) : '')

  const filter = computed(() => ({
    category: read('category'),
    subcategory: read('subcategory'),
    venue: read('venue'),
    search: read('search'),
    sort: read('sort'),
  }))

  // 先按标题和作者找，摘要到齐后再找一遍
  useFullText(() => !!filter.value.search)
  const results = computed(() => (store.textsReady, filterPapers(store.papers, filter.value)))
  const total = computed(() => results.value.length)
  const totalPages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
  const page = computed(() => Math.min(Math.max(1, parseInt(read('page')) || 1), totalPages.value))
  const offset = computed(() => (page.value - 1) * PAGE_SIZE)
  const items = computed(() => results.value.slice(offset.value, offset.value + PAGE_SIZE))

  function write(patch: Record<string, string>, push = false) {
    const query: Record<string, string> = {}
    for (const [k, v] of Object.entries({ ...route.query, ...patch })) {
      if (typeof v === 'string' && v && k !== 'v') query[k] = v
    }
    return push ? router.push({ query }) : router.replace({ query })
  }

  function setFilter(patch: Partial<Record<Field, string>>) {
    write({ ...patch, page: '' })
  }

  function goToPage(p: number) {
    if (p < 1 || p > totalPages.value) return
    write({ page: p > 1 ? String(p) : '' }, true)
  }

  function reset() {
    searchText.value = ''
    router.replace({ query: {} })
  }

  // 搜索框即时输入，延迟写回 URL
  const searchText = ref(read('search'))
  let timer: ReturnType<typeof setTimeout> | undefined
  function onSearchInput() {
    clearTimeout(timer)
    timer = setTimeout(() => setFilter({ search: searchText.value.trim() }), 250)
  }
  watch(() => read('search'), v => {
    if (v !== searchText.value.trim()) searchText.value = v
  })
  onUnmounted(() => clearTimeout(timer))

  return { filter, total, totalPages, page, offset, items, searchText, onSearchInput, setFilter, goToPage, reset }
}
