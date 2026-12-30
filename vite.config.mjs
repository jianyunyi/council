import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

const apiPort = process.env.SOCIAL_PORT || '4319';

export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
});
