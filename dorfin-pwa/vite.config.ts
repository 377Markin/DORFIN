import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
      manifest: {
        name: 'DORFIN',
        short_name: 'DORFIN',
        description: 'Tu compañero de entrenamiento inteligente',
        theme_color: '#0F0B1E',
        background_color: '#0F0B1E',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
  {
    src: 'web-app-manifest-192x192.png',
    sizes: '192x192',
    type: 'image/png',
  },
  {
    src: 'web-app-manifest-512x512.png',
    sizes: '512x512',
    type: 'image/png',
    purpose: 'any maskable',
  },
],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Las respuestas de la API NO se cachean aquí: la caché vive en IndexedDB, por usuario
        // (docs/arquitectura/lectura-offline.md). La regla anterior apuntaba a un dominio que la
        // app no usa y, de usarlo, habría guardado datos personales sin separar usuarios.
        // main.tsx borra la caché 'api-cache' que pudiera haber dejado.
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:8000', changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') },
    },
  },
})
