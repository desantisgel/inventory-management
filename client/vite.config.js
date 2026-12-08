import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 3000, // must match the CORS allowlist in server/main.py
    strictPort: true
  }
})
