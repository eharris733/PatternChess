import type { Chess } from 'chess.js';
import type { InferenceSession } from 'onnxruntime-web';
import { encodeHistory, INPUT_PLANES } from './maiaEncode';
import { legalMovesFor } from './legalMoves';
import { botPolicy, legalPolicy, rollSlip, sampleMove, type PlayStyle } from './maiaPolicy';

/**
 * Runs Maia nets in the browser (onnxruntime-web, wasm, one thread so the
 * Stockfish worker keeps its cores). Loaded only on /play: the runtime and
 * each net (public/maia/maia-<net>.onnx, ~3.5 MB, cached immutable) arrive on
 * first use. The wasm is self-hosted (Vite asset URLs) because the app is
 * cross-origin isolated.
 */

type Ort = typeof import('onnxruntime-web');

let ortPromise: Promise<Ort> | null = null;
const sessions = new Map<number, Promise<InferenceSession>>();

async function loadOrt(): Promise<Ort> {
  ortPromise ??= (async () => {
    const [ort, wasmUrl, mjsUrl] = await Promise.all([
      import('onnxruntime-web/wasm'),
      import('onnxruntime-web/ort-wasm-simd-threaded.wasm?url').then((m) => m.default as string),
      import('onnxruntime-web/ort-wasm-simd-threaded.mjs?url').then((m) => m.default as string),
    ]);
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
    return ort as unknown as Ort;
  })();
  return ortPromise;
}

/** Fetch + compile a net (call early, e.g. on the bot's intro, to hide the wait). */
export function preloadNet(net: number): Promise<InferenceSession> {
  if (!sessions.has(net)) {
    const p = loadOrt().then((ort) => ort.InferenceSession.create(`/maia/maia-${net}.onnx`, { executionProviders: ['wasm'] }));
    // A failed load can be retried.
    p.catch(() => sessions.delete(net));
    sessions.set(net, p);
  }
  return sessions.get(net)!;
}

/** Maia's own odds for every legal move in the current position. */
export async function maiaPolicy(net: number, history: readonly string[], chess: Chess): Promise<Map<string, number>> {
  const ort = await loadOrt();
  const session = await preloadNet(net);
  const planes = encodeHistory(history);
  const out = await session.run({ '/input/planes': new ort.Tensor('float32', planes, [1, INPUT_PLANES, 8, 8]) });
  const logits = out['/output/policy'].data as Float32Array;
  return legalPolicy(logits, legalMovesFor(chess), chess.turn() === 'b');
}

/**
 * The bot's move: Maia's odds reweighted by its style, sampled. `history`
 * is every FEN from the game's start to now. Two Knights flips a coin for
 * its mood each move (`wildSharpness`); the villains below the 1100 net
 * sometimes slip (`blunderRate`).
 */
export async function chooseBotMove(
  net: number,
  style: PlayStyle,
  history: readonly string[],
  chess: Chess,
  rand: () => number = Math.random,
): Promise<string> {
  const policy = await maiaPolicy(net, history, chess);
  const wild = style.wildSharpness != null && rand() < 0.5;
  const slip = rollSlip(style, rand());
  const dist = botPolicy(policy, legalMovesFor(chess), style, { wild, slip });
  return sampleMove(dist, rand());
}
