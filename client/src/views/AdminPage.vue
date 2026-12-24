<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ask, desk, setKeeper, whoami } from '../desk/api'
import { log } from '../desk/visits'
import { setNight } from '../ui'
import AppIcon from '../components/AppIcon.vue'
import DeskGate from '../components/desk/DeskGate.vue'
import DeskLive from '../components/desk/DeskLive.vue'
import DeskVisits from '../components/desk/DeskVisits.vue'
import DeskInbox from '../components/desk/DeskInbox.vue'
import DeskContent from '../components/desk/DeskContent.vue'
import DeskSettings from '../components/desk/DeskSettings.vue'

// 管理后台。没有登录时只看得到登录页；数据接口在服务器上另有校验
const route = useRoute()
const router = useRouter()
const TABS = [['live', '现场', DeskLive], ['visits', '访客', DeskVisits], ['inbox', '留言', DeskInbox], ['content', '内容', DeskContent], ['settings', '设置', DeskSettings]] as const
const tab = computed(() => TABS.find(t => t[0] === route.query.tab) || TABS[0])
const go = (name: string) => router.replace({ query: name === 'live' ? {} : { tab: name } })

const state = ref<'loading' | 'ready' | 'off'>('loading')
const problem = ref('')
async function check() {
  try { await whoami(); state.value = 'ready' } catch (e: any) { state.value = 'off'; problem.value = e.message }
}
async function leave() {
  try { await ask('logout', {}) } catch { /* 断网时也当作退出 */ }
  setKeeper(false)
  if (desk.me) desk.me.user = null
  log.list = []; log.before = []
}
onMounted(() => { setNight(true); check() })
onUnmounted(() => setNight(false))
</script>

<template>
  <div class="desk" data-theme="dark">
    <DeskGate v-if="state !== 'ready' || !desk.me?.user" :state="state" :problem="problem" @retry="check" />
    <template v-else>
      <header class="bar">
        <router-link to="/" class="brand"><span class="mark" aria-hidden="true"><i data-conf="ACL"></i><i data-conf="ICML"></i><i data-conf="ICLR"></i></span><span>管理后台</span></router-link>
        <nav aria-label="后台">
          <button v-for="[id, name] in TABS" :key="id" :aria-current="tab[0] === id ? 'page' : undefined" @click="go(id)">{{ name }}<b v-if="id === 'inbox' && desk.unread" class="num" :aria-label="`${desk.unread} 条未读`">{{ desk.unread }}</b></button>
        </nav>
        <div class="who"><span>{{ desk.me.user }}</span><button @click="leave">退出</button></div>
        <router-link to="/" class="icon-btn home" aria-label="回到网站" title="回到网站"><AppIcon name="home" /></router-link>
      </header>
      <component :is="tab[2]" />
    </template>
  </div>
</template>

<style scoped>
.desk { min-height: 100dvh; color: var(--ink); background: #060a0b; --edge: rgb(255 255 255 / .1); --pane: rgb(12 19 20 / .94); }
.bar { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 34px; height: 60px; padding: 0 28px; background: #060a0b; border-bottom: 1px solid var(--edge); }
.brand { display: flex; align-items: center; gap: 11px; font-family: var(--serif); font-size: 18px; font-weight: 700; white-space: nowrap; }
.mark { display: flex; align-items: flex-end; gap: 1.5px; width: 22px; height: 24px; }
.mark i { flex: 5; height: 82%; background: var(--cloth); border-radius: 1px 1px 0 0; }
.mark i:nth-child(2) { flex: 8; height: 100%; }
.mark i:nth-child(3) { flex: 4; height: 70%; }
nav { display: flex; align-self: stretch; gap: 4px; }
nav button { position: relative; padding: 0 15px; font-size: 15px; font-weight: 550; color: var(--ink-2); transition: color .15s; }
nav button:hover { color: var(--ink); }
nav button[aria-current] { color: #fff; font-weight: 680; }
nav button::after { content: ''; position: absolute; left: 15px; right: 15px; bottom: -1px; height: 3px; background: #fff; transform: scaleX(0); transition: transform .3s var(--ease); }
nav button[aria-current]::after { transform: none; }
nav b { display: inline-block; min-width: 20px; margin-left: 6px; padding: 0 6px; border-radius: 10px; background: #ff8a3d; color: #160a02; font-size: 12.5px; line-height: 20px; text-align: center; }
.who { margin-left: auto; display: flex; gap: 14px; font-size: 14px; color: var(--ink-2); white-space: nowrap; }
.who button { color: var(--ink); text-decoration: underline; text-decoration-color: rgb(255 255 255 / .35); text-underline-offset: 4px; }
.who button:hover { text-decoration-color: #fff; }
.home { margin: 0 -9px 0 -20px; }
@media (max-width: 760px) {
  .bar { gap: 0; height: 96px; padding: 0 12px; flex-wrap: wrap; align-content: stretch; }
  .brand { height: 48px; flex: 1; font-size: 16px; }
  .home { margin: 0 0 0 6px; }
  nav { order: 5; width: 100%; height: 48px; justify-content: space-between; }
  nav button { padding: 0 11px; }
  nav button::after { left: 9px; right: 9px; }
}
</style>
