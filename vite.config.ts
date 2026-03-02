import { defineConfig } from 'vite';
import electron from 'vite-plugin-electron/simple';

export default defineConfig({
  plugins: [
    electron({
      main: {
        entry: 'electron/main.ts',
        vite: {
          build: {
            rollupOptions: {
              // These stay in node_modules and are loaded at runtime by Electron
              external: ['bufferutil', 'utf-8-validate', 'grandiose'],
            },
          },
        },
      },
      preload: {
        input: 'electron/preload.ts',
      },
      renderer: {},
    }),
  ],
  build: {
    rollupOptions: {
      input: {
        main: './index.html',
        output: './output.html'
      }
    }
  }
});