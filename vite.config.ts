import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { devBookProxy } from './scripts/devBookProxy.mjs';

// Pages that embed a YouTube video go without COEP (Safari and Firefox block the
// frame otherwise). Keep in step with public/_headers and src/lib/videoFrames.ts.
const isVideoFramePath = (url: string | undefined): boolean =>
  /^\/courses\/[^/?#]+/.test(url ?? '') || /^\/c\//.test(url ?? '');

const crossOriginIsolation = {
  name: 'cross-origin-isolation',
  configureServer(server: any) {
    server.middlewares.use((req: any, res: any, next: any) => {
      if (!isVideoFramePath(req.url)) res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      next();
    });
  },
  configurePreviewServer(server: any) {
    server.middlewares.use((req: any, res: any, next: any) => {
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
const devPort = Number(process.env.PORT) || 5173;
const apiTarget = `http://localhost:${Number(process.env.PC_API_PORT) || 8788}`;

export default defineConfig((): UserConfig => {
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
          rewrite: (p: string) => p.replace(/^\/pcs/, ''),
        },
        '/pcs': {
          target: 'https://us.i.posthog.com',
          changeOrigin: true,
          rewrite: (p: string) => p.replace(/^\/pcs/, ''),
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
