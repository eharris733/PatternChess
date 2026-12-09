#!/usr/bin/env node
// Renders The Lord of the Board's art for iOS: every StoryPortrait
// (src/components/story/StoryPortrait.tsx) in its three expressions as
// story-portrait-<id>-<expr>.imageset, and every scene still
// (SceneSvg in src/components/story/StoryScene.tsx) as story-scene-<id>.imageset,
// so the phone shows the same pictures. The sibling of export-portraits.mjs
// (the Checkham City villains).
// Run: node scripts/bots/export-story-art.mjs
import { build } from 'esbuild';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = join(root, 'node_modules/.cache/export-story-art.mjs');
mkdirSync(dirname(tmp), { recursive: true });
await build({
  stdin: {
    contents: `
      import { createElement } from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { StoryPortrait } from './src/components/story/StoryPortrait';
      import { SceneSvg, SCENES } from './src/components/story/StoryScene';
      import story from './src/bots/lord-of-the-board.json';
      export function renderAll() {
        const out = [];
        const ids = [story.hero.id, ...story.bots.map((b) => b.id)];
        for (const id of ids) for (const expr of ['neutral', 'smug', 'shocked'])
          out.push({ name: 'story-portrait-' + id + '-' + expr, svg: renderToStaticMarkup(createElement(StoryPortrait, { id, expr })), size: [200, 200] });
        for (const id of Object.keys(SCENES))
          out.push({ name: 'story-scene-' + id, svg: renderToStaticMarkup(createElement(SceneSvg, { id, width: 320, height: 200 })), size: null });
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
  loader: { '.css': 'empty' },
  logLevel: 'error',
});
const { renderAll } = await import(pathToFileURL(tmp).href);
const catalog = join(root, 'ios/PatternChess/Resources/Assets.xcassets');
let n = 0;
for (const { name, svg, size } of renderAll()) {
  let out = svg
    // The web's CSS motion hooks mean nothing to the asset catalog.
    .replace(/\s(class|style|data-[a-z-]+|aria-[a-z]+|role)="[^"]*"/g, '');
  if (!out.includes('xmlns=')) out = out.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  // A small natural size (Xcode bakes a bitmap at it); the vector scales up.
  if (size) out = out.replace('<svg', `<svg width="${size[0]}" height="${size[1]}"`);
  const dir = join(catalog, `${name}.imageset`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.svg`), `<?xml version="1.0" encoding="UTF-8"?>\n${out}\n`);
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
console.log(`wrote ${n} story images to ${catalog}`);
