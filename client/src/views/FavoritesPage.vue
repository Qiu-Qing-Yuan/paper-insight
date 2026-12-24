<script setup lang="ts">
import { useLibraryStore } from '../stores/library'
import PaperRow from '../components/PaperRow.vue'

const library = useLibraryStore()
</script>

<template>
  <div class="wrap">
    <header class="page-head"><div><h1>我的收藏</h1><p v-if="library.favorites.length" class="num">{{ library.favorites.length }} 篇，保存在本机浏览器</p></div></header>
    <PaperRow v-for="p in library.favorites" :key="p.id" :paper="p" show-volume />
    <div v-if="!library.favorites.length" class="empty"><strong>还没有收藏</strong>在论文列表或详情页点书签图标，论文就会出现在这里<br><router-link to="/papers" class="btn">浏览论文</router-link></div>
  </div>
</template>
