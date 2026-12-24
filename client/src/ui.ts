import { reactive } from 'vue'

// 跨组件共享的界面开关
export const ui = reactive({
  palette: false,
  feedback: false,
})

/** 入夜：星图占据舞台时整站切到夜间配色，离开后恢复用户自己选的主题 */
export function setNight(on: boolean) {
  const el = document.documentElement
  if (on === el.hasAttribute('data-night')) return
  el.toggleAttribute('data-night', on)
}
