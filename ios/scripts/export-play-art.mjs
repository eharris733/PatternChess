#!/usr/bin/env node
// The Play tab's art, taken from the web's own sources into image sets:
//   city-landmark-<i>, city-clue-<i>, city-signal   src/components/play/CityArt.tsx
//   board-skin-<id>                                 public/boards/<id>-v1.svg
//   music-on, music-off                             src/components/story/MusicToggle.tsx
// iOS can't load a raw SVG at run time, and its renderer skips nested <svg>
// elements (the boards are 64 of them), so those become clipped groups.
// The skylines and the rain are drawn in Features/Play/CityArt.swift.
// Run from anywhere: node ios/scripts/export-play-art.mjs
import { build } from 'esbuild';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const catalog = join(root, 'ios/PatternChess/Resources/Assets.xcassets');
const tmp = join(root, 'node_modules/.cache/export-play-art.mjs');
mkdirSync(dirname(tmp), { recursive: true });
await build({
  stdin: {
    contents: `
      import { createElement } from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { Landmark, Clue, Signal } from './src/components/play/CityArt';
      const r = (c, p) => renderToStaticMarkup(createElement(c, p));
      export const landmarks = [...Array(8).keys()].map((i) => r(Landmark, { i }));
      export const clues = [...Array(8).keys()].map((i) => r(Clue, { i }));
      export const signal = r(Signal, {});`,
    resolveDir: root,
    loader: 'tsx',
  },
  bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', outfile: tmp,
  external: ['react', 'react-dom'], loader: { '.css': 'empty' }, logLevel: 'error',
});
const art = await import(pathToFileURL(tmp).href);
rmSync(tmp);

/** `vector: false` bakes a bitmap at the natural size (the boards: hundreds of paths). */
function write(name, svg, vector = true, template = false) {
  const dir = join(catalog, `${name}.imageset`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.svg`), `<?xml version="1.0" encoding="UTF-8"?>\n${svg}\n`);
  writeFileSync(join(dir, 'Contents.json'), JSON.stringify({
    images: [{ filename: `${name}.svg`, idiom: 'universal' }],
    info: { author: 'xcode', version: 1 },
    properties: { 'preserves-vector-representation': vector, 'template-rendering-intent': template ? 'template' : 'original' },
  }));
}
/** The drawing inside its <svg>, in a new frame (room for strokes that leave the web's viewBox). */
const reframe = (svg, [x, y, w, h], size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${size[0]}" height="${size[1]}">` +
  svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '').replace(/\s(class|aria-[a-z]+)="[^"]*"/g, '') + '</svg>';
/** The clock tower's "?" as strokes: no font in the asset catalog. */
const question = (x, y, s) => {
  const d = 'M-15 -50q0 -18 16 -18q17 0 17 16q0 11 -11 18q-7 5 -7 13M0 -6v.5';
  const line = (c, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return `<g transform="translate(${x} ${y}) scale(${s})">${line('#14141A', 19)}${line('#9BE08A', 12)}</g>`;
};

art.landmarks.forEach((svg, i) =>
  write(`city-landmark-${i}`, reframe(svg.replace(/<text[^>]*\sx="(\d+)"\sy="(\d+)"[^>]*>\?<\/text>/g, (_, x, y) => question(+x, +y, 1)), [-10, -24, 380, 360], [190, 180])));
art.clues.forEach((svg, i) => write(`city-clue-${i}`, reframe(svg, [0, 0, 60, 60], [60, 60])));
write('city-signal', reframe(art.signal, [740, 20, 310, 400], [155, 200]));

const notes = '<path d="M9 18V6l11-2v12" fill="none" stroke="#000" stroke-width="2.4"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>';
for (const [name, extra] of [['music-on', ''], ['music-off', '<path d="M3 3l18 18" fill="none" stroke="#000" stroke-width="2.4"/>']])
  write(name, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">${notes}${extra}</svg>`, true, true);

for (const file of readdirSync(join(root, 'public/boards')).filter((f) => /-v\d+\.svg$/.test(f))) {
  let n = 0;
  const flat = readFileSync(join(root, 'public/boards', file), 'utf8').trim()
    .replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')
    .replace(/<svg x="(\d+)" y="(\d+)"[^>]*>/g, (_, x, y) => {
      n++;
      // The clip goes on an inner group: CoreSVG applies it before the group's own transform.
      return `<g transform="translate(${x} ${y})"><g clip-path="url(#sq)">`;
    })
    .replace(/<\/svg>/g, '</g></g>');
  if (n !== 64) throw new Error(`${file}: ${n} squares`);
  write(`board-skin-${file.replace(/-v\d+\.svg$/, '')}`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="400" height="400"><defs><clipPath id="sq"><rect width="100" height="100"/></clipPath></defs>${flat}</svg>`, false);
}
console.log(`wrote ${art.landmarks.length} landmarks, ${art.clues.length} clues, the signal and the boards to ${catalog}`);
