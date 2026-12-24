<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { usePapersStore } from './stores/papers'
import { fmt } from './conf'
import AppSidebar from './components/AppSidebar.vue'
import TopBar from './components/TopBar.vue'
import CommandPalette from './components/CommandPalette.vue'
import FeedbackModal from './components/FeedbackModal.vue'
import NoticeBar from './components/NoticeBar.vue'

const store = usePapersStore()
const route = useRoute()

onMounted(() => store.loadConferences())

// 只有依赖论文数据的页面才会触发加载，首页无需下载整卷
watch([() => route.meta.data, () => store.activeKey], ([needsData]) => {
  if (needsData) store.ensureLoaded()
}, { immediate: true })

// 全站布面色跟随当前卷
watch(() => store.activeConference, conf => {
  document.documentElement.dataset.conf = conf
}, { immediate: true })
</script>

<template>
  <router-view v-if="route.meta.bare" />
  <div v-else-if="route.matched.length" class="app">
    <AppSidebar />
    <div class="col">
      <NoticeBar v-if="!route.meta.stage" />
      <TopBar />
      <main>
        <router-view v-slot="{ Component }">
          <component :is="Component" v-if="!route.meta.data || store.ready" />
          <div v-else class="wrap gate" aria-live="polite">
            <div v-if="store.error" class="empty">
              <strong>{{ store.activeConference }} {{ store.activeYear }} 没有加载成功</strong>
              {{ store.error }}
              <br><button class="btn" @click="store.reload()">重新加载</button>
            </div>
            <template v-else>
              <p>正在取出 {{ store.activeConference }} {{ store.activeYear }}<template v-if="store.paperCount(store.activeConference, store.activeYear)">，共 {{ fmt(store.paperCount(store.activeConference, store.activeYear)) }} 篇</template></p>
              <div class="pull"><i></i></div>
              <div v-for="i in 5" :key="i" class="ghost" :style="{ '--w': 88 - i * 9 + '%' }"><i></i><i></i></div>
            </template>
          </div>
        </router-view>
      </main>
    </div>
    <CommandPalette />
    <FeedbackModal />
  </div>
</template>

<style scoped>
.app { display: flex; align-items: flex-start; }
.col { flex: 1; min-width: 0; }
main { min-height: calc(100vh - var(--bar-h)); }
.gate p { font-family: var(--serif); font-size: 20px; font-weight: 600; }
.pull { height: 3px; margin: 14px 0 34px; background: var(--line); overflow: hidden; }
.pull i { display: block; width: 34%; height: 100%; background: var(--c); animation: pull 1.1s var(--ease) infinite; }
@keyframes pull { from { transform: translateX(-100%); } to { transform: translateX(300%); } }
.ghost { padding: 20px 0; border-bottom: 1px solid var(--line); }
.ghost i { display: block; height: 16px; width: var(--w); background: var(--sunken); border-radius: var(--r); }
.ghost i + i { height: 11px; width: calc(var(--w) * .5); margin-top: 12px; }
</style>
