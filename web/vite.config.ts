import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolve } from 'node:path';

export default defineConfig(({ command, isPreview }) => ({
  // GitHub Pages serves the app from a folder named after the repo.
  base: command === 'build' || isPreview ? '/house-billing/' : '/',
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'House Billing',
        short_name: 'House',
        description: 'Monthly rent and electricity billing',
        theme_color: '#14201c',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      },
      workbox: {
        // The default list leaves out fonts.
        globPatterns: ['**/*.{js,css,html,woff2}'],
        // The /pay/ page is for tenants: never serve the app shell in its place.
        navigateFallbackDenylist: [/\/pay\//],
      },
    }),
  ],
  server: { fs: { allow: ['..'] } },
  build: {
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), pay: resolve(import.meta.dirname, 'pay/index.html') },
    },
  },
}));
