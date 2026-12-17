import type { ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BackLink } from '../components/BackLink';
import { Skeleton } from '../components/Skeleton';
import { LessonPlayer } from '../components/courses/LessonPlayer';
import { CheckIcon } from '../components/icons/CheckIcon';
import { useAuth } from '../auth/useAuth';
import { useT } from '../i18n/useT';
import { loadStudy, nextStudyChapter, studyBySlug, studyChapterKey, studyPath } from '../learn/catalog';
import type { LearnChapter, LearnStudy, LearnStudyMeta } from '../models/learn';
import { authService } from '../services/authService';
import { completedChapters, markChapterCompleted } from '../state/learnDrillStore';

/**
 * A Lichess study as a course (/courses/study/:slug/:chapter?). The study page
 * lists its chapters; a chapter plays through the shared LessonPlayer, then
 * the next one opens. No pacing and no supporter gate. Progress is the old
 * Learn progress: per browser in localStorage (`pc.learn.done.<slug>`), plus
 * `profiles.learn_chapters_done` for the course achievements. Every page
 * credits the author and links the study (or chapter) on Lichess.
 */
export function StudyCourseRoute() {
  const { slug = '', chapter: chapterId } = useParams();
  const meta = studyBySlug(slug);
  const query = useQuery({
    queryKey: ['study', slug],
    queryFn: () => loadStudy(slug),
    enabled: !!meta,
    staleTime: Infinity,
  });

  if (!meta) return <Navigate to="/courses" replace />;
  if (query.isPending) {
    return (
      <div className="max-w-5xl mx-auto flex flex-col gap-4">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  const study = query.data;
  if (!study) return <Navigate to="/courses" replace />;
  if (!chapterId) return <StudyOverview study={study} />;
  const index = study.chapterData.findIndex((c) => c.id === chapterId);
  if (index < 0) return <Navigate to={studyPath(slug)} replace />;
  return <StudyChapter key={chapterId} study={study} index={index} />;
}

function Credit({ meta, chapter }: { meta: LearnStudyMeta; chapter?: LearnChapter }) {
  const t = useT();
  const author = chapter?.annotator ?? meta.author;
  const authorUrl = chapter?.annotator ? `https://lichess.org/@/${chapter.annotator}` : meta.authorUrl;
  const link = (href: string, children: ReactNode) => (
    <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">
      {children}
    </a>
  );
  return (
    <p className="text-sm text-text-primary" data-testid="study-credit">
      {t.rich('courses.study.byAuthor', { author: authorUrl ? link(authorUrl, author) : author })}
      {' · '}
      {link(chapter?.url || meta.studyUrl, t('courses.study.viewOnLichess'))}
      {meta.permissionNote && <span className="block text-xs mt-1">{meta.permissionNote}</span>}
    </p>
  );
}

function StudyOverview({ study }: { study: LearnStudy }) {
  const t = useT();
  const chapters = study.chapterData;
  const done = completedChapters(study.slug);
  const next = nextStudyChapter(chapters, done);
  const allDone = chapters.length > 0 && next == null;
  const started = chapters.some((c) => done.has(c.id));
  const startId = next ?? chapters[0]?.id;

  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-6" data-testid="study-page">
      <header className="flex flex-col gap-3">
        <BackLink to="/courses" label={t('nav.courses')} />
        <h1 className="heading-xl">{study.title}</h1>
        <Credit meta={study} />
        {study.description && <p className="text-text-primary">{study.description}</p>}
        {startId && (
          <div>
            <Link to={studyPath(study.slug, startId)} className="btn-primary" data-testid="study-start">
              {allDone ? t('courses.study.again') : started ? t('courses.study.continue') : t('courses.study.start')}
            </Link>
          </div>
        )}
      </header>

      <ol className="card !p-0 flex flex-col" data-testid="study-chapters">
        {chapters.map((c, i) => (
          <li key={c.id} className="border-b border-text-primary/15 last:border-b-0">
            <Link
              to={studyPath(study.slug, c.id)}
              className="flex items-center gap-3 px-4 py-3 text-text-primary hover:bg-accent/10"
              data-testid="study-chapter"
            >
              <span className="w-6 shrink-0 font-mono text-xs tabular-nums">
                {done.has(c.id) ? <CheckIcon className="h-4 w-4 text-correct" /> : i + 1}
              </span>
              <span className="min-w-0 text-sm font-semibold">{c.name}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

function StudyChapter({ study, index }: { study: LearnStudy; index: number }) {
  const t = useT();
  const navigate = useNavigate();
  const { profile, refreshProfile } = useAuth();
  const chapter = study.chapterData[index];

  // The player runs the whole study from this chapter on; each finished
  // chapter is recorded as it completes.
  const recordChapter = (i: number) => {
    const done = study.chapterData[i];
    if (!done) return;
    markChapterCompleted(study.slug, done.id);
    const key = studyChapterKey(study.slug, done.id);
    if (profile && !profile.learnChaptersDone.includes(key)) {
      void authService
        .markLearnChapterDone(key)
        .then(() => refreshProfile())
        .catch((err) => console.warn('[study] record chapter failed', err));
    }
  };

  const header = (
    <>
      <h1 className="heading-lg">{study.title}</h1>
      <Credit meta={study} chapter={chapter} />
    </>
  );

  return (
    <div className="max-w-6xl mx-auto" data-testid="study-chapter-page">
      <LessonPlayer
        study={study}
        initialChapter={index}
        noteAuthor={study.author}
        onChapterComplete={recordChapter}
        header={header}
        back={{ to: studyPath(study.slug), label: study.title }}
        finishLabel={t('courses.study.finish')}
        onFinish={() => navigate(studyPath(study.slug))}
      />
    </div>
  );
}
