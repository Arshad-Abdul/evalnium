import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss()
  ],
  build: {
    rolldownOptions: {
      output: {
        // Consolidate shared lucide-react icons into 1 chunk instead of 25+ tiny 200-byte icon files
        // that create HTTP waterfalls on hard refresh / fresh deploys.
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'lucide-icons',
              test: /node_modules[\\/]lucide-react/,
              priority: 20,
            },
            {
              name: 'pdf-export',
              test: /node_modules[\\/](jspdf|html2canvas|canvg)[\\/]/,
              priority: 25,
            },
          ],
        },
      },
    },
  },
  server: {
    host: true, // Listens on 0.0.0.0 (all network interfaces, e.g. 10.24.65.78)
    port: 5175,
    strictPort: true,
    allowedHosts: true,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    },
    proxy: {
      '/api': {
        target: 'http://localhost:5050',
        changeOrigin: true,
      }
    }
  }
})
