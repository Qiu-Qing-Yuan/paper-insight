<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { useLibraryStore } from '../stores/library'
import { ui } from '../ui'
import AppIcon from './AppIcon.vue'

const route = useRoute()
const library = useLibraryStore()

const collapsed = ref(localStorage.getItem('acl_nav') === 'collapsed')
function toggle() {
  collapsed.value = !collapsed.value
  localStorage.setItem('acl_nav', collapsed.value ? 'collapsed' : 'open')
}

const main = [
  { icon: 'home', label: '首页', path: '/' },
  { icon: 'atlas', label: '论文星图', short: '星图', path: '/atlas' },
  { icon: 'river', label: '思潮之河', short: '趋势', path: '/trends' },
  { icon: 'overview', label: '数据总览', short: '总览', path: '/overview' },
  { icon: 'papers', label: '论文列表', short: '论文', path: '/papers' },
  { icon: 'cloud', label: '词云分析', short: '词云', path: '/wordcloud' },
  { icon: 'chart', label: '统计图表', short: '图表', path: '/charts' },
] as const

const mine = [
  { icon: 'star', label: '收藏', path: '/favorites' },
  { icon: 'clock', label: '历史', path: '/history' },
  { icon: 'shelf', label: '馆藏', path: '/library' },
  { icon: 'user', label: '用户中心', path: '/user' },
] as const

function isActive(path: string) {
  if (path === '/') return route.path === '/'
  if (path === '/papers') return route.path === '/papers' || route.path.startsWith('/paper/')
  return route.path === path
}
</script>

<template>
  <aside class="nav" :class="{ collapsed }">
    <router-link to="/" class="brand" aria-label="Paper Insight 首页">
      <span class="brand-mark" aria-hidden="true"><i data-conf="ACL"></i><i data-conf="ICML"></i><i data-conf="ICLR"></i></span>
      <span class="label">Paper Insight</span>
    </router-link>

    <nav class="group" aria-label="主导航">
      <router-link v-for="n in main" :key="n.path" :to="n.path" class="item" :class="{ on: isActive(n.path) }" :aria-current="isActive(n.path) ? 'page' : undefined" :aria-label="n.label" :title="collapsed ? n.label : undefined">
        <AppIcon :name="n.icon" />
        <span class="label">{{ n.label }}</span>
        <span class="label-short">{{ 'short' in n ? n.short : n.label }}</span>
      </router-link>
    </nav>

    <nav class="group mine" aria-label="个人">
      <router-link v-for="n in mine" :key="n.path" :to="n.path" class="item" :class="{ on: isActive(n.path) }" :aria-current="isActive(n.path) ? 'page' : undefined" :aria-label="n.label" :title="collapsed ? n.label : undefined">
        <AppIcon :name="n.icon" />
        <span class="label">{{ n.label }}</span>
        <span v-if="n.icon === 'star' && library.favorites.length" class="count num">{{ library.favorites.length }}</span>
      </router-link>
    </nav>

    <div class="foot">
      <button class="item" aria-label="留言" :title="collapsed ? '留言' : undefined" @click="ui.feedback = true"><AppIcon name="feedback" /><span class="label">留言</span></button>
      <button class="item" :aria-label="collapsed ? '展开侧栏' : '收起侧栏'" :aria-expanded="!collapsed" :title="collapsed ? '展开侧栏' : undefined" @click="toggle"><AppIcon name="sidebar" /><span class="label">收起侧栏</span></button>
    </div>
  </aside>
</template>

<style scoped>
.nav { position: sticky; top: 0; height: 100vh; width: var(--nav-w); flex-shrink: 0; display: flex; flex-direction: column; padding: 0 12px 14px; border-right: 1px solid var(--line); overflow: hidden auto; transition: width .3s var(--ease); }
.brand { display: flex; align-items: center; gap: 11px; height: var(--bar-h); padding: 0 9px; margin-bottom: 14px; font-family: var(--serif); font-size: 18px; font-weight: 700; white-space: nowrap; flex-shrink: 0; }
.brand-mark { display: flex; align-items: flex-end; gap: 1.5px; width: 22px; height: 24px; flex-shrink: 0; }
.brand-mark i { flex: 5; height: 82%; background: var(--cloth); border-radius: 1px 1px 0 0; }
.brand-mark i:nth-child(2) { flex: 8; height: 100%; }
.brand-mark i:nth-child(3) { flex: 4; height: 70%; }

.group { display: grid; gap: 2px; }
.mine { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--line); }
.foot { margin-top: auto; padding-top: 14px; display: grid; gap: 2px; }

.item { position: relative; display: flex; align-items: center; gap: 12px; width: 100%; height: 40px; padding: 0 10px; border-radius: var(--r); font-size: 14.5px; color: var(--ink-2); white-space: nowrap; transition: background .15s, color .15s; }
.item:hover { background: var(--sunken); color: var(--ink); }
.item.on { color: var(--ink); font-weight: 650; background: var(--surface); box-shadow: inset 4px 0 0 var(--c); }
.item.on svg { color: var(--c-t); }
.count { margin-left: auto; font-size: 13px; color: var(--ink-3); }
.label-short { display: none; }

.collapsed { width: 64px; }
.collapsed .label, .collapsed .count { display: none; }

@media (max-width: 1080px) and (min-width: 761px) {
  .nav { width: 64px; }
  .label, .count, .foot .item:last-child { display: none; }
}

/* 手机：底部标签栏，个人入口移到顶栏 */
@media (max-width: 760px) {
  .nav { position: fixed; inset: auto 0 0; width: auto; height: auto; z-index: 60; padding: 6px 8px calc(6px + env(safe-area-inset-bottom)); background: var(--surface); border-right: 0; border-top: 1px solid var(--line); overflow: visible; }
  .brand, .mine, .foot, .label { display: none; }
  .group { grid-template-columns: repeat(7, 1fr); gap: 0; }
  .item { flex-direction: column; justify-content: center; gap: 3px; height: 50px; padding: 0; font-size: 12px; }
  .label-short { display: block; }
  .item.on { background: none; box-shadow: inset 0 3px 0 -1px var(--c); }
}
</style>
