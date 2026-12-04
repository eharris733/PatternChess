import type { ReactNode } from 'react';

/**
 * Portraits for The Lord of the Board (src/bots/lord-of-the-board.json):
 * James and the ten challengers, redrawn as flat SVG busts in a rounded
 * frame, each with three expressions. Original drawings from Kaleth's
 * descriptions; nothing traced.
 */

export type StoryExpression = 'neutral' | 'smug' | 'shocked';
export type StoryPortraitId =
  | 'james'
  | 'radomir'
  | 'loche'
  | 'ida-valaris'
  | 'graegan'
  | 'aeryn'
  | 'lord-brun'
  | 'malluk'
  | 'imogen'
  | 'lady-imatra'
  | 'apollyon';

const INK = '#1B1620';
const LINE = { stroke: INK, strokeWidth: 3, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

interface FaceStyle {
  skin: string;
  /** Iris colour. */
  eye: string;
  brow: string;
  lip?: string;
  /** Eyes that glow (no whites). */
  glow?: boolean;
  /** Eye height, default 92. */
  y?: number;
}

/** Eyes, brows and mouth for an expression, on a head centred at x=100. */
function Face({ f, expr }: { f: FaceStyle; expr: StoryExpression }) {
  const y = f.y ?? 92;
  const xs = [84, 116];
  const lip = f.lip ?? '#8A3B3B';
  const eyes = xs.map((x, i) => {
    if (f.glow) {
      const h = expr === 'shocked' ? 7 : expr === 'smug' ? 2.5 : 4.5;
      return (
        <g key={x}>
          <ellipse cx={x} cy={y} rx={8} ry={h + 2} fill={f.eye} opacity={0.35} />
          <ellipse cx={x} cy={y} rx={6} ry={h} fill={f.eye} />
        </g>
      );
    }
    if (expr === 'smug') {
      return (
        <g key={x}>
          <path d={`M${x - 7} ${y} Q${x} ${y - 3} ${x + 7} ${y} Q${x} ${y + 4} ${x - 7} ${y} Z`} fill="#FFF" {...LINE} strokeWidth={2.2} />
          <circle cx={x + (i === 0 ? 1.5 : -1.5)} cy={y + 0.5} r={2.4} fill={f.eye} />
          <path d={`M${x - 8} ${y - 1.5} Q${x} ${y - 4.5} ${x + 8} ${y - 1.5}`} fill="none" {...LINE} strokeWidth={2.6} />
        </g>
      );
    }
    const r = expr === 'shocked' ? 7.5 : 6;
    return (
      <g key={x}>
        <ellipse cx={x} cy={y} rx={r} ry={r + 0.8} fill="#FFF" {...LINE} strokeWidth={2.2} />
        <circle cx={x} cy={y + 0.6} r={expr === 'shocked' ? 2.4 : 3.2} fill={f.eye} />
        <circle cx={x + 1.2} cy={y - 0.8} r={0.9} fill="#FFF" />
      </g>
    );
  });
  const brows = xs.map((x, i) => {
    const lift = expr === 'shocked' ? 7 : expr === 'smug' && i === 1 ? 5 : 0;
    const tilt = expr === 'smug' && i === 0 ? 2 : 0;
    const yb = y - 12 - lift;
    const inner = i === 0 ? x + 8 : x - 8;
    const outer = i === 0 ? x - 9 : x + 9;
    return <path key={x} d={`M${outer} ${yb + 1} Q${x} ${yb - 3} ${inner} ${yb + tilt}`} fill="none" stroke={f.brow} strokeWidth={4} strokeLinecap="round" />;
  });
  const my = y + 30;
  const mouth =
    expr === 'shocked' ? (
      <ellipse cx={100} cy={my + 1} rx={5.5} ry={7} fill="#4A1C1C" {...LINE} strokeWidth={2.4} />
    ) : expr === 'smug' ? (
      <path d={`M90 ${my} Q101 ${my + 6} 111 ${my - 5}`} fill="none" stroke={lip} strokeWidth={3} strokeLinecap="round" />
    ) : (
      <path d={`M92 ${my} Q100 ${my + 2.5} 108 ${my}`} fill="none" stroke={lip} strokeWidth={3} strokeLinecap="round" />
    );
  return (
    <g>
      {eyes}
      {!f.glow && brows}
      {f.glow && (
        <g>
          {xs.map((x, i) => (
            <path key={x} d={`M${x - 9} ${y - 10 - (expr === 'shocked' ? 4 : 0)} L${x + 9} ${y - 8 + (i === 0 ? 3 : -3) * (expr === 'smug' ? 1 : 0)}`} stroke={INK} strokeWidth={3.5} strokeLinecap="round" />
          ))}
        </g>
      )}
      {mouth}
    </g>
  );
}

const HEAD = 'M100 46 C126 46 138 66 138 92 C138 120 122 140 100 140 C78 140 62 120 62 92 C62 66 74 46 100 46 Z';

function Head({ skin, ears = true }: { skin: string; ears?: boolean }) {
  return (
    <g>
      <rect x={89} y={126} width={22} height={26} fill={skin} {...LINE} />
      {ears && (
        <>
          <ellipse cx={62} cy={96} rx={6} ry={9} fill={skin} {...LINE} />
          <ellipse cx={138} cy={96} rx={6} ry={9} fill={skin} {...LINE} />
        </>
      )}
      <path d={HEAD} fill={skin} {...LINE} />
    </g>
  );
}

/** Shoulders in a colour, from the neck to the frame's bottom edge. */
function Shoulders({ fill, children }: { fill: string; children?: ReactNode }) {
  return (
    <g>
      <path d="M22 205 C24 170 46 152 86 146 L114 146 C154 152 176 170 178 205 Z" fill={fill} {...LINE} />
      {children}
    </g>
  );
}

interface Character {
  bg: [string, string];
  face: FaceStyle;
  back?: ReactNode;
  body: ReactNode;
  head?: ReactNode;
  front?: ReactNode;
}

const C: Record<StoryPortraitId, Character> = {
  james: {
    bg: ['#C9D7E8', '#7F98B8'],
    face: { skin: '#F2C9A0', eye: '#4A6A2A', brow: '#5A3A1E' },
    body: (
      <Shoulders fill="#B23A2E">
        {/* flannel check */}
        {[52, 74, 126, 148].map((x) => (
          <path key={x} d={`M${x} 160 L${x - 6} 205`} stroke="#6E1F18" strokeWidth={5} />
        ))}
        <path d="M30 178 L170 178" stroke="#6E1F18" strokeWidth={4} />
        <path d="M86 146 L100 170 L114 146" fill="#F4F1E6" {...LINE} />
      </Shoulders>
    ),
    front: (
      <g>
        <path d="M60 86 C58 56 78 40 102 41 C128 42 142 60 140 86 C132 72 124 64 112 62 C116 70 114 74 110 76 C104 66 92 62 80 66 C82 72 78 78 72 80 C68 80 64 82 60 86 Z" fill="#7A4A24" {...LINE} />
        {[[86, 106], [90, 109], [112, 106], [116, 109]].map(([x, y]) => (
          <circle key={`${x}${y}`} cx={x} cy={y} r={1.3} fill="#B9774A" />
        ))}
      </g>
    ),
  },
  radomir: {
    bg: ['#E8B77A', '#8C5A2E'],
    face: { skin: '#E2AE85', eye: '#3A2A1A', brow: '#2A1A10', y: 94 },
    body: (
      <Shoulders fill="#6B4A2E">
        <path d="M40 205 C44 178 60 162 86 154 L114 154 C140 162 156 178 160 205" fill="none" stroke="#4A321E" strokeWidth={6} />
        {/* Imperial armband */}
        <path d="M34 176 L52 168 L58 186 L38 194 Z" fill="#A3202A" {...LINE} strokeWidth={2.5} />
      </Shoulders>
    ),
    front: (
      <g>
        {/* shaved head stubble + broken nose + heavy jaw */}
        <path d="M66 74 C72 52 128 52 134 74 C120 64 80 64 66 74 Z" fill="#5A4030" opacity={0.55} />
        <path d="M100 98 L96 110 L104 112" fill="none" stroke="#B07A55" strokeWidth={3} strokeLinecap="round" />
        <path d="M70 118 C78 138 122 138 130 118 C124 134 110 141 100 141 C90 141 76 134 70 118 Z" fill="#5A4030" opacity={0.5} />
        <path d="M120 70 L128 76" stroke="#A86F4A" strokeWidth={2.5} strokeLinecap="round" />
      </g>
    ),
  },
  loche: {
    bg: ['#A8D49A', '#2F6B3A'],
    face: { skin: '#F0CDA8', eye: '#2F7A4A', brow: '#C9A050' },
    back: <path d="M44 205 C40 120 60 34 100 30 C140 34 160 120 156 205 Z" fill="#2F6B3A" {...LINE} />,
    body: (
      <Shoulders fill="#3E8A4C">
        <path d="M86 146 L100 176 L114 146" fill="#2A5E34" {...LINE} />
        <circle cx={100} cy={160} r={4} fill="#D9B44A" {...LINE} strokeWidth={2} />
      </Shoulders>
    ),
    front: (
      <g>
        <path d="M62 92 C58 60 76 44 100 44 C124 44 142 60 138 92 C134 76 122 64 100 62 C82 64 70 74 62 92 Z" fill="#E3C46E" {...LINE} />
        <path d="M58 96 C54 54 74 34 100 34 C126 34 146 54 142 96 C140 70 124 50 100 50 C76 50 60 70 58 96 Z" fill="#2F6B3A" {...LINE} />
        {/* a pebble he's keeping aloft */}
        <ellipse cx={160} cy={58} rx={9} ry={7} fill="#9A9488" {...LINE} strokeWidth={2.5} />
        <path d="M150 72 Q160 78 170 72" fill="none" stroke="#E8F4C8" strokeWidth={2} strokeDasharray="3 3" />
      </g>
    ),
  },
  'ida-valaris': {
    bg: ['#B8C6DD', '#2C3E5C'],
    face: { skin: '#EBC4A2', eye: '#2C3E5C', brow: '#2A2026', lip: '#7A2E3A' },
    back: <circle cx={100} cy={40} r={20} fill="#2A2026" {...LINE} />,
    body: (
      <Shoulders fill="#2C3E5C">
        <path d="M78 146 L78 136 L122 136 L122 146 L114 160 L86 160 Z" fill="#3E5478" {...LINE} />
        <path d="M100 160 L100 205" stroke="#1E2C44" strokeWidth={3} />
      </Shoulders>
    ),
    front: (
      <g>
        <path d="M62 90 C58 58 78 44 100 44 C122 44 142 58 138 90 C130 70 116 60 100 60 C84 60 70 70 62 90 Z" fill="#2A2026" {...LINE} />
        {/* spectacles */}
        <circle cx={84} cy={92} r={10} fill="none" stroke="#C49B2A" strokeWidth={2.4} />
        <circle cx={116} cy={92} r={10} fill="none" stroke="#C49B2A" strokeWidth={2.4} />
        <path d="M94 92 L106 92" stroke="#C49B2A" strokeWidth={2.4} />
      </g>
    ),
  },
  graegan: {
    bg: ['#4A5260', '#14161C'],
    face: { skin: '#6E6A62', eye: '#E8D44A', brow: INK, glow: true, lip: '#2A1A1A' },
    back: (
      <g>
        <path d="M40 205 C30 140 46 60 100 46 C154 60 170 140 160 205 Z" fill="#2A2A30" {...LINE} />
        {/* long ears */}
        <path d="M66 82 L28 50 L58 98 Z" fill="#5A564F" {...LINE} />
        <path d="M134 82 L172 50 L142 98 Z" fill="#5A564F" {...LINE} />
      </g>
    ),
    body: <Shoulders fill="#3A3A44">{[60, 84, 116, 140].map((x) => <path key={x} d={`M${x} 158 L${x + 4} 172`} stroke="#22222A" strokeWidth={3} />)}</Shoulders>,
    front: (
      <g>
        <path d="M62 84 C60 54 80 40 100 40 C120 40 140 54 138 84 L128 70 L120 80 L112 64 L104 78 L96 62 L88 78 L80 64 L72 80 Z" fill="#2A2A30" {...LINE} />
        <path d="M88 125 L92 133 L96 125 M104 125 L108 133 L112 125" fill="#F4F1E6" {...LINE} strokeWidth={1.8} />
      </g>
    ),
  },
  aeryn: {
    bg: ['#C8D2E0', '#3B4A63'],
    face: { skin: '#E6BE9C', eye: '#3A5070', brow: '#B8B8B8', y: 96 },
    body: (
      <Shoulders fill="#8E98A3">
        <path d="M60 160 L140 160 L132 205 L68 205 Z" fill="#2F5D9E" {...LINE} />
        <path d="M100 168 L100 196 M90 178 L110 178" stroke="#E4B842" strokeWidth={4} strokeLinecap="round" />
      </Shoulders>
    ),
    head: (
      // open-faced helm
      <g>
        <path d="M70 118 C74 150 126 150 130 118 C124 132 112 136 100 136 C88 136 76 132 70 118 Z" fill="#D8D8D8" {...LINE} strokeWidth={2.5} />
        <path d="M56 100 C52 52 76 34 100 34 C124 34 148 52 144 100 L138 100 C136 72 122 58 100 58 C78 58 64 72 62 100 Z" fill="#9AA4AE" {...LINE} />
      </g>
    ),
    front: (
      <g>
        <path d="M86 117 Q100 112 114 117" fill="none" stroke="#C8C8C8" strokeWidth={5} strokeLinecap="round" />
        <path d="M100 34 L100 14" stroke="#7A1E26" strokeWidth={6} strokeLinecap="round" />
      </g>
    ),
  },
  'lord-brun': {
    bg: ['#C98A8F', '#4A0F16'],
    face: { skin: '#E0C2A8', eye: '#6E1414', brow: '#3A2A2A', lip: '#5A1A1A' },
    body: (
      <Shoulders fill="#7A1E26">
        <path d="M62 150 C70 168 130 168 138 150 L128 205 L72 205 Z" fill="#5A121A" {...LINE} />
        <circle cx={100} cy={170} r={7} fill="#C49B2A" {...LINE} strokeWidth={2.5} />
      </Shoulders>
    ),
    front: (
      <g>
        <path d="M64 78 C66 50 134 50 136 78 C122 70 78 70 64 78 Z" fill="#4A0F16" {...LINE} />
        {/* long drooping moustache, hollow cheeks */}
        <path d="M100 116 C90 114 82 122 80 140 M100 116 C110 114 118 122 120 140" fill="none" stroke="#3A2A2A" strokeWidth={3.5} strokeLinecap="round" />
        <path d="M72 106 Q78 116 76 124 M128 106 Q122 116 124 124" fill="none" stroke="#B89A86" strokeWidth={2.5} strokeLinecap="round" />
      </g>
    ),
  },
  malluk: {
    bg: ['#FFE7A0', '#B8860B'],
    face: { skin: '#E8B45A', eye: '#7A4A0A', brow: '#7A4A0A', lip: '#7A3A1A' },
    back: <circle cx={100} cy={80} r={70} fill="none" stroke="#FFF4C8" strokeWidth={6} opacity={0.8} />,
    body: (
      <Shoulders fill="#C99A23">
        <path d="M26 190 C34 160 52 150 70 150 L74 172 Z M174 190 C166 160 148 150 130 150 L126 172 Z" fill="#E4B842" {...LINE} />
      </Shoulders>
    ),
    head: (
      // horned golden helm
      <g>
        <path d="M60 78 L36 34 L68 66 Z M140 78 L164 34 L132 66 Z" fill="#F4E2A8" {...LINE} />
        <path d="M58 86 C56 48 78 36 100 36 C122 36 144 48 142 86 C128 74 72 74 58 86 Z" fill="#E4B842" {...LINE} />
        <path d="M70 116 C70 152 130 152 130 116 C122 136 110 140 100 140 C90 140 78 136 70 116 Z" fill="#8A5A1A" {...LINE} strokeWidth={2.5} />
      </g>
    ),

  },
  imogen: {
    bg: ['#DDE6F7', '#5A6E9A'],
    face: { skin: '#F2DCCB', eye: '#5A6E9A', brow: '#C8CCD8', lip: '#9A5A6A' },
    back: (
      <g>
        <path d="M70 150 C30 140 12 100 20 62 C40 92 56 104 76 112 Z" fill="#FFFFFF" {...LINE} />
        <path d="M130 150 C170 140 188 100 180 62 C160 92 144 104 124 112 Z" fill="#FFFFFF" {...LINE} />
        <path d="M60 140 C58 80 74 44 100 44 C126 44 142 80 140 140 Z" fill="#DADFEA" {...LINE} />
      </g>
    ),
    body: (
      <Shoulders fill="#F4F6FB">
        <path d="M86 146 L100 168 L114 146" fill="none" stroke="#C99A23" strokeWidth={3} />
      </Shoulders>
    ),
    front: (
      <g>
        <path d="M62 90 C58 58 78 44 100 44 C122 44 142 58 138 90 C126 72 116 64 100 64 C84 64 74 72 62 90 Z" fill="#DADFEA" {...LINE} />
        <path d="M66 68 Q100 54 134 68" fill="none" stroke="#C99A23" strokeWidth={3.5} />
        <circle cx={100} cy={61} r={4} fill="#7FA8E0" {...LINE} strokeWidth={2} />
      </g>
    ),
  },
  'lady-imatra': {
    bg: ['#8A6AB0', '#1A0E26'],
    face: { skin: '#E8DDE6', eye: '#A457F0', brow: '#14101A', lip: '#5B1A3A' },
    back: (
      <g>
        {[30, 52, 148, 170].map((x, i) => (
          <path key={x} d={`M${x} 205 C${x + (i < 2 ? -12 : 12)} 150 ${x + (i < 2 ? 16 : -16)} 110 ${x + (i < 2 ? -6 : 6)} 60`} fill="none" stroke="#2A1438" strokeWidth={9} strokeLinecap="round" />
        ))}
        <path d="M56 150 C50 90 66 44 100 44 C134 44 150 90 144 150 Z" fill="#14101A" {...LINE} />
      </g>
    ),
    body: (
      <Shoulders fill="#3A1A54">
        <path d="M70 148 L100 186 L130 148" fill="#E8DDE6" {...LINE} />
        <circle cx={100} cy={170} r={5} fill="#A457F0" {...LINE} strokeWidth={2} />
      </Shoulders>
    ),
    front: <path d="M62 96 C58 56 80 42 100 42 C120 42 142 56 138 96 C132 70 120 60 100 58 C86 62 72 74 62 96 Z" fill="#14101A" {...LINE} />,
  },
  apollyon: {
    bg: ['#C94A3A', '#2A0606'],
    face: { skin: '#C96A50', eye: '#E4B842', brow: '#1A0A0A', lip: '#4A0A0A', y: 94 },
    back: (
      <g>
        <path d="M70 150 C20 150 0 90 8 40 C26 70 40 78 50 80 C46 64 48 54 54 44 C62 70 70 90 82 110 Z" fill="#1E1418" {...LINE} />
        <path d="M130 150 C180 150 200 90 192 40 C174 70 160 78 150 80 C154 64 152 54 146 44 C138 70 130 90 118 110 Z" fill="#1E1418" {...LINE} />
      </g>
    ),
    body: (
      <Shoulders fill="#6E1414">
        <path d="M40 205 C46 176 64 160 86 152 L72 205 Z" fill="#C99A23" {...LINE} strokeWidth={2.5} />
      </Shoulders>
    ),
    head: (
      <g>
        <path d="M74 60 C70 40 64 30 56 26 C70 30 80 40 84 54 Z M126 60 C130 40 136 30 144 26 C130 30 120 40 116 54 Z" fill="#2A1A1A" {...LINE} />
        <path d="M66 112 C66 160 134 160 134 112 C130 128 118 136 100 136 C82 136 70 128 66 112 Z" fill="#1A0A0A" {...LINE} />
      </g>
    ),
    front: (
      <g>
        {/* Greek curls + beard, gold laurel */}
        <path d="M62 86 C56 54 78 40 100 40 C122 40 144 54 138 86 C134 74 128 66 120 64 C118 70 112 72 106 68 C100 72 92 72 88 66 C80 70 72 72 70 66 C64 70 62 76 62 86 Z" fill="#1A0A0A" {...LINE} />
        <path d="M66 58 Q100 40 134 58" fill="none" stroke="#E4B842" strokeWidth={4} />
        {[72, 86, 100, 114, 128].map((x) => (
          <ellipse key={x} cx={x} cy={x === 100 ? 48 : x === 86 || x === 114 ? 50 : 55} rx={5} ry={3} fill="#E4B842" transform={`rotate(${(x - 100) * 0.8} ${x} 50)`} />
        ))}
      </g>
    ),
  },
};

export function StoryPortrait({
  id,
  expr = 'neutral',
  className,
  title,
}: {
  id: StoryPortraitId;
  expr?: StoryExpression;
  className?: string;
  title?: string;
}) {
  const ch = C[id];
  const grad = `sp-${id}`;
  return (
    <svg
      viewBox="0 0 200 200"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      data-portrait={id}
      data-expr={expr}
    >
      {title && <title>{title}</title>}
      <defs>
        <radialGradient id={grad} cx="50%" cy="35%" r="75%">
          <stop offset="0" stopColor={ch.bg[0]} />
          <stop offset="1" stopColor={ch.bg[1]} />
        </radialGradient>
        <clipPath id={`${grad}-clip`}>
          <rect x={4} y={4} width={192} height={192} rx={28} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${grad}-clip)`}>
        <rect width={200} height={200} fill={`url(#${grad})`} />
        {ch.back}
        {ch.body}
        <Head skin={ch.face.skin} ears={id !== 'loche' && id !== 'aeryn' && id !== 'malluk'} />
        {ch.head}
        <Face f={ch.face} expr={expr} />
        {ch.front}
      </g>
      <rect x={4} y={4} width={192} height={192} rx={28} fill="none" stroke={INK} strokeWidth={6} />
    </svg>
  );
}
