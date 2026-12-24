<script setup lang="ts">
withDefaults(defineProps<{ name: keyof typeof paths; size?: number }>(), { size: 20 })
</script>

<script lang="ts">
const paths = {
  home: 'M4 20V6h4v14M8 20V4h5v16M13 8l4-1 3 13-4 .8zM3 20h18',
  overview: 'M4 5h2M10 5h2M16 5h2M4 12h2M10 12h2M16 12h2M4 19h2M10 19h2',
  atlas: 'M12 4.500a1.500 1.500 0 100-.01M5 10a1.500 1.500 0 100-.01M19 11a1.500 1.500 0 100-.01M8 19a1.500 1.500 0 100-.01M16.500 18.500a1.500 1.500 0 100-.01M6.300 10.900l1.400 6.500M10.800 6.300L6.300 9.300M13.300 6.800l4.300 4.100M18.500 13.800L17 17',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  whole: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  dice: 'M5 5h14v14H5zM9 9h.01M15 15h.01M15 9h.01M9 15h.01M12 12h.01',
  papers: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7',
  cloud: 'M4 7V5h11v2M9.5 5v14M7 19h5M14 12v-1.5h7V12M17.5 10.500V19M16 19h3',
  chart: 'M4 5h14M4 10h9M4 15h11M4 20h5',
  star: 'M6 3h12v18l-6-4.500L6 21z',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  user: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c.6-4 3.800-6 8-6s7.400 2 8 6',
  feedback: 'M4 4h16v12H10l-4 4v-4H4z',
  search: 'M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.400 1.400M17.600 17.600L19 19M5 19l1.400-1.400M17.600 6.400L19 5',
  moon: 'M20 14.500A8.500 8.500 0 119.500 4 7 7 0 0020 14.500z',
  close: 'M6 6l12 12M18 6L6 18',
  down: 'M6 9l6 6 6-6',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  external: 'M14 4h6v6M20 4l-9 9M17 14v6H4V7h6',
  pin: 'M12 21s7-6.200 7-11.500A7 7 0 005 9.500C5 14.800 12 21 12 21zM12 7.500a2.200 2.200 0 100 4.400 2.200 2.200 0 000-4.400z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  check: 'M5 12.500l4.500 4.500L19 7',
  filter: 'M4 6h16M7 12h10M10 18h4',
  sidebar: 'M4 4h16v16H4zM9 4v16',
}
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="paths[name]" />
  </svg>
</template>
