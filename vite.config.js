import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { devBookProxy } from './scripts/devBookProxy.mjs';
// Pages that embed a YouTube video go without COEP (Safari and Firefox block the
// frame otherwise). Keep in step with public/_headers and src/lib/videoFrames.ts.
var isVideoFramePath = function (url) {
    return /^\/courses\/[^/?#]+/.test(url !== null && url !== void 0 ? url : '') || /^\/c\//.test(url !== null && url !== void 0 ? url : '');
};
var crossOriginIsolation = {
    name: 'cross-origin-isolation',
    configureServer: function (server) {
        server.middlewares.use(function (req, res, next) {
            if (!isVideoFramePath(req.url)) res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
            res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
            res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
            next();
        });
    },
    configurePreviewServer: function (server) {
        server.middlewares.use(function (req, res, next) {
            if (!isVideoFramePath(req.url)) res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
            res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
            res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
            next();
        });
    },
};
// Parallel local dev: PORT picks the Vite port (default 5173; when set, it is
// strict so a busy port fails instead of hopping) and PC_API_PORT the
// `scripts/dev-api.sh` port the /api proxy forwards to (default 8788).
var devPort = Number(process.env.PORT) || 5173;
var apiTarget = "http://localhost:".concat(Number(process.env.PC_API_PORT) || 8788);
export default defineConfig(function () {
    return {
        plugins: [
            react(),
            crossOriginIsolation,
            devBookProxy({ root: process.cwd() }),
        ],
        resolve: {
            alias: {
                '@': path.resolve(__dirname, 'src'),
            },
        },
        server: {
            port: devPort,
            strictPort: !!process.env.PORT,
            // Pages Functions don't run under Vite: forward auth + RPC to
            // `wrangler pages dev` on :8788 by default (see CLAUDE.md). The Host header is kept
            // (no changeOrigin) so better-auth builds localhost:5173 URLs and cookies.
            proxy: {
                '/api/auth': { target: apiTarget },
                '/api/rpc': { target: apiTarget },
                '/api/stripe': { target: apiTarget },
                '/api/articles': { target: apiTarget },
                '/api/account': { target: apiTarget },
                // PostHog (src/lib/analytics.ts): prod uses functions/pcs (renames + config
                // rewrite for ad blockers, functions/_shared/posthogProxy.ts); dev only strips the prefix.
                '/pcs/static': {
                    target: 'https://us-assets.i.posthog.com',
                    changeOrigin: true,
                    rewrite: function (p) { return p.replace(/^\/pcs/, ''); },
                },
                '/pcs': {
                    target: 'https://us.i.posthog.com',
                    changeOrigin: true,
                    rewrite: function (p) { return p.replace(/^\/pcs/, ''); },
                },
            },
        },
        preview: { port: 4173 },
        worker: { format: 'es' },
        assetsInclude: ['**/*.wasm'],
        optimizeDeps: { exclude: ['chessground'] },
        // Hidden source maps: emitted for error tooling but no sourceMappingURL in
        // the shipped JS, so browsers never fetch them.
        build: {
          target: 'es2022',
          sourcemap: 'hidden',
          // 10-char hashes (was the default 8), 2026-12-15: renames every built file.
          // A deploy race cached the SPA fallback HTML under a new chunk's name for a
          // year (/assets/* is immutable), at the edge and in browsers; new names are
          // the only way past both.
          rollupOptions: {
            output: {
              entryFileNames: 'assets/[name]-[hash:10].js',
              chunkFileNames: 'assets/[name]-[hash:10].js',
              assetFileNames: 'assets/[name]-[hash:10][extname]',
            },
          },
        },
    };
});
