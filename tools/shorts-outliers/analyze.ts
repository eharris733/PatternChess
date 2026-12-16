// Claude breaks each outlier down into a reusable format, then merges the
// breakdowns into a playbook for the niche. Runs on the Claude Code CLI
// (`claude -p`, your subscription), never the paid API.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fmtTime, type Media } from './media.ts';
import type { Outlier } from './score.ts';

export const FORMATS = [
  'puzzle', 'trap', 'lesson', 'game-clip', 'commentary', 'meme-edit',
  'story', 'challenge', 'reaction', 'list', 'news',
  'transformation', 'process', 'skit', 'pov', 'interview', 'other',
] as const;
export type Format = (typeof FORMATS)[number];

const HOOK_TYPES = [
  'question', 'challenge', 'bold-claim', 'curiosity-gap', 'shock', 'relatable',
  'authority', 'story-open', 'visual-only',
] as const;
const FIT = ['great', 'ok', 'poor'] as const;
const FOOTAGE = ['board-animation', 'screen-recording', 'real-board', 'face-cam', 'filmed-on-location', 'edit-of-others', 'stock-or-ai', 'mixed'] as const;

export interface VideoAnalysis {
  format: Format;
  formatName: string;
  language: string;
  hook: { firstSeconds: string; type: (typeof HOOK_TYPES)[number]; whyItStops: string };
  beats: { at: string; what: string }[];
  production: {
    faceOnCamera: boolean;
    voiceover: boolean;
    onScreenText: boolean;
    music: boolean;
    footage: (typeof FOOTAGE)[number];
    effort: 'low' | 'medium' | 'high';
  };
  whyItWorked: string[];
  recipe: string;
  usesOthersFootage: boolean;
  adaptation: { fit: (typeof FIT)[number]; idea: string; hook: string; note: string };
}

export interface StealScript {
  title: string;
  hook: string;
  beats: { at: string; onScreen: string; voiceover: string }[];
  caption: string;
  whatToMake: string;
}

export interface StealPlan extends VideoAnalysis {
  scripts: StealScript[];
}

export interface PlaybookFormat {
  name: string;
  format: Format;
  summary: string;
  whyItWorks: string;
  recipe: string;
  hookTemplates: string[];
  production: string;
  exampleVideoIds: string[];
  fit: (typeof FIT)[number];
  ideas: { title: string; hook: string; outline: string }[];
}

export interface Playbook {
  formats: PlaybookFormat[];
  skip: { name: string; why: string }[];
}

const str = { type: 'string' } as const;
const bool = { type: 'boolean' } as const;
const strs = { type: 'array', items: str } as const;
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const ANALYSIS_PROPS = {
  format: { type: 'string', enum: FORMATS },
  formatName: str,
  language: str,
  hook: obj({ firstSeconds: str, type: { type: 'string', enum: HOOK_TYPES }, whyItStops: str }),
  beats: { type: 'array', items: obj({ at: str, what: str }) },
  production: obj({
    faceOnCamera: bool,
    voiceover: bool,
    onScreenText: bool,
    music: bool,
    footage: { type: 'string', enum: FOOTAGE },
    effort: { type: 'string', enum: ['low', 'medium', 'high'] },
  }),
  whyItWorked: strs,
  recipe: str,
  usesOthersFootage: bool,
  adaptation: obj({ fit: { type: 'string', enum: FIT }, idea: str, hook: str, note: str }),
};

export const ANALYSIS_SCHEMA = obj(ANALYSIS_PROPS);

export const STEAL_SCHEMA = obj({
  ...ANALYSIS_PROPS,
  scripts: {
    type: 'array',
    items: obj({
      title: str,
      hook: str,
      beats: { type: 'array', items: obj({ at: str, onScreen: str, voiceover: str }) },
      caption: str,
      whatToMake: str,
    }),
  },
});

export const PLAYBOOK_SCHEMA = obj({
  formats: {
    type: 'array',
    items: obj({
      name: str,
      format: { type: 'string', enum: FORMATS },
      summary: str,
      whyItWorks: str,
      recipe: str,
      hookTemplates: strs,
      production: str,
      exampleVideoIds: strs,
      fit: { type: 'string', enum: FIT },
      ideas: { type: 'array', items: obj({ title: str, hook: str, outline: str }) },
    }),
  },
  skip: { type: 'array', items: obj({ name: str, why: str }) },
});

const SYSTEM = `You are a short-form video strategist. You take a Short that went viral and pull out the format another creator can reuse.

A format is the transferable part: the hook pattern, the structure and pacing, the presentation style, the on-screen text pattern, the payoff and the call to action. Copying a format is how short-form works. Copying the video is not: adaptations never reuse the original's footage, voice, characters, artwork, music or exact script. They use the creator's own material and borrow only the structure. When the video is an edit of other creators' clips, set usesOthersFootage; the format may still be reusable with original footage.

Be concrete. Quote on-screen text and spoken lines when you can see or read them. Write recipes as a reusable template with [SLOTS] in capitals, one beat per step joined with " → ", for example: "[CLAIM: only X% can solve this] on screen 0-2s → position held 3s with a countdown → reveal the move with an arrow → '[QUESTION for the comments]'".

Judge fit honestly against what the creator can actually produce. Plain sentences, no hype words, no emoji.`;

export interface CreatorContext {
  niche: string;
  /** Who the ideas are for: the channel, what it can produce, its material. */
  creator: string;
}

export interface ClaudeOpts {
  model: string;
  timeoutMs?: number;
}

export function runClaude(prompt: string, schema: object, images: string[], opts: ClaudeOpts): Promise<unknown> {
  // An empty working directory, so no project CLAUDE.md or settings ride along;
  // images are copied in and Read is the only tool.
  const cwd = mkdtempSync(join(tmpdir(), 'shorts-outliers-'));
  const names = images.map((p, i) => {
    const name = `image-${i + 1}.jpg`;
    copyFileSync(p, join(cwd, name));
    return name;
  });
  const args = [
    '-p',
    '--model', opts.model,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--tools', names.length ? 'Read' : '',
    ...(names.length ? ['--allowedTools', 'Read'] : []),
    '--no-session-persistence',
    '--strict-mcp-config',
    '--system-prompt', SYSTEM,
  ];
  const fullPrompt = names.length ? `${prompt}\n\nRead ${names.map((n) => `./${n}`).join(' and ')} first.` : prompt;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('claude timed out'));
    }, opts.timeoutMs ?? 240_000);
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    const done = () => {
      clearTimeout(timer);
      rmSync(cwd, { recursive: true, force: true });
    };
    child.on('error', (e) => {
      done();
      reject(e);
    });
    child.on('close', (code) => {
      done();
      try {
        const env = JSON.parse(out) as { is_error?: boolean; result?: string; structured_output?: unknown };
        if (env.is_error) throw new Error(`claude error: ${String(env.result).slice(0, 300)}`);
        resolve(env.structured_output ?? JSON.parse(env.result ?? ''));
      } catch (e) {
        reject(new Error(`claude exited ${code}: ${(e as Error).message} ${err.slice(0, 300)}`));
      }
    });
    child.stdin.end(fullPrompt);
  });
}

export function factSheet(o: Outlier, media: Media): string {
  const v = o.video;
  return [
    `Title: ${v.title}`,
    `Channel: ${o.channel.title}${o.channel.subscribers !== null ? ` (${o.channel.subscribers} subscribers)` : ''}`,
    `Views: ${v.views}, ${o.score.toFixed(1)}x what this channel's Shorts were getting at the time (${Math.round(o.baseline.median)}), posted ${o.ageDays.toFixed(1)} days ago`,
    `Likes: ${v.likes ?? 'hidden'}, comments: ${v.comments ?? 'hidden'}, length: ${v.durationSec}s`,
    v.tags.length ? `Tags: ${v.tags.join(', ')}` : null,
    v.description ? `Description:\n${v.description}` : null,
    `Contact sheet: 10 frames, left to right then top to bottom, at ${media.frameTimes.map(fmtTime).join(', ')}.`,
    media.transcript ? `Auto captions (original language):\n${media.transcript.slice(0, 4000)}` : 'No captions available; rely on the frames.',
  ]
    .filter(Boolean)
    .join('\n');
}

function contextBlock(ctx: CreatorContext): string {
  return `Niche: ${ctx.niche}\nThe creator these ideas are for:\n${ctx.creator}`;
}

export async function analyzeOutlier(o: Outlier, media: Media, ctx: CreatorContext, opts: ClaudeOpts): Promise<VideoAnalysis> {
  const prompt = `Break this Short down into a reusable format.\n\n${contextBlock(ctx)}\n\nThe Short:\n${factSheet(o, media)}\n\nadaptation: one idea that puts this format to work for the creator, the hook they'd open with, and a note on what to change. formatName: a short memorable name for the format (e.g. "Only 1% can solve"), not the video's title.`;
  return (await runClaude(prompt, ANALYSIS_SCHEMA, [media.sheetPath], opts)) as VideoAnalysis;
}

export async function stealPlan(o: Outlier, media: Media, ctx: CreatorContext, opts: ClaudeOpts, scripts = 3): Promise<StealPlan> {
  const prompt = `The creator wants to make their own videos in this Short's format. Break it down, then write ${scripts} ready-to-shoot scripts for the creator that use the same format with the creator's own material: same hook pattern, same beat structure and timing, different content.\n\n${contextBlock(ctx)}\n\nThe Short:\n${factSheet(o, media)}\n\nEach script: title, the hook line, beats with timing (what's on screen, what the voiceover says), a post caption, and whatToMake (the assets the creator needs to produce it). Match the original's length and pacing.`;
  return (await runClaude(prompt, STEAL_SCHEMA, [media.sheetPath], { ...opts, timeoutMs: 360_000 })) as StealPlan;
}

export async function synthesizePlaybook(
  items: { outlier: Outlier; analysis: VideoAnalysis }[],
  ctx: CreatorContext,
  opts: ClaudeOpts,
): Promise<Playbook> {
  const rows = items.map(({ outlier: o, analysis: a }) => ({
    id: o.video.id,
    title: o.video.title,
    channel: o.channel.title,
    views: o.video.views,
    score: Number(o.score.toFixed(1)),
    ageDays: Math.round(o.ageDays),
    format: a.format,
    formatName: a.formatName,
    language: a.language,
    hook: a.hook,
    recipe: a.recipe,
    whyItWorked: a.whyItWorked,
    production: a.production,
    usesOthersFootage: a.usesOthersFootage,
    fit: a.adaptation.fit,
  }));
  const prompt = `These are breakdowns of the Shorts that most outperformed their channels in this niche over the last few weeks (score = views divided by what that channel normally gets).\n\n${contextBlock(ctx)}\n\nMerge them into a playbook: the distinct formats that are breaking out, strongest first (weigh how many Shorts use it and how far they outperformed). Merge near-duplicates into one format. For each: a name, a summary, why it works, one recipe template with [SLOTS], 3 hook templates, production notes, the example video ids (from the input), the fit for the creator, and 3 concrete video ideas for the creator (title, hook line, one-paragraph outline) that use the creator's own material. Put formats that are breaking out but aren't worth it for this creator under skip, with why (for example edits of other people's clips, or production the creator can't do).\n\nBreakdowns (JSON):\n${JSON.stringify(rows)}`;
  return (await runClaude(prompt, PLAYBOOK_SCHEMA, [], { ...opts, timeoutMs: 480_000 })) as Playbook;
}

/** Per-video analyses cached on disk, redone when the creator brief changes. */
export class AnalysisCache {
  private readonly dir: string;
  private readonly briefHash: string;
  constructor(dir: string, ctx: CreatorContext) {
    this.dir = dir;
    this.briefHash = createHash('sha1').update(`${ctx.niche}\n${ctx.creator}`).digest('hex').slice(0, 12);
    mkdirSync(dir, { recursive: true });
  }
  get(videoId: string): VideoAnalysis | null {
    const p = join(this.dir, `${videoId}.json`);
    if (!existsSync(p)) return null;
    const saved = JSON.parse(readFileSync(p, 'utf8')) as { briefHash: string; analysis: VideoAnalysis };
    return saved.briefHash === this.briefHash ? saved.analysis : null;
  }
  set(videoId: string, analysis: VideoAnalysis): void {
    writeFileSync(join(this.dir, `${videoId}.json`), JSON.stringify({ briefHash: this.briefHash, analysis }, null, 2));
  }
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
