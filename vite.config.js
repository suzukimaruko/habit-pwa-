import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// ✅ セキュリティヘッダー（Vercelでも使えるようにプラグインで設定）
const securityHeaders = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  // HSTS: HTTPSを強制（Vercel経由なら自動で付く）
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
}

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: '習慣トラッカー - ChainHabit',
        short_name: '習慣',
        description: '連鎖メカニクスで毎日の習慣を自動化するアプリ',
        theme_color: '#007AFF',
        background_color: '#F2F2F7',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        // ✅ アプリが使う権限を最小限に宣言
        permissions: ['notifications'],
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable'
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        // ✅ キャッシュ対象を明示的に限定（余計なものをキャッシュしない）
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],

        // ✅ Service Workerのナビゲーションフォールバック
        navigateFallback: '/index.html',

        // ✅ 外部URLへのナビゲーションはSWを通さない
        navigateFallbackDenylist: [/^\/api\//],

        runtimeCaching: []
      }
    }),

    // ✅ 開発サーバーにもセキュリティヘッダーを付ける
    {
      name: 'security-headers',
      configureServer(server) {
        server.middlewares.use((_req, res, next) => {
          Object.entries(securityHeaders).forEach(([key, val]) => {
            res.setHeader(key, val)
          })
          next()
        })
      }
    }
  ]
})
