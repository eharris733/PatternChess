// The app D1 through the wrangler CLI (no SDK; the same approach as
// scripts/social/cloudflare.ts). Local by default, against the
// .wrangler/state copy scripts/dev-api.sh serves (or --persist-to); remote
// only when the caller passes { remote: true } (the GitHub workflow).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT, wranglerEnv } from '../social/env.ts';
import { LogSafeError } from './noteWriter.ts';

/** What the note job needs from a database (a fake in tests). */
export interface NotesDb {
  query<T>(sql: string): Promise<T[]>;
  /** Runs several statements (a batch of upserts). */
  exec(sql: string): Promise<void>;
  label: string;
}

export interface D1Target {
  remote: boolean;
  /** Local only: the wrangler state directory (default .wrangler/state). */
  persistTo?: string;
}

/**
 * Runs wrangler. A failure becomes a LogSafeError with the exit status only:
 * execFileSync's own error carries the command line and wrangler's output,
 * which can quote fact values or the notes' SQL (the Actions log is public).
 */
function wrangler(args: string[]): string {
  try {
    return execFileSync('npx', ['wrangler', ...args], {
      cwd: REPO_ROOT,
      env: wranglerEnv(),
      encoding: 'utf8',
      maxBuffer: 512 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (e) {
    const status = (e as { status?: unknown }).status;
    throw new LogSafeError(`wrangler d1 execute failed (exit ${typeof status === 'number' ? status : 'unknown'})`);
  }
}

function targetArgs(t: D1Target): string[] {
  return [
    'd1', 'execute', 'patternchess-app',
    t.remote ? '--remote' : '--local',
    '--config', 'd1/wrangler.jsonc',
    ...(t.remote ? [] : ['--persist-to', t.persistTo ?? '.wrangler/state']),
  ];
}

export function wranglerDb(t: D1Target): NotesDb {
  return {
    label: t.remote ? 'remote D1' : `local D1 (${t.persistTo ?? '.wrangler/state'})`,
    async query<T>(sql: string): Promise<T[]> {
      const out = wrangler([...targetArgs(t), '--json', '--command', sql]);
      let parsed: Array<{ results: T[] }>;
      try {
        parsed = JSON.parse(out);
      } catch {
        throw new LogSafeError(`wrangler d1 execute returned no JSON (${out.length} B)`);
      }
      return parsed[0]?.results ?? [];
    },
    async exec(sql: string): Promise<void> {
      const dir = mkdtempSync(join(tmpdir(), 'pc-notes-sql-'));
      try {
        const file = join(dir, 'notes.sql');
        writeFileSync(file, sql);
        wrangler([...targetArgs(t), '--yes', '--file', file]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
