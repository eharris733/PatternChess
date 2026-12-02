// The full-plan section (feature 5, templates/sections/plan.ts) and the
// plan sentence (templates/format.ts planLine), English. Step titles and
// queue words match the app's plan card (src/i18n/en.json plan.*).

// Local helper: templates/format.ts imports this file (planLine), so no import back.
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const planEn = {
  lesson: {
    title: "Today's lesson",
    /** "Caro-Kann Foundations · Day 3: The Advance Variation" */
    next: (course: string, day: number, lesson: string) => `${course} · Day ${day}: ${lesson}`,
    done: (course: string) => `${course}: done for today`,
  },
  /** "Fix 10 blunders" */
  train: (n: number) => `Fix ${plural(n, 'blunder')}`,
  openings: (n: number) => `Review ${plural(n, 'opening')}`,
  endgames: (n: number) => `Play ${plural(n, 'endgame')}`,
  play: (n: number) => `Play ${plural(n, 'game')}`,
  /** "0/10 today" */
  progress: (done: number, goal: number) => `${Math.min(done, goal)}/${goal} today`,
  done: 'Done',
  inQueue: (n: number) => `${n.toLocaleString('en-US')} in queue`,
  queueClear: 'Queue clear: practice ahead',
  playLocked: 'Unlocks when your plan is done.',
  /** planLine with the full plan: "10 positions, 3 opening reviews, 2 endgames and 1 game". */
  line: {
    positions: (n: number) => plural(n, 'position'),
    openings: (n: number) => plural(n, 'opening review'),
    endgames: (n: number) => plural(n, 'endgame'),
    games: (n: number) => plural(n, 'game'),
    join: (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join('')),
  },
};

export type PlanCopy = typeof planEn;
