import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.resolve(__dirname, '../..'), '');
  const target = env.DEV_API_TARGET || 'http://localhost:4000';
  return {
    // two vite copies exist in the workspace; plugin types are structurally identical
    plugins: [react(), tailwindcss()] as never,
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
    envDir: path.resolve(__dirname, '../..'),
    server: {
      port: 5173,
      proxy: {
        '/api': { target, changeOrigin: true },
        '/ws': { target, ws: true, changeOrigin: true },
      },
    },
    preview: { proxy: { '/api': { target, changeOrigin: true }, '/ws': { target, ws: true, changeOrigin: true } } },
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            motion: ['framer-motion'],
            charts: ['recharts'],
            query: ['@tanstack/react-query', '@tanstack/react-virtual', 'zustand'],
          },
        },
      },
    },
  };
});
