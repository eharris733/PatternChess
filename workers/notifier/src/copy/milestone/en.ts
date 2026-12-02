// milestone copy, English (feature 7). One set of slots per milestone kind
// (facts/milestones.ts), plus `generic` for an email without d.milestone
// (the content loader failed): every set's pool[0] renders with only the
// milestone's required fields (id, kind, label, detail).
//
// Ids are unique across sets: <slot letter><set letter><n>, set letters
// m = first-mastered, r = path-rung, k = streak, a = rare-achievement,
// g = generic ('sk2' = streak, subject 2). `opener`/`closer` are HTML.
//
// Celebrate with the player's own numbers; the rarity line only when the
// app shows one (>= 20 players counted, achievement_rarity_cache). No
// pitches: rungs unlock things in the app, the email just links the path.

import { v, type VariantPool } from '../variants';
import { esc, plural } from '../../templates/format';
import type { EmailData, MilestoneFacts } from '../../templates/types';

type Kind = MilestoneFacts['kind'];

const m = (d: EmailData) => d.milestone;
const count = (d: EmailData, fallback: number) => m(d)?.count ?? fallback;
/** As the app's rarityLabel: '12%', '2.5%', 'under 1%'. */
const pct = (p: number) => (p < 1 ? 'under 1%' : `${p >= 10 ? Math.round(p) : Math.round(p * 10) / 10}%`);
/** 'only 2.5%' / 'under 1%' (reads after a noun: "Memory Palace: only 2.5% of players have it"). */
const only = (p: number) => (p < 1 ? 'under 1%' : `only ${pct(p)}`);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const Only = (p: number) => cap(only(p));
const rarity = (d: EmailData) => (m(d)?.rarityPct != null && m(d)!.rarityPct! > 0 ? m(d)!.rarityPct! : null);

/** Streak N → its one-liner. */
function streakLine(n: number): string {
  if (n >= 100) return 'A hundred days. That is a habit most players never build.';
  if (n >= 30) return 'A month of showing up. Patterns you see this often turn into reflexes.';
  return 'A full week. Around now, training starts to feel like part of the day.';
}

const firstMastered = {
  subject: [
    v('sm1', () => 'Your first mastered position'),
    v('sm2', (d) => (m(d)?.position ? `Move ${m(d)!.position!.moveNumber}, ${m(d)!.position!.playedSan}: mastered` : null)),
    v('sm3', () => 'One position from your games is now mastered'),
  ] as VariantPool,
  preheader: [
    v('pm1', () => 'Solved on the first try four reviews in a row, at widening gaps.'),
    v('pm2', () => 'The first of many. That one is yours now.'),
  ] as VariantPool,
  opener: [
    v('om1', () =>
      'You mastered your first position: four first-try solves in a row, each review further apart than the last. That is the whole method working.',
    ),
    v('om2', (d) => {
      const p = m(d)?.position;
      if (!p) return null;
      const opening = p.openingName ? ` (${esc(p.openingName)})` : '';
      return `On move ${p.moveNumber} of one of your games${opening}, you played <b>${esc(p.playedSan)}</b>. You've now found the stronger move four reviews in a row, at widening gaps, so it's mastered.`;
    }),
  ] as VariantPool,
  closer: [
    v('cm1', () => 'It comes back every eight weeks so it stays sharp. The rest of your queue is on the same ladder.'),
    v('cm2', (d) => (rarity(d) != null ? `${cap(pct(rarity(d)!))} of PatternChess players have mastered a position so far.` : null)),
    v('cm3', () => 'One down. Every position in your queue can get here the same way.'),
  ] as VariantPool,
};

const pathRung = {
  subject: [
    v('sr1', (d) => `${plural(count(d, 10), 'position')} trained`),
    v('sr2', (d) => `A new rung on your path: ${count(d, 10)} positions`),
    v('sr3', (d) => `You just passed ${count(d, 10)} positions`),
  ] as VariantPool,
  preheader: [
    v('pr1', (d) => (m(d)?.nextAt ? `Next rung: ${m(d)!.nextAt} positions.` : 'Your path has a new rung.')),
    v('pr2', () => 'Every one of them a mistake from your own games.'),
  ] as VariantPool,
  opener: [
    v('or1', (d) => `You've trained <b>${plural(count(d, 10), 'position')}</b> from your own games. That's a new rung on your path.`),
    v('or2', (d) =>
      `${count(d, 10)} positions, each one a mistake from a game you actually played, each one looked at again until the answer was yours. That's a new rung on your path.`,
    ),
    v('or3', (d) => {
      const x = m(d);
      if (!x?.count || !x.nextAt) return null;
      return `<b>${x.count}</b> positions trained, a new rung on your path. The next one is at ${x.nextAt}, ${plural(x.nextAt - x.count, 'position')} away.`;
    }),
  ] as VariantPool,
  closer: [
    v('cr1', () => 'See what it opened up on your path.'),
    v('cr2', () => "A day's plan moves the path by exactly its Train count, so it keeps climbing as long as you keep showing up."),
  ] as VariantPool,
};

const streak = {
  subject: [
    v('sk1', (d) => `${count(d, 7)} days in a row`),
    v('sk2', (d) => `A ${count(d, 7)}-day streak`),
    v('sk3', (d) => (count(d, 7) >= 30 ? `${count(d, 7)} straight days of training` : null)),
  ] as VariantPool,
  preheader: [
    v('pk1', (d) => `${count(d, 7)} days of training, one after another.`),
    v('pk2', (d) => (m(d)?.nextAt ? `Next stop: ${m(d)!.nextAt} days.` : null)),
    v('pk3', () => 'Every one of those days counted.'),
  ] as VariantPool,
  opener: [
    v('ok1', (d) => `You've trained <b>${count(d, 7)} days in a row</b>. ${streakLine(count(d, 7))}`),
    v('ok2', (d) => {
      const longest = d.streakFacts?.longest;
      if (!longest || longest > count(d, 7)) return null;
      return `<b>${count(d, 7)} days in a row</b>, your longest streak yet. ${streakLine(count(d, 7))}`;
    }),
  ] as VariantPool,
  closer: [
    v('ck1', (d) => (m(d)?.nextAt ? `Next stop: ${m(d)!.nextAt} days.` : 'Keep it going.')),
    v('ck2', (d) => (rarity(d) != null ? `${cap(pct(rarity(d)!))} of PatternChess players have reached it.` : null)),
    v('ck3', (d) =>
      d.streakFreezes > 0
        ? `You have ${plural(d.streakFreezes, 'streak freeze')} banked for the day life gets in the way.`
        : null,
    ),
  ] as VariantPool,
};

const rareAchievement = {
  subject: [
    v('sa1', (d) => `Achievement unlocked: ${m(d)?.title ?? m(d)?.label ?? 'a rare one'}`),
    v('sa2', (d) => (m(d)?.title && rarity(d) != null ? `${m(d)!.title}: ${only(rarity(d)!)} of players have it` : null)),
    v('sa3', (d) => (m(d)?.title ? `You earned ${m(d)!.title}` : null)),
  ] as VariantPool,
  preheader: [
    v('pa1', (d) => `${m(d)?.title ?? m(d)?.label ?? 'A rare achievement'} is on your profile now.`),
    v('pa2', (d) => (rarity(d) != null ? `${Only(rarity(d)!)} of PatternChess players have it.` : null)),
  ] as VariantPool,
  opener: [
    v('oa1', (d) => {
      const x = m(d);
      const title = esc(x?.title ?? x?.label ?? 'a rare achievement');
      const what = x?.description ? ` (${esc(x.description.replace(/\.$/, ''))})` : '';
      return `You unlocked <b>${title}</b>${what}.`;
    }),
    v('oa2', (d) => {
      const x = m(d);
      if (!x?.title || rarity(d) == null) return null;
      return `You unlocked <b>${esc(x.title)}</b>. ${Only(rarity(d)!)} of players who train on PatternChess have it.`;
    }),
  ] as VariantPool,
  closer: [
    v('ca1', (d) => {
      const r = rarity(d);
      if (r == null) return 'Not many players have this one.';
      return r < 1 ? 'Fewer than 1 in 100 players have it.' : `That puts you among the ${pct(r)} of players who have it.`;
    }),
    v('ca2', () => 'The full list, with how many players hold each one, is on your achievements page.'),
  ] as VariantPool,
};

const generic = {
  subject: [v('sg1', () => 'A new milestone')] as VariantPool,
  preheader: [v('pg1', () => 'Your training is adding up.')] as VariantPool,
  opener: [v('og1', () => 'You just reached a new milestone. Your training is adding up.')] as VariantPool,
  closer: [v('cg1', () => 'Keep going.')] as VariantPool,
};

export const milestoneEn = {
  sets: { 'first-mastered': firstMastered, 'path-rung': pathRung, streak, 'rare-achievement': rareAchievement, generic },
  label: 'Milestone',
  cta: {
    'first-mastered': 'See your mastered positions',
    'path-rung': 'See your path',
    streak: 'Keep it going',
    'rare-achievement': 'See your achievements',
    generic: 'See your progress',
  } as Record<Kind | 'generic', string>,
  /** Board caption for first-mastered. */
  boardCaption: (p: NonNullable<MilestoneFacts['position']>) => `Move ${p.moveNumber}${p.openingName ? ` · ${p.openingName}` : ''} · mastered`,
  boardAlt: 'Your first mastered position',
  /** MilestoneFacts.label / detail (logged and shown in admin previews). */
  name: {
    'first-mastered': () => 'First mastered position',
    'path-rung': (n: number) => `${n} positions trained`,
    streak: (n: number) => `${n}-day streak`,
    'rare-achievement': (title: string) => title,
  },
  detail: {
    'first-mastered': () => 'Solved on the first try four reviews in a row.',
    'path-rung': (n: number, next: number | null) => (next ? `A new rung on your path. Next: ${next}.` : 'The top rung of your path.'),
    streak: (n: number) => `${n} days of training in a row.`,
    'rare-achievement': (description: string) => description,
  },
};

export type MilestoneCopy = typeof milestoneEn;
