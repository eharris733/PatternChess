import { useEffect, useRef, useState } from 'react';
import { YouTubeEmbed, useYouTubeInfo, type YouTubePlayer } from '../youtube/YouTubeEmbed';
import { useT } from '../../i18n/useT';

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Where "Play this part" stops: the next moment after `from`, else the clip's end. */
export function partEnd(marks: readonly number[], from: number, clipEnd: number | null): number | null {
  return marks.find((m) => m > from + 1) ?? clipEnd;
}

/**
 * The lesson's video, on demand: the creator's clip, a thin timeline with a
 * marker at each moment of the lesson and the playhead, "Play this part"
 * (plays to the next moment, then pauses) and "Close video".
 */
export function LessonVideo({
  player,
  title,
  marks,
  onClose,
}: {
  player: YouTubePlayer;
  title: string;
  /** Every moment's timestamp in the lesson, sorted. */
  marks: readonly number[];
  onClose: () => void;
}) {
  const t = useT();
  const info = useYouTubeInfo(player);
  // The moment "Play this part" stops at, while it plays.
  const [stopAt, setStopAt] = useState<number | null>(null);
  const fallback = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lo = player.start ?? 0;
  const hi = Math.max(lo + 1, player.end ?? info.duration ?? (marks.length ? marks[marks.length - 1] + 30 : lo + 60));
  const now = info.currentTime ?? lo;
  const at = (s: number) => `${Math.min(100, Math.max(0, ((s - lo) / (hi - lo)) * 100))}%`;

  const clearFallback = () => {
    if (fallback.current) clearTimeout(fallback.current);
    fallback.current = null;
  };

  // Poll the player's reported time: pause on the next moment.
  useEffect(() => {
    if (stopAt == null) return;
    if (!info.playing && info.currentTime != null && info.currentTime >= stopAt - 0.5) setStopAt(null);
    else if (info.currentTime != null && info.currentTime >= stopAt - 0.25) {
      player.pause();
      setStopAt(null);
    }
  }, [info.currentTime, info.playing, stopAt, player]);
  useEffect(() => {
    if (stopAt == null) clearFallback();
  }, [stopAt]);
  useEffect(() => clearFallback, []);

  const playPart = () => {
    if (info.playing) {
      player.pause();
      setStopAt(null);
      return;
    }
    const from = now;
    const end = partEnd(marks, from, player.end ?? info.duration);
    player.play();
    if (end == null) return;
    setStopAt(end);
    // In case the player never reports its time: stop by the clock.
    clearFallback();
    fallback.current = setTimeout(() => {
      player.pause();
      setStopAt(null);
    }, (end - from) * 1000 + 600);
  };

  return (
    <div className="flex flex-col gap-2" data-testid="lesson-video">
      <YouTubeEmbed player={player} title={title} testId="course-video" />
      <div
        className="relative h-2.5 bg-text-primary/15"
        role="img"
        aria-label={`${t('lesson.videoTimeline')}: ${clock(now)}`}
        data-testid="lesson-video-timeline"
      >
        {marks
          .filter((m) => m >= lo && m <= hi)
          .map((m) => (
            <i key={m} className="absolute top-0 h-full w-0.5 bg-text-primary/50" style={{ left: at(m) }} data-testid="lesson-video-mark" />
          ))}
        <i
          className="absolute -top-1 h-[18px] w-1.5 -ml-[3px] bg-gold-dark transition-[left] duration-200"
          style={{ left: at(now) }}
          data-testid="lesson-video-playhead"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="pill" onClick={playPart} data-testid="lesson-video-play">
          {info.playing ? t('lesson.pause') : t('lesson.playPart')}
          <span className="ml-2 normal-case tabular-nums">{clock(now)}</span>
        </button>
        <button type="button" className="btn-ghost" onClick={onClose} data-testid="lesson-video-close">
          {t('lesson.closeVideo')}
        </button>
      </div>
    </div>
  );
}
