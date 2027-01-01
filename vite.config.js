import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      includeAssets: ['logo_git.jpg', 'logo_couleur.png'],
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,jpg,png,svg,woff2}']
      },
      devOptions: {
        enabled: true,
        type: 'module'
      },
      manifest: {
        id: '/',
        name: 'Club Génie',
        short_name: 'ClubGénie',
        description: 'Application de gestion du Club Génie Informatique & Télécoms',
        theme_color: '#4f46e5',
        background_color: '#0f172a',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      }
    })
  ],
  build: {
    target: 'es2015',
    cssTarget: 'chrome61'
  }
})