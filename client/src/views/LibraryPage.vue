<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { usePapersStore } from '../stores/papers'
import { usePickVolume } from '../composables/usePickVolume'
import { CONF_ORDER, fmt, parseVolume, volumeKey } from '../conf'
import { answerEviction, cancelImport, checkNew, fetchLibrary, importFile, importVolumes, megabytes, saveSettings, translateVolume } from '../library'
import type { Found, Library, Volume } from '../library'
import AppIcon from '../components/AppIcon.vue'

// 馆藏：每一年是一摞书，每册的厚度是这一卷的数据大小。
// 本机运行时可以检查、导入、设置；在线版本只能看
const store = usePapersStore()
const router = useRouter()
const pickVolume = usePickVolume()

const lib = ref<Library | null>(null)
const loaded = ref(false)
const problem = ref('')
const busy = ref(false)
const thisYear = new Date().getFullYear()

const job = computed(() => lib.value?.job || null)
const working = computed(() => !!job.value && ['running', 'confirm'].includes(job.value.state))

// 在线版本没有文件大小，用论文数代替厚度
const volumes = computed<Volume[]>(() => lib.value?.volumes || store.shelf.flatMap(g => g.entries.map(e => ({ conf: g.id, year: e.year, count: e.paperCount, bytes: 0 }))))
const weight = (v: { bytes: number; count: number }) => (lib.value ? v.bytes : v.count)
const total = computed(() => volumes.value.reduce((n, v) => n + v.count, 0))
const missing = computed(() => (lib.value?.found || []).filter(f => !volumes.value.some(v => v.conf === f.conf && v.year === f.year)))
const ready = computed(() => missing.value.filter(f => f.ready))

const piles = computed(() => {
  const years = [...new Set([...volumes.value.map(v => v.year), ...missing.value.map(f => f.year)])].sort((a, b) => a - b)
  const list = years.map(year => {
    const vols = volumes.value.filter(v => v.year === year)
    return {
      year, bytes: vols.reduce((n, v) => n + v.bytes, 0), count: vols.reduce((n, v) => n + v.count, 0), size: vols.reduce((n, v) => n + weight(v), 0),
      // 自下而上按书架顺序摞起来，还没有的放在最上面
      books: [...CONF_ORDER].reverse().flatMap(conf => vols.filter(v => v.conf === conf)),
      gaps: missing.value.filter(f => f.year === year),
    }
  })
  const most = Math.max(1, ...list.map(p => p.size))
  return list.map(p => ({ ...p, books: p.books.map(b => ({ ...b, h: weight(b) / most })) }))
})

// ===== 容量 =====
const cap = computed(() => lib.value?.capacity || null)
const strip = computed(() => {
  if (!cap.value) return []
  const known = piles.value.reduce((n, p) => n + p.bytes, 0)
  return [...piles.value.filter(p => p.bytes).map(p => ({ label: String(p.year), bytes: p.bytes })), { label: '星图等', bytes: Math.max(0, cap.value.used - known) }]
})
const oldest = computed(() => piles.value.find(p => p.bytes))
const limit = ref('')
watch(() => lib.value?.settings.limitMB, v => { if (v) limit.value = String(v) })

async function run(fn: () => Promise<Library>) {
  problem.value = ''
  busy.value = true
  try {
    lib.value = await fn()
    follow()
  } catch (e: any) {
    problem.value = e?.message || '没有成功'
  } finally {
    busy.value = false
  }
}
function saveLimit() {
  const n = Math.round(Number(limit.value))
  if (!lib.value || n === lib.value.settings.limitMB) return
  if (!(n >= 50)) { problem.value = '上限至少 50 MB'; limit.value = String(lib.value.settings.limitMB); return }
  run(() => saveSettings({ limitMB: n }))
}

// ===== 检查与导入 =====
const checking = ref(false)
async function check() {
  checking.value = true
  await run(checkNew)
  checking.value = false
}
const checkedAt = computed(() => {
  const at = lib.value?.checkedAt
  if (!at) return '还没有检查过'
  const min = Math.round((Date.now() - Date.parse(at)) / 60000)
  return min < 1 ? '刚刚检查过' : min < 60 ? `${min} 分钟前检查过` : min < 1440 ? `${Math.round(min / 60)} 小时前检查过` : `${Math.round(min / 1440)} 天前检查过`
})

const SCOPED = ['ACL', 'EMNLP'] // 只有这两个会议分主会和其他栏目
const manual = ref({ conf: 'NeurIPS', year: thisYear, all: true })
const chosen = ref<File | null>(null)
const years = computed(() => Array.from({ length: thisYear - 2012 }, (_, i) => thisYear - i))
const owned = computed(() => volumes.value.some(v => v.conf === manual.value.conf && v.year === manual.value.year))
watch(() => manual.value.conf, c => { manual.value.all = (lib.value?.defaultScope[c] || 'main') === 'all' })
async function submit() {
  const { conf, year, all } = manual.value
  if (chosen.value) {
    const text = await chosen.value.text()
    await run(() => importFile(conf, year, text))
  } else await run(() => importVolumes([{ conf, year, scope: SCOPED.includes(conf) ? (all ? 'all' : 'main') : undefined }]))
}
const bring = (list: Found[]) => run(() => importVolumes(list.map(({ conf, year }) => ({ conf, year }))))

// ===== 整卷翻译 =====
const zhPick = ref({ key: '', abstracts: false })
watch(volumes, v => { if (!zhPick.value.key && v.length) { const last = v[v.length - 1]; zhPick.value.key = volumeKey(last.conf, last.year) } }, { immediate: true })
const zhVol = computed(() => volumes.value.find(v => volumeKey(v.conf, v.year) === zhPick.value.key))
function translateAll() {
  const v = parseVolume(zhPick.value.key)
  if (v) run(() => translateVolume(v.conf, v.year, zhPick.value.abstracts))
}

// 有任务在跑时每秒问一次进度
let timer: ReturnType<typeof setTimeout> | undefined
function follow() {
  clearTimeout(timer)
  if (!working.value) return
  timer = setTimeout(async () => {
    const next = await fetchLibrary()
    if (next) lib.value = next
    if (!working.value) store.loadConferences()
    follow()
  }, 900)
}
const share = computed(() => (job.value?.total ? job.value.current / job.value.total : 0))
const left = computed(() => {
  const j = job.value
  if (!j || !j.total || j.current < 40) return ''
  const row = started.value
  if (!row || j.current <= row.n) return ''
  const min = (Date.now() - row.at) / (j.current - row.n) * (j.total - j.current) / 60000
  return min < 1 ? '不到 1 分钟' : `约 ${Math.round(min)} 分钟`
})
const started = ref<{ key: string; at: number; n: number } | null>(null)
watch(() => job.value && `${job.value.at}-${job.value.total}`, k => { started.value = k ? { key: k, at: Date.now(), n: job.value!.current } : null })
const leaving = computed(() => volumes.value.filter(v => job.value?.evict?.includes(v.year)))

function openAtlas() {
  // 星图数据已经换了，整页重新读取
  location.hash = '#/atlas'
  location.reload()
}
function openVolume(conf: string, year: number) {
  pickVolume(conf, year)
  router.push('/papers')
}

onMounted(async () => {
  lib.value = await fetchLibrary()
  loaded.value = true
  follow()
})
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <div class="wrap">
    <header class="page-head">
      <div>
        <h1>馆藏</h1>
        <p><span class="num">{{ fmt(total) }}</span> 篇论文，<span class="num">{{ volumes.length }}</span> 卷。每一年是一摞书，书越厚{{ lib ? '数据越大' : '论文越多' }}。</p>
      </div>
      <div v-if="lib" class="check">
        <span>{{ checkedAt }}</span>
        <button class="btn" :disabled="checking || working" @click="check"><AppIcon name="sync" :size="17" :class="{ spin: checking }" />{{ checking ? '正在查官方会议录' : '检查新论文' }}</button>
      </div>
    </header>

    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <!-- 导入进度 -->
    <section v-if="job && (working || job.endedAt)" class="job" :data-state="job.state" aria-live="polite">
      <template v-if="job.state === 'confirm'">
        <h2>放不下了，要移除 {{ job.evict!.join('、') }} 年吗？</h2>
        <p>{{ job.items[job.at].conf }} {{ job.items[job.at].year }} 还需要 {{ megabytes(job.need!) }}。移除的是：{{ leaving.map(v => `${v.conf} ${v.year}（${fmt(v.count)} 篇）`).join('、') }}。其他年份不受影响，以后可以重新导入。</p>
        <div class="row"><button class="btn btn-solid" @click="run(() => answerEviction(true))">移除并继续</button><button class="btn" @click="run(() => answerEviction(false))">不移除，取消导入</button></div>
      </template>
      <template v-else-if="job.state === 'running'">
        <h2>正在{{ job.kind === 'zh' ? '翻译' : '导入' }} {{ job.items[job.at].conf }} {{ job.items[job.at].year }}</h2>
        <div class="meter" :class="{ vague: !job.total }" role="progressbar" :aria-valuenow="job.total ? Math.round(share * 100) : undefined" aria-valuemin="0" aria-valuemax="100"><i :style="{ transform: `scaleX(${share})` }"></i></div>
        <div class="row"><p>{{ job.message }}<template v-if="job.total">，<span class="num">{{ fmt(job.current) }} / {{ fmt(job.total) }}</span></template><template v-if="left">，还要{{ left }}</template></p><button class="btn btn-sm" @click="run(cancelImport)">取消</button></div>
      </template>
      <template v-else>
        <h2>{{ job.kind === 'zh' ? '翻译' : '导入' }}{{ job.state === 'done' ? '完成' : job.state === 'cancelled' ? '已取消' : job.kind === 'zh' ? '停下了' : '没有成功' }}</h2>
        <p v-if="job.kind === 'zh'">{{ job.items[0].conf }} {{ job.items[0].year }}：译好 {{ fmt(job.current) }} / {{ fmt(job.total) }} 条<template v-if="job.state === 'error'">。{{ job.message }}，已译的都存好了，稍后可以接着译</template></p>
        <p v-for="r in job.kind === 'zh' ? [] : job.items" :key="r.conf + r.year">{{ r.conf }} {{ r.year }}：{{ r.state === 'done' ? `${fmt(r.count || 0)} 篇` : r.error || (job.state === 'cancelled' ? '已下载的部分留着，下次接着下' : '没有导入') }}</p>
        <p v-if="job.evicted">空间不够，移除了 {{ job.evicted.join('、') }} 年。</p>
        <p v-if="job.atlasError">{{ job.atlasError }}</p>
        <div v-if="job.state === 'done' && !job.kind && !job.atlasError" class="row"><button class="btn btn-solid" @click="openAtlas"><AppIcon name="atlas" :size="17" />看新的星图</button></div>
      </template>
    </section>

    <div class="piles" role="list" :style="{ '--n': piles.length }">
      <section v-for="p in piles" :key="p.year" role="listitem" class="pile">
        <div class="stack">
          <template v-for="f in p.gaps" :key="f.conf">
            <button v-if="f.ready && lib" class="gap ready" :data-conf="f.conf" :disabled="working || busy" @click="bring([f])"><b>{{ f.conf }}</b><span>导入</span></button>
            <span v-else class="gap" :data-conf="f.conf"><b>{{ f.conf }}</b><span>{{ f.ready ? '已上线' : f.error ? '没查到' : '未上线' }}</span></span>
          </template>
          <button v-for="(b, i) in p.books" :key="b.conf" class="book" :data-conf="b.conf" :style="{ '--h': b.h, '--i': p.books.length - i, '--dx': ((b.count * 7) % 9) - 4 }" :aria-label="`${b.conf} ${b.year}，${fmt(b.count)} 篇${b.bytes ? `，${megabytes(b.bytes)}` : ''}`" @click="openVolume(b.conf, b.year)">
            <b>{{ b.conf }}</b><span class="num">{{ fmt(b.count) }}</span>
          </button>
        </div>
        <h2 class="num">{{ p.year }}</h2>
        <p class="num">{{ fmt(p.count) }} 篇<template v-if="p.bytes">，{{ megabytes(p.bytes) }}</template></p>
      </section>
    </div>

    <template v-if="lib && cap">
      <section class="section">
        <div class="section-head"><h2>空间</h2><p>已用 <span class="num">{{ megabytes(cap.used) }}</span>，上限 <span class="num">{{ megabytes(cap.limit) }}</span><template v-if="cap.free !== null">，磁盘还剩 <span class="num">{{ megabytes(cap.free) }}</span></template></p></div>
        <div class="strip" role="img" :aria-label="`已用 ${megabytes(cap.used)}，上限 ${megabytes(cap.limit)}`">
          <i v-for="(s, i) in strip" :key="s.label" :style="{ flexGrow: s.bytes, '--k': i }"><span v-if="s.bytes / cap.limit > .05">{{ s.label }}</span></i>
          <i class="rest" :style="{ flexGrow: Math.max(0, cap.limit - cap.used) }"></i>
        </div>
        <div class="rules">
          <p>空间够的时候，导入新论文不会移除任何一年。放不下时才从最老的一年开始移除<template v-if="oldest">，现在最老的是 <span class="num">{{ oldest.year }}</span> 年</template>，移到刚好够为止。</p>
          <label>上限<input v-model="limit" class="field num" type="number" min="50" step="50" inputmode="numeric" @change="saveLimit">MB</label>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2>导入</h2><p>来自各会议的官方会议录</p></div>
        <div class="ways">
          <div>
            <h3>自动</h3>
            <label class="switch"><input type="checkbox" role="switch" :checked="lib.settings.auto" @change="run(() => saveSettings({ auto: ($event.target as HTMLInputElement).checked }))"><i></i>有新会议录就自动导入</label>
            <p>服务运行时每天查一次。自动导入遇到空间不够，会直接移除最老的一年，不再询问。</p>
            <template v-if="ready.length">
              <p class="fresh">可以导入：{{ ready.map(f => `${f.conf} ${f.year}${f.count ? `（${fmt(f.count)} 篇）` : ''}`).join('、') }}</p>
              <button class="btn btn-solid" :disabled="working || busy" @click="bring(ready)">{{ ready.length > 1 ? '全部导入' : '导入' }}</button>
            </template>
            <p v-else-if="missing.length" class="fresh">{{ missing.map(f => `${f.conf} ${f.year}`).join('、') }}{{ missing.some(f => f.error) ? ' 暂时没查到' : ' 的会议录还没有上线' }}</p>
          </div>
          <form @submit.prevent="submit">
            <h3>手动</h3>
            <div class="fields">
              <label>会议<select v-model="manual.conf" class="select"><option v-for="c in CONF_ORDER" :key="c">{{ c }}</option></select></label>
              <label>年份<select v-model.number="manual.year" class="select"><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select></label>
            </div>
            <label v-if="SCOPED.includes(manual.conf) && !chosen" class="switch"><input v-model="manual.all" type="checkbox" role="switch"><i></i>连同 Findings、演示、工业等栏目</label>
            <label class="file">从文件导入（可选）<input type="file" accept=".bib,.json,.xml" @change="chosen = ($event.target as HTMLInputElement).files?.[0] || null"></label>
            <p>会议录还没上线时，可以用自己下载的 .bib、.json 或 ACL Anthology 的 .xml。</p>
            <button class="btn btn-solid" :disabled="working || busy">{{ owned ? '重新导入' : '导入' }} {{ manual.conf }} {{ manual.year }}</button>
          </form>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2>中文译文</h2><p>{{ lib.engine ? `现在用 ${lib.engine}` : '翻译服务暂时用不了，十分钟后再试' }}</p></div>
        <div class="ways">
          <form @submit.prevent="translateAll">
            <label class="pickvol">把一整卷译好存下来<select v-model="zhPick.key" class="select"><option v-for="v in [...volumes].reverse()" :key="volumeKey(v.conf, v.year)" :value="volumeKey(v.conf, v.year)">{{ v.conf }} {{ v.year }}</option></select></label>
            <p v-if="zhVol?.zh">已有译文：标题 <span class="num">{{ fmt(zhVol.zh[0]) }}</span>，摘要 <span class="num">{{ fmt(zhVol.zh[1]) }}</span>，共 <span class="num">{{ fmt(zhVol.count) }}</span> 篇</p>
            <label class="switch abstracts"><input v-model="zhPick.abstracts" type="checkbox" role="switch"><i></i>连同摘要（慢得多）</label>
            <button class="btn btn-solid" :disabled="working || busy || !lib.engine">开始翻译</button>
          </form>
          <div class="how">
            <p>读论文时点「中文」就会译那一篇，不必先译整卷。整卷译好后，列表里直接显示中文题目，也能用中文搜到。</p>
            <p>Google 翻译的公开接口有次数限制，译到一半可能会停。要译很多，可以在项目根目录的 .env 里填自己的大模型接口（兼容 OpenAI 格式），再重新启动：</p>
            <pre><code>TRANSLATE_API_URL=
TRANSLATE_API_KEY=
TRANSLATE_MODEL=</code></pre>
          </div>
        </div>
      </section>
    </template>
    <section v-else-if="loaded" class="section online">
      <h2>导入要在自己的电脑上做</h2>
      <p>这里是在线版本，论文随网站更新。在电脑上运行项目后，这一页可以检查新会议录、导入论文、设置空间上限。</p>
      <pre><code>npm run install:all
npm start</code></pre>
    </section>
  </div>
</template>

<style scoped>
.check { display: flex; align-items: center; gap: 14px; color: var(--ink-3); font-size: 14px; }
.spin { animation: spin 1.1s linear infinite; }
@keyframes spin { to { transform: rotate(1turn); } }
.problem { margin-bottom: 20px; padding: 12px 16px; border: 1px solid var(--iclr-t); border-radius: var(--r); }

.job { margin-bottom: 36px; padding: 20px 24px; background: var(--sunken); border-radius: var(--r-lg); }
.job h2 { font-size: 20px; }
.job p { margin-top: 6px; color: var(--ink-2); }
.row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
.row > .btn:first-child { margin-right: 0; }
.job .row:not(:has(p)) { justify-content: flex-start; }
.row p { margin: 0; }
.meter { height: 6px; margin-top: 14px; background: var(--line); border-radius: 3px; overflow: hidden; }
.meter i { display: block; height: 100%; background: var(--ink); transform-origin: left; transition: transform .8s linear; }
.meter.vague i { transform: scaleX(.3) !important; animation: vague 1.3s var(--ease) infinite; }
@keyframes vague { from { translate: -30% 0; } to { translate: 100% 0; } }

/* 每年一摞平放的书 */
.piles { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 0 clamp(10px, 3vw, 44px); align-items: end; }
.pile { min-width: 0; }
.stack { --tall: 340px; display: flex; flex-direction: column; border-bottom: 5px solid var(--ink); padding: 0 5px; }
.book, .gap { display: flex; align-items: center; justify-content: space-between; gap: 6px; width: 100%; min-width: 0; padding: 0 clamp(8px, 1.4vw, 18px); white-space: nowrap; }
.book {
  height: max(25px, calc(var(--h) * var(--tall))); margin-top: 2px; color: #fff; border-radius: 0 3px 3px 0; translate: calc(var(--dx) * 1px) 0;
  background: linear-gradient(180deg, rgb(255 255 255 / .1), transparent 5px, transparent calc(100% - 6px), rgb(0 0 0 / .22)), repeating-linear-gradient(90deg, rgb(255 255 255 / .05) 0 1px, transparent 1px 3px), var(--cloth);
  transition: translate .35s var(--ease), filter .2s; animation: land .6s var(--ease) backwards; animation-delay: calc(var(--i) * 60ms);
}
@keyframes land { from { transform: translateY(-46px); opacity: 0; } }
.book:hover { translate: 12px 0; filter: brightness(1.09); }
.book b { font-size: clamp(13px, 1.7vw, 19px); font-weight: 680; font-stretch: 78%; }
.book span { font-size: 13px; }
.gap { height: 34px; margin-top: 2px; border: 1.5px dashed var(--line-2); border-radius: 3px; color: var(--ink-3); font-size: 13px; }
.gap b { font-weight: 600; }
.gap.ready { border-color: var(--c-t); color: var(--c-t); }
.gap.ready:hover { background: color-mix(in oklab, var(--c) 14%, transparent); }
.gap.ready span { font-weight: 650; text-decoration: underline; text-underline-offset: 3px; }
.pile h2 { margin-top: 12px; font-size: clamp(22px, 3vw, 34px); line-height: 1; }
.pile p { margin-top: 6px; font-size: 14px; color: var(--ink-3); }

.strip { display: flex; height: 38px; background: var(--sunken); border: 1px solid var(--line-2); border-radius: var(--r); overflow: hidden; }
.strip i { flex-basis: 0; display: grid; place-items: center; min-width: 0; font-style: normal; font-size: 13px; font-weight: 600; background: color-mix(in oklab, var(--ink) calc(26% + var(--k) * 11%), var(--surface)); color: var(--page); border-right: 1px solid var(--page); }
.strip .rest { background: none; border: 0; }
.rules { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px 40px; flex-wrap: wrap; margin-top: 14px; }
.rules p { flex: 1 1 380px; max-width: 44em; color: var(--ink-2); }
.rules label { display: flex; align-items: center; gap: 10px; color: var(--ink-2); }
.rules input { width: 104px; text-align: right; }

.ways { display: grid; grid-template-columns: 1fr 1fr; gap: 32px 64px; }
.ways h3 { font-size: 18px; margin-bottom: 14px; }
.ways p { margin-top: 10px; font-size: 14px; color: var(--ink-3); }
.ways .fresh { font-size: 15px; color: var(--ink); }
.ways .btn { margin-top: 16px; }
.pickvol { display: grid; gap: 6px; font-size: 14px; color: var(--ink-2); }
.ways .abstracts { margin-top: 14px; }
.how p:first-child { margin-top: 0; }
.how pre { margin-top: 14px; }
.fields { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 16px; }
.fields label, .file { display: grid; gap: 6px; font-size: 14px; color: var(--ink-2); }
.file { margin-top: 16px; }
.file input { font-size: 14px; }
.file input::file-selector-button { font: inherit; font-weight: 550; margin-right: 12px; padding: 7px 14px; border: 1px solid var(--line-2); border-radius: var(--r); background: var(--surface); color: var(--ink); cursor: pointer; }
.switch { display: flex; align-items: center; gap: 12px; cursor: pointer; }
.switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.switch i { flex-shrink: 0; width: 42px; height: 24px; padding: 3px; border-radius: 12px; background: var(--line-2); transition: background .2s; }
.switch i::after { content: ''; display: block; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .25s var(--ease); }
.switch input:checked + i { background: var(--c); }
.switch input:checked + i::after { transform: translateX(18px); }
.switch input:focus-visible + i { outline: 2px solid var(--c-t); outline-offset: 2px; }

.online h2 { font-size: 22px; }
.online p { margin: 8px 0 16px; max-width: 44em; color: var(--ink-2); }
pre { display: inline-block; padding: 14px 20px; background: var(--sunken); border-radius: var(--r); font-size: 14px; line-height: 1.8; }

@media (max-width: 760px) {
  .stack { --tall: 260px; padding: 0 3px; }
  .piles { gap: 0 8px; }
  .book, .gap { padding: 0 7px; }
  .book span, .gap span:last-child { display: none; }
  .gap.ready span:last-child { display: inline; }
  .pile p { font-size: 13px; }
  .ways { grid-template-columns: 1fr; }
  .check { width: 100%; justify-content: space-between; }
}
</style>
