<script setup lang="ts">
import { computed, ref } from 'vue'
import { bj } from '../desk/stats'
import { site } from '../site'
import AppIcon from './AppIcon.vue'

// 站长写的公告；关掉以后，同一条不再出现
const KEY = 'pi_notice'
const closed = ref(localStorage.getItem(KEY) || '')
const notice = computed(() => { const n = site.notice; return n?.on && n.id !== closed.value && (!n.until || n.until >= bj(Date.now()).toISOString().slice(0, 10)) ? n : null })
const close = () => { closed.value = notice.value!.id; localStorage.setItem(KEY, closed.value) }
const inside = computed(() => notice.value?.link.replace(/^\/?#/, '').startsWith('/') && !/^https?:/.test(notice.value.link))
</script>

<template>
  <div v-if="notice" class="notice" role="note">
    <p>{{ notice.text }}<template v-if="notice.link"><router-link v-if="inside" :to="notice.link.replace(/^\/?#/, '')">看看</router-link><a v-else :href="notice.link" target="_blank" rel="noopener">看看</a></template></p>
    <button aria-label="关闭公告" @click="close"><AppIcon name="close" :size="17" /></button>
  </div>
</template>

<style scoped>
.notice { display: flex; align-items: center; gap: 12px; min-height: 42px; padding: 6px 12px 6px 32px; background: var(--cloth, var(--c)); color: #fff; font-size: 14.5px; font-weight: 550; }
p { flex: 1; text-align: center; }
a { margin-left: 12px; text-decoration: underline; text-underline-offset: 4px; }
button { display: grid; place-items: center; width: 32px; height: 32px; border-radius: var(--r); }
button:hover { background: rgb(0 0 0 / .2); }
@media (max-width: 760px) { .notice { padding-left: 16px; } p { text-align: left; } }
</style>
