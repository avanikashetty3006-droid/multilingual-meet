import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SHARED_PROXY = {
  '/api': {
    target: 'http://127.0.0.1:8000',
    changeOrigin: true,
  },
  '/ws': {
    target: 'ws://127.0.0.1:8000',
    ws: true,
    changeOrigin: true,
  },
  '/audio': {
    target: 'http://127.0.0.1:8001',
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    proxy: SHARED_PROXY,
  },
  preview: {
    port: 5173,
    host: true,
    allowedHosts: true,
    proxy: SHARED_PROXY,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          livekit: ['livekit-client', '@livekit/components-react'],
          vendor: ['react', 'react-dom', 'react-router-dom', 'lucide-react'],
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
  test: {
    globals: true,
    environment: 'node',
  },
});
