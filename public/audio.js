// All sound is synthesised here: effects, zombie voices (your browser's own speech) and the tune.
const { random } = Math;
let A, master, fx, music, wow, shaper, tone, noiseB, voiceOn = true; export const S = { on: false, vol: .7, mvol: .6, mood: 'off', tempo: 1, sick: 0 };
const ear = { x: 0, z: 0, rx: 1, rz: 0 };
export function start() {
  if (A) { A.resume(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; A = new C(); S.on = true;
  master = A.createDynamicsCompressor(); const out = A.createGain(); S.out = out; out.gain.value = S.vol; master.connect(out).connect(A.destination); fx = A.createGain(); fx.connect(master);
  noiseB = A.createBuffer(1, A.sampleRate * 2, A.sampleRate); const d = noiseB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // music chain: tape wobble -> overdrive -> cheap speaker
  music = A.createGain(); music.gain.value = 1; wow = A.createDelay(.1); wow.delayTime.value = .02; const l1 = A.createOscillator(), l2 = A.createOscillator(), g1 = S.g1 = A.createGain(), g2 = S.g2 = A.createGain(); l1.frequency.value = .55; l2.frequency.value = 6.3; g1.gain.value = g2.gain.value = 0; l1.connect(g1).connect(wow.delayTime); l2.connect(g2).connect(wow.delayTime); l1.start(); l2.start();
  shaper = A.createWaveShaper(); tone = A.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 5200; const hp = A.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70; S.mg = A.createGain(); S.mg.gain.value = .3 * S.mvol; music.connect(wow).connect(shaper).connect(tone).connect(hp).connect(S.mg).connect(master); bend(0);
  setInterval(schedule, 60); S.next = A.currentTime + .1;
}
export function volume(v, m) { S.vol = v; S.mvol = m; if (A) { S.out.gain.value = v; S.mg.gain.value = .3 * m; } }
function bend(k) { S.sick = k; if (!A) return; const n = 1024, c = new Float32Array(n), drive = 1 + k * 9, bits = k > .3 ? 9 : 400; for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.round(Math.tanh(x * drive) * bits) / bits * (1 - k * .35); } const w = A.createWaveShaper(); w.oversample = '2x'; w.curve = c; wow.disconnect(); shaper.disconnect(); shaper = w; wow.connect(w).connect(tone); S.g1.gain.value = .0052 * k; S.g2.gain.value = .00035 * k; tone.frequency.value = 5200 - k * 1900; }
export function mood(m) { if (S.mood === m) return; S.mood = m; bend({ off: 0, review: 0, lobby: .75, calm: .6, fight: .85, late: 1 }[m] ?? .5); if (m === 'review') S.step = 0; }
export function dive() { if (!A) return; S.diving = A.currentTime; }              // the record player loses power
export function listen(x, z, yaw) { ear.x = x; ear.z = z; ear.rx = Math.cos(yaw); ear.rz = -Math.sin(yaw); }

// ---------------------------------------------------------------- an original cheap organ oom-pah, happy in major and wrong in minor
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 11], BARS = [0, 0, 4, 4, 4, 4, 0, 0, 3, 3, 0, 0, 4, 4, 0, 0];
const _ = null, TUNE = [4, _, 4, 5, 4, 2, 0, _, 1, _, 1, 2, 1, -1, -3, _, 1, _, 1, 2, 3, 1, -1, _, 2, _, 4, _, 2, _, _, _, 5, _, 5, 6, 7, 5, 3, _, 4, _, 4, 5, 4, 2, 0, _, 6, 5, 4, 3, 1, _, -1, _, 0, _, 2, 1, 0, _, _, _];
const hz = (deg, oct, minor) => { const sc = minor ? MIN : MAJ, o = Math.floor(deg / 7); return 220 * 2 ** ((sc[((deg % 7) + 7) % 7] + 12 * (o + oct) - 2) / 12); };
function voice(type, f, t, len, vol, det = 0, dest = music) { const o = A.createOscillator(), g = A.createGain(); o.type = type; o.frequency.value = f; o.detune.value = det; if (S.diving) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * .3), t + len + .3); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .012); g.gain.setValueAtTime(vol, t + Math.max(.02, len - .04)); g.gain.linearRampToValueAtTime(0, t + len); o.connect(g).connect(dest); o.start(t); o.stop(t + len + .05); }
function gabber(t, v) { const o = A.createOscillator(), g = A.createGain(), w = A.createWaveShaper(), c = new Float32Array(256); for (let i = 0; i < 256; i++) c[i] = Math.max(-.8, Math.min(.8, (i / 127.5 - 1) * 14)); w.curve = c; o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(52, t + .07); o.frequency.exponentialRampToValueAtTime(38, t + .26); g.gain.setValueAtTime(v, t + .2); g.gain.linearRampToValueAtTime(0, t + .29); o.connect(w).connect(g).connect(S.mg); o.start(t); o.stop(t + .3); }
function hiss(t, len, v, f, dest = music) { const n = A.createBufferSource(), g = A.createGain(), b = A.createBiquadFilter(); n.buffer = noiseB; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = .8; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + len); n.connect(b).connect(g).connect(dest); n.start(t, Math.random()); n.stop(t + len); }
function schedule() {
  if (!A || S.mood === 'off') { if (A) S.next = A.currentTime + .1; return; } if (S.next < A.currentTime - .3) S.next = A.currentTime + .05;
  while (S.next < A.currentTime + .18) {
    const m = S.mood, minor = m !== 'review', bpm = { review: 112, lobby: 84, calm: 92, fight: 138, late: 178 }[m] * S.tempo, e = 30 / bpm, i = (S.step = ((S.step ?? -1) + 1) % 64), t = S.next, bar = i >> 2, root = BARS[bar], n = TUNE[i], out = minor ? (Math.random() - .5) * 46 : 0;
    if (S.diving && A.currentTime - S.diving > 1.6) { S.diving = 0; S.mood = 'off'; return; }
    if (n !== _ && !(m === 'calm' && bar % 8 > 5)) { let L = e * .92; for (let k = i + 1; k < 64 && TUNE[k] === _ && k < i + 3; k++) L += e * .9; const f = hz(n, 1, minor); voice('square', f, t, L, .12, 7 + out); voice('square', f, t, L, .09, -9 + out); voice('triangle', f * 2, t, L, .1, out); if (minor) voice('sawtooth', f / 2, t, L, .05, 22); if (m === 'late') voice('square', f * 1.06, t, L * .5, .05); }
    if (i % 4 === 0) voice('triangle', hz(root, -1, minor), t, e * 1.2, .42, out); if (i % 4 === 2) voice('triangle', hz(root + 4, -2, minor), t, e * 1.1, .42, out);
    if (i % 2 === 1) { for (const k of [0, 2, 4]) voice('sawtooth', hz(root + k, 0, minor), t, e * .55, .055, out + k); hiss(t, .06, .16, 3200); } if (i % 4 === 0) hiss(t, .09, .1, 300);
    if (m === 'fight' && i % 2 === 0) gabber(t, bar % 8 === 7 ? .34 : .5); if (m === 'late') { gabber(t, .62); if (i % 2) hiss(t, .05, .3, 7000); } if (m === 'lobby' && i % 16 === 0) gabber(t, .4);
    S.next += e * (minor ? 1 + (Math.random() - .5) * .05 : 1);
  }
}

// ---------------------------------------------------------------- effects
function at(x, z) { if (x == null) return fx; const dx = x - ear.x, dz = z - ear.z, d = Math.hypot(dx, dz), g = A.createGain(), p = A.createStereoPanner(); g.gain.value = 1 / (1 + (d * .18) ** 1.6); p.pan.value = d < .5 ? 0 : Math.max(-.85, Math.min(.85, (dx * ear.rx + dz * ear.rz) / d)); g.connect(p).connect(fx); return g; }
function sweep(type, f0, f1, len, v, dest, t = A.currentTime) { const o = A.createOscillator(), g = A.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(15, f1), t + len); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g).connect(dest); o.start(t); o.stop(t + len); }
const last = {};
export function play(k, x, z) {
  if (!A || A.state !== 'running') return; const t = A.currentTime; if (t - (last[k] || 0) < .03) return; last[k] = t; const d = at(x, z), n = (len, v, f, when = t) => hiss(when, len, v, f, d), w = (ty, a, b, len, v, when = t) => sweep(ty, a, b, len, v, d, when);
  switch (k) {
    case 'bar': case 'bulb': n(.16, .5, 900); break; case 'clang': w('square', 720, 690, .3, .1); w('triangle', 1370, 1320, .5, .16); w('sine', 2210, 2180, .7, .12); n(.05, .8, 3000); break;
    case 'card': n(.07, .9, 1500); w('triangle', 420, 130, .08, .35); break; case 'angle': n(.12, 1, 700); w('sawtooth', 300, 60, .16, .4); w('sine', 1900, 1850, .4, .08); break;
    case 'oxy': n(.1, .5, 1500); n(.1, .4, 480); break; case 'whirr': for (let i = 0; i < 5; i++) n(.04, .34, 1900 + i * 260, t + i * .05); w('triangle', 900, 1250, .28, .1); break;
    case 'weld': n(.09, .55, 4200); w('sawtooth', 120 + Math.random() * 60, 100, .08, .16); break; case 'pipe': n(.3, 1.2, 300); w('sine', 170, 40, .4, .9); break;
    case 'boom': n(.9, 1.8, 180); n(.4, 1, 900); w('sine', 120, 24, .9, 1.4); w('square', 660, 640, .5, .06); break; case 'hit': n(.07, .7, 500); w('sine', 240, 90, .09, .4); break; case 'paper': n(.12, .3, 5200); break;
    case 'die': w('sawtooth', 150, 44, .7, .28); n(.5, .35, 420); break; case 'groan': { const f = 70 + Math.random() * 50; w('sawtooth', f, f * .7, 1.1, .16); w('sawtooth', f * 1.02, f * .68, 1.1, .12); n(.9, .12, 500); break; }
    case 'hurt': w('sawtooth', 210, 90, .22, .4); n(.12, .6, 300); break; case 'got': w('sine', 520, 530, .09, .3); w('sine', 780, 790, .16, .3, t + .08); break; case 'cash': for (let i = 0; i < 4; i++) w('square', 1200 + i * 260, 1200 + i * 260, .07, .08, t + i * .05); break;
    case 'stamp': n(.1, 1.2, 200); w('sine', 140, 50, .14, .9); break; case 'step': n(.05, .16, 260 + Math.random() * 120); break; case 'jump': n(.08, .25, 400); break; case 'empty': w('square', 900, 700, .04, .12); break;
    case 'wave': for (const f of [98, 103.8, 146.8]) w('sawtooth', f, f * .97, 2.2, .22); n(1.6, .4, 200); break; case 'clear': [262, 330, 392, 523].forEach((f, i) => w('square', f, f, .18, .1, t + i * .12)); break;
    case 'late': for (let i = 0; i < 6; i++) w('square', i % 2 ? 620 : 466, i % 2 ? 620 : 466, .22, .2, t + i * .24); break; case 'thunder': n(2.6, 1.1, 90); n(1.2, .6, 260, t + .25); break;
    case 'glitch': n(.08, .7, 1000 + Math.random() * 4000); w('square', 60 + Math.random() * 900, 50, .06, .2); break; case 'scream': for (let i = 0; i < 5; i++) w('sawtooth', 900 + i * 137, 240 + i * 60, 1.8, .16); n(1.5, .9, 2200); w('sine', 70, 28, 2, 1.1); break; case 'clack': n(.03, .4, 2400); break;
    case 'throw': n(.22, .4, 700); w('sine', 340, 160, .2, .18); break; case 'thud': n(.06, .5, 260); w('sine', 150, 70, .08, .3); break; case 'fuse': n(1.1, .16, 5200); break;
    case 'meet': [880, 1174.7, 880, 1480].forEach((f, i) => w('triangle', f, f, .22, .32, t + i * .13)); n(.4, .9, 300); w('sine', 110, 40, .5, .8); break;
    case 'tape': { let q = t; for (; q < t + 1.1; q += .02) w('square', 807, 807, .022, .07, q); for (; q < t + 3.1; q += .012) { const f = random() < .5 ? 1023 : 2046; w('square', f, f, .013, .06, q); } break; }
  }
}
export function voices(on) { voiceOn = on; if (!on) window.speechSynthesis?.cancel(); }
let busy = 0;
export function speak(txt, x, z, type) {      // "...pay me... pay me... pay me..."
  const Y = window.speechSynthesis; if (!Y || !voiceOn || !S.on || performance.now() < busy) return; const d = Math.hypot(x - ear.x, z - ear.z), v = S.vol * Math.max(0, 1 - d / 20); if (v < .06) return; busy = performance.now() + 4200;
  const words = txt.replace(/[.…]/g, ' ').trim(), en = Y.getVoices().filter(q => /^en/i.test(q.lang)), say = (m, vol, rate) => { const u = new SpeechSynthesisUtterance(m); u.volume = vol; u.rate = rate; u.pitch = { hr: 1.5, finance: .7, boss: 0, subcon: .35, class: .6, yard: .1 }[type] ?? .3; if (en.length) u.voice = en[(type || '').length % en.length]; u.lang = 'en-GB'; Y.speak(u); };
  say(words, v, .72); const tail = words.split(' ').slice(-2).join(' '); say(tail, v * .4, .62); say(tail, v * .17, .55);
}
