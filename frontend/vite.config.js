import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    'import.meta.env.VITE_DEMO_MODE': JSON.stringify(process.env.VITE_DEMO_MODE === 'true' ? 'true' : 'false'),
  },
  server: {
    host: '127.0.0.1',
    port: Number(process.env.DEMO_PORT ?? 5173),
    strictPort: true,
    allowedHosts: process.env.DEMO_QUICK_TUNNEL === 'true' ? ['.trycloudflare.com'] : [],
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_error, _request, response) => {
            if (response && !response.headersSent && typeof response.writeHead === 'function') {
              response.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              response.end(JSON.stringify({ error: 'The local API is unavailable. Please retry.' }));
            }
          });
        },
      },
    },
  },
});
