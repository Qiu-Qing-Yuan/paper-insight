import { defineStore } from 'pinia'
import { ref, shallowRef, computed } from 'vue'
import type { Paper, Conference } from '../types'
import { categorizeDetailed } from '../utils'
import { CONF_ORDER, DEFAULT_VOLUME, isOpenReviewConf, parseVolume, tierLabels, tierOf, volumeKey } from '../conf'
import type { Tier } from '../conf'
import * as api from '../api'
import { applyFixes, siteReady } from '../site'

const VOLUME_STORAGE_KEY = 'acl_active_volume'

export const usePapersStore = defineStore('papers', () => {
  // ===== 当前卷 =====
  const initial = parseVolume(localStorage.getItem(VOLUME_STORAGE_KEY)) || parseVolume(DEFAULT_VOLUME)!
  const activeConference = ref(initial.conf)
  const activeYear = ref(initial.year)
  const activeKey = computed(() => volumeKey(activeConference.value, activeYear.value))

  const conferences = ref<Conference[]>([])
  const lang = ref<'en' | 'zh'>('en')

  // 论文对象不需要深层响应式，shallowRef 避免为数千篇论文建代理
  const papers = shallowRef<Paper[]>([])
  const categories = shallowRef<Record<string, number>>({})
  const subcategories = shallowRef<Record<string, number>>({})
  const catSubMap = shallowRef<Record<string, Record<string, number>>>({})
  const loadedKey = ref('')
  const loading = ref(false)
  const error = ref<string | null>(null)
  const ready = computed(() => loadedKey.value === activeKey.value)

  const cache = new Map<string, Promise<Paper[]>>()

  function readVolume(conf: string, year: number): Promise<Paper[]> {
    const key = volumeKey(conf, year)
    let job = cache.get(key)
    if (!job) {
      job = Promise.all([api.fetchVolume(conf, year), siteReady()]).then(([data]) => {
        for (const p of data) {
          const r = categorizeDetailed(p.title, p.abstract_en || '')
          p.category = r.category
          p.subcategory = r.subcategory
        }
        return applyFixes(data)
      })
      job.catch(() => cache.delete(key))
      cache.set(key, job)
    }
    return job
  }

  function applyData(key: string, data: Paper[]) {
    const cats: Record<string, number> = {}
    const subs: Record<string, number> = {}
    const catSub: Record<string, Record<string, number>> = {}
    for (const p of data) {
      const c = p.category || '其他'
      const s = p.subcategory || '其他'
      cats[c] = (cats[c] || 0) + 1
      subs[s] = (subs[s] || 0) + 1
      const bucket = catSub[c] || (catSub[c] = {})
      bucket[s] = (bucket[s] || 0) + 1
    }
    papers.value = data
    categories.value = cats
    subcategories.value = subs
    catSubMap.value = catSub
    loadedKey.value = key
  }

  /** 确保当前卷的数据已就绪；重复调用是安全的 */
  async function ensureLoaded() {
    const key = activeKey.value
    if (loadedKey.value === key) return
    loading.value = true
    error.value = null
    try {
      const data = await readVolume(activeConference.value, activeYear.value)
      // 加载期间用户可能又换了一卷，过期结果直接丢弃
      if (activeKey.value === key) applyData(key, data)
    } catch (e: any) {
      if (activeKey.value === key) error.value = e?.message || '加载失败'
    } finally {
      if (activeKey.value === key) loading.value = false
    }
  }

  async function reload() {
    cache.delete(activeKey.value)
    loadedKey.value = ''
    await ensureLoaded()
  }

  function setVolume(conf: string, year: number) {
    if (conf === activeConference.value && year === activeYear.value) return
    activeConference.value = conf
    activeYear.value = year
    error.value = null
    loading.value = false
    localStorage.setItem(VOLUME_STORAGE_KEY, volumeKey(conf, year))
  }

  async function loadConferences() {
    try {
      conferences.value = await api.fetchConferences(true)
      // 选中的那一卷可能已经因为空间不够被移除，换到同一会议最新的一卷
      if (shelf.value.length && !paperCount(activeConference.value, activeYear.value)) {
        const g = shelf.value.find(s => s.id === activeConference.value && s.entries.length) || shelf.value.find(s => s.entries.length)
        if (g) setVolume(g.id, g.entries[g.entries.length - 1].year)
      }
    } catch (e) {
      console.error(e)
    }
  }

  /** 在所有卷里查找一篇论文，返回所在卷。只用于没有携带卷信息的旧链接 */
  async function locate(id: string): Promise<{ conf: string; year: number } | null> {
    const hint = id.match(/^(\d{4})\.(acl|emnlp)/i)
    const volumes = shelf.value.flatMap(g => g.entries.map(e => ({ conf: g.id, year: e.year })))
    if (hint) {
      const isHint = (v: { conf: string; year: number }) =>
        v.conf === hint[2].toUpperCase() && v.year === Number(hint[1])
      volumes.sort((a, b) => Number(isHint(b)) - Number(isHint(a)))
    }
    for (const v of volumes) {
      try {
        const data = await readVolume(v.conf, v.year)
        if (data.some(p => p.id === id)) return v
      } catch { /* 某一卷缺失不影响继续查找 */ }
    }
    return null
  }

  // ===== 书架 =====
  const shelf = computed(() =>
    CONF_ORDER
      .map(id => conferences.value.find(c => c.id === id))
      .filter((c): c is Conference => !!c)
      .map(c => {
        const entries = [...c.entries].sort((a, b) => a.year - b.year)
        return { id: c.id, entries, total: entries.reduce((n, e) => n + e.paperCount, 0) }
      })
  )
  const shelfTotal = computed(() => shelf.value.reduce((n, g) => n + g.total, 0))

  function paperCount(conf: string, year: number): number {
    return conferences.value.find(c => c.id === conf)?.entries.find(e => e.year === year)?.paperCount || 0
  }

  // ===== 统计 =====
  const isOpenReview = computed(() => isOpenReviewConf(activeConference.value))
  /** 官方会议录没有标明 Oral / Spotlight 的卷，统一叫「录用」 */
  const graded = computed(() => !isOpenReview.value || papers.value.some(p => tierOf(p.venue) < 3))
  const labels = computed(() => tierLabels(activeConference.value, graded.value))

  const venueCounts = computed(() => {
    const m: Record<string, number> = {}
    for (const p of papers.value) {
      const v = p.venue || '未知'
      m[v] = (m[v] || 0) + 1
    }
    return m
  })

  const tiers = computed(() => {
    const n: Record<Tier, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }
    for (const p of papers.value) n[tierOf(p.venue)]++
    return ([1, 2, 3, 4] as Tier[])
      .filter(t => n[t] > 0)
      .map(t => ({ tier: t, label: labels.value[t], count: n[t] }))
  })

  /** 会议类别筛选项；group 表示它是上一项的子类 */
  const venueFilterOptions = computed(() => {
    const opts: { value: string; label: string; count: number; tier: Tier; group?: string }[] = []
    for (const t of tiers.value) {
      opts.push({ value: t.label, label: t.label, count: t.count, tier: t.tier })
      if (t.tier === 4) {
        for (const [value, label] of [['工业Track', '工业'], ['系统演示', '演示'], ['学生研讨会', '学生'], ['教程', '教程']]) {
          const count = venueCounts.value[value] || 0
          if (count) opts.push({ value, label, count, tier: 4, group: t.label })
        }
      }
    }
    return opts
  })

  return {
    activeConference, activeYear, activeKey, conferences, lang,
    papers, categories, subcategories, catSubMap,
    loading, error, ready,
    shelf, shelfTotal, isOpenReview, graded, labels, tiers, venueCounts, venueFilterOptions,
    ensureLoaded, reload, readVolume, forget: (conf: string, year: number) => { cache.delete(volumeKey(conf, year)); if (loadedKey.value === volumeKey(conf, year)) loadedKey.value = '' }, setVolume, loadConferences, locate, paperCount,
  }
})
