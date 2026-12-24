// 区域名标签：DOM 元素，由引擎每帧定位；空间不够时让论文多的区域优先
import type { StarEngine } from './engine'
import { WORLD } from './engine'

interface Label { el: HTMLElement; i: number; w: number; h: number; a: number; on: boolean; prio: number }

export class Labels {
  show = true
  /** 只显示这些区域（下标集合）；null 表示不限 */
  only: Set<number> | null = null
  /** 需要避开的矩形（画布像素） */
  avoid: { x: number; y: number; w: number; h: number }[] = []
  private items: Label[]

  constructor(private host: HTMLElement, private engine: StarEngine, onPick?: (region: number) => void) {
    this.items = engine.atlas.regions.map((r, i) => {
      const el = document.createElement(onPick ? 'button' : 'span')
      el.className = 'star-label'
      el.dataset.size = r.n > 800 ? '1' : r.n > 450 ? '2' : '3'
      el.textContent = r.name
      if (onPick) {
        el.tabIndex = -1 // 键盘用户从「星区目录」进入，避免 72 个跳动的焦点
        el.addEventListener('click', () => onPick(i))
      } else el.setAttribute('aria-hidden', 'true')
      el.style.opacity = '0'
      host.append(el)
      return { el, i, w: 0, h: 0, a: 0, on: false, prio: r.n }
    })
    this.measure()
    document.fonts?.ready.then(() => this.measure())
  }

  private measure() {
    for (const l of this.items) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight }
  }

  update(dt: number) {
    const { engine: e, items } = this
    const { width: W, height: H } = e
    const placed = [...this.avoid]
    const max = Math.max(5, Math.min(40, Math.round((W * H) / 62000 * Math.pow(27 / e.cam.d, .8))))
    let n = 0
    const z = e.sheetZ(2)
    for (const l of [...items].sort((a, b) => b.prio * (b.on ? 1.4 : 1) - a.prio * (a.on ? 1.4 : 1))) {
      const r = e.atlas.regions[l.i]
      const [x, y, w] = e.project(r.x * WORLD, r.y * WORLD, z)
      const box = { x: x - l.w / 2 - 8, y: y - l.h / 2 - 3, w: l.w + 16, h: l.h + 6 }
      l.on = this.show && w > .1 && n < max && (!this.only || this.only.has(l.i))
        && box.x > 0 && box.y > 0 && box.x + box.w < W && box.y + box.h < H
        && !placed.some(p => box.x < p.x + p.w && p.x < box.x + box.w && box.y < p.y + p.h && p.y < box.y + box.h)
      if (l.on) { placed.push(box); n++ }
      const a = l.a + ((l.on ? 1 : 0) - l.a) * Math.min(1, dt * 6)
      if (a < .01 && l.a < .01) { if (l.a) { l.a = 0; l.el.style.opacity = '0'; l.el.style.pointerEvents = 'none' } continue }
      l.a = a
      l.el.style.opacity = a.toFixed(3)
      l.el.style.pointerEvents = l.on ? '' : 'none'
      l.el.style.transform = `translate(${(x - l.w / 2).toFixed(1)}px, ${(y - l.h / 2).toFixed(1)}px)`
    }
  }

  dispose() { this.host.replaceChildren() }
}
