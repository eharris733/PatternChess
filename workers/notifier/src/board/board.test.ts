import { writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { classifyEndgameType } from '../../../../src/chess/endgameType';
import { parsePlacement } from './fen';
import { PNG_SIGNATURE } from './png';
import { BOARD_PX } from './render';
import { BOARD_CACHE_CONTROL, handleBoardImage } from './route';
import { uciToSan } from './san';
import { boardImageUrl, decodeBoardPath, signBoard } from './url';
import { endgameTypeOf } from '../facts/courseMatch';
import { boardSecret } from '../links';
import * as render from './render';
import { buildLinks } from '../outbox';
import { bases } from '../send';

const ITALIAN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const BASE = 'https://email.patternchess.com';
const SECRET = boardSecret({ ADMIN_SECRET: 'admin' });
const ITALIAN_NAME = 'r1bqkb1r-pppp1ppp-2n2n2-4p2Q-2B1P3-8-PPPP1PPP-RNB1K1NR';

async function get(url: string): Promise<Response> {
  return handleBoardImage(new Request(url), new URL(url), SECRET);
}

describe('board image URL', () => {
  it('is short, signed, deterministic and round-trips', () => {
    const url = boardImageUrl(BASE, ITALIAN, { orientation: 'black', lastMove: 'h5f7' }, SECRET);
    const sig = signBoard(SECRET, `${ITALIAN_NAME}-b-h5f7`);
    expect(sig).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(url).toBe(`${BASE}/board/v1/${sig}/${ITALIAN_NAME}-b-h5f7.png`);
    expect(url.length).toBeLessThan(125); // ~13 characters over the unsigned form
    // Same board, same URL (one cached image); another secret, another signature.
    expect(boardImageUrl(BASE, ITALIAN, { orientation: 'black', lastMove: 'h5f7' }, SECRET)).toBe(url);
    expect(boardImageUrl(BASE, ITALIAN, { orientation: 'black', lastMove: 'h5f7' }, boardSecret({ LINK_SECRET: 'x' }))).not.toBe(url);
    const d = decodeBoardPath(new URL(url).pathname, SECRET)!;
    expect(d.orientation).toBe('black');
    expect(d.board).toEqual(parsePlacement(ITALIAN.split(' ')[0]));
    expect(d.highlight).toEqual([31, 13]); // h5, f7
  });

  it('rejects garbage, even when signed', () => {
    const signed = (name: string, v = 'v1') => `/board/${v}/${signBoard(SECRET, name)}/${name}.png`;
    for (const p of [
      '/board/v1/nope.png',
      signed('8-8-8-8-8-8-8-8-w'), // no kings
      signed(`${ITALIAN_NAME}-x`),
      signed('r1bqkb1r-pppp1ppp-2n2n2-4p2Q-2B1P3-8-PPPP1PPP-RNB1K1N-w'), // 7 files
      signed(`${ITALIAN_NAME}-w`, 'v2'),
      '/board/../../etc.png',
    ]) {
      expect(decodeBoardPath(p, SECRET), p).toBeNull();
    }
    expect(decodeBoardPath(signed(`${ITALIAN_NAME}-w`), SECRET)).not.toBeNull();
  });

  it('rejects a missing, wrong or swapped signature', () => {
    const good = new URL(boardImageUrl(BASE, ITALIAN, { orientation: 'white' }, SECRET)).pathname;
    const sig = good.split('/')[3];
    for (const p of [
      `/board/v1/${ITALIAN_NAME}-w.png`, // the old unsigned form
      `/board/v1/AAAAAAAAAAAA/${ITALIAN_NAME}-w.png`,
      `/board/v1/${sig}/${ITALIAN_NAME}-b.png`, // another board under this signature
      `/board/v1/${sig.slice(0, 11)}/${ITALIAN_NAME}-w.png`,
    ]) {
      expect(decodeBoardPath(p, SECRET), p).toBeNull();
    }
    expect(decodeBoardPath(good, boardSecret({ ADMIN_SECRET: 'other' }))).toBeNull();
  });
});

describe('board URLs in emails', () => {
  it('are signed with the Worker secret the route checks (send.ts bases)', () => {
    const env = { APP_URL: 'https://patternchess.com', EMAIL_URL: BASE, ADMIN_SECRET: 'admin' };
    const links = buildLinks(bases(env), 'daily_plan', 'tok');
    const path = new URL(links.board(ITALIAN, { orientation: 'white' })).pathname;
    expect(decodeBoardPath(path, boardSecret(env))).not.toBeNull();
    expect(decodeBoardPath(path, boardSecret({ ADMIN_SECRET: 'admin', LINK_SECRET: 'rotated' }))).toBeNull();
  });
});

describe('board image route', () => {
  it('returns an immutable PNG of the board', async () => {
    const res = await get(boardImageUrl(BASE, ITALIAN, { orientation: 'white' }, SECRET));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Cache-Control')).toBe(BOARD_CACHE_CONTROL);
    const png = new Uint8Array(await res.arrayBuffer());
    expect([...png.slice(0, 8)]).toEqual([...PNG_SIGNATURE]);
    // IHDR: width and height.
    const view = new DataView(png.buffer);
    expect(view.getUint32(16)).toBe(BOARD_PX);
    expect(view.getUint32(20)).toBe(BOARD_PX);
    expect(png.length).toBeLessThan(80_000);
    if (process.env.BOARD_PNG_OUT) writeFileSync(process.env.BOARD_PNG_OUT, png);
  });

  it('draws Black at the bottom when asked', async () => {
    const out = process.env.BOARD_PNG_OUT?.replace(/\.png$/, '-black.png');
    const res = await get(boardImageUrl(BASE, ITALIAN, { orientation: 'black', lastMove: 'h5f7' }, SECRET));
    const png = new Uint8Array(await res.arrayBuffer());
    expect(res.status).toBe(200);
    if (out) writeFileSync(out, png);
  });

  it('404s on garbage, never cached', async () => {
    const res = await get(`${BASE}/board/v1/hello.png`);
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('404s an unsigned or forged board without rendering it', async () => {
    const draw = vi.spyOn(render, 'renderBoardPng');
    for (const path of [`/board/v1/${ITALIAN_NAME}-w.png`, `/board/v1/AAAAAAAAAAAA/${ITALIAN_NAME}-w.png`]) {
      const res = await get(`${BASE}${path}`);
      expect(res.status).toBe(404);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(draw).not.toHaveBeenCalled();
    draw.mockRestore();
  });
});

describe('uciToSan', () => {
  const cases: Array<[string, string, string | null]> = [
    [ITALIAN, 'h5f7', 'Qxf7#'],
    [ITALIAN, 'b1c3', 'Nc3'],
    [ITALIAN, 'g1f3', 'Nf3'],
    [ITALIAN, 'e1g1', null], // f1 is occupied by nothing but g1 has a knight
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4', 'e4'],
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e5', null],
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1', 'O-O'],
    ['r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1', 'e8c8', 'O-O-O'],
    ['r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1', 'e1g1', null], // no rights
    ['4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'a1d1', 'Rd1'], // the king blocks h1
    ['4k3/8/8/8/8/8/4K3/R6R w - - 0 1', 'a1d1', 'Rad1'],
    ['4k3/8/8/8/8/8/4K3/R6R w - - 0 1', 'h1f1', 'Rhf1'],
    ['4k3/R7/8/8/8/8/8/R3K3 w Q - 0 1', 'a1a4', 'R1a4'],
    ['4k3/8/8/2N1N3/8/2N1N3/8/4K3 w - - 0 1', 'c3d5', 'Ncd5'],
    ['4k3/8/8/8/8/Q7/8/Q1Q1K3 w - - 0 1', 'a1b2', 'Qa1b2'],
    ['4k3/8/8/2N1N3/8/8/8/4K3 w - - 0 1', 'c5d7', 'Ncd7'],
    ['4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', 'e5d6', 'exd6'],
    ['8/4P3/8/8/8/8/k7/4K3 w - - 0 1', 'e7e8q', 'e8=Q'],
    ['8/4P3/8/8/8/8/k7/4K3 w - - 0 1', 'e7e8', null],
    ['3qk3/8/8/8/8/8/3P4/3RK3 w - - 0 1', 'd2d4', 'd4'],
    // Pinned knight: only one of the two can go to d4, so no disambiguation.
    ['4k3/4r3/8/8/8/1N6/4N3/4K3 w - - 0 1', 'b3d4', 'Nd4'],
    ['4k3/8/8/8/8/1N6/4N3/4K3 w - - 0 1', 'b3d4', 'Nbd4'],
    ['6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8', 'Ra8#'],
    ['6k1/5pp1/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8', 'Ra8+'],
    ['bad fen', 'e2e4', null],
    [ITALIAN, 'e7e5', null], // not White's piece
  ];
  for (const [fen, uci, san] of cases) {
    it(`${uci} in ${fen} → ${san}`, () => expect(uciToSan(fen, uci)).toBe(san));
  }
});

describe('endgame type parity with src/chess/endgameType.ts', () => {
  it('classifies like the app', () => {
    for (const fen of [
      '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1',
      '8/8/8/4k3/8/8/4P3/R3K3 w - - 0 1',
      '8/8/8/4k3/8/2n5/4P3/R3K3 w - - 0 1',
      '8/8/8/4k3/8/2b5/4P3/4K3 w - - 0 1',
      '8/8/3q4/4k3/8/8/4P3/4K3 w - - 0 1',
      '8/8/3q4/4k3/8/8/4P3/4KN2 w - - 0 1',
      '8/8/3q4/4k3/8/8/4P3/R3K3 w - - 0 1',
      ITALIAN,
    ]) {
      expect(endgameTypeOf(fen)).toBe(classifyEndgameType(fen));
    }
  });
});
