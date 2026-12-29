interface CoinIconProps {
  className?: string;
  title?: string;
}

// Picks up the active theme's accent colors so the coin follows the palette.
const COLORS = {
  goldLight: 'rgb(var(--gold-light))',
  goldDark: 'rgb(var(--gold-dark))',
  shine: 'rgba(255, 255, 255, 0.75)',
};

/**
 * An 8-bit gold coin stamped with a crown, drawn on a 12×12 pixel grid
 * (2 viewBox units a pixel, crisp edges), in the blocky style of the pixel
 * avatars. X = rim, L = face, D = the crown, H = shine.
 */
const PIXELS = [
  '....XXXX....',
  '..XXLLLLXX..',
  '.XHLLLLLLLX.',
  '.XLLLLLLLLX.',
  'XLLDLDDLDLLX',
  'XLLDDDDDDLLX',
  'XLLDDDDDDLLX',
  'XLLLLLLLLLLX',
  '.XLLLLLLLLX.',
  '.XLLLLLLLLX.',
  '..XXLLLLXX..',
  '....XXXX....',
];

const FILL: Record<string, string> = { X: COLORS.goldDark, D: COLORS.goldDark, L: COLORS.goldLight, H: COLORS.shine };

const RECTS = PIXELS.flatMap((row, y) =>
  [...row].flatMap((c, x) => (FILL[c] ? [{ x: x * 2, y: y * 2, fill: FILL[c] }] : [])),
);

/** The Baron mark (flair, leaderboard rows, the sidebar, /supporter); also the gold coin. */
export function CoinIcon({ className, title }: CoinIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      shapeRendering="crispEdges"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={className}
    >
      {title && <title>{title}</title>}
      {RECTS.map((r) => (
        <rect key={`${r.x}-${r.y}`} x={r.x} y={r.y} width={2} height={2} fill={r.fill} />
      ))}
    </svg>
  );
}
