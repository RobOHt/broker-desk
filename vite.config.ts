import { defineConfig } from 'vite'
import { cloudflare } from '@cloudflare/vite-plugin'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import stylex from '@stylexjs/unplugin/vite'

export default defineConfig({
  plugins: [
    stylex({
      dev: process.env.NODE_ENV !== 'production',
      useCSSLayers: false,
      treeshakeCompensation: true,
    }),
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
    tanstackStart(),
    react(),
  ],
})
