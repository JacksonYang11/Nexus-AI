import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Cache the framework separately when the payroll demo changes.
        manualChunks: { react: ['react', 'react-dom/client'] },
      },
    },
  },
})
