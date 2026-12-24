import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Paper } from '../types'

// 收藏与浏览历史，全部保存在本机浏览器。
// ID 列表沿用原有的 acl_favorites / acl_history；另存一份题录摘要，
// 这样不必加载整卷数据也能列出来自不同会议的论文。
const FAV_KEY = 'acl_favorites'
const HIS_KEY = 'acl_history'
const META_KEY = 'acl_paper_meta'
const HISTORY_LIMIT = 200

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback
  } catch {
    return fallback
  }
}

export const useLibraryStore = defineStore('library', () => {
  const favoriteIds = ref<string[]>(read(FAV_KEY, []))
  const historyIds = ref<string[]>(read(HIS_KEY, []))
  const meta = ref<Record<string, Paper>>(read(META_KEY, {}))

  const favoriteSet = computed(() => new Set(favoriteIds.value))
  const resolve = (id: string): Paper => meta.value[id] || { id, title: id, authors: [], venue: '' }
  const favorites = computed(() => favoriteIds.value.map(resolve))
  const history = computed(() => historyIds.value.map(resolve))

  function save() {
    const keep = new Set([...favoriteIds.value, ...historyIds.value])
    for (const id of Object.keys(meta.value)) if (!keep.has(id)) delete meta.value[id]
    localStorage.setItem(FAV_KEY, JSON.stringify(favoriteIds.value))
    localStorage.setItem(HIS_KEY, JSON.stringify(historyIds.value))
    localStorage.setItem(META_KEY, JSON.stringify(meta.value))
  }

  function remember(p: Paper) {
    const { id, title, venue, category, subcategory, source, year, pdf_url } = p
    meta.value[id] = { id, title, venue, category, subcategory, source, year, pdf_url, authors: p.authors || [] }
  }

  const isFavorite = (id: string) => favoriteSet.value.has(id)

  function toggleFavorite(p: Paper) {
    if (isFavorite(p.id)) {
      favoriteIds.value = favoriteIds.value.filter(id => id !== p.id)
    } else {
      remember(p)
      favoriteIds.value = [p.id, ...favoriteIds.value]
    }
    save()
  }

  function visit(p: Paper) {
    remember(p)
    historyIds.value = [p.id, ...historyIds.value.filter(id => id !== p.id)].slice(0, HISTORY_LIMIT)
    save()
  }

  function clearHistory() {
    historyIds.value = []
    save()
  }

  function clearFavorites() {
    favoriteIds.value = []
    save()
  }

  return { favorites, history, isFavorite, toggleFavorite, visit, clearHistory, clearFavorites }
})
