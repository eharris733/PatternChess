"""The Lord of the Board piece sets (public/pieces/<set>), drawn for PatternChess.

Five original sets, rewards in the story pathway (src/lib/rewards.ts):
  rough-wooden  hand-carved, wobbly, wood grain           (Radomir)
  chivalric     steel and crimson, helms, plumes, shields  (Aeryn)
  dallenhorn    gothic bone and iron, spires, red gems     (Lord Brun)
  ascendant     marble and night blue, gold halos, wings   (Imogen)
  chaos         bone and obsidian, horns, glowing veins    (Lady Imatra)

Original geometry on a 100x100 viewBox, no traced or copied artwork
(public/pieces/LICENSES.md). Same layering as gen-sticker-pieces.py: the
silhouette fill, a texture or shaded side clipped to it, the outline, then
details. Placeholders in detail markup: {det} outline-coloured detail,
{acc} the set's accent, {lit} the light detail colour.

Regenerate:  python3 scripts/gen-story-pieces.py public/pieces
"""
import os, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else 'public/pieces'


def band(x1, x2, y, h=6, rx=3):
    return f'<rect x="{x1}" y="{y}" width="{x2 - x1}" height="{h}" rx="{rx}"/>'


STD_BASE = '<path d="M22 91 Q22 81 33 80 L67 80 Q78 81 78 91 Z"/>'

# ---------------------------------------------------------------- rough wooden
WOOD = {
    'base': '<path d="M20 92 L22.5 82 Q30 79.5 50 80.5 Q70 79 77.5 81.5 L80 92 Q50 94 20 92 Z"/>',
    'P': [
        '<path d="M36 81 L38.5 60 Q40 50 45 47 L55.5 46.5 Q61 51 62 61 L64.5 81 Z"/>',
        '<path d="M33.5 47.5 L66 46 L65.5 53 L34.5 53.5 Z"/>',
        '<path d="M50 16.5 C59.5 17 64.5 24 63.5 32.5 C62.5 41 56 45.5 49.5 45 C42.5 45 36.5 40 37 31.5 C37.5 22.5 42 16.5 50 16.5 Z"/>',
    ],
    'R': [
        '<path d="M32 81 L35.5 44 L65 43 L68.5 81 Z"/>',
        '<path d="M26.5 44.5 L26 16.5 L37.5 17.5 L37 25 L45.5 25.5 L45 16.5 L55.5 17.5 L55 25 L63 25.5 L63.5 16.5 L74 17.5 L73.5 44 Z"/>',
        '<path d="M28 42 L72.5 41 L72 48.5 L28.5 49 Z"/>',
    ],
    'B': [
        '<path d="M39 81 L42 64.5 L58.5 64 L61.5 81 Z"/>',
        '<circle cx="50.5" cy="10" r="5.5"/>',
        '<path d="M50 13 C62.5 22 66 42 58.5 60.5 L42 61 C34 42.5 37.5 22 50 13 Z"/>',
        '<path d="M34.5 59.5 L65.5 59 L65 66.5 L35.5 66.5 Z"/>',
    ],
    'N': [
        '<path d="M32 81 C32.5 70 37 62 44 56 C37 57.5 30.5 60 24 58 C17 55 15 46.5 20 39 L30 28.5 C36 23 41.5 20.5 46 18 L46.5 8.5 L54.5 15.5 C70.5 21.5 78.5 38.5 76 58 C75 68 72 74 72.5 81 Z"/>',
    ],
    'Q': [
        '<path d="M31 79 L21.5 33 L34 47.5 L37 24 L44.5 45 L50.5 18.5 L56 45 L63.5 24 L66.5 47.5 L78.5 32.5 L69.5 79 Z"/>',
        '<circle cx="21" cy="29.5" r="5"/>',
        '<circle cx="36.5" cy="20.5" r="5"/>',
        '<circle cx="50.5" cy="14.5" r="5.2"/>',
        '<circle cx="64" cy="20" r="5"/>',
        '<circle cx="79" cy="29" r="5"/>',
        '<path d="M29.5 70.5 L70.5 69.5 L70 78 L30.5 78.5 Z"/>',
    ],
    'K': [
        '<path d="M31 79 C27 63 27 51 30.5 42 L70 41.5 C73.5 51 73 63 69 79 Z"/>',
        '<path d="M30 43.5 C31 27.5 69.5 26.5 70.5 43 Z"/>',
        '<path d="M45 4.5 L55 5 L54.5 31.5 L45.5 31 Z"/>',
        '<path d="M38.5 11 L61.5 10.5 L61 19.5 L39 20 Z"/>',
        '<path d="M29.5 70 L70.5 69.5 L70 78.5 L30 78.5 Z"/>',
    ],
    'detail': {
        'P': [], 'R': [], 'Q': [], 'K': [],
        'B': ['<path d="M56 27 L46.5 40.5" stroke="{det}" stroke-width="4" stroke-linecap="round" fill="none"/>'],
        'N': [
            '<rect x="37" y="29" width="7" height="4.5" fill="{det}"/>',
            '<path d="M55.5 18 C66 25 71.5 38 71 54" stroke="{det}" stroke-width="3" stroke-linecap="round" fill="none"/>',
            '<circle cx="24.5" cy="47" r="1.8" fill="{det}"/>',
        ],
    },
}


def wood_texture(c):
    grain = c['grain']
    lines = [
        'M14 22 C30 27 46 17 62 24 S84 22 92 26',
        'M10 38 C28 44 44 33 60 40 S82 37 94 41',
        'M10 55 C26 60 46 50 62 57 S84 53 94 58',
        'M10 71 C28 76 46 67 62 73 S84 70 94 74',
        'M10 86 C30 90 50 83 70 87 S88 85 94 88',
    ]
    s = ''.join(f'<path d="{d}" stroke="{grain}" stroke-width="1.6" fill="none" opacity="0.75"/>' for d in lines)
    s += f'<ellipse cx="58" cy="64" rx="3" ry="1.8" fill="none" stroke="{grain}" stroke-width="1.4"/>'
    s += f'<ellipse cx="40" cy="30" rx="2.4" ry="1.4" fill="none" stroke="{grain}" stroke-width="1.2"/>'
    return s


# ------------------------------------------------------------------- chivalric
CHIV = {
    'base': STD_BASE,
    'P': [
        '<path d="M38 80 Q40 58 45 48 L55 48 Q60 58 62 80 Z"/>',
        band(35, 65, 44, 6),
        '<path d="M38 36 C38 21 62 21 62 36 L62 45 L38 45 Z"/>',
    ],
    'R': [
        '<path d="M34 80 L36 40 L64 40 L66 80 Z"/>',
        '<path d="M28 40 L28 18 L38 18 L38 26 L45 26 L45 18 L55 18 L55 26 L62 26 L62 18 L72 18 L72 40 Z"/>',
        '<rect x="48.6" y="3" width="2.8" height="16"/>',
        band(30, 70, 38, 7),
        band(32, 68, 73, 7),
    ],
    'B': [
        '<path d="M40 80 L43 66 L57 66 L60 80 Z"/>',
        '<path d="M50 10 C63 20 65 40 58 62 L42 62 C35 40 37 20 50 10 Z"/>',
        band(35, 65, 60, 7),
    ],
    'N': [
        '<path d="M33 80 C33 68 38 61 45 55 C38 55 31 59 25 57 C18 55 16 46 21 39 C27 29 37 22 45 18 L47 9 L56 17 C71 23 78 40 76 58 C75 67 71 73 71 80 Z"/>',
        '<path d="M48 11 C45 1 58 -1 61 8 C58 6 53 6 50 12 Z"/>',
    ],
    'Q': [
        '<path d="M32 78 L27 40 L73 40 L68 78 Z"/>',
        '<path d="M27 41 L24 22 L33 30 L38 15 L45 28 L50 10 L55 28 L62 15 L67 30 L76 22 L73 41 Z"/>',
        band(30, 70, 70, 8),
    ],
    'K': [
        '<path d="M30 40 L70 40 L69 64 C66 73 58 78 50 79.5 C42 78 34 73 31 64 Z"/>',
        '<path d="M31 41 L29 26 L39 32 L50 21 L61 32 L71 26 L69 41 Z"/>',
        '<rect x="46" y="4" width="8" height="19" rx="2"/>',
        '<rect x="40.5" y="8.5" width="19" height="7" rx="2"/>',
        '<path d="M36 79 L64 79 L66 82 L34 82 Z"/>',
    ],
    'detail': {
        'P': ['<path d="M42 35 L58 35" stroke="{det}" stroke-width="3" stroke-linecap="round"/>',
              '<path d="M50 22 C52 15 58 13 60 16" stroke="{acc}" stroke-width="3" fill="none" stroke-linecap="round"/>'],
        'R': ['<path d="M51.4 4 L65 8 L51.4 12.5 Z" fill="{acc}" stroke="{det}" stroke-width="1.5" stroke-linejoin="round"/>',
              '<path d="M45 73 L45 61 C45 55 55 55 55 61 L55 73 Z" fill="{det}"/>'],
        'B': ['<path d="M50 24 L50 46 M42 33 L58 33" stroke="{acc}" stroke-width="4" stroke-linecap="round"/>'],
        'N': ['<circle cx="40" cy="31" r="3.2" fill="{det}"/>',
              '<path d="M30 38 L44 26 M27 46 L40 40" stroke="{acc}" stroke-width="2.6" stroke-linecap="round"/>',
              '<path d="M56 18 C67 25 72 38 71 54" stroke="{det}" stroke-width="3.2" stroke-linecap="round" fill="none"/>'],
        'Q': ['<circle cx="50" cy="52" r="4" fill="{acc}"/>', '<circle cx="38" cy="54" r="2.6" fill="{acc}"/>', '<circle cx="62" cy="54" r="2.6" fill="{acc}"/>'],
        'K': ['<path d="M37 49 L50 60 L63 49" stroke="{acc}" stroke-width="4" fill="none" stroke-linejoin="round" stroke-linecap="round"/>'],
    },
}

# ------------------------------------------------------------------ dallenhorn
DALL_BASE = '<path d="M21 91 L26 82 L74 82 L79 91 Z"/>'
DALL = {
    'base': DALL_BASE,
    'P': [
        '<path d="M39 82 L43 56 L57 56 L61 82 Z"/>',
        band(35, 65, 51, 6, 1),
        '<path d="M50 24 L60 36 L57 51 L43 51 L40 36 Z"/>',
    ],
    'R': [
        '<path d="M34 82 L36 38 L64 38 L66 82 Z"/>',
        '<path d="M29 39 L29 20 L33 11 L37 20 L37 26 L46 26 L46 17 L50 7 L54 17 L54 26 L63 26 L63 20 L67 11 L71 20 L71 39 Z"/>',
        band(30, 70, 37, 6, 1),
    ],
    'B': [
        '<path d="M41 82 L44 64 L56 64 L59 82 Z"/>',
        '<path d="M50 5 L60 26 C62 40 58 52 56 60 L44 60 C42 52 38 40 40 26 Z"/>',
        band(36, 64, 59, 6, 1),
    ],
    'N': [
        '<path d="M32 82 L36 65 L44 56 L30 61 L20 55 L22 42 L34 28 L43 21 L45 7 L52 16 L59 11 L59 21 C71 29 77 43 75 61 L71 82 Z"/>',
    ],
    'Q': [
        '<path d="M32 79 L26 34 L35 42 L38 13 L45 38 L50 4 L55 38 L62 13 L65 42 L74 34 L68 79 Z"/>',
        band(30, 70, 72, 7, 1),
    ],
    'K': [
        '<path d="M32 79 L30 42 L70 42 L68 79 Z"/>',
        '<path d="M30 43 L28 24 L36 32 L42 18 L50 28 L58 18 L64 32 L72 24 L70 43 Z"/>',
        '<path d="M47 3 L53 3 L53 9 L59 9 L59 15 L53 15 L53 26 L47 26 L47 15 L41 15 L41 9 L47 9 Z"/>',
        band(30, 70, 72, 7, 1),
    ],
    'detail': {
        'P': ['<circle cx="50" cy="40" r="3" fill="{acc}"/>'],
        'R': ['<path d="M45 76 L45 62 L50 54 L55 62 L55 76 Z" fill="{det}"/>', '<circle cx="50" cy="66" r="2.6" fill="{acc}"/>'],
        'B': ['<circle cx="50" cy="34" r="4" fill="{acc}" stroke="{det}" stroke-width="1.5"/>', '<path d="M50 14 L50 26 M50 42 L50 54" stroke="{det}" stroke-width="2.4"/>'],
        'N': ['<path d="M36 33 L43 30 L42 36 Z" fill="{acc}"/>', '<path d="M58 22 C68 30 72 42 70 58" stroke="{det}" stroke-width="3" fill="none"/>', '<path d="M24 47 L28 47" stroke="{det}" stroke-width="2.4"/>'],
        'Q': ['<path d="M50 48 L54 54 L50 60 L46 54 Z" fill="{acc}" stroke="{det}" stroke-width="1.5"/>'],
        'K': ['<path d="M50 52 L55 59 L50 66 L45 59 Z" fill="{acc}" stroke="{det}" stroke-width="1.5"/>', '<path d="M36 47 L64 47" stroke="{det}" stroke-width="2"/>'],
    },
}

# ------------------------------------------------------------------- ascendant
ASC = {
    'base': '<path d="M22 91 Q24 81 35 80.5 L65 80.5 Q76 81 78 91 Z"/>',
    'P': [
        '<path d="M39 80 Q41 58 46 46 L54 46 Q59 58 61 80 Z"/>',
        band(36, 64, 43, 5),
        '<circle cx="50" cy="31" r="12"/>',
    ],
    'R': [
        '<path d="M35 80 C35 62 37 50 38 40 L62 40 C63 50 65 62 65 80 Z"/>',
        '<path d="M30 40 L30 20 L40 20 L40 27 L46 27 L46 20 L54 20 L54 27 L60 27 L60 20 L70 20 L70 40 Z"/>',
        band(30, 70, 38, 6),
        band(33, 67, 73, 6),
    ],
    'B': [
        '<path d="M40 80 L43 66 L57 66 L60 80 Z"/>',
        '<path d="M41 44 C29 38 22 27 24 16 C30 25 36 29 43 31 Z"/>',
        '<path d="M59 44 C71 38 78 27 76 16 C70 25 64 29 57 31 Z"/>',
        '<path d="M50 14 C62 23 64 42 57 61 L43 61 C36 42 38 23 50 14 Z"/>',
        band(36, 64, 60, 6),
    ],
    'N': [
        '<path d="M33 80 C33 68 38 61 45 55 C38 55 31 59 25 57 C18 55 16 46 21 39 C27 29 37 22 45 18 L47 9 L56 17 C71 23 78 40 76 58 C75 67 71 73 71 80 Z"/>',
        '<path d="M60 38 C68 26 80 22 92 17 C90 30 82 42 70 49 Z"/>',
    ],
    'Q': [
        '<path d="M32 78 C30 62 28 50 27 41 L73 41 C72 50 70 62 68 78 Z"/>',
        '<path d="M27 42 L30 24 L40 34 L50 17 L60 34 L70 24 L73 42 Z"/>',
        band(30, 70, 71, 7),
    ],
    'K': [
        '<path d="M31 78 C27 62 26 50 30 41 L70 41 C74 50 73 62 69 78 Z"/>',
        '<path d="M30 43 C31 27 69 27 70 43 Z"/>',
        '<rect x="46" y="12" width="8" height="20" rx="2.5"/>',
        '<rect x="40" y="17" width="20" height="7" rx="2.5"/>',
        band(30, 70, 70, 8),
    ],
    'detail': {
        'P': ['<ellipse cx="50" cy="14" rx="10" ry="3" fill="none" stroke="{acc}" stroke-width="2.6"/>'],
        'R': ['<path d="M50 50 L52.5 56 L59 56 L53.7 60 L55.7 66 L50 62.3 L44.3 66 L46.3 60 L41 56 L47.5 56 Z" fill="{acc}"/>'],
        'B': ['<ellipse cx="50" cy="8" rx="9" ry="2.8" fill="none" stroke="{acc}" stroke-width="2.6"/>', '<path d="M50 28 L50 46 M43.5 35 L56.5 35" stroke="{acc}" stroke-width="3.4" stroke-linecap="round"/>'],
        'N': ['<circle cx="40" cy="31" r="3.2" fill="{det}"/>', '<path d="M68 33 C75 28 82 26 88 22 M70 40 C76 36 82 33 86 30" stroke="{acc}" stroke-width="2" fill="none" stroke-linecap="round"/>', '<path d="M56 18 C67 25 72 38 71 54" stroke="{acc}" stroke-width="3" fill="none" stroke-linecap="round"/>'],
        'Q': ['<ellipse cx="50" cy="10" rx="13" ry="3.6" fill="none" stroke="{acc}" stroke-width="2.8"/>', '<circle cx="50" cy="55" r="4" fill="{acc}"/>'],
        'K': ['<ellipse cx="50" cy="7" rx="15" ry="3.8" fill="none" stroke="{acc}" stroke-width="2.8"/>', '<path d="M38 56 L62 56" stroke="{acc}" stroke-width="3" stroke-linecap="round"/>'],
    },
}

# ----------------------------------------------------------------------- chaos
CHAOS = {
    'base': '<path d="M20 91 L25 83 L33 80 L67 80 L75 83 L80 91 L62 88 L50 91 L38 88 Z"/>',
    'P': [
        '<path d="M38 80 L41 56 L35 52 L44 48 L42 41 C36 37 36 25 44 21 L50 12 L56 21 C64 25 64 37 58 41 L56 48 L65 52 L59 56 L62 80 Z"/>',
    ],
    'R': [
        '<path d="M33 80 L36 42 L28 40 L27 13 L35 22 L40 11 L45 22 L50 8 L55 22 L60 11 L65 22 L73 13 L72 40 L64 42 L67 80 Z"/>',
    ],
    'B': [
        '<path d="M40 80 L43 64 L57 64 L60 80 Z"/>',
        '<path d="M42 62 C34 46 36 28 44 18 L37 5 L50 13 L63 5 L56 18 C64 28 66 46 58 62 Z"/>',
        '<path d="M34 59 L66 59 L62 66 L38 66 Z"/>',
    ],
    'N': [
        '<path d="M33 80 C33 68 38 61 45 55 C38 55 31 59 25 57 C18 55 16 46 21 39 C27 29 37 22 43 18 L33 3 L50 14 L57 5 L58 18 C71 25 78 40 76 58 C75 67 71 73 71 80 Z"/>',
    ],
    'Q': [
        '<path d="M32 78 L21 26 L34 44 L33 9 L44 40 L50 3 L56 40 L67 9 L66 44 L79 26 L68 78 Z"/>',
        '<path d="M30 70 L70 70 L67 78 L33 78 Z"/>',
    ],
    'K': [
        '<path d="M31 78 C27 62 26 50 30 41 L70 41 C74 50 73 62 69 78 Z"/>',
        '<path d="M30 44 C21 35 19 22 24 10 C28 23 34 29 41 32 L59 32 C66 29 72 23 76 10 C81 22 79 35 70 44 Z"/>',
        '<path d="M43 33 L50 5 L57 33 Z"/>',
        '<path d="M30 70 L70 70 L67 78 L33 78 Z"/>',
    ],
    'detail': {
        'P': ['<path d="M46 31 L49 31 M51 31 L54 31" stroke="{acc}" stroke-width="2.6" stroke-linecap="round"/>', '<path d="M50 58 L47 66 L52 72" stroke="{acc}" stroke-width="2" fill="none"/>'],
        'R': ['<path d="M44 46 L49 56 L45 64 L51 74" stroke="{acc}" stroke-width="2.4" fill="none" stroke-linejoin="round"/>'],
        'B': ['<path d="M46 34 L50 40 L54 34" stroke="{acc}" stroke-width="3" fill="none" stroke-linecap="round"/>', '<path d="M50 44 L48 52 L52 58" stroke="{acc}" stroke-width="2" fill="none"/>'],
        'N': ['<path d="M36 31 L44 29 L41 34 Z" fill="{acc}"/>', '<path d="M58 22 C68 30 73 42 71 58" stroke="{acc}" stroke-width="2.6" fill="none"/>', '<path d="M22 46 L27 45" stroke="{det}" stroke-width="2.4"/>'],
        'Q': ['<path d="M50 46 L46 56 L52 62 L48 70" stroke="{acc}" stroke-width="2.4" fill="none" stroke-linejoin="round"/>'],
        'K': ['<path d="M42 52 L47 56 M58 52 L53 56" stroke="{acc}" stroke-width="3" stroke-linecap="round"/>', '<path d="M50 60 L47 66" stroke="{acc}" stroke-width="2.4"/>'],
    },
}

SETS = {
    'rough-wooden': dict(
        geo=WOOD, texture='wood', outline=4,
        colors={'w': dict(fill='#E2BE85', grain='#B48348', out='#3B2412', det='#3B2412', acc='#8A5A2B', lit='#3B2412'),
                'b': dict(fill='#6E4628', grain='#43281A', out='#170C05', det='#E9CFA2', acc='#E9CFA2', lit='#E9CFA2')}),
    'chivalric': dict(
        geo=CHIV, texture='shade', outline=4,
        colors={'w': dict(fill='#E6EAEE', shade='#BDC6CF', out='#1F2933', det='#1F2933', acc='#2F5D9E'),
                'b': dict(fill='#5A1720', shade='#3E0C13', out='#120708', det='#F1E3C4', acc='#D9AE3F')}),
    'dallenhorn': dict(
        geo=DALL, texture='shade', outline=4,
        colors={'w': dict(fill='#ECE3CD', shade='#CBBE9F', out='#231E1A', det='#231E1A', acc='#B3202A'),
                'b': dict(fill='#3A3A42', shade='#26262C', out='#0A0A0D', det='#D9D2C2', acc='#E3343F')}),
    'ascendant': dict(
        geo=ASC, texture='gradient', outline=3.6,
        colors={'w': dict(fill='#FCFAF4', shade='#E4DAC2', out='#2A2618', det='#2A2618', acc='#C99A23'),
                'b': dict(fill='#2A3A66', shade='#16203F', out='#080C18', det='#F4E6BE', acc='#E6BC4C')}),
    'chaos': dict(
        geo=CHAOS, texture='shade', outline=4,
        colors={'w': dict(fill='#E8DFCF', shade='#C5B59B', out='#2A0F14', det='#2A0F14', acc='#B3202A'),
                'b': dict(fill='#221A2B', shade='#140F1A', out='#000000', det='#D8C8F0', acc='#A457F0')}),
}


def render(set_id, side, key):
    spec = SETS[set_id]
    geo = spec['geo']
    c = spec['colors'][side]
    sil = ''.join(geo[key]) + geo['base']
    if spec['texture'] == 'wood':
        tex = f'<g clip-path="url(#s)">{wood_texture(c)}</g>'
    elif spec['texture'] == 'gradient':
        tex = f'<rect x="0" y="0" width="100" height="100" fill="url(#g)" clip-path="url(#s)"/>'
    else:
        tex = f'<rect x="61" y="0" width="40" height="100" fill="{c["shade"]}" clip-path="url(#s)"/>'
    grad = ''
    if spec['texture'] == 'gradient':
        grad = (f'<linearGradient id="g" x1="0" y1="0" x2="1" y2="0.4">'
                f'<stop offset="0.45" stop-color="{c["fill"]}" stop-opacity="0"/>'
                f'<stop offset="1" stop-color="{c["shade"]}"/></linearGradient>')
    det = ''.join(d.format(**c) for d in geo['detail'][key])
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
        f'<defs><clipPath id="s">{sil}</clipPath>{grad}</defs>'
        f'<g fill="{c["fill"]}">{sil}</g>'
        f'{tex}'
        f'<g fill="none" stroke="{c["out"]}" stroke-width="{spec["outline"]}" stroke-linejoin="round">{sil}</g>'
        f'{det}'
        '</svg>'
    )


for set_id in SETS:
    out = os.path.join(ROOT, set_id)
    os.makedirs(out, exist_ok=True)
    for side in 'wb':
        for key in 'PRBNQK':
            with open(os.path.join(out, f'{side}{key}.svg'), 'w') as f:
                f.write(render(set_id, side, key))
    print('written', set_id, len(os.listdir(out)))
