import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative paths let the same build work at any address, including
  // GitHub Pages, which serves the site from /chess-analysis/.
  base: './',
  plugins: [react()],
  test: { include: ['tests/**/*.test.ts'] },
})
