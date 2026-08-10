import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const projectRoot = fileURLToPath(new URL('.', import.meta.url));
export default defineConfig({
    plugins: [react()],
    build: {
        rollupOptions: {
            input: {
                popup: resolve(projectRoot, 'index.html'),
                detail: resolve(projectRoot, 'detail.html'),
                background: resolve(projectRoot, 'src/background/background.ts'),
            },
            output: {
                entryFileNames: (chunkInfo) => chunkInfo.name === 'background'
                    ? 'background.js'
                    : 'assets/[name]-[hash].js',
                chunkFileNames: 'assets/[name]-[hash].js',
                assetFileNames: 'assets/[name]-[hash][extname]',
            },
        },
    },
});
