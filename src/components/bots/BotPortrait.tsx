import type { ReactNode } from 'react';

/**
 * Hand-drawn comic portraits for Bishopman and the Checkham City villains
 * (src/bots/roster.json). Original characters: chess pieces in a rogues'
 * gallery costume, ink outlines, halftone, hard shadow. No marks or
 * costumes copied from the comics they parody.
 *
 * The same markup is rendered to SVG files for the iOS asset catalog by
 * scripts/bots/export-portraits.tsx, so this file is the single source.
 */

export type Expression = 'neutral' | 'smug' | 'shocked';
export type PortraitId =
  | 'bishopman'
  | 'pawnguin'
  | 'poisoned-pawn'
  | 'en-purrsant'
  | 'rookler'
  | 'two-knights'
  | 'queen-octopus'
  | 'smothered-mate'
  | 'clown-with-the-crown';

const INK = '#1A1A1A';
const PAPER = '#F4F4F0';
const GOLD = '#C49B2A';
const GOLD_DARK = '#8B6914';
const SKIN = '#F2C9A0';
const S = { stroke: INK, strokeWidth: 4, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

/** Two eyes centred on (cx, cy), `gap` apart. */
function Eyes({ cx, cy, gap = 26, expr, color = INK, white = PAPER, line = INK }: { cx: number; cy: number; gap?: number; expr: Expression; color?: string; white?: string; line?: string }) {
  const xs = [cx - gap / 2, cx + gap / 2];
  if (expr === 'shocked') {
    return (
      <g>
        {xs.map((x) => (
          <g key={x}>
            <circle cx={x} cy={cy} r={9} fill={white} {...S} strokeWidth={3} />
            <circle cx={x} cy={cy} r={3} fill={color} />
          </g>
        ))}
      </g>
    );
  }
  if (expr === 'smug') {
    return (
      <g>
        {xs.map((x, i) => (
          <g key={x}>
            <path d={`M${x - 8} ${cy} Q${x} ${cy - 7} ${x + 8} ${cy}`} fill="none" {...S} stroke={line} strokeWidth={4} />
            {/* one brow raised */}
            <path d={`M${x - 9} ${cy - (i === 1 ? 15 : 10)} L${x + 9} ${cy - (i === 1 ? 19 : 9)}`} {...S} stroke={line} strokeWidth={3.5} />
          </g>
        ))}
      </g>
    );
  }
  return (
    <g>
      {xs.map((x) => (
        <g key={x}>
          <ellipse cx={x} cy={cy} rx={6} ry={7} fill={white} {...S} strokeWidth={3} />
          <circle cx={x + 1} cy={cy + 1} r={3} fill={color} />
        </g>
      ))}
    </g>
  );
}

function Mouth({ cx, cy, w = 22, expr, fill = '#7A1E1E' }: { cx: number; cy: number; w?: number; expr: Expression; fill?: string }) {
  if (expr === 'shocked') return <ellipse cx={cx} cy={cy + 2} rx={w / 3.2} ry={w / 2.6} fill={fill} {...S} strokeWidth={3.5} />;
  if (expr === 'smug') return <path d={`M${cx - w / 2} ${cy} Q${cx + w / 6} ${cy + 10} ${cx + w / 2} ${cy - 6}`} fill="none" {...S} />;
  return <path d={`M${cx - w / 2} ${cy} L${cx + w / 2} ${cy}`} {...S} />;
}

/** Comic frame: a coloured panel with a halftone burst behind the character. */
function Frame({ color, children, id }: { color: string; children: ReactNode; id: string }) {
  const dots = `dots-${id}`;
  return (
    <>
      <defs>
        <pattern id={dots} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <circle cx="3" cy="3" r="1.9" fill={INK} opacity="0.22" />
        </pattern>
      </defs>
      <rect x="0" y="0" width="200" height="200" fill={color} />
      <rect x="0" y="0" width="200" height="200" fill={`url(#${dots})`} />
      <path
        d="M100 18 L114 58 L156 40 L136 80 L182 92 L140 110 L166 150 L122 132 L112 178 L94 136 L56 166 L68 122 L20 116 L60 92 L30 58 L76 66 Z"
        fill={PAPER}
        opacity="0.18"
      />
      {children}
      <rect x="2" y="2" width="196" height="196" fill="none" stroke={INK} strokeWidth="4" />
    </>
  );
}

/** Shoulders / torso band at the bottom. */
function Shoulders({ fill, d = 'M24 200 Q30 150 100 146 Q170 150 176 200 Z' }: { fill: string; d?: string }) {
  return <path d={d} fill={fill} {...S} />;
}

function Bishopman({ expr }: { expr: Expression }) {
  return (
    <Frame color="#3B3F4A" id="bishopman">
      {/* cape */}
      <path d="M14 200 L40 140 Q100 120 160 140 L186 200 Z" fill={INK} {...S} />
      <Shoulders fill="#2A2D35" />
      {/* chest emblem: a gold heater shield with a mitre on it */}
      <path d="M84 162 L116 162 L116 176 Q116 190 100 196 Q84 190 84 176 Z" fill={GOLD} {...S} strokeWidth={3} />
      <path d="M100 166 Q92 174 94 186 L106 186 Q108 174 100 166 Z" fill={INK} />
      <path d="M96 172 L104 180" stroke={GOLD} strokeWidth="2" />
      {/* lower face */}
      <path d="M68 104 Q68 146 100 150 Q132 146 132 104 Z" fill={SKIN} {...S} />
      {/* the mitre cowl: a bishop's pointed arch over the head, slit on the diagonal */}
      <path d="M62 112 Q60 60 100 26 Q140 60 138 112 Q118 104 100 104 Q82 104 62 112 Z" fill="#2A2D35" {...S} />
      <path d="M86 44 L118 82" stroke={GOLD} strokeWidth="6" strokeLinecap="round" />
      <circle cx="100" cy="22" r="8" fill={GOLD} {...S} strokeWidth={3} />
      {/* mask band with eye slits */}
      <path d="M64 92 Q100 80 136 92 L134 106 Q100 96 66 106 Z" fill={INK} />
      <Eyes cx={100} cy={97} gap={30} expr={expr} white="#FFFFFF" color={INK} line="#FFFFFF" />
      <Mouth cx={100} cy={132} w={20} expr={expr} />
    </Frame>
  );
}

function Pawnguin({ expr }: { expr: Expression }) {
  return (
    <Frame color="#2B4C7E" id="pawnguin">
      {/* umbrella */}
      <path d="M152 200 L152 120 Q152 108 162 108" fill="none" {...S} strokeWidth={5} />
      <path d="M126 120 Q152 84 180 120 Q166 112 152 120 Q138 112 126 120 Z" fill={INK} {...S} strokeWidth={3} />
      {/* tuxedo body (pawn base) */}
      <Shoulders fill={INK} d="M36 200 Q40 150 100 144 Q160 150 164 200 Z" />
      <path d="M80 200 Q84 156 100 152 Q116 156 120 200 Z" fill={PAPER} {...S} strokeWidth={3} />
      <path d="M92 156 L100 164 L108 156 L100 150 Z" fill="#A3242B" {...S} strokeWidth={2.5} />
      {/* round pawn head */}
      <circle cx="100" cy="102" r="44" fill={INK} {...S} />
      <path d="M70 108 Q72 76 100 74 Q128 76 130 108 Q124 136 100 138 Q76 136 70 108 Z" fill={PAPER} />
      {/* top hat */}
      <rect x="70" y="56" width="60" height="8" fill={INK} {...S} strokeWidth={3} />
      <rect x="80" y="18" width="40" height="42" fill={INK} {...S} strokeWidth={3} />
      <rect x="80" y="46" width="40" height="7" fill={GOLD} />
      <Eyes cx={100} cy={98} gap={26} expr={expr} />
      {/* monocle */}
      <circle cx="113" cy="98" r="12" fill="none" stroke={GOLD} strokeWidth="4" />
      <path d="M124 104 Q132 124 126 140" fill="none" stroke={GOLD} strokeWidth="2.5" />
      {/* beak */}
      <path d="M90 112 L110 112 L100 126 Z" fill="#E8902A" {...S} strokeWidth={3} />
      {expr === 'shocked' && <ellipse cx="100" cy="130" rx="5" ry="4" fill="#7A1E1E" />}
    </Frame>
  );
}

function PoisonedPawn({ expr }: { expr: Expression }) {
  const leaf = (x: number, y: number, r: number) => (
    <path key={`${x}-${y}`} transform={`rotate(${r} ${x} ${y})`} d={`M${x} ${y} q12 -16 26 0 q-12 16 -26 0 Z`} fill="#3E8E41" {...S} strokeWidth={3} />
  );
  return (
    <Frame color="#2F7A3A" id="poisoned-pawn">
      <Shoulders fill="#3E8E41" />
      {/* vines across the shoulders */}
      <path d="M30 186 Q60 160 100 176 Q140 192 170 166" fill="none" stroke="#1F5E2A" strokeWidth="6" />
      {[leaf(48, 168, -20), leaf(132, 180, 30), leaf(156, 166, -40)]}
      {/* red leafy hair behind */}
      <path d="M52 108 Q40 50 100 34 Q160 50 148 108 Q140 80 100 76 Q60 80 52 108 Z" fill="#B23A2E" {...S} />
      {/* pawn head, green */}
      <circle cx="100" cy="106" r="40" fill="#9CCB7A" {...S} />
      {[leaf(56, 70, -60), leaf(118, 50, 20), leaf(140, 84, 60), leaf(66, 46, -20)]}
      <Eyes cx={100} cy={100} gap={28} expr={expr} color="#1F5E2A" />
      {/* lashes */}
      <path d="M78 90 l-5 -5 M122 90 l5 -5" {...S} strokeWidth={3} />
      <Mouth cx={100} cy={124} w={20} expr={expr} fill="#6B2D5C" />
      {expr !== 'shocked' && <path d="M90 124 Q100 130 110 124" fill="#6B2D5C" stroke="none" />}
      {/* the poisoned pawn she offers */}
      <g transform="translate(150 132)">
        <circle cx="0" cy="-10" r="8" fill={PAPER} {...S} strokeWidth={3} />
        <path d="M-9 14 L-5 -2 L5 -2 L9 14 Z" fill={PAPER} {...S} strokeWidth={3} />
        <path d="M-3 -12 l2 2 l2 -2" stroke="#6B2D5C" strokeWidth="2" fill="none" />
      </g>
    </Frame>
  );
}

function EnPurrsant({ expr }: { expr: Expression }) {
  return (
    <Frame color="#5B3A7A" id="en-purrsant">
      <Shoulders fill={INK} />
      {/* a stolen gem */}
      <path d="M150 150 L162 138 L174 150 L162 168 Z" fill="#5FC3E4" {...S} strokeWidth={3} />
      {/* hood with cat ears */}
      <path d="M56 120 Q52 70 70 52 L66 18 L92 44 Q100 42 108 44 L134 18 L130 52 Q148 70 144 120 Q100 136 56 120 Z" fill={INK} {...S} />
      <path d="M72 30 L84 46 M128 30 L116 46" stroke="#C77DBA" strokeWidth="4" strokeLinecap="round" />
      {/* face */}
      <path d="M70 100 Q70 140 100 146 Q130 140 130 100 Q100 90 70 100 Z" fill={SKIN} {...S} />
      {/* mask */}
      <path d="M66 98 Q100 78 134 98 L130 110 Q100 100 70 110 Z" fill="#3A2350" {...S} strokeWidth={3} />
      <Eyes cx={100} cy={101} gap={30} expr={expr} white="#E8F86A" color={INK} />
      {/* nose + whiskers */}
      <path d="M96 118 L104 118 L100 123 Z" fill="#C77DBA" />
      <path d="M80 122 L58 118 M80 127 L58 130 M120 122 L142 118 M120 127 L142 130" stroke={INK} strokeWidth="2.5" />
      <Mouth cx={100} cy={132} w={16} expr={expr} />
    </Frame>
  );
}

function Rookler({ expr }: { expr: Expression }) {
  return (
    <Frame color="#3E7D3A" id="rookler">
      {/* a floating question */}
      <text x="160" y="70" fontFamily="Georgia, serif" fontSize="44" fontWeight="bold" fill={GOLD} stroke={INK} strokeWidth="2">?</text>
      <Shoulders fill="#5BA34E" />
      <path d="M86 146 L100 176 L114 146" fill="#6B2D5C" {...S} strokeWidth={3} />
      {/* the rook tower head with crenellations */}
      <path d="M62 140 L66 60 L62 60 L62 36 L78 36 L78 46 L92 46 L92 36 L108 36 L108 46 L122 46 L122 36 L138 36 L138 60 L134 60 L138 140 Z" fill="#9CCB7A" {...S} />
      <path d="M66 60 L134 60" {...S} />
      {/* domino mask */}
      <path d="M68 86 Q100 74 132 86 L130 100 Q100 92 70 100 Z" fill="#1F5E2A" {...S} strokeWidth={3} />
      <Eyes cx={100} cy={91} gap={30} expr={expr} />
      <Mouth cx={100} cy={122} w={24} expr={expr} />
      {/* bow tie */}
      <path d="M86 146 L100 140 L114 146 L100 152 Z" fill={GOLD} {...S} strokeWidth={2.5} />
    </Frame>
  );
}

function TwoKnights({ expr }: { expr: Expression }) {
  const head = 'M60 176 L66 128 Q50 116 58 92 Q66 60 96 46 L104 28 L116 50 Q148 64 148 104 L150 176 Z';
  return (
    <Frame color="#555555" id="two-knights">
      <defs>
        <clipPath id="tk-left"><rect x="0" y="0" width="100" height="200" /></clipPath>
        <clipPath id="tk-right"><rect x="100" y="0" width="100" height="200" /></clipPath>
      </defs>
      <Shoulders fill="#777777" />
      {/* the knight head, half white, half black */}
      <path d={head} fill={PAPER} clipPath="url(#tk-left)" />
      <path d={head} fill="#222222" clipPath="url(#tk-right)" />
      <path d={head} fill="none" {...S} />
      <path d="M100 30 L100 176" stroke={INK} strokeWidth="3" strokeDasharray="6 5" />
      {/* mane */}
      <path d="M116 52 Q130 60 132 72 M122 50 Q138 58 140 70" stroke={GOLD} strokeWidth="4" fill="none" />
      {/* eyes: calm on the white side, wild on the black side */}
      <ellipse cx="84" cy="88" rx="6" ry="7" fill="#FFFFFF" {...S} strokeWidth={3} />
      <circle cx="85" cy="89" r="3" fill={INK} />
      <circle cx="120" cy="88" r={expr === 'shocked' ? 10 : 8} fill="#E8F86A" {...S} strokeWidth={3} />
      <circle cx="120" cy="88" r="3" fill="#A3242B" />
      {/* nostril + mouth */}
      <circle cx="68" cy="112" r="3" fill={INK} />
      <Mouth cx={84} cy={128} w={18} expr={expr === 'shocked' ? 'shocked' : 'neutral'} />
      <path d={expr === 'smug' ? 'M104 128 Q118 140 132 122' : 'M104 126 L130 128'} fill="none" {...S} />
      {/* the coin */}
      <circle cx="160" cy="150" r="14" fill={GOLD} {...S} strokeWidth={3} />
      <path d="M160 140 L160 160" stroke={GOLD_DARK} strokeWidth="3" />
    </Frame>
  );
}

function QueenOctopus({ expr }: { expr: Expression }) {
  const arm = (d: string, key: string) => <path key={key} d={d} fill="none" stroke="#6E7F8C" strokeWidth="11" strokeLinecap="round" />;
  const armInk = (d: string, key: string) => <path key={key} d={d} fill="none" stroke={INK} strokeWidth="17" strokeLinecap="round" />;
  const arms = [
    'M58 160 Q20 150 22 110 Q24 86 40 84',
    'M64 170 Q30 186 14 176',
    'M142 160 Q180 150 178 110 Q176 86 160 84',
    'M136 170 Q170 186 186 176',
  ];
  return (
    <Frame color="#6B2D5C" id="queen-octopus">
      {arms.map((d, i) => armInk(d, `i${i}`))}
      {arms.map((d, i) => arm(d, `a${i}`))}
      {[[40, 84], [160, 84]].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="9" fill={GOLD} {...S} strokeWidth={3} />
      ))}
      <Shoulders fill="#3F6F57" />
      {/* face */}
      <circle cx="100" cy="108" r="38" fill={SKIN} {...S} />
      {/* bowl haircut */}
      <path d="M62 104 Q62 68 100 66 Q138 68 138 104 Q128 86 100 86 Q72 86 62 104 Z" fill={INK} />
      {/* the queen's crown */}
      <path d="M66 70 L62 38 L80 56 L90 30 L100 52 L110 30 L120 56 L138 38 L134 70 Z" fill={GOLD} {...S} />
      {[62, 90, 110, 138].map((x) => <circle key={x} cx={x} cy={x === 62 || x === 138 ? 36 : 28} r="5" fill={GOLD_DARK} {...S} strokeWidth={2.5} />)}
      {/* round dark goggles */}
      <circle cx="86" cy="106" r="12" fill="#22303A" {...S} strokeWidth={3} />
      <circle cx="114" cy="106" r="12" fill="#22303A" {...S} strokeWidth={3} />
      <path d="M98 106 L102 106" {...S} strokeWidth={3} />
      {expr === 'shocked' ? (
        <>
          <circle cx="86" cy="106" r="4" fill="#E8F86A" />
          <circle cx="114" cy="106" r="4" fill="#E8F86A" />
        </>
      ) : (
        <path d="M80 102 L90 100 M108 100 L118 102" stroke="#9FB7C6" strokeWidth="3" />
      )}
      <Mouth cx={100} cy={130} w={22} expr={expr} />
    </Frame>
  );
}

function SmotheredMate({ expr }: { expr: Expression }) {
  return (
    <Frame color="#2A2A2A" id="smothered-mate">
      {/* the knight that does the smothering, on his desk */}
      <path d="M156 196 L156 160 Q146 154 150 140 Q156 124 170 120 L174 112 L180 124 Q190 132 188 150 L188 196 Z" fill={GOLD} {...S} strokeWidth={3} />
      {/* huge white suit */}
      <Shoulders fill="#F2F0EA" d="M8 200 Q14 140 100 132 Q186 140 192 200 Z" />
      <path d="M78 136 L100 182 L122 136" fill="#6B2D5C" {...S} strokeWidth={3} />
      <path d="M92 150 L100 186 L108 150 L100 140 Z" fill="#A3242B" {...S} strokeWidth={2.5} />
      {/* king's cross lapel pin */}
      <path d="M60 162 L60 178 M53 168 L67 168" stroke={GOLD} strokeWidth="4" strokeLinecap="round" />
      {/* big bald head */}
      <path d="M52 104 Q50 44 100 40 Q150 44 148 104 Q146 138 100 142 Q54 138 52 104 Z" fill={SKIN} {...S} />
      <path d="M62 66 Q100 50 138 66" fill="none" stroke="#E2B48A" strokeWidth="5" />
      {/* heavy brows */}
      <path d={expr === 'smug' ? 'M70 84 L94 90 M106 86 L130 78' : 'M70 84 L94 88 M106 88 L130 84'} {...S} strokeWidth={7} />
      <Eyes cx={100} cy={98} gap={30} expr={expr === 'smug' ? 'neutral' : expr} />
      <Mouth cx={100} cy={122} w={30} expr={expr} />
    </Frame>
  );
}

function ClownWithTheCrown({ expr }: { expr: Expression }) {
  return (
    <Frame color="#A3242B" id="clown-with-the-crown">
      {/* ruff collar */}
      <path d="M30 200 L40 154 Q60 166 70 150 Q84 166 100 150 Q116 166 130 150 Q140 166 160 154 L170 200 Z" fill={PAPER} {...S} />
      <path d="M50 200 Q60 170 100 166 Q140 170 150 200 Z" fill="#5A2A7A" {...S} strokeWidth={3} />
      {/* jester hat: three bell tips */}
      <path d="M60 96 Q30 70 22 40 Q50 52 74 70 Q80 30 100 20 Q120 30 126 70 Q150 52 178 40 Q170 70 140 96 Z" fill="#A3242B" {...S} />
      <path d="M100 20 Q112 40 126 70 L100 80 Z" fill={GOLD} {...S} strokeWidth={3} />
      <path d="M22 40 Q50 52 74 70 L66 86 Z" fill={GOLD} {...S} strokeWidth={3} />
      {[[22, 40], [100, 18], [178, 40]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="8" fill={GOLD} {...S} strokeWidth={3} />)}
      {/* tiny crown on top of the hat */}
      <path d="M86 16 L84 2 L92 10 L100 0 L108 10 L116 2 L114 16 Z" fill={GOLD} {...S} strokeWidth={2.5} />
      {/* white face */}
      <path d="M64 96 Q62 146 100 152 Q138 146 136 96 Z" fill="#FBFBF7" {...S} />
      {/* diamond eye marks */}
      <path d="M84 96 L90 110 L84 124 L78 110 Z M116 96 L122 110 L116 124 L110 110 Z" fill="#5A2A7A" opacity="0.85" />
      <Eyes cx={100} cy={110} gap={32} expr={expr} />
      {/* red nose */}
      <circle cx="100" cy="124" r="6" fill="#E0312B" {...S} strokeWidth={2.5} />
      {/* the grin */}
      {expr === 'shocked' ? (
        <ellipse cx="100" cy="140" rx="8" ry="7" fill="#7A1E1E" {...S} strokeWidth={3} />
      ) : (
        <path d={`M78 134 Q100 ${expr === 'smug' ? 156 : 150} 122 134 Q100 144 78 134 Z`} fill="#E0312B" {...S} strokeWidth={3} />
      )}
    </Frame>
  );
}

const PORTRAITS: Record<PortraitId, (p: { expr: Expression }) => JSX.Element> = {
  bishopman: Bishopman,
  pawnguin: Pawnguin,
  'poisoned-pawn': PoisonedPawn,
  'en-purrsant': EnPurrsant,
  rookler: Rookler,
  'two-knights': TwoKnights,
  'queen-octopus': QueenOctopus,
  'smothered-mate': SmotheredMate,
  'clown-with-the-crown': ClownWithTheCrown,
};

export const PORTRAIT_IDS = Object.keys(PORTRAITS) as PortraitId[];

/** The portrait as a standalone <svg> (also what the iOS export renders). */
export function BotPortraitSvg({ id, expr = 'neutral', size }: { id: PortraitId; expr?: Expression; size?: number }) {
  const Art = PORTRAITS[id];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width={size} height={size}>
      <Art expr={expr} />
    </svg>
  );
}

/** A portrait card: the art with the site's hard shadow. */
export function BotPortrait({
  id,
  expr = 'neutral',
  className,
  title,
}: {
  id: PortraitId;
  expr?: Expression;
  className?: string;
  title?: string;
}) {
  return (
    <div className={className} role="img" aria-label={title ?? id} data-testid={`portrait-${id}`} data-expr={expr}>
      <div className="h-full w-full shadow-card">
        <BotPortraitSvg id={id} expr={expr} />
      </div>
    </div>
  );
}
