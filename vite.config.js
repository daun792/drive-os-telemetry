import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  base: './',
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  optimizeDeps: { entries: ['index.html'] },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('@firebase/') || id.includes('/firebase/')) return 'firebase';
          if (id.includes('chart.js')) return 'charts';
          if (id.includes('/vue') || id.includes('@vue/')) return 'vue';
        },
      },
    },
  },
});
