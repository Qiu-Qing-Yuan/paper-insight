<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ask, desk } from '../../desk/api'
import type { Settings } from '../../desk/api'
import { bj } from '../../desk/stats'
import { log, refresh } from '../../desk/visits'

const settings = ref<Settings | null>(null)
const said = reactive({ keep: '', pass: '', forget: '' })
const acc = reactive({ user: desk.me?.user || '', old: '', pass: '', again: '' })
const today = bj(Date.now()).toISOString().slice(0, 10)
const before = ref(today), sure = ref(false), busy = ref(false)

onMounted(async () => { try { settings.value = await ask<Settings>('settings') } catch (e: any) { said.keep = e.message } })
async function change(patch: Partial<Settings>) {
  said.keep = ''
  try { settings.value = await ask<Settings>('settings', patch); said.keep = '已保存' } catch (e: any) { said.keep = e.message }
}
async function password() {
  if (acc.pass !== acc.again) { said.pass = '两次输入的新密码不一样'; return }
  busy.value = true
  try {
    const { user } = await ask<{ user: string }>('password', { old: acc.old, user: acc.user, pass: acc.pass })
    desk.me!.user = user
    Object.assign(acc, { old: '', pass: '', again: '' })
    said.pass = '已修改。其他地方的登录都已失效'
  } catch (e: any) { said.pass = e.message } finally { busy.value = false }
}
async function forget() {
  if (!sure.value) { sure.value = true; return }
  sure.value = false
  try { await ask('forget', { before: before.value }); said.forget = '已清除'; log.demo ? undefined : refresh() } catch (e: any) { said.forget = e.message }
}
</script>

<template>
  <div class="set">
    <section>
      <h2>账号和密码</h2>
      <p v-if="desk.me?.fixed" class="hint">账号由环境变量 <code>ADMIN_USER</code> 和 <code>ADMIN_PASSWORD</code> 设定，请到运行网站的地方修改。</p>
      <form v-else @submit.prevent="password">
        <label>账号<input v-model="acc.user" class="field" name="username" autocomplete="username" required maxlength="40"></label>
        <label>现在的密码<input v-model="acc.old" class="field" type="password" autocomplete="current-password" required maxlength="200"></label>
        <label>新密码<input v-model="acc.pass" class="field" type="password" autocomplete="new-password" required minlength="8" maxlength="200"></label>
        <label>再输一次<input v-model="acc.again" class="field" type="password" autocomplete="new-password" required maxlength="200"></label>
        <div class="acts"><button class="btn btn-solid" :disabled="busy">修改</button><span role="status">{{ said.pass }}</span></div>
      </form>
    </section>

    <section>
      <h2>访客记录</h2>
      <p class="hint">记录访客的来源网站、国家或地区、设备、看过的页面和论文、站内搜索词。不用 Cookie，不保存 IP；访客编号每天更换，不能跨天认出同一个人。开了「请勿追踪」的浏览器、搜索引擎的爬虫，和登录过后台的浏览器都不计入。访客可以在用户中心关掉统计。</p>
      <template v-if="settings">
        <div class="row"><span id="keep">保留多久</span><div class="seg" role="group" aria-labelledby="keep"><button v-for="[n, name] in ([[30, '30 天'], [90, '90 天'], [180, '半年'], [365, '一年']] as const)" :key="n" :aria-pressed="settings.keepDays === n" @click="change({ keepDays: n })">{{ name }}</button></div></div>
        <div class="row"><span id="board">接收留言</span><div class="seg" role="group" aria-labelledby="board"><button :aria-pressed="settings.board" @click="change({ board: true })">打开</button><button :aria-pressed="!settings.board" @click="change({ board: false })">关闭</button></div></div>
      </template>
      <p class="said" role="status">{{ said.keep }}</p>
      <div class="row"><label for="before">清除这一天和更早的访客记录</label><span class="two"><input id="before" v-model="before" class="field" type="date" :max="today"><button class="btn del" @click="forget" @blur="sure = false">{{ sure ? '确认清除，不能恢复' : '清除' }}</button></span></div>
      <p class="said" role="status">{{ said.forget }}</p>
    </section>

    <section>
      <h2>数据存在哪里</h2>
      <p v-if="desk.me?.storage === 'file'" class="hint">现在存在这台电脑的 <code>data/desk/</code> 文件夹里，只记录访问这台电脑的人，不包括在线网站的访客。</p>
      <p v-else class="hint">现在存在 Redis 里，在线网站和连着同一个 Redis 的电脑看到的是同一份数据。</p>
      <template v-if="desk.me?.storage === 'file'">
        <h3>让在线网站也能统计</h3>
        <ol><li>在 Vercel 项目的 Storage 里接入 Upstash Redis，连接到这个项目。</li><li>在 Settings 的 Environment Variables 里加上 <code>ADMIN_USER</code> 和 <code>ADMIN_PASSWORD</code>。</li><li>重新部署，然后打开网站的 <code>/#/admin</code> 登录。</li></ol>
      </template>
    </section>
  </div>
</template>

<style scoped>
.set { max-width: 820px; margin: 0 auto; padding: 38px 28px 110px; }
section + section { margin-top: 60px; padding-top: 32px; border-top: 1px solid var(--edge); }
h2 { font-size: 27px; }
h3 { margin: 22px 0 6px; font-size: 18px; }
.hint { max-width: 46em; margin: 8px 0 18px; font-size: 15px; line-height: 1.75; color: var(--ink-2); }
form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px 22px; margin-top: 18px; }
form label { display: grid; gap: 6px; font-size: 14px; font-weight: 550; color: var(--ink-2); }
.field { min-height: 44px; background: rgb(255 255 255 / .04); font-size: 16px; color: var(--ink); color-scheme: dark; }
.field:focus { border-color: #fff; box-shadow: none; }
.acts { grid-column: 1 / -1; display: flex; align-items: center; gap: 14px; }
.acts span, .said { font-size: 14px; color: #ffd9a3; }
.said { min-height: 22px; margin-top: 6px; }
.row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px 20px; min-height: 62px; border-bottom: 1px solid var(--edge); font-size: 15px; }
.two { display: flex; gap: 8px; }
.two .field { width: 170px; }
.del { min-height: 44px; color: #ff9d86; }
ol { list-style: decimal; padding-left: 1.4em; font-size: 15px; line-height: 1.9; color: var(--ink-2); }
code { font-family: var(--mono); font-size: .92em; color: var(--ink); }
@media (max-width: 760px) { .set { padding: 24px 16px 80px; } form { grid-template-columns: minmax(0, 1fr); } }
</style>
