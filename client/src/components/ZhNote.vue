<script setup lang="ts">
import { autoZh, googleUrl, packProgress, translate, zhOf } from '../zh'
import type { Paper } from '../types'
import { computed } from 'vue'

// 译文下面的一行说明：来源、出错时的办法、自动翻译开关
const props = defineProps<{ paper: Paper }>()
const state = computed(() => zhOf(props.paper))
</script>

<template>
  <p class="note" aria-live="polite">
    <template v-if="packProgress !== null">正在下载浏览器的中文语言包 <span class="num">{{ Math.round(packProgress * 100) }}%</span></template>
    <template v-else-if="state.busy">正在译成中文</template>
    <template v-else-if="state.error">
      {{ state.error }}。
      <button v-if="state.need === 'consent'" class="link" @click="translate(paper, true)">用浏览器自带的翻译（首次要下载语言包）</button>
      <button v-else class="link" @click="translate(paper)">再试一次</button>
      <a class="link" :href="googleUrl(paper)" target="_blank" rel="noopener">在 Google 翻译里看</a>
    </template>
    <template v-else><span>{{ state.zh?.by ? `译文来自${/^[A-Za-z]/.test(state.zh.by) ? ' ' : ''}${state.zh.by}` : '机器翻译' }}，专业术语已统一，仅供参考</span></template>
    <label><input v-model="autoZh" type="checkbox">以后打开论文都自动译</label>
  </p>
</template>

<style scoped>
.note { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin-top: 18px; font-family: var(--ui); font-size: 13.5px; color: var(--ink-3); }
label { display: inline-flex; align-items: center; gap: 7px; margin-left: auto; cursor: pointer; }
input { accent-color: var(--c); width: 15px; height: 15px; }
</style>
