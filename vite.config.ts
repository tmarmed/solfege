import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Chemins relatifs : le site fonctionne dans un sous-dossier (GitHub Pages).
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 4000 },
})
