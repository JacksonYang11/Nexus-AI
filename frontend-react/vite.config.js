import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Serve the guide, its dependencies and the synthetic onboarding workbook, with identical paths in dev and dist.
function payrollGuide() {
  const sources = [
    'docs/算薪流程指南.html', 'docs/flow-guide.css', 'docs/flow-guide.js', 'docs/flow-guide-data.js',
    'frontend/desk-textures.js', 'frontend/records.js', 'frontend/theme.css',
    'frontend/secretary-badge.webp', 'frontend/Nexus-AI-nav.svg', 'frontend/favicon.svg',
  ]
  const files = new Map(sources.map(path => [
    'guide/' + path.replace('算薪流程指南.html', 'index.html'), new URL('../' + path, import.meta.url),
  ]))
  files.set('onboarding-example.xlsx', new URL('../新建公司上传测试/云杉设计有限公司-建档资料.xlsx', import.meta.url))
  const mime = {
    json: 'application/json',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8', svg: 'image/svg+xml', webp: 'image/webp',
  }
  return {
    name: 'payroll-guide',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url.split('?')[0].slice(1)
        if (!files.has(path)) return next()
        res.setHeader('Content-Type', mime[path.split('.').pop()])
        res.end(readFileSync(files.get(path)))
      })
    },
    generateBundle() {
      for (const [fileName, path] of files)
        this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
    },
  }
}

const proxy = { '/v1': {target: process.env.NEXUS_API_ORIGIN || 'http://127.0.0.1:18838'} }

export default defineConfig({
  server: {proxy},
  preview: {proxy},
  base: './',
  plugins: [react(), payrollGuide()],
  build: {
    rollupOptions: {
      input: {main:'index.html', prototype:'prototype.html'},
      output: {
        // Cache the framework separately when the payroll demo changes.
        manualChunks: { react: ['react', 'react-dom/client'] },
      },
    },
  },
})
