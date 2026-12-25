<script setup lang="ts">
import { usePapersStore } from '../stores/papers'

// 按内容搜索时，整卷摘要还在路上，或没有取到
const store = usePapersStore()
</script>

<template>
  <span v-if="store.textsBusy" class="text-note" role="status">正在读取摘要，摘要里提到的随后补上</span>
  <span v-else-if="store.textsFailed" class="text-note" role="status">摘要没有读到，这里只有标题和作者里的结果。<button class="link" @click="store.loadTexts()">再试一次</button></span>
</template>

<style scoped>
.text-note { font-size: 14px; color: var(--ink-3); }
</style>
