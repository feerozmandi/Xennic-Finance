var _a;
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
/**
 * The API is served separately (apps/api). In development the Vite dev server
 * proxies /api to it so the SPA can use same-origin relative URLs and never
 * hard-code a backend host into the bundle.
 */
export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        host: '0.0.0.0',
        proxy: {
            '/api': {
                target: (_a = process.env.API_ORIGIN) !== null && _a !== void 0 ? _a : 'http://127.0.0.1:3000',
                changeOrigin: true,
            },
        },
    },
    build: {
        outDir: 'dist',
        sourcemap: true,
        emptyOutDir: true,
    },
});
