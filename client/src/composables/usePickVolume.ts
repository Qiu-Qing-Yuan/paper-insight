import { useRoute, useRouter } from 'vue-router'
import { usePapersStore } from '../stores/papers'

/** 用户主动换卷：旧卷的筛选条件和论文在新卷里不成立，需要一并离开 */
export function usePickVolume() {
  const store = usePapersStore()
  const route = useRoute()
  const router = useRouter()

  return function pick(conf: string, year: number) {
    store.setVolume(conf, year)
    if (route.path.startsWith('/paper/')) router.push('/papers')
    else if (Object.keys(route.query).length) router.replace({ query: {} })
  }
}
