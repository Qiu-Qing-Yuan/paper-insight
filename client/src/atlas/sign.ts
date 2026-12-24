// 天空里的年份：每个年份占一行，变化的数字像里程表一样滚动
/** 画布的宽高比（单个年份） */
export let SIGN_ASPECT = 2

export async function drawYears(years: number[]): Promise<HTMLCanvasElement> {
  const font = (px: number) => `780 condensed ${px}px "Archivo Variable", "Arial Narrow", Arial, sans-serif`
  await document.fonts.load(font(300), '0123456789').catch(() => {})
  const c = document.createElement('canvas'), ctx = c.getContext('2d')!, H = Math.min(400, Math.floor(4096 / years.length))
  ctx.font = font(500)
  // 字高占满一行的 86%，每个数字占四分之一宽
  const m = ctx.measureText('2'), px = 500 * (H * .86) / (m.actualBoundingBoxAscent || 350)
  ctx.font = font(px)
  const w = ctx.measureText('2').width * .965
  c.width = Math.ceil(w * 4); c.height = H * years.length
  SIGN_ASPECT = c.width / H
  ctx.font = font(px)
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  years.forEach((y, r) => [...String(y)].forEach((d, k) => ctx.fillText(d, (k + .5) * w, r * H + H * .93)))
  return c
}
