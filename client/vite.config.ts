import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// 轻量数据（论文列表、摘要分片、词表）与本机服务器用同一份代码生成
const slim = createRequire(import.meta.url)('../server/slim.js')
const DATA = path.resolve(import.meta.dirname, 'public/data')

function slimData(): Plugin {
  let out = ''
  return {
    name: 'slim-data',
    configResolved(c) { out = path.resolve(c.root, c.build.outDir, 'data') },
    configureServer(server) {
      server.middlewares.use('/data', (req, res, next) => {
        const body = slim.pick(DATA, (req.url || '').split('?')[0])
        if (!body) return next()
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-cache')
        res.end(body)
      })
    },
    closeBundle() { slim.writeAll(DATA, out) },
  }
}

/** 把「哪个网址要用哪些代码文件」写进 index.html，好让浏览器提前下载 */
function pagesAhead(): Plugin {
  return {
    name: 'pages-ahead',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        if (!bundle) return html
        const chunks = Object.values(bundle).filter(f => f.type === 'chunk')
        const entry = chunks.find(c => c.isEntry)!
        const pages: Record<string, string[]> = {}
        for (const c of chunks) {
          const name = /views\/(\w+)Page\.vue$/.exec(c.facadeModuleId || '')?.[1]
          if (!c.isDynamicEntry || !name) continue
          const files = new Set<string>()
          const walk = (file: string) => {
            const f = bundle[file]
            if (f?.type !== 'chunk' || f === entry || files.has(`/${file}`)) return
            files.add(`/${file}`)
            f.viteMetadata?.importedCss.forEach(css => files.add(`/${css}`))
            f.imports.forEach(walk)
          }
          walk(c.fileName)
          pages[name === 'PaperDetail' ? 'paper' : name.toLowerCase()] = [...files]
        }
        return html.replace('/*PAGES*/{}', JSON.stringify(pages))
      },
    },
  }
}

export default defineConfig({
  plugins: [vue(), slimData(), pagesAhead()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8000'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
})
