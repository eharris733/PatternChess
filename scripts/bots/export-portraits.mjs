#!/usr/bin/env node
// Renders every bot portrait (src/components/bots/BotPortrait.tsx) and
// expression to SVG image sets in the iOS asset catalog
// (portrait-<id>-<expr>.imageset), so the phone shows the same art.
// Run: node scripts/bots/export-portraits.mjs
import { build } from 'esbuild';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = join(root, 'node_modules/.cache/export-portraits.mjs');
mkdirSync(dirname(tmp), { recursive: true });
await build({
  stdin: {
    contents: `
      import { createElement } from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { BotPortraitSvg, PORTRAIT_IDS } from './src/components/bots/BotPortrait';
      export function renderAll() {
        const out = [];
        for (const id of PORTRAIT_IDS) for (const expr of ['neutral', 'smug', 'shocked'])
          out.push({ id, expr, svg: renderToStaticMarkup(createElement(BotPortraitSvg, { id, expr, size: 200 })) });
        return out;
      }`,
    resolveDir: root,
    loader: 'tsx',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  jsx: 'automatic',
  outfile: tmp,
  external: ['react', 'react-dom'],
  logLevel: 'error',
});
const { renderAll } = await import(pathToFileURL(tmp).href);
const catalog = join(root, 'ios/PatternChess/Resources/Assets.xcassets');
let n = 0;
for (const { id, expr, svg } of renderAll()) {
  const name = `portrait-${id}-${expr}`;
  const dir = join(catalog, `${name}.imageset`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.svg`), `<?xml version="1.0" encoding="UTF-8"?>\n${svg}\n`);
  writeFileSync(
    join(dir, 'Contents.json'),
    JSON.stringify({
      images: [{ filename: `${name}.svg`, idiom: 'universal' }],
      info: { author: 'xcode', version: 1 },
      properties: { 'preserves-vector-representation': true, 'template-rendering-intent': 'original' },
    }),
  );
  n++;
}
rmSync(tmp);
console.log(`wrote ${n} portraits to ${catalog}`);
