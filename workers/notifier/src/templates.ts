// Barrel: the templates live in templates/ (types.ts, layout.ts, blocks.ts,
// format.ts, kinds/<kind>.ts). Kept so existing imports ('./templates') work.
export * from './templates/types';
export { renderEmail, RENDERERS, type KindRenderer } from './templates/index';
export type { Block, PlanRow } from './templates/blocks';
