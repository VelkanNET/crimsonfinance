import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Caminhos relativos: funciona no GitHub Pages (subpasta /crimsonfinance/) e em qualquer hospedagem estática.
  base: './',
  plugins: [react(), tailwindcss()],
});
