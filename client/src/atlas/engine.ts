// 论文星图渲染引擎（原生 WebGL2，无第三方依赖）。
// 每个粒子都是一篇论文：书架上的位置 → 星图上的位置由 morph 控制，颜色与亮度可在任意两种状态间过渡。
import { CONF_ORDER } from '../conf'
import type { Atlas } from './data'

export interface Camera {
  x: number; y: number
  /** 相机距离，越小越近 */
  d: number
  pitch: number; yaw: number
  /** 画面中心偏移（NDC），给侧边文字让位 */
  sx: number; sy: number
}

/** 夜空上的会议色：与界面布面色同色相，已按深色底重新校验色觉障碍可分辨性 */
export const STAR: Record<string, string> = { ACL: '#3faf78', EMNLP: '#b278dc', NeurIPS: '#c98f2a', ICML: '#5a90f0', ICLR: '#ea6b55' }
const CLOTH = ['#1f7a4d', '#7c4a9e', '#986809', '#2b63c0', '#b8402f']
/** 冷热色：两极 + 中性灰 */
export const HEAT = { cold: '#4d8dff', mid: '#66716e', hot: '#ff8b3d' }
const NIGHT = [0.018, 0.031, 0.035]

export const WORLD = 10
const SHEET = 7.4
const FOV = Math.tan((40 * Math.PI) / 360)

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))

const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aKind;   // 卷号, 层级
layout(location=2) in vec4 aRnd;
layout(location=3) in vec4 aFrom;   // rgb + 亮度
layout(location=4) in vec4 aTo;
uniform mat4 uVP;
uniform vec2 uShift;
uniform vec4 uBooks[15];
uniform float uPeek[15];
uniform vec3 uCloth[5];
uniform float uT, uStrata, uTime, uMix, uSize, uRef, uDpr, uAspect, uCloud;
out vec4 vCol;
out float vNear;
const float PI = 3.14159265;
void main() {
  int v = int(aKind.x + .5);
  float year = float(v % 3) - 1.;
  vec4 col = mix(aFrom, aTo, uMix);

  vec3 w = vec3(aPos * ${WORLD.toFixed(1)}, (aRnd.w - .5) * mix(1.1, .3, uStrata) + year * uStrata * ${SHEET.toFixed(1)});
  vec4 c = uVP * vec4(w, 1.);
  c.xy += uShift * c.w;
  float depth = max(c.w, .05);
  float tier = aKind.y < 1.5 ? 1.18 : aKind.y < 2.5 ? 1.04 : .9;
  float size = uSize * uDpr * tier * mix(.8, 1.75, col.a) * pow(uRef / depth, .55);
  float vis = c.w > .05 ? 1. : 0.;
  vec2 p = c.xy / depth;
  vec3 tint = col.rgb;

  if (uT < 1.) {
    // 书从上往下散开：书页先离开书脊，升起、打旋，再落到自己的位置
    vec4 r = uBooks[v];
    float e = clamp((uT - aRnd.y * .5) / .5, 0., 1.);
    float s = e * e * (3. - 2. * e);
    vec2 p0 = vec2(mix(r.x, r.z, aRnd.x), mix(r.w, r.y, aRnd.y));
    float alive;
    if (e <= 0.) {
      // 书顶的浮尘；被指到的那一册会扬起更多
      float k = fract(aRnd.x * 57. + aRnd.w * 13.);
      float life = fract(uTime * (.05 + .09 * aRnd.z) + aRnd.w);
      p0 = vec2(p0.x + sin(life * 5. + aRnd.z * 30.) * .012, r.w + life * (.04 + .16 * aRnd.z));
      alive = k < .012 + .22 * uPeek[v] ? (1. - life) * smoothstep(0., .12, life) * .9 : 0.;
      p = p0;
    } else {
      vec2 lift = p0 + vec2((aRnd.z - .5) * 1.3, .3 + aRnd.w * .95);
      vec2 q = mix(mix(p0, lift, s), mix(lift, p, s), s);
      float a = aRnd.z * 2. * PI + uTime * .5 + s * 5.;
      q += sin(PI * s) * .085 * vec2(cos(a) / uAspect, sin(a));
      p = q;
      alive = smoothstep(0., .05, e);
    }
    size = mix(uDpr * 4.2, size, s);
    tint = mix(uCloth[v / 3], tint, s);
    col.a = mix(.75, col.a, s);
    vis = mix(1., vis, s) * alive;
  }

  float fog = mix(1., clamp(1.35 - depth / uRef * .38, .35, 1.1), uT);
  vCol = vec4(tint, col.a * vis * fog);
  gl_Position = vis > .001 ? vec4(p, 0., 1.) : vec4(9., 9., 0., 1.);
  // 靠近以后光斑变大：换成「光核 + 光晕」的样子，避免像一枚圆片
  vNear = uCloud > 0. ? 0. : smoothstep(8., 26., size * 3. / uDpr) * uT;
  gl_PointSize = uCloud > 0. ? min(uCloud / depth, 64.) : clamp(size * 3., 2., 60. * uDpr) * (1. + 1.5 * vNear);
}`

const FRAG = `#version 300 es
precision highp float;
in vec4 vCol;
in float vNear;
out vec4 o;
uniform float uNight, uCloud;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.;
  float d = dot(q, q);
  if (d > 1.) discard;
  if (uCloud > 0.) { o = vec4(vCol.rgb * vCol.a * exp(-d * 3.4) * .02, 1.); return; }
  float core = smoothstep(.17, .05, d);
  // 白天是印在纸上的墨点，入夜变成有光晕的星
  float glow = core + exp(-d * 7.) * (1. - d) * .34;
  vec3 star = mix(vCol.rgb, vec3(1.), core * vCol.a * vCol.a * .45) * glow * (.12 + 1.5 * vCol.a * vCol.a + .5 * vCol.a);
  if (vNear > 0.) {
    float r = sqrt(d) * (1. + 1.5 * vNear);
    float hot = exp(-r * r * 26.), halo = exp(-r * 3.4) * (1. - d) * (1. - d);
    vec3 close = (mix(vCol.rgb, vec3(1.), .8) * hot * 1.5 + vCol.rgb * halo * 1.15) * (.1 + 1.25 * vCol.a);
    star = mix(star * step(d, .999), close, vNear);
  }
  float ink = core * min(1., vCol.a * 1.3);
  o = mix(vec4(vCol.rgb * ink, ink), vec4(star * min(1., vCol.a * 6.), 0.), uNight);
}`

const QUAD = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`

const SKY = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 o;
uniform sampler2D uHazeTex, uStars;
uniform float uNight, uHaze, uHdr;
float peak(vec3 c) { return max(max(c.r, c.g), max(c.b, 1e-5)); }
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 c = uv - .5;
  // 暮色：入夜途中先经过一段青蓝，而不是把纸面直接压灰
  vec3 base = mix(vec3(.16, .27, .33), vec3(${NIGHT.join(',')}) * (1.45 - dot(c, c) * 1.5), smoothstep(.25, 1., uNight));
  if (uHaze > 0.) {
    vec3 n = texture(uHazeTex, uv).rgb;
    float m = dot(n, vec3(.333));
    n = max(vec3(0.), m + (n - m) * 2.1); // 拉开主导会议的色相，混合处不至于发灰
    float L = peak(n);
    base += n / L * (1. - exp(-L * .85)) * .27 * uHaze;
  }
  vec4 star = uHdr > 0. ? texture(uStars, uv) : vec4(0.);
  // 保色相压缩：越密越亮，但不会冲成白色
  float L = peak(star.rgb);
  vec3 lit = star.rgb / L * (1. - exp(-L * 1.05));
  lit = mix(lit, vec3(1. - exp(-L * .3)), smoothstep(1.6, 7., L) * .42);
  vec3 night = base + lit + (grain(gl_FragCoord.xy) - .5) / 255. * 1.5;
  float cover = mix(star.a, 0., uNight);
  o = vec4(max(mix(star.rgb, vec3(0.), uNight) + night * uNight * (1. - cover), 0.), max(uNight, star.a * (1. - uNight)));
}`

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader')
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link')
  const u: Record<string, WebGLUniformLocation> = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i)!.name
    u[name.replace('[0]', '')] = gl.getUniformLocation(p, name)!
  }
  return { p, u }
}

export type Paint = { mode: 'conf' | 'heat'; lit?: Uint8Array | null; only?: (i: number) => boolean }

export class StarEngine {
  readonly gl: WebGL2RenderingContext
  width = 1
  height = 1
  dpr = 1
  /** 像素密度上限；显卡跟不上时自动调低 */
  private cap = 2
  private slow = 0
  /** 当前值与目标值，每帧向目标靠拢 */
  cam: Camera = { x: 0, y: 0, d: 30, pitch: 0, yaw: 0, sx: 0, sy: 0 }
  goal: Camera = { ...this.cam }
  morph = 1
  night = 1
  strata = 0
  strataGoal = 0
  /** 相机微微漂移，让有厚度的星云产生视差 */
  drift = true
  pointer = { x: 0, y: 0 }
  books = new Float32Array(60)
  peek = new Float32Array(15)
  peekGoal = -1
  onFrame: ((dt: number) => void) | null = null

  private points; private sky
  private vao: WebGLVertexArrayObject
  private empty: WebGLVertexArrayObject
  private colBuf: [WebGLBuffer, WebGLBuffer]
  private from: Uint8Array
  private to: Uint8Array
  private mixT = 1
  private rnd: Uint16Array
  /** 半浮点缓冲：星云（低分辨率）与星点（全分辨率）。不支持时退回直接绘制 */
  private haze: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
  private hdr: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
  private fw = 0; private fh = 0
  private vp = new Float32Array(16)
  private raf = 0
  private last = 0
  private time = 0
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(readonly canvas: HTMLCanvasElement, readonly atlas: Atlas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, premultipliedAlpha: true, powerPreference: 'high-performance' })
    if (!gl) throw new Error('当前浏览器不支持 WebGL2')
    this.gl = gl
    this.points = program(gl, VERT, FRAG)
    this.sky = program(gl, QUAD, SKY)

    const n = atlas.n
    this.rnd = new Uint16Array(n * 4)
    let s = 20230501 // 固定种子：每次打开都是同一片星空
    for (let i = 0; i < n * 4; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0
      this.rnd[i] = s >>> 16
    }
    const kind = new Uint8Array(n * 2)
    for (let i = 0; i < n; i++) { kind[i * 2] = atlas.vol[i]; kind[i * 2 + 1] = atlas.tier[i] }

    this.vao = gl.createVertexArray()!
    this.empty = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    const attr = (loc: number, data: ArrayBufferView, size: number, type: number, norm: boolean, usage: number) => {
      const b = gl.createBuffer()!
      gl.bindBuffer(gl.ARRAY_BUFFER, b)
      gl.bufferData(gl.ARRAY_BUFFER, data, usage)
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, size, type, norm, 0, 0)
      return b
    }
    attr(0, atlas.xy, 2, gl.FLOAT, false, gl.STATIC_DRAW)
    attr(1, kind, 2, gl.UNSIGNED_BYTE, false, gl.STATIC_DRAW)
    attr(2, this.rnd, 4, gl.UNSIGNED_SHORT, true, gl.STATIC_DRAW)
    this.from = new Uint8Array(n * 4)
    this.to = new Uint8Array(n * 4)
    this.paint({ mode: 'conf' }, true)
    this.colBuf = [attr(3, this.from, 4, gl.UNSIGNED_BYTE, true, gl.DYNAMIC_DRAW), attr(4, this.to, 4, gl.UNSIGNED_BYTE, true, gl.DYNAMIC_DRAW)]
    gl.bindVertexArray(null)
    if (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) {
      this.haze = { fbo: gl.createFramebuffer()!, tex: gl.createTexture()! }
      this.hdr = { fbo: gl.createFramebuffer()!, tex: gl.createTexture()! }
    }
  }

  /** 重新上色；颜色与亮度从当前状态平滑过渡过去 */
  paint({ mode, lit, only }: Paint, instant = false) {
    const { n, vol, tier, region, regions } = this.atlas
    // 把正在进行的过渡先定格
    const k = this.mixT * this.mixT * (3 - 2 * this.mixT)
    if (this.mixT < 1) for (let i = 0; i < n * 4; i++) this.from[i] += (this.to[i] - this.from[i]) * k
    else this.from.set(this.to)
    const conf = CONF_ORDER.map(c => rgb(STAR[c]))
    const cold = rgb(HEAT.cold), mid = rgb(HEAT.mid), hot = rgb(HEAT.hot)
    const heat = regions.map(r => {
      const t = Math.max(-1, Math.min(1, r.heat / 1.8)), w = Math.pow(Math.abs(t), .8), end = t > 0 ? hot : cold
      return { rgb: mid.map((m, j) => m + (end[j] - m) * w), a: .22 + w * .5 }
    })
    for (let i = 0; i < n; i++) {
      const c = mode === 'heat' ? heat[region[i]].rgb : conf[(vol[i] / 3) | 0]
      let a = mode === 'heat' ? heat[region[i]].a : [0, .6, .5, .36, .3][tier[i]]
      if (only && !only(i)) a = 0
      else if (lit) a = lit[i] ? .76 : .07
      this.to[i * 4] = c[0]; this.to[i * 4 + 1] = c[1]; this.to[i * 4 + 2] = c[2]
      this.to[i * 4 + 3] = a * 255
    }
    this.mixT = instant || this.still ? 1 : 0
    if (instant) this.from.set(this.to)
    if (!this.colBuf) return
    const gl = this.gl
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf[0]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.from)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf[1]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.to)
  }

  brightness(i: number) { return this.to[i * 4 + 3] / 255 }

  resize(w: number, h: number) {
    this.width = Math.max(1, w); this.height = Math.max(1, h)
    this.dpr = Math.min(window.devicePixelRatio || 1, this.cap)
    const cw = Math.round(this.width * this.dpr), ch = Math.round(this.height * this.dpr)
    if (this.canvas.width === cw && this.canvas.height === ch) return
    this.canvas.width = cw; this.canvas.height = ch
    // 星云本来就是模糊的，不随屏幕密度提高分辨率
    this.fw = Math.ceil(this.width / 5); this.fh = Math.ceil(this.height / 5)
    const gl = this.gl
    for (const [t, w2, h2] of [[this.haze, this.fw, this.fh], [this.hdr, cw, ch]] as const) {
      if (!t) continue
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w2, h2, 0, gl.RGBA, gl.HALF_FLOAT, null)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0)
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { this.haze = this.hdr = null; break }
    }
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  /** 让整张图恰好放进画面的相机距离；room 是可用区域占画面的比例 */
  fit(roomX = 1, roomY = 1) {
    const aspect = this.width / this.height
    return Math.max(WORLD * .9 / FOV / roomY, WORLD * .93 / FOV / aspect / roomX)
  }

  /** 分年时逐渐换成长焦：相机退远、视角收窄，三层的俯角接近一致，最上层不会被看成一条线 */
  private get lens() { return 1 + this.strata * 2.4 }

  /** 让半径 r（世界坐标）的范围占据画面高度的一部分 */
  frameRadius(r: number, part = .6) { return r / FOV / part }

  jump() { this.cam = { ...this.goal }; this.strata = this.strataGoal }

  start() {
    if (this.raf) return
    this.last = performance.now()
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop)
      const dt = Math.min(.05, (t - this.last) / 1000)
      this.last = t
      // 连续约一秒低于 45 帧就降低分辨率，流畅优先于锐利
      this.slow = dt > 1 / 45 ? this.slow + dt : Math.max(0, this.slow - dt * 2)
      if (this.slow > 1 && this.dpr > 1) { this.slow = 0; this.cap = Math.max(1, this.dpr * .75); this.resize(this.width, this.height) }
      this.step(dt)
    }
    this.raf = requestAnimationFrame(loop)
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0 }
  get running() { return !!this.raf }

  step(dt: number) {
    this.time += this.still ? 0 : dt
    const k = this.still ? 1 : 1 - Math.exp(-dt * 5.5)
    const c = this.cam, g = this.goal
    for (const f of ['x', 'y', 'pitch', 'yaw', 'sx', 'sy'] as const) c[f] += (g[f] - c[f]) * k
    c.d *= Math.pow(g.d / c.d, k)
    this.strata += (this.strataGoal - this.strata) * (this.still ? 1 : 1 - Math.exp(-dt * 3.2))
    for (let i = 0; i < 15; i++) this.peek[i] += ((i === this.peekGoal ? 1 : 0) - this.peek[i]) * Math.min(1, dt * 4)
    if (this.mixT < 1) this.mixT = Math.min(1, this.mixT + dt * 1.9)
    this.onFrame?.(dt)
    this.draw()
  }

  private angles() {
    const live = this.drift && !this.still ? 1 : 0
    return {
      pitch: this.cam.pitch + live * (Math.sin(this.time * .23) * .025 - this.pointer.y * .05),
      yaw: this.cam.yaw + live * (Math.sin(this.time * .17) * .03 + this.pointer.x * .05),
    }
  }

  private matrix() {
    const { x, y, d } = this.cam, { pitch, yaw } = this.angles()
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(-pitch), sp = Math.sin(-pitch)
    // R = Rx(-pitch) * Rz(yaw)
    const r = [cy, -sy, 0, cp * sy, cp * cy, -sp, sp * sy, sp * cy, cp]
    const t = [0, 1, 2].map(i => -(r[i * 3] * x + r[i * 3 + 1] * y))
    t[2] -= d * this.lens
    const fy = this.lens / FOV, fx = fy * this.height / this.width
    const m = this.vp
    for (let j = 0; j < 3; j++) {
      m[j * 4] = fx * r[j]; m[j * 4 + 1] = fy * r[3 + j]; m[j * 4 + 2] = 0; m[j * 4 + 3] = -r[6 + j]
    }
    m[12] = fx * t[0]; m[13] = fy * t[1]; m[14] = 0; m[15] = -t[2]
    return m
  }

  private draw() {
    const { gl, points: { p, u }, atlas: { n } } = this
    const vp = this.matrix()
    const night = this.night
    gl.useProgram(p)
    gl.uniformMatrix4fv(u.uVP, false, vp)
    gl.uniform2f(u.uShift, this.cam.sx, this.cam.sy)
    gl.uniform4fv(u.uBooks, this.books)
    gl.uniform1fv(u.uPeek, this.peek)
    gl.uniform3fv(u.uCloth, CLOTH.flatMap(c => rgb(c).map(v => (v / 255) * (1 + night * .35))))
    gl.uniform1f(u.uT, this.morph)
    gl.uniform1f(u.uStrata, this.strata)
    gl.uniform1f(u.uTime, this.time)
    const m = this.mixT
    gl.uniform1f(u.uMix, m * m * (3 - 2 * m))
    gl.uniform1f(u.uSize, 1.5 + Math.min(.6, this.width / 3200))
    gl.uniform1f(u.uRef, 27 * this.lens)
    gl.uniform1f(u.uDpr, this.dpr)
    gl.uniform1f(u.uAspect, this.width / this.height)
    gl.uniform1f(u.uNight, night)
    gl.enable(gl.BLEND)

    const pass = (target: WebGLFramebuffer | null, w: number, h: number, wipe = true) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target)
      gl.viewport(0, 0, w, h)
      if (wipe) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT) }
    }
    // 星云：同一批点以低分辨率大光斑叠加，密处自然发亮
    const mist = this.haze ? night * Math.max(0, (this.morph - .55) / .45) : 0
    gl.bindVertexArray(this.vao)
    if (this.haze && mist > .01) {
      pass(this.haze.fbo, this.fw, this.fh)
      gl.blendFunc(gl.ONE, gl.ONE)
      gl.uniform1f(u.uCloud, 1.15 * this.fh * this.lens / FOV)
      gl.drawArrays(gl.POINTS, 0, n)
    }
    gl.uniform1f(u.uCloud, 0)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    if (this.hdr) {
      pass(this.hdr.fbo, this.canvas.width, this.canvas.height)
      gl.drawArrays(gl.POINTS, 0, n)
    }

    pass(null, this.canvas.width, this.canvas.height)
    const v = this.sky.u
    gl.useProgram(this.sky.p)
    gl.bindVertexArray(this.empty)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.haze?.tex || null)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.hdr?.tex || null)
    gl.uniform1i(v.uHazeTex, 0)
    gl.uniform1i(v.uStars, 1)
    gl.uniform1f(v.uNight, night)
    gl.uniform1f(v.uHaze, mist > .01 ? mist * Math.min(1, this.cam.d / 14) : 0)
    gl.uniform1f(v.uHdr, this.hdr ? 1 : 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null)
    if (!this.hdr) {
      gl.useProgram(p)
      gl.bindVertexArray(this.vao)
      gl.drawArrays(gl.POINTS, 0, n)
    }
    gl.bindVertexArray(null)
  }

  /** 世界坐标 → 画布像素；第三个值是深度，≤ 0 表示在相机后面 */
  project(x: number, y: number, z = 0): [number, number, number] {
    const m = this.vp
    const w = m[3] * x + m[7] * y + m[11] * z + m[15]
    const nx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w + this.cam.sx
    const ny = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w + this.cam.sy
    return [(nx * .5 + .5) * this.width, (.5 - ny * .5) * this.height, w]
  }

  sheetZ(year: number) { return (year - 1) * this.strata * SHEET }

  star(i: number): [number, number, number] {
    const { xy, vol } = this.atlas
    const thick = (this.rnd[i * 4 + 3] / 65535 - .5) * (1.1 - .8 * this.strata)
    return this.project(xy[i * 2] * WORLD, xy[i * 2 + 1] * WORLD, thick + this.sheetZ(vol[i] % 3))
  }

  /** 离指针最近的星；变暗的星不参与 */
  pick(px: number, py: number, radius = 12): number {
    let best = -1, score = radius * radius
    for (let i = 0; i < this.atlas.n; i++) {
      if (this.to[i * 4 + 3] < 30) continue
      const [x, y, w] = this.star(i)
      if (w <= .1) continue
      const d = (x - px) ** 2 + (y - py) ** 2
      if (d < score) { score = d; best = i }
    }
    return best
  }

  /** 画布像素对应的 z = 0 平面坐标（按目标相机计算，保证拖动跟手） */
  ground(px: number, py: number, c: Camera = this.goal): [number, number] {
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(-c.pitch), sp = Math.sin(-c.pitch)
    const fov = FOV / this.lens
    const vx = ((px / this.width) * 2 - 1 - c.sx) * fov * this.width / this.height
    const vy = (1 - (py / this.height) * 2 - c.sy) * fov
    // 视线方向与眼睛位置转回世界坐标：R 的转置
    const back = (a: number, b: number, e: number) => [cy * a + cp * sy * b + sp * sy * e, -sy * a + cp * cy * b + sp * cy * e, -sp * b + cp * e]
    const dir = back(vx, vy, -1), eye = back(0, 0, c.d * this.lens)
    const t = Math.min(800, Math.abs(eye[2] / Math.min(-.05, dir[2])))
    return [c.x + eye[0] + dir[0] * t, c.y + eye[1] + dir[1] * t]
  }

  dispose() {
    this.stop()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
