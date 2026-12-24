// 论文星图渲染引擎（原生 WebGL2，无第三方依赖）。
// 每个粒子都是一篇论文：书架上的位置 → 星图上的位置由 morph 控制，颜色与亮度可在任意两种状态间过渡。
import { CONF_ORDER } from '../conf'
import { confIndex, yearIndex } from './data'
import type { Atlas } from './data'
import { FLOW_FRAG, FLOW_VERT, layRiver, REACH, RIVER_GLSL, STEPS, streamsOf } from './river'
import type { Stream } from './river'
import { drawYears, SIGN_ASPECT } from './sign'
import { buildTerrain, EXTENT, findSummits, GRID, LAND_FRAG, LAND_VERT, sampleHeight } from './terrain'
import type { Terrain } from './terrain'

export interface Camera {
  x: number; y: number
  /** 注视点的高度；平面视角恒为 0 */
  z: number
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
/** 分年时相邻两层的间距；年份多了就靠近一些 */
const sheet = (Y: number) => 7.4 * Math.min(1, 2.6 / Math.max(1, Y - 1))
const FOV = Math.tan((40 * Math.PI) / 360)
// 深度缓冲的近远平面：z = ZA * w + ZB
const NEAR = .25, FAR = 420
const ZA = (FAR + NEAR) / (FAR - NEAR), ZB = (-2 * FAR * NEAR) / (FAR - NEAR)

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))

const VERT = (Y: number, V: number, R: number) => `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 aKind;   // 卷号, 层级, 区域
layout(location=2) in vec4 aRnd;
layout(location=3) in vec4 aFrom;   // rgb + 亮度
layout(location=4) in vec4 aTo;
uniform mat4 uVP;
uniform vec2 uShift;
uniform vec4 uBooks[${V}];
uniform float uPeek[${V}];
uniform vec3 uCloth[5];
uniform float uT, uStrata, uTime, uMix, uSize, uRef, uDpr, uAspect, uCloud, uRelief;
uniform sampler2D uH;
uniform float uYears[${Y}];   // 每一年的星亮着多少
uniform float uNow;           // 地形当前对应的年份
uniform float uFlow, uLane[${R}];
${RIVER_GLSL(Y)}out vec4 vCol;
out float vNear;
const float PI = 3.14159265;
void main() {
  int v = int(aKind.x + .5);
  int y = v % ${Y};
  float year = float(y) - ${((Y - 1) / 2).toFixed(1)};
  vec4 col = mix(aFrom, aTo, uMix);

  vec3 w = vec3(aPos * ${WORLD.toFixed(1)}, (aRnd.w - .5) * mix(1.1, .3, uStrata) + year * uStrata * ${sheet(Y).toFixed(3)});
  float awake = 1.;
  if (uRelief > 0.) {
    // 星落在山坡上；新一年的论文像雪一样从高处落下，往年的沉进山里
    float on = uYears[y];
    float ground = textureLod(uH, aPos / ${(EXTENT * 2).toFixed(2)} + .5, 0.).r;
    float fall = float(y) > uNow ? 1. : 0.;
    awake = mix(1., on, uRelief);
    w.z = mix(w.z, ground + .07 + aRnd.w * .1 + (1. - on) * mix(-.25, 2. + 5. * aRnd.z, fall), uRelief);
  }
  float spark = 0.;
  if (uFlow > 0.) {
    // 汇入河流：论文留在自己的年份里慢慢往下游漂，漂到年底再从年初出现
    int r = int(aKind.z + .5);
    float u = fract(aRnd.x + uTime * (.008 + .010 * aRnd.z)), tau = float(y) - .05 + u * 1.1;
    vec4 L = lane(tau, r);
    float s = aRnd.y * 2. - 1.;
    s *= .55 + .45 * abs(s);
    vec3 at = vec3(reach(tau), L.x + s * L.y * .94, L.z + (aRnd.w - .5) * .3 + .07 * sin(tau * 5. + s * 2. - uTime * .9));
    float e = clamp(uFlow * 2.1 - tau / YEARS * .75 - aRnd.z * .35, 0., 1.);
    e = e * e * e * (e * (e * 6. - 15.) + 10.);
    float arc = sin(PI * e), spin = aRnd.w * 6.28 + e * 3.;
    w = mix(w, at, e) + vec3(cos(spin), sin(spin), 1.4 + 2.2 * aRnd.z) * arc * 1.15;
    col.rgb = mix(col.rgb, ramp(L.w), e);
    spark = exp(-abs(uFront - tau) * 14.) * e;
    awake *= mix(1., smoothstep(0., .08, u) * smoothstep(1., .92, u) * smoothstep(-.01, .04, uFront - tau) * uLane[r], e);
  }
  vec4 c = uVP * vec4(w, 1.);
  c.xy += uShift * c.w;
  float depth = max(c.w, .05);
  float tier = aKind.y < 1.5 ? 1.18 : aKind.y < 2.5 ? 1.04 : .9;
  float size = uSize * uDpr * tier * mix(.8, 1.75, col.a) * pow(uRef / depth, .55);
  float vis = c.w > .05 ? 1. : 0.;
  vec2 p = c.xy / depth;
  vec3 tint = col.rgb;
  col.a = min(1., col.a * awake * awake * (1. + spark * 1.6));
  if (awake < .02) vis = 0.;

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
    tint = mix(uCloth[v / ${Y}], tint, s);
    col.a = mix(.75, col.a, s);
    vis = mix(1., vis, s) * alive;
  }

  float fog = mix(1., clamp(1.35 - depth / uRef * .38, .35, 1.1), uT);
  vCol = vec4(tint, col.a * vis * fog);
  // 光斑是正对镜头的圆片，深度往前挪一点，免得下半边埋进山坡
  float z = ${ZA.toFixed(8)} + (${ZB.toFixed(8)}) / max(depth - uRelief * .3, ${NEAR});
  gl_Position = vis > .001 ? vec4(p, uRelief > 0. ? z : 0., 1.) : vec4(9., 9., 0., 1.);
  // 靠近以后光斑变大：换成「光核 + 光晕」的样子，避免像一枚圆片
  vNear = uCloud > 0. ? 0. : smoothstep(8., 26., size * 3. / uDpr) * uT;
  gl_PointSize = uCloud > 0. ? min(uCloud / depth, 64.) : clamp(size * 3., 2., 60. * uDpr) * (1. + 1.5 * vNear);
}`

const FRAG = `#version 300 es
precision highp float;
in vec4 vCol;
in float vNear;
out vec4 o;
uniform float uNight, uCloud, uGlow;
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
  star *= uGlow;
  float ink = core * min(1., vCol.a * 1.3);
  o = mix(vec4(vCol.rgb * ink, ink), vec4(star * min(1., vCol.a * 6.), 0.), uNight);
}`

const QUAD = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`

const SKY = (Y: number) => `#version 300 es
precision highp float;
in vec2 uv;
out vec4 o;
uniform sampler2D uHazeTex, uStars;
uniform float uNight, uHaze, uHdr, uHorizon, uRelief, uSignA, uSignRow, uSignSplit;
uniform sampler2D uSign;
uniform vec4 uSignBox;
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
  // 压低视角时，天边有一线微光，把山脊衬出来
  float edge = uv.y * 2. - 1. - uHorizon;
  base += vec3(.035, .075, .085) * uRelief * exp(-abs(edge) * (edge > 0. ? 2.6 : 5.));
  // 年份立在天上，山从它前面长起来；变化的数字随时间滚动，不变的停在原地
  if (uSignA > .003) {
    vec2 q = (uv - uSignBox.xy) / uSignBox.zw;
    if (q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1.) {
      float roll = q.x > uSignSplit ? uSignRow : floor(uSignRow + .5), move = 1. - abs(fract(roll) * 2. - 1.);
      float ink = textureLod(uSign, vec2(q.x, (roll + 1. - q.y) / ${Y.toFixed(1)}), 0.).a;
      ink *= mix(1., smoothstep(0., .22, q.y) * smoothstep(0., .22, 1. - q.y), smoothstep(0., .3, move));
      base = mix(base, vec3(.80, .87, .85), ink * mix(.10, .50, q.y) * uSignA * (1. - star.a));
    }
  }
  // 夜里只有山体会写入覆盖度：挡住身后的星云和天光
  base *= 1. - star.a * uNight * .82;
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

/** 区域冷热对应的颜色与亮度 */
function heatRamp(a: Atlas) {
  const cold = rgb(HEAT.cold), mid = rgb(HEAT.mid), hot = rgb(HEAT.hot)
  return a.regions.map(r => {
    const t = Math.max(-1, Math.min(1, r.heat / 1.8)), w = Math.pow(Math.abs(t), .8), end = t > 0 ? hot : cold
    return { rgb: mid.map((m, j) => m + (end[j] - m) * w), a: .22 + w * .5 }
  })
}

export class StarEngine {
  readonly gl: WebGL2RenderingContext
  width = 1
  height = 1
  dpr = 1
  /** 像素密度上限；显卡跟不上时自动调低 */
  private cap = 2
  private slow = 0
  /** 当前值与目标值，每帧向目标靠拢 */
  cam: Camera = { x: 0, y: 0, z: 0, d: 30, pitch: 0, yaw: 0, sx: 0, sy: 0 }
  goal: Omit<Camera, 'z'> = { ...this.cam }
  morph = 1
  night = 1
  strata = 0
  strataGoal = 0
  /** 地形隆起的程度：0 是平面，1 是完整的山 */
  relief = 0
  reliefGoal = 0
  /** 地形对应的年份（第几年，从 0 起，可以停在两年之间）；null 表示多年平均，所有星都亮着 */
  era: number | null = null
  /** 飞行时由航线指定注视点高度；null 表示跟着地面走 */
  focusZ: number | null = null
  /** 相机微微漂移，让有厚度的星云产生视差 */
  drift = true
  pointer = { x: 0, y: 0 }
  books: Float32Array
  peek: Float32Array
  /** 汇成河流的程度：0 是星图，1 是思潮之河 */
  flow = 0
  flowGoal = 0
  /** 从星图流成河用多少秒 */
  flowTime = 3.4
  /** 水流到哪一年（0..年数）；默认已经流到底 */
  front: number
  streams: Stream[]
  /** 每个小方向的亮度，用来突出或压暗 */
  laneGoal: Float32Array
  peekGoal = -1
  /** 不显示的论文 */
  off: Set<number> | null = null
  onFrame: ((dt: number) => void) | null = null

  private points; private sky
  private land: ReturnType<typeof program> | null = null
  private landVao: WebGLVertexArrayObject | null = null
  private landCount = 0
  private landTex: WebGLTexture[] = []
  terrain: Terrain | null = null
  /** 每个区域的山顶位置（世界坐标） */
  summits: { x: number; y: number }[] = []
  /** 星光整体的明暗；飞行时三年的星同时亮着，需要压低一些 */
  glow = 1
  glowGoal = 1
  /** 天空里的年份：是否显示，以及占画面的位置（中心与宽度，0..1，y 向上） */
  signGoal = 0
  signAt = { x: .5, y: .75, w: .5 }
  private signA = 0
  private signRow = 0
  private signTex: WebGLTexture | null | undefined
  /** 各年与平均高度的权重，按它混合出当前的高度图 */
  private hw: Float32Array
  private yw: Float32Array
  private height0 = new Float32Array(GRID * GRID)
  private stale = true
  private lanes: Float32Array
  private ribbon: ReturnType<typeof program> | null = null
  private river: Float32Array | null = null
  private riverGoal: Float32Array | null = null
  private riverTex: WebGLTexture | null = null
  private readonly Y: number
  private heat = 0; private heatGoal = 0
  private dim = 1; private dimGoal = 1
  /** 镜头贴近山坡时向上仰起的角度 */
  private tuck = 0
  private wave = { x: 0, y: 0, r: 0, a: 0 }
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
  private depth: WebGLRenderbuffer | null = null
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
    const n = atlas.n, Y = this.Y = atlas.years.length, V = atlas.counts.length, R = atlas.regions.length
    this.points = program(gl, VERT(Y, V, R), FRAG)
    this.sky = program(gl, QUAD, SKY(Y))
    this.books = new Float32Array(V * 4)
    this.peek = new Float32Array(V)
    this.hw = new Float32Array(Y + 1)
    this.hw[Y] = 1
    this.yw = new Float32Array(Y).fill(1)
    this.front = Y + 1
    this.streams = streamsOf(atlas)
    this.laneGoal = new Float32Array(R).fill(1)
    this.lanes = new Float32Array(R).fill(1)
    this.rnd = new Uint16Array(n * 4)
    let s = 20230501 // 固定种子：每次打开都是同一片星空
    for (let i = 0; i < n * 4; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0
      this.rnd[i] = s >>> 16
    }
    const kind = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) kind.set([atlas.vol[i], atlas.tier[i], atlas.region[i]], i * 4)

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
    attr(1, kind, 4, gl.UNSIGNED_BYTE, false, gl.STATIC_DRAW)
    attr(2, this.rnd, 4, gl.UNSIGNED_SHORT, true, gl.STATIC_DRAW)
    this.from = new Uint8Array(n * 4)
    this.to = new Uint8Array(n * 4)
    this.paint({ mode: 'conf' }, true)
    this.colBuf = [attr(3, this.from, 4, gl.UNSIGNED_BYTE, true, gl.DYNAMIC_DRAW), attr(4, this.to, 4, gl.UNSIGNED_BYTE, true, gl.DYNAMIC_DRAW)]
    gl.bindVertexArray(null)
    if (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) {
      this.haze = { fbo: gl.createFramebuffer()!, tex: gl.createTexture()! }
      this.hdr = { fbo: gl.createFramebuffer()!, tex: gl.createTexture()! }
      this.depth = gl.createRenderbuffer()!
    }
  }

  /** 重新上色；颜色与亮度从当前状态平滑过渡过去 */
  paint({ mode, lit, only }: Paint, instant = false) {
    const { n, vol, tier, region } = this.atlas
    // 把正在进行的过渡先定格
    const k = this.mixT * this.mixT * (3 - 2 * this.mixT)
    if (this.mixT < 1) for (let i = 0; i < n * 4; i++) this.from[i] += (this.to[i] - this.from[i]) * k
    else this.from.set(this.to)
    const conf = CONF_ORDER.map(c => rgb(STAR[c]))
    const heat = heatRamp(this.atlas)
    this.heatGoal = mode === 'heat' ? 1 : 0
    this.dimGoal = lit ? .5 : 1
    for (let i = 0; i < n; i++) {
      const c = mode === 'heat' ? heat[region[i]].rgb : conf[confIndex(vol[i])]
      let a = mode === 'heat' ? heat[region[i]].a : [0, .6, .5, .36, .3][tier[i]]
      if (this.off?.has(i) || (only && !only(i))) a = 0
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

  resize(w: number, h: number, dpr = Math.min(window.devicePixelRatio || 1, this.cap)) {
    this.width = Math.max(1, w); this.height = Math.max(1, h)
    this.dpr = dpr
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
      if (t === this.hdr) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth)
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w2, h2)
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth)
      }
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

  jump() {
    this.cam = { ...this.goal, z: this.cam.z }
    this.strata = this.strataGoal
    this.relief = this.reliefGoal
    if (this.flowGoal && !this.river) this.lay()
    this.flow = this.flowGoal
    this.lanes.set(this.laneGoal)
    this.weigh(1)
    this.follow(1)
  }

  // ===== 地形 =====
  /** 第一次用到时才计算山势并上传；约几十毫秒 */
  raise() {
    if (this.terrain) return
    const { gl, atlas } = this
    const t = this.terrain = buildTerrain(atlas, CONF_ORDER.map(c => rgb(STAR[c])), heatRamp(atlas).map(h => h.rgb))
    this.summits = findSummits(atlas, t.height).map(p => ({ x: p.x * WORLD, y: p.y * WORLD }))
    const tex = (inner: number, type: number, data: ArrayBufferView | null) => {
      const x = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, x)
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, GRID, GRID, 0, data ? gl.RGBA : gl.RED, type, data)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
      gl.bindTexture(gl.TEXTURE_2D, null)
      return x
    }
    this.landTex = [tex(gl.R16F, gl.FLOAT, null), tex(gl.RGBA8, gl.UNSIGNED_BYTE, t.conf), tex(gl.RGBA8, gl.UNSIGNED_BYTE, t.heat)]
    this.stale = true
    this.weigh(0)
    if (!this.hdr) return // 没有深度缓冲时只抬高星点，不画山体
    this.land = program(gl, LAND_VERT, LAND_FRAG)
    const M = GRID - 1, idx = new Uint32Array(M * M * 6)
    for (let y = 0, k = 0; y < M; y++) for (let x = 0; x < M; x++) {
      const p = y * GRID + x
      idx.set([p, p + 1, p + GRID, p + 1, p + GRID + 1, p + GRID], k)
      k += 6
    }
    this.landVao = gl.createVertexArray()!
    gl.bindVertexArray(this.landVao)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    this.landCount = idx.length
  }

  /** 世界坐标处的地面高度 */
  groundAt(x: number, y: number) {
    return this.terrain && this.relief > .001 ? sampleHeight(this.height0, x / WORLD, y / WORLD) * this.relief : 0
  }

  /** 备好年份的贴图 */
  private async hang() {
    this.signTex = null
    const art = await drawYears(this.atlas.years), { gl } = this
    if (gl.isContextLost()) return
    const x = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, x)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindTexture(gl.TEXTURE_2D, null)
    this.signTex = x
  }

  private weigh(k: number) {
    const e = this.era, { Y, hw, yw } = this
    for (let y = 0; y <= Y; y++) {
      const w = y === Y ? (e === null ? 1 : 0) : e === null ? 0 : Math.max(0, 1 - Math.abs(e - y))
      const d = w - hw[y]
      if (d) { hw[y] = Math.abs(d) < 1e-4 ? w : hw[y] + d * k; this.stale = true }
      if (y < Y) yw[y] += ((e === null ? 1 : w) - yw[y]) * k
    }
    if (!this.stale || !this.terrain) return
    // 把各年的高度按权重混成一张再上传，着色器就不用知道一共有几年
    this.stale = false
    const out = this.height0.fill(0), { gl } = this
    this.terrain.height.forEach((h, y) => { const w = hw[y]; if (w) for (let p = 0; p < out.length; p++) out[p] += h[p] * w })
    gl.bindTexture(gl.TEXTURE_2D, this.landTex[0])
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID, GRID, gl.RED, gl.FLOAT, out)
    gl.bindTexture(gl.TEXTURE_2D, null)
  }

  // ===== 思潮之河 =====
  /** 重新排布水流；focus 是要展开的那一条，-1 回到全景 */
  lay(focus = -1) {
    this.riverGoal = layRiver(this.atlas, this.streams, focus)
    if (!this.river || this.still || this.flow < .01) this.river = this.riverGoal.slice()
    if (this.riverTex) return this.pour(1)
    const { gl } = this
    this.ribbon = program(gl, FLOW_VERT(this.Y, this.atlas.regions.length), FLOW_FRAG(this.Y))
    this.riverTex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.riverTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.Y * STEPS + 1, this.atlas.regions.length, 0, gl.RGBA, gl.FLOAT, this.river)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.bindTexture(gl.TEXTURE_2D, null)
  }

  /** 水流从当前形状过渡到目标形状 */
  private pour(k: number) {
    const a = this.river, b = this.riverGoal
    if (!a || !b || !this.riverTex) return
    let far = 0
    for (let i = 0; i < a.length; i++) { const d = b[i] - a[i]; if (d) { a[i] += d * k; far = Math.max(far, Math.abs(d)) } }
    if (!far && k < 1) return
    if (far < .002) a.set(b)
    const { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, this.riverTex)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.Y * STEPS + 1, this.atlas.regions.length, gl.RGBA, gl.FLOAT, a)
    gl.bindTexture(gl.TEXTURE_2D, null)
  }

  /** 某个小方向在某一时刻的 [中心, 半宽, 高度, 冷热] */
  lane(r: number, tau: number): [number, number, number, number] {
    const cols = this.Y * STEPS + 1, c = Math.max(0, Math.min(cols - 1.001, tau * STEPS)), i = c | 0, f = c - i, p = (r * cols + i) * 4, d = this.river!
    return [0, 1, 2, 3].map(k => d[p + k] + (d[p + 4 + k] - d[p + k]) * f) as [number, number, number, number]
  }
  /** 时间 → 河流上的横坐标 */
  reach(tau: number) { return (tau - this.Y / 2) * REACH }

  /** 指针落在哪条水流上：返回小方向和时刻，不在水里时返回 null */
  wade(px: number, py: number): { region: number; tau: number } | null {
    if (!this.river || this.flow < .9) return null
    const [x, y] = this.ground(px, py, this.cam), tau = x / REACH + this.Y / 2
    if (tau < 0 || tau > Math.min(this.Y, this.front)) return null
    let best = -1, near = .12
    for (let r = 0; r < this.atlas.regions.length; r++) {
      const [mid, half] = this.lane(r, tau), d = Math.abs(y - mid) - half
      if (d < near) { near = d; best = r }
    }
    return best < 0 ? null : { region: best, tau }
  }

  /** 眼睛的位置（世界坐标） */
  private eye(tuck = this.tuck): [number, number, number] {
    const { x, y, z, d } = this.cam, { pitch: tilt, yaw } = this.angles(), pitch = tilt + this.tuck - tuck
    const r = d * this.lens, s = Math.sin(pitch) * r
    return [x - Math.sin(yaw) * s, y - Math.cos(yaw) * s, z + Math.cos(pitch) * r]
  }

  /** 注视点跟着地面起伏；眼睛快要撞上山时改为从更高处俯看，注视点不动 */
  private follow(k: number) {
    const c = this.cam
    if (this.relief < .001) { c.z = this.tuck = 0; return }
    const near = Math.max(0, Math.min(1, 1 - (c.d - 5) / 16))
    c.z += ((this.focusZ ?? this.groundAt(c.x, c.y) * (.25 + .6 * near)) - c.z) * k
    let need = 0
    for (; need < 1; need += .05) {
      const [ex, ey, ez] = this.eye(need)
      // 眼睛所在处和往前一小段都要高出地面
      const mx = ex + (c.x - ex) * .22, my = ey + (c.y - ey) * .22, mz = ez + (c.z - ez) * .22
      if (ez > this.groundAt(ex, ey) + .6 && mz > this.groundAt(mx, my) + .4) break
    }
    this.tuck += (need - this.tuck) * Math.min(1, k * (need > this.tuck ? .8 : .3))
  }

  /** 从 (x, y) 荡开一圈光，沿着地形扩散 */
  ripple(x: number, y: number) { this.wave = { x, y, r: 0, a: 1 } }

  /** 这一点是否被山挡住 */
  hidden(x: number, y: number, z: number) {
    if (!this.terrain || this.relief < .5) return false
    const [ex, ey, ez] = this.eye()
    for (let i = 1; i < 14; i++) {
      const t = i / 14 * .97 // 不检查紧贴目标的一小段
      if (this.groundAt(x + (ex - x) * (1 - t), y + (ey - y) * (1 - t)) > z + (ez - z) * (1 - t) + .12) return true
    }
    return false
  }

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
    if (this.reliefGoal) this.raise()
    if (this.signGoal && this.signTex === undefined) this.hang()
    if (this.era !== null) {
      const turn = Math.round(this.era) - this.signRow // 数字总是转到位，不会停在两个年份中间
      this.signRow = Math.abs(turn) < .004 || this.signA < .01 ? Math.round(this.era) : this.signRow + turn * (this.still ? 1 : 1 - Math.exp(-dt * 9))
    }
    this.signA += (this.signGoal - this.signA) * (this.still ? 1 : 1 - Math.exp(-dt * 4))
    const rise = this.reliefGoal - this.relief
    this.relief = Math.abs(rise) < .002 ? this.reliefGoal : this.relief + rise * (this.still ? 1 : 1 - Math.exp(-dt * 2.4))
    this.weigh(this.still ? 1 : 1 - Math.exp(-dt * 7))
    if (this.flowGoal && !this.river) this.lay()
    const go = this.flowGoal - this.flow
    this.flow = this.still ? this.flowGoal : this.flow + Math.sign(go) * Math.min(Math.abs(go), dt / this.flowTime)
    if (this.flow) {
      this.pour(this.still ? 1 : 1 - Math.exp(-dt * 4.2))
      for (let i = 0; i < this.lanes.length; i++) this.lanes[i] += (this.laneGoal[i] - this.lanes[i]) * (this.still ? 1 : 1 - Math.exp(-dt * 9))
    }
    this.heat += (this.heatGoal - this.heat) * k
    this.dim += (this.dimGoal - this.dim) * k
    this.glow += (this.glowGoal - this.glow) * k
    if (this.wave.a > .01) { this.wave.r += dt * 6.5; this.wave.a *= Math.exp(-dt * 1.15) } else this.wave.a = 0
    this.follow(k)
    for (let i = 0; i < this.peek.length; i++) this.peek[i] += ((i === this.peekGoal ? 1 : 0) - this.peek[i]) * Math.min(1, dt * 4)
    if (this.mixT < 1) this.mixT = Math.min(1, this.mixT + dt * 1.9)
    this.onFrame?.(dt)
    this.draw()
  }

  private angles() {
    const live = this.drift && !this.still ? 1 : 0
    return {
      pitch: Math.max(0, this.cam.pitch - this.tuck) + live * (Math.sin(this.time * .23) * .025 - this.pointer.y * .05),
      yaw: this.cam.yaw + live * (Math.sin(this.time * .17) * .03 + this.pointer.x * .05),
    }
  }

  private matrix() {
    const { x, y, z, d } = this.cam, { pitch, yaw } = this.angles()
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(-pitch), sp = Math.sin(-pitch)
    // R = Rx(-pitch) * Rz(yaw)
    const r = [cy, -sy, 0, cp * sy, cp * cy, -sp, sp * sy, sp * cy, cp]
    const t = [0, 1, 2].map(i => -(r[i * 3] * x + r[i * 3 + 1] * y + r[i * 3 + 2] * z))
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
    gl.uniform1f(u.uRelief, this.terrain ? this.relief : 0)
    gl.uniform1f(u.uGlow, this.glow)
    gl.uniform1fv(u.uYears, this.yw)
    gl.uniform1f(u.uNow, this.yw.reduce((s, w, y) => s + w * y, 0) / Math.max(1e-3, this.yw.reduce((s, w) => s + w, 0)))
    gl.uniform1i(u.uH, 2)
    this.setRiver(u)
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.landTex[0] || null)
    gl.activeTexture(gl.TEXTURE0)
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
      const land = this.land && this.relief > .01 && this.morph >= 1
      if (land) {
        this.drawLand(vp)
        gl.useProgram(p)
        gl.bindVertexArray(this.vao)
      }
      if (this.flow > .3 && this.ribbon) {
        this.drawRiver(vp)
        gl.useProgram(p)
        gl.bindVertexArray(this.vao)
      }
      gl.drawArrays(gl.POINTS, 0, n)
      if (land) { gl.disable(gl.DEPTH_TEST); gl.depthMask(true) }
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
    gl.uniform1f(v.uHaze, mist > .01 ? mist * Math.min(1, this.cam.d / 14) * (1 - Math.max(this.relief, this.flow) * .45) : 0)
    gl.uniform1f(v.uRelief, Math.max(this.relief, this.flow * Math.min(1, this.angles().pitch)))
    gl.uniform1f(v.uHorizon, Math.min(4, this.lens / FOV / Math.tan(Math.max(.05, this.angles().pitch))) + this.cam.sy)
    gl.uniform1f(v.uHdr, this.hdr ? 1 : 0)
    const { x: ax, y: ay, w: aw } = this.signAt, ah = aw * this.width / SIGN_ASPECT / this.height
    gl.uniform1f(v.uSignA, this.signTex ? this.signA * Math.max(this.relief, this.flow) : 0)
    gl.uniform1f(v.uSignRow, this.signRow)
    const now = String(this.atlas.years[Math.floor(this.signRow)] ?? ''), next = String(this.atlas.years[Math.ceil(this.signRow)] ?? now)
    gl.uniform1f(v.uSignSplit, [...now].reduce((n, d, i) => (n === i / 4 && d === next[i] ? (i + 1) / 4 : n), 0))
    gl.uniform4f(v.uSignBox, ax - aw / 2, ay - ah / 2, aw, ah)
    gl.uniform1i(v.uSign, 5)
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.signTex || null)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null)
    if (!this.hdr) {
      gl.useProgram(p)
      gl.bindVertexArray(this.vao)
      gl.drawArrays(gl.POINTS, 0, n)
    }
    gl.bindVertexArray(null)
  }

  private setRiver(u: Record<string, WebGLUniformLocation>) {
    const { gl } = this
    gl.uniform1f(u.uFlow, this.riverTex ? this.flow : 0)
    gl.uniform1f(u.uFront, this.front)
    gl.uniform1fv(u.uLane, this.lanes)
    gl.uniform3fv(u.uRamp, [HEAT.cold, HEAT.mid, HEAT.hot].flatMap(c => rgb(c).map(v => v / 255)))
    gl.uniform1i(u.uRiver, 6)
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.riverTex)
    gl.activeTexture(gl.TEXTURE0)
  }

  /** 水面：每个小方向一条带子，画在论文下面 */
  private drawRiver(vp: Float32Array) {
    const { gl } = this, { p, u } = this.ribbon!
    gl.useProgram(p)
    gl.bindVertexArray(this.empty)
    gl.uniformMatrix4fv(u.uVP, false, vp)
    gl.uniform2f(u.uShift, this.cam.sx, this.cam.sy)
    gl.uniform1f(u.uTime, this.time)
    this.setRiver(u)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (this.Y * STEPS + 1) * 2, this.atlas.regions.length)
  }

  /** 山体：先画，写入深度，让后画的星被山脊遮住 */
  private drawLand(vp: Float32Array) {
    const { gl } = this, { p, u } = this.land!
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.depthMask(true)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.useProgram(p)
    gl.bindVertexArray(this.landVao)
    gl.uniformMatrix4fv(u.uVP, false, vp)
    gl.uniform2f(u.uShift, this.cam.sx, this.cam.sy)
    gl.uniform2f(u.uZ, ZA, ZB)
    gl.uniform1f(u.uRelief, this.relief)
    gl.uniform1f(u.uWorld, WORLD)
    gl.uniform1f(u.uRef, 27)
    gl.uniform1f(u.uHeat, this.heat)
    gl.uniform1f(u.uDim, this.dim)
    gl.uniform1f(u.uTime, this.still ? -.5 : this.time)
    gl.uniform1f(u.uDpr, this.dpr)
    gl.uniform3fv(u.uEye, this.eye())
    gl.uniform4f(u.uPulse, this.wave.x, this.wave.y, this.wave.r, this.wave.a)
    ;[u.uH, u.uConf, u.uHeatTex].forEach((loc, i) => {
      gl.uniform1i(loc, 2 + i)
      gl.activeTexture(gl.TEXTURE2 + i); gl.bindTexture(gl.TEXTURE_2D, this.landTex[i])
    })
    gl.activeTexture(gl.TEXTURE0)
    gl.drawElements(gl.TRIANGLES, this.landCount, gl.UNSIGNED_INT, 0)
    gl.depthMask(false)
  }

  /** 世界坐标 → 画布像素；第三个值是深度，≤ 0 表示在相机后面 */
  project(x: number, y: number, z = 0): [number, number, number] {
    const m = this.vp
    const w = m[3] * x + m[7] * y + m[11] * z + m[15]
    const nx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w + this.cam.sx
    const ny = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w + this.cam.sy
    return [(nx * .5 + .5) * this.width, (.5 - ny * .5) * this.height, w]
  }

  sheetZ(year: number) { return (year - (this.Y - 1) / 2) * this.strata * sheet(this.Y) }

  star(i: number): [number, number, number] {
    const { xy, vol } = this.atlas
    if (this.flow > .5) {
      const [a, b, c, d] = [0, 1, 2, 3].map(k => this.rnd[i * 4 + k] / 65535)
      const u = (a + this.time * (.008 + .01 * c)) % 1, tau = yearIndex(vol[i]) - .05 + u * 1.1, [mid, half, z] = this.lane(this.atlas.region[i], tau)
      const s = (b * 2 - 1) * (.55 + .45 * Math.abs(b * 2 - 1))
      return this.project(this.reach(tau), mid + s * half * .94, z + (d - .5) * .3)
    }
    const thick = (this.rnd[i * 4 + 3] / 65535 - .5) * (1.1 - .8 * this.strata)
    const x = xy[i * 2] * WORLD, y = xy[i * 2 + 1] * WORLD, flat = thick + this.sheetZ(yearIndex(vol[i]))
    return this.project(x, y, this.relief > .001 ? flat * (1 - this.relief) + this.groundAt(x, y) + (.07 + this.rnd[i * 4 + 3] / 655350) * this.relief : flat)
  }

  /** 地形停在某一年时，其他年份的星不可见 */
  shown(i: number) {
    if (this.flow > .5) return this.lanes[this.atlas.region[i]] > .5 && yearIndex(this.atlas.vol[i]) + .5 < this.front
    return this.relief < .5 || this.yw[yearIndex(this.atlas.vol[i])] > .3
  }

  /** 以另一种尺寸和机位渲染一帧，交给 use 处理后恢复原样；全程同步，屏幕上看不到变化 */
  snapshot(w: number, h: number, dpr: number, cam: Omit<Camera, 'z'>, use: (shot: HTMLCanvasElement) => void) {
    const keep = { w: this.width, h: this.height, dpr: this.dpr, cam: { ...this.cam }, tuck: this.tuck, drift: this.drift, wave: this.wave }
    try {
      this.drift = false
      this.wave = { x: 0, y: 0, r: 0, a: 0 }
      this.resize(w, h, dpr)
      this.cam = { ...cam, z: 0 }
      this.tuck = 0
      this.follow(1)
      this.draw()
      use(this.canvas)
    } finally {
      this.cam = keep.cam; this.tuck = keep.tuck; this.drift = keep.drift; this.wave = keep.wave
      this.resize(keep.w, keep.h, keep.dpr)
      this.draw()
    }
  }

  /** 离指针最近的星；变暗的星不参与 */
  pick(px: number, py: number, radius = 12): number {
    let best = -1, score = radius * radius
    for (let i = 0; i < this.atlas.n; i++) {
      if (this.to[i * 4 + 3] < 30 || !this.shown(i)) continue
      const [x, y, w] = this.star(i)
      if (w <= .1) continue
      const d = (x - px) ** 2 + (y - py) ** 2
      if (d >= score) continue
      if (this.relief > .5) {
        const wx = this.atlas.xy[i * 2] * WORLD, wy = this.atlas.xy[i * 2 + 1] * WORLD
        if (this.hidden(wx, wy, this.groundAt(wx, wy) + .1)) continue
      }
      score = d; best = i
    }
    return best
  }

  /** 画布像素对应的 z = 0 平面坐标（按目标相机计算，保证拖动跟手） */
  ground(px: number, py: number, c: Omit<Camera, 'z'> = this.goal): [number, number] {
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
