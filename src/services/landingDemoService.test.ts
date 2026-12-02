import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkPlayerExists, otherPlatform, runDemoAnalysis, DemoError } from './landingDemoService';

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
  const fn = vi.fn((input: RequestInfo | URL) => Promise.resolve(handler(String(input))));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('otherPlatform', () => {
  it('flips the site', () => {
    expect(otherPlatform('lichess')).toBe('chesscom');
    expect(otherPlatform('chesscom')).toBe('lichess');
  });
});

describe('checkPlayerExists', () => {
  it('finds a Chess.com player', async () => {
    const fetch = stubFetch(() => new Response('{}', { status: 200 }));
    await expect(checkPlayerExists('chesscom', 'Hikaru', new AbortController().signal)).resolves.toBe(true);
    expect(fetch.mock.calls[0][0]).toBe('https://api.chess.com/pub/player/Hikaru');
  });

  it('says no on a 404', async () => {
    stubFetch(() => new Response('', { status: 404 }));
    await expect(checkPlayerExists('lichess', 'nobody', new AbortController().signal)).resolves.toBe(false);
  });

  it('treats a closed Lichess account as missing', async () => {
    stubFetch(() => new Response(JSON.stringify({ id: 'x', disabled: true }), { status: 200 }));
    await expect(checkPlayerExists('lichess', 'x', new AbortController().signal)).resolves.toBe(false);
  });

  it('is unsure on a server error or a failed request', async () => {
    stubFetch(() => new Response('', { status: 503 }));
    await expect(checkPlayerExists('lichess', 'x', new AbortController().signal)).resolves.toBeNull();
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(checkPlayerExists('chesscom', 'x', new AbortController().signal)).resolves.toBeNull();
  });
});

describe('runDemoAnalysis errors', () => {
  const run = (platform: 'lichess' | 'chesscom', signal = new AbortController().signal) =>
    runDemoAnalysis({ platform, username: 'someone', onProgress: () => {}, signal });

  it('tells a missing player apart from one with no games', async () => {
    stubFetch(() => new Response('', { status: 404 }));
    await expect(run('lichess')).rejects.toMatchObject({ code: 'not-found' });
    stubFetch(() => new Response('', { status: 200 }));
    await expect(run('lichess')).rejects.toMatchObject({ code: 'no-games' });
    stubFetch(() => new Response(JSON.stringify({ archives: [] }), { status: 200 }));
    await expect(run('chesscom')).rejects.toMatchObject({ code: 'no-games' });
  });

  it('turns a hung request into a timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          }),
      ),
    );
    const p = run('lichess');
    const assertion = expect(p).rejects.toBeInstanceOf(DemoError);
    await vi.advanceTimersByTimeAsync(21_000);
    await assertion;
    await expect(p).rejects.toMatchObject({ code: 'timeout' });
  });

  it('a plain network failure reads as human copy, not the browser error', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    const err = await run('chesscom').catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'network' });
    expect((err as Error).message).not.toContain('Failed to fetch');
    expect((err as Error).message).toContain('Chess.com');
  });
});
