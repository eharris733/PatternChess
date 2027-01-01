import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
            if (!isVideoFramePath(req.url))
                res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
            res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
            res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
            next();
        });
    },
    configurePreviewServer: function (server) {
        server.middlewares.use(function (req, res, next) {
            if (!isVideoFramePath(req.url))
                res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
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
// Every build puts its hashed files in its own folder, /s/<build>/ (2026-12-15).
// During a deploy, a browser holding the new index.html can ask an edge still on
// the old deployment for a new file; the old deployment answers with the SPA
// fallback (index.html). When every build shared /assets/*, that HTML went out
// with the folder's year-long immutable header and was cached under the JS name
// at the edge and in browsers. Now `_headers` marks only this build's folder
// immutable (stampAssetHeaders), so a file from another build is never one of
// its paths: the fallback goes out with the HTML defaults and is revalidated.
var buildId = (process.env.CF_PAGES_COMMIT_SHA ||
    (function () {
        try {
            return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
        }
        catch (_a) {
            return '';
        }
    })() ||
    Date.now().toString(36)).slice(0, 10);
var assetDir = "s/".concat(buildId);
/** Writes this build's folder into dist/_headers (public/_headers says `/s/BUILD/*`). */
var stampAssetHeaders = {
    name: 'stamp-asset-headers',
    apply: 'build',
    closeBundle: function () {
        var file = path.resolve(__dirname, 'dist/_headers');
        if (!existsSync(file))
            return;
        var text = readFileSync(file, 'utf8');
        if (!text.includes('/s/BUILD/*'))
            throw new Error('public/_headers lost its /s/BUILD/* rule');
        writeFileSync(file, text.replace('/s/BUILD/*', "/".concat(assetDir, "/*")));
    },
};
export default defineConfig(function () {
    return {
        plugins: [
            react(),
            crossOriginIsolation,
            stampAssetHeaders,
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
                '/api/discord': { target: apiTarget },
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
            // This build's own folder: see buildId above.
            assetsDir: assetDir,
            rollupOptions: {
                output: {
                    entryFileNames: "".concat(assetDir, "/[name]-[hash:10].js"),
                    chunkFileNames: "".concat(assetDir, "/[name]-[hash:10].js"),
                    assetFileNames: "".concat(assetDir, "/[name]-[hash:10][extname]"),
                },
            },
        },
    };
});
