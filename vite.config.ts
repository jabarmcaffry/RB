import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

const allowedHosts = ['rb-bjvc.onrender.com'];

export default defineConfig({
  plugins: [reactRouter()],
  server: { allowedHosts },
  preview: { allowedHosts },
});
