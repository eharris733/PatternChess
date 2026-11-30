import { describe, expect, it } from 'vitest';
import { carriesRemoteConfig, proxyTarget, rewriteRemoteConfig } from './posthogProxy';

const t = (path: string) => proxyTarget(new URL(`https://patternchess.com${path}`)).toString();

describe('proxyTarget', () => {
  it('maps the neutral event and replay paths back to PostHog', () => {
    expect(t('/pcs/ev/?retry_count=1')).toBe('https://us.i.posthog.com/i/v0/e/?retry_count=1');
    expect(t('/pcs/sr/')).toBe('https://us.i.posthog.com/s/');
  });

  it('serves the renamed recorder and other scripts from the assets host', () => {
    expect(t('/pcs/static/1.456.2/pc-rec.js?v=1.456.2')).toBe(
      'https://us-assets.i.posthog.com/static/1.456.2/posthog-recorder.js?v=1.456.2',
    );
    expect(t('/pcs/static/pc-rec.js')).toBe('https://us-assets.i.posthog.com/static/posthog-recorder.js');
    expect(t('/pcs/static/1.456.2/surveys.js')).toBe('https://us-assets.i.posthog.com/static/1.456.2/surveys.js');
  });

  it('passes flags and config through, and keeps the old /ingest prefix working', () => {
    expect(t('/pcs/flags/?v=2')).toBe('https://us.i.posthog.com/flags/?v=2');
    expect(t('/pcs/array/phc_x/config')).toBe('https://us.i.posthog.com/array/phc_x/config');
    expect(t('/ingest/i/v0/e/')).toBe('https://us.i.posthog.com/i/v0/e/');
    expect(t('/ingest/static/1.456.2/posthog-recorder.js')).toBe(
      'https://us-assets.i.posthog.com/static/1.456.2/posthog-recorder.js',
    );
    expect(t('/pcs')).toBe('https://us.i.posthog.com/');
  });
});

describe('remote config', () => {
  const upstream =
    '{"analytics":{"endpoint":"/i/v0/e/"},"sessionRecording":{"endpoint":"/s/","scriptConfig":{"script":"posthog-recorder"}},"surveys":false}';

  it('renames the event endpoint, the replay endpoint and the recorder script', () => {
    expect(JSON.parse(rewriteRemoteConfig(upstream))).toEqual({
      analytics: { endpoint: '/ev/' },
      sessionRecording: { endpoint: '/sr/', scriptConfig: { script: 'pc-rec' } },
      surveys: false,
    });
    // config.js wraps the same JSON in a script.
    expect(rewriteRemoteConfig(`(function(){window._POSTHOG_REMOTE_CONFIG={"x":${upstream}}})()`)).toContain(
      '"endpoint":"/ev/"',
    );
  });

  it('only rewrites config and flags responses', () => {
    expect(carriesRemoteConfig('/array/phc_x/config')).toBe(true);
    expect(carriesRemoteConfig('/array/phc_x/config.js')).toBe(true);
    expect(carriesRemoteConfig('/flags/')).toBe(true);
    expect(carriesRemoteConfig('/i/v0/e/')).toBe(false);
    expect(carriesRemoteConfig('/static/1.456.2/surveys.js')).toBe(false);
  });
});

describe('ad-block rules (EasyPrivacy + uBlock privacy, 2026-11-30)', () => {
  // The generic path rules that blocked PostHog on patternchess.com, as regexes.
  const RULES = [
    /\/i\/v0\/e\//,
    /\/ingest\/i\/v0\//,
    /\/ingest\/array\/[^?]*\/config\.js/,
    /\/ingest\/.*[?&/]ip=/,
    /\/s\/(array|e|i|flags)\//,
    /\/posthog-recorder\.js/,
    /\/e\/.*ip=.*compression=/,
    /\/\?compression=.*&ip=/,
  ];
  const CLIENT_URLS = [
    '/pcs/ev/',
    '/pcs/ev/?retry_count=3',
    '/pcs/sr/',
    '/pcs/flags/?v=2&config=true',
    '/pcs/array/phc_p5ArpYNoBd6vKgvmPj78QoXpmXyb9bKM7tKGF5qpydym/config',
    '/pcs/array/phc_p5ArpYNoBd6vKgvmPj78QoXpmXyb9bKM7tKGF5qpydym/config.js',
    '/pcs/static/1.456.2/pc-rec.js?v=1.456.2',
    '/pcs/static/1.456.2/surveys.js',
  ];

  it('no client-facing URL matches a known blocking rule', () => {
    for (const url of CLIENT_URLS) {
      for (const rule of RULES) expect(rule.test(url), `${url} matches ${rule}`).toBe(false);
    }
  });

  it('the old URLs did match (the rules are the right ones)', () => {
    expect(RULES.some((r) => r.test('/ingest/i/v0/e/?retry_count=1'))).toBe(true);
    expect(RULES.some((r) => r.test('/ingest/static/1.456.2/posthog-recorder.js'))).toBe(true);
  });
});
