<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { indexOfKey, loadAtlas, loadTitles, searchAtlas } from '../../atlas/data'
import type { Atlas, Titles } from '../../atlas/data'
import { HEAT, STAR } from '../../atlas/engine'
import { fmt } from '../../conf'
import type { Visit } from '../../desk/api'
import { countryName } from '../../desk/earth'
import { ago, clock, dateText, lasting, median, PAGE_NAME, papersOf, people, rhythm, series, span, tally, toCsv } from '../../desk/stats'
import type { Count } from '../../desk/stats'
import { log, RANGES, refresh } from '../../desk/visits'
import AppIcon from '../AppIcon.vue'

const atlas = shallowRef<Atlas | null>(null)
const titles = shallowRef<Titles | null>(null)
onMounted(() => {
  if (!log.stamp) refresh()
  Promise.all([loadAtlas(), loadTitles()]).then(([a, t]) => { atlas.value = a; titles.value = t }).catch(console.error)
})

/** 点某个来源、地区或设备，整页只看这一部分人 */
type Key = 'src' | 'place' | 'dev'
const filter = ref<{ key: Key; value: string } | null>(null)
const placeOf = (v: Visit) => `${countryName(v.cc)}${v.area ? ` ${v.area}` : ''}`
const match = (v: Visit) => { const f = filter.value; return !f || (f.key === 'place' ? placeOf(v) : v[f.key]) === f.value }
const pick = (key: Key, value: string) => { filter.value = filter.value?.key === key && filter.value.value === value ? null : { key, value } }
const list = computed(() => log.list.filter(match))
const before = computed(() => log.before.filter(match))
watch(() => log.stamp, () => { more.value = 20 })

const now = computed(() => people(list.value)), then = computed(() => people(before.value))
const change = computed(() => (then.value ? now.value / then.value - 1 : null))
const name = computed(() => RANGES.find(r => r[0] === log.days)![1])
const earlier = computed(() => (log.days === 1 ? '昨天同一时刻' : `再往前 ${log.days} 天`))
const chart = computed(() => series(list.value, log.from, log.now, log.days))
const ghost = computed(() => series(log.before.filter(match), log.from - log.days * 86400e3, log.now, log.days))
const top = computed(() => Math.max(4, ...chart.value.map(b => b.people), ...ghost.value.map(b => b.people)))
const at = ref(-1)
const reading = computed(() => {
  const i = at.value, b = chart.value[i]
  if (!b) return null
  return { when: log.days === 1 ? `${clock(b.t)} 到 ${clock(b.t + 3600e3)}` : dateText(b.t), n: b.people, visits: b.visits, was: ghost.value[i]?.people || 0, future: b.future }
})
const steps = computed(() => Math.ceil(chart.value.length / (chart.value.length > 40 ? 9 : 8)))

const share = (c: Count, all: Count[]) => c.n / Math.max(1, all[0]?.n || 1)
const sources = computed(() => tally(list.value.map(v => v.src)))
const hosts = computed(() => { const m: Record<string, Count[]> = {}; for (const s of sources.value.slice(0, 12)) { const h = tally(list.value.filter(v => v.src === s.name).map(v => v.host)); if (h.length > 1) m[s.name] = h.slice(0, 4) } return m })
const places = computed(() => tally(list.value.map(placeOf)))
const guessed = computed(() => list.value.some(v => v.guess))
const devices = computed(() => tally(list.value.map(v => v.dev)))
const systems = computed(() => tally(list.value.map(v => `${v.os} · ${v.br}`)))
const old = computed(() => list.value.filter(v => v.old).length / Math.max(1, list.value.length))
const stay = computed(() => median(list.value.map(lasting).filter(n => n > 0)))
const pages = computed(() => tally(list.value.flatMap(v => [...new Set(v.trail.map(s => PAGE_NAME[s.p]))])))

// ===== 读了什么 =====
const read = computed(() => tally(list.value.flatMap(papersOf)))
const paperInfo = (key: string) => {
  const a = atlas.value, t = titles.value, i = a && t ? indexOfKey(a, t, key) : -1
  const [vol, id] = [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)]
  return { title: i >= 0 ? t!.titles[i] : id, vol: vol.replace('-', ' '), conf: vol.split('-')[0], to: { path: `/paper/${encodeURIComponent(id)}`, query: { v: vol } }, region: i >= 0 ? a!.region[i] : -1 }
}
/** 每个方向在阅读里的占比，对比它在全部论文里的占比 */
const taste = computed(() => {
  const a = atlas.value
  if (!a || !titles.value) return []
  const got = new Map<string, number>(), have = new Map<string, number>()
  let sum = 0
  for (const { name, n } of read.value) { const r = paperInfo(name).region; if (r < 0) continue; const g = a.regions[r].group || a.regions[r].name; got.set(g, (got.get(g) || 0) + n); sum += n }
  if (sum < 20) return [] // 太少时比例没有意义
  for (const r of a.regions) have.set(r.group || r.name, (have.get(r.group || r.name) || 0) + r.n)
  return [...have].map(([name, n]) => ({ name, read: (got.get(name) || 0) / sum, have: n / a.n })).sort((x, y) => y.read - y.have - (x.read - x.have))
})
const widest = computed(() => Math.max(.01, ...taste.value.map(t => Math.max(t.read, t.have))))

const words = computed(() => tally(list.value.flatMap(v => [...new Set(v.trail.map(s => s.q))])).slice(0, 14))
const found = shallowRef<Record<string, number>>({})
watch([words, titles], () => {
  if (!atlas.value || !titles.value) return
  const out: Record<string, number> = {}
  for (const w of words.value) out[w.name] = searchAtlas(atlas.value, titles.value, w.name)?.total || 0
  found.value = out
}, { immediate: true })

const grid = computed(() => rhythm(list.value))
const peak = computed(() => Math.max(1, ...grid.value.flat()))
const busiest = computed(() => { let b = [0, 0]; grid.value.forEach((r, d) => r.forEach((n, h) => { if (n > grid.value[b[0]][b[1]]) b = [d, h] })); return b })
const WEEK = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

const more = ref(20)
const recent = computed(() => [...list.value].reverse().slice(0, more.value))
function save() {
  const url = URL.createObjectURL(new Blob([toCsv(list.value)], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a')
  a.href = url
  a.download = `访客-${log.demo ? '演示-' : ''}${name.value.replace(/\s/g, '')}-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const pct = (v: number, d = 0) => (v * 100).toFixed(d) + '%'
</script>

<template>
  <div class="visits">
    <div class="tools">
      <div class="seg" role="group" aria-label="时间范围"><button v-for="[n, label] in RANGES" :key="n" :aria-pressed="log.days === n" @click="log.days = n">{{ label }}</button></div>
      <button v-if="filter" class="chip" @click="filter = null">只看 {{ filter.value }}<AppIcon name="close" :size="15" /></button>
      <span v-if="log.demo" class="fake">演示数据，随机生成，不是真实访客<button @click="log.demo = false">退出演示</button></span>
      <button class="btn" :disabled="!list.length" @click="save"><AppIcon name="down" :size="16" />导出表格</button>
    </div>

    <div v-if="log.error" class="empty"><strong>没有加载成功</strong>{{ log.error }}<br><button class="btn" @click="refresh">再试一次</button></div>
    <div v-else-if="log.stamp && !log.list.length" class="empty"><strong>{{ log.days === 1 ? '今天' : '这段时间' }}还没有访客</strong>你自己登录过后台，不会被计入。<br><button class="btn" @click="log.demo = true">看看有访客时的样子</button></div>

    <div v-else-if="log.stamp" :class="{ stale: log.loading }">
      <section class="lead">
        <h1><span class="num">{{ fmt(now) }}</span> 位访客</h1>
        <p>{{ name }}<template v-if="change !== null">，比{{ earlier }}<b :style="{ color: change >= 0 ? HEAT.hot : HEAT.cold }">{{ change >= 0 ? '多' : '少' }} {{ pct(Math.abs(change)) }}</b></template>。<template v-if="sources[0]">最多的人{{ sources[0].name === '直接打开' ? '直接打开网址' : `从 ${sources[0].name} 来` }}</template><template v-if="read[0] && titles">，被读得最多的论文是《<i lang="en">{{ paperInfo(read[0].name).title }}</i>》</template>。</p>
        <p v-if="log.days > 1" class="note">访客编号每天更换，同一个人隔天再来会算作另一位。</p>
        <dl>
          <div><dt>访问次数</dt><dd class="num">{{ fmt(list.length) }}</dd></div>
          <div><dt>打开论文</dt><dd class="num">{{ fmt(read.reduce((n, r) => n + r.n, 0)) }}</dd></div>
          <div><dt>停留时间（中位数）</dt><dd class="num">{{ stay ? span(stay) : '—' }}</dd></div>
          <div><dt>以前来过</dt><dd class="num">{{ pct(old) }}</dd></div>
        </dl>
      </section>

      <section class="days" @pointerleave="at = -1">
        <div class="read" aria-live="off">
          <template v-if="reading"><b>{{ reading.when }}</b><template v-if="reading.future">还没到</template><template v-else><span class="num">{{ reading.n }}</span> 位访客，<span class="num">{{ reading.visits }}</span> 次访问</template>；上一段是 <span class="num">{{ reading.was }}</span> 位</template>
          <template v-else><i class="k now"></i>{{ name }}<i class="k was"></i>{{ earlier }}</template>
        </div>
        <div class="plot">
          <div v-for="(b, i) in chart" :key="b.t" class="col" :class="{ on: at === i }" @pointerenter="at = i">
            <i class="was" :style="{ height: `${(ghost[i]?.people || 0) / top * 100}%` }"></i>
            <i class="now" :style="{ height: `${b.people / top * 100}%` }"></i>
            <span v-if="i % steps === 0" class="num">{{ log.days === 1 ? clock(b.t) : dateText(b.t) }}</span>
          </div>
        </div>
      </section>

      <div class="three">
        <section>
          <h2>从哪里来</h2>
          <ul class="rank">
            <li v-for="s in sources.slice(0, 10)" :key="s.name"><button :aria-pressed="filter?.key === 'src' && filter.value === s.name" @click="pick('src', s.name)"><i :style="{ width: pct(share(s, sources), 1) }"></i><span>{{ s.name }}</span><b class="num">{{ fmt(s.n) }}</b></button><small v-if="hosts[s.name]">{{ hosts[s.name].map(h => `${h.name} ${h.n}`).join('，') }}</small></li>
          </ul>
        </section>
        <section>
          <h2>在哪里</h2>
          <ul class="rank">
            <li v-for="s in places.slice(0, 10)" :key="s.name"><button :aria-pressed="filter?.key === 'place' && filter.value === s.name" @click="pick('place', s.name)"><i :style="{ width: pct(share(s, places), 1) }"></i><span>{{ s.name }}</span><b class="num">{{ fmt(s.n) }}</b></button></li>
          </ul>
          <p v-if="guessed" class="note">本机运行时没有地区信息，国家按浏览器时区推测。</p>
        </section>
        <section>
          <h2>用什么看</h2>
          <ul class="rank">
            <li v-for="s in devices" :key="s.name"><button :aria-pressed="filter?.key === 'dev' && filter.value === s.name" @click="pick('dev', s.name)"><i :style="{ width: pct(share(s, devices), 1) }"></i><span>{{ s.name }}</span><b class="num">{{ pct(s.n / list.length) }}</b></button></li>
          </ul>
          <ul class="plain"><li v-for="s in systems.slice(0, 6)" :key="s.name"><span>{{ s.name }}</span><b class="num">{{ fmt(s.n) }}</b></li></ul>
        </section>
      </div>

      <div class="two">
        <section>
          <h2>读得最多的论文</h2>
          <ol v-if="read.length && titles" class="papers">
            <li v-for="r in read.slice(0, 10)" :key="r.name"><router-link :to="paperInfo(r.name).to"><i :style="{ background: STAR[paperInfo(r.name).conf] }"></i><span><b lang="en">{{ paperInfo(r.name).title }}</b><small>{{ paperInfo(r.name).vol }}</small></span><em class="num">{{ r.n }}</em></router-link></li>
          </ol>
          <p v-else-if="!read.length" class="note">还没有人打开论文。</p>
        </section>
        <section>
          <h2>访客更爱读哪些方向</h2>
          <p class="note">白点是这个方向在阅读里的占比，灰线是它在全部论文里的占比。白点在右边，说明比论文数量更受欢迎。</p>
          <ul v-if="taste.length" class="taste">
            <li v-for="t in taste" :key="t.name"><span>{{ t.name }}</span><div><u :style="{ left: pct(t.have / widest, 1) }"></u><s :style="{ left: pct(Math.min(t.have, t.read) / widest, 1), width: pct(Math.abs(t.read - t.have) / widest, 1), background: t.read > t.have ? HEAT.hot : HEAT.cold }"></s><i :style="{ left: pct(t.read / widest, 1) }"></i></div><b class="num">{{ pct(t.read) }}</b></li>
          </ul>
          <p v-else class="note">阅读还不到 20 次，暂时看不出偏好。</p>
        </section>
      </div>

      <div class="two">
        <section>
          <h2>什么时候来</h2>
          <p v-if="log.days > 1" class="note">{{ WEEK[busiest[0]] }} {{ busiest[1] }} 点最热闹，北京时间。</p>
          <table v-if="log.days > 1" class="heat">
            <tbody><tr v-for="(row, d) in grid" :key="d"><th scope="row">{{ WEEK[d] }}</th><td v-for="(n, h) in row" :key="h" :title="`${WEEK[d]} ${h} 点，${n} 次`"><i :style="{ opacity: n ? .12 + .88 * n / peak : .05 }"></i></td></tr></tbody>
            <tfoot><tr><td></td><td v-for="h in 24" :key="h" class="num">{{ (h - 1) % 6 === 0 ? h - 1 : '' }}</td></tr></tfoot>
          </table>
          <p v-else class="note">选 7 天以上，可以看出一周里哪些时段人多。</p>
          <h2 class="gap">看了哪些页面</h2>
          <ul class="plain cols"><li v-for="s in pages" :key="s.name"><span>{{ s.name }}</span><b class="num">{{ fmt(s.n) }}</b></li></ul>
        </section>
        <section>
          <h2>在站内搜了什么</h2>
          <p class="note">右边是标题里能找到的论文数。找不到的词，可能就是网站缺的内容。</p>
          <ul v-if="words.length" class="words"><li v-for="w in words" :key="w.name"><router-link :to="{ path: '/trends', query: { q: w.name } }">{{ w.name }}</router-link><b class="num">{{ w.n }} 次</b><span class="num" :class="{ miss: found[w.name] === 0 }">{{ !(w.name in found) ? '…' : found[w.name] ? `${fmt(found[w.name])} 篇` : '没有找到' }}</span></li></ul>
          <p v-else class="note">还没有人搜索。</p>
        </section>
      </div>

      <section>
        <h2>最近的访问</h2>
        <ul class="log">
          <li v-for="v in recent" :key="v.s">
            <time class="num">{{ ago(v.t, log.now) }}</time>
            <div>
              <p><b>{{ placeOf(v) }}</b>{{ v.src === '直接打开' ? '直接打开' : `从 ${v.src} 来` }}，用{{ v.dev }}<template v-if="lasting(v)">，看了 {{ span(lasting(v)) }}</template><template v-if="v.old">，以前来过</template></p>
              <p class="path"><template v-for="(s, i) in v.trail" :key="i"><span v-if="i" class="to" aria-label="然后">›</span><router-link v-if="s.paper && titles" :to="paperInfo(s.paper).to" lang="en">{{ paperInfo(s.paper).title }}</router-link><span v-else>{{ PAGE_NAME[s.p] }}<template v-if="s.q">，搜「{{ s.q }}」</template></span></template></p>
            </div>
          </li>
        </ul>
        <button v-if="list.length > more" class="btn" @click="more += 40">再看 {{ Math.min(40, list.length - more) }} 次</button>
      </section>
    </div>
    <p v-else class="note" role="status">正在读取…</p>
  </div>
</template>

<style scoped>
.visits { max-width: 1240px; margin: 0 auto; padding: 26px 28px 90px; }
.stale { opacity: .5; transition: opacity .2s .15s; }
.tools { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 14px; }
.tools > .btn { margin-left: auto; }
.chip { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 12px; background: #f2f5f3; color: #0b1011; border-radius: var(--r); font-size: 14px; font-weight: 600; }
.fake { display: inline-flex; align-items: center; gap: 12px; padding: 4px 5px 4px 13px; background: #ffb454; color: #1b1002; border-radius: var(--r); font-size: 13.5px; font-weight: 620; }
.fake button { padding: 3px 10px; background: #1b1002; color: #ffdca8; border-radius: 2px; font-weight: 620; }

.lead { margin-top: 34px; }
h1 { display: flex; align-items: baseline; gap: 14px; font-size: clamp(24px, 2.4vw, 34px); }
h1 .num { font-family: var(--ui); font-size: clamp(72px, 11vw, 158px); font-weight: 770; font-stretch: 74%; line-height: .86; letter-spacing: -.015em; }
.lead > p { max-width: 46em; margin-top: 20px; font-size: 18px; line-height: 1.7; color: #ccd6d1; }
.lead i { font-family: var(--serif); font-style: normal; color: #fff; }
dl { display: flex; flex-wrap: wrap; gap: 12px 52px; margin-top: 22px; }
dt { font-size: 14px; color: var(--ink-3); }
dd { font-size: 24px; font-weight: 660; line-height: 1.3; }

.days { margin-top: 40px; }
.read { min-height: 26px; font-size: 14.5px; color: var(--ink-2); }
.read b { margin-right: 12px; color: #fff; }
.read .num { font-weight: 680; color: #fff; }
.k { display: inline-block; width: 11px; height: 11px; margin: 0 7px 0 0; border-radius: 2px; }
.k.now { background: #ffe2ba; }
.k.was { margin-left: 20px; border: 1.5px solid #75857f; }
.plot { display: flex; height: 210px; margin-top: 10px; padding-bottom: 26px; border-bottom: 0; }
.col { position: relative; flex: 1; border-bottom: 1px solid var(--line-2); }
.col i { position: absolute; bottom: 0; border-radius: 3px 3px 0 0; transition: height .5s var(--ease); }
.col .was { left: 6%; right: 6%; border: 1.5px solid #586863; border-bottom: 0; }
.col .now { left: 18%; right: 18%; background: #ffe2ba; }
.col.on { background: rgb(255 255 255 / .06); }
.col span { position: absolute; left: 0; top: calc(100% + 6px); font-size: 12.5px; color: var(--ink-3); white-space: nowrap; }

section { min-width: 0; }
h2 { font-size: 21px; padding-bottom: 10px; border-bottom: 1px solid var(--line-2); margin: 56px 0 12px; }
h2.gap { margin-top: 38px; }
.three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 44px; }
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 56px; }
.note { font-size: 14px; color: var(--ink-3); margin: 8px 0; }

.rank button { position: relative; display: flex; align-items: center; justify-content: space-between; width: 100%; height: 36px; margin-bottom: 3px; padding: 0 10px; font-size: 14.5px; border-radius: 2px; }
.rank i { position: absolute; left: 0; top: 0; bottom: 0; background: rgb(255 226 186 / .17); border-radius: 2px; transition: width .5s var(--ease), background .15s; }
.rank button:hover i { background: rgb(255 226 186 / .3); }
.rank button[aria-pressed='true'] { color: #160d02; }
.rank button[aria-pressed='true'] i { background: #ffe2ba; }
.rank span, .rank b { position: relative; }
.rank b { font-weight: 620; }
.rank small { display: block; margin: 1px 0 8px 10px; font-size: 12.5px; color: var(--ink-3); overflow-wrap: anywhere; }
.plain { margin-top: 12px; }
.plain li { display: flex; justify-content: space-between; padding: 6px 10px; font-size: 14px; color: var(--ink-2); border-top: 1px solid var(--edge); }
.plain b { color: var(--ink); font-weight: 600; }
.cols { columns: 2; column-gap: 32px; margin-top: 0; }
.cols li { break-inside: avoid; }

.papers a { display: grid; grid-template-columns: 9px minmax(0, 1fr) auto; gap: 14px; align-items: baseline; padding: 10px 0; border-bottom: 1px solid var(--edge); }
.papers li > a > i { width: 9px; height: 9px; border-radius: 50%; }
.papers b { display: block; font-family: var(--serif); font-size: 16.5px; font-weight: 580; line-height: 1.4; }
.papers a:hover b { text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 1px; }
.papers small { font-size: 13px; color: var(--ink-3); }
.papers em { font-style: normal; font-size: 21px; font-weight: 680; }

.taste { margin-top: 14px; }
.taste li { display: grid; grid-template-columns: 7.5em minmax(0, 1fr) 40px; align-items: center; gap: 14px; height: 37px; font-size: 14.5px; }
.taste div { position: relative; height: 100%; margin-right: 8px; }
.taste u { position: absolute; top: 9px; bottom: 9px; width: 2px; margin-left: -1px; background: #82928c; }
.taste s { position: absolute; top: 50%; height: 3px; margin-top: -1.5px; }
.taste i { position: absolute; top: 50%; width: 13px; height: 13px; margin: -6.5px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 3px #060a0b; }
.taste b { text-align: right; font-weight: 620; }

.heat { width: 100%; border-collapse: separate; border-spacing: 2px; table-layout: fixed; }
.heat th { width: 42px; font-size: 13px; font-weight: 450; color: var(--ink-2); text-align: left; }
.heat td { padding: 0; font-size: 12px; color: var(--ink-3); }
.heat i { display: block; height: 23px; background: #ffc27a; border-radius: 2px; }
.heat tfoot td:first-child { width: 42px; }

.words li { display: grid; grid-template-columns: minmax(0, 1fr) auto 84px; gap: 16px; align-items: baseline; padding: 7px 0; border-bottom: 1px solid var(--edge); font-size: 14px; }
.words a { font-family: var(--serif); font-size: 18px; overflow-wrap: anywhere; }
.words a:hover { text-decoration: underline; text-underline-offset: 4px; }
.words b { font-weight: 600; }
.words span { text-align: right; color: var(--ink-3); }
.words .miss { color: #ff9d86; font-weight: 620; }

.log li { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--edge); font-size: 14.5px; }
.log time { color: var(--ink-3); }
.log b { margin-right: 10px; font-weight: 650; }
.path { margin-top: 3px; color: var(--ink-2); line-height: 1.7; }
.path a { font-family: var(--serif); font-size: 15.5px; color: #e4ebe7; text-decoration: underline; text-decoration-color: rgb(255 255 255 / .25); text-underline-offset: 3px; }
.path a:hover { text-decoration-color: #fff; }
.to { margin: 0 8px; color: var(--ink-3); }
.log + .btn { margin-top: 18px; }
@media (max-width: 860px) {
  .visits { padding: 18px 16px 70px; }
  .three, .two { grid-template-columns: minmax(0, 1fr); }
  h2 { margin-top: 40px; }
  dl { gap: 10px 32px; }
  .plot { height: 160px; }
  .log li { grid-template-columns: minmax(0, 1fr); gap: 2px; }
  .lead { margin-top: 24px; }
  .lead > p { font-size: 16.5px; overflow-wrap: anywhere; }
  .heat i { height: 16px; }
  .heat { border-spacing: 1px; }
}
</style>
