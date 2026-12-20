"""The Lord of the Board boards (public/boards/<id>-v1.svg), drawn for PatternChess.

One board per story piece set, unlocked with it (src/lib/rewards.ts):
  rough-wooden  hand-cut planks, grain, knots and nail holes   (Radomir)
  chivalric     dressed castle stone, steel blue and white      (Aeryn)
  dallenhorn    old bone and oxblood, riveted iron, cracks      (Lord Brun)
  ascendant     marble and sky blue with gold seams             (Imogen)
  chaos         pale ash and violet, split by glowing veins     (Lady Imatra)

Original geometry, seeded, so a rerun gives the same files. Keep textures
faint: pieces, last-move tints and coordinates have to read on every square.
The flat colours must match src/styles/boardSkins.css.

Regenerate:  python3 scripts/gen-story-boards.py public/boards
"""
import os, random, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else 'public/boards'
S = 100


def squares():
    for r in range(8):
        for c in range(8):
            yield r, c, (r + c) % 2 == 0


def n(v):
    return f'{v:.1f}'.rstrip('0').rstrip('.')


def walk(rng, x, y, dx, dy, steps, wobble):
    d = f'M{n(x)} {n(y)}'
    for _ in range(steps):
        x += dx * rng.uniform(0.5, 1.4) + rng.uniform(-wobble, wobble)
        y += dy * rng.uniform(0.5, 1.4) + rng.uniform(-wobble, wobble)
        d += f'L{n(x)} {n(y)}'
    return d


def clipped(r, c, body):
    return f'<svg x="{c * S}" y="{r * S}" width="{S}" height="{S}" viewBox="0 0 {S} {S}">{body}</svg>'


def path(ds, stroke, w, o, extra=''):
    return f'<path d="{"".join(ds)}" fill="none" stroke="{stroke}" stroke-width="{w}" stroke-opacity="{o}"{extra}/>'


def rough_wooden(rng, light):
    ink = '#6b4a2a' if light else '#2f1f12'
    tone = ['#ead8b4', '#e4cfa6', '#eddcbb'] if light else ['#a88b69', '#a08361', '#ae9170']
    out = f'<rect width="100" height="100" fill="{rng.choice(tone)}"/>'
    flip = not light
    grain = []
    knot = (rng.uniform(25, 75), rng.uniform(25, 75)) if rng.random() < 0.3 else None
    for i in range(11):
        y = 5 + i * 9 + rng.uniform(-2, 2)
        bend = rng.uniform(-5, 5)
        if knot and abs(y - knot[1]) < 16:
            bend = -16 if y < knot[1] else 16
        mid = knot[0] if knot else rng.uniform(35, 65)
        grain.append(f'M0 {n(y)}Q{n(mid)} {n(y + bend)} 100 {n(y + rng.uniform(-3, 3))}')
    g = path(grain, ink, 1.3, 0.2)
    if knot:
        g += f'<ellipse cx="{n(knot[0])}" cy="{n(knot[1])}" rx="7" ry="4.5" fill="{ink}" fill-opacity=".28"/><ellipse cx="{n(knot[0])}" cy="{n(knot[1])}" rx="11" ry="7.5" fill="none" stroke="{ink}" stroke-opacity=".22" stroke-width="1.3"/>'
    # Planks: light squares run across, dark ones down.
    g += path(['M0 50H100'], ink, 1.8, 0.28)
    out += f'<g transform="rotate(90 50 50)">{g}</g>' if flip else g
    out += f'<path d="M1 1H99V99H1Z" fill="none" stroke="{ink}" stroke-width="2" stroke-opacity=".3"/>'
    return out


def chivalric(rng, light):
    base, lo, hi = ('#dfe5ea', '#8fa0b0', '#ffffff') if light else ('#8397ad', '#43566b', '#b7c6d6')
    out = f'<rect width="100" height="100" fill="{base}"/>'
    # A dressed stone: bevel, then chisel marks.
    out += f'<path d="M0 100V0H100L92 8H8V92Z" fill="{hi}" fill-opacity=".45"/><path d="M100 0V100H0L8 92H92V8Z" fill="{lo}" fill-opacity=".38"/>'
    marks = []
    for _ in range(9):
        x, y = rng.uniform(14, 82), rng.uniform(14, 84)
        marks.append(f'M{n(x)} {n(y)}l{n(rng.uniform(4, 9))} {n(rng.uniform(-3, 3))}')
    out += path(marks, lo, 1.4, 0.38, ' stroke-linecap="round"')
    if rng.random() < 0.28:
        out += path([walk(rng, rng.uniform(15, 85), 8, 0, 8, 6, 5)], lo, 1.3, 0.5)
    return out


def dallenhorn(rng, light):
    base, lo = ('#d9cdb8', '#6d5a48') if light else ('#a06c68', '#3c1c20')
    out = f'<rect width="100" height="100" fill="{base}"/>'
    if light:
        # Old bone: pores and hairline cracks.
        dots = ''.join(f'<circle cx="{n(rng.uniform(6, 94))}" cy="{n(rng.uniform(6, 94))}" r="{n(rng.uniform(0.7, 1.7))}"/>' for _ in range(10))
        out += f'<g fill="{lo}" fill-opacity=".3">{dots}</g>'
        if rng.random() < 0.55:
            out += path([walk(rng, 0, rng.uniform(15, 85), 11, 0, 7, 6)], lo, 1.2, 0.42)
    else:
        # Oxblood panels bound in iron: a lancet frame and a rivet per corner.
        out += f'<path d="M12 90V42Q14 20 50 8Q86 20 88 42V90Z" fill="none" stroke="{lo}" stroke-width="2" stroke-opacity=".32"/>'
        out += f'<g fill="{lo}" fill-opacity=".5">' + ''.join(f'<circle cx="{x}" cy="{y}" r="3"/>' for x in (7, 93) for y in (7, 93)) + '</g>'
    out += f'<path d="M1 1H99V99H1Z" fill="none" stroke="{lo}" stroke-width="2" stroke-opacity=".35"/>'
    return out


def ascendant(rng, light):
    base, vein = ('#f3eedd', '#a99f86') if light else ('#93a6d2', '#e8eefc')
    out = f'<rect width="100" height="100" fill="{base}"/>'
    for _ in range(2):
        x = rng.uniform(-10, 70)
        out += path([walk(rng, x, 0, 8, 12, 9, 5)], vein, n(rng.uniform(1, 2.4)), 0.4 if light else 0.38)
    if not light and rng.random() < 0.4:
        x, y = rng.uniform(22, 78), rng.uniform(22, 78)
        out += f'<path d="M{n(x)} {n(y - 6)}l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6Z" fill="#fff" fill-opacity=".6"/>'
    out += '<path d="M.8.8H99.2V99.2H.8Z" fill="none" stroke="#c9a23a" stroke-width="1.6" stroke-opacity=".75"/>'
    return out


def chaos(rng, light):
    base, lo, glow = ('#d3c8dd', '#5d4a70', '#8b4fd0') if light else ('#8168a3', '#2a1940', '#e0b4ff')
    out = f'<rect width="100" height="100" fill="{base}"/>'
    # Shards, then a split with light in it.
    pts = [(0, rng.uniform(20, 80)), (rng.uniform(35, 65), rng.uniform(35, 65)), (100, rng.uniform(20, 80)), (rng.uniform(20, 80), 0)]
    (ax, ay), (mx, my), (bx, by), (tx, ty) = pts
    out += f'<path d="M0 0H{n(tx)}L{n(mx)} {n(my)}L{ax} {n(ay)}Z" fill="{lo}" fill-opacity=".12"/><path d="M{bx} {n(by)}L{n(mx)} {n(my)}L{n(tx)} 0H100Z" fill="#fff" fill-opacity=".1"/>'
    crack = [f'M{ax} {n(ay)}L{n(mx)} {n(my)}L{bx} {n(by)}', f'M{n(mx)} {n(my)}L{n(tx)} 0']
    out += path(crack, lo, 1.5, 0.4)
    if rng.random() < 0.4:
        d = [walk(rng, mx, my, 9 if mx < 50 else -9, 8, 5, 5)]
        out += path(d, glow, 5, 0.22, ' stroke-linecap="round"') + path(d, glow, 1.6, 0.8, ' stroke-linecap="round"')
    return out


BOARDS = {'rough-wooden': rough_wooden, 'chivalric': chivalric, 'dallenhorn': dallenhorn, 'ascendant': ascendant, 'chaos': chaos}

os.makedirs(ROOT, exist_ok=True)
for name, draw in BOARDS.items():
    rng = random.Random(name)
    body = ''.join(clipped(r, c, draw(rng, light)) for r, c, light in squares())
    out = os.path.join(ROOT, f'{name}-v1.svg')
    with open(out, 'w') as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">{body}</svg>\n')
    print(out, os.path.getsize(out))
