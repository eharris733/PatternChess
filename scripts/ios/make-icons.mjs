#!/usr/bin/env node
// The iOS icon set (ios/BRAND.md "Icons"), written as SVG image sets that
// Design/PCIcon.swift names one by one.
//   icon-*  : full colour on a 64 grid, drawn like the villain portraits (thick
//             ink outline, flat fills, one lighter facet). Every silhouette is a
//             coloured fill, so the icon still reads on a dark page.
//   glyph-* : one colour on a 24 grid, square ends, tinted by the app. For
//             controls (close, back, step) and settings rows.
// Run: node scripts/ios/make-icons.mjs [--preview sheet.png]
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const out = join(root, 'ios/PatternChess/Resources/Assets.xcassets');

const INK = '#1A1A1A';
const PAPER = '#F4F4F0';
const SHADE = '#D6D3C6';
const GOLD = '#C49B2A';
const GOLD_HI = '#E9BE4A';
const GOLD_LO = '#8B6914';
const RED = '#C42820';
const RED_HI = '#E4574B';
const GREEN = '#2E8B3D';
const GREEN_HI = '#5DB56A';
const BLUE = '#1A6BB8';
const BLUE_HI = '#5BA3E0';
const ICE = '#BFE0F5';
const ORANGE = '#E2702B';

const W = 3.5;
const shape = (tag, fill, w = W) =>
  `<${tag} fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const path = (d, fill, w) => shape(`path d="${d}"`, fill, w);
const rect = (x, y, w, h, fill, sw) => shape(`rect x="${x}" y="${y}" width="${w}" height="${h}"`, fill, sw);
const circle = (cx, cy, r, fill, sw) => shape(`circle cx="${cx}" cy="${cy}" r="${r}"`, fill, sw);
/** A flat facet with no outline (highlights, shading). */
const flat = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const line = (d, color = INK, w = W, cap = 'round') =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="${cap}" stroke-linejoin="round"/>`;
/** A coloured line with an ink outline. */
const oline = (d, color, w = 6, cap = 'round') => line(d, INK, w + W * 2, cap) + line(d, color, w, cap);

/** A pawn standing on (cx, base), `s` = scale (1 = 40 tall). */
const pawn = (cx, base, s, fill, hi) => {
  const p = (x, y) => `${(cx + x * s).toFixed(2)} ${(base - y * s).toFixed(2)}`;
  return (
    path(`M${p(-8, 6)}C${p(-7, 14)} ${p(-4, 16)} ${p(-4, 23)}H${(cx + 4 * s).toFixed(2)}C${p(4, 16)} ${p(7, 14)} ${p(8, 6)}Z`, fill) +
    circle(cx, base - 30 * s, 8.5 * s, fill) +
    `<circle cx="${cx - 2.5 * s}" cy="${base - 32.5 * s}" r="${2.4 * s}" fill="${hi}"/>` +
    path(`M${p(-12, 0)}V${(base - 7 * s).toFixed(2)}H${(cx + 12 * s).toFixed(2)}V${base.toFixed(2)}Z`, fill)
  );
};

const ICONS = {
  // Tabs and activities
  today:
    rect(9, 13, 46, 42, PAPER) + path('M9 13H55V27H9Z', RED) + flat('M11 15H53V18.5H11Z', RED_HI) +
    oline('M21 8V17', PAPER, 3) + oline('M43 8V17', PAPER, 3) + oline('M22 41L29.5 48L43 35', GREEN, 4.5),
  train:
    circle(29, 35, 23, RED) + circle(29, 35, 15.5, PAPER) + circle(29, 35, 8, RED) +
    oline('M29 35L49 15', GOLD_HI, 4) + path('M45 19L45 10L53 3L54.5 9.5L61 11L54 19Z', GOLD) + line('M45 19L54.5 9.5', INK, 2.5),
  play:
    path('M23 31L6 57H58L41 31Z', RED) + flat('M22.5 35.5L11 54H17L25 37Z', RED_HI) +
    pawn(32, 58, 1.22, PAPER, '#FFFFFF') +
    path('M20 17.5C26 14.5 38 14.5 44 17.5V23C38 26 35 22 32 22C29 22 26 26 20 23Z', INK, 1.5) +
    `<circle cx="27" cy="19.6" r="2.3" fill="#fff"/><circle cx="37" cy="19.6" r="2.3" fill="#fff"/>`,
  insights:
    rect(7, 35, 14, 21, BLUE) + flat('M9 37H12.5V54H9Z', BLUE_HI) + rect(25, 22, 14, 34, GOLD) +
    flat('M27 24H30.5V54H27Z', GOLD_HI) + rect(43, 8, 14, 48, GREEN) + flat('M45 10H48.5V54H45Z', GREEN_HI),
  games:
    path('M20 10L54 5L59 43L25 48Z', GOLD) + rect(8, 14, 36, 43, PAPER) +
    `<path d="M14 20H22V28H14ZM22 28H30V36H22Z" fill="${GOLD_LO}"/><path d="M22 20H30V28H22ZM14 28H22V36H14Z" fill="${GOLD_HI}"/>` +
    `<rect x="14" y="20" width="16" height="16" fill="none" stroke="${INK}" stroke-width="2.2"/>` +
    line('M35 23H38M35 31H38M14 43H38M14 50H30', INK, 3),
  openings:
    path('M5 14H59V54H5Z', BLUE) +
    path('M32 17C26 12 18 10.5 9 11.5V47.5C18 46.5 26 48 32 53C38 48 46 46.5 55 47.5V11.5C46 10.5 38 12 32 17Z', PAPER) +
    line('M32 17V52') + pawn(20.5, 42, 0.58, GOLD, GOLD_HI) + line('M39 22C42 20.8 45 20.3 48.5 20.2M39 30C42 28.8 45 28.3 48.5 28.2M39 38C42 36.8 45 36.3 48.5 36.2', INK, 3),
  endgames:
    pawn(47, 57, 0.82, PAPER, '#FFFFFF') + oline('M23 5V17M18 10H28', GOLD_HI, 3) +
    path('M14 45C6 33 8 21 15 20C19.5 19.5 22 22 23 25C24 22 26.5 19.5 31 20C38 21 40 33 32 45Z', GOLD) +
    flat('M14.5 38C11 31 11.5 24.5 15.5 23.5C13.8 28 14.6 33 17 38Z', GOLD_HI) + path('M9 57V46H37V57Z', GOLD),
  ahead:
    path('M6 12L32 32L6 52Z', GREEN) + flat('M8.5 17L21 27H8.5Z', GREEN_HI) + path('M31 12L58 32L31 52Z', GREEN) + flat('M33.5 17L47 27H33.5Z', GREEN_HI),
  review:
    oline('M41 41L54 54', GOLD, 7) + circle(26, 26, 19, ICE) + line('M14 25C14.5 19 19 14.5 25 14', '#FFFFFF', 3.5) +
    line('M21 23C21 16.5 32 16.5 32 23C32 27.5 26.5 27 26.5 31', INK, 4) + `<circle cx="26.5" cy="37" r="2.6" fill="${INK}"/>`,
  leaderboard:
    line('M16 14H7C7 25 12 30 19 30M48 14H57C57 25 52 30 45 30', INK, 10) + line('M16 14H7C7 25 12 30 19 30M48 14H57C57 25 52 30 45 30', GOLD_LO, 3.4) +
    path('M27 38H37L38.5 50H25.5Z', GOLD) + path('M15 7H49C49 26 45 38 32 39C19 38 15 26 15 7Z', GOLD) +
    flat('M19 9.5H24C24 22 25.5 30 28.5 35C21.5 31.5 19.2 22 19 9.5Z', GOLD_HI) + rect(18, 48, 28, 9, BLUE),
  blunder:
    circle(32, 32, 25, RED) + line('M13.5 27C15.5 19 22 13 30 12.3', RED_HI, 3.5) +
    line('M17 25.5C17 18.5 28.5 18.5 28.5 25.5C28.5 31 22.7 30.5 22.7 36', '#FFFFFF', 5) + line('M35 25.5C35 18.5 46.5 18.5 46.5 25.5C46.5 31 40.7 30.5 40.7 36', '#FFFFFF', 5) +
    '<circle cx="22.7" cy="44" r="3.3" fill="#fff"/><circle cx="40.7" cy="44" r="3.3" fill="#fff"/>',
  // Streak, rewards
  streak:
    path('M33 4C36 14 51 22 51 39C51 51 42.5 59 32 59C21.5 59 13 51 13 39.5C13 32 17 27 20 22.5C21.5 26.5 23.5 28.5 26 29C25 20 27 11 33 4Z', ORANGE) +
    path('M33 31C35 37 42 40 42 47.5C42 53 37.5 56.5 32 56.5C26.5 56.5 22.5 53 22.5 48C22.5 44 24.5 42 26 39.5C27 41.5 28.3 42.3 29.7 42.3C29.5 38 31 34 33 31Z', GOLD_HI, 2.5),
  'streak-off':
    path('M33 4C36 14 51 22 51 39C51 51 42.5 59 32 59C21.5 59 13 51 13 39.5C13 32 17 27 20 22.5C21.5 26.5 23.5 28.5 26 29C25 20 27 11 33 4Z', '#B5B2A6') +
    path('M33 31C35 37 42 40 42 47.5C42 53 37.5 56.5 32 56.5C26.5 56.5 22.5 53 22.5 48C22.5 44 24.5 42 26 39.5C27 41.5 28.3 42.3 29.7 42.3C29.5 38 31 34 33 31Z', '#E2E0D6', 2.5),
  freeze: oline('M32 7V57M10.3 19.5L53.7 44.5M53.7 19.5L10.3 44.5M25 10L32 17L39 10M25 54L32 47L39 54M10 28L19.5 25.5L17 16M54 36L44.5 38.5L47 48M54 28L44.5 25.5L47 16M10 36L19.5 38.5L17 48', BLUE_HI, 3.2),
  supporter:
    path('M32 56C14 43 6 34 6 22.5C6 14 12 8.5 19 8.5C25 8.5 29.5 12 32 17C34.5 12 39 8.5 45 8.5C52 8.5 58 14 58 22.5C58 34 50 43 32 56Z', RED) +
    line('M12.5 23C12.5 18 15.5 15 19.5 14.6', RED_HI, 4),
  // Achievements and flair (Account → Achievements, flair badges).
  achievement:
    path('M32 4L40.6 22L60 24.6L45.8 38.2L49.3 57.5L32 48.2L14.7 57.5L18.2 38.2L4 24.6L23.4 22Z', GOLD) +
    flat('M32 11L26.2 24.5L12.5 26.5L22.4 36L31.2 27.5Z', GOLD_HI),
  calendar:
    rect(9, 13, 46, 42, PAPER) + path('M9 13H55V27H9Z', BLUE) + flat('M11 15H53V18.5H11Z', BLUE_HI) +
    oline('M21 8V17', PAPER, 3) + oline('M43 8V17', PAPER, 3) +
    rect(16, 32, 8, 7, GOLD, 2.5) + rect(28, 32, 8, 7, GOLD, 2.5) + rect(40, 32, 8, 7, SHADE, 2.5) +
    rect(16, 43, 8, 7, GOLD, 2.5) + rect(28, 43, 8, 7, SHADE, 2.5) + rect(40, 43, 8, 7, SHADE, 2.5),
  clock:
    circle(32, 33, 25, BLUE) + line('M13.5 28C15.5 20 22 14 30 13.3', BLUE_HI, 3.5) + circle(32, 33, 18, PAPER) +
    line('M32 18.5V21.5M32 44.5V47.5M17.5 33H20.5M43.5 33H46.5', INK, 3) + line('M32 33V23.5M32 33L39.5 38', INK, 4) +
    '<circle cx="32" cy="33" r="2.6" fill="#1A1A1A"/>',
  portal:
    path('M12 58V31C12 18 21 8 32 8C43 8 52 18 52 31V58Z', '#5B3A8F') + path('M19 58V32C19 23 25 16 32 16C39 16 45 23 45 32V58Z', '#9C7BD6', 3) +
    line('M32 44C27 44 25.5 40 27.5 37C29.5 34 34.5 34.5 35.5 38C36.5 42 32 46 27 45', PAPER, 3) +
    flat('M15 31C15 21 21.5 13 29.5 11.5C22 15 18.5 22 18.5 31Z', '#7C5BB8') + rect(7, 55, 50, 4, GOLD_LO, 3),
  medal:
    path('M16 4H29L36 24H24Z', BLUE) + path('M48 4H35L28 24H40Z', BLUE_HI) + circle(32, 40, 18, GOLD) + circle(32, 40, 11, GOLD_HI, 2.5) +
    path('M32 32.5L34.4 37.4L39.8 38.1L35.9 41.9L36.9 47.2L32 44.6L27.1 47.2L28.1 41.9L24.2 38.1L29.6 37.4Z', PAPER, 2),
  // Feedback
  hint:
    path('M20 39C14 34.5 11.5 29.5 11.5 24C11.5 13 20.5 5 32 5C43.5 5 52.5 13 52.5 24C52.5 29.5 50 34.5 44 39V45H20Z', GOLD_HI) +
    line('M18.5 24C18.5 17 23.5 12 30 11.6', '#FFFFFF', 3.5) + line('M26 28L32 34L38 28M32 34V44', INK, 3) + rect(20, 45, 24, 7, SHADE) + path('M25 52H39L36.5 59H27.5Z', INK, 2),
  correct: circle(32, 32, 25, GREEN) + line('M13.5 27C15.5 19 22 13 30 12.3', GREEN_HI, 3.5) + line('M20.5 33L28.5 41L44 24', '#FFFFFF', 7),
  wrong: circle(32, 32, 25, RED) + line('M13.5 27C15.5 19 22 13 30 12.3', RED_HI, 3.5) + line('M23 23L41 41M41 23L23 41', '#FFFFFF', 7),
  clean:
    path('M32 5L54 12V30C54 45 45 54 32 59C19 54 10 45 10 30V12Z', GREEN) + flat('M32 8.5L13 14.5V30C13 42 20 50.5 32 55.5Z', GREEN_HI) + line('M21.5 31.5L29.5 39.5L43.5 24', '#FFFFFF', 6.5),
  offline:
    path('M17 47C9 47 4 41.5 4 35C4 28.5 9 23.5 15.5 23.2C17 14.5 24 9 32.5 9C42 9 48.5 15.5 49.5 24C55.5 24.5 60 29.5 60 35.5C60 42 55 47 48 47Z', PAPER) +
    line('M11 34C11 31 13 29 16.5 28.7', '#FFFFFF', 3) + circle(45, 45, 14, RED) + line('M45 37.5V46', '#FFFFFF', 5) + '<circle cx="45" cy="52.3" r="2.8" fill="#fff"/>',
  // Game facts
  lesson: rect(5, 11, 54, 37, BLUE) + flat('M7.5 13.5H56.5V17H7.5Z', BLUE_HI) + path('M26 20L43 29.5L26 39Z', PAPER) + oline('M20 56H44', GOLD, 3),
  rapid:
    rect(27, 3, 10, 9, GOLD) + oline('M49 16L53 12', GOLD, 3) + circle(32, 36, 22, GREEN) + circle(32, 36, 14.5, PAPER) + line('M32 36V26.5M32 36L38 40', INK, 4),
  blitz: path('M37 3L10 36H28L23 61L54 25H35Z', GOLD_HI) + flat('M34 10L16.5 32.5H23.5L36 17Z', '#FFF0B8'),
  bullet:
    path('M9 55L15 37L27 49Z', ORANGE) + path('M16 30L6 35L14 41ZM34 48L29 58L23 50Z', BLUE) + path('M58 6C40 6 25 16 14 37L27 50C48 39 58 24 58 6Z', PAPER) +
    path('M58 6C51 6 45 7.5 39.5 10L54 24.5C56.5 19 58 13 58 6Z', RED) + circle(36, 28, 5.5, BLUE_HI, 3),
  middlegame:
    oline('M11 8L45 42', PAPER, 5, 'butt') + oline('M53 8L19 42', SHADE, 5, 'butt') + oline('M36 50L52 34M28 50L12 34', GOLD, 4.5) + oline('M46 46L54 54M18 46L10 54', RED, 5),
  mate:
    path('M8 50L4 18L19 30L32 8L45 30L60 18L56 50Z', GOLD) + flat('M11 46L8.5 25L18.5 33.5Z', GOLD_HI) + rect(8, 46, 48, 11, GOLD_LO) +
    circle(32, 8.5, 4.5, RED, 3) + circle(5.5, 17, 3.8, RED, 3) + circle(58.5, 17, 3.8, RED, 3) + circle(32, 40, 4, RED, 2.5),
  lock: line('M20 30V20C20 5.5 44 5.5 44 20V30', INK, 12) + line('M20 30V20C20 5.5 44 5.5 44 20V30', SHADE, 5) + rect(11, 28, 42, 30, GOLD) + flat('M13.5 30.5H50.5V35H13.5Z', GOLD_HI) + circle(32, 42, 3.6, INK, 1) + line('M32 42V50', INK, 4.5),
  mail: rect(5, 13, 54, 38, PAPER) + path('M5 13H59L32 36Z', GOLD) + line('M5 51L25 31M59 51L39 31', INK, 3),
  theme: rect(7, 7, 50, 50, GOLD_HI) + `<path d="M8.7 8.7H32V32H8.7ZM32 32H55.3V55.3H32Z" fill="${GOLD_LO}"/><path d="M32 8.7H55.3V32H32Z" fill="${PAPER}"/>` + line('M32 8V56M8 32H56', INK, 2.5),
  pieces: path('M14 8H22V14H28V8H36V14H42V8H50V22L44 28V44H20V28L14 22Z', PAPER) + flat('M23 29H28V41.5H23Z', '#FFFFFF') + line('M20 28H44', INK, 3) + path('M11 57V47L17 43H47L53 47V57Z', SHADE),
  account: rect(7, 7, 50, 50, GOLD) + `<clipPath id="c"><rect x="8.7" y="8.7" width="46.6" height="46.6"/></clipPath><g clip-path="url(#c)">${path('M12 62C12 46 20 40 32 40C44 40 52 46 52 62Z', BLUE)}${circle(32, 27, 11, PAPER)}</g>`,
};

// 24 grid, 2.75 stroke, butt ends and mitred corners: the square look.
const g = (d, extra = '') => `<path d="${d}" fill="none" stroke="#000" stroke-width="2.75" stroke-linecap="butt" stroke-linejoin="miter"/>${extra}`;
const f = (d) => `<path d="${d}" fill="#000"/>`;
const GLYPHS = {
  close: g('M5 5L19 19M19 5L5 19'),
  back: g('M15.5 4L7.5 12L15.5 20'),
  forward: g('M8.5 4L16.5 12L8.5 20'),
  up: g('M4 15.5L12 7.5L20 15.5'),
  down: g('M4 8.5L12 16.5L20 8.5'),
  arrow: g('M3 12H19M12.5 5L19.5 12L12.5 19'),
  check: g('M4 12.5L9.5 18L20 6.5'),
  plus: g('M12 4V20M4 12H20'),
  first: g('M19 5L11 12L19 19M6 4.5V19.5'),
  last: g('M5 5L13 12L5 19M18 4.5V19.5'),
  lock: g('M7.5 11V8C7.5 2.5 16.5 2.5 16.5 8V11') + f('M4.5 10.5H19.5V21H4.5Z'),
  undo: g('M8.5 3.5L4 8L8.5 12.5M4.5 8H14.5C22 8 22 19 14.5 19H8'),
  flag: g('M6 3V21.5') + f('M7 4H19.5L16 8.5L19.5 13H7Z'),
  retry: g('M19 12A7.2 7.2 0 1 1 16.6 6.6') + f('M20.5 2.5V10H13Z'),
  trash: g('M3.5 6.5H20.5M9 6V3.5H15V6M6 6.5L7 20.5H17L18 6.5M10.2 10V17M13.8 10V17'),
  bulb: g('M8.5 16V14.5C4 11 5.5 3.5 12 3.5C18.5 3.5 20 11 15.5 14.5V16ZM8.5 20.5H15.5'),
  mail: g('M3 5.5H21V18.5H3ZM3 6L12 13.5L21 6'),
  globe: g('M12 3.2A8.8 8.8 0 1 0 12 20.8A8.8 8.8 0 1 0 12 3.2ZM3 12H21M12 3C7 8 7 16 12 21C17 16 17 8 12 3'),
  shield: g('M12 3L20 5.5V11.5C20 16.5 17 19.5 12 21.5C7 19.5 4 16.5 4 11.5V5.5Z'),
  doc: g('M5 3H14.5L19 7.5V21H5ZM8.5 11.5H15.5M8.5 16H15.5'),
  code: g('M8 6L2.8 12L8 18M16 6L21.2 12L16 18'),
  sound: f('M3 8.5H7.5L13 4V20L7.5 15.5H3Z') + g('M16 8.5C18 10.5 18 13.5 16 15.5M18.7 5.5C22.4 9 22.4 15 18.7 18.5'),
  moon: f('M14 3A9 9 0 1 0 21 15.5A8 8 0 0 1 14 3Z'),
  user: g('M12 3.5A4 4 0 1 0 12 11.5A4 4 0 1 0 12 3.5ZM4 21C4 12.8 20 12.8 20 21Z'),
  eye: g('M2.5 12C7 4.5 17 4.5 21.5 12C17 19.5 7 19.5 2.5 12Z') + '<circle cx="12" cy="12" r="3" fill="#000"/>',
  mistake: g('M8 5.5C8 2.2 14.5 2.2 14.5 6.5C14.5 10 11 9.6 11 13.5', '') + f('M9.5 16.5H12.5V19.5H9.5ZM17.5 3H20.5L20 13.5H18ZM17.5 16.5H20.5V19.5H17.5Z'),
  signout: g('M11 3.5H4V20.5H11M9 12H20M15 6.5L20.5 12L15 17.5'),
  play: f('M6 3.5L20 12L6 20.5Z'),
  share: g('M8.5 9H5V21H19V9H15.5M12 15.5V3M7.5 7.5L12 3L16.5 7.5'),
};

// Google's mark in its own colours (their sign-in button guidelines).
const GOOGLE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

const svg = (size, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>\n`;
const all = [
  ...Object.entries(ICONS).map(([n, b]) => [`icon-${n}`, svg(64, b), false]),
  ...Object.entries(GLYPHS).map(([n, b]) => [`glyph-${n}`, svg(24, b), true]),
  ['logo-google', GOOGLE + '\n', false],
];

for (const dir of readdirSync(out)) if (/^(icon|glyph)-.*\.imageset$/.test(dir)) rmSync(join(out, dir), { recursive: true });
for (const [name, body, template] of all) {
  const dir = join(out, `${name}.imageset`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.svg`), body);
  writeFileSync(
    join(dir, 'Contents.json'),
    JSON.stringify(
      {
        images: [{ filename: `${name}.svg`, idiom: 'universal' }],
        info: { author: 'xcode', version: 1 },
        properties: { 'preserves-vector-representation': true, 'template-rendering-intent': template ? 'template' : 'original' },
      },
      null,
      2,
    ) + '\n',
  );
}
console.log(`wrote ${all.length} image sets`);

const at = process.argv.indexOf('--preview');
if (at > 0) {
  const sharp = (await import('sharp')).default;
  const cell = 120;
  const cols = 10;
  const rows = Math.ceil(all.length / cols);
  const items = [];
  for (const [bgI] of [0, 1].entries()) {
    for (const [i, [, body, template]] of all.entries()) {
      const tinted = template && bgI ? body.replaceAll('#000', PAPER) : body;
      const size = template ? 48 : 84;
      items.push({
        input: await sharp(Buffer.from(tinted), { density: 400 }).resize(size, size).png().toBuffer(),
        left: (i % cols) * cell + (cell - size) / 2,
        top: Math.round((Math.floor(i / cols) + bgI * rows) * cell + (cell - size) / 2),
      });
    }
  }
  const dark = await sharp({ create: { width: cols * cell, height: rows * cell, channels: 3, background: '#262624' } }).png().toBuffer();
  await sharp({ create: { width: cols * cell, height: rows * 2 * cell, channels: 3, background: PAPER } })
    .composite([{ input: dark, left: 0, top: rows * cell }, ...items])
    .png()
    .toFile(process.argv[at + 1]);
}
