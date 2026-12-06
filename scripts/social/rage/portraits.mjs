import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = join(import.meta.dirname, '../../..');
const tmp = join(root, 'node_modules/.cache/rage-portraits.mjs');
await build({
  stdin: { contents: `
    import { createElement } from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import { BotPortraitSvg, PORTRAIT_IDS } from './src/components/bots/BotPortrait';
    export function renderAll() { const out = [];
      for (const id of PORTRAIT_IDS) for (const expr of ['neutral','smug','shocked'])
        out.push({ id, expr, svg: renderToStaticMarkup(createElement(BotPortraitSvg, { id, expr, size: 400 })) });
      return out; }`, resolveDir: root, loader: 'tsx' },
  bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', outfile: tmp, external: ['react','react-dom'], logLevel: 'error',
});
const { renderAll } = await import(pathToFileURL(tmp).href);
const dir = process.argv[2]; mkdirSync(dir, { recursive: true });
for (const { id, expr, svg } of renderAll()) writeFileSync(join(dir, `${id}-${expr}.svg`), svg);
console.log('ok');
