<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { usePapersStore } from '../stores/papers'
import { useLibraryStore } from '../stores/library'
import { fmt } from '../conf'
import { ui } from '../ui'
import { setStatsOff, statsOff } from '../visit'
import AppIcon from '../components/AppIcon.vue'

const store = usePapersStore()
const library = useLibraryStore()
const visits = ref(0)

onMounted(() => {
  visits.value = parseInt(localStorage.getItem('acl_visit_count') || '0') + 1
  localStorage.setItem('acl_visit_count', String(visits.value))
})

const counted = ref(!statsOff())
function toggleStats() { counted.value = !counted.value; setStatsOff(!counted.value) }

// 清空收藏不可恢复，需要二次确认
const confirming = ref(false)
function clearFavorites() {
  if (!confirming.value) { confirming.value = true; return }
  library.clearFavorites()
  confirming.value = false
}
</script>

<template>
  <div class="wrap">
    <header class="page-head"><div><h1>用户中心</h1><p>收藏、历史和偏好都只保存在这台设备的浏览器里。</p></div></header>

    <div class="links">
      <router-link to="/favorites"><AppIcon name="star" /><span>收藏</span><b class="num">{{ library.favorites.length }}</b></router-link>
      <router-link to="/library"><AppIcon name="shelf" /><span>馆藏与导入</span><b class="num">{{ store.shelf.reduce((n, g) => n + g.entries.length, 0) }}</b></router-link>
      <router-link to="/history"><AppIcon name="clock" /><span>浏览历史</span><b class="num">{{ library.history.length }}</b></router-link>
      <router-link to="/tools"><AppIcon name="search" /><span>作者检索</span></router-link>
      <button @click="ui.feedback = true"><AppIcon name="feedback" /><span>给站长留言</span></button>
      <router-link to="/board"><AppIcon name="papers" /><span>留言板</span></router-link>
    </div>

    <div class="two">
      <section>
        <div class="section-head"><h2>数据管理</h2></div>
        <div class="row"><span>浏览历史<small>{{ library.history.length }} 条记录</small></span><button class="btn btn-sm" :disabled="!library.history.length" @click="library.clearHistory()">清空</button></div>
        <div class="row"><span>收藏<small>清空后无法恢复</small></span><button class="btn btn-sm" :disabled="!library.favorites.length" @click="clearFavorites" @blur="confirming = false">{{ confirming ? `确认清空 ${library.favorites.length} 篇` : '清空' }}</button></div>
        <div class="row"><span>访问统计<small>记录来源、地区、设备、看过的页面和论文、站内搜索词；不用 Cookie，不保存 IP</small></span><button class="btn btn-sm" :aria-pressed="counted" @click="toggleStats">{{ counted ? '不统计我' : '已关闭，重新打开' }}</button></div>
        <div class="row"><span>{{ store.activeConference }} {{ store.activeYear }} 论文数据<small>重新从服务器读取当前卷</small></span><button class="btn btn-sm" :disabled="store.loading" @click="store.reload()">{{ store.loading ? '读取中' : '重新加载' }}</button></div>
      </section>
      <section>
        <div class="section-head"><h2>关于平台</h2></div>
        <div class="row"><span>收录规模</span><span class="num">{{ store.shelf.length }} 个会议，{{ fmt(store.shelfTotal) }} 篇</span></div>
        <div class="row"><span>数据来源</span><span>各会议的官方会议录、OpenReview</span></div>
        <div class="row"><span>版本</span><span class="num">v2.0.0</span></div>
        <div class="row"><span>访问本页</span><span class="num">{{ visits }} 次</span></div>
        <div class="row"><span>站长入口</span><router-link class="link" to="/admin">管理后台</router-link></div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.links { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
.links > * { display: flex; align-items: center; gap: 12px; min-height: 64px; padding: 0 18px; background: var(--surface); border: 1px solid var(--line); border-left: 6px solid var(--c); border-radius: var(--r); font-weight: 600; transition: border-color .15s, background .15s; }
.links > *:hover { background: var(--raised); border-color: var(--c); }
.links svg { color: var(--c-t); }
.links b { margin-left: auto; font-size: 20px; }
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 48px; margin-top: 52px; }
.two .section-head { margin-bottom: 0; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 58px; padding: 8px 0; border-bottom: 1px solid var(--line); font-size: 14.5px; }
.row > :last-child:not(.btn) { color: var(--ink-2); text-align: right; }
.row small { display: block; font-size: 13px; color: var(--ink-3); }
@media (max-width: 760px) { .two { grid-template-columns: minmax(0, 1fr); gap: 40px; } }
</style>
