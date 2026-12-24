<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { loadAtlas } from '../../atlas/data'
import { StarEngine } from '../../atlas/engine'
import { ask, desk, setKeeper } from '../../desk/api'
import AppIcon from '../AppIcon.vue'

const props = defineProps<{ state: 'loading' | 'ready' | 'off'; problem: string }>()
defineEmits<{ retry: [] }>()

const first = computed(() => props.state === 'ready' && desk.me && !desk.me.ready)
const user = ref(''), pass = ref(''), again = ref(''), shown = ref(false)
const busy = ref(false), error = ref('')
const canvas = ref<HTMLCanvasElement | null>(null)
let engine: StarEngine | null = null

async function submit() {
  error.value = ''
  if (first.value && pass.value !== again.value) { error.value = '两次输入的密码不一样'; return }
  busy.value = true
  try {
    const { user: name } = await ask<{ user: string }>(first.value ? 'setup' : 'login', { user: user.value, pass: pass.value })
    pass.value = again.value = ''
    setKeeper(true)
    // 登录成功：镜头扎进星图，再换到后台
    if (engine && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      engine.goal = { ...engine.goal, d: 6, pitch: 1.05, sx: 0, sy: 0 }
      await new Promise(r => setTimeout(r, 620))
    }
    desk.me = { ...desk.me!, user: name, ready: true }
  } catch (e: any) { error.value = e.message } finally { busy.value = false }
}

let ro: ResizeObserver | null = null
onMounted(async () => {
  try {
    const atlas = await loadAtlas()
    if (!canvas.value) return
    engine = new StarEngine(canvas.value, atlas)
  } catch { return /* 没有星图也能登录 */ }
  const fit = () => {
    const w = canvas.value!.clientWidth, h = canvas.value!.clientHeight, wide = w > 860
    engine!.resize(w, h)
    engine!.goal = { x: 0, y: 0, d: engine!.fit(wide ? .74 : 1.1, wide ? .95 : .6), pitch: .55, yaw: -.3, sx: wide ? .34 : 0, sy: wide ? 0 : .42 }
  }
  fit()
  engine.jump()
  engine.cam.d *= 1.5
  engine.onFrame = dt => { engine!.goal.yaw += dt * .03 }
  engine.start()
  ro = new ResizeObserver(fit)
  ro.observe(canvas.value)
})
onUnmounted(() => { ro?.disconnect(); engine?.dispose(); engine = null })
</script>

<template>
  <div class="gate">
    <canvas ref="canvas" aria-hidden="true"></canvas>
    <div class="veil"></div>
    <section class="door">
      <h1>管理后台</h1>
      <p v-if="state === 'loading'" role="status">正在连接…</p>

      <template v-else-if="state === 'off'">
        <p class="lead">{{ problem }}。</p>
        <div class="how">
          <p><b>在自己的电脑上</b>运行 <code>npm start</code>，再打开 <code>localhost:8000/#/admin</code>。</p>
          <p><b>在线的网站</b>要先在 Vercel 的 Storage 里接入 Upstash Redis，再加上环境变量 <code>ADMIN_USER</code> 和 <code>ADMIN_PASSWORD</code>，重新部署后生效。</p>
        </div>
        <button class="btn" @click="$emit('retry')"><AppIcon name="sync" :size="16" />再试一次</button>
      </template>

      <template v-else-if="first && !desk.me?.local">
        <p class="lead">还没有设置管理员账号。</p>
        <p class="how">为了不让别人抢先设置，这一步只能在运行服务的那台电脑上做，地址要用 <code>localhost</code>。在线的网站请用环境变量 <code>ADMIN_USER</code> 和 <code>ADMIN_PASSWORD</code> 设定账号。</p>
      </template>

      <form v-else @submit.prevent="submit">
        <p v-if="first" class="lead">第一次使用，请设置管理员的账号和密码。</p>
        <label>账号<input v-model="user" name="username" autocomplete="username" required maxlength="40" autocapitalize="off" spellcheck="false"></label>
        <label>密码<span class="pw"><input v-model="pass" name="password" :type="shown ? 'text' : 'password'" :autocomplete="first ? 'new-password' : 'current-password'" required :minlength="first ? 8 : undefined" maxlength="200"><button type="button" :aria-pressed="shown" @click="shown = !shown">{{ shown ? '隐藏' : '显示' }}</button></span></label>
        <label v-if="first">再输一次<input v-model="again" name="again" :type="shown ? 'text' : 'password'" autocomplete="new-password" required maxlength="200"></label>
        <p v-if="first" class="tip">至少 8 位。密码只保存加密后的摘要，忘了可以删除 <code>data/desk/account.txt</code> 重新设置。</p>
        <p class="error" role="alert">{{ error }}</p>
        <button class="enter" :disabled="busy || !user || !pass">{{ busy ? '请稍等' : first ? '设置并进入' : '登录' }}<AppIcon name="right" :size="18" /></button>
      </form>
      <router-link to="/" class="back">回到网站</router-link>
    </section>
  </div>
</template>

<style scoped>
.gate { position: relative; min-height: 100dvh; overflow: hidden; display: grid; align-items: center; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.veil { position: absolute; inset: 0; background: linear-gradient(90deg, rgb(4 7 8 / .94), rgb(4 7 8 / .7) 34%, transparent 62%); }
.door { position: relative; width: min(400px, calc(100% - 40px)); margin-left: clamp(20px, 9vw, 150px); padding: 40px 0; }
h1 { font-size: clamp(38px, 5vw, 62px); line-height: 1.1; margin-bottom: 26px; }
.lead { font-size: 17px; color: #d3dcd8; margin-bottom: 18px; }
form { display: grid; gap: 20px; }
form .lead { margin-bottom: 0; }
label { display: grid; gap: 4px; font-size: 14px; font-weight: 550; color: var(--ink-2); }
input { width: 100%; height: 46px; border: 0; border-bottom: 2px solid var(--line-2); outline: none; background: none; font-size: 20px; color: #fff; transition: border-color .2s; }
input:focus { border-color: #fff; }
input:-webkit-autofill { -webkit-text-fill-color: #fff; box-shadow: 0 0 0 60px #0b1112 inset; caret-color: #fff; }
.pw { position: relative; }
.pw input { padding-right: 56px; }
.pw button { position: absolute; right: 0; top: 0; height: 46px; padding: 0 6px; font-size: 14px; color: var(--ink-2); }
.pw button:hover { color: #fff; }
.tip, .how { font-size: 14px; line-height: 1.75; color: var(--ink-2); }
.how p + p { margin-top: 10px; }
.how b { color: var(--ink); }
code { font-family: var(--mono); font-size: .92em; color: #e8edea; }
.error { min-height: 22px; margin: -6px 0; font-size: 14.5px; font-weight: 600; color: #ff9d86; }
.enter { justify-self: start; display: inline-flex; align-items: center; gap: 10px; min-height: 50px; padding: 0 20px 0 26px; border-radius: var(--r); background: #f2f5f3; color: #0b1011; font-size: 16.5px; font-weight: 650; transition: background .15s, transform .2s var(--ease), opacity .15s; }
.enter:hover { background: #fff; transform: translateX(4px); }
.enter:disabled { opacity: .45; pointer-events: none; }
.how + .btn { margin-top: 22px; }
.back { display: table; margin-top: 30px; font-size: 14.5px; color: var(--ink-2); text-decoration: underline; text-underline-offset: 5px; text-decoration-color: rgb(255 255 255 / .3); }
.back:hover { color: #fff; }
@media (max-width: 860px) { .gate { align-items: end; } .veil { background: linear-gradient(0deg, rgb(4 7 8 / .97) 46%, rgb(4 7 8 / .5) 68%, transparent); } .door { padding-bottom: 32px; } }
</style>
