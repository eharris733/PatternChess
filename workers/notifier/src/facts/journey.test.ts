// Audit row 3.7: the journey facts loader against the real D1 schema, and the
// line the streak-at-risk and daily-plan emails print from it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../../functions/_shared/rpc/testD1';
import { cheapestJump, jumpOptions, mapById } from '../../../../src/lib/journey';
import { localTime } from '../rules/time';
import { journeyLine } from '../templates/sections/journey';
import type { Decision } from '../rules/types';
import type { EmailData } from '../templates/types';
import { journeyLoader } from './journey';
import type { CandidateFacts, LoaderRow } from './types';

// Tuesday 2026-12-01 14:00 in New York.
const NOW = new Date('2026-12-01T19:00:00.000Z');
const A = '00000001-0000-4000-8000-000000000000';
const B = '00000002-0000-4000-8000-000000000000';
let db: TestD1;
const exec = (sql: string, ...params: (string | number | null)[]) => db.sqlite.prepare(sql).run(...params);

function addUser(id: string) {
  const t = '2026-10-01T00:00:00.000Z';
  exec('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)', id, id, `${id}@x.com`, t, t);
}

function row(id: string): LoaderRow {
  return {
    userId: id,
    facts: { id, timezone: 'America/New_York' } as CandidateFacts,
    decision: { kind: 'daily_plan', local: localTime(NOW, 'America/New_York'), meta: null } as Decision,
    kind: 'daily_plan',
  };
}

beforeEach(async () => {
  db = await openTestD1();
  addUser(A);
  addUser(B);
});
afterEach(() => db.close());

describe('journeyLoader', () => {
  it('reads rent held since the last collection and the gold to the cheapest jump', async () => {
    const hamlet = mapById('hamlet')!;
    exec("INSERT INTO journey_state (user_id, map, positions, rent_through, updated_at) VALUES (?, 'hamlet', ?, '2026-11-28', ?)", A, JSON.stringify({ hamlet: 'c3' }), NOW.toISOString());
    exec("INSERT INTO journey_squares (user_id, map, square, claimed_at) VALUES (?, 'hamlet', 'c3', ?)", A, NOW.toISOString());
    exec("INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at) VALUES ('g1', ?, 20, 20, 'position', 'x', ?)", A, NOW.toISOString());
    const out = await journeyLoader.load(db, [row(A), row(B)], NOW);
    const next = cheapestJump(jumpOptions(hamlet, { at: 'c3', claimed: ['c3'], open: true }, { gold: 20, baron: false, discountPct: 0, firstJump: false }))!;
    expect(out.get(A)).toEqual({ rentWaiting: 30, estate: 'Mill', estates: 1, goldToNextJump: Math.max(0, next.cost - 20), firstJump: false });
    // Never started the journey: nothing to tell.
    expect(out.has(B)).toBe(false);
  });
});

describe('journeyLine', () => {
  const d = (journey: EmailData['journey'], locale: EmailData['locale'] = 'en') => ({ locale, journey }) as EmailData;
  it('prints rent, then the next jump, as facts', () => {
    expect(journeyLine(d({ rentWaiting: 30, estate: 'Mill', estates: 1, goldToNextJump: 45, firstJump: false }))).toBe(
      "Your Mill has 30 gold waiting. It pays out when you train. You're 45 gold from your next jump on the map.",
    );
    expect(journeyLine(d({ rentWaiting: 0, estate: null, estates: 0, goldToNextJump: null, firstJump: true }))).toBe('Your first jump on the map is free.');
    expect(journeyLine(d({ rentWaiting: 0, estate: null, estates: 2, goldToNextJump: 0, firstJump: false }, 'es'))).toBe('Ya tienes el oro para tu próximo salto en el mapa.');
    expect(journeyLine(d(undefined))).toBeNull();
  });
});
