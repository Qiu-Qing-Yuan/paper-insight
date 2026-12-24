import { useRoute, useRouter } from 'vue-router'
import { usePapersStore } from '../stores/papers'
import { volumeKey } from '../conf'

/** 用户主动换卷：旧卷的筛选条件和论文在新卷里不成立，需要一并离开 */
export function usePickVolume() {
  const store = usePapersStore()
  const route = useRoute()
  const router = useRouter()

  return function pick(conf: string, year: number) {
    // 在论文页换卷：先离开论文页，由路由在跳转确认后换卷
    if (route.path.startsWith('/paper/')) return router.push({ path: '/papers', query: { v: volumeKey(conf, year) } })
    store.setVolume(conf, year)
    if (Object.keys(route.query).length) router.replace({ query: {} })
  }
}
