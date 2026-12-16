// The ship, as a height grid. Used by both the server (zombies, hits) and the browser (movement, drawing).
export const WALL = 99, STEP = 0.42;
export const ROLES = ['welder', 'engineer', 'captain', 'manager', 'cook', 'diver'];
export const WEAPONS = ['bar', 'card', 'angle', 'bulb', 'weld', 'pipe', 'rfi', 'meet', 'oxy', 'bracket', 'flange'];
// how each thing flies when thrown: speed, size, bounce, how many it knocks over, fuse in seconds
export const FLING = { bar: { v: 19, r: .06, b: .25, n: 2 }, angle: { v: 23, r: .07, b: .22, n: 3 }, bulb: { v: 17, r: .09, b: .2, n: 5 }, pipe: { v: 13, r: .18, b: .35, n: 99, roll: 1 }, rfi: { v: 14, r: .13, b: .45, fuse: 2.6, hand: 1 }, meet: { v: 16, r: .08, b: .4, fuse: 1.7, touch: 1, hand: 1 },
  // brackets and flanges spin flat like shuriken: brackets stick in the wall, flanges bounce off it
  bracket: { v: 30, r: .06, b: 0, n: 2, hand: 1, flat: 1, g: .18, up: .25, stick: 1 }, flange: { v: 25, r: .06, b: .82, n: 6, hand: 1, flat: 1, g: .22, up: .3 } };
export const ZOMBIES = ['yard', 'subcon', 'class', 'hr', 'finance', 'boss'];

export class World {
  constructor(w, h, cell) {
    this.w = w; this.h = h; this.cell = cell;
    this.H = new Float32Array(w * h).fill(WALL);   // how high the thing standing in this cell is
    this.C = new Float32Array(w * h).fill(99);     // ceiling height, 99 = open sky
    this.R = new Int16Array(w * h).fill(-1);       // room number
    this.rooms = []; this.doors = []; this.props = []; this.lamps = []; this.items = []; this.starts = []; this.fires = []; this.hotRooms = []; this.sparks = [];
  }
  isHot(x, z) { if (this.hotRooms.length) return this.hotRooms.includes(this.roomAt(x, z)); for (const f of this.fires) if (Math.hypot(f.x - x, f.z - z) < 6) return true; return false; }
  cx(x) { return Math.floor(x / this.cell); }
  hAt(x, z) { const i = this.cx(x), j = this.cx(z); return i < 0 || j < 0 || i >= this.w || j >= this.h ? WALL : this.H[j * this.w + i]; }
  ceilAt(x, z) { const i = this.cx(x), j = this.cx(z); return i < 0 || j < 0 || i >= this.w || j >= this.h ? 99 : this.C[j * this.w + i]; }
  roomAt(x, z) { const i = this.cx(x), j = this.cx(z); return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : this.R[j * this.w + i]; }

  ground(x, z, r, feet) {
    const c = this.cell, i0 = this.cx(x - r), i1 = this.cx(x + r), j0 = this.cx(z - r), j1 = this.cx(z + r); let g = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (i < 0 || j < 0 || i >= this.w || j >= this.h) continue;
      const h = this.H[j * this.w + i]; if (h > feet + STEP || h <= g) continue;
      const dx = x - Math.max(i * c, Math.min(x, i * c + c)), dz = z - Math.max(j * c, Math.min(z, j * c + c));
      if (dx * dx + dz * dz < r * r * 0.8) g = h;
    }
    return g;
  }
  // Slide a circle through the grid. Returns [x, z].
  move(x, z, mx, mz, r, feet) {
    const n = Math.max(1, Math.ceil(Math.hypot(mx, mz) / 0.12));
    for (let s = 0; s < n; s++) { x += mx / n; z += mz / n; [x, z] = this.push(x, z, r, feet); }
    return [x, z];
  }
  push(x, z, r, feet) {
    const c = this.cell;
    for (let pass = 0; pass < 2; pass++) {   // flat faces first, then corners
      const i0 = this.cx(x - r), i1 = this.cx(x + r), j0 = this.cx(z - r), j1 = this.cx(z + r);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const h = i < 0 || j < 0 || i >= this.w || j >= this.h ? WALL : this.H[j * this.w + i];
        if (h <= feet + STEP) continue;
        const px = Math.max(i * c, Math.min(x, i * c + c)), pz = Math.max(j * c, Math.min(z, j * c + c));
        const dx = x - px, dz = z - pz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r || d2 === 0) continue;
        if (pass === 0 && dx !== 0 && dz !== 0) continue;
        const d = Math.sqrt(d2), k = (r - d) / d; x += dx * k; z += dz * k;
      }
    }
    return [x, z];
  }
  // Distance along a unit ray to the first solid thing.
  ray(ox, oy, oz, dx, dy, dz, max) {
    const c = this.cell; let i = this.cx(ox), j = this.cx(oz), t = 0;
    const si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1, ti = dx ? Math.abs(c / dx) : 1e9, tj = dz ? Math.abs(c / dz) : 1e9;
    let ni = dx ? ((dx > 0 ? (i + 1) * c - ox : ox - i * c) / Math.abs(dx)) : 1e9, nj = dz ? ((dz > 0 ? (j + 1) * c - oz : oz - j * c) / Math.abs(dz)) : 1e9;
    if (dy < 0) max = Math.min(max, -oy / dy);
    while (t < max) {
      const out = i < 0 || j < 0 || i >= this.w || j >= this.h; if (out) return Math.min(max, t + 60);
      const q = j * this.w + i, h = this.H[q], cl = this.C[q], t1 = Math.min(ni, nj, max), y0 = oy + dy * t, y1 = oy + dy * t1;
      if (h > 0) { if (y0 < h) return t; if (y1 < h) return (h - oy) / dy; }
      if (cl < 90) { if (y0 > cl + 0.01) return t; if (y1 > cl) return (cl - oy) / dy; }
      if (ni < nj) { t = ni; ni += ti; i += si; } else { t = nj; nj += tj; j += sj; }
    }
    return max;
  }
  los(x0, y0, z0, x1, y1, z1) { const d = Math.hypot(x1 - x0, y1 - y0, z1 - z0); if (d < 0.01) return true; return this.ray(x0, y0, z0, (x1 - x0) / d, (y1 - y0) / d, (z1 - z0) / d, d) >= d - 0.05; }

  // One step of a thrown thing s {k,x,y,z,vx,vy,vz}. Returns how hard it hit something.
  fling(s, dt) {
    const F = FLING[s.k], h = 1 / 180; let hit = 0; if (s.stuck) return 0; s.acc = (s.acc || 0) + dt;
    while (s.acc >= h) {
      s.acc -= h; s.vy -= 12 * (s.floor ? 1 : F.g ?? 1) * h; const nx = s.x + s.vx * h, nz = s.z + s.vz * h;
      if (this.hAt(nx + Math.sign(s.vx) * F.r, s.z) > s.y) { hit = Math.max(hit, Math.abs(s.vx)); s.vx *= -F.b; } else s.x = nx;
      if (this.hAt(s.x, nz + Math.sign(s.vz) * F.r) > s.y) { hit = Math.max(hit, Math.abs(s.vz)); s.vz *= -F.b; } else s.z = nz;
      if (F.stick && hit > 4) { s.stuck = s.floor = true; s.vx = s.vy = s.vz = 0; return hit; }
      s.y += s.vy * h; const g = this.hAt(s.x, s.z), f = g < s.y + .35 ? g : 0, c = this.ceilAt(s.x, s.z);
      if (s.y < f + F.r) { s.y = f + F.r; hit = Math.max(hit, -s.vy); s.vy = s.vy < -1.5 ? -s.vy * F.b : 0; const k = F.roll ? .9953 : F.fuse ? .9916 : .976; s.vx *= k; s.vz *= k; s.floor = true; } else if (c < 90 && s.y > c - F.r) { s.y = c - F.r; s.vy = -Math.abs(s.vy) * .3; }
    }
    return hit;
  }

  // ---- where zombies can walk
  prepare() {
    const { w, h, H } = this, N = w * h, nav = this.nav = new Uint8Array(N);
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
      const q = j * w + i; if (H[q] > STEP) continue;
      if (H[q - 1] > STEP || H[q + 1] > STEP || H[q - w] > STEP || H[q + w] > STEP) continue; nav[q] = 1;
    }
    const lab = new Int32Array(N), st = new Int32Array(N); let best = 0, bn = 0, L = 0;
    for (let s = 0; s < N; s++) if (nav[s] && !lab[s]) {
      let a = 0, b = 0; st[b++] = s; lab[s] = ++L;
      while (a < b) { const q = st[a++]; for (const k of [q - 1, q + 1, q - w, q + w]) if (nav[k] && !lab[k]) { lab[k] = L; st[b++] = k; } }
      if (b > bn) { bn = b; best = L; }
    }
    this.open = []; for (let q = 0; q < N; q++) { if (lab[q] !== best) nav[q] = 0; else this.open.push(q); }
    this.dist = new Int32Array(N); this.buckets = Array.from({ length: 8 }, () => []);
    return this;
  }
  center(q) { return [(q % this.w + 0.5) * this.cell, (Math.floor(q / this.w) + 0.5) * this.cell]; }
  flow(points) {
    const { w, h, nav, dist, buckets: B } = this; dist.fill(1e9); for (const b of B) b.length = 0;
    for (const [x, z] of points) {
      const ci = this.cx(x), cj = this.cx(z); let found = false;
      for (let r = 0; r <= 8 && !found; r++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (i < 0 || j < 0 || i >= w || j >= h || Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        const q = j * w + i; if (nav[q]) { if (dist[q] !== 0) { dist[q] = 0; B[0].push(q); } found = true; }
      }
    }
    let d = 0, idle = 0;
    while (idle < 8) {
      const b = B[d & 7]; if (!b.length) { d++; idle++; continue; } idle = 0;
      for (let n = 0; n < b.length; n++) {
        const q = b[n]; if (dist[q] !== d) continue;
        const L = nav[q - 1], R = nav[q + 1], U = nav[q - w], D = nav[q + w];
        const go = (k, c) => { if (nav[k] && dist[k] > d + c) { dist[k] = d + c; B[(d + c) & 7].push(k); } };
        go(q - 1, 5); go(q + 1, 5); go(q - w, 5); go(q + w, 5);
        if (L && U) go(q - 1 - w, 7); if (R && U) go(q + 1 - w, 7); if (L && D) go(q - 1 + w, 7); if (R && D) go(q + 1 + w, 7);
      }
      b.length = 0; d++;
    }
  }
  // Aim a few cells downhill from (x, z)
  next(x, z) {
    const { w, dist, nav } = this; let q = this.cx(z) * w + this.cx(x);
    if (!(dist[q] < 1e9)) { let bd = 1e9, bq = -1; for (let r = 1; r < 5 && bq < 0; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const k = q + j * w + i; if (k >= 0 && k < dist.length && dist[k] < 1e9) { const c = this.center(k), e = Math.hypot(c[0] - x, c[1] - z) * 20 + dist[k] * 0.6; if (e < bd) { bd = e; bq = k; } } } if (bq < 0) return null; return this.center(bq); }
    let aim = q;
    for (let s = 0; s < 5; s++) {
      let b = q; for (const o of [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1]) { const k = q + o; if (nav[k] && dist[k] < dist[b]) { if (Math.abs(o) !== 1 && Math.abs(o) !== w) { const oi = ((o + w + 1) % w) - 1; if (!nav[q + oi] || !nav[q + o - oi]) continue; } b = k; } }
      if (b === q || !this.clear(x, z, b)) break; q = aim = b;
    }
    return this.center(aim);
  }
  clear(x, z, q) { const [a, b] = this.center(q), n = Math.ceil(Math.hypot(a - x, b - z) / 0.08); for (let i = 1; i < n; i++) if (!this.nav[this.cx(z + (b - z) * i / n) * this.w + this.cx(x + (a - x) * i / n)]) return false; return true; }
  randomSpot(rnd = Math.random) { return this.center(this.open[Math.floor(rnd() * this.open.length)]); }
  // Evenly scattered spots for maps that have none of their own
  scatter(n) {
    const out = [this.center(this.open[Math.floor(this.open.length / 2)])]; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    while (out.length < n) { let b = null, bd = -1; for (let k = 0; k < 60; k++) { const p = this.randomSpot(rnd); let d = 1e9; for (const o of out) d = Math.min(d, Math.hypot(o[0] - p[0], o[1] - p[1])); if (d > bd) { bd = d; b = p; } } out.push(b); }
    return out;
  }
  autofill() {
    const area = this.open.length * this.cell * this.cell;
    if (!this.lamps.length) for (const [x, z] of this.scatter(Math.max(6, Math.min(220, Math.round(area / 16))))) { const k = this.lamps.length; this.lamps.push({ x, z, y: 2.3, r: 8, c: k % 5 === 3 ? [1, .25, .12] : [1, .86, .66], i: .62, m: [0, 1, 3, 0, 2, 3, 1][k % 7], stand: 1 }); }
    if (!this.fires.length) this.scatter(9).filter((_, k) => k % 2).forEach(([x, z]) => { this.fires.push({ x, z, y: .95, t: 'drum' }); this.lamps.push({ x, z, y: 1.7, r: 7, c: [1, .45, .12], i: 1.7, m: 1, bare: 1 }); });
    if (!this.items.length) { const kinds = ['angle', 'med', 'weld', 'cash', 'ammo', 'pipe', 'med', 'bulb', 'coffee', 'rfi', 'ammo', 'cash', 'meet', 'oxy', 'med', 'ammo', 'bracket', 'angle', 'rfi', 'flange']; this.scatter(Math.max(10, Math.min(40, Math.round(area / 45)))).forEach(([x, z], k) => this.items.push({ k: kinds[k % kinds.length], x, z })); }
    if (!this.starts.length) this.starts = this.scatter(8);
    return this;
  }
}

// ---------------------------------------------------------------- the built-in ship
export const SHIP = { L: 97, B: 21, mid: 10.5 };
export const hullHalf = x => { if (x < 4) return 10 - ((4 - x) / 4) ** 2 * 2; if (x <= 70) return 10; const t = Math.min(1, (x - 70) / 26); return 10 * Math.sqrt(Math.max(0, 1 - t ** 2.2)); };

export function buildShip() {
  const c = 0.25, W = new World(SHIP.L / c, SHIP.B / c, c); W.builtin = true;
  const room = (n, x0, x1, z0, z1, h, style) => {
    const id = W.rooms.length; W.rooms.push({ id, n, x0, x1, z0, z1, h, style });
    for (let j = z0 / c; j < z1 / c; j++) for (let i = x0 / c; i < x1 / c; i++) { const q = j * W.w + i; W.H[q] = 0; W.C[q] = h; W.R[q] = id; } return id;
  };
  const deck = (n, x0, x1) => { const id = W.rooms.length; W.rooms.push({ id, n, x0, x1, z0: .5, z1: 20.5, h: 99, style: 'deck' });
    for (let i = x0 / c; i < x1 / c; i++) { const hw = Math.min(hullHalf(i * c), hullHalf(i * c + c)) - .15; for (let j = 0; j < W.h; j++) if (Math.abs((j + .5) * c - SHIP.mid) < hw - .12) { const q = j * W.w + i; W.H[q] = 0; W.C[q] = 99; W.R[q] = id; } } };
  deck('Aft mooring deck', 1, 10); deck('Foredeck', 58.25, 95);
  room('Port passage', 10.25, 58, 4.25, 6.25, 2.5, 'pass'); room('Starboard passage', 10.25, 58, 14.75, 16.75, 2.5, 'pass');
  room('Mess', 10.25, 21, 6.5, 14.5, 2.8, 'mess'); room('Engine room', 21.25, 41, 6.5, 14.5, 6, 'engine');
  room('Control room', 41.25, 48, 6.5, 14.5, 2.7, 'control'); room('Design review', 48.25, 58, 6.5, 14.5, 2.8, 'review');
  const P = [['Cabin 1', 10.25, 14.5, 'cabin'], ['Cabin 2', 14.75, 19, 'cabin'], ['Laundry', 19.25, 24, 'wet'], ['Sick bay', 24.25, 31, 'sick'], ['Cabin 3', 31.25, 35.5, 'cabin'], ['Cabin 4', 35.75, 40, 'cabin'], ['Paint store', 40.25, 47, 'store'], ["Captain's cabin", 47.25, 58, 'captain']];
  const S = [['Dry store', 10.25, 17, 'store'], ['Workshop', 17.25, 29, 'work'], ['Pump room', 29.25, 38, 'engine'], ['Electrical', 38.25, 45, 'control'], ['Survey office', 45.25, 51, 'review'], ['Lockers', 51.25, 58, 'wet']];
  for (const [n, a, b, s] of P) room(n, a, b, .75, 4, 2.5, s); for (const [n, a, b, s] of S) room(n, a, b, 17, 20.25, 2.5, s);
  const door = (x0, x1, z0, z1, label) => { W.doors.push({ x0, x1, z0, z1, label }); for (let j = z0 / c; j < z1 / c; j++) for (let i = x0 / c; i < x1 / c; i++) { const q = j * W.w + i; W.H[q] = 0; W.C[q] = 2.1; } };
  const dz = (x, z, label) => door(x, x + 1.25, z, z + .25, label), dx = (x, z, label) => door(x, x + .25, z, z + 1.25, label);
  for (const [n, a, b] of P) dz(Math.round((a + b) / 2 * 4) / 4 - .5, 4, n); for (const [n, a, b] of S) dz(Math.round((a + b) / 2 * 4) / 4 - .5, 16.75, n);
  dz(44, 16.75, 'Electrical');
  for (const [x, n] of [[18.5, 'Mess'], [22, 'Engine room'], [39, 'Engine room'], [43.5, 'Control room'], [49, 'Design review'], [56, 'Design review']]) { dz(x, 6.25, n); dz(x, 14.5, n); }
  dx(21, 9.75, 'Engine room'); dx(41, 9.75, 'Control room'); dx(48, 9.75, 'Design review');
  dx(10, 4.5, 'Port passage'); dx(10, 15, 'Starboard passage'); dx(58, 4.5, 'Port passage'); dx(58, 15, 'Starboard passage'); dx(10, 9.75, 'Mess'); dx(58, 9.75, 'Design review');

  const put = (t, x0, x1, z0, z1, h, o = {}) => { W.props.push({ t, x0, x1, z0, z1, h, ...o }); if (o.ghost) return; for (let j = Math.floor(z0 / c + .3); j < Math.ceil(z1 / c - .3); j++) for (let i = Math.floor(x0 / c + .3); i < Math.ceil(x1 / c - .3); i++) { const q = j * W.w + i; if (q >= 0 && W.H[q] < h) W.H[q] = h; } };
  // engine room
  for (const z of [7.75, 11.5]) { put('engine', 24.5, 33.25, z, z + 1.75, 2.6); put('genset', 35.5, 38.25, z, z + 1.75, 1.7); }
  put('hourglass', 22.5, 23.5, 10, 11, 2.6, { big: 1 }); put('hourglass', 39.25, 40.25, 12, 13, 2.6, { big: 1 }); put('hourglass', 33.5, 34.25, 18.5, 19.25, 1.6);
  put('drum', 34, 34.75, 7, 7.75, .95); put('drum', 34, 34.75, 13.25, 14, .95); put('drum', 29.75, 30.5, 19.25, 20, .95); W.hotRooms = [W.rooms.find(r => r.n === 'Engine room').id, W.rooms.find(r => r.n === 'Pump room').id];
  for (const [x, z] of [[34.375, 7.375], [34.375, 13.625], [30.125, 19.625]]) W.fires.push({ x, z, y: .95, t: 'drum' });
  for (const [x, s] of [[24.5, 0], [28.75, 0], [33, 0], [37.5, 0], [24.5, 1], [28.75, 1], [33, 1], [37.5, 1]]) W.fires.push({ x, z: s ? 14.32 : 6.68, y: 1.95, t: 'torch' });
  // mess
  for (const x of [11.75, 14.25]) put('table', x, x + 1, 7.75, 11, .8); put('counter', 11, 17.5, 13.5, 14.5, 1); put('fridge', 10.25, 11, 13.5, 14.5, 1.9); put('coffee', 17.5, 18.25, 13.75, 14.5, 1.5);
  put('table', 16.75, 17.75, 7.75, 11, .8);
  // control room + review
  put('console', 42.75, 46.5, 9.25, 10.25, 1.1); put('console', 42.75, 46.5, 11.25, 12.25, 1.1); put('cabinet', 45.5, 48, 6.5, 7, 2);
  put('meeting', 50.5, 55.25, 9.5, 11.5, .8); put('screen', 48.25, 48.5, 11.6, 14.2, 2.4); put('cabinet', 51.25, 54.25, 6.5, 7, 1.2);
  // cabins
  for (const [x] of [[10.25], [14.75], [31.25], [35.75]]) { put('bunk', x, x + 1, .75, 2.75, 1.7); put('desk', x + 2.5, x + 4.25, .75, 1.25, .8); }
  put('bunk', 47.25, 48.25, .75, 2.75, .7); put('desk', 51, 53, .75, 1.5, .8); put('sofa', 55.25, 57.5, .75, 1.5, .7); put('cabinet', 49, 50.25, .75, 1.25, 2);
  for (const x of [19.25, 20.25, 21.25]) put('washer', x, x + .75, .75, 1.5, 1);
  put('gurney', 25, 27, 1.25, 2, .8); put('gurney', 28.5, 30.5, 1.25, 2, .8); put('cabinet', 24.25, 24.75, 2.5, 4, 2);
  put('shelf', 40.25, 43, .75, 1.25, 2.1, { k: 'paint' }); put('barrels', 45.5, 47, .75, 2.25, 1);
  // starboard
  put('shelf', 10.25, 13, 19.75, 20.25, 2.1, { k: 'food' }); put('crate', 15.5, 16.75, 19, 20.25, 1.25);
  put('bench', 17.75, 21.25, 19.5, 20.25, .95); put('bench', 24.5, 28.5, 19.5, 20.25, .95); put('lathe', 22, 23.75, 18.75, 19.5, 1.2);
  for (const x of [30, 32.25, 35.75]) put('pump', x, x + 1.25, 18.5, 19.75, 1.2); for (const x of [38.75, 40]) put('cabinet', x, x + 1, 19.75, 20.25, 2.1); put('cabinet', 41.5, 43.5, 19.75, 20.25, 2.1);
  put('desk', 46, 48, 19.5, 20.25, .8); put('desk', 49, 51, 19.5, 20.25, .8); put('lockers', 51.5, 53.5, 19.75, 20.25, 2); put('lockers', 55.5, 58, 19.75, 20.25, 2); put('bench2', 55.5, 57, 18, 18.5, .5);
  put('extinguishers', 30, 30.25, 4.25, 4.5, 1, { ghost: 1 }); put('extinguishers', 47, 47.25, 16.5, 16.75, 1, { ghost: 1 });
  // aft deck
  put('winch', 3.5, 5.5, 6, 8, 1.3); put('winch', 3.5, 5.5, 13, 15, 1.3); put('crate', 7, 8.25, 9.75, 11, 1); for (const z of [4, 17]) put('bollard', 2.5, 3.25, z - .5, z + .25, .7); put('reel', 7, 8.5, 17.5, 19, 1.6); put('pallet', 6.5, 7.75, 2.25, 3.5, .9);
  // foredeck
  const box = (x, z, k, up) => put('container', x, x + 6, z, z + 2.5, 2.6, { k, up });
  box(61.5, 2, 0, 1); box(61.5, 7, 1); box(61.5, 11.5, 2, 4); box(61.5, 16.5, 3);
  box(70.5, 4, 2); box(70.5, 9.25, 4, 0); box(70.5, 14.5, 1);
  put('crate', 79, 80.25, 6.5, 7.75, 1); put('crate', 79, 80.25, 7.75, 9, 1.25); put('pallet', 79.5, 80.75, 13, 14.25, .9); put('barrels', 68.25, 69.5, 18.25, 19.5, 1);
  put('crane', 83.25, 85.25, 9.5, 11.5, 5); put('winch', 88.5, 90, 7.5, 9, 1.2); put('winch', 88.5, 90, 12, 13.5, 1.2); put('hatch', 80.5, 82, 3.75, 5.25, .6); put('bollard', 86, 86.75, 5, 5.75, .7); put('bollard', 86, 86.75, 15.25, 16, .7);

  // still under construction
  put('plates', 80.5, 83, 15.5, 17, .5); put('profiles', 70.5, 76.5, 2.25, 3.25, .5); put('barrier', 68.25, 69.5, 5.25, 6.5, 1); put('gas', 17.25, 18, 17.25, 18, 1.5); put('toolbox', 20.25, 21, 7.25, 8, .95); put('plates', 6, 8, 13.75, 15, .4); put('gas', 60, 60.75, 1.25, 2, 1.5); put('toolbox', 77.5, 78.5, 17, 17.75, .95); put('profiles', 41.5, 44.5, 13.5, 14.25, .45);
  const gh = { ghost: 1 }; for (const [x0, x1, z0, z1, h] of [[58.35, 59.6, .9, 4.2, 6], [58.35, 59.6, 6.3, 9.3, 6], [58.35, 59.6, 11.5, 14.6, 6], [58.35, 59.6, 16.7, 20, 6], [25, 30.5, 6.55, 7.55, 4.4], [28, 33, 13.45, 14.45, 4.4], [8.6, 9.9, 6, 9.2, 4.2]]) put('scaffold', x0, x1, z0, z1, h, gh);
  for (const [x, z, s] of [[26.5, 4.5, 1], [46, 16.5, -1], [12.3, 16.5, -1], [53.2, 4.5, 1], [60.9, 9.6, 1]]) put('ladder', x, x + .5, z, z + .1, 2.4, { ghost: 1, s });
  for (const [x0, x1, z] of [[11, 29, 5.9], [33, 56, 5.8], [12, 37, 15.1], [40, 57, 15.2]]) put('hose', x0, x1, z, z + .1, .05, gh); for (const [x, z, y] of [[15.5, 5.2, 2.5], [23.3, 15.8, 2.5], [38.6, 5.4, 2.5], [51, 15.6, 2.5], [44.6, 10.6, 2.7], [13, 9, 2.8], [53, 9.4, 2.8], [35.5, 10.2, 6], [24, 8.6, 6]]) put('dangle', x, x + .2, z, z + .2, y, gh);
  for (const [x0, x1, z0, z1, h, r] of [[17, 18.6, 4.6, 5.9, 2.5, 0], [30.5, 32, 15.1, 16.4, 2.5, 0], [45.6, 47.2, 4.6, 5.9, 2.5, 0], [52.5, 54.5, 11.8, 13.6, 2.8, 0], [15, 17, 11.5, 13, 2.8, 0]]) put('noceiling', x0, x1, z0, z1, h, gh);
  for (const [x0, x1, z, s] of [[19.4, 21.2, 6.24, -1], [35.8, 38.2, 14.76, 1], [51.5, 53.5, 6.24, -1]]) put('tarp', x0, x1, z, z + .05, 2.4, { ghost: 1, s });
  W.sparks = [[59, 4.4, 2.6], [29.5, 2.4, 7], [34, 2.3, 15.2], [52.6, 2.2, 5.4], [74, 2.7, 10.4], [9.2, 4.3, 7.4]].map(([x, y, z]) => ({ x, y, z }));
  const lamp = (x, z, y, c, i, r, m = 0, w = 0) => W.lamps.push({ x, z, y, c, i, r, m, w });
  const warm = [1, .86, .62], cool = [.75, .92, 1], red = [1, .16, .07], green = [.45, 1, .6];
  for (let x = 13, k = 0; x < 57; x += 5.5, k++) { const a = [0, 1, 3, 0, 2, 1, 3, 0][k], b = [1, 3, 2, 0, 1, 3, 0, 1][k]; lamp(x, 5.25, 2.44, a === 2 ? red : warm, a === 2 ? 1.4 : .72, 6.2, a); lamp(x, 15.75, 2.44, b === 2 ? red : warm, b === 2 ? 1.4 : .72, 6.2, b); }
  for (const R of W.rooms) if (R.z1 <= 4 || R.z0 >= 17) { const w = R.x1 - R.x0, n = w > 8 ? 2 : 1; for (let k = 0; k < n; k++) lamp(R.x0 + w * (k + .5) / n, (R.z0 + R.z1) / 2, R.h - .06, { sick: green, control: green, wet: cool, review: cool }[R.style] || warm, .95, 6, /Cabin 4|Dry|Pump/.test(R.n) || (n === 2 && k) ? 3 : /Cabin 2|Laundry|Survey|Sick/.test(R.n) ? 1 : 0); }
  lamp(13, 10.5, 2.74, warm, .85, 8); lamp(18, 10.5, 2.74, warm, 1.1, 8, 1); lamp(29, 7.1, 4.4, red, 1.2, 9, 2, 1); lamp(36.5, 13.9, 4.4, red, 1.2, 9, 2, 1); lamp(23, 13.9, 4.4, warm, 1, 8, 3, 1);
  lamp(43, 10.5, 2.64, green, 1.1, 7); lamp(46.5, 10.5, 2.64, cool, 1, 7, 1); lamp(51, 10.5, 2.74, cool, 1.15, 8); lamp(55.5, 10.5, 2.74, cool, 1, 8, 1);
  for (const f of W.fires) W.lamps.push({ x: f.x, z: f.t === 'torch' ? f.z + (f.z < 10 ? .25 : -.25) : f.z, y: f.y + .45, c: [1, .42, .1], i: f.t === 'torch' ? .8 : 1.2, r: f.t === 'torch' ? 5.5 : 7, m: 1, bare: 1 });
  for (const [x, z, m] of [[58.6, 8, 0], [58.6, 13, 1], [9.6, 8, 0], [9.6, 13, 3]]) lamp(x, z, 4.2, [1, .74, .4], 1.7, 11, m, 1);
  for (const [x, z, m] of [[69, 10.5, 1], [84.2, 8.8, 0], [84.2, 12.2, 0]]) lamp(x, z, 5, [1, .8, .52], 2, 13, m, 1);
  lamp(92, 10.5, 2.2, red, 1.4, 7, 2, 1);
  for (const [x, z, i, m] of [[31.2, 4.6, 1.1, 0], [50.2, 16.4, 1.1, 1], [78.2, 14.8, 1.8, 0], [62, 15.4, 1.6, 1], [6, 11.8, 1.6, 0], [37.4, 3.4, 1.1, 1], [40.2, 8.4, 1, 0]]) W.lamps.push({ x, z, y: 1.75, r: 8.5, c: [1, .9, .66], i, m, stand: 1 });

  for (const [k, x, z] of [['angle', 23, 18], ['angle', 69, 8.2], ['weld', 35, 10.5], ['weld', 19, 18.5], ['bulb', 44, 2.6], ['bulb', 72, 12.8], ['pipe', 57, 10.5], ['pipe', 87, 10.5], ['med', 27.6, 3.2], ['med', 30.2, 3.2], ['med', 69, 13.2], ['med', 5.5, 10.5], ['med', 47.2, 13.8], ['coffee', 18.8, 12.6], ['coffee', 54, 2.6], ['cash', 29, 10.5], ['cash', 39.8, 10.4], ['cash', 49.5, 18.4], ['cash', 78, 6], ['cash', 5, 17.5], ['ammo', 41.5, 18.5], ['ammo', 60, 10.5], ['ammo', 78, 15.5], ['ammo', 12.8, 2.8], ['ammo', 7.5, 5.2], ['ammo', 33.4, 2.9], ['ammo', 22, 8.5], ['oxy', 32, 17.8], ['oxy', 64.5, 10.3], ['oxy', 42.2, 8], ['bracket', 25.5, 18.6], ['bracket', 12, 15.6], ['bracket', 78.6, 11.2], ['bracket', 52, 12.6], ['flange', 36.4, 17.8], ['flange', 69, 16], ['flange', 28.5, 5.3], ['flange', 16, 9.4], ['rfi', 46.8, 8], ['rfi', 20, 5.2], ['rfi', 73.5, 8], ['rfi', 9, 11.8], ['rfi', 36.6, 15.8], ['meet', 55, 12.4], ['meet', 13.6, 5.2], ['meet', 81.5, 12.4], ['meet', 33, 4.9], ['meet', 47.4, 19]]) W.items.push({ k, x, z });
  W.starts = [[49.2, 8.6], [53, 8.4], [55.8, 8.4], [50, 12.8], [53, 13], [56.2, 13], [57, 8], [49.4, 13.6]];
  W.teamStarts = [[[8, 7.5], [9, 12.5], [6.4, 4.4], [8.9, 16], [6, 16]], [[86.5, 8.5], [86.5, 12.5], [83, 14], [82.5, 7], [88, 10.5]]];
  return W.prepare();
}

// ---------------------------------------------------------------- maps made by the importer
export function readMap(buf) {          // ArrayBuffer -> {head, world, pos, col}
  const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x315a5652) throw new Error('Not a ship map file');
  const n = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  if (!(head.w > 4 && head.h > 4 && head.w * head.h <= 6e6 && head.cell > .05)) throw new Error('Bad map size');
  let o = 8 + n; const W = new World(head.w, head.h, head.cell), g = new Uint8Array(buf, o, head.w * head.h); o = (o + g.length + 3) & ~3;
  for (let q = 0; q < g.length; q++) W.H[q] = g[q] === 255 ? WALL : g[q] / 20;
  W.name = head.name; W.prepare(); if (W.open.length < 60) throw new Error('This map has almost no walkable floor'); W.autofill();
  const pos = new Uint16Array(buf, o, head.tris * 9); o = (o + head.tris * 18 + 3) & ~3; const col = new Uint8Array(buf, o, head.tris * 3);
  return { head, world: W, pos, col };
}
