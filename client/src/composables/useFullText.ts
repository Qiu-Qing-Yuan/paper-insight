import { watch } from 'vue'
import { usePapersStore } from '../stores/papers'

/** need() 为真时把当前卷的摘要都取来；换了卷会重新取 */
export function useFullText(need: () => boolean) {
  const store = usePapersStore()
  watch(() => need() && store.ready && !store.textsReady && !store.textsBusy && !store.textsFailed, go => { if (go) store.loadTexts() }, { immediate: true })
}
