import roster from './roster.json';
import type { PlayStyle } from './maiaPolicy';

/**
 * The bot ladder: you are Bishopman, cleaning up Checkham City one villain at
 * a time (original parodies of a comic rogues' gallery). Pure and shared by
 * the client, the server (`bots.recordGame` enforces the ladder) and the iOS
 * app (which bundles roster.json; BotRosterTests checks it parses).
 */

export type QuoteKind = 'greet' | 'check' | 'botCapture' | 'yourCapture' | 'win' | 'loss' | 'draw';

export interface Bot {
  id: string;
  name: string;
  /** The rating it plays like (its Maia net). */
  elo: number;
  /** Maia net: public/maia/maia-<net>.onnx. */
  net: number;
  color: string;
  tagline: string;
  style: PlayStyle;
  /** Comic panel before the first game. */
  intro: string;
  /** Comic panel once beaten (teases the next villain). */
  defeat: string;
  quotes: Record<QuoteKind, string[]>;
}

export interface Hero {
  id: string;
  name: string;
  tagline: string;
  quotes: Record<'win' | 'loss' | 'draw', string[]>;
}

export const HERO: Hero = roster.hero as Hero;
export const CITY: string = roster.city;
export const BOTS: readonly Bot[] = roster.bots as Bot[];

/** The first two villains are open to everyone from the start. */
export const FREE_BOTS = 2;

export function botById(id: string): Bot | undefined {
  return BOTS.find((b) => b.id === id);
}

export function ladderIndex(id: string): number {
  return BOTS.findIndex((b) => b.id === id);
}

/**
 * Open: one of the first two, the one right after a beaten villain, or any
 * of them for a supporter.
 */
export function isBotUnlocked(id: string, beaten: ReadonlySet<string>, supporter: boolean): boolean {
  const i = ladderIndex(id);
  if (i < 0) return false;
  if (supporter || i < FREE_BOTS) return true;
  return beaten.has(BOTS[i - 1].id);
}

/** The first villain not yet beaten (null once the Clown is down). */
export function nextBot(beaten: ReadonlySet<string>): Bot | null {
  return BOTS.find((b) => !beaten.has(b.id)) ?? null;
}

/** A quote for the moment; `rand` in [0, 1). */
export function quote(bot: Pick<Bot, 'quotes'>, kind: QuoteKind, rand = Math.random()): string {
  const list = bot.quotes[kind] ?? [];
  return list.length ? list[Math.floor(rand * list.length) % list.length] : '';
}

export function heroQuote(kind: 'win' | 'loss' | 'draw', rand = Math.random()): string {
  const list = HERO.quotes[kind];
  return list[Math.floor(rand * list.length) % list.length];
}
