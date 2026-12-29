interface PixelFlameIconProps {
  className?: string;
  title?: string;
}

// Fire's own colours (the multiplier chip and the combo/streak meters).
const PALETTE = {
  r: '#B33A0B',
  o: '#F2711C',
  y: '#F9CF4A',
};

/**
 * An 8-bit flame (the gold multiplier), drawn on an 8×10 pixel grid in the
 * blocky style of CoinIcon. r = rim, o = body, y = core.
 */
const PIXELS = ['...r....', '..rr....', '..ror...', '.roor.r.', '.rooorr.', 'roooyorr', 'rooyyoor', 'royyyyor', '.ryyyyr.', '..rrrr..'];

const RECTS = PIXELS.flatMap((row, y) =>
  [...row].flatMap((c, x) => (c in PALETTE ? [{ x, y, fill: PALETTE[c as keyof typeof PALETTE] }] : [])),
);

export function PixelFlameIcon({ className, title }: PixelFlameIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 8 10"
      shapeRendering="crispEdges"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={className}
    >
      {title && <title>{title}</title>}
      {RECTS.map((r) => (
        <rect key={`${r.x}-${r.y}`} x={r.x} y={r.y} width={1} height={1} fill={r.fill} />
      ))}
    </svg>
  );
}
