import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Gera um único index.html (JS + CSS embutidos) que abre com duplo clique.
export default defineConfig({
  // Caminhos relativos: funciona no GitHub Pages (subpasta /crimsonfinance/) e em qualquer hospedagem estática.
  base: './',
  plugins: [react(), tailwindcss(), viteSingleFile()],
  build: { outDir: 'dist-single' },
});
