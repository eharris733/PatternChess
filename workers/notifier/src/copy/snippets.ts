// Small English text helpers for the copy pools (group B: welcome, ready,
// daily_plan, weekly_report, confirm). Data-only formatting: nothing here
// invents a number, every value comes from EmailData.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'YYYY-MM-DD' → 'Nov 28'; null for anything else. */
export function shortDate(iso: string | null | undefined): string | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  if (!m) return null;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${Number(m[3])}` : null;
}

/** `text` when it fits in `max` characters, else null (a variant that would run long sits out). */
export function fit(text: string, max: number): string | null {
  return text.length <= max ? text : null;
}

/** 'is' / 'are' for a count. */
export function isAre(n: number): string {
  return n === 1 ? 'is' : 'are';
}

/** First letter lower-cased ('Missed fork' → 'missed fork'), for labels mid-sentence. */
export function lowerFirst(s: string): string {
  return s ? s[0].toLowerCase() + s.slice(1) : s;
}

/** Positions today asks for: the goal, or fewer when fewer are due. */
export function todaysCount(goal: number, due: number): number {
  return Math.max(0, Math.min(goal, due));
}
