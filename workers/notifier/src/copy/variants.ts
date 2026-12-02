// The copy-variant engine (feature 2 infrastructure).
//
// A kind's copy (src/copy/<kind>/<locale>.ts) declares named SLOTS (subject,
// preheader, opener, closer, …), each a pool of variants. A variant is a
// function of EmailData that returns its text, or null when it needs data the
// player doesn't have (e.g. a featured position): null variants are skipped.
//
//   const subject: VariantPool = [
//     v('s1', (d) => `Today's plan: ${planLine(d)}`),        // pool[0]: must always render
//     v('s2', (d) => d.featured ? `You played ${d.featured.playedSan} here` : null),
//   ];
//
// Picking (pickVariant / pickSlots) is deterministic for a player, kind,
// local date and slot (hash of `variantSeed|kind|slot`), so a preview, a dry
// run and the real send agree, and avoids the id this player got last time
// for this kind (EmailData.lastVariant, the previous email_sends.variant)
// whenever another renderable variant exists.
//
// Ids: unique within a kind across all its slots — by convention the slot's
// letter plus a number ('s1', 'p2', 'o3', 'c1'). Never reuse a retired id for
// different copy: ids are the stats key. pickSlots joins the picked ids into
// the email's variant id, `<kind>:<id>.<id>…` in slot order, plus `@<locale>`
// after the kind for non-English copy ('daily_plan@es:s1.p2.o1.c1').

import { hash32 } from '../hash';
import type { EmailData, EmailKind, Locale } from '../templates/types';

export interface Variant<T = string> {
  id: string;
  render: (d: EmailData) => T | null;
}
export type VariantPool<T = string> = readonly Variant<T>[];

/** Shorthand for a variant. */
export function v<T = string>(id: string, render: (d: EmailData) => T | null): Variant<T> {
  return { id, render };
}

export interface Picked<T> {
  id: string;
  value: T;
}

/**
 * One variant from `pool` for this seed: renders every variant, drops the
 * nulls, drops `avoid` when anything else is left, then picks by hash.
 * `force` (preview overrides) wins when it names a renderable variant.
 * Throws when nothing renders: pool[0] must always render.
 */
export function pickVariant<T>(
  pool: VariantPool<T>,
  d: EmailData,
  seed: string,
  avoid?: ReadonlySet<string> | string | null,
  force?: ReadonlySet<string> | null,
): Picked<T> {
  const rendered: Picked<T>[] = [];
  for (const variant of pool) {
    const value = variant.render(d);
    if (value !== null) rendered.push({ id: variant.id, value });
  }
  if (rendered.length === 0) throw new Error(`copy: no renderable variant in [${pool.map((x) => x.id).join(', ')}]`);
  if (force) {
    const forced = rendered.find((r) => force.has(r.id));
    if (forced) return forced;
  }
  const avoidSet = typeof avoid === 'string' ? new Set([avoid]) : avoid;
  const fresh = avoidSet ? rendered.filter((r) => !avoidSet.has(r.id)) : rendered;
  const choices = fresh.length > 0 ? fresh : rendered;
  return choices[hash32(seed) % choices.length];
}

/** The slot ids inside a combined variant id ('daily_plan@es:s3.o1' → {s3, o1}). */
export function variantSlotIds(variant: string | null | undefined): Set<string> {
  if (!variant) return new Set();
  const colon = variant.indexOf(':');
  const ids = colon >= 0 ? variant.slice(colon + 1) : variant;
  return new Set(ids.split('.').filter(Boolean));
}

/** `<kind>[@<locale>]:<ids>` */
export function variantId(kind: EmailKind, locale: Locale, ids: readonly string[]): string {
  return `${kind}${locale === 'en' ? '' : `@${locale}`}:${ids.join('.')}`;
}

type Slots = Record<string, VariantPool<unknown>>;
type SlotValues<S extends Slots> = { [K in keyof S]: S[K] extends VariantPool<infer T> ? T : never };

/**
 * Picks one variant per slot (in the object's key order) and returns the
 * values plus the combined variant id for email_sends.variant. Each slot is
 * seeded separately, avoids the id it had in `d.lastVariant`, and honours
 * `d.variantOverride` ('s2.o1', previews only).
 */
export function pickSlots<S extends Slots>(
  kind: EmailKind,
  locale: Locale,
  slots: S,
  d: EmailData,
): { values: SlotValues<S>; variant: string } {
  const avoid = variantSlotIds(d.lastVariant);
  const force = d.variantOverride ? variantSlotIds(d.variantOverride) : null;
  const values = {} as Record<string, unknown>;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const [slot, pool] of Object.entries(slots)) {
    for (const x of pool) {
      if (seen.has(x.id)) throw new Error(`copy: duplicate variant id ${x.id} in ${kind}`);
      seen.add(x.id);
    }
    const picked = pickVariant(pool, d, `${d.variantSeed}|${kind}|${slot}`, avoid, force);
    values[slot] = picked.value;
    ids.push(picked.id);
  }
  return { values: values as SlotValues<S>, variant: variantId(kind, locale, ids) };
}
