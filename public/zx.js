// The title, drawn like an 8-bit home computer would: double-height pixels, few colours, blue shadow, and it drips.
const INK = ['#ffff00', '#ff0000', '#d70000', '#0000d7', '#d7d7d7'];
let cache = {};
function mask(txt) { if (cache[txt]) return cache[txt]; const n = txt.length, c = document.createElement('canvas'); c.width = n * 9; c.height = 8; const g = c.getContext('2d', { willReadFrequently: true }); g.font = '8px "Press Start 2P"'; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff'; [...txt].forEach((ch, i) => g.fillText(ch, i * 9, 8)); const d = g.getImageData(0, 0, n * 9, 8).data, m = []; for (let y = 0; y < 8; y++) for (let x = 0; x < n * 9; x++) m.push(d[(y * n * 9 + x) * 4 + 3] > 110); return cache[txt] = { m, w: n * 9 }; }
// load: 0..1 draws the pixels line by line as if from tape, 1..2 adds the colours, above 2 it drips
export function title(cv, txt, t, load = 9) {
  const { m, w } = mask(txt.toUpperCase()), W = w + 2, H = 30, g = cv.getContext('2d'); if (cv.width !== W) { cv.width = W; cv.height = H; } g.clearRect(0, 0, W, H);
  const on = (x, y) => x >= 0 && x < w && y >= 0 && y < 16 && m[(y >> 1) * w + x], order = y => (y % 8) * 2 + (y >> 3), rows = Math.min(16, load * 16), col = Math.max(0, load - 1) * w;
  const put = (c, x, y) => { g.fillStyle = c; g.fillRect(x, y, 1, 1); };
  if (load > 1) for (let y = 0; y < 16; y++) for (let x = 0; x < w; x++) if (on(x, y) && x - x % 9 < col) put(INK[3], x + 1, y + 1);
  for (let y = 0; y < 16; y++) { if (order(y) >= rows) continue; for (let x = 0; x < w; x++) if (on(x, y)) { const mix = (x + y) % 2; put(x - x % 9 >= col ? INK[4] : y < 7 ? INK[0] : y < 9 ? INK[mix ? 0 : 1] : y < 13 ? INK[1] : INK[mix ? 1 : 2], x, y); } }
  if (load >= 2) for (let x = 0; x < w; x++) { if (!on(x, 13)) continue; const h = (x * 7919 + 13) % 11; if (h > 3 || on(x - 1, 13) && (x - 1) * 7919 % 11 < 2) continue; const k = (t * (.5 + h * .13) + h * .37 + x * .11) % 2.6, L = Math.min(5 + h, Math.floor(k * 5)); for (let i = 0; i < L; i++) put(INK[i > L - 2 ? 1 : 2], x, 14 + i); if (k > 1.6) { const y = 14 + L + Math.floor((k - 1.6) * 11); if (y < H) put(INK[1], x, y); } }
}
export const ready = () => document.fonts.load('8px "Press Start 2P"');
