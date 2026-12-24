import { ref } from 'vue'

// 初始主题由 index.html 的内联脚本写入，这里只读取与切换
const isDark = ref(document.documentElement.getAttribute('data-theme') === 'dark')

export function useTheme() {
  function toggleTheme() {
    isDark.value = !isDark.value
    const theme = isDark.value ? 'dark' : 'light'
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('acl_theme', theme)
  }
  return { isDark, toggleTheme }
}
