<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { usePapersStore } from '../stores/papers'
import { CONF_FULL, fmt } from '../conf'
import type { Tier } from '../conf'
import { paperTo } from '../utils'
import PaperField from '../components/PaperField.vue'

const store = usePapersStore()
const router = useRouter()

const touch = matchMedia('(hover: none)').matches
const total = computed(() => store.papers.length)
const pct = (n: number) => (n / total.value * 100).toFixed(n / total.value < 0.1 ? 1 : 0) + '%'

// 层级条既是构成图，也是版图的图例与筛选器
const hovered = ref<Tier | null>(null)
const locked = ref<Tier | null>(null)
const focusTier = computed(() => hovered.value ?? locked.value)

const directory = computed(() => Object.entries(store.catSubMap)
  .map(([name, subs]) => ({
    name,
    count: store.categories[name],
    subs: Object.entries(subs).sort((a, b) => b[1] - a[1]),
  }))
  .sort((a, b) => Number(a.name === '其他') - Number(b.name === '其他') || b.count - a.count))
const maxSub = computed(() => Math.max(...Object.values(store.subcategories)))

const toCategory = (category: string) => router.push({ path: '/papers', query: { category } })
</script>

<template>
  <div class="wrap">
    <header class="page-head">
      <div>
        <h1>{{ store.activeConference }} <span class="num">{{ store.activeYear }}</span></h1>
        <p lang="en" class="full">{{ CONF_FULL[store.activeConference] }}</p>
      </div>
      <dl class="facts num">
        <div><dd>{{ fmt(total) }}</dd><dt>论文</dt></div>
        <div><dd>{{ Object.keys(store.categories).length }}</dd><dt>一级方向</dt></div>
        <div><dd>{{ Object.keys(store.subcategories).length }}</dd><dt>细分方向</dt></div>
      </dl>
    </header>

    <div class="mix" role="group" aria-label="按会议类别突出显示" @mouseleave="hovered = null">
      <button v-for="t in store.tiers" :key="t.tier" class="part" :data-tier="t.tier" :aria-pressed="locked === t.tier" :style="{ flexGrow: t.count }" @mouseenter="hovered = t.tier" @click="locked = locked === t.tier ? null : t.tier">
        <i class="fill"></i>
        <span class="lbl"><i class="swatch" :data-tier="t.tier"></i>{{ t.label }}</span>
        <span class="val num"><b>{{ fmt(t.count) }}</b> {{ pct(t.count) }}</span>
      </button>
    </div>

    <section class="section">
      <div class="section-head">
        <h2>论文版图</h2>
        <p>一个点是一篇论文，{{ touch ? '点一下看题目，再点一下打开' : '悬停看题目，点击打开' }}</p>
      </div>
      <PaperField :papers="store.papers" :focus-tier="focusTier" @open="p => router.push(paperTo(p))" @category="toCategory" />
    </section>

    <section class="section">
      <div class="section-head">
        <h2>方向目录</h2>
        <p>点击方向查看对应论文</p>
      </div>
      <div class="dir">
        <div v-for="c in directory" :key="c.name" class="cat">
          <router-link :to="{ path: '/papers', query: { category: c.name } }" class="cat-head"><h3>{{ c.name }}</h3><span class="num">{{ fmt(c.count) }}</span></router-link>
          <router-link v-for="[sub, n] in c.subs" :key="sub" :to="{ path: '/papers', query: { category: c.name, subcategory: sub } }" class="sub" :style="{ '--w': n / maxSub * 100 + '%' }"><span>{{ sub }}</span><span class="num">{{ fmt(n) }}</span></router-link>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.page-head h1 { font-family: var(--ui); font-size: clamp(40px, 6vw, 72px); font-weight: 760; font-stretch: 86%; line-height: 1; letter-spacing: -.01em; }
.page-head h1 .num { font-weight: 420; color: var(--c-t); }
.full { font-family: var(--serif); font-size: 17px; margin-top: 10px; }
.facts { display: flex; gap: 34px; }
.facts div { display: flex; flex-direction: column; }
.facts dd { font-size: 30px; font-weight: 680; line-height: 1.1; }
.facts dt { font-size: 14px; color: var(--ink-3); }

.mix { display: flex; gap: 2px; }
.part { flex-basis: 0; min-width: 92px; display: grid; gap: 2px; align-content: start; }
.fill { display: block; height: 30px; margin-bottom: 8px; background: var(--tier); transition: height .25s var(--ease), margin .25s var(--ease); }
.part:first-child .fill { border-radius: var(--r) 0 0 var(--r); }
.part:last-child .fill { border-radius: 0 var(--r) var(--r) 0; }
.part:hover .fill, .part[aria-pressed='true'] .fill { height: 38px; margin-bottom: 0; }
.lbl { display: flex; align-items: center; gap: 7px; font-size: 14px; color: var(--ink-2); white-space: nowrap; }
.part[aria-pressed='true'] .lbl { color: var(--ink); font-weight: 650; text-decoration: underline; text-underline-offset: 4px; }
.val { font-size: 14px; color: var(--ink-3); white-space: nowrap; }
.val b { font-size: 18px; font-weight: 660; color: var(--ink); }

.dir { columns: 3 260px; column-gap: 40px; }
.cat { break-inside: avoid; padding-bottom: 28px; }
.cat-head { display: flex; justify-content: space-between; align-items: baseline; padding-bottom: 6px; border-bottom: 2px solid var(--ink); margin-bottom: 4px; }
.cat-head h3 { font-size: 18px; }
.cat-head .num { font-weight: 650; }
.cat-head:hover { color: var(--c-t); border-color: var(--c); }
.sub { display: flex; justify-content: space-between; gap: 12px; padding: 6px 8px; font-size: 14px; color: var(--ink-2); background: linear-gradient(90deg, color-mix(in oklab, var(--c) 20%, transparent), color-mix(in oklab, var(--c) 20%, transparent)) no-repeat 0 0 / var(--w) 100%; border-bottom: 1px solid var(--line); transition: color .15s; }
.sub:hover { color: var(--ink); text-decoration: underline; text-decoration-color: var(--c); text-underline-offset: 4px; }
.sub .num { color: var(--ink); }

@media (max-width: 760px) {
  .facts { gap: 26px; }
  .mix { flex-wrap: wrap; gap: 14px 2px; }
  .part { min-width: 82px; }
  .sub { padding: 10px 8px; }
}
</style>
