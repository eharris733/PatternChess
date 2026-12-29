import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REPLAY_MAX_ACCOUNT_DAYS,
  createAnalytics,
  daysSince,
  shouldRecordReplay,
  type AnalyticsClient,
} from './analytics';

const NOW = new Date('2026-11-30T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

/** A posthog-js stand-in that keeps the persisted identity like the real one. */
function fakeClient(persisted: { distinctId: string; identified: boolean } = { distinctId: 'anon-1', identified: false }) {
  const calls: string[] = [];
  const state = { ...persisted };
  const client: AnalyticsClient = {
    capture: vi.fn((e: string) => void calls.push(`capture:${e}`)),
    captureException: vi.fn(() => void calls.push('exception')),
    identify: vi.fn((id: string) => {
      calls.push(`identify:${id}`);
      state.distinctId = id;
      state.identified = true;
    }),
    get_distinct_id: () => state.distinctId,
    get_property: (key: string) => (key === '$user_state' ? (state.identified ? 'identified' : 'anonymous') : undefined),
    setPersonProperties: vi.fn(() => void calls.push('person')),
    startSessionRecording: vi.fn(() => void calls.push('record:on')),
    stopSessionRecording: vi.fn(() => void calls.push('record:off')),
    reset: vi.fn(() => {
      calls.push('reset');
      state.distinctId = 'anon-2';
      state.identified = false;
    }),
  };
  return { client, calls };
}

describe('shouldRecordReplay / daysSince', () => {
  it('records accounts younger than the replay window only', () => {
    expect(shouldRecordReplay(daysAgo(0), NOW)).toBe(true);
    expect(shouldRecordReplay(daysAgo(REPLAY_MAX_ACCOUNT_DAYS - 1), NOW)).toBe(true);
    expect(shouldRecordReplay(daysAgo(REPLAY_MAX_ACCOUNT_DAYS), NOW)).toBe(false);
    expect(shouldRecordReplay(null, NOW)).toBe(false);
    expect(shouldRecordReplay('not a date', NOW)).toBe(false);
  });

  it('counts whole days since sign-up', () => {
    expect(daysSince(daysAgo(0), NOW)).toBe(0);
    expect(daysSince(daysAgo(3.5), NOW)).toBe(3);
    expect(daysSince(null, NOW)).toBeNull();
  });
});

describe('createAnalytics', () => {
  const user = (over: Partial<{ id: string; isAdmin: boolean; createdAt: string | null }> = {}) => ({
    id: 'u1',
    provider: 'google',
    isAdmin: false,
    createdAt: daysAgo(1),
    ...over,
  });

  it('queues calls made before the SDK loads and replays them in order', async () => {
    const { client, calls } = fakeClient();
    const a = createAnalytics({ enabled: true, loader: async () => client, now: () => NOW });
    a.identify(user());
    a.capture('drill_completed', { correct: true });
    expect(a.queued).toBe(2);
    await a.load();
    expect(calls).toEqual(['identify:u1', 'record:on', 'capture:drill_completed']);
    expect(client.identify).toHaveBeenCalledWith('u1', {
      auth_provider: 'google',
      is_admin: false,
      created_at: daysAgo(1),
    });
  });

  it('passes a capture timestamp through (a payment the app learns about later), and leaves plain captures alone', async () => {
    const { client } = fakeClient();
    const a = createAnalytics({ enabled: true, loader: async () => client, now: () => NOW });
    await a.load();
    const paidAt = new Date('2026-12-20T10:00:00.000Z');
    a.capture('supporter_started', { source: 'stripe' }, { timestamp: paidAt });
    a.capture('app_opened');
    expect(client.capture).toHaveBeenNthCalledWith(1, 'supporter_started', { source: 'stripe' }, { timestamp: paidAt });
    expect(client.capture).toHaveBeenNthCalledWith(2, 'app_opened', undefined);
  });

  it('identifies once per account and resets only after an identify', async () => {
    const { client } = fakeClient();
    const a = createAnalytics({ enabled: true, loader: async () => client, now: () => NOW });
    await a.load();
    a.reset();
    expect(client.reset).not.toHaveBeenCalled();
    a.identify(user());
    a.identify(user());
    expect(client.identify).toHaveBeenCalledOnce();
    a.reset();
    expect(client.reset).toHaveBeenCalledOnce();
    a.identify(user({ id: 'u2' }));
    expect(client.identify).toHaveBeenCalledTimes(2);
  });

  it('stops recording for established players and admins', async () => {
    const { client } = fakeClient();
    const a = createAnalytics({ enabled: true, loader: async () => client, now: () => NOW });
    await a.load();
    a.identify(user({ id: 'old', createdAt: daysAgo(40) }));
    a.reset();
    a.identify(user({ id: 'admin', isAdmin: true }));
    expect(client.startSessionRecording).not.toHaveBeenCalled();
    expect(client.stopSessionRecording).toHaveBeenCalledTimes(2);
    expect(client.identify).toHaveBeenLastCalledWith('admin', expect.objectContaining({ is_admin: true }));
  });

  it('starts a fresh person when a previous page left another account identified', async () => {
    // Sign-out reloads before the in-page reset runs; the SDK still says "admin".
    const { client, calls } = fakeClient({ distinctId: 'admin', identified: true });
    const a = createAnalytics({ enabled: true, loader: async () => client, now: () => NOW });
    await a.load();
    a.identify(user({ id: 'new-player' }));
    expect(calls).toEqual(['reset', 'identify:new-player', 'record:on']);
  });

  it('keeps the same account identified across reloads without a reset', async () => {
    const { client, calls } = fakeClient({ distinctId: 'u1', identified: true });
    const a = createAnalytics({ enabled: true, loader: async () => client, now: () => NOW });
    await a.load();
    a.identify(user({ id: 'u1' }));
    expect(calls).toEqual(['identify:u1', 'record:on']);
  });

  it('drops a leftover identity once the page is known to be signed out', async () => {
    const left = fakeClient({ distinctId: 'admin', identified: true });
    const a = createAnalytics({ enabled: true, loader: async () => left.client, now: () => NOW });
    a.signedOut();
    await a.load();
    expect(left.calls).toEqual(['reset']);

    const anon = fakeClient();
    const b = createAnalytics({ enabled: true, loader: async () => anon.client, now: () => NOW });
    await b.load();
    b.signedOut();
    expect(anon.calls).toEqual([]);
  });

  it('is a no-op when disabled, and after a failed load', async () => {
    const off = createAnalytics({ enabled: false, loader: vi.fn() });
    off.capture('app_opened');
    await off.load();
    expect(off.queued).toBe(0);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = createAnalytics({ enabled: true, loader: () => Promise.reject(new Error('blocked')) });
    failing.capture('app_opened');
    await failing.load();
    failing.capture('app_opened');
    expect(failing.queued).toBe(0);
    warn.mockRestore();
  });
});

const ph = vi.hoisted(() => ({
  init: vi.fn(),
  identify: vi.fn(),
  capture: vi.fn(),
  get_distinct_id: vi.fn(() => 'anon'),
  get_property: vi.fn(() => 'anonymous'),
  setPersonProperties: vi.fn(),
  startSessionRecording: vi.fn(),
  stopSessionRecording: vi.fn(),
  reset: vi.fn(),
}));
vi.mock('posthog-js', () => ({ default: ph }));

describe('the module', () => {
  async function load(opts: { token?: string; webdriver?: boolean } = {}) {
    vi.resetModules();
    vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', opts.token ?? 'phc_test');
    vi.stubEnv('VITE_POSTHOG_HOST', '/ingest');
    vi.stubGlobal('window', {}); // no requestIdleCallback → the setTimeout path
    vi.stubGlobal('navigator', { webdriver: opts.webdriver ?? false });
    const analytics = await import('./analytics');
    const sessionEnd = await import('./sessionEnd');
    return { ...analytics, ...sessionEnd };
  }

  async function flush() {
    await vi.runAllTimersAsync();
    await new Promise((r) => setImmediate(r));
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    Object.values(ph).forEach((f) => f.mockClear());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('loads posthog-js on idle with the env host, then replays queued calls', async () => {
    const a = await load();
    a.initAnalytics();
    a.identifyUser({ id: 'u1', provider: 'lichess', isAdmin: false, createdAt: new Date().toISOString() });
    a.track('training_session_completed', { positions_attempted: 10, positions_correct: 6 });
    expect(ph.init).not.toHaveBeenCalled();
    await flush();
    expect(ph.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ api_host: '/ingest', person_profiles: 'identified_only' }));
    expect(ph.identify).toHaveBeenCalledWith('u1', expect.objectContaining({ auth_provider: 'lichess' }));
    expect(ph.capture).toHaveBeenCalledWith('training_session_completed', { positions_attempted: 10, positions_correct: 6 });
    a.runSessionEndHooks();
    expect(ph.reset).toHaveBeenCalledOnce();
  });

  it('stays off without a token and under automation', async () => {
    for (const opts of [{ token: '' }, { webdriver: true }]) {
      const a = await load(opts);
      a.initAnalytics();
      a.captureEvent('anything');
      await flush();
      expect(ph.init).not.toHaveBeenCalled();
      expect(ph.capture).not.toHaveBeenCalled();
    }
  });
});
