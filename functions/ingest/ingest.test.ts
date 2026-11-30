import { describe, expect, it } from 'vitest';
import { ingestTarget } from './[[path]]';

describe('ingestTarget', () => {
  it('sends the recorder script to the assets host', () => {
    expect(ingestTarget(new URL('https://patternchess.com/ingest/static/recorder.js?v=1')).toString()).toBe(
      'https://us-assets.i.posthog.com/static/recorder.js?v=1',
    );
  });

  it('sends everything else to the API host with its query', () => {
    expect(ingestTarget(new URL('https://patternchess.com/ingest/e/?ip=1&_=2')).toString()).toBe(
      'https://us.i.posthog.com/e/?ip=1&_=2',
    );
    expect(ingestTarget(new URL('https://patternchess.com/ingest')).toString()).toBe('https://us.i.posthog.com/');
  });
});
