import { useState, type ReactNode } from 'react';
import { YouTubeEmbed, useYouTubeInfo, type YouTubePlayer } from '../youtube/YouTubeEmbed';
import { CloseIcon } from '../icons/CloseIcon';
import { useT } from '../../i18n/useT';

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The lesson's video, on demand: the creator's clip, a timeline you can drag
 * (a mark at each moment of the lesson), Play / Pause, "Go to my move" and a
 * Close button above the clip. Until the clip really plays, its still covers
 * the frame: YouTube shows only black there.
 */
export function LessonVideo({
  player,
  title,
  marks,
  still,
  moment,
  onClose,
}: {
  player: YouTubePlayer;
  title: string;
  /** Every moment's timestamp in the lesson, sorted. */
  marks: readonly number[];
  still?: ReactNode;
  /** The moment the board is at. */
  moment: number | null;
  onClose: () => void;
}) {
  const t = useT();
  const info = useYouTubeInfo(player);
  // Where the handle is while it's dragged.
  const [drag, setDrag] = useState<number | null>(null);

  const lo = player.start ?? 0;
  const hi = Math.max(lo + 1, player.end ?? info.duration ?? (marks.length ? marks[marks.length - 1] + 30 : lo + 60));
  const now = Math.min(hi, Math.max(lo, drag ?? info.currentTime ?? lo));
  const at = (s: number) => `${Math.min(100, Math.max(0, ((s - lo) / (hi - lo)) * 100))}%`;
  const drop = () => {
    if (drag == null) return;
    player.seek(drag);
    setDrag(null);
  };

  return (
    <div className="flex flex-col gap-2" data-testid="lesson-video">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-sm tabular-nums" data-testid="lesson-video-time">
          {clock(now - lo)} / {clock(hi - lo)}
        </span>
        <button
          type="button"
          className="inline-flex h-11 items-center gap-2 border-2 border-text-primary px-3 text-sm font-semibold text-text-primary hover:bg-accent/10"
          onClick={onClose}
          data-testid="lesson-video-close"
        >
          <CloseIcon className="h-4 w-4" />
          {t('lesson.closeVideo')}
        </button>
      </div>
      <YouTubeEmbed player={player} title={title} testId="course-video">
        {still && !player.started() && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="lesson-video-still">
            {still}
          </div>
        )}
      </YouTubeEmbed>
      <div className="relative h-8" data-testid="lesson-video-timeline">
        <div className="absolute inset-x-0 top-1/2 h-2.5 -translate-y-1/2 bg-text-primary/15">
          <i className="absolute inset-y-0 left-0 bg-gold-dark/60" style={{ width: at(now) }} />
          {marks
            .filter((m) => m >= lo && m <= hi)
            .map((m) => (
              <i key={m} className="absolute top-0 h-full w-0.5 bg-text-primary/50" style={{ left: at(m) }} data-testid="lesson-video-mark" />
            ))}
        </div>
        <input
          type="range"
          min={lo}
          max={hi}
          step={1}
          value={Math.floor(now)}
          onChange={(e) => setDrag(Number(e.target.value))}
          onPointerUp={drop}
          onKeyUp={drop}
          onBlur={drop}
          className="video-slider absolute inset-0 h-full w-full"
          aria-label={t('lesson.videoTimeline')}
          aria-valuetext={clock(now)}
          data-testid="lesson-video-slider"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="pill"
          onClick={() => (info.playing ? player.pause() : player.play())}
          data-testid="lesson-video-play"
        >
          {info.playing ? t('lesson.pause') : t('common.play')}
        </button>
        {moment != null && (
          <button type="button" className="pill" onClick={() => player.seek(moment)} data-testid="lesson-video-moment">
            {t('lesson.goToMove')}
            <span className="ml-2 normal-case tabular-nums">{clock(moment)}</span>
          </button>
        )}
      </div>
    </div>
  );
}
