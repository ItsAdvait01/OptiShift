import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { themeConfigReload } from './theme-config-reload.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), themeConfigReload()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
  },
})
