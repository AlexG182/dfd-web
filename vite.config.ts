import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// La compilación genera un único dfd.html autocontenido que se puede abrir
// con doble clic, sin servidor ni conexión a internet.
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
});
