import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LessonPlayer } from '../components/courses/LessonPlayer';
import { Skeleton } from '../components/Skeleton';
import { themeName } from '../components/endgame/EndgameThemes';
import { useT } from '../i18n/useT';
import { loadEndgameLesson } from '../lib/courseLessons';
import { parseTheme, themeLessonSlug } from '../lib/endgameThemes';
import { useLearnedEndgames } from '../hooks/useLearnedEndgames';

/**
 * The short lesson behind a named ending (/endgames/lesson/:theme): our own
 * positions from `content/endgames/`, in the same player as course lessons.
 * Finishing goes straight into practicing that position against the bot.
 */
export function EndgameLessonRoute() {
  const t = useT();
  const navigate = useNavigate();
  const { theme: param = '' } = useParams();
  const theme = parseTheme(param);
  const slug = theme ? themeLessonSlug(theme) : null;
  const { markLearned } = useLearnedEndgames();
  const query = useQuery({
    queryKey: ['endgameLesson', slug],
    queryFn: () => loadEndgameLesson(slug!),
    enabled: !!slug,
    staleTime: Infinity,
  });
  if (!theme || !slug || (query.isSuccess && !query.data)) return <Navigate to="/endgames" replace />;
  const study = query.data;
  if (!study) return <Skeleton className="mx-auto h-96 w-full max-w-5xl" />;
  const back = `/endgames?theme=${theme}`;
  return (
    <div className="mx-auto max-w-6xl" data-testid="endgame-lesson">
      <LessonPlayer
        key={slug}
        study={study}
        ownNotes
        onChapterComplete={(i) => {
          if (i === study.chapterData.length - 1) markLearned(theme);
        }}
        back={{ to: back, label: themeName(theme, t) }}
        finishLabel={t('eg.theme.practiceNow')}
        onFinish={() => navigate(back, { state: { practice: theme } })}
      />
    </div>
  );
}
