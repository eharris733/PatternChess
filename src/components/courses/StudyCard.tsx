import { Link } from 'react-router-dom';
import { CheckIcon } from '../icons/CheckIcon';
import { useT } from '../../i18n/useT';
import { studyPath } from '../../learn/catalog';
import type { LearnStudyMeta } from '../../models/learn';
import { completedChapters } from '../../state/learnDrillStore';

/** A Lichess study in the /courses list: title, author, chapters, progress. */
export function StudyCard({ study }: { study: LearnStudyMeta }) {
  const t = useT();
  const total = study.chapters.length;
  const finishedIds = completedChapters(study.slug);
  const done = study.chapters.filter((c) => finishedIds.has(c.id)).length;
  const finished = total > 0 && done >= total;
  return (
    <article className="card flex flex-col gap-3" data-testid="study-card" data-slug={study.slug}>
      <Link to={studyPath(study.slug)} className="heading-md hover:underline underline-offset-2">
        {study.title}
      </Link>
      <p className="text-sm text-text-primary">
        {t('courses.study.byAuthor', { author: study.author })} · {t('courses.study.chapters', { count: total })}
      </p>
      {study.description && <p className="text-sm text-text-primary">{study.description}</p>}
      <div className="mt-auto flex items-center justify-between gap-3 pt-1">
        <span className="flex items-center gap-1.5 font-mono text-xs tabular-nums text-text-primary">
          {finished && <CheckIcon className="h-3.5 w-3.5 text-correct" />}
          {done > 0 ? t('courses.study.progress', { done, total }) : null}
        </span>
        <Link to={studyPath(study.slug)} className="btn-outline h-9 px-4 text-xs" data-testid="study-open">
          {finished ? t('courses.study.again') : done > 0 ? t('courses.study.continue') : t('courses.study.start')}
        </Link>
      </div>
    </article>
  );
}
