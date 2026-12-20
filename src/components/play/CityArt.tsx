import type { ReactNode } from 'react';
import './play.css';

/**
 * Checkham City, drawn: one night sky, skyline and landmark per villain (in
 * roster order), the clue each leaves behind, the bishop signal and the rain.
 * Ink outlines and halftone to match BotPortrait. Original art.
 */
const INK = '#14141A';
const L = { stroke: INK, strokeWidth: 5, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
const SKIES: [string, string][] = [
  ['#16264A', '#3E6A94'], ['#0F2B2A', '#2F7A4E'], ['#1E1640', '#5F438C'], ['#1B2A2E', '#587D52'],
  ['#15161C', '#565B68'], ['#1D1238', '#6B2D5C'], ['#0E0E16', '#3C3550'], ['#2A0A16', '#A3242B'],
];
/** A row of buildings. Lit windows turn gold once the district is safe. */
export function Skyline({ i, lit }: { i: number; lit: boolean }) {
  const [a, b] = SKIES[i];
  const far: ReactNode[] = [], near: ReactNode[] = [];
  for (let x = -20, n = 0; x < 1240; n++) {
    const w = 60 + ((n * 37 + i * 23) % 60), h = 90 + ((n * 53 + i * 41) % 150);
    far.push(<rect key={x} x={x} y={300 - h} width={w} height={h + 160} fill={INK} opacity={0.35} />);
    x += w + 4;
  }
  for (let x = -40, n = 0; x < 1240; n++) {
    const w = 90 + ((n * 47 + i * 31) % 70), h = 70 + ((n * 61 + i * 29) % 130), y = 360 - h;
    near.push(<rect key={x} x={x} y={y} width={w} height={h + 80} fill={INK} opacity={0.78} />);
    for (let wy = y + 14; wy < 350; wy += 24) for (let wx = x + 12; wx < x + w - 14; wx += 22) {
      const k = (wx * 7 + wy * 13 + n * 5) % 11;
      if (lit ? k < 7 : k < 2) near.push(<rect key={`${wx}-${wy}`} x={wx} y={wy} width={9} height={12} fill={lit ? '#FFD36A' : '#8FA3C8'} opacity={lit ? 0.95 : 0.35} />);
    }
    x += w + 6;
  }
  return (
    <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs><linearGradient id={`c${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
        <pattern id={`d${i}`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="3" cy="3" r="1.5" fill={INK} opacity=".28" /></pattern></defs>
      <rect width="1200" height="400" fill={`url(#c${i})`} /><rect width="1200" height="400" fill={`url(#d${i})`} />
      {far}{near}<rect y="352" width="1200" height="50" fill={INK} />
    </svg>
  );
}
const G = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 360 320" className="h-full w-full overflow-visible" aria-hidden>{children}</svg>;
const pawn = (x: number, y: number, s: number, f: string) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}><circle cx="0" cy="-34" r="13" fill={f} {...L} /><path d="M-9 -22 L9 -22 L14 8 L-14 8 Z" fill={f} {...L} /><rect x="-20" y="8" width="40" height="11" fill={f} {...L} /></g>
);
export function Landmark({ i }: { i: number }) {
  switch (i) {
    case 0: return <G>
      <path d="M60 130 Q170 -10 290 130 Q262 112 232 130 Q204 112 175 130 Q146 112 118 130 Q88 112 60 130 Z" fill="#2B4C7E" {...L} /><path d="M175 62 V250" {...L} strokeWidth={8} />
      <path d="M118 130 Q130 70 175 58 Q220 70 232 130" fill="none" {...L} strokeWidth={4} />
      {[[70, 218], [214, 218], [248, 172]].map(([x, y]) => <g key={x}><rect x={x} y={y} width="76" height="54" fill="#B98A4E" {...L} /><path d={`M${x} ${y + 14} h76 M${x} ${y + 40} h76`} {...L} strokeWidth={3} /></g>)}
      {pawn(108, 200, .95, '#F4F4F0')}{pawn(286, 154, .95, '#F4F4F0')}{pawn(176, 254, 1, '#C49B2A')}
      <rect x="20" y="272" width="330" height="18" fill="#6B4A2A" {...L} /><path d="M50 290 V320 M140 290 V320 M230 290 V320 M320 290 V320" {...L} strokeWidth={12} /></G>;
    case 1: return <G>
      <path d="M50 290 V170 Q180 20 310 170 V290 Z" fill="#8FE3A0" opacity=".55" /><path d="M50 290 V170 Q180 20 310 170 V290 Z M50 170 H310 M115 290 V116 M180 290 V95 M245 290 V116 M50 230 H310" fill="none" {...L} />
      {pawn(180, 262, 1.5, '#F4F4F0')}<path d="M130 290 Q110 230 150 214 Q196 206 204 236 Q210 262 176 258 M230 290 Q262 250 236 196 Q222 168 250 150" fill="none" stroke="#1F5A2A" strokeWidth="9" strokeLinecap="round" />
      {[[138, 236], [168, 210], [204, 226], [248, 262], [246, 214], [232, 178]].map(([x, y]) => <path key={x + y} d={`M${x} ${y} l14 -12 l-2 18 Z`} fill="#C42820" {...L} strokeWidth={3} />)}
      <circle cx="252" cy="146" r="13" fill="#E05A7A" {...L} /><rect x="36" y="284" width="290" height="16" fill="#3B5A3A" {...L} /></G>;
    case 2: return <G>
      <path d="M180 0 L108 290 H252 Z" fill="#FFF3B0" opacity=".28" /><path d="M30 120 L180 50 L330 120 Z" fill="#D8D2C4" {...L} /><rect x="42" y="120" width="276" height="22" fill="#C6BFAF" {...L} />
      {[58, 104, 232, 278].map((x) => <g key={x}><rect x={x} y="142" width="24" height="128" fill="#E9E4D8" {...L} /><path d={`M${x + 8} 150 V262 M${x + 16} 150 V262`} {...L} strokeWidth={2} /></g>)}
      <rect x="146" y="196" width="68" height="74" fill="#BFE6F2" opacity=".65" {...L} /><path d="M162 224 L172 212 H188 L198 224 L180 250 Z" fill="#8FE0FF" {...L} strokeWidth={4} />
      <rect x="28" y="270" width="304" height="18" fill="#C6BFAF" {...L} /><path d="M120 78 q10 -18 20 0 q18 0 16 14 q22 -10 40 2" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" /></G>;
    case 3: return <G>
      <path d="M104 300 L118 110 H242 L256 300 Z" fill="#7A8F78" {...L} /><path d="M96 110 V50 H126 V72 H162 V50 H198 V72 H234 V50 H264 V110 Z" fill="#8FA58C" {...L} />
      <circle cx="180" cy="166" r="44" fill="#FFF6DC" {...L} /><path d="M180 166 V134 M180 166 L204 178" {...L} strokeWidth={6} />{[0, 90, 180, 270].map((r) => <rect key={r} x="177" y="126" width="6" height="10" fill={INK} transform={`rotate(${r} 180 166)`} />)}
      <path d="M156 300 V262 Q180 232 204 262 V300 Z" fill={INK} /><path d="M110 222 H250" {...L} strokeWidth={4} />
      {[[40, 210, 0.8], [318, 190, .8]].map(([x, y, s]) => <text key={x} x={x} y={y} fontSize="92" fontWeight="700" textAnchor="middle" fill="#9BE08A" stroke={INK} strokeWidth="5" paintOrder="stroke">?</text>)}</G>;
    case 4: {
      const n = (f: string, e: string) => <g><path d="M30 250 Q20 170 70 120 L64 78 L98 98 Q150 112 156 178 Q148 200 124 192 Q108 180 96 188 Q92 220 124 250 Z" fill={f} {...L} /><circle cx="106" cy="140" r="7" fill={e} /></g>;
      return <G><path d="M180 0 L180 320 H360 V0 Z" fill="#F4F4F0" opacity=".14" /><g transform="translate(336 20) scale(-1 1)">{n('#F4F4F0', INK)}</g><g transform="translate(24 20)">{n('#2A2A30', '#F4F4F0')}</g>
        <circle cx="180" cy="62" r="34" fill="#C49B2A" {...L} /><path d="M180 28 A34 34 0 0 1 180 96 Z" fill="#8B6914" {...L} /><rect x="34" y="270" width="292" height="18" fill="#6E727E" {...L} /></G>; }
    case 5: return <G>
      {[['M70 300 Q30 200 76 150 Q116 108 92 66', 92, 56], ['M150 300 Q190 220 146 170 Q120 120 160 84', 162, 74], ['M236 300 Q196 230 240 180 Q276 132 246 92', 244, 82], ['M306 300 Q350 240 316 190 Q292 150 320 122', 322, 112]].map(([d, x, y]) => <g key={String(x)}><path d={String(d)} fill="none" stroke={INK} strokeWidth="38" strokeLinecap="round" /><path d={String(d)} fill="none" stroke="#B0568F" strokeWidth="28" strokeLinecap="round" /><path d={`M${Number(x) - 26} ${y} L${Number(x) - 30} ${Number(y) - 34} L${Number(x) - 12} ${Number(y) - 18} L${x} ${Number(y) - 42} L${Number(x) + 12} ${Number(y) - 18} L${Number(x) + 30} ${Number(y) - 34} L${Number(x) + 26} ${y} Z`} fill="#F2C94C" {...L} /></g>)}
      <path d="M0 282 q22 -20 45 0 t45 0 t45 0 t45 0 t45 0 t45 0 t45 0 t45 0 V330 H0 Z" fill="#2B4C7E" {...L} /></G>;
    case 6: return <G>
      <path d="M104 320 V84 H256 V320 Z" fill="#23232C" {...L} /><path d="M92 84 H268 V28 H92 Z" fill="#F2C94C" {...L} /><path d="M136 28 V84 M224 28 V84" {...L} strokeWidth={4} />
      <path d="M158 84 Q154 60 176 50 L174 38 L186 44 Q204 50 204 70 Q198 74 190 70 Q186 78 198 84 Z" fill={INK} /><path d="M180 28 V-6" {...L} /><circle cx="180" cy="-8" r="6" fill="#C42820" {...L} strokeWidth={3} />
      {Array.from({ length: 24 }, (_, k) => <rect key={k} x={120 + (k % 4) * 34} y={102 + Math.floor(k / 4) * 34} width="20" height="20" fill={k % 5 === 0 ? '#F2C94C' : '#3C3C4A'} />)}</G>;
    default: return <G>
      {[[26, 108, 94, 70], [240, 100, 96, 72], [14, 196, 88, 66], [256, 192, 90, 68]].map(([x, y, w, h]) => <g key={x}><rect x={x} y={y} width={w} height={h} fill="#E9F0F4" {...L} /><path d={`M${x + 18} ${y + 36} Q${x + w / 2} ${y + h} ${x + w - 18} ${y + 36}`} fill="#C42820" {...L} strokeWidth={4} /><path d={`M${x + 24} ${y + 24} l12 -8 M${x + w - 24} ${y + 24} l-12 -8`} {...L} /></g>)}
      <path d="M116 300 V110 Q180 60 244 110 V300 Z" fill="#7A1E26" {...L} /><path d="M140 300 V206 H220 V300 Z" fill="#A3242B" {...L} /><path d="M124 70 L112 8 L148 38 L180 -8 L212 38 L248 8 L236 70 Z" fill="#F2C94C" {...L} />{[112, 180, 248].map((x, k) => <circle key={x} cx={x} cy={k === 1 ? -8 : 8} r="9" fill={k === 1 ? '#2B8C4E' : '#C42820'} {...L} strokeWidth={4} />)}
      <rect x="96" y="290" width="168" height="18" fill="#C49B2A" {...L} /></G>;
  }
}
/** The clue a beaten villain leaves behind (names in src/bots/worlds.ts). */
export function Clue({ i }: { i: number }) {
  const art = [
    <><rect x="14" y="8" width="32" height="46" fill="#E9E4D8" {...L} strokeWidth={3} /><path d="M30 44 V26 M30 32 q-12 -2 -10 -12 q12 0 10 12 M30 28 q12 -2 10 -12 q-12 0 -10 12" fill="#2F7A3A" {...L} strokeWidth={2.5} /></>,
    <path d="M10 26 L20 12 H40 L50 26 L30 52 Z M10 26 H50 M22 26 L30 52 L38 26" fill="#8FE0FF" {...L} strokeWidth={3} />,
    <><rect x="8" y="8" width="44" height="44" fill="#BFE6F2" {...L} strokeWidth={3} /><path d="M22 24 q2 -9 10 -8 q9 2 6 10 q-2 4 -8 7 M30 41 v1" fill="none" {...L} strokeWidth={4} /></>,
    <><ellipse cx="30" cy="30" rx="14" ry="22" fill="#F2C94C" {...L} strokeWidth={3} /><path d="M30 8 V52" {...L} strokeWidth={3} /><path d="M6 24 q-4 8 2 14 M54 24 q4 8 -2 14" fill="none" stroke="#C49B2A" strokeWidth="3" strokeLinecap="round" /></>,
    <><path d="M26 8 A22 22 0 0 0 26 52 L22 40 L28 30 L22 20 Z" fill="#F4F4F0" {...L} strokeWidth={3} /><path d="M36 8 A22 22 0 0 1 36 52 L32 40 L38 30 L32 20 Z" fill="#3A3A44" {...L} strokeWidth={3} /></>,
    <><rect x="6" y="16" width="48" height="30" fill="#F4F4F0" {...L} strokeWidth={3} /><path d="M14 26 H34 M14 36 H28" {...L} strokeWidth={3} /><rect x="40" y="24" width="8" height="14" fill={INK} /></>,
    <><circle cx="30" cy="32" r="18" fill="#F2C94C" {...L} strokeWidth={3} /><path d="M12 32 H48 M30 36 V48" {...L} strokeWidth={3} /><circle cx="30" cy="10" r="5" fill="#C42820" {...L} strokeWidth={3} /></>,
    <path d="M10 48 L6 16 L20 30 L30 10 L40 30 L54 16 L50 48 Z" fill="#F2C94C" {...L} strokeWidth={3} />,
  ][i];
  return <svg viewBox="0 0 60 60" className="h-full w-full" aria-hidden>{art}</svg>;
}
export function Signal({ box = '0 0 1200 400', className = '' }: { box?: string; className?: string }) {
  return <svg viewBox={box} preserveAspectRatio="xMidYMid slice" className={'absolute inset-0 h-full w-full ' + className} aria-hidden>
    <g className="city-beam"><path d="M760 420 L840 130 L1010 130 Z" fill="#FFF3B0" opacity=".2" /><ellipse cx="925" cy="112" rx="104" ry="72" fill="#FFF3B0" opacity=".92" />
      <path d="M925 62 q26 26 26 52 q0 16 -12 26 h-28 q-12 -10 -12 -26 q0 -26 26 -52 Z M899 148 h52 v11 h-52 Z M938 84 l-16 24" fill={INK} stroke={INK} strokeWidth="3" /><path d="M940 82 l-17 26" stroke="#FFF3B0" strokeWidth="6" /></g></svg>;
}

export const Rain = () => <span className="city-rain absolute inset-0" aria-hidden />;
