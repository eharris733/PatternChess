// A tiny PNG encoder for the Worker (no canvas there): 8-bit RGB, one IDAT,
// zlib via the platform's CompressionStream('deflate'). Rows use filter 0;
// the board is flat colour, which deflate handles well without filters.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const bytes of parts) for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u32(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function chunk(type: string, data: Uint8Array): Uint8Array[] {
  const t = new TextEncoder().encode(type);
  return [u32(data.length), t, data, u32(crc32([t, data]))];
}

async function transform(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** zlib-compress (RFC 1950, what PNG's IDAT holds). */
export function deflate(data: Uint8Array): Promise<Uint8Array> {
  return transform(data, new CompressionStream('deflate'));
}

/** zlib-decompress (the bundled piece bitmaps). */
export function inflate(data: Uint8Array): Promise<Uint8Array> {
  return transform(data, new DecompressionStream('deflate'));
}

export const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * PNG from raw scanlines: `rows` is height * (1 + width * 3) bytes, each row
 * starting with its filter byte (0), then RGB triples.
 */
export async function encodePng(width: number, height: number, rows: Uint8Array): Promise<Uint8Array> {
  const ihdr = new Uint8Array(13);
  ihdr.set(u32(width), 0);
  ihdr.set(u32(height), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  const parts = [PNG_SIGNATURE, ...chunk('IHDR', ihdr), ...chunk('IDAT', await deflate(rows)), ...chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
