import { createApp } from 'vue'
import { createPinia } from 'pinia'
// 字体随站点一起部署，不依赖 Google Fonts；思源宋体按字符分片，只下载用到的部分
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/stix-two-text/index.css'
import '@fontsource-variable/noto-serif-sc/index.css'
import './style.css'
import router from './router'
import App from './App.vue'
import { loadSite } from './site'

loadSite()

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')
