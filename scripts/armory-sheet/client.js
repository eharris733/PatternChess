{
const $ = (id) => document.getElementById(id);
const FILES = 'abcdefgh';
const xy = (sq) => [FILES.indexOf(sq[0]), Number(sq.slice(1)) - 1];
const name = (x, y) => FILES[x] + (y + 1);
const STEPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const moves = (sq, n) => {
  const [x, y] = xy(sq);
  return STEPS.map(([a, b]) => [x + a, y + b]).filter(([a, b]) => a >= 0 && a < n && b >= 0 && b < n).map(([a, b]) => name(a, b));
};
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const RAR = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const ICON = (k) => DATA.icons[k] || '';
const START_ICON = '<svg viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="1" width="1" height="10" fill="#1C1612"/><rect x="4" y="1" width="6" height="1" fill="#1C1612"/><rect x="4" y="2" width="5" height="3" fill="#2F4FA0"/><rect x="9" y="2" width="1" height="3" fill="#1C1612"/><rect x="4" y="5" width="6" height="1" fill="#1C1612"/><rect x="1" y="11" width="5" height="1" fill="#1C1612"/></svg>';
const items = new Map(DATA.items.map((i) => [i.id, i]));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const round5 = (n) => Math.max(5, Math.round(n / 5) * 5);
const PERK_NAME = { positions: 'from positions', endgames: 'from endgames', openings: 'from openings', mastery: 'from mastered positions', all: 'from everything', rent: 'estate rent', jumps: 'off every jump' };
const PERK_ROW = { positions: 'Positions', endgames: 'Endgames', openings: 'Openings', mastery: 'Mastered positions', all: 'Everything', rent: 'Estate rent', jumps: 'Jump discount' };
const DAY_GOLD = 110;

let S;
function fresh() {
  S = {
    map: 0,
    at: Object.fromEntries(DATA.maps.map((m) => [m.id, m.start])),
    claimed: Object.fromEntries(DATA.maps.map((m) => [m.id, new Set()])),
    opened: new Set(['hamlet']),
    gold: 0,
    baron: $('baron').checked,
    equipped: {},
    rent: 0,
    jumps: 0,
    hot: null,
    tour: 0,
  };
}

const map = () => DATA.maps[S.map];
const isOpen = () => S.opened.has(map().id);

function perkTotals() {
  const t = { positions: 0, endgames: 0, openings: 0, mastery: 0, all: 0, rent: 0, jumps: 0 };
  for (const id of Object.values(S.equipped)) {
    const it = items.get(id);
    t[it.perkKind] += DATA.perkScale[it.perkKind][RAR.indexOf(it.rarity)];
  }
  t.jumps = Math.min(t.jumps, 50);
  return t;
}

function costOf(sq) {
  if (S.jumps === 0) return 0;
  return round5(map().squares[sq].cost * (1 - perkTotals().jumps / 100));
}

/** What the knight can do with each square a knight's move away. */
function options() {
  const m = map();
  return moves(S.at[m.id], m.size).map((sq) => {
    const s = m.squares[sq];
    const claimed = S.claimed[m.id].has(sq) || sq === m.start;
    if (claimed) return { sq, kind: 'travel', cost: 0, s };
    const cost = costOf(sq);
    if (!isOpen()) return { sq, kind: 'closed', cost, s };
    if (s.crown && !S.baron) return { sq, kind: 'locked', cost, s };
    if (S.gold < cost) return { sq, kind: 'short', cost, s };
    return { sq, kind: 'go', cost, s };
  });
}

// ── knight drawing ──
function knightSvg(withBanner) {
  const bySlot = {};
  for (const [slot, id] of Object.entries(S.equipped)) bySlot[slot] = items.get(id);
  const layerItem = { helm: 'helm', torso: 'armour', legs: 'boots', weapon: 'weapon', shield: 'shield', cloak: 'cloak', auraBack: 'aura', auraFront: 'aura', banner: 'banner' };
  let rects = '';
  for (const layer of DATA.order) {
    if (layer === 'banner' && !withBanner) continue;
    const it = bySlot[layerItem[layer]];
    const runs = (it && it.layers[layer]) || DATA.base[layer] || [];
    for (const [x, y, w, c] of runs) rects += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${c}"/>`;
  }
  return `<svg viewBox="0 0 ${DATA.grid} ${DATA.grid}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}

// ── tabs ──
function renderTabs() {
  $('tabs').innerHTML = DATA.maps
    .map((m, i) => {
      const open = S.opened.has(m.id);
      return `<button class="tab" role="tab" aria-selected="${i === S.map}" data-i="${i}">${esc(m.name)} ${m.size}×${m.size}${open ? '' : '<span class="lock">· preview</span>'}</button>`;
    })
    .join('');
}

// ── board ──
function cell() {
  return $('board').clientWidth / map().size;
}

function renderBoard() {
  const m = map();
  const wrap = $('boardwrap');
  wrap.style.setProperty('--n', m.size);
  wrap.style.setProperty('--light', m.look.light);
  wrap.style.setProperty('--dark', m.look.dark);
  wrap.style.setProperty('--ground', m.look.ground);
  const opts = new Map(options().map((o) => [o.sq, o]));
  let html = '';
  for (let y = m.size - 1; y >= 0; y--)
    for (let x = 0; x < m.size; x++) {
      const sq = name(x, y);
      const s = m.squares[sq];
      const o = opts.get(sq);
      const claimed = S.claimed[m.id].has(sq);
      const here = S.at[m.id] === sq;
      const cls = ['sq', (x + y) % 2 === 0 ? 'dark' : 'light', claimed ? 'claimed' : '', o ? 'lit' : here ? '' : 'far', o && o.kind === 'travel' ? 'travel' : '', S.hot === sq ? 'hot' : ''].join(' ');
      let chip = '';
      if (o && o.kind !== 'travel') {
        const label = o.kind === 'locked' ? 'Baron' : o.cost === 0 ? 'Free' : o.cost;
        chip = `<span class="cost ${o.kind === 'locked' ? 'locked' : o.cost === 0 ? 'free' : o.kind === 'short' ? 'short' : ''}">${o.kind === 'locked' || o.cost === 0 ? '' : '<span class="coin" style="width:10px;height:10px;border-width:1.5px"></span>'}${label}</span>`;
      }
      const label = s.prize ? `${sq}: ${s.prize.label}${o ? (o.kind === 'travel' ? ', travel' : `, ${o.cost === 0 ? 'free' : o.cost + ' gold'}`) : ''}` : `${sq}: start`;
      html += `<button class="${cls}" data-sq="${sq}" aria-label="${esc(label)}" ${o ? '' : 'tabindex="-1"'}>${here ? '' : `<span class="icon">${s.prize ? ICON(s.prize.icon) : START_ICON}</span>`}${s.crown && !claimed ? '<span class="crown">Baron</span>' : ''}${chip}<span class="nm">${sq}</span></button>`;
    }
  $('board').innerHTML = html;
  placeToken();
  drawPaths();
}

function placeToken(sq) {
  const m = map();
  const c = cell();
  const [x, y] = xy(sq || S.at[m.id]);
  const t = $('token');
  t.style.width = t.style.height = c + 'px';
  t.style.left = x * c + 'px';
  t.style.top = (m.size - 1 - y) * c + 'px';
  t.innerHTML = knightSvg(false);
}

function lPath(from, to, n) {
  const [ax, ay] = xy(from);
  const [bx, by] = xy(to);
  const Y = (v) => n - 1 - v + 0.5;
  const X = (v) => v + 0.5;
  // Long leg first, then the short one: the L the piece makes.
  const corner = Math.abs(bx - ax) === 2 ? [bx, ay] : [ax, by];
  return `M${X(ax)} ${Y(ay)} L${X(corner[0])} ${Y(corner[1])} L${X(bx)} ${Y(by)}`;
}

function drawPaths(only) {
  const m = map();
  const svg = $('paths');
  svg.setAttribute('viewBox', `0 0 ${m.size} ${m.size}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  const opts = options().filter((o) => o.kind !== 'travel');
  svg.innerHTML = opts
    .filter((o) => !only || only === o.sq)
    .map((o) => {
      const [bx, by] = xy(o.sq);
      return `<path class="${S.hot === o.sq ? 'hot' : ''}" vector-effect="non-scaling-stroke" d="${lPath(S.at[m.id], o.sq, m.size)}"/><circle cx="${bx + 0.5}" cy="${m.size - 1 - by + 0.5}" r="0.06"/>`;
    })
    .join('');
}

// ── panel ──
function renderPanel() {
  $('portrait').innerHTML = knightSvg(true);
  $('goldN').textContent = S.gold;
  const t = perkTotals();
  const rows = Object.entries(t)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `<div>${k === 'jumps' ? `Jumps cost ${v}% less` : `+${v}% ${PERK_NAME[k]}`}</div>`);
  if (S.rent) rows.push(`<div>Estates pay ${Math.round(S.rent * (1 + t.rent / 100))} gold a day</div>`);
  $('perks').innerHTML = rows.length ? rows.join('') : '<div class="none">No gear yet. Your first jump gives you some.</div>';
  const order = { go: 0, short: 1, locked: 2, closed: 3, travel: 4 };
  const opts = options().sort((a, b) => order[a.kind] - order[b.kind] || a.cost - b.cost);
  $('jumps').innerHTML = opts
    .map((o) => {
      const p = o.s.prize;
      if (o.kind === 'travel')
        return `<li class="jump travel" data-sq="${o.sq}"><div class="ic">${p ? ICON(p.icon) : START_ICON}</div><div><div class="t">Back to ${o.sq}</div><div class="s">Claimed squares are free to land on</div></div><button class="btn ghost" data-go="${o.sq}">Travel</button></li>`;
      const r = p.rarity ? DATA.rarityColor[p.rarity] : '';
      const pill = p.rarity ? `<span class="pill" style="background:${r}">${p.rarity}</span>` : '';
      const btn =
        o.kind === 'go'
          ? `<button class="btn" data-go="${o.sq}">${o.cost === 0 ? 'Free jump' : `Jump · ${o.cost}`}</button>`
          : o.kind === 'short'
            ? `<button class="btn" disabled>${o.cost - S.gold} more gold</button>`
            : o.kind === 'locked'
              ? `<button class="btn ghost" data-go="${o.sq}">Barons only</button>`
              : `<button class="btn" disabled>Opens later</button>`;
      return `<li class="jump ${S.hot === o.sq ? 'hot' : ''}" data-sq="${o.sq}" style="--r:${r || 'var(--ink)'}"><div class="ic">${ICON(p.icon)}</div><div><div class="t">${esc(p.label)}${o.s.crown ? ' · crown square' : ''}</div><div class="s">${pill}${esc(p.sub)}</div></div>${btn}</li>`;
    })
    .join('');
  const preview = !isOpen() ? `<li class="s" style="list-style:none;font-size:13px">The ${esc(map().name)} opens when you claim the gate of the map before it.</li>` : '';
  $('jumps').insertAdjacentHTML('beforeend', preview);
}

function render() {
  renderTabs();
  renderBoard();
  renderPanel();
}

function setHot(sq) {
  if (S.hot === sq) return;
  S.hot = sq;
  document.querySelectorAll('.sq.lit').forEach((e) => e.classList.toggle('hot', e.dataset.sq === sq));
  document.querySelectorAll('.jump').forEach((e) => e.classList.toggle('hot', e.dataset.sq === sq));
  drawPaths();
}

// ── jumping ──
function act(sq) {
  const o = options().find((x) => x.sq === sq);
  if (!o) return;
  if (o.kind === 'locked') return baronDialog(o);
  if (o.kind === 'short') return nudgeTrain();
  if (o.kind === 'closed') return;
  jump(o);
}

function nudgeTrain() {
  const b = $('train');
  b.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 300 });
  b.focus();
}

function jump(o) {
  const m = map();
  const from = S.at[m.id];
  const c = cell();
  const [ax, ay] = xy(from);
  const [bx, by] = xy(o.sq);
  const corner = Math.abs(bx - ax) === 2 ? [bx, ay] : [ax, by];
  const px = (x, y, lift) => `translate(${(x - ax) * c}px, ${(ay - y) * c - lift}px)`;
  $('paths').innerHTML = '';
  const t = $('token');
  const done = () => {
    t.style.transform = '';
    S.at[m.id] = o.sq;
    if (o.kind !== 'travel') {
      S.gold -= o.cost;
      S.jumps++;
      S.claimed[m.id].add(o.sq);
    }
    S.hot = null;
    render();
    if (o.kind !== 'travel') {
      puff();
      reveal(o.s.prize, o.sq);
    }
  };
  if (reduced) return done();
  const anim = t.animate(
    [
      { transform: px(ax, ay, 0) },
      { transform: px(corner[0], corner[1], c * 0.55), offset: 0.55 },
      { transform: px(bx, by, 0) },
    ],
    { duration: 560, easing: 'cubic-bezier(.4,0,.3,1)' },
  );
  anim.onfinish = done;
}

function puff() {
  if (reduced) return;
  const t = $('token');
  const wrap = $('boardwrap');
  const c = cell();
  const cx = t.offsetLeft + c / 2;
  const cy = t.offsetTop + c * 0.92;
  for (let i = 0; i < 6; i++) {
    const p = document.createElement('div');
    p.className = 'puff';
    p.style.left = cx - 5 + 'px';
    p.style.top = cy - 5 + 'px';
    wrap.appendChild(p);
    const a = (Math.PI * (i + 0.5)) / 6;
    p.animate([{ transform: 'translate(0,0) scale(.6)', opacity: 1 }, { transform: `translate(${Math.cos(a) * c * 0.55 * (i % 2 ? 1 : -1)}px, ${-Math.sin(a) * c * 0.25}px) scale(1.2)`, opacity: 0 }], { duration: 520, easing: 'ease-out' }).onfinish = () => p.remove();
  }
}

function coinBurst(fromEl, n) {
  const g = $('gold').getBoundingClientRect();
  const f = fromEl.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const b = document.createElement('div');
    b.className = 'burst';
    const sx = f.left + f.width / 2 + (Math.random() - 0.5) * f.width * 0.6;
    const sy = f.top + f.height / 2 + (Math.random() - 0.5) * f.height * 0.6;
    b.style.left = sx + 'px';
    b.style.top = sy + 'px';
    document.body.appendChild(b);
    if (reduced) {
      b.remove();
      continue;
    }
    b.animate(
      [
        { transform: 'translate(0,0) scale(.4)', opacity: 0 },
        { transform: `translate(${(Math.random() - 0.5) * 80}px, ${-40 - Math.random() * 50}px) scale(1.1)`, opacity: 1, offset: 0.35 },
        { transform: `translate(${g.left + 8 - sx}px, ${g.top + 8 - sy}px) scale(.6)`, opacity: 1 },
      ],
      { duration: 700 + i * 40, easing: 'cubic-bezier(.3,.7,.4,1)' },
    ).onfinish = () => b.remove();
  }
  setTimeout(() => {
    const el = $('gold');
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }, reduced ? 0 : 700);
}

// ── dialogs ──
function openDialog(html, onClose) {
  const d = $('dialog');
  $('dlgCard').innerHTML = html;
  d.hidden = false;
  d._close = onClose;
  $('tour').hidden = true;
  const first = d.querySelector('button');
  if (first) first.focus();
}
function closeDialog() {
  const d = $('dialog');
  d.hidden = true;
  const f = d._close;
  d._close = null;
  if (S.tour != null) $('tour').hidden = false;
  if (f) f();
}

function reveal(p, sq) {
  const r = p.rarity ? DATA.rarityColor[p.rarity] : '#1C1612';
  let body = '';
  let buttons = '';
  if (p.type === 'item') {
    const it = items.get(p.itemId);
    const cur = S.equipped[it.slot] && items.get(S.equipped[it.slot]);
    body = `<p><span class="rar" style="background:${r}">${it.rarity}</span></p><p><b>${esc(it.perk)}</b></p>${cur ? `<p style="font-size:14px">Replaces your ${esc(cur.name)} (${esc(cur.perk)}).</p>` : ''}`;
    buttons = `<button class="btn" data-dlg="equip">Equip now</button><button class="btn ghost" data-dlg="keep">Keep in the armory</button>`;
  } else if (p.type === 'gate') {
    body = `<p>${esc(p.sub)}.</p>`;
    buttons = `<button class="btn" data-dlg="gate">Go to the ${esc(DATA.maps[S.map + 1].name)}</button><button class="btn ghost" data-dlg="keep">Stay here</button>`;
  } else {
    body = `<p>${esc(p.sub)}.</p>`;
    buttons = `<button class="btn" data-dlg="collect">Collect</button>`;
  }
  openDialog(
    `<div class="big glow" style="--r:${r}">${ICON(p.icon)}</div><h3 id="dlgTitle">${esc(p.label)}</h3>${body}<div class="row">${buttons}</div>`,
    null,
  );
  $('dlgCard').dataset.prize = JSON.stringify(p);
}

function baronDialog(o) {
  const p = o.s.prize;
  const r = p.rarity ? DATA.rarityColor[p.rarity] : '#1C1612';
  openDialog(
    `<div class="big" style="--r:${r}">${ICON(p.icon)}</div><h3 id="dlgTitle">A crown square</h3><p>Crown squares open for Barons. This one holds <b>${esc(p.label)}</b>${p.rarity ? ` (${p.rarity}, ${esc(p.sub)})` : ''}.</p><p>Barons also earn double gold, so every jump comes twice as fast.</p><div class="row"><button class="btn" data-dlg="become">Become a Baron</button><button class="btn ghost" data-dlg="keep">Not now</button></div>`,
    null,
  );
}

$('dlgCard').addEventListener('click', (e) => {
  const b = e.target.closest('[data-dlg]');
  if (!b) return;
  const what = b.dataset.dlg;
  const p = $('dlgCard').dataset.prize ? JSON.parse($('dlgCard').dataset.prize) : null;
  $('dlgCard').dataset.prize = '';
  if (what === 'equip') {
    const it = items.get(p.itemId);
    S.equipped[it.slot] = it.id;
    flash($('portrait'));
  }
  if (what === 'collect') {
    if (p.type === 'gold') {
      S.gold += p.amount;
      coinBurst(b, 10);
    }
    if (p.type === 'estate') S.rent += p.rent;
  }
  if (what === 'gate') {
    const next = DATA.maps[S.map + 1];
    S.opened.add(next.id);
    S.map += 1;
  }
  if (what === 'become') {
    $('baron').checked = true;
    S.baron = true;
    coinBurst(b, 16);
  }
  const wasTourJump = S.tour === 2 && (what === 'equip' || what === 'keep' || what === 'collect');
  closeDialog();
  render();
  if (wasTourJump) tourGo(3);
});

function flash(el) {
  if (reduced) return;
  el.animate([{ boxShadow: '0 0 0 0 #E4B842' }, { boxShadow: '0 0 0 8px #E4B842' }, { boxShadow: '0 0 0 0 #E4B842' }], { duration: 700 });
}

// ── tour ──
const TOUR = [
  { target: () => $('token'), text: 'This is your knight. It moves like the chess piece: two squares one way, then one to the side.', next: 'Next' },
  { target: () => $('boardwrap'), text: 'From here it can reach the three glowing squares. Each one holds a prize, and the dotted lines show the jump.', next: 'Next', paths: true },
  { target: () => [$('boardwrap'), $('jumps')], text: 'Your first jump is free. Pick a glowing square, on the board or in the list.', wait: true },
  { target: () => $('portrait').parentElement, text: 'Your knight is wearing it. Every item has a perk, and rarer items have bigger ones.', next: 'Next' },
  { target: () => $('train'), text: 'Training earns gold. Finish a session and come back: the glowing squares always show your next jumps.', next: 'Got it' },
];

function rectOf(t) {
  const els = Array.isArray(t) ? t : [t];
  const rs = els.map((e) => e.getBoundingClientRect());
  const l = Math.min(...rs.map((r) => r.left));
  const tp = Math.min(...rs.map((r) => r.top));
  const rt = Math.max(...rs.map((r) => r.right));
  const b = Math.max(...rs.map((r) => r.bottom));
  return { left: l - 8, top: tp - 8, width: rt - l + 16, height: b - tp + 16 };
}

function placeTour() {
  if (S.tour == null) return;
  const step = TOUR[S.tour];
  const r = rectOf(step.target());
  const spot = $('spot');
  Object.assign(spot.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  const b = $('bubble');
  const bw = b.offsetWidth;
  const bh = b.offsetHeight;
  let top = r.top + r.height + 12;
  if (top + bh > innerHeight - 8) top = r.top - bh - 12;
  if (top < 8) top = Math.min(innerHeight - bh - 8, r.top + 12);
  let left = Math.max(8, Math.min(innerWidth - bw - 8, r.left));
  b.style.top = top + 'px';
  b.style.left = left + 'px';
}

function tourGo(i) {
  S.tour = i;
  const tour = $('tour');
  if (i == null || i >= TOUR.length) {
    S.tour = null;
    tour.hidden = true;
    drawPaths();
    return;
  }
  const step = TOUR[i];
  tour.hidden = false;
  $('bubble').innerHTML = `<div class="step">Step ${i + 1} of ${TOUR.length}</div><p>${step.text}</p><div class="row"><button class="skip" data-tour="skip">Skip the tour</button>${step.next ? `<button class="btn" data-tour="next">${step.next}</button>` : ''}</div>`;
  const t = step.target();
  (Array.isArray(t) ? t[0] : t).scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  if (i === 0) $('paths').innerHTML = '';
  if (step.paths) drawPaths();
  setTimeout(placeTour, reduced ? 0 : 380);
  placeTour();
  const nb = $('bubble').querySelector('[data-tour=next]');
  if (nb) nb.focus();
}

$('bubble').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tour]');
  if (!b) return;
  tourGo(b.dataset.tour === 'skip' ? null : S.tour + 1);
});
addEventListener('resize', () => {
  placeToken();
  placeTour();
});
addEventListener('scroll', placeTour, { passive: true });

// ── controls ──
$('board').addEventListener('click', (e) => {
  const b = e.target.closest('.sq.lit');
  if (!b || (S.tour != null && S.tour < 2)) return;
  act(b.dataset.sq);
});
$('board').addEventListener('pointerover', (e) => {
  const b = e.target.closest('.sq.lit');
  setHot(b ? b.dataset.sq : null);
});
$('board').addEventListener('focusin', (e) => {
  const b = e.target.closest('.sq.lit');
  if (b) setHot(b.dataset.sq);
});
$('jumps').addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]');
  if (b && !(S.tour != null && S.tour < 2)) act(b.dataset.go);
});
$('jumps').addEventListener('pointerover', (e) => {
  const li = e.target.closest('.jump');
  setHot(li ? li.dataset.sq : null);
});
$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]');
  if (!b) return;
  S.map = Number(b.dataset.i);
  S.hot = null;
  render();
});
$('train').addEventListener('click', () => {
  const t = perkTotals();
  const earned = Math.round(DAY_GOLD * (1 + Math.min(100, t.all + (t.positions + t.endgames + t.openings + t.mastery) / 4) / 100) * (S.baron ? 2 : 1)) + Math.round(S.rent * (1 + t.rent / 100));
  S.gold += earned;
  coinBurst($('train'), S.baron ? 18 : 9);
  render();
  if (S.tour === 4) tourGo(null);
});
$('baron').addEventListener('change', (e) => {
  S.baron = e.target.checked;
  if (S.baron) coinBurst(e.target, 16);
  render();
});
$('restart').addEventListener('click', () => {
  fresh();
  render();
  tourGo(0);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('dialog').hidden) closeDialog();
});

// ── catalogue, perk scale, ranks, estates ──
$('catalogue').innerHTML = DATA.slots
  .map((slot) => {
    const list = DATA.items.filter((i) => i.slot === slot.id).sort((a, b) => RAR.indexOf(a.rarity) - RAR.indexOf(b.rarity));
    return `<div class="slotrow"><h3>${esc(slot.label)}</h3><div class="cells">${list
      .map((i) => `<div class="cell" style="--r:${DATA.rarityColor[i.rarity]}">${i.baron ? '<span class="baron">Baron</span>' : ''}<div class="ic">${ICON(i.icon)}</div><div><b>${esc(i.name)}</b><span>${esc(i.perk)}</span></div></div>`)
      .join('')}</div></div>`;
  })
  .join('');

$('scale').innerHTML = Object.entries(DATA.perkScale)
  .map(([kind, vals]) => {
    const max = vals[vals.length - 1];
    return `<div class="srow"><div>${PERK_ROW[kind]}</div><div class="bars">${vals.map((v, i) => `<div class="bar" style="--r:${DATA.rarityColor[RAR[i]]};--w:${(v / max) * 100}%"><span>${v}%</span></div>`).join('')}</div></div>`;
  })
  .join('') + `<div class="srow"><div></div><div class="bars">${RAR.map((r) => `<div style="font:700 11px 'JetBrains Mono',monospace;text-transform:uppercase">${r}</div>`).join('')}</div></div>`;

$('ranks').innerHTML = DATA.ranks
  .map((r, i) => `<div class="rank"><div class="ic">${r.badge}</div><div><b>${i + 1}. ${esc(r.name)}</b><span>${r.positions.toLocaleString('en-US')} positions, ${r.days} days trained</span><span>Title, badge and ${r.purse.toLocaleString('en-US')} gold</span></div></div>`)
  .join('');

$('estates').innerHTML = DATA.estates
  .map((e) => `<div class="rank"><div class="ic">${e.icon}</div><div><b>${esc(e.name)}</b><span>${e.rent} gold a day</span></div></div>`)
  .join('');

fresh();
render();
requestAnimationFrame(() => tourGo(0));
}
