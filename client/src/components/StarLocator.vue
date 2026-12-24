<script lang="ts">
import { confIndex } from '../atlas/data'
import type { Atlas } from '../atlas/data'
import { STAR } from '../atlas/engine'
import { CONF_ORDER } from '../conf'

// 底图对所有论文都一样，按尺寸缓存一次
const cache = new Map<number, HTMLCanvasElement>()
const PAD = .05
const at = (a: Atlas, i: number, size: number): [number, number] => [
  (PAD + (a.xy[i * 2] * .5 + .5) * (1 - PAD * 2)) * size,
  (PAD + (.5 - a.xy[i * 2 + 1] * .5) * (1 - PAD * 2)) * size,
]

function chart(a: Atlas, size: number) {
  const hit = cache.get(size)
  if (hit) return hit
  const sum = new Float32Array(size * size * 3)
  const tint = CONF_ORDER.map(c => [1, 3, 5].map(k => parseInt(STAR[c].slice(k, k + 2), 16) / 255))
  const gain = .8 * (size / 540) ** 2
  for (let i = 0; i < a.n; i++) {
    const [x, y] = at(a, i, size), c = tint[confIndex(a.vol[i])]
    const p = ((y | 0) * size + (x | 0)) * 3
    if (p < 0 || p + 2 >= sum.length) continue
    sum[p] += c[0] * gain; sum[p + 1] += c[1] * gain; sum[p + 2] += c[2] * gain
  }
  const el = document.createElement('canvas')
  el.width = el.height = size
  const ctx = el.getContext('2d')!, img = ctx.createImageData(size, size)
  for (let p = 0, q = 0; p < sum.length; p += 3, q += 4) {
    const L = Math.max(sum[p], sum[p + 1], sum[p + 2], 1e-5), k = (1 - Math.exp(-L * 1.5)) / L * 215
    img.data[q] = 6 + sum[p] * k; img.data[q + 1] = 10 + sum[p + 1] * k; img.data[q + 2] = 11 + sum[p + 2] * k; img.data[q + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  cache.set(size, el)
  return el
}
</script>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'

// 小星图：整张图缩在一扇窗里，标出这一篇和内容最接近的几篇
const props = defineProps<{ atlas: Atlas; index: number; near: number[] }>()
const canvas = ref<HTMLCanvasElement | null>(null)

function draw() {
  const el = canvas.value
  if (!el || !el.clientWidth) return
  const dpr = Math.min(2, devicePixelRatio || 1), size = Math.round(el.clientWidth * dpr)
  el.width = el.height = size
  const ctx = el.getContext('2d')!
  ctx.drawImage(chart(props.atlas, size), 0, 0)
  const [x, y] = at(props.atlas, props.index, size)
  ctx.lineWidth = dpr
  ctx.strokeStyle = 'rgba(255, 255, 255, .3)'
  ctx.beginPath()
  // 十字准线，中间留空
  for (const [a, b, c, d] of [[0, y, x - 12 * dpr, y], [x + 12 * dpr, y, size, y], [x, 0, x, y - 12 * dpr], [x, y + 12 * dpr, x, size]]) { ctx.moveTo(a, b); ctx.lineTo(c, d) }
  ctx.stroke()
  ctx.strokeStyle = 'rgba(255, 255, 255, .8)'
  for (const i of props.near) {
    const [a, b] = at(props.atlas, i, size)
    if (Math.hypot(a - x, b - y) < 13 * dpr) continue
    ctx.fillStyle = '#fff'
    ctx.beginPath(); ctx.arc(a, b, 2 * dpr, 0, 7); ctx.fill()
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(a, b); ctx.stroke()
  }
  ctx.fillStyle = '#fff'
  ctx.beginPath(); ctx.arc(x, y, 3.2 * dpr, 0, 7); ctx.fill()
  ctx.lineWidth = 2 * dpr
  ctx.strokeStyle = '#fff'
  ctx.beginPath(); ctx.arc(x, y, 9 * dpr, 0, 7); ctx.stroke()
}

let ro: ResizeObserver | null = null
onMounted(() => { ro = new ResizeObserver(draw); ro.observe(canvas.value!) })
onUnmounted(() => ro?.disconnect())
watch(() => props.index, draw)
</script>

<template><canvas ref="canvas" aria-hidden="true"></canvas></template>

<style scoped>canvas { display: block; width: 100%; height: 100%; }</style>
