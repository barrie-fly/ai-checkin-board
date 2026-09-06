import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Ollama 默认监听 11434。浏览器直连可能被 CORS 拦截，
// 这里用 dev server 代理 /api/ollama -> http://127.0.0.1:11434 彻底绕开。
// 账户系统（/api/auth、/api/state、/api/admin 等）需要代理到本机 Node 后端（默认 8787），
// 否则纯前端 dev 模式下账户功能无法使用。注意顺序：/api/ollama 必须排在 /api 之前。
const OLLAMA_TARGET = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434'
const API_TARGET = process.env.API_TARGET || 'http://127.0.0.1:8787'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5178,
    strictPort: false,
    host: '127.0.0.1',
    proxy: {
      '/api/ollama': {
        target: OLLAMA_TARGET,
        changeOrigin: true,
        // 流式响应不要缓冲
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes) => {
            proxyRes.headers['cache-control'] = 'no-cache'
          })
        },
        rewrite: (p) => p.replace(/^\/api\/ollama/, ''),
      },
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4178,
    proxy: {
      '/api/ollama': {
        target: OLLAMA_TARGET,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/ollama/, ''),
      },
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
      },
    },
  },
})
