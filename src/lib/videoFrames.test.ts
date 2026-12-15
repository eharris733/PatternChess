import { describe, expect, it, vi } from 'vitest';
import { isVideoFramePath, reloadForVideoFrames, videoFramesBlocked } from './videoFrames';

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('video frames vs cross-origin isolation', () => {
  it('course days and /c demos are served without COEP; the list and the rest are not', () => {
    expect(isVideoFramePath('/courses/french-complete-repertoire/3')).toBe(true);
    expect(isVideoFramePath('/courses/french-complete-repertoire')).toBe(true);
    expect(isVideoFramePath('/c/hp-sicilian-pin-dzp2it')).toBe(true);
    expect(isVideoFramePath('/courses')).toBe(false);
    expect(isVideoFramePath('/training')).toBe(false);
  });

  it('frames are blocked only in an isolated page without credentialless iframes (Safari, Firefox)', () => {
    expect(videoFramesBlocked({ isolated: true, credentialless: false })).toBe(true);
    expect(videoFramesBlocked({ isolated: true, credentialless: true })).toBe(false);
    expect(videoFramesBlocked({ isolated: false, credentialless: false })).toBe(false);
  });

  it('reloads a course day once, and never loops when the headers stay', () => {
    const reload = vi.fn();
    const storage = memStorage();
    const location = { pathname: '/courses/x/1', reload };
    expect(reloadForVideoFrames({ blocked: true, location, storage, now: 1000 })).toBe(true);
    expect(reloadForVideoFrames({ blocked: true, location, storage, now: 2000 })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    // Another day, or the same one later, may reload again.
    expect(reloadForVideoFrames({ blocked: true, location: { pathname: '/courses/x/2', reload }, storage, now: 3000 })).toBe(true);
    expect(reloadForVideoFrames({ blocked: true, location, storage, now: 60_000 })).toBe(true);
  });

  it('does nothing when frames already load or off a video page', () => {
    const reload = vi.fn();
    expect(reloadForVideoFrames({ blocked: false, location: { pathname: '/courses/x/1', reload }, storage: memStorage() })).toBe(false);
    expect(reloadForVideoFrames({ blocked: true, location: { pathname: '/training', reload }, storage: memStorage() })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
