// Shipbuilding game server. Start with:  node server.js
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { fileURLToPath } from 'node:url'; import { WebSocketServer } from 'ws';
import { buildShip, readMap, ROLES, WEAPONS, ZOMBIES, FLING } from './shared/world.js';

const DIR = path.dirname(fileURLToPath(import.meta.url)), PUB = path.join(DIR, 'public'), MAPS = path.join(DIR, 'maps');
let CFG; try { CFG = JSON.parse(fs.readFileSync(path.join(DIR, 'config.json'), 'utf8')); } catch (e) { console.error('\n  config.json has a typo: ' + e.message + '\n  Fix it (often a missing comma) and start again.\n'); process.exit(1); }
CFG.weapons = { rfi: { name: 'Vendor RFI Bomb', damage: 200, perSecond: 1.2, range: 60, spread: 0, pellets: 1, ammo: 2, max: 9, knock: 11 }, meet: { name: 'Meeting Request', damage: 45, perSecond: 1.2, range: 60, spread: 0, pellets: 1, ammo: 2, max: 9, knock: 6 },
  oxy: { name: 'Oxy Torch', damage: 7, perSecond: 14, range: 8.5, spread: 0.02, pellets: 1, ammo: 120, max: 360, knock: 0, burn: 18 }, bracket: { name: 'Bracket Shuriken', damage: 60, perSecond: 3.2, range: 60, spread: 0, pellets: 1, ammo: 8, max: 40, knock: 3 }, flange: { name: 'Flange Shuriken', damage: 85, perSecond: 1.8, range: 60, spread: 0, pellets: 1, ammo: 5, max: 25, knock: 6 }, ...CFG.weapons };
CFG.openingLine ??= 'No money, no time, no space.'; CFG.approvalLine ??= 'We need your approval';
const THROWN = { bar: 85, angle: 95, bulb: 170, pipe: 210 }, CODE = String(CFG.joinCode || '').trim(); delete CFG.joinCode;
const PORT = +process.env.PORT || CFG.port || 3000, W = CFG.weapons;
fs.mkdirSync(MAPS, { recursive: true });

// ---------------------------------------------------------------- web pages
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.txt': 'text/plain' };
const local = a => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(a);
const isHost = req => local(req.socket.remoteAddress) && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') && !req.headers['x-forwarded-for'];
const slug = s => String(s).normalize('NFKD').replace(/[^\w .-]/g, '').replace(/^[. ]+/, '').trim().slice(0, 60);
const mapList = () => fs.readdirSync(MAPS).filter(f => f.endsWith('.ship')).map(f => f.slice(0, -5));
const addresses = () => Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => `http://${a.address}:${PORT}`);

const web = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'); let p; try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache' }); res.end(body); };
  if (req.method === 'POST' && p === '/import') {
    if (!isHost(req) || req.headers.origin !== 'http://' + req.headers.host) return send(403, '{"error":"Maps can only be added on the computer running the game, at http://localhost"}');
    const name = slug(url.searchParams.get('name')), parts = []; let size = 0; if (!name) return send(400, '{"error":"The map needs a name"}');
    req.on('data', d => { size += d.length; if (size > 4e8) { send(413, '{"error":"That map is too big"}'); req.destroy(); } else parts.push(d); });
    req.on('end', () => { if (size > 4e8) return; const b = Buffer.concat(parts); try { readMap(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); fs.writeFileSync(path.join(MAPS, name + '.ship'), b); for (const q of players.values()) sendTo(q, lobby()); send(200, JSON.stringify({ ok: 1, name })); } catch (e) { send(400, JSON.stringify({ error: e.message })); } });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, '');
  if (p === '/config') return send(200, JSON.stringify({ ...CFG, urls: isHost(req) || addresses().includes('http://' + req.headers.host) ? addresses() : [], local: isHost(req), needCode: !!CODE && !isHost(req) }));
  if (p === '/') p = '/index.html'; if (p === '/import') p = '/import.html';
  let root = PUB, rel = p; if (p.startsWith('/shared/')) { root = path.join(DIR, 'shared'); rel = p.slice(7); } else if (p.startsWith('/maps/')) { if (CODE && !isHost(req) && req.headers['x-code'] !== CODE) return send(403, ''); root = MAPS; rel = p.slice(5); }
  const f = path.join(root, path.normalize(rel)); if (!f.startsWith(root + path.sep)) return send(403, '');
  fs.stat(f, (e, s) => { if (e || !s.isFile()) return send(404, 'Not found', 'text/plain'); res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Content-Length': s.size, 'Cache-Control': 'no-cache' }); if (req.method === 'HEAD') return res.end(); fs.createReadStream(f).pipe(res); });
});

// ---------------------------------------------------------------- game state
const players = new Map(), zombies = new Map(), shots = new Map(), flung = new Map(), drops = new Map();
let world = buildShip(), G = { phase: 'lobby', mode: 'coop', map: '', level: 1, wave: 0, left: 0, next: 0, over: 0, teams: [0, 0], heat: 20, days: 0, rate: 1, late: false }, items = [], nid = 1, now = 0, flowT = 0, spawnT = 0, queue = [], sayT = 6;
const R = (a = 1, b = 0) => b + Math.random() * (a - b), pick = a => a[Math.floor(Math.random() * a.length)], r2 = v => Math.round(v * 100) / 100;
const sendTo = (p, m) => { if (p.ws.readyState === 1 && p.ws.bufferedAmount < 2e6) p.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
const all = m => { const s = JSON.stringify(m); for (const p of players.values()) sendTo(p, s); };
const captain = () => [...players.values()][0];
const alive = () => [...players.values()].filter(p => p.in && p.hp > 0);
const lobby = () => ({ t: 'lobby', g: { phase: G.phase, mode: G.mode, map: G.map, level: G.level, wave: G.wave, teams: G.teams }, maps: mapList(), cap: captain()?.id, p: [...players.values()].map(p => ({ id: p.id, n: p.name, r: p.role, tm: p.team, k: p.kills, d: p.deaths, z: p.zk, pts: p.pts, in: p.in })) });
let lobT = 0; const lobbySoon = () => { if (!lobT) lobT = setTimeout(() => { lobT = 0; all(lobby()); }, 60); };
const feed = (a, b, how, kind) => all({ t: 'feed', a, b, how, kind });

function loadWorld(name) {
  if (!name) return buildShip();
  if (!mapList().includes(name)) throw new Error('No such map'); const b = fs.readFileSync(path.join(MAPS, name + '.ship')); return readMap(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)).world;
}
function arm(p) { p.hp = 100; p.w = 'card'; p.guns = { bar: -1, card: -1, rfi: 2, meet: 2, bracket: 5 }; p.cool = {}; p.buff = 0; }
function place(p) {
  let s; if (G.mode === 'teams' && world.teamStarts) s = pick(world.teamStarts[p.team]);
  else if (G.mode === 'coop') { const a = alive().filter(q => q !== p); s = pick(world.starts); if (a.length && G.wave > 1) { const b = pick(a); s = [b.x, b.z]; } }
  else { let bd = -1; for (let k = 0; k < 24; k++) { const c = world.randomSpot(); let d = 60; for (const q of alive()) if (q !== p) d = Math.min(d, Math.hypot(q.x - c[0], q.z - c[1])); if (d > bd) { bd = d; s = c; } } }
  [p.x, p.z] = s; p.y = world.ground(p.x, p.z, .2, .5); p.back = 0; p.safe = now + 2; p.warp = now; p.seq = (p.seq || 0) + 1;
}
function spawn(p) { arm(p); place(p); sendTo(p, { t: 'spawn', x: p.x, y: p.y, z: p.z, seq: p.seq, guns: p.guns }); }
function start() {
  try { world = loadWorld(G.map); } catch (e) { console.log('Map problem:', e.message); G.map = ''; world = buildShip(); }
  zombies.clear(); shots.clear(); flung.clear(); drops.clear(); queue = []; items = world.items.map((i, n) => ({ ...i, n, at: 0 }));
  Object.assign(G, { phase: 'play', wave: 0, left: 0, next: now + 5, over: 0, teams: [0, 0], heat: 20, days: G.mode === 'coop' ? CFG.daysPerWave : 420, rate: 1, late: false });
  for (const p of players.values()) Object.assign(p, { kills: 0, deaths: 0, zk: 0, pts: 0, hp: 0, in: true });
  all({ t: 'map', map: G.map, mode: G.mode }); for (const p of players.values()) { spawn(p); p.safe = now + (G.map ? 12 : 4); } all(lobby()); all({ t: 'items', i: items.map(i => [i.n, i.at > now ? 0 : 1]) });
}
function finish(title, sub) { if (G.over) return; G.over = now + 10; all({ t: 'over', title, sub, wave: G.wave }); all(lobby()); }
function toLobby() { G.phase = 'lobby'; G.over = 0; zombies.clear(); shots.clear(); flung.clear(); drops.clear(); queue = []; for (const p of players.values()) { p.in = false; p.hp = 0; } all(lobby()); all({ t: 'end' }); }

// ---------------------------------------------------------------- zombies
const KIND = { yard: { hp: 62, sp: 1.9, dmg: 10, r: .3, s: 1, pts: 10 }, subcon: { hp: 38, sp: 4.1, dmg: 6, r: .28, s: .95, pts: 15 }, class: { hp: 95, sp: 1.7, dmg: 14, r: .3, s: 1.04, pts: 20 }, hr: { hp: 75, sp: 2.5, dmg: 8, r: .28, s: .98, pts: 20 }, finance: { hp: 130, sp: 2, dmg: 12, r: .32, s: 1.06, pts: 25 }, boss: { hp: 1500, sp: 1.9, dmg: 34, r: .48, s: 1.75, pts: 250 } };
const PLANS = ['yard', 'class'], BILLS = ['subcon', 'finance'];
// who turns up: each project phase brings its own department
const CROWD = [{ yard: 1 }, { yard: 2, class: 3 }, { yard: 5, subcon: 2, class: 1 }, { subcon: 5, yard: 1, finance: 1 }, { yard: 3, subcon: 2, class: 1, hr: 1, finance: 1 }, { yard: 3, subcon: 4 }, { hr: 4, yard: 2, subcon: 1 }, { finance: 4, subcon: 2, hr: 1 }, { class: 3, yard: 3, subcon: 3 }, { yard: 2, subcon: 2, class: 2, hr: 2, finance: 2 }];
const recruit = w => { const c = CROWD[(w - 1) % CROWD.length], t = Object.values(c).reduce((a, b) => a + b); let r = Math.random() * t; for (const k in c) if ((r -= c[k]) < 0) return k; return 'yard'; };
const limit = () => Math.min(80, CFG.maxZombies || 36);
function startWave() {
  G.wave++; const n = Math.max(1, players.size), L = G.level, total = Math.round((5 + G.wave * 3.5 + (n - 1) * 3) * (.65 + L * .35)); queue = [];
  for (let i = 0; i < total; i++) queue.push(recruit(G.wave));
  if (G.wave % 5 === 0) for (let i = 0; i < Math.ceil(G.wave / 10); i++) queue.splice(Math.floor(total / 3), 0, 'boss'); G.left = queue.length; G.days = CFG.daysPerWave + G.wave * 4; G.late = false;
  all({ t: 'wave', n: G.wave, boss: G.wave % 5 === 0, name: CFG.waves?.length ? CFG.waves[Math.min(G.wave, CFG.waves.length) - 1] : '' }); for (const p of players.values()) if (p.in && p.hp <= 0) spawn(p);
}
function addZombie(type) {
  const a = alive(); let s = null, best = -1;
  for (let k = 0; k < 40; k++) { const c = world.randomSpot(); let d = 1e9, seen = false; for (const p of a) { const e = Math.hypot(p.x - c[0], p.z - c[1]); d = Math.min(d, e); if (e < 28 && world.los(p.x, p.y + 1.6, p.z, c[0], 1.4, c[1])) seen = true; } const sc = (seen ? 0 : 100) + (d < 9 ? -200 : 0) - Math.abs(d - 18); if (best === -1 || sc > best) { best = sc; s = c; } }
  const k = KIND[type], tough = G.mode === 'coop' ? 1 + (G.wave - 1) * .09 : 1, id = 'z' + nid++;
  zombies.set(id, { id, type, x: s[0], z: s[1], yaw: R(6), hp: k.hp * tough, max: k.hp * tough, sp: k.sp * R(1.15, .85) * (.9 + G.level * .1), vx: 0, vz: 0, hit: 0, calm: 0, swing: 0, size: 1, rise: now + 1.1, cos: Math.floor(R(1000)) });
}
function killZombie(z, p, how) {
  zombies.delete(z.id); all({ t: 'zdie', id: z.id, how, vx: r2(z.vx), vz: r2(z.vz) }); if (p) { p.zk++; p.pts += KIND[z.type].pts; G.heat = Math.max(0, G.heat - (z.type === 'finance' ? 3 : .6)); if (z.type === 'boss') feed(p.name, CFG.zombieNames[z.type], how, 'z'); }
  if (G.mode === 'coop') { G.left = Math.max(0, G.left - 1); if (G.left === 0 && !queue.length) { G.heat = Math.max(0, G.heat - 25); G.late = false; G.next = now + 9; all({ t: 'clear', n: G.wave }); } lobbySoon(); } else lobbySoon();
}
function hurtZombie(z, dmg, p, how, kx = 0, kz = 0) {
  if (!zombies.has(z.id)) return; z.hp -= dmg; const m = z.type === 'boss' ? .1 : 1; z.vx += kx * m; z.vz += kz * m; z.calm = 0;
  if (z.hp <= 0) killZombie(z, p, how);
}
function hurtPlayer(v, dmg, from, how, kx = 0, kz = 0) {
  if (v.hp <= 0 || now < v.safe || G.over) return; v.hp -= dmg; sendTo(v, { t: 'hurt', by: from?.type || how, hp: Math.max(0, Math.round(v.hp)), x: from?.x, z: from?.z, kx: r2(kx), kz: r2(kz) }); if (v.hp > 0) return;
  v.hp = 0; v.deaths++; const killer = from && players.has(from.id) ? from : null; let name = killer ? killer.name : from?.type ? CFG.zombieNames[from.type] : how === 'heat' ? 'the budget' : 'the sea';
  if (killer && killer !== v) { killer.kills++; killer.pts += 100; if (G.mode === 'teams') G.teams[killer.team]++; }
  feed(killer === v ? '' : name, v.name, how, 'p'); all({ t: 'pdie', id: v.id, by: name, how: how in W ? W[how].name : '' }); v.back = G.mode === 'coop' ? now + 15 : now + 4; lobbySoon();
  if (G.mode === 'coop' && !alive().length) finish('All hands lost', `You reached wave ${G.wave}`);
  if (G.mode === 'versus' && killer && killer.kills >= CFG.killsToWin) finish(`${killer.name} wins`, `${killer.kills} kills`);
  if (G.mode === 'teams' && Math.max(...G.teams) >= CFG.killsToWin) finish(`${G.teams[0] > G.teams[1] ? CFG.teamA : CFG.teamB} wins`, `${G.teams[0]} to ${G.teams[1]}`);
}
const friendly = (a, b) => G.mode === 'coop' || (G.mode === 'teams' && a.team === b.team);

function boom(x, y, z, p, k = 'pipe') {
  const w = W[k], rad = { pipe: 4.6, rfi: 5.4, meet: 5 }[k], meet = k === 'meet'; all({ t: 'boom', k, x: r2(x), y: r2(y), z: r2(z) });
  const hit = (tx, ty, tz) => { const d = Math.hypot(tx - x, ty - y, tz - z); if (d > rad) return 0; return d < 1 || world.los(x, y + .1, z, tx, ty, tz) ? 1 - .75 * d / rad : 0; };
  for (const q of [...zombies.values()]) { const f = hit(q.x, 1, q.z); if (f) { const d = Math.hypot(q.x - x, q.z - z) || 1; const s = meet ? -Math.min(1, d / 2) : f; hurtZombie(q, w.damage * f, p, k, (q.x - x) / d * w.knock * s, (q.z - z) / d * w.knock * s); if (meet && zombies.has(q.id)) { q.calm = now + (q.type === 'boss' ? 1.5 : 5); q.hit = 0; } } }
  for (const q of alive()) { const f = hit(q.x, q.y + 1, q.z); if (!f || (q !== p && friendly(p, q))) continue; const d = Math.hypot(q.x - x, q.z - z) || 1; hurtPlayer(q, (q === p ? .25 : .6) * w.damage * f, p, k, (q.x - x) / d * 9 * f, (q.z - z) / d * 9 * f); }
}

// Throwing: steel flies and can be picked up again, bombs and grenades go off
function hurl(p, k, d) {
  const F = FLING[k], id = 'f' + nid++, yaw = Math.atan2(d[0], d[2]), far = Math.min(.6, Math.max(0, world.ray(p.x, p.y + 1.5, p.z, d[0], d[1], d[2], .8) - .25));
  if (p.guns[k] < 0) { delete p.guns[k]; p.w = 'card'; } else p.guns[k]--;
  const s = { id, k, p, x: p.x + d[0] * far, y: p.y + 1.5 + d[1] * far, z: p.z + d[2] * far, vx: d[0] * F.v, vy: d[1] * F.v + (F.up ?? 2.2), vz: d[2] * F.v, end: now + (F.fuse || 6), left: F.n || 0, seen: new Set() };
  flung.set(id, s); all({ t: 'throw', id, k, by: p.id, yaw: r2(yaw), s: [s.x, s.y, s.z, s.vx, s.vy, s.vz].map(r2) }); sendTo(p, { t: 'guns', guns: p.guns });
}
function stepFlung(live) {
  for (const s of flung.values()) {
    const F = FLING[s.k], ox = s.x, oz = s.z; world.fling(s, DT); const sp = Math.hypot(s.vx, s.vz);
    const near = (q, r, top) => { const dx = s.x - ox, dz = s.z - oz, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((q.x - ox) * dx + (q.z - oz) * dz) / L)) : 0; return Math.hypot(ox + dx * t - q.x, oz + dz * t - q.z) < r && s.y < top; };
    const foes = live.filter(q => q !== s.p && q.hp > 0 && !friendly(s.p, q));
    if (F.fuse) { if (now > s.end || (F.touch && ([...zombies.values()].some(z => near(z, .6, 2.1 * KIND[z.type].s)) || foes.some(q => near(q, .6, q.y + 2))))) { flung.delete(s.id); all({ t: 'gone2', id: s.id }); boom(s.x, Math.max(.15, s.y), s.z, s.p, s.k); } continue; }
    if (sp > 2.5) for (const [q, z] of [...[...zombies.values()].map(q => [q, 1]), ...foes.map(q => [q, 0])]) {
      if (s.left <= 0 || s.seen.has(q.id) || !near(q, s.k === 'pipe' ? .85 : .6, z ? 2.1 * KIND[q.type].s : q.y + 2)) continue; s.seen.add(q.id); s.left--; const n = Math.hypot(s.vx, s.vz) || 1, face = F.flat && s.y > (z ? 1.45 * KIND[q.type].s : q.y + 1.45), dm = (W[s.k].thrown ?? THROWN[s.k] ?? W[s.k].damage) * (face ? 1.6 : 1); all({ t: 'bonk', id: q.id, k: s.k });
      if (z) hurtZombie(q, dm, s.p, s.k, s.vx / n * 8, s.vz / n * 8); else hurtPlayer(q, dm * .6, s.p, s.k, s.vx / n * 6, s.vz / n * 6); const b = s.k === 'pipe' ? .93 : s.k === 'flange' && s.left > 0 ? .95 : s.left > 0 ? .8 : .12; s.vx *= b; s.vz *= b;
    }
    if ((s.floor && sp < .9 && Math.abs(s.vy) < .8) || now > s.end) { flung.delete(s.id); drops.set(s.id, { id: s.id, k: s.k, x: s.x, y: s.y, z: s.z, p: s.p, end: now + 14 }); all({ t: 'land', id: s.id, x: r2(s.x), y: r2(s.y), z: r2(s.z) }); }
  }
  for (const d of drops.values()) {
    let who = null, back = 1; const w = W[d.k]; for (const p of live) if (p.hp > 0 && Math.hypot(d.x - p.x, d.z - p.z) < 1.1 && Math.abs(d.y - p.y - .7) < 1.6 && (w.max < 0 ? !(d.k in p.guns) : (p.guns[d.k] || 0) < w.max)) { who = p; break; }
    if (!who && now > d.end) { drops.delete(d.id); all({ t: 'gone2', id: d.id }); if (w.max < 0 && players.has(d.p.id) && d.p.hp > 0 && !(d.k in d.p.guns)) { who = d.p; back = 2; } else continue; }
    if (who) { who.guns[d.k] = w.max < 0 ? -1 : (who.guns[d.k] || 0) + 1; drops.delete(d.id); all({ t: 'gone2', id: d.id }); sendTo(who, { t: 'got', k: d.k, back, guns: who.guns, hp: Math.round(who.hp) }); }
  }
}

// ---------------------------------------------------------------- 20 times a second
const DT = 1 / 20;
function tick() {
  now += DT; if (G.phase !== 'play') return; if (!players.size) { toLobby(); return; }
  if (G.over) { if (now > G.over) return toLobby(); }
  const live = alive();
  if (!G.over) {
    if (G.mode === 'coop') { if (G.left === 0 && !queue.length && now > G.next) startWave(); }
    else if (zombies.size + queue.length < Math.min(limit(), 5 + players.size * 2 + G.level * 2) && now > spawnT) queue.push(recruit(10));
    if (queue.length && zombies.size < limit() && now > spawnT && live.length) { addZombie(queue.shift()); spawnT = now + (G.mode === 'coop' ? Math.max(.25, 1.1 - G.wave * .06) : 1.5); }
    for (const p of players.values()) if (p.in && p.hp <= 0 && p.back && now > p.back && (G.mode !== 'coop' || live.length)) spawn(p);
  }
  if (!G.over && (G.mode !== 'coop' || G.left || queue.length)) {     // time and money
    const hot = live.length ? live.filter(p => world.isHot(p.x, p.z)).length / live.length : 0; G.rate = 1 + hot * 3; G.days = Math.max(0, G.days - DT * G.rate);
    if (G.mode === 'coop') {
      G.heat = Math.min(100, G.heat + DT * (.16 + hot * .55) * (.8 + G.level * .2)); if (G.days <= 0 && !G.late) { G.late = true; G.heat = Math.min(100, G.heat + 15); all({ t: 'late' }); }
      if (G.heat >= 100 && now > (G.burn || 0)) { G.burn = now + 1; for (const p of live) hurtPlayer(p, 4, null, 'heat'); }
    } else if (G.days <= 0) { const b = [...players.values()].filter(p => p.in).sort((a, b) => b.kills - a.kills || b.zk - a.zk)[0]; G.mode === 'teams' ? finish(G.teams[0] === G.teams[1] ? 'Nobody wins. Back to the meeting' : `${G.teams[0] > G.teams[1] ? CFG.teamA : CFG.teamB} wins`, `Time is up: ${G.teams[0]} to ${G.teams[1]}`) : finish(`${b?.name} wins`, 'Time is up'); }
  }
  if (now > flowT && live.length) { world.flow(live.map(p => [p.x, p.z])); flowT = now + .2; }
  const Z = [...zombies.values()];
  for (const z of Z) {
    const k = KIND[z.type]; let tx = 0, tz = 0, tgt = null, td = 1e9; for (const p of live) { const d = Math.hypot(p.x - z.x, p.z - z.z); if (d < td && p.hp > 0) { td = d; tgt = p; } }
    if (now > z.rise && tgt && !(now < z.calm)) {
      const direct = td < 7 && tgt.y < .5 && world.los(z.x, .5, z.z, tgt.x, .5, tgt.z), n = direct ? [tgt.x, tgt.z] : world.next(z.x, z.z);
      if (n) { const dx = n[0] - z.x, dz = n[1] - z.z, d = Math.hypot(dx, dz); if (d > .05) { tx = dx / d; tz = dz / d; } }
      const reach = .95 + k.r * z.size; if (td < reach) { tx *= .1; tz *= .1; }
      if (td < reach + .25 && tgt.y < 1.7 && now > z.swing && world.los(z.x, 1.5, z.z, tgt.x, tgt.y + 1.5, tgt.z)) { z.swing = now + (z.type === 'subcon' ? .65 : 1.05); z.hit = now + .28; z.who = tgt; }
      if (z.hit && now > z.hit) { z.hit = 0; const v = z.who, dx = v.x - z.x, dz = v.z - z.z, d = Math.hypot(dx, dz) || 1; if (v.hp > 0 && d < reach + .6 && v.y < 2) { hurtPlayer(v, k.dmg * (.7 + G.level * .3), z, 'bite', dx / d * 3, dz / d * 3); if (BILLS.includes(z.type) && G.mode === 'coop') G.heat = Math.min(100, G.heat + (z.type === 'finance' ? 5 : 2)); } }
    }
    let sp = z.sp * (G.late ? 1.35 : 1), px = 0, pz = 0; for (const o of Z) if (o !== z) { const dx = z.x - o.x, dz = z.z - o.z, d = dx * dx + dz * dz, m = k.r + KIND[o.type].r + .12; if (d < m * m && d > 1e-5) { const e = Math.sqrt(d); px += dx / e * (m - e) * 5; pz += dz / e * (m - e) * 5; } }
    if (tgt && td < .95 && tgt.y < 1.6) { const k = (.95 - td) * 7 / (td || 1); px += (z.x - tgt.x) * k; pz += (z.z - tgt.z) * k; }
    const f = Math.pow(.02, DT); z.vx *= f; z.vz *= f; const mx = (tx * sp + px + z.vx) * DT, mz = (tz * sp + pz + z.vz) * DT, ox = z.x, oz = z.z; [z.x, z.z] = world.move(z.x, z.z, mx, mz, .24, 0);
    z.mv = Math.hypot(z.x - ox, z.z - oz) / DT; const fx = td < 2 && tgt ? tgt.x - z.x : tx, fz = td < 2 && tgt ? tgt.z - z.z : tz; if (fx || fz) { let a = Math.atan2(-fx, -fz) - z.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); z.yaw += a * .3; }
  }
  for (const s of shots.values()) {
    const L = Math.hypot(s.vx, s.vy, s.vz), d = world.ray(s.x, s.y, s.z, s.vx / L, s.vy / L, s.vz / L, L * DT); let hit = d < L * DT - .01 || now > s.end; const f = Math.max(0, d - .08) / L;
    s.x += s.vx * f; s.y += s.vy * f; s.z += s.vz * f; s.vy -= 9 * DT; for (const q of Z) if (Math.hypot(q.x - s.x, q.z - s.z) < .7 && s.y < 2.2) hit = true; for (const q of live) if (q !== s.p && !friendly(s.p, q) && Math.hypot(q.x - s.x, q.z - s.z) < .7 && Math.abs(s.y - q.y - 1) < 1.2) hit = true;
    if (hit) { shots.delete(s.id); boom(s.x, Math.max(.15, s.y), s.z, s.p); }
  }
  stepFlung(live);
  for (const z of Z) if (z.burn && now > z.sear) { if (now > z.burn) { z.burn = 0; z.sear = undefined; continue; } z.sear = now + .5; const c = z.calm; hurtZombie(z, (W.oxy.burn || 18) / 2, z.by, 'oxy'); z.calm = c; }
  for (const p of live) for (const i of items) if (now > i.at && Math.hypot(i.x - p.x, i.z - p.z) < 1 && p.y < 1.2) take(p, i);
  for (const i of items) if (i.at && now > i.at) { i.at = 0; all({ t: 'item', n: i.n, on: 1 }); }
  if ((sayT -= DT) < 0 && Z.length && CFG.zombieLines) { sayT = R(5, 2); const near = Z.filter(z => live.some(p => Math.hypot(p.x - z.x, p.z - z.z) < 14)); if (near.length) { const z = pick(near), L = CFG.zombieLines[z.type]; if (L?.length) all({ t: 'say', id: z.id, m: pick(L) }); } }
  all({ t: 's', n: r2(now), h: Math.round(G.heat * 10) / 10, dy: Math.ceil(G.days), rt: r2(G.rate), lt: G.late ? 1 : 0, w: G.wave, l: G.mode === 'coop' ? G.left : zombies.size, nx: G.mode === 'coop' && !G.left && !queue.length ? Math.max(0, Math.ceil(G.next - now)) : 0,
    p: [...players.values()].filter(p => p.in).map(p => [p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), WEAPONS.indexOf(p.w), Math.max(0, Math.round(p.hp)), now < p.buff ? 1 : 0, p.back && p.hp <= 0 ? Math.ceil(p.back - now) : 0]),
    z: Z.filter(z => zombies.has(z.id)).map(z => [z.id, ZOMBIES.indexOf(z.type), r2(z.x), r2(z.z), r2(z.yaw), r2(z.hp / z.max), (z.hit ? 1 : 0) | (now < z.calm ? 2 : 0) | (now < z.rise ? 4 : 0) | (z.burn ? 8 : 0), r2(KIND[z.type].s * z.size), z.cos, r2(z.mv || 0)]) });
}
function take(p, i) {
  if (i.k === 'med') { if (p.hp >= 100) return; p.hp = Math.min(100, p.hp + 45); } else if (i.k === 'cash') { if (G.mode !== 'coop' ) p.pts += 50; else if (G.heat <= 0) return; G.heat = Math.max(0, G.heat - 25); } else if (i.k === 'coffee') p.buff = now + 14;
  else if (i.k === 'ammo') { let any = 0; for (const g in p.guns) if (W[g].ammo > 0 && p.guns[g] < W[g].max) { p.guns[g] = Math.min(W[g].max, p.guns[g] + W[g].ammo); any = 1; } if (!any) return; }
  else { const w = W[i.k]; if (!w) return; if (w.max < 0 ? i.k in p.guns : p.guns[i.k] >= w.max) return; p.guns[i.k] = w.max < 0 ? -1 : Math.min(w.max, (p.guns[i.k] || 0) + w.ammo); }
  i.at = now + (i.k === 'pipe' ? 45 : 25); sendTo(p, { t: 'got', k: i.k, guns: p.guns, hp: Math.round(p.hp) }); all({ t: 'item', n: i.n, on: 0 });
}

// ---------------------------------------------------------------- messages from players
const num = (v, a, b) => { v = +v; if (!Number.isFinite(v)) throw 0; return Math.max(a, Math.min(b, v)); };
function shoot(p, m) {
  const w = W[m.w]; if (!w || !(m.w in p.guns) || p.hp <= 0 || G.over) return; const gap = 1 / w.perSecond / (now < p.buff ? 1.5 : 1);
  const T = performance.now() / 1000; p.cool[m.w] = Math.max(p.cool[m.w] || 0, T - gap * 1.5); if (T < p.cool[m.w]) return; p.cool[m.w] += gap * .97;
  const toss = !!FLING[m.w]?.hand || (m.alt && !!FLING[m.w]); if (w.ammo > 0) { if (p.guns[m.w] <= 0) return; if (!toss) p.guns[m.w]--; } p.safe = Math.min(p.safe, now);
  const d = [0, 1, 2].map(i => num(m.d?.[i], -1, 1)), L = Math.hypot(...d) || 1; for (let i = 0; i < 3; i++) d[i] /= L; const ex = p.x, ey = p.y + 1.6, ez = p.z; if (toss) return hurl(p, m.w, d);
  if (m.w === 'pipe') { const id = 's' + nid++, s = { id, p, x: ex, y: ey - .15, z: ez, vx: d[0] * 21, vy: d[1] * 21 + 2, vz: d[2] * 21, end: now + 4 }; shots.set(id, s); all({ t: 'rocket', id, by: p.id, o: [ex, ey - .15, ez].map(r2), v: [s.vx, s.vy, s.vz].map(r2) }); return; }
  let left = w.pellets; const ends = Array.isArray(m.e) ? m.e.slice(0, w.pellets).map(e => [0, 1, 2].map(i => r2(num(e?.[i], -2000, 2000)))) : [];
  for (const q of players.values()) if (q !== p) sendTo(q, { t: 'shot', by: p.id, w: m.w, e: ends });
  for (const h of Array.isArray(m.h) ? m.h.slice(0, 12) : []) {
    const id = String(h?.[0]), n = Math.min(left, Math.max(0, Math.floor(num(h?.[1], 0, 20)))); if (!n) continue; left -= n; const z = zombies.get(id), v = z ? null : players.get(id), o = z || v; if (!o || o === p || (v && (friendly(p, v) || v.hp <= 0))) continue;
    const dx = o.x - ex, dz = o.z - ez, D = Math.hypot(dx, dz); if (D > w.range + 1.8 || (D > 1.5 && !world.los(ex, ey, ez, o.x, (v ? v.y : 0) + 1.5, o.z) && !world.los(ex, ey, ez, o.x, (v ? v.y : 0) + .7, o.z) && !world.los(p.lx ?? ex, ey, p.lz ?? ez, o.x, 1.5, o.z))) continue;
    const dmg = w.damage * n * (h[2] ? 1.8 : 1), K = w.knock * Math.min(n, 4), kx = dx / (D || 1) * K, kz = dz / (D || 1) * K; if (z) { if (w.burn) { z.burn = now + 4; z.by = p; z.sear ??= now + .5; } hurtZombie(z, dmg, p, m.w, kx, kz); } else hurtPlayer(v, dmg * .75, p, m.w, kx * .6, kz * .6);
  }
}
// Press E: approve the drawing or pay the invoice. It works, but it costs.
function deal(p) {
  if (p.hp <= 0 || G.over || now < (p.deal || 0)) return; let b = null, bd = 2.6; for (const z of zombies.values()) { const d = Math.hypot(z.x - p.x, z.z - p.z), f = d < .8 || ((z.x - p.x) * -Math.sin(p.yaw) + (z.z - p.z) * -Math.cos(p.yaw)) / d > .5; if (d < bd && f && now > z.rise && !(now < z.calm)) { bd = d; b = z; } }
  if (!b) return; p.deal = now + 2.5; const heat = v => { if (G.mode === 'coop') G.heat = Math.min(100, G.heat + v); };
  if (PLANS.includes(b.type)) { b.calm = now + 7; b.hit = 0; heat(5); all({ t: 'deal', id: b.id, by: p.id, k: 'approved' }); }
  else if (BILLS.includes(b.type)) { heat(b.type === 'finance' ? 12 : 8); all({ t: 'deal', id: b.id, by: p.id, k: 'paid' }); killZombie(b, null, 'paid'); }
  else all({ t: 'deal', id: b.id, by: p.id, k: 'refused' });
}
const wss = new WebSocketServer({ server: web, maxPayload: 8192 });
wss.on('connection', (ws, req) => {
  let p = null, talk = 0, pass = !CODE || isHost(req), tries = 0; ws.on('error', () => { }); if (pass) sendTo({ ws }, lobby());
  const ping = setInterval(() => { if (ws.dead) return ws.terminate(); ws.dead = true; try { ws.ping(); } catch { } }, 10000); ws.on('pong', () => ws.dead = false);
  ws.on('message', raw => {
    ws.dead = false; let m; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return;
    try {
      if (m.t === 'join') {
        if (!pass) { if (tries >= 6) return; tries++; if (String(m.code || '').trim() !== CODE) { setTimeout(() => { sendTo({ ws }, { t: 'code' }); if (tries >= 6) ws.close(); }, 900); return; } pass = true; }
        if (!p && players.size >= 24) return sendTo({ ws }, { t: 'full' }); const name = String(m.name || '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 16) || 'Stowaway', role = ROLES.includes(m.role) ? m.role : 'engineer';
        if (!p) { const n = [0, 0]; for (const q of players.values()) n[q.team]++; p = { id: 'p' + nid++, ws, team: n[1] < n[0] ? 1 : 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: 0, kills: 0, deaths: 0, zk: 0, pts: 0, guns: {}, cool: {}, buff: 0, safe: 0, w: 'card', in: false }; players.set(p.id, p); console.log(`  + ${name} joined (${players.size} on board)`); }
        p.name = name; p.role = role; sendTo(p, { t: 'you', id: p.id }); lobbySoon(); return;
      }
      if (!p) return;
      if (m.t === 'st' && p.hp > 0 && m.q === p.seq) {
        const x = num(m.p[0], 0, world.w * world.cell), y = num(m.p[1], 0, 30), z = num(m.p[2], 0, world.h * world.cell); if (Math.hypot(x - p.x, z - p.z) > 6 && now > p.warp + .5) { sendTo(p, { t: 'spawn', x: p.x, y: p.y, z: p.z, seq: p.seq, guns: p.guns, fix: 1 }); return; }
        p.lx = p.x; p.lz = p.z; p.x = x; p.y = y; p.z = z; p.yaw = num(m.a[0], -1e4, 1e4); p.pitch = num(m.a[1], -2, 2); if (m.w in p.guns) p.w = m.w;
      } else if (m.t === 'fire') shoot(p, m); else if (m.t === 'deal') deal(p);
      else if (m.t === 'team' && G.phase === 'lobby') { p.team = m.v ? 1 : 0; lobbySoon(); }
      else if (m.t === 'chat') { const T = Date.now(); if (T - talk < 400) return; talk = T; const s = String(m.m || '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').slice(0, 120).trim(); if (s) all({ t: 'chat', id: p.id, n: p.name, m: s }); }
      else if (m.t === 'drop' && G.phase === 'play' && !p.in) { p.in = true; sendTo(p, { t: 'map', map: G.map, mode: G.mode }); spawn(p); sendTo(p, { t: 'items', i: items.map(i => [i.n, i.at > now ? 0 : 1]) }); lobbySoon(); }
      else if (p === captain()) {
        if (m.t === 'set' && G.phase === 'lobby') { if (['coop', 'versus', 'teams'].includes(m.mode)) G.mode = m.mode; if ([1, 2, 3].includes(m.level)) G.level = m.level; if (typeof m.map === 'string' && (m.map === '' || mapList().includes(m.map))) G.map = m.map; lobbySoon(); }
        else if (m.t === 'start' && G.phase === 'lobby') start(); else if (m.t === 'stop' && G.phase === 'play') toLobby();
      }
    } catch (e) { if (e !== 0) console.log('Ignored a bad message:', e.message); }
  });
  ws.on('close', () => { clearInterval(ping); if (!p) return; players.delete(p.id); console.log(`  - ${p.name} left (${players.size} on board)`); all({ t: 'gone', id: p.id }); lobbySoon(); if (G.phase === 'play' && G.mode === 'coop' && players.size && [...players.values()].some(q => q.in) && !alive().length) finish('All hands lost', `You reached wave ${G.wave}`); });
});
web.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `\n  Port ${PORT} is already in use. The game may already be running in another window.\n  If not, change "port" in config.json.\n` : e); process.exit(1); });
web.listen(PORT, () => { console.log(`\n  ${CFG.title} is running.\n\n  You:      http://localhost:${PORT}`); for (const u of addresses()) console.log(`  Others:   ${u}`); console.log(`\n  Add your own ship:  http://localhost:${PORT}/import\n  Close this window to stop the game.\n`); });
setInterval(() => { try { tick(); } catch (e) { console.error(e); } }, 50);
