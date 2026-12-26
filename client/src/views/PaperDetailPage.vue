<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { indexOf, loadAtlas, loadTitles, neighborsOf, stub } from '../atlas/data'
import type { Atlas, Titles } from '../atlas/data'
import { usePapersStore } from '../stores/papers'
import { useLibraryStore } from '../stores/library'
import { generateBibtex, paperLinkUrl, paperTo, relatedPapers, scholarUrl, sourcePage, SUBCATEGORY_EN } from '../utils'
import { fmt, tierOf, venueLabel, volumeKey } from '../conf'
import type { Tier } from '../conf'
import { isKeeper } from '../desk/api'
import { site } from '../site'
import AppIcon from '../components/AppIcon.vue'
import StarLocator from '../components/StarLocator.vue'
import ZhNote from '../components/ZhNote.vue'
import { autoZh, translate, zhOf } from '../zh'
import { useText } from '../texts'
import { putFirst } from '../ui'

// App.vue 保证挂载时当前卷已就绪
const store = usePapersStore()
const library = useLibraryStore()
const route = useRoute()
const router = useRouter()

const id = computed(() => String(route.params.id || ''))
const paper = computed(() => store.papers.find(p => p.id === id.value))

const { en: enText, zh: ownZh, waiting, failed, load: loadAbstract } = useText(() => paper.value)

// 星图里的位置与内容最接近的论文（跨会议、跨年份）；数据没取到时退回同细分方向的论文。
// 星图数据有 3 MB，等摘要到了再取，免得抢它的带宽
const spot = shallowRef<{ atlas: Atlas; titles: Titles; i: number; near: number[] } | null>(null)
const spotFailed = ref(false)
watch(paper, async p => {
  spot.value = null
  spotFailed.value = false
  if (!p) return
  const text = loadAbstract()
  putFirst(text)
  await text
  if (paper.value?.id !== p.id) return
  try {
    const [atlas, titles] = await Promise.all([loadAtlas(), loadTitles()])
    const i = indexOf(atlas, titles, p.id, store.activeConference, store.activeYear)
    if (i < 0) throw new Error(`星图中没有 ${p.id}`)
    const near = await neighborsOf(i)
    if (paper.value?.id === p.id) spot.value = { atlas, titles, i, near }
  } catch (e) {
    console.error(e)
    if (paper.value?.id === p.id) spotFailed.value = true
  }
}, { immediate: true })
const near = computed(() => {
  const s = spot.value
  if (s) return s.near.map(i => ({ ...stub(s.atlas, s.titles, i), note: s.atlas.regions[s.atlas.region[i]].name }))
  return paper.value && spotFailed.value ? relatedPapers(paper.value, store.papers).map(p => ({ ...p, note: p.subcategory })) : []
})
const starLink = computed(() => ({ path: '/atlas', query: { at: `${volumeKey(store.activeConference, store.activeYear)}/${id.value}` } }))
const source = computed(() => (paper.value ? sourcePage(paper.value) : null))
const bibtex = computed(() => (paper.value ? generateBibtex(paper.value) : ''))
const keeper = isKeeper()
const fav = computed(() => library.isFavorite(id.value))

const view = ref<'en' | 'zh' | 'both'>('en')
const zh = computed(() => (paper.value ? zhOf(paper.value) : null))
const zhTitle = computed(() => zh.value?.zh?.title || '')
const zhText = computed(() => ownZh.value || zh.value?.zh?.abstract || '')
// 选了要看中文、而中文还没有时才去翻译
function show(v: 'en' | 'zh' | 'both') {
  view.value = v
  if (v !== 'en' && paper.value && (!zhText.value || !zhTitle.value)) translate(paper.value)
}
watch(autoZh, on => { if (on && view.value === 'en') show('both') })

// 同细分方向的层级构成
const peers = computed(() => {
  const n: Record<Tier, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }
  const list = store.papers.filter(p => p.subcategory === paper.value?.subcategory)
  for (const p of list) n[tierOf(p.venue)]++
  const labels = store.labels
  return {
    total: list.length,
    parts: ([1, 2, 3, 4] as Tier[]).filter(t => n[t]).map(t => ({ tier: t, label: labels[t], count: n[t] })),
  }
})

// 旧链接没有携带卷信息：到其他卷里查找
const searching = ref(false)
const notFound = ref(false)
const hiddenHere = computed(() => Object.entries(site.fixes).some(([key, f]) => f.hidden && key.slice(key.indexOf('/') + 1) === id.value))
watch([id, paper], async () => {
  notFound.value = false
  if (paper.value) {
    library.visit(paper.value)
    if (autoZh.value) show('both')
    else view.value = (paper.value.has === 3 || zhText.value) && paper.value.has !== 2 ? 'both' : 'en'
    return
  }
  // 当前卷还没就位时不算找不到；就位后本页会重新挂载
  if (!store.ready || !route.path.startsWith('/paper/')) return
  const wanted = id.value
  // 站长隐藏了的论文，不必翻遍各卷去找
  if (hiddenHere.value) { notFound.value = true; return }
  searching.value = true
  const vol = await store.locate(wanted)
  searching.value = false
  if (id.value !== wanted) return
  if (vol) router.replace({ path: route.path, query: { v: `${vol.conf}-${vol.year}` } })
  else notFound.value = true
}, { immediate: true })

const copied = ref(false)
async function copyBibtex() {
  try {
    await navigator.clipboard.writeText(bibtex.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch (e) {
    console.error('复制失败', e)
  }
}
</script>

<template>
  <div v-if="paper" class="wrap">
    <nav class="crumbs" aria-label="面包屑">
      <router-link to="/papers">论文列表</router-link><AppIcon name="right" :size="13" />
      <router-link :to="{ path: '/papers', query: { category: paper.category } }">{{ paper.category }}</router-link>
      <template v-if="paper.subcategory !== paper.category"><AppIcon name="right" :size="13" /><router-link :to="{ path: '/papers', query: { category: paper.category, subcategory: paper.subcategory } }">{{ paper.subcategory }}</router-link></template>
    </nav>

    <header class="top">
      <h1 lang="en" class="vt-title">{{ paper.title }}</h1>
      <p v-if="zhTitle && view !== 'en'" class="zh-title">{{ zhTitle }}</p>
      <p class="authors"><template v-for="(a, i) in paper.authors" :key="i"><router-link :to="{ path: '/papers', query: { search: a } }" :title="`查看 ${a} 在本卷的论文`">{{ a }}</router-link><template v-if="i < paper.authors.length - 1">, </template></template></p>
      <div class="acts">
        <a v-if="paperLinkUrl(paper)" class="btn btn-solid" :href="paperLinkUrl(paper)" target="_blank" rel="noopener">阅读 PDF<AppIcon name="external" :size="15" /></a>
        <button class="btn fav" :class="{ on: fav }" :aria-pressed="fav" @click="library.toggleFavorite(paper)"><AppIcon name="star" :size="17" />{{ fav ? '已收藏' : '收藏' }}</button>
        <router-link v-if="keeper" class="btn" :to="{ path: '/admin', query: { tab: 'content', paper: `${volumeKey(store.activeConference, store.activeYear)}/${id}` } }">修改</router-link>
        <a v-if="source" class="btn" :href="source.url" target="_blank" rel="noopener">{{ source.label }}</a>
        <a class="btn" :href="scholarUrl(paper.title)" target="_blank" rel="noopener">Google Scholar</a>
      </div>
    </header>

    <div class="cols">
      <div>
        <section>
          <div class="section-head">
            <h2>摘要</h2>
            <div class="seg" role="group" aria-label="摘要语言">
              <button :aria-pressed="view === 'both'" @click="show('both')">对照</button>
              <button :aria-pressed="view === 'en'" @click="show('en')">English</button>
              <button :aria-pressed="view === 'zh'" @click="show('zh')">中文</button>
            </div>
          </div>
          <div class="abs" :class="view">
            <template v-if="view !== 'zh'">
              <div v-if="waiting" class="blank" :class="{ busy: !failed }" aria-hidden="true"><i v-for="k in 9" :key="k"></i></div>
              <p v-else lang="en">{{ enText || '暂无英文摘要' }}</p>
            </template>
            <p v-if="view !== 'en' && (zhText || (!waiting && !enText))">{{ zhText || '暂无摘要' }}</p>
            <div v-else-if="view !== 'en'" class="blank" :class="{ busy: zh?.busy || (waiting && !failed) }" aria-hidden="true"><i v-for="k in 9" :key="k"></i></div>
          </div>
          <p v-if="failed" class="missed" role="status">摘要没有读到。<button class="link" @click="loadAbstract">再试一次</button></p>
          <ZhNote v-else-if="view !== 'en' && !waiting" :paper="paper" />
        </section>

        <section class="section">
          <div class="section-head"><h2>{{ spotFailed ? '同方向的论文' : '内容最接近的论文' }}</h2><p v-if="spot">按标题和摘要的相似度，从全部 {{ fmt(spot.atlas.n) }} 篇里找出</p></div>
          <ol class="near">
            <li v-for="p in near" :key="p.id" class="row" :data-conf="p.source"><router-link :to="paperTo(p)"><i aria-hidden="true"></i><strong class="vt-source" lang="en">{{ p.title }}</strong><span><b>{{ p.source }} <span class="num">{{ p.year }}</span></b>{{ p.note }}</span></router-link></li>
            <template v-if="!near.length"><li v-for="k in 6" :key="k" class="wait" aria-hidden="true"></li></template>
          </ol>
        </section>

        <section class="section">
          <div class="section-head">
            <h2>引用</h2>
            <button class="btn btn-sm" @click="copyBibtex"><AppIcon :name="copied ? 'check' : 'copy'" :size="15" />{{ copied ? '已复制' : '复制 BibTeX' }}</button>
          </div>
          <pre>{{ bibtex }}</pre>
        </section>
      </div>

      <aside>
        <section v-if="!spotFailed" class="locate">
          <h2>在星图里的位置</h2>
          <router-link :to="starLink" class="window" :aria-label="`在论文星图中打开，位于${spot ? spot.atlas.regions[spot.atlas.region[spot.i]].name : ''}区域`">
            <StarLocator v-if="spot" :atlas="spot.atlas" :index="spot.i" :near="spot.near" />
          </router-link>
          <p v-if="spot">位于「{{ spot.atlas.regions[spot.atlas.region[spot.i]].name }}」<router-link :to="starLink">走进星图<AppIcon name="right" :size="13" /></router-link></p>
          <router-link :to="{ path: '/atlas', query: { from: starLink.query.at } }" class="btn launch"><AppIcon name="route" :size="17" />从这篇飞到另一篇</router-link>
        </section>
        <section>
          <h2>论文信息</h2>
          <dl>
            <dt>会议</dt><dd>{{ paper.source }} <span class="num">{{ paper.year }}</span></dd>
            <dt>类别</dt><dd class="tier-tag"><i class="swatch" :data-tier="tierOf(paper.venue)"></i>{{ venueLabel(paper.venue) }}</dd>
            <dt>一级方向</dt><dd>{{ paper.category }}</dd>
            <dt>细分方向</dt><dd>{{ paper.subcategory }}<small v-if="SUBCATEGORY_EN[paper.subcategory || '']" lang="en">{{ SUBCATEGORY_EN[paper.subcategory || ''] }}</small></dd>
            <dt>编号</dt><dd class="id">{{ paper.id }}</dd>
          </dl>
        </section>
        <section>
          <h2>{{ paper.subcategory }}，共 <span class="num">{{ fmt(peers.total) }}</span> 篇</h2>
          <div class="stack" aria-hidden="true"><i v-for="t in peers.parts" :key="t.tier" :data-tier="t.tier" :style="{ flexGrow: t.count }"></i></div>
          <ul class="keys"><li v-for="t in peers.parts" :key="t.tier" class="tier-tag"><i class="swatch" :data-tier="t.tier"></i>{{ t.label }} <span class="num">{{ fmt(t.count) }}</span></li></ul>
        </section>
      </aside>
    </div>
  </div>

  <div v-else class="wrap">
    <div v-if="searching" class="empty" role="status"><strong>正在各卷中查找这篇论文</strong>链接里没有注明所在的会议，可能需要一点时间</div>
    <div v-else-if="notFound" class="empty"><template v-if="hiddenHere"><strong>这篇论文已经不展示了</strong>站长把它从网站上撤下了<br></template><template v-else><strong>没有找到这篇论文</strong>编号 {{ id }} 不在已收录的会议录中<br></template><router-link to="/papers" class="btn">返回论文列表</router-link></div>
  </div>
</template>

<style scoped>
.crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 14px; color: var(--ink-3); margin-bottom: 20px; }
.crumbs a:hover { color: var(--c-t); text-decoration: underline; text-underline-offset: 3px; }
.top { padding-bottom: 30px; margin-bottom: 34px; border-bottom: 6px solid var(--c); }
.top h1 { font-size: clamp(27px, 3.7vw, 46px); font-weight: 650; line-height: 1.18; letter-spacing: -.008em; max-width: 24em; overflow-wrap: anywhere; }
.zh-title { margin-top: 12px; font-family: var(--serif); font-size: clamp(18px, 2vw, 25px); line-height: 1.45; color: var(--ink-2); max-width: 30em; animation: zh-in .5s var(--ease); }
@keyframes zh-in { from { opacity: 0; transform: translateY(-6px); } }
.authors { margin-top: 16px; font-family: var(--serif); font-size: 17px; line-height: 1.6; color: var(--ink-2); max-width: 74ch; }
.authors a:hover { color: var(--c-t); text-decoration: underline; text-underline-offset: 3px; }
.acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 22px; }
.fav.on { color: var(--c-t); border-color: var(--c); }
.fav.on :deep(path) { fill: currentColor; }

.cols { display: grid; grid-template-columns: minmax(0, 1fr) 270px; gap: 56px; align-items: start; }
.section-head { align-items: center; min-height: 50px; }
.abs { font-family: var(--serif); font-size: 18px; line-height: 1.68; }
.abs p { max-width: 68ch; hanging-punctuation: first; }
.abs p:not([lang]) { font-size: 16.5px; line-height: 1.95; }
.missed { margin-top: 18px; font-size: 14px; color: var(--ink-3); }
.blank { display: grid; align-content: start; gap: 17px; padding-top: 9px; }
/* 没有在读取就不占位，否则失败后看着像还在加载 */
.blank:not(.busy) { display: none; }
.blank i { height: 13px; background: var(--sunken); border-radius: var(--r); }
.blank i:last-child { width: 46%; }
.blank.busy i { background: linear-gradient(90deg, var(--sunken) 30%, var(--line) 50%, var(--sunken) 70%) 0 0 / 300% 100%; animation: sweep 1.4s linear infinite; }
@keyframes sweep { from { background-position: 100% 0; } to { background-position: 0 0; } }
.abs.both .blank { padding-left: 32px; border-left: 1px solid var(--line); }
.abs.both { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; font-size: 16.5px; }
.abs.both p:not([lang]) { font-size: 15.5px; padding-left: 32px; border-left: 1px solid var(--line); }
pre { font-family: var(--mono); font-size: 13px; line-height: 1.65; color: var(--ink-2); background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); padding: 18px 20px; white-space: pre-wrap; overflow-wrap: anywhere; }

aside { display: grid; gap: 36px; }
aside h2 { font-size: 16px; padding-bottom: 8px; border-bottom: 1px solid var(--line-2); margin-bottom: 12px; }
dl { display: grid; grid-template-columns: 5em 1fr; gap: 8px; font-size: 14px; }
dt { color: var(--ink-3); }
dd small { display: block; font-size: 13px; color: var(--ink-3); }
dd.tier-tag { font-size: 14px; font-weight: 450; color: var(--ink); }
.id { overflow-wrap: anywhere; }
.stack { display: flex; gap: 2px; height: 14px; }
.stack i { flex-basis: 0; min-width: 3px; background: var(--tier); }
.keys { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 10px; }
.near { display: grid; grid-template-columns: 1fr 1fr; gap: 0 28px; margin-top: -16px; }
.near li { border-bottom: 1px solid var(--line); min-height: 84px; }
.near a { position: relative; display: flex; flex-direction: column; gap: 6px; height: 100%; padding: 14px 8px 14px 18px; transition: background .15s; }
.near a:hover { background: var(--surface); }
.near i { position: absolute; left: 0; top: 14px; bottom: 14px; width: 5px; border-radius: 1px; background: var(--c); transition: top .25s var(--ease), bottom .25s var(--ease); }
.near a:hover i { top: 0; bottom: 0; }
.near strong { font-family: var(--serif); font-size: 16.5px; font-weight: 600; line-height: 1.35; text-wrap: pretty; overflow-wrap: anywhere; }
.near a > span { margin-top: auto; font-size: 13px; color: var(--ink-3); }
.near b { margin-right: 10px; font-weight: 650; color: var(--c-t); }
.near .wait { background: linear-gradient(var(--sunken), var(--sunken)) 18px 18px / 70% 14px no-repeat; }
.window { display: block; aspect-ratio: 1; background: #060a0b; border-radius: var(--r-lg); overflow: hidden; }
.locate p { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 12px; margin-top: 10px; font-size: 14px; color: var(--ink-2); }
.locate p a { display: inline-flex; align-items: center; gap: 3px; font-weight: 600; color: var(--c-t); }
.launch { width: 100%; margin-top: 12px; }
.locate p a:hover { text-decoration: underline; text-underline-offset: 3px; }

@media (max-width: 1180px) { .abs.both { grid-template-columns: 1fr; gap: 20px; } .abs.both p:not([lang]) { padding: 20px 0 0; border-left: 0; border-top: 1px solid var(--line); } .abs.both .blank { padding: 20px 0 0; border-left: 0; } }
@media (max-width: 960px) { .cols { grid-template-columns: minmax(0, 1fr); gap: 44px; } .window { max-width: 420px; } }
@media (max-width: 640px) { .near { grid-template-columns: 1fr; } }
@media (max-width: 760px) { .acts .btn { flex: 1 1 calc(50% - 4px); } .abs { font-size: 17px; } }
</style>
