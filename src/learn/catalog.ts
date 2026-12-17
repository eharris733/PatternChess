import catalog from '../generated/learnCatalog.json';
import type { LearnStudy, LearnStudyMeta } from '../models/learn';

/**
 * The Lichess studies shown as courses on /courses ("Studies"). The bundled
 * index is tiny metadata; each study's move tree is its own lazy chunk
 * (src/generated/learn/<slug>.json), both written by `npm run learn:sync`
 * (scripts/build-learn.ts) from the hand-curated content/learn/catalog.json.
 * Only entries with a `permission` record are ever built.
 */
export const LEARN_STUDIES: readonly LearnStudyMeta[] = (
  catalog as unknown as { studies: LearnStudyMeta[] }
).studies;

export function studyBySlug(slug: string): LearnStudyMeta | null {
  return LEARN_STUDIES.find((s) => s.slug === slug) ?? null;
}

/** A study's page on /courses, or one of its chapters. */
export function studyPath(slug: string, chapterId?: string | null): string {
  return `/courses/study/${slug}${chapterId ? `/${chapterId}` : ''}`;
}

/** The durable chapter key in `profiles.learn_chapters_done` (the course achievements). */
export function studyChapterKey(slug: string, chapterId: string): string {
  return `${slug}/${chapterId}`;
}

/** The first chapter not finished yet, or null when every chapter is done. */
export function nextStudyChapter(
  chapters: ReadonlyArray<{ id: string }>,
  done: ReadonlySet<string>,
): string | null {
  return chapters.find((c) => !done.has(c.id))?.id ?? null;
}

/** Opening studies that teach `family`, one-sided repertoires for the other colour excluded. */
export function studiesForOpening(
  family: string,
  color: 'white' | 'black',
): LearnStudyMeta[] {
  return LEARN_STUDIES.filter(
    (s) =>
      s.category === 'openings' &&
      s.openingFamilies.includes(family) &&
      (s.color == null || s.color === color),
  );
}

const loaders = import.meta.glob<{ default: LearnStudy }>('../generated/learn/*.json');

export async function loadStudy(slug: string): Promise<LearnStudy | null> {
  const load = loaders[`../generated/learn/${slug}.json`];
  if (!load) return null;
  const mod = await load();
  return (mod.default ?? mod) as LearnStudy;
}
