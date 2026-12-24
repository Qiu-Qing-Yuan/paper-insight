// 航线海报：用星图引擎按竖幅重新渲染一帧，再排上题目与沿途各站
import { confOf, yearOf } from './data'
import type { Titles } from './data'
import { STAR, WORLD } from './engine'
import type { StarEngine } from './engine'
import type { Flight } from './voyage'

const W = 1000, H = 1440, DPR = 1.8
const SERIF = '"STIX Two Text Variable", "Noto Serif SC Variable", "Songti SC", serif'
const UI = '"Archivo Variable", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'

/** 按词换行；最多 max 行，放不下时以省略号收尾 */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (!line || ctx.measureText(next).width <= width) line = next
    else { out.push(line); line = word }
  }
  out.push(line)
  if (out.length > max) {
    let end = out[max - 1]
    while (end && ctx.measureText(end + '…').width > width) end = end.slice(0, -1)
    return [...out.slice(0, max - 1), end.trimEnd() + '…']
  }
  return out
}

export async function makePoster(engine: StarEngine, titles: Titles, flight: Flight): Promise<Blob> {
  const { atlas } = engine, stops = flight.stops, n = stops.length - 1
  const title = `相隔 ${n} 站`
  // 中文字体按字分片加载，先确保海报用到的字都到齐
  const names = atlas.regions.map(r => r.name).join('')
  await Promise.all([
    document.fonts.load(`800 100px ${SERIF}`, title), document.fonts.load(`620 20px ${SERIF}`, names),
    document.fonts.load(`600 20px ${SERIF}`, 'Aa'), document.fonts.load(`650 20px ${UI}`, 'Aa09'),
  ]).catch(() => {})

  const rows = Math.ceil(stops.length / 2), listTop = H - 74 - rows * 74
  const out = document.createElement('canvas')
  out.width = W * DPR; out.height = H * DPR
  const ctx = out.getContext('2d')!
  engine.snapshot(W, H, DPR, flight.portrait(W / H, { top: 250, bottom: H - listTop + 40, height: H }), shot => {
    ctx.drawImage(shot, 0, 0)
    ctx.scale(DPR, DPR)
    const shade = ctx.createLinearGradient(0, 0, 0, H)
    shade.addColorStop(0, 'rgba(5,9,10,.94)'); shade.addColorStop(.13, 'rgba(5,9,10,.6)'); shade.addColorStop(.24, 'rgba(5,9,10,0)')
    shade.addColorStop((listTop - 190) / H, 'rgba(5,9,10,0)'); shade.addColorStop((listTop - 20) / H, 'rgba(5,9,10,.93)'); shade.addColorStop(1, 'rgba(5,9,10,1)')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, W, H)
    flight.draw(ctx, 1.25)

    // 山名：高的优先，互不遮挡，也不压住航线上的站点
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const taken = flight.nodes().map(([x, y]) => ({ x: x - 22, y: y - 22, w: 44, h: 44 }))
    engine.summits.map((s, i) => ({ ...s, i, z: engine.groundAt(s.x, s.y) })).sort((a, b) => b.z - a.z).slice(0, 30).forEach(s => {
      const [x, y, w] = engine.project(s.x, s.y, s.z + .1)
      ctx.font = `620 17px ${SERIF}`
      const name = atlas.regions[s.i].name, tw = ctx.measureText(name).width, box = { x: x - tw / 2 - 8, y: y - 46, w: tw + 16, h: 48 }
      if (w < .1 || box.x < 24 || box.x + box.w > W - 24 || y < 270 || y > listTop - 60 || engine.hidden(s.x, s.y, s.z + .3)) return
      if (taken.some(t => box.x < t.x + t.w && t.x < box.x + box.w && box.y < t.y + t.h && t.y < box.y + box.h)) return
      taken.push(box)
      ctx.strokeStyle = 'rgba(5,9,10,.85)'; ctx.lineWidth = 5; ctx.lineJoin = 'round'
      ctx.strokeText(name, x, y - 28)
      ctx.fillStyle = '#e9f0ed'
      ctx.fillText(name, x, y - 28)
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(x, y - 22); ctx.lineTo(x, y - 4); ctx.stroke()
    })

    ctx.textAlign = 'left'
    ctx.fillStyle = '#f4f8f6'
    ctx.font = `800 104px ${SERIF}`
    ctx.fillText(title, 52, 138)
    // 起点和终点的题目分列在标题下方
    ;[stops[0], stops[n]].forEach((i, k) => {
      const x = k ? 520 : 56
      ctx.fillStyle = STAR[confOf(atlas.vol[i])]
      ctx.fillRect(x, 172, 40, 4)
      ctx.fillStyle = '#aebab6'
      ctx.font = `600 16px ${UI}`
      ctx.fillText(k ? '到' : '从', x + 50, 180)
      ctx.fillStyle = '#f4f8f6'
      ctx.font = `600 23px ${SERIF}`
      wrap(ctx, titles.titles[i], 420, 3).forEach((l, j) => ctx.fillText(l, x, 212 + j * 29))
    })

    // 沿途各站：先左列后右列
    stops.forEach((i, k) => {
      const x = k < rows ? 56 : 520, y = listTop + (k % rows) * 74, conf = confOf(atlas.vol[i])
      ctx.beginPath(); ctx.arc(x + 13, y + 14, 12, 0, 7)
      ctx.fillStyle = '#fff'; ctx.fill()
      ctx.strokeStyle = STAR[conf]; ctx.lineWidth = 3; ctx.stroke()
      ctx.fillStyle = '#0a1011'; ctx.textAlign = 'center'
      ctx.font = `700 12px ${UI}`
      ctx.fillText(k === 0 ? '起' : k === n ? '终' : String(k), x + 13, y + 18.500)
      ctx.textAlign = 'left'
      ctx.fillStyle = '#eef3f1'
      ctx.font = `600 16.500px ${SERIF}`
      const lines = wrap(ctx, titles.titles[i], 384, 2)
      lines.forEach((l, j) => ctx.fillText(l, x + 40, y + 15 + j * 20))
      ctx.fillStyle = '#93a29d'
      ctx.font = `500 13px ${UI}`
      ctx.fillText(`${conf} ${yearOf(atlas.vol[i])}`, x + 40, y + 15 + lines.length * 20)
    })
    ctx.fillStyle = '#93a29d'
    ctx.font = `450 13.500px ${UI}`
    ctx.fillText('每一站都是上一站内容最接近的论文之一。山的高度是论文在那里的密集程度。', 56, H - 34)
    ctx.textAlign = 'right'
    ctx.fillStyle = '#eef3f1'
    ctx.font = `650 15px ${SERIF}`
    ctx.fillText('Paper Insight', W - 52, H - 34)
  })
  return new Promise((ok, no) => out.toBlob(b => (b ? ok(b) : no(new Error('海报没有生成成功'))), 'image/png'))
}
