// 区域名标签：DOM 元素，由引擎每帧定位；空间不够时让论文多的区域优先。
// 地形视角下标签立在峰顶，附带当年占比，越高的山越优先
import type { StarEngine } from './engine'
import { WORLD } from './engine'

interface Label { el: HTMLElement; pct: HTMLElement; i: number; w: number; h: number; a: number; on: boolean; prio: number; text: string }
const POLE = 22, PCT = 41 // 立杆的高度；占比数字占用的宽度

export class Labels {
  show = true
  /** 山名最多显示几个；飞行时少一些，让位给航线 */
  most = 26
  /** 只显示这些区域（下标集合）；null 表示不限 */
  only: Set<number> | null = null
  /** 需要避开的矩形（画布像素） */
  avoid: { x: number; y: number; w: number; h: number }[] = []
  private items: Label[]
  private peaks = false

  constructor(private host: HTMLElement, private engine: StarEngine, onPick?: (region: number) => void) {
    this.items = engine.atlas.regions.map((r, i) => {
      const el = document.createElement(onPick ? 'button' : 'span')
      el.className = 'star-label'
      el.dataset.size = r.n > 800 ? '1' : r.n > 450 ? '2' : '3'
      const pct = document.createElement('small')
      pct.className = 'num'
      el.append(r.name, pct)
      if (onPick) {
        el.tabIndex = -1 // 键盘用户从「星区目录」进入，避免 72 个跳动的焦点
        el.addEventListener('click', () => onPick(i))
      } else el.setAttribute('aria-hidden', 'true')
      el.style.opacity = '0'
      host.append(el)
      return { el, pct, i, w: 0, h: 0, a: 0, on: false, prio: r.n, text: '' }
    })
    this.measure()
    document.fonts?.ready.then(() => this.measure())
  }

  private measure() {
    for (const l of this.items) { l.w = l.el.offsetWidth - (l.pct.offsetWidth && l.pct.offsetWidth + 6); l.h = l.el.offsetHeight }
  }

  update(dt: number) {
    const { engine: e, items } = this
    const { width: W, height: H, era } = e
    const peaks = e.relief > .4
    if (peaks !== this.peaks) {
      this.peaks = peaks
      this.host.toggleAttribute('data-peaks', peaks)
      this.measure()
    }
    const placed = [...this.avoid]
    const max = Math.max(5, Math.min(peaks ? this.most : 40, Math.round((W * H) / 62000 * Math.pow(27 / e.cam.d, .8))))
    const extra = peaks && era !== null ? PCT : 0
    let n = 0
    const at = items.map(l => {
      const r = e.atlas.regions[l.i], top = peaks && e.summits[l.i], x = top ? top.x : r.x * WORLD, y = top ? top.y : r.y * WORLD, ground = e.groundAt(x, y)
      return { l, x, y, z: e.relief > .001 ? ground + .12 * e.relief : e.sheetZ(e.atlas.years.length - 1), prio: (peaks ? ground * 300 + 60 : l.prio) * (l.on ? 1.4 : 1) }
    }).sort((a, b) => b.prio - a.prio)
    for (const { l, x: wx, y: wy, z } of at) {
      const [x, py, w] = e.project(wx, wy, z)
      const y = py - (peaks ? l.h / 2 + POLE : 0)
      const lw = l.w + extra, box = { x: x - lw / 2 - 8, y: y - l.h / 2 - 3, w: lw + 16, h: l.h + (peaks ? POLE : 6) }
      l.on = this.show && w > .1 && n < max && (!this.only || this.only.has(l.i))
        && box.x > 0 && box.y > 0 && box.x + box.w < W && box.y + box.h < H
        && !placed.some(p => box.x < p.x + p.w && p.x < box.x + box.w && box.y < p.y + p.h && p.y < box.y + box.h)
        && (!peaks || !e.hidden(wx, wy, z + .25))
      if (l.on) { placed.push(box); n++ }
      const a = l.a + ((l.on ? 1 : 0) - l.a) * Math.min(1, dt * 6)
      if (a < .01 && l.a < .01) { if (l.a) { l.a = 0; l.el.style.opacity = '0'; l.el.style.pointerEvents = 'none' } continue }
      l.a = a
      l.el.style.opacity = a.toFixed(3)
      l.el.style.pointerEvents = l.on ? '' : 'none'
      l.el.style.transform = `translate(${(x - lw / 2).toFixed(1)}px, ${(y - l.h / 2).toFixed(1)}px)`
      if (peaks) {
        const s = e.atlas.regions[l.i].share, k = era ?? 0, f = Math.min(s.length - 2, k | 0)
        const text = era === null ? '' : ((s[f] + (s[f + 1] - s[f]) * (k - f)) * 100).toFixed(1) + '%'
        if (text !== l.text) l.pct.textContent = l.text = text
      }
    }
  }

  dispose() { this.host.replaceChildren() }
}
