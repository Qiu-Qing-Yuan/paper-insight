<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Paper } from '../types'
import { fmt, tierOf, venueLabel } from '../conf'
import type { Tier } from '../conf'

// 论文版图：一个点就是一篇论文。按一级方向分行，行内先按层级、再按细分方向排列
const props = defineProps<{ papers: Paper[]; focusTier: Tier | null }>()
const emit = defineEmits<{ open: [paper: Paper]; category: [name: string] }>()

const box = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const probes = ref<HTMLElement[]>([])
const width = ref(0)

const groups = computed(() => {
  const byCat = new Map<string, Paper[]>()
  const subCount: Record<string, number> = {}
  for (const p of props.papers) {
    const c = p.category || '其他'
    const bucket = byCat.get(c)
    if (bucket) bucket.push(p)
    else byCat.set(c, [p])
    const s = p.subcategory || ''
    subCount[s] = (subCount[s] || 0) + 1
  }
  return [...byCat.entries()]
    // 「其他」是未归类的兜底项，无论多大都放最后
    .sort((a, b) => Number(a[0] === '其他') - Number(b[0] === '其他') || b[1].length - a[1].length)
    .map(([name, list]) => ({
      name,
      dots: list
        .map(paper => ({ paper, tier: tierOf(paper.venue) }))
        .sort((a, b) => a.tier - b.tier
          || subCount[b.paper.subcategory || ''] - subCount[a.paper.subcategory || '']
          || (a.paper.subcategory || '').localeCompare(b.paper.subcategory || '')),
    }))
})

const layout = computed(() => {
  const narrow = width.value < 640
  const pitch = narrow ? 7 : 9
  const x0 = narrow ? 0 : 156
  const cols = Math.max(1, Math.floor((width.value - x0) / pitch))
  let y = 0
  const rows = groups.value.map(g => {
    const labelY = y
    if (narrow) y += 26
    const lines = Math.ceil(g.dots.length / cols)
    const row = { ...g, labelY, y, h: lines * pitch }
    y += Math.max(row.h, narrow ? 0 : 24) + (narrow ? 14 : 13)
    return row
  })
  return { rows, pitch, x0, cols, height: y, r: pitch * 0.37 }
})

const hover = ref<{ paper: Paper; tier: Tier; x: number; y: number } | null>(null)
let reveal = 1
let raf = 0

function draw() {
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx || !width.value) return
  const { rows, pitch, x0, cols, height, r } = layout.value
  const dpr = window.devicePixelRatio || 1
  const w = Math.round(width.value * dpr), h = Math.round(height * dpr)
  if (el.width !== w || el.height !== h) { el.width = w; el.height = h }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width.value, height)

  const colors = probes.value.map(p => getComputedStyle(p).backgroundColor)
  const sub = hover.value?.paper.subcategory
  const cat = hover.value?.paper.category

  // 同色的点合并成一条路径，数千个点只需要几次填充
  const paths = new Map<string, Path2D>()
  for (const row of rows) {
    for (let i = 0; i < row.dots.length; i++) {
      const col = i % cols
      if (col / cols > reveal) continue
      const d = row.dots[i]
      const dim = (props.focusTier && d.tier !== props.focusTier) || (sub && (d.paper.subcategory !== sub || row.name !== cat))
      const key = `${d.tier}${dim ? '-' : '+'}`
      let path = paths.get(key)
      if (!path) paths.set(key, path = new Path2D())
      const cx = x0 + col * pitch + pitch / 2
      const cy = row.y + Math.floor(i / cols) * pitch + pitch / 2
      path.moveTo(cx + r, cy)
      path.arc(cx, cy, d.tier === 4 ? r - 0.5 : r, 0, Math.PI * 2)
    }
  }
  for (const [key, path] of paths) {
    const tier = Number(key[0])
    ctx.globalAlpha = key[1] === '-' ? 0.2 : 1
    if (tier === 4) {
      ctx.strokeStyle = colors[3]
      ctx.lineWidth = 1.1
      ctx.stroke(path)
    } else {
      ctx.fillStyle = colors[tier - 1]
      ctx.fill(path)
    }
  }
  ctx.globalAlpha = 1
  if (hover.value) {
    ctx.beginPath()
    ctx.arc(hover.value.x, hover.value.y, pitch * 0.72, 0, Math.PI * 2)
    ctx.strokeStyle = getComputedStyle(el).color
    ctx.lineWidth = 2
    ctx.stroke()
  }
}

function play() {
  cancelAnimationFrame(raf)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { reveal = 1; return draw() }
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / 900)
    reveal = 1 - Math.pow(1 - t, 3)
    draw()
    if (t < 1) raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
}

function hit(e: PointerEvent | MouseEvent) {
  const { rows, pitch, x0, cols } = layout.value
  const rect = canvas.value!.getBoundingClientRect()
  const x = e.clientX - rect.left - x0
  const y = e.clientY - rect.top
  const col = Math.floor(x / pitch)
  if (x < 0 || col >= cols) return null
  const row = rows.find(r => y >= r.y && y < r.y + r.h)
  if (!row) return null
  const line = Math.floor((y - row.y) / pitch)
  const dot = row.dots[line * cols + col]
  return dot ? { ...dot, x: x0 + col * pitch + pitch / 2, y: row.y + line * pitch + pitch / 2 } : null
}

function setHover(next: typeof hover.value) {
  if (next?.paper === hover.value?.paper) return
  hover.value = next
  draw()
}

let lastPointer = 'mouse'
function onMove(e: PointerEvent) {
  lastPointer = e.pointerType
  if (e.pointerType === 'mouse') setHover(hit(e))
}
function onClick(e: MouseEvent) {
  const dot = hit(e)
  if (!dot) return setHover(null)
  // 触屏没有悬停：第一次点按显示题目，再点同一个点才打开
  if (lastPointer !== 'mouse' && hover.value?.paper !== dot.paper) return setHover(dot)
  emit('open', dot.paper)
}

const tipStyle = computed(() => {
  if (!hover.value) return {}
  const w = Math.min(320, width.value)
  return {
    width: w + 'px',
    left: Math.max(0, Math.min(hover.value.x - w / 2, width.value - w)) + 'px',
    top: hover.value.y + 14 + 'px',
  }
})

let resize: ResizeObserver | null = null
let themeWatch: MutationObserver | null = null
onMounted(async () => {
  width.value = box.value!.clientWidth
  resize = new ResizeObserver(() => { width.value = box.value?.clientWidth || 0 })
  resize.observe(box.value!)
  // 换主题时布面色有过渡动画，结束后按最终颜色重画
  themeWatch = new MutationObserver(() => { draw(); setTimeout(draw, 500) })
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  await nextTick()
  play()
  setTimeout(draw, 950)
})
onUnmounted(() => {
  cancelAnimationFrame(raf)
  resize?.disconnect()
  themeWatch?.disconnect()
})
watch([layout, () => props.focusTier], () => { hover.value = null; draw() }, { flush: 'post' })
</script>

<template>
  <div ref="box" class="pf" :style="{ height: layout.height + 'px' }" @pointerleave="setHover(null)">
    <i v-for="t in 4" :key="t" ref="probes" class="probe" :data-tier="t"></i>
    <canvas ref="canvas" role="img" :aria-label="`${fmt(papers.length)} 篇论文按研究方向排列的点阵图，完整数据见下方方向目录`" @pointermove="onMove" @pointerdown="e => lastPointer = e.pointerType" @click="onClick"></canvas>
    <button v-for="r in layout.rows" :key="r.name" class="cat" :style="{ top: r.labelY + 'px' }" @click="emit('category', r.name)">
      <span>{{ r.name }}</span><span class="num">{{ fmt(r.dots.length) }}</span>
    </button>
    <div v-if="hover" class="tip" :style="tipStyle">
      <strong>{{ hover.paper.title }}</strong>
      <span class="tier-tag"><i class="swatch" :data-tier="hover.tier"></i>{{ venueLabel(hover.paper.venue) }}<em>{{ hover.paper.subcategory }}</em></span>
    </div>
  </div>
</template>

<style scoped>
.pf { position: relative; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; color: var(--ink); cursor: pointer; }
.probe { position: absolute; width: 0; height: 0; background: var(--tier); }
.cat { position: absolute; left: 0; width: 144px; display: flex; justify-content: space-between; gap: 8px; padding: 0 0 1px; font-size: 14px; line-height: 20px; color: var(--ink-2); border-bottom: 1px solid transparent; }
.cat:hover { color: var(--c-t); border-color: currentColor; }
.cat .num { color: var(--ink); font-weight: 600; }
.tip { position: absolute; z-index: 5; pointer-events: none; padding: 12px 14px; background: var(--raised); border: 1px solid var(--line-2); border-radius: var(--r); box-shadow: var(--shadow); }
.tip strong { display: block; font-family: var(--serif); font-size: 16px; font-weight: 600; line-height: 1.35; margin-bottom: 6px; }
.tip em { font-style: normal; font-weight: 400; margin-left: 8px; }
@media (max-width: 760px) { .cat { width: auto; justify-content: flex-start; } }
</style>
