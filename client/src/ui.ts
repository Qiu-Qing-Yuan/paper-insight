import { reactive } from 'vue'

// 跨组件共享的界面开关
export const ui = reactive({
  palette: false,
  feedback: false,
})

/** 读者正等着看的内容。标题字体这类大文件等它到了再下载：线路慢时，同时下载会互相抢带宽 */
let first: Promise<unknown> = Promise.resolve()
export const putFirst = (job: Promise<unknown>) => { first = Promise.allSettled([first, job]) }
export const afterFirst = () => first

/** 入夜：星图占据舞台时整站切到夜间配色，离开后恢复用户自己选的主题 */
export function setNight(on: boolean) {
  const el = document.documentElement
  if (on === el.hasAttribute('data-night')) return
  el.toggleAttribute('data-night', on)
}
