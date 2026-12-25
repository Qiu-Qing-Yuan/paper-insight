<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { usePapersStore } from '../stores/papers'
import { fetchSchedules } from '../api'
import type { ScheduleEntry } from '../api'
import { CONF_FULL, fmt, parseVolume, yearSpan } from '../conf'
import { countdown, dateEnd, daysLeft, localEnd, monthDay } from '../dates'
import { usePickVolume } from '../composables/usePickVolume'
import AppIcon from '../components/AppIcon.vue'
import AtlasStory from '../components/AtlasStory.vue'
import VolumeShelf from '../components/VolumeShelf.vue'
import ScheduleLanes from '../components/ScheduleLanes.vue'
import { site } from '../site'

const pickTo = (key: string) => ({ path: `/paper/${encodeURIComponent(key.slice(key.indexOf('/') + 1))}`, query: { v: key.slice(0, key.indexOf('/')) } })

const store = usePapersStore()
const pick = usePickVolume()
const span = computed(() => new Set(store.shelf.flatMap(g => g.entries.map(e => e.year))).size || 3)

// 悬停的书优先，否则显示当前卷
const peek = ref<string | null>(null)
const peeked = computed(() => parseVolume(peek.value))
const shown = computed(() => peeked.value || { conf: store.activeConference, year: store.activeYear })

const schedules = ref<ScheduleEntry[]>([])
const scheduleState = ref<'loading' | 'ready' | 'error'>('loading')
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined

const upcoming = computed(() => schedules.value
  .flatMap(s => s.dates.map(d => ({ ...d, conf: s.conf, year: s.year })))
  .filter(d => dateEnd(d) >= now.value)
  .sort((a, b) => dateEnd(a) - dateEnd(b)))
const next = computed(() => upcoming.value[0])

const schedule = ref<HTMLElement | null>(null)
const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')
const toSchedule = () => schedule.value?.scrollIntoView({ behavior: 'auto' })
const unfold = () => window.scrollTo({ top: window.innerHeight * 1.62, behavior: smooth() })

onMounted(async () => {
  try {
    schedules.value = await fetchSchedules()
    scheduleState.value = 'ready'
    // 没有未来节点时不必每秒刷新
    if (next.value) timer = setInterval(() => { now.value = Date.now() }, 1000)
  } catch (e) {
    console.error(e)
    scheduleState.value = 'error'
  }
})
onUnmounted(() => { clearInterval(timer); clearTimeout(ahead) })

// 首页看得差不多了，先把当前卷的列表（几百 KB）取好，点进去就不用等。开了省流量模式的不取
let ahead: ReturnType<typeof setTimeout> | undefined
watch(() => store.activeKey, () => {
  clearTimeout(ahead)
  if ((navigator as any).connection?.saveData) return
  ahead = setTimeout(() => {
    store.readVolume(store.activeConference, store.activeYear).catch(() => { /* 真正打开时会再取，并说明原因 */ })
    import('./PapersPage.vue').catch(() => {})
  }, 2500)
}, { immediate: true })
</script>

<template>
  <div>
    <AtlasStory :peek="peeked">
      <div class="wrap home">
        <header class="hero">
          <h1>五个顶会，{{ yearSpan(span) }}，<br><span class="num">{{ store.shelfTotal ? fmt(store.shelfTotal) : '…' }}</span> 篇论文</h1>
          <p>每册书脊是一卷会议录，书脊越厚，论文越多。取下一册，全站就切换到那一卷。</p>
        </header>

        <VolumeShelf class="eroding" @pick="pick" @peek="k => peek = k" />

        <section class="card" :data-conf="shown.conf" aria-live="polite">
          <div class="id">
            <h2>{{ shown.conf }} <span class="num">{{ shown.year }}</span></h2>
            <p lang="en">{{ CONF_FULL[shown.conf] }}</p>
          </div>
          <p class="n"><b class="num">{{ fmt(store.paperCount(shown.conf, shown.year)) }}</b> 篇</p>
          <div class="go">
            <router-link to="/papers" class="btn btn-solid">浏览论文</router-link>
            <router-link to="/overview" class="btn">数据总览</router-link>
            <router-link to="/wordcloud" class="btn">词云</router-link>
          </div>
        </section>

        <div class="cues">
          <button class="cue" @click="unfold"><AppIcon name="down" :size="18" />把书拆开，看看里面</button>
          <button v-if="next" class="cue quiet" @click="toSchedule"><AppIcon name="clock" :size="17" />{{ next.conf }} {{ next.label }}还有 <span class="num">{{ daysLeft(next, now) }}</span> 天，看日程</button>
        </div>
      </div>
    </AtlasStory>

    <div class="wrap">
      <section v-if="site.picks.length" class="picks">
        <div class="section-head"><h2>站长推荐</h2></div>
        <ul><li v-for="p in site.picks" :key="p.key" :data-conf="p.key.split('-')[0]"><router-link :to="pickTo(p.key)"><b lang="en">{{ p.title }}</b><span v-if="p.note">{{ p.note }}</span><small>{{ p.key.slice(0, p.key.indexOf('/')).replace('-', ' ') }}</small></router-link></li></ul>
      </section>

      <section ref="schedule" class="agenda">
        <div class="section-head">
          <h2>会议日程</h2>
          <p v-if="scheduleState === 'ready' && !next">已收录的日程均已结束，暂无待办节点</p>
          <p v-else-if="next">还有 {{ upcoming.length }} 个节点</p>
        </div>

        <div v-if="next" class="next" :data-conf="next.conf">
          <div>
            <p>下一个节点</p>
            <h3>{{ next.conf }} <span class="num">{{ next.year }}</span> {{ next.label }}</h3>
            <p v-if="next.aoe">{{ monthDay(next.date) }} 23:59 AoE，即你的本地时间 {{ localEnd(next) }}</p>
            <p v-else>{{ monthDay(next.date) }}，截至当天结束</p>
          </div>
          <div class="timer num" role="timer"><b>{{ countdown(next, now).days }}</b><span>天</span><b class="clock">{{ countdown(next, now).clock }}</b></div>
          <ul v-if="upcoming.length > 1">
            <li v-for="d in upcoming.slice(1, 5)" :key="d.conf + d.year + d.label" :data-conf="d.conf"><b>{{ d.conf }}</b> {{ d.label }}<span class="num">{{ monthDay(d.date) }}，还有 {{ daysLeft(d, now) }} 天</span></li>
          </ul>
        </div>

        <ScheduleLanes v-if="scheduleState === 'ready'" :schedules="schedules" :now="now" />
        <div v-else-if="scheduleState === 'error'" class="empty"><strong>日程没有加载成功</strong>刷新页面可以重试</div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.home { padding-bottom: 32px; }
.hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px 48px; flex-wrap: wrap; margin-bottom: 22px; }
.hero h1 { font-size: clamp(34px, 4.7vw, 60px); font-weight: 800; line-height: 1.14; letter-spacing: -.01em; }
.hero h1 .num { color: var(--c-t); }
.hero p { max-width: 25em; color: var(--ink-2); padding-bottom: 8px; }

.card { display: flex; align-items: center; flex-wrap: wrap; gap: 16px 36px; margin-top: 26px; padding: 20px 24px; background: var(--surface); border: 1px solid var(--line); border-left: 8px solid var(--c); border-radius: var(--r); }
.id { flex: 1 1 320px; }
.id h2 { font-family: var(--ui); font-size: 24px; font-weight: 720; line-height: 1.2; }
.id h2 .num { font-weight: 500; }
.id p { font-family: var(--serif); font-size: 15.5px; color: var(--ink-2); margin-top: 3px; }
.n { color: var(--ink-3); }
.n b { font-size: 26px; font-weight: 680; color: var(--c-t); }
.go { display: flex; gap: 8px; flex-wrap: wrap; }

.cues { opacity: calc(1 - var(--gone, 0)); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 28px; margin-top: 18px; }
.cue { display: inline-flex; align-items: center; gap: 9px; min-height: 40px; font-size: 15px; font-weight: 600; transition: color .15s; }
.cue svg { transition: transform .3s var(--ease); }
.cue:hover { color: var(--c-t); }
.cue:not(.quiet):hover svg { transform: translateY(4px); }
.quiet { font-weight: 450; color: var(--ink-2); }

.picks { margin-bottom: 64px; }
.picks ul { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 14px; }
.picks a { display: grid; align-content: start; gap: 8px; height: 100%; padding: 18px 20px 16px; background: var(--surface); border: 1px solid var(--line); border-top: 7px solid var(--c); border-radius: var(--r); transition: border-color .15s, transform .25s var(--ease); }
.picks a:hover { border-color: var(--c); transform: translateY(-3px); }
.picks b { font-family: var(--serif); font-size: 18px; font-weight: 620; line-height: 1.38; }
.picks span { font-size: 14.5px; line-height: 1.65; color: var(--ink-2); }
.picks small { font-size: 13px; color: var(--c-t); font-weight: 600; }
.agenda { scroll-margin-top: calc(var(--bar-h) + 28px); }
.next { display: grid; grid-template-columns: 1fr auto; gap: 20px 32px; align-items: center; padding: 26px 28px; margin-bottom: 28px; background: var(--cloth); color: #fff; border-radius: var(--r); }
.next h3 { font-size: clamp(22px, 2.6vw, 30px); margin: 2px 0; }
.next p { opacity: .86; font-size: 14.5px; }
.timer { display: flex; align-items: baseline; gap: 8px; }
.timer b { font-size: clamp(44px, 6vw, 72px); font-weight: 720; font-stretch: 80%; line-height: 1; }
.timer .clock { font-size: clamp(24px, 3vw, 34px); font-weight: 500; margin-left: 6px; }
.next ul { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 6px 32px; padding-top: 16px; border-top: 1px solid rgb(255 255 255 / .35); font-size: 14px; }
.next li span { margin-left: 8px; opacity: .86; }

@media (max-width: 760px) {
  .hero { margin-bottom: 14px; }
  .card { padding: 18px; gap: 12px 24px; }
  .id { flex-basis: 100%; }
  .go { width: 100%; }
  .go .btn { flex: 1; padding: 0 8px; }
  .next { grid-template-columns: 1fr; padding: 22px 20px; }
}
</style>
