import { defineConfig, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import { createWeddingDemo } from './server/wedding.mjs'

function weddingRoutes(server: ViteDevServer | PreviewServer) {
  const demo = createWeddingDemo()
  server.httpServer?.once('close', demo.close)
  server.middlewares.use(demo.middleware)
}

export default defineConfig({
  plugins: [react(), {
    name: 'local-wedding-demo',
    apply: 'serve',
    configureServer: weddingRoutes,
    configurePreviewServer: weddingRoutes,
  }],
  server: {
    fs: {
      // Vite replaces its default deny list when a custom one is supplied.
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/server/wedding*', '**/.vite-temp/**'],
    },
  },
  build: {
    rollupOptions: {
      input: ['index.html', 'wedding.html'],
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          motion: ['framer-motion'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
})
