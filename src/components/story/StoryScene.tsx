import { useEffect, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import type { SceneId } from '../../bots/pathways';
import './story.css';

/**
 * Full-bleed wallpaper for The Lord of the Board: one flat, layered SVG
 * scene per place in the story, with slow ambient particles (fireflies,
 * embers, stars, chalk dust), crossfading when the scene changes. Purely
 * decorative; a scrim keeps the board and text readable on top. Motion
 * stops under prefers-reduced-motion (story.css).
 */

type Particles = 'fireflies' | 'embers' | 'stars' | 'dust' | 'motes' | 'sparks' | 'none';

export interface SceneMeta {
  sky: [string, string];
  particles: Particles;
  particleColor: string;
  /** Text colour that reads on this scene's scrim. */
  dark: boolean;
}

export const SCENES: Record<SceneId, SceneMeta> = {
  portal: { sky: ['#1A1440', '#5B2A86'], particles: 'sparks', particleColor: '#D8B8FF', dark: true },
  village: { sky: ['#F2A65A', '#7A3A2A'], particles: 'motes', particleColor: '#FFE3B0', dark: true },
  forest: { sky: ['#9ACB7A', '#1E4A2A'], particles: 'fireflies', particleColor: '#F4F7A0', dark: true },
  classroom: { sky: ['#C9A878', '#5A3A22'], particles: 'dust', particleColor: '#FFF6E0', dark: true },
  'night-woods': { sky: ['#1A2238', '#06080E'], particles: 'fireflies', particleColor: '#E8D44A', dark: true },
  sanctuary: { sky: ['#4A2A20', '#120806'], particles: 'embers', particleColor: '#FF9A4A', dark: true },
  keep: { sky: ['#F4D9B0', '#6E7E96'], particles: 'motes', particleColor: '#FFFFFF', dark: true },
  citadel: { sky: ['#A3202A', '#200608'], particles: 'embers', particleColor: '#FF7A4A', dark: true },
  radiance: { sky: ['#FFF4C8', '#C99A23'], particles: 'motes', particleColor: '#FFFFFF', dark: false },
  starfield: { sky: ['#1E2A56', '#05081A'], particles: 'stars', particleColor: '#FFFFFF', dark: true },
  chaos: { sky: ['#3A1458', '#06020C'], particles: 'sparks', particleColor: '#C88CFF', dark: true },
  'ninth-gate': { sky: ['#6E1414', '#140404'], particles: 'embers', particleColor: '#FFC24A', dark: true },
  home: { sky: ['#FFD9A8', '#7FA8D0'], particles: 'motes', particleColor: '#FFFFFF', dark: false },
};

const W = 1600;
const H = 1000;

function Sky({ id, sky }: { id: string; sky: [string, string] }) {
  return (
    <>
      <defs>
        <linearGradient id={`sky-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={sky[0]} />
          <stop offset="1" stopColor={sky[1]} />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#sky-${id})`} />
    </>
  );
}

/** A row of conifers along a ground line. */
function Pines({ y, h, color, seed = 1, step = 70 }: { y: number; h: number; color: string; seed?: number; step?: number }) {
  const trees: ReactNode[] = [];
  for (let x = -40, i = 0; x < W + 80; x += step, i++) {
    const k = h * (0.7 + (((i * 37 + seed * 13) % 10) / 10) * 0.6);
    const w = k * 0.42;
    trees.push(<path key={x} d={`M${x} ${y} L${x + w} ${y} L${x + w / 2} ${y - k} Z`} fill={color} />);
  }
  return (
    <g>
      {trees}
      <rect x={0} y={y - 2} width={W} height={H - y + 2} fill={color} />
    </g>
  );
}

function Hills({ y, color, amp = 60, phase = 0 }: { y: number; color: string; amp?: number; phase?: number }) {
  let d = `M0 ${H} L0 ${y}`;
  for (let x = 0; x <= W; x += 100) d += ` L${x} ${y - Math.sin((x / W) * Math.PI * 2 + phase) * amp}`;
  return <path d={`${d} L${W} ${H} Z`} fill={color} />;
}

function Body({ id }: { id: SceneId }) {
  switch (id) {
    case 'portal':
      return (
        <g>
          <circle cx={1150} cy={360} r={260} fill="#8A5AD0" opacity={0.25} />
          <g className="story-spin" style={{ transformOrigin: '1150px 360px' }}>
            {[220, 170, 120, 70].map((r, i) => (
              <circle key={r} cx={1150} cy={360} r={r} fill="none" stroke={i % 2 ? '#E8D4FF' : '#A457F0'} strokeWidth={14 - i * 2} strokeDasharray={`${r * 0.9} ${r * 0.5}`} />
            ))}
          </g>
          <Hills y={760} color="#120C24" amp={30} />
          {/* the old bridge and the river below */}
          <rect x={0} y={860} width={W} height={140} fill="#0C1838" />
          <path d="M0 700 L1600 700 L1600 724 L0 724 Z" fill="#2A2238" />
          {[120, 420, 720, 1020, 1320].map((x) => (
            <path key={x} d={`M${x} 724 L${x + 60} 724 L${x + 60} 860 L${x} 860 Z M${x + 60} 860 Q${x + 210} 760 ${x + 300} 860`} fill="#2A2238" />
          ))}
          {/* the train, derailing into the light */}
          <g transform="rotate(-8 520 660)">
            <rect x={300} y={620} width={170} height={70} rx={8} fill="#3A3448" />
            <rect x={480} y={610} width={190} height={80} rx={10} fill="#4A4058" />
            {[330, 380, 430, 510, 560, 610].map((x) => (
              <rect key={x} x={x} y={630} width={30} height={22} fill="#FFE3B0" opacity={0.85} />
            ))}
          </g>
        </g>
      );
    case 'village':
      return (
        <g>
          <circle cx={1240} cy={300} r={110} fill="#FFD9A0" opacity={0.85} />
          <Hills y={640} color="#B0603A" amp={40} />
          {/* timber houses */}
          {[60, 330, 600, 940, 1230].map((x, i) => (
            <g key={x}>
              <rect x={x} y={560 - (i % 2) * 40} width={220} height={300} fill="#5A3A22" />
              <path d={`M${x - 20} ${562 - (i % 2) * 40} L${x + 110} ${430 - (i % 2) * 40} L${x + 240} ${562 - (i % 2) * 40} Z`} fill="#3A2216" />
              <rect x={x + 40} y={620 - (i % 2) * 40} width={40} height={50} fill="#FFC870" />
              <rect x={x + 140} y={620 - (i % 2) * 40} width={40} height={50} fill="#FFC870" />
              <path d={`M${x} ${700 - (i % 2) * 40} L${x + 220} ${700 - (i % 2) * 40}`} stroke="#3A2216" strokeWidth={10} />
            </g>
          ))}
          {/* Imperial banners */}
          {[300, 900].map((x) => (
            <g key={x}>
              <rect x={x} y={420} width={8} height={300} fill="#2A1A10" />
              <path d={`M${x + 8} 430 L${x + 90} 430 L${x + 90} 560 L${x + 49} 530 L${x + 8} 560 Z`} fill="#A3202A" className="story-sway" style={{ transformOrigin: `${x + 8}px 430px` }} />
            </g>
          ))}
          <rect x={0} y={860} width={W} height={140} fill="#7A5A3A" />
          {Array.from({ length: 16 }, (_, i) => (
            <ellipse key={i} cx={i * 105 + 40} cy={920 + (i % 2) * 30} rx={44} ry={14} fill="#5A3A22" opacity={0.5} />
          ))}
        </g>
      );
    case 'forest':
      return (
        <g>
          {[300, 700, 1100].map((x) => (
            <path key={x} d={`M${x} 0 L${x + 160} 0 L${x + 420} ${H} L${x + 120} ${H} Z`} fill="#FFFBD0" opacity={0.18} />
          ))}
          <Pines y={700} h={420} color="#3E7A4A" seed={2} step={110} />
          <Pines y={820} h={460} color="#24502E" seed={5} step={140} />
          <Pines y={960} h={520} color="#123A1C" seed={9} step={190} />
        </g>
      );
    case 'classroom':
      return (
        <g>
          {/* timber hall */}
          {[0, 400, 800, 1200].map((x) => (
            <rect key={x} x={x} y={0} width={36} height={H} fill="#3A2416" />
          ))}
          <rect x={0} y={120} width={W} height={26} fill="#3A2416" />
          {/* chalkboard of circles (telekinesis diagrams) */}
          <rect x={460} y={200} width={680} height={380} fill="#24382E" stroke="#3A2416" strokeWidth={24} />
          <g fill="none" stroke="#E8F0E0" strokeWidth={4} opacity={0.8}>
            <circle cx={640} cy={390} r={110} />
            <circle cx={640} cy={390} r={60} />
            <path d="M760 300 L980 470 M980 300 L860 470" />
            <circle cx={980} cy={300} r={22} />
          </g>
          {/* floating stones */}
          {[[260, 380], [1340, 320], [1220, 520]].map(([x, y], i) => (
            <ellipse key={x} cx={x} cy={y} rx={34} ry={24} fill="#8A847A" className="story-bob" style={{ animationDelay: `${i * 1.3}s` }} />
          ))}
          <rect x={0} y={780} width={W} height={220} fill="#5A3A22" />
          {[100, 520, 940, 1360].map((x) => (
            <rect key={x} x={x} y={740} width={200} height={40} fill="#3A2416" />
          ))}
        </g>
      );
    case 'night-woods':
      return (
        <g>
          <circle cx={1260} cy={220} r={90} fill="#E8ECF8" />
          <circle cx={1290} cy={200} r={90} fill="#1A2238" opacity={0.25} />
          <Pines y={760} h={480} color="#141C2E" seed={3} step={120} />
          {/* gnarled trunks */}
          {[180, 1420].map((x) => (
            <path key={x} d={`M${x} ${H} C${x - 30} 700 ${x + 60} 500 ${x - 20} 200 L${x + 40} 210 C${x + 100} 500 ${x + 30} 700 ${x + 80} ${H} Z`} fill="#06080E" />
          ))}
          {/* eyes in the dark */}
          {[[620, 700], [1010, 640]].map(([x, y], i) => (
            <g key={x} className="story-blink" style={{ animationDelay: `${i * 2.2}s` }}>
              <ellipse cx={x} cy={y} rx={10} ry={5} fill="#E8D44A" />
              <ellipse cx={x + 34} cy={y} rx={10} ry={5} fill="#E8D44A" />
            </g>
          ))}
          <rect x={0} y={860} width={W} height={140} fill="#B8C4E0" opacity={0.08} className="story-drift" />
        </g>
      );
    case 'sanctuary':
      return (
        <g>
          <Hills y={760} color="#2A140E" amp={20} />
          {/* a broken temple */}
          {[480, 640, 960, 1120].map((x, i) => (
            <rect key={x} x={x} y={420 + (i % 2) * 90} width={60} height={440 - (i % 2) * 90} fill="#3A2A26" />
          ))}
          <path d="M440 420 L800 300 L900 330 L760 420 Z" fill="#3A2A26" />
          <rect x={0} y={860} width={W} height={140} fill="#1A0C08" />
        </g>
      );
    case 'keep':
      return (
        <g>
          <circle cx={360} cy={260} r={120} fill="#FFF1D0" opacity={0.8} />
          <Hills y={700} color="#8E98A8" amp={50} />
          {/* the keep */}
          <rect x={620} y={320} width={360} height={540} fill="#5E6878" />
          <path d={`M620 320 ${Array.from({ length: 9 }, (_, i) => `L${620 + i * 45} ${i % 2 ? 290 : 320}`).join(' ')} L980 320`} fill="#5E6878" />
          {[540, 1000].map((x) => (
            <g key={x}>
              <rect x={x} y={420} width={80} height={440} fill="#4E5868" />
              <path d={`M${x - 10} 420 L${x + 40} 340 L${x + 90} 420 Z`} fill="#3B4A63" />
              <path d={`M${x + 40} 340 L${x + 40} 300 L${x + 90} 315 L${x + 40} 330`} fill="#2F5D9E" className="story-sway" style={{ transformOrigin: `${x + 40}px 320px` }} />
            </g>
          ))}
          <path d="M760 860 L760 720 Q800 670 840 720 L840 860 Z" fill="#2A3040" />
          <rect x={0} y={860} width={W} height={140} fill="#6E7A5A" />
        </g>
      );
    case 'citadel':
      return (
        <g>
          <Hills y={760} color="#3A0A0E" amp={30} />
          {/* gothic spires */}
          {[
            [560, 220, 70],
            [700, 120, 90],
            [860, 60, 110],
            [1040, 140, 90],
            [1180, 240, 70],
          ].map(([x, top, w]) => (
            <g key={x}>
              <rect x={x} y={top + 120} width={w} height={860 - top - 120} fill="#1A0608" />
              <path d={`M${x - 10} ${top + 122} L${x + w / 2} ${top} L${x + w + 10} ${top + 122} Z`} fill="#1A0608" />
              <rect x={x + w / 2 - 8} y={top + 200} width={16} height={40} fill="#FF7A4A" opacity={0.85} />
            </g>
          ))}
          <rect x={0} y={860} width={W} height={140} fill="#14040A" />
        </g>
      );
    case 'radiance':
      return (
        <g>
          {Array.from({ length: 12 }, (_, i) => (
            <path key={i} d={`M800 1100 L${i * 150 - 100} -50 L${i * 150 - 30} -50 Z`} fill="#FFFFFF" opacity={0.18} className="story-pulse" style={{ animationDelay: `${i * 0.4}s` }} />
          ))}
          <circle cx={800} cy={360} r={180} fill="#FFFBE8" opacity={0.9} />
          {[[200, 760], [700, 820], [1240, 780]].map(([x, y]) => (
            <g key={x} fill="#FFFFFF" opacity={0.85}>
              <ellipse cx={x} cy={y} rx={240} ry={70} />
              <ellipse cx={x + 120} cy={y - 40} rx={150} ry={70} />
              <ellipse cx={x - 120} cy={y - 20} rx={130} ry={60} />
            </g>
          ))}
        </g>
      );
    case 'starfield':
      return (
        <g>
          <path d="M-100 700 C300 500 900 900 1700 300" stroke="#8AA0E0" strokeWidth={180} fill="none" opacity={0.12} />
          <g stroke="#C8D4FF" strokeWidth={2} opacity={0.6} fill="none">
            <path d="M300 220 L420 280 L520 240 L610 330" />
            <path d="M1100 160 L1180 260 L1300 230 L1360 330 L1260 380" />
          </g>
          {[[300, 220], [420, 280], [520, 240], [610, 330], [1100, 160], [1180, 260], [1300, 230], [1360, 330], [1260, 380]].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={6} fill="#FFFFFF" />
          ))}
          <Hills y={880} color="#0A0E24" amp={24} phase={1} />
        </g>
      );
    case 'chaos':
      return (
        <g>
          <g className="story-spin-slow" style={{ transformOrigin: '800px 500px' }}>
            {Array.from({ length: 6 }, (_, i) => (
              <path key={i} d={`M800 500 C${900 + i * 40} ${200 - i * 30} ${1300} ${300 + i * 60} ${1500} ${100 + i * 140}`} stroke="#6A2AA8" strokeWidth={40 - i * 4} fill="none" opacity={0.35} transform={`rotate(${i * 60} 800 500)`} />
            ))}
          </g>
          {/* cracks of light */}
          <path d="M0 820 L260 760 L380 840 L620 740 L760 800 L1020 700 L1160 780 L1600 690" stroke="#C88CFF" strokeWidth={6} fill="none" className="story-pulse" />
          <path d="M0 840 L260 780 L380 860 L620 760 L760 820 L1020 720 L1160 800 L1600 710 L1600 1000 L0 1000 Z" fill="#0C0414" />
          {[[260, 760], [620, 740], [1020, 700]].map(([x, y]) => (
            <path key={x} d={`M${x} ${y} L${x - 30} ${y - 260} L${x + 10} ${y - 200} L${x + 20} ${y - 340} L${x + 40} ${y}`} fill="#14081E" />
          ))}
        </g>
      );
    case 'ninth-gate':
      return (
        <g>
          <circle cx={800} cy={440} r={420} fill="#E4B842" opacity={0.12} />
          {/* the gate */}
          <path d="M480 900 L480 360 Q800 60 1120 360 L1120 900 Z" fill="#2A0808" stroke="#C99A23" strokeWidth={16} />
          <path d="M560 900 L560 400 Q800 160 1040 400 L1040 900 Z" fill="#FFB84A" opacity={0.25} className="story-pulse" />
          {[560, 680, 800, 920, 1040].map((x) => (
            <rect key={x} x={x - 6} y={300} width={12} height={600} fill="#C99A23" opacity={0.7} />
          ))}
          {/* the throne beyond */}
          <path d="M740 900 L740 620 L770 560 L800 600 L830 560 L860 620 L860 900 Z" fill="#14040A" />
          <rect x={0} y={900} width={W} height={100} fill="#1A0404" />
          {[0, 1].map((side) => (
            <path key={side} d={side ? 'M1180 1000 L1250 380 L1320 1000 Z' : 'M280 1000 L350 380 L420 1000 Z'} fill="#2A0808" stroke="#C99A23" strokeWidth={6} />
          ))}
        </g>
      );
    case 'home':
      return (
        <g>
          <circle cx={1200} cy={380} r={140} fill="#FFF4D8" opacity={0.9} />
          <Hills y={700} color="#8AB07A" amp={50} />
          <rect x={0} y={840} width={W} height={160} fill="#5A88B8" />
          <path d="M0 700 L1600 700 L1600 724 L0 724 Z" fill="#7A6A5A" />
          {[120, 420, 720, 1020, 1320].map((x) => (
            <path key={x} d={`M${x} 724 L${x + 60} 724 L${x + 60} 840 L${x} 840 Z M${x + 60} 840 Q${x + 210} 760 ${x + 300} 840`} fill="#7A6A5A" />
          ))}
        </g>
      );
  }
}

/** Fixed pseudo-random particle positions (no Math.random in render). */
function ParticleLayer({ kind, color }: { kind: Particles; color: string }) {
  if (kind === 'none') return null;
  const n = kind === 'stars' ? 70 : kind === 'dust' ? 40 : 28;
  return (
    <div className="story-particles" aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const x = (i * 61) % 100;
        const y = (i * 37 + 11) % 100;
        const size = kind === 'stars' ? 1 + (i % 3) : kind === 'embers' || kind === 'sparks' ? 3 + (i % 3) : 4 + (i % 4);
        return (
          <span
            key={i}
            className={`story-p story-p-${kind}`}
            style={{
              left: `${x}%`,
              top: `${y}%`,
              width: size,
              height: size,
              background: color,
              boxShadow: kind === 'fireflies' || kind === 'sparks' ? `0 0 ${size * 3}px ${color}` : undefined,
              animationDelay: `${(i * 0.73) % 9}s`,
              animationDuration: `${7 + (i % 6)}s`,
            }}
          />
        );
      })}
    </div>
  );
}

/**
 * The scene's still picture alone (no particles), also exported to the iOS
 * asset catalog by scripts/bots/export-story-art.mjs. `width`/`height` give
 * the file a natural size there; the page sizes it with `className`.
 */
export function SceneSvg({ id, className, width, height }: { id: SceneId; className?: string; width?: number; height?: number }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className={className} width={width} height={height} aria-hidden>
      <Sky id={id} sky={SCENES[id].sky} />
      <Body id={id} />
    </svg>
  );
}

export function SceneArt({ id, className }: { id: SceneId; className?: string }) {
  const meta = SCENES[id];
  return (
    <div className={clsx('story-scene-art', className ?? 'relative')} data-scene={id}>
      <SceneSvg id={id} className="absolute inset-0 h-full w-full" />
      <ParticleLayer kind={meta.particles} color={meta.particleColor} />
    </div>
  );
}

/**
 * The scene behind a whole page (fixed, under the app's content), with a
 * crossfade from the previous scene. `scrim` darkens it for readability.
 */
export function StoryBackdrop({ scene, scrim = 0.35 }: { scene: SceneId; scrim?: number }) {
  const [layers, setLayers] = useState<{ id: SceneId; key: number }[]>([{ id: scene, key: 0 }]);
  useEffect(() => {
    setLayers((ls) => (ls[ls.length - 1].id === scene ? ls : [...ls.slice(-1), { id: scene, key: ls[ls.length - 1].key + 1 }]));
  }, [scene]);
  return (
    <div className="story-backdrop" aria-hidden data-testid="story-backdrop" data-scene={scene}>
      {layers.map((l, i) => (
        <SceneArt key={l.key} id={l.id} className={clsx('absolute inset-0', i === layers.length - 1 && layers.length > 1 && 'story-fade-in')} />
      ))}
      <div className="absolute inset-0" style={{ background: `rgba(10, 6, 16, ${scrim})` }} />
    </div>
  );
}
