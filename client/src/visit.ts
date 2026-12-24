// 访客统计：看过哪些页面、哪些论文、站内搜了什么。不用 Cookie；服务器不保存 IP。
// 浏览器开了「请勿追踪」、在用户中心关掉统计、或登录过后台的，都不记录。
import type { Router, RouteLocationNormalized } from 'vue-router'
import { usePapersStore } from './stores/papers'
import { parseVolume } from './conf'
import { isKeeper } from './desk/api'

const OFF = 'pi_no_stats'
export const statsOff = () => { try { return localStorage.getItem(OFF) === '1' } catch { return true } }
export function setStatsOff(off: boolean) { try { if (off) localStorage.setItem(OFF, '1'); else localStorage.removeItem(OFF) } catch { /* 存储被禁用 */ } }
const refused = () => navigator.doNotTrack === '1' || (navigator as any).globalPrivacyControl === true || statsOff() || isKeeper()

interface Event { k: 'v' | 'p' | 'e'; page?: string; paper?: string; q?: string; ref?: string; utm?: string; tz?: string; old?: boolean }
let queue: Event[] = []
let timer: ReturnType<typeof setTimeout> | undefined
let dead = false // 静态部署没有接口，或服务器没接存储：不再重试
let sid = ''

function flush() {
  clearTimeout(timer)
  timer = undefined
  if (!queue.length || dead) return
  const body = JSON.stringify({ s: sid, e: queue })
  queue = []
  fetch('/api/desk/hit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
    .then(r => { if (!r.ok && r.status !== 429) dead = true })
    .catch(() => {})
}
function put(e: Event, wait = 900) {
  if (dead || refused()) return
  queue.push(e)
  if (!timer) timer = setTimeout(flush, wait)
}

const vol = (v: unknown) => { const p = parseVolume(v); return p && `${p.conf}-${p.year}` }
function pageOf(to: RouteLocationNormalized): Event | null {
  if (to.meta.bare) return null
  const page = to.path.startsWith('/paper/') ? '/paper' : to.path
  const q = String(to.query.search || to.query.q || '').trim() || undefined
  let paper: string | undefined
  if (page === '/paper') {
    const s = usePapersStore()
    paper = `${vol(to.query.v) || `${s.activeConference}-${s.activeYear}`}/${to.params.id}`
  } else if (page === '/atlas' && typeof to.query.at === 'string') paper = to.query.at
  return { k: 'p', page, paper, q }
}

export function countVisits(router: Router) {
  try {
    sid = sessionStorage.getItem('pi_sid') || ''
  } catch { return }
  let last = '', typing: ReturnType<typeof setTimeout> | undefined, beats = 0
  router.afterEach((to, from, failure) => {
    if (failure) return
    const e = pageOf(to)
    if (!e) return
    const key = JSON.stringify(e)
    if (key === last) return
    // 同一页上只是搜索词变了：等停下来再记，不把每次按键都算进去
    clearTimeout(typing)
    if (to.path === from.path && from.matched.length) { typing = setTimeout(() => { last = key; put(e) }, 1600); return }
    last = key
    if (sid) return put(e)
    if (refused()) return
    sid = Math.random().toString(36).slice(2, 12).padEnd(10, '0')
    const seen = localStorage.getItem('pi_seen')
    try { sessionStorage.setItem('pi_sid', sid); if (!seen) localStorage.setItem('pi_seen', '1') } catch { /* 存储已满 */ }
    put({ ...e, k: 'v', ref: document.referrer, utm: new URLSearchParams(location.search).get('utm_source') || String(to.query.utm_source || '') || undefined, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, old: !!seen }, 1500)
  })
  // 页面开着时每分钟报一次，用来算停留时间和在线人数；离开时再报一次
  setInterval(() => { if (sid && !document.hidden && beats++ < 40) put({ k: 'e' }) }, 60000)
  document.addEventListener('visibilitychange', () => { if (document.hidden && sid) { put({ k: 'e' }); flush() } })
}
