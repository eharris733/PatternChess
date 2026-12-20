import { useState } from 'react';
import clsx from 'clsx';
import { courseViewsLabel, type Course } from '../../lib/courseCatalog';
import { courseKindLabel, courseThumbnailVideo, youtubeThumbnailUrl } from '../../lib/courses';

// YouTube's own still for the course's first lesson. i.ytimg.com answers with
// `Cross-Origin-Resource-Policy: cross-origin` and `Access-Control-Allow-Origin: *`,
// so the images load on our cross-origin-isolated pages (COEP require-corp);
// crossOrigin="anonymous" keeps that true even if the CORP header goes away.
//
// `sddefault` (640x480) exists for every catalog video but `maxresdefault`
// doesn't, and both 4:3 stills letterbox a 16:9 frame: object-cover in a 16:9
// box crops the bars exactly. A missing still falls back to `hqdefault`, then
// to the plain overlay on ink.
const QUALITIES = ['sddefault', 'hqdefault'] as const;
const SMALL_QUALITIES = ['mqdefault', 'hqdefault'] as const;

function useThumbnailSrc(videoId: string | null, qualities: readonly string[]) {
  const [step, setStep] = useState(0);
  const quality = qualities[step];
  return {
    src: videoId && quality ? youtubeThumbnailUrl(videoId, quality) : null,
    fail: () => setStep((s) => s + 1),
  };
}

function PlayGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <path d="M8 5.5v13l10.5-6.5L8 5.5z" fill="currentColor" />
    </svg>
  );
}

/**
 * A course card's cover: the first lesson's YouTube still with what you'll do
 * on top (the kind of course, how many lessons, the title, the creator), so a
 * card reads at a glance like the video it comes from.
 */
export function CourseThumbnail({ course, className }: { course: Course; className?: string }) {
  const { src, fail } = useThumbnailSrc(courseThumbnailVideo(course), QUALITIES);
  const lessons = course.days.length;
  const views = courseViewsLabel(course);
  return (
    <div
      className={clsx('relative aspect-video overflow-hidden bg-neutral-900', className)}
      data-testid="course-thumb"
    >
      {src && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          crossOrigin="anonymous"
          onError={fail}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/95 from-10% via-black/50 via-45% to-black/0" aria-hidden />
      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <span className="border-2 border-text-primary bg-surface px-2 py-0.5 font-mono text-[11px] uppercase tracking-tight text-text-primary">
          {courseKindLabel(course)}
        </span>
        <span className="border-2 border-text-primary bg-text-primary px-2 py-0.5 font-mono text-[11px] uppercase tracking-tight tabular-nums text-bg">
          {lessons} {lessons === 1 ? 'lesson' : 'lessons'}
        </span>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 p-3 sm:p-4">
        <h3 className="text-lg sm:text-xl font-semibold leading-tight text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.6)]">
          {course.title}
        </h3>
        <span className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-tight text-white">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center bg-gold-dark text-white">
            <PlayGlyph className="h-3 w-3" />
          </span>
          <span className="truncate">{course.creator.name}</span>
        </span>
        {views && (
          <span
            className="self-start border-2 border-gold-dark bg-black/70 px-2 py-0.5 font-mono text-[11px] uppercase tracking-tight tabular-nums text-white"
            data-testid="course-views"
          >
            {views}
          </span>
        )}
      </div>
    </div>
  );
}

/** A small still (dashboard ask, "Your course"): the video frame with a play mark. */
export function CourseThumbnailSmall({ course, className }: { course: Course; className?: string }) {
  const { src, fail } = useThumbnailSrc(courseThumbnailVideo(course), SMALL_QUALITIES);
  return (
    <div
      className={clsx('relative aspect-video shrink-0 overflow-hidden border-2 border-text-primary bg-neutral-900', className)}
      data-testid="course-thumb-small"
    >
      {src && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          crossOrigin="anonymous"
          onError={fail}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <span className="absolute bottom-1 left-1 flex h-4 w-4 items-center justify-center bg-gold-dark text-white" aria-hidden>
        <PlayGlyph className="h-2.5 w-2.5" />
      </span>
    </div>
  );
}

/** A video's still with a play mark: the lesson's "Watch the video" button. */
export function VideoStill({ videoId, className }: { videoId: string | null; className?: string }) {
  const { src, fail } = useThumbnailSrc(videoId, SMALL_QUALITIES);
  return (
    <span className={clsx('relative block aspect-video shrink-0 overflow-hidden bg-neutral-900', className)} aria-hidden>
      {src && (
        <img src={src} alt="" decoding="async" crossOrigin="anonymous" onError={fail} className="absolute inset-0 h-full w-full object-cover" />
      )}
      <span className="absolute inset-0 m-auto flex h-6 w-6 items-center justify-center bg-gold-dark text-white">
        <PlayGlyph className="h-4 w-4" />
      </span>
    </span>
  );
}
