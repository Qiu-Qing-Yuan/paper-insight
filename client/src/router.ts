import { nextTick } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import HomePage from './views/HomePage.vue'
import { usePapersStore } from './stores/papers'
import { parseVolume } from './conf'
import { countVisits } from './visit'

declare module 'vue-router' {
  interface RouteMeta {
    title: string
    /** 页面依赖当前卷的论文数据；由 App.vue 统一加载并处理加载 / 失败状态 */
    data?: boolean
    /** 不带站点的侧栏和顶栏（管理后台） */
    bare?: boolean
    /** 画面占满一屏，不放公告条 */
    stage?: boolean
  }
}

// 除首页外按需加载，ECharts 只随词云页下载
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: HomePage, meta: { title: '首页' } },
    { path: '/atlas', component: () => import('./views/AtlasPage.vue'), meta: { title: '论文星图', stage: true } },
    { path: '/trends', component: () => import('./views/TrendsPage.vue'), meta: { title: '思潮之河', stage: true } },
    { path: '/library', component: () => import('./views/LibraryPage.vue'), meta: { title: '馆藏' } },
    { path: '/overview', component: () => import('./views/OverviewPage.vue'), meta: { title: '数据总览', data: true } },
    { path: '/papers', component: () => import('./views/PapersPage.vue'), meta: { title: '论文列表', data: true } },
    { path: '/paper/:id', component: () => import('./views/PaperDetailPage.vue'), meta: { title: '论文详情', data: true } },
    { path: '/wordcloud', component: () => import('./views/WordcloudPage.vue'), meta: { title: '词云分析', data: true } },
    { path: '/charts', component: () => import('./views/ChartsPage.vue'), meta: { title: '统计图表', data: true } },
    { path: '/tools', component: () => import('./views/ToolsPage.vue'), meta: { title: '作者检索', data: true } },
    { path: '/favorites', component: () => import('./views/FavoritesPage.vue'), meta: { title: '我的收藏' } },
    { path: '/history', component: () => import('./views/HistoryPage.vue'), meta: { title: '浏览历史' } },
    { path: '/board', component: () => import('./views/BoardPage.vue'), meta: { title: '留言板' } },
    { path: '/admin', component: () => import('./views/AdminPage.vue'), meta: { title: '管理后台', bare: true } },
    { path: '/user', component: () => import('./views/UserCenterPage.vue'), meta: { title: '用户中心' } },
  ],
  scrollBehavior(to, from, saved) {
    if (saved) return saved
    if (to.path === from.path && to.query.page === from.query.page) return false
    return { top: 0 }
  },
})

// 链接可以用 ?v=ICLR-2025 指明论文所在的卷。要等跳转确认后再换卷：
// 提前换的话，还没离开的旧论文页会拿旧编号去新卷里找，找不到就把这次跳转取消掉
router.afterEach((to, _from, failure) => {
  if (failure) return
  const vol = parseVolume(to.query.v)
  if (vol) usePapersStore().setVolume(vol.conf, vol.year)
  document.title = `${to.meta.title} · Paper Insight`
})

// 页面切换：旧页淡出、新页淡入；点开论文时，列表里的题目直接放大成详情页的标题
const calm = matchMedia('(prefers-reduced-motion: reduce)')
let clicked: HTMLElement | null = null
addEventListener('click', e => { clicked = (e.target as HTMLElement).closest?.('.row')?.querySelector<HTMLElement>('.vt-source') || null }, true)
let settle: (() => void) | null = null
router.beforeResolve((to, from) => {
  if (to.path === from.path || !from.matched.length || calm.matches || document.hidden || !document.startViewTransition) return
  // 从论文页或星图点开另一篇时，页面上已有一个大标题占着这个名字；重名会让浏览器取消整个过渡，所以先让它让位
  const source = to.path.startsWith('/paper/') ? clicked : null
  const renamed = source ? [source, ...document.querySelectorAll<HTMLElement>('.vt-title')] : []
  renamed.forEach(el => { el.style.viewTransitionName = el === source ? 'paper-title' : 'none' })
  clicked = null
  return new Promise<void>(go => {
    const vt = document.startViewTransition(() => new Promise<void>(done => {
      // 旧画面已经截好，还原名字：大标题的元素可能会留给下一篇继续用
      renamed.forEach(el => { el.style.viewTransitionName = '' })
      settle = done
      setTimeout(done, 700) // 导航被中断时不要一直冻结画面
      go()
    }))
    vt.ready.catch(() => {})
    vt.finished.catch(() => {})
  })
})
router.afterEach(async to => {
  const done = settle
  settle = null
  if (!done) return
  // 目标卷已在内存里时等它就位，直接过渡到论文页；还要下载就不等，先过渡到加载画面
  if (to.meta.data) await Promise.race([usePapersStore().ensureLoaded(), new Promise(r => setTimeout(r, 120))])
  await nextTick()
  done()
})

countVisits(router)

export default router
