import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import clsx from 'clsx';

/** The 11-character id from a YouTube watch / youtu.be URL, or null. */
export function youtubeIdFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.searchParams.get('v') ?? (u.hostname === 'youtu.be' ? u.pathname.slice(1) : null);
  } catch {
    return null;
  }
}

/** The watch URL (opens on YouTube, starting at `start` seconds when given). */
export function youtubeWatchUrl(videoId: string, start?: number): string {
  return `https://www.youtube.com/watch?v=${videoId}${start ? `&t=${Math.floor(start)}s` : ''}`;
}

/** What the player last reported (IFrame API `infoDelivery` / `onStateChange`). */
export interface YouTubeInfo {
  ready: boolean;
  /** Seconds into the video; null until the player reports it (or we seek). */
  currentTime: number | null;
  duration: number | null;
  playing: boolean;
}

export interface YouTubePlayer {
  ref: RefObject<HTMLIFrameElement>;
  /** Embed URL, or null with no video. */
  src: string | null;
  /** The clip's bounds in the video, when it is clipped. */
  start?: number;
  end?: number;
  /** Jump to a moment; plays unless `play: false` (then it holds, paused, on that frame). */
  seek: (seconds: number, opts?: { play?: boolean }) => void;
  play: () => void;
  pause: () => void;
  /** True once it has really played since the frame opened (a frame that hasn't shows only black). */
  started: () => boolean;
  /** The frame loaded: start listening for the player's events. */
  onLoad: () => void;
  /** The frame mounts or goes away: commands wait for the next handshake. */
  detach: () => void;
  /** Read and subscribe to what the player reports (see useYouTubeInfo). */
  getInfo: () => YouTubeInfo;
  subscribe: (listener: () => void) => () => void;
}

const INITIAL_INFO: YouTubeInfo = { ready: false, currentTime: null, duration: null, playing: false };
const YT_PLAYING = 1;

/**
 * A creator's YouTube video, embedded (never re-hosted). `start`/`end` clip
 * the player to one segment. Everything goes through the IFrame API's
 * postMessage protocol, so no YouTube script loads on our page: commands
 * (`seekTo`, `playVideo`, `pauseVideo`) go out, and after the `listening`
 * handshake the player posts back its state and current time.
 */
export function useYouTubePlayer(videoId: string | null, opts: { start?: number; end?: number } = {}): YouTubePlayer {
  const ref = useRef<HTMLIFrameElement>(null);
  const { start, end } = opts;
  const src = useMemo(() => {
    if (!videoId) return null;
    const params = new URLSearchParams({ enablejsapi: '1', rel: '0', playsinline: '1' });
    if (start) params.set('start', String(Math.floor(start)));
    if (end) params.set('end', String(Math.floor(end)));
    return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
  }, [videoId, start, end]);

  // Mutable player state, kept out of React so a playing video doesn't
  // re-render the whole page several times a second.
  const box = useRef<{
    info: YouTubeInfo;
    listeners: Set<() => void>;
    /** Commands for a player that isn't ready yet (a frame that just opened). */
    pending: Array<[string, unknown[]]>;
    handshake: ReturnType<typeof setInterval> | null;
    started: boolean;
  }>({ info: INITIAL_INFO, listeners: new Set(), pending: [], handshake: null, started: false });

  const player = useMemo<YouTubePlayer>(() => {
    const b = box.current;
    const emit = (patch: Partial<YouTubeInfo>) => {
      b.info = { ...b.info, ...patch };
      b.listeners.forEach((l) => l());
    };
    const post = (data: object) => ref.current?.contentWindow?.postMessage(JSON.stringify(data), '*');
    const command = (func: string, args: unknown[] = []) => {
      // Not ready: keep it for the handshake. Commands posted to a loaded
      // frame often work before it, so send it now as well.
      if (!b.info.ready) b.pending.push([func, args]);
      post({ event: 'command', func, args });
    };
    const stopHandshake = () => {
      if (b.handshake) clearInterval(b.handshake);
      b.handshake = null;
    };
    return {
      ref,
      src,
      start,
      end,
      seek: (seconds, o) => {
        const play = o?.play !== false;
        if (!b.info.ready) b.pending = [];
        command('seekTo', [seconds, true]);
        command(play ? 'playVideo' : 'pauseVideo');
        emit({ currentTime: seconds, playing: play });
      },
      play: () => {
        command('playVideo');
        emit({ playing: true });
      },
      pause: () => {
        command('pauseVideo');
        emit({ playing: false });
      },
      onLoad: () => {
        stopHandshake();
        emit({ ready: false });
        // The IFrame API's handshake: repeat `listening` until the player answers.
        let tries = 0;
        const hello = () => {
          if (++tries > 40) return stopHandshake();
          post({ event: 'listening', id: 'pc-video', channel: 'widget' });
        };
        hello();
        b.handshake = setInterval(hello, 250);
      },
      detach: () => {
        // Commands already queued stay: they go out on the next handshake.
        stopHandshake();
        b.started = false;
        emit({ ready: false, playing: false });
      },
      started: () => b.started,
      getInfo: () => b.info,
      subscribe: (l) => {
        b.listeners.add(l);
        return () => {
          b.listeners.delete(l);
        };
      },
    };
  }, [src, start, end]);

  useEffect(() => {
    const b = box.current;
    const onMessage = (e: MessageEvent) => {
      const win = ref.current?.contentWindow;
      if (!win || e.source !== win) return;
      let data: { event?: string; info?: unknown } | null = null;
      try {
        data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (!data || typeof data !== 'object') return;
      if (b.handshake) {
        clearInterval(b.handshake);
        b.handshake = null;
      }
      const patch: Partial<YouTubeInfo> = {};
      if (!b.info.ready && (data.event === 'onReady' || data.event === 'initialDelivery' || data.event === 'infoDelivery')) {
        patch.ready = true;
        const queued = b.pending;
        b.pending = [];
        for (const [func, args] of queued) win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
      }
      const info = data.info as { currentTime?: number; duration?: number; playerState?: number } | number | null | undefined;
      if (data.event === 'onStateChange' && typeof info === 'number') patch.playing = info === YT_PLAYING;
      if (info && typeof info === 'object') {
        if (typeof info.currentTime === 'number') patch.currentTime = info.currentTime;
        if (typeof info.duration === 'number' && info.duration > 0) patch.duration = info.duration;
        if (typeof info.playerState === 'number') patch.playing = info.playerState === YT_PLAYING;
      }
      const state = typeof info === 'number' && data.event === 'onStateChange' ? info : info && typeof info === 'object' ? info.playerState : undefined;
      const begins = !b.started && state === YT_PLAYING;
      if (begins) b.started = true;
      if (begins || Object.keys(patch).length > 0) {
        b.info = { ...b.info, ...patch };
        b.listeners.forEach((l) => l());
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (b.handshake) clearInterval(b.handshake);
      b.handshake = null;
    };
  }, []);

  return player;
}

/** The player's reported state, re-rendering only the component that reads it. */
export function useYouTubeInfo(player: YouTubePlayer): YouTubeInfo {
  return useSyncExternalStore(player.subscribe, player.getInfo);
}

/**
 * The 16:9 player frame. The app is cross-origin isolated (COEP require-corp,
 * for multi-threaded Stockfish), which blocks third-party frames:
 * `credentialless` lets Chrome load YouTube anyway while the page stays
 * isolated. Safari and Firefox lack it, so course days and the /c/* demos are
 * served without COEP (src/lib/videoFrames.ts).
 */
export function YouTubeEmbed({
  player,
  title,
  className,
  testId,
  children,
}: {
  player: YouTubePlayer;
  title: string;
  className?: string;
  testId?: string;
  /** Over the frame (clicks must pass through it). */
  children?: ReactNode;
}) {
  const { detach } = player;
  useEffect(() => {
    detach();
    return detach;
  }, [detach, player.src]);
  if (!player.src) return null;
  return (
    <div className={clsx('relative w-full aspect-video bg-text-primary', className)} data-testid={testId}>
      <iframe
        ref={player.ref}
        src={player.src}
        title={title}
        className="absolute inset-0 w-full h-full"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
        onLoad={player.onLoad}
        {...{ credentialless: '' }}
      />
      {children}
    </div>
  );
}
