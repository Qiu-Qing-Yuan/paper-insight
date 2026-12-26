import { createApp } from 'vue'
import { createPinia } from 'pinia'
// 字体随站点一起部署，不依赖 Google Fonts
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/stix-two-text/index.css'
import './style.css'
import router from './router'
import App from './App.vue'
import { loadSite } from './site'
import { usePapersStore } from './stores/papers'
import { afterFirst } from './ui'

loadSite()

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')

// 思源宋体按字符分片，规则有 30 KB，每页用到的分片有三四百 KB，星图上有 1.4 MB。先让论文数据和摘要下载完，再换上它
router.isReady().then(async () => {
  if (router.currentRoute.value.meta.data) await usePapersStore().ensureLoaded()
  await new Promise(r => setTimeout(r)) // 等页面装好，它会登记自己要先取的内容
  await afterFirst()
  import('@fontsource-variable/noto-serif-sc/index.css')
})
