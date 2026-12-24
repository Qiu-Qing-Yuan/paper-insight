<script setup lang="ts">
import { useLibraryStore } from '../stores/library'
import PaperRow from '../components/PaperRow.vue'

const library = useLibraryStore()
</script>

<template>
  <div class="wrap">
    <header class="page-head">
      <div><h1>浏览历史</h1><p v-if="library.history.length" class="num">最近 {{ library.history.length }} 篇，保存在本机浏览器</p></div>
      <button v-if="library.history.length" class="btn" @click="library.clearHistory()">清空历史</button>
    </header>
    <PaperRow v-for="p in library.history" :key="p.id" :paper="p" show-volume />
    <div v-if="!library.history.length" class="empty"><strong>还没有浏览记录</strong>打开过的论文会按时间倒序列在这里<br><router-link to="/papers" class="btn">浏览论文</router-link></div>
  </div>
</template>
