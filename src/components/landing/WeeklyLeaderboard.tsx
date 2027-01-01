import { SIGNUP_PATH } from '../../lib/nextPath';
import { Link } from 'react-router-dom';
import { SupporterMark } from '../SupporterMark';
import { ChessTitle } from '../ChessTitle';
import { FlairBadge } from '../FlairBadge';
import { PUBLIC_LEADERBOARD_SNAPSHOT, usePublicLeaderboard } from '../../hooks/usePublicLeaderboard';
import { trackCtaClick } from '../../services/funnelService';
import type { PublicLeaderboardRow } from '../../services/db/leaderboard';
import { useT } from '../../i18n/useT';

// en-US for English (stable prerendered HTML); the visitor's language otherwise.
const formats = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string): Intl.NumberFormat {
  const tag = locale === 'en' ? 'en-US' : locale;
  let f = formats.get(tag);
  if (!f) {
    f = new Intl.NumberFormat(tag);
    formats.set(tag, f);
  }
  return f;
}

/** Fewer rows than this reads as an empty gym; hide the section instead. */
const MIN_ROWS = 3;

const PLATFORM_LABEL = { lichess: 'Lichess', chesscom: 'Chess.com' } as const;

/** "Lichess · 1540 Blitz"; whichever parts are known. */
function playerDetail(r: PublicLeaderboardRow): string | null {
  const parts: string[] = [];
  if (r.platform) parts.push(PLATFORM_LABEL[r.platform]);
  if (r.rating) {
    const cat = r.ratingCategory ? ` ${r.ratingCategory[0].toUpperCase()}${r.ratingCategory.slice(1)}` : '';
    parts.push(`${r.rating}${cat}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Top 5 trainers by blunders reviewed over the last 7 days. Renders from the
 * build-time snapshot on first paint (prerendered HTML), then updates in place
 * from the anon `leaderboard.public` RPC. A live answer with fewer rows than
 * the snapshot (or an RPC error) keeps the snapshot, so the section never
 * shrinks or disappears after it has been laid out; every row reserves its
 * detail line so swapping rows never changes the section's height.
 */
export function WeeklyLeaderboard() {
  const t = useT();
  const { data: live } = usePublicLeaderboard();
  const minLiveRows = Math.max(MIN_ROWS, PUBLIC_LEADERBOARD_SNAPSHOT.rows.length);
  const data = live && live.rows.length >= minLiveRows ? live : PUBLIC_LEADERBOARD_SNAPSHOT;
  if (data.rows.length < MIN_ROWS) return null;

  return (
    <section className="border-b-2 border-text-primary">
      <div className="max-w-6xl mx-auto px-6 py-16 lg:py-20">
        <div className="mb-10 border-b-2 border-text-primary pb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-mono uppercase tracking-tight text-2xl sm:text-3xl text-text-primary">
            {t('weekly.title')}
          </h2>
          <span className="font-mono uppercase text-[10px] tracking-[0.12em] text-text-secondary">
            {t('weekly.subtitle')}
          </span>
        </div>
        <div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-6 items-start">
          <div className="border-2 border-text-primary bg-surface">
            <div className="flex items-center gap-4 px-5 py-2 border-b-2 border-text-primary font-mono uppercase text-[10px] tracking-[0.12em] text-text-secondary">
              <span className="w-6 shrink-0">#</span>
              <span className="flex-1">{t('weekly.player')}</span>
              <span>{t('weekly.reviewed')}</span>
            </div>
            <ol className="m-0 p-0 list-none divide-y-2 divide-text-primary">
              {data.rows.map((r) => {
                const detail = playerDetail(r);
                return (
                  <li key={`${r.rank}-${r.label}`} className="flex items-center gap-4 px-5 py-3">
                    <span
                      className={
                        'font-mono tabular-nums text-lg w-6 shrink-0 ' +
                        (r.rank === 1 ? 'text-gold-dark' : 'text-text-secondary')
                      }
                    >
                      {r.rank}
                    </span>
                    <span className="flex-1 min-w-0 flex flex-col">
                      <span className="flex items-center gap-2 min-w-0">
                        <ChessTitle title={r.title} />
                        <span className="truncate text-text-primary">{r.label}</span>
                        <SupporterMark badge={r.supporter} className="shrink-0 inline-flex" />
                        <FlairBadge flair={r.flair} className="hidden sm:inline-flex" />
                      </span>
                      <span className="font-mono uppercase text-[10px] leading-4 tracking-[0.08em] text-text-secondary truncate">
                        {detail ?? '\u00a0'}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-lg text-text-primary">
                      {numberFormat(t.locale).format(r.value)}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
          <div className="border-2 border-text-primary bg-text-primary text-bg p-6 flex flex-col gap-4">
            <div>
              <div className="font-mono uppercase tracking-tight text-sm sm:text-base">
                {t('weekly.yourName')}
              </div>
              <div className="font-sans text-bg/70 text-sm mt-1">
                {t('weekly.body')}
              </div>
            </div>
            <Link
              to={SIGNUP_PATH}
              onClick={() => trackCtaClick('leaderboard')}
              className="self-start font-mono uppercase tracking-tight text-sm border-2 border-bg bg-gold-dark text-bg px-6 py-3 rounded-none shadow-[3px_3px_0_#F4F4F0] hover:shadow-[1px_1px_0_#F4F4F0] hover:translate-x-[2px] hover:translate-y-[2px] transition-all whitespace-nowrap"
            >
              {t('weekly.join')}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
