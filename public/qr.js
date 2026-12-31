/** A small QR code writer: up to 106 letters, enough for a link. Returns rows of true and false, or null when it does not fit. */
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 285; }
const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;
const DATA = [19, 34, 55, 80, 108], CHECK = [7, 10, 15, 20, 26];
export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)], v = DATA.findIndex(d => bytes.length <= d - 2); if (v < 0) return null;
  const n = 21 + v * 4, bits = [], put = (x, len) => { for (let i = len - 1; i >= 0; i--) bits.push(x >> i & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8)); put(0, Math.min(4, DATA[v] * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2)); for (let p = 236; data.length < DATA[v]; p ^= 253) data.push(p);
  let gen = [1]; for (let i = 0; i < CHECK[v]; i++) { const g = Array(gen.length + 1).fill(0); gen.forEach((c, j) => { g[j] ^= c; g[j + 1] ^= mul(c, EXP[i]); }); gen = g; }
  const rest = [...data, ...Array(CHECK[v]).fill(0)]; data.forEach((_, i) => { const f = rest[i]; if (f) gen.forEach((g, j) => { rest[i + j] ^= mul(g, f); }); });
  const stream = [...data, ...rest.slice(data.length)].flatMap(b => [7, 6, 5, 4, 3, 2, 1, 0].map(i => b >> i & 1));
  const m = Array.from({ length: n }, () => Array(n).fill(null)), set = (r, c, x) => { if (r >= 0 && c >= 0 && r < n && c < n) m[r][c] = x; };
  const eye = (r, c) => { for (let i = -1; i < 8; i++) for (let j = -1; j < 8; j++) set(r + i, c + j, i >= 0 && j >= 0 && i < 7 && j < 7 && (i % 6 === 0 || j % 6 === 0 || (i > 1 && i < 5 && j > 1 && j < 5))); };
  eye(0, 0); eye(0, n - 7); eye(n - 7, 0);
  for (let i = 8; i < n - 8; i++) { m[6][i] = i % 2 === 0; m[i][6] = i % 2 === 0; }
  if (v) for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) m[n - 7 + i][n - 7 + j] = Math.max(Math.abs(i), Math.abs(j)) !== 1;
  const format = (g, mask) => { let f = 8 | mask, r = f << 10; for (let i = 4; i >= 0; i--) if (r >> i + 10 & 1) r ^= 0x537 << i; f = (f << 10 | r) ^ 0x5412;
    for (let i = 0; i < 15; i++) { const b = !!(f >> i & 1); if (i < 6) g[i][8] = b; else if (i < 8) g[i + 1][8] = b; else g[n - 15 + i][8] = b; if (i < 8) g[8][n - 1 - i] = b; else if (i < 9) g[8][7] = b; else g[8][14 - i] = b; } g[n - 8][8] = true; };
  format(m, 0); const fixed = m.map(r => r.map(x => x !== null)); let k = 0;
  for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (const x of [c, c - 1]) if (!fixed[r][x]) m[r][x] = !!stream[k++]; } }
  const MASK = [(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2];
  const cost = g => { let s = 0; for (let t = 0; t < 2; t++) for (let r = 0; r < n; r++) for (let c = 0, runs = 0, last; c < n; c++) { const x = t ? g[c][r] : g[r][c]; runs = x === last ? runs + 1 : 1; last = x; if (runs === 5) s += 3; else if (runs > 5) s++; if (!t && r && c && g[r][c] === g[r - 1][c] && g[r][c] === g[r][c - 1] && g[r][c] === g[r - 1][c - 1]) s += 3; } return s; };
  return MASK.map((f, i) => { const g = m.map((r, y) => r.map((x, c) => fixed[y][c] ? x : x !== (f(y, c) === 0))); format(g, i); return g; }).sort((a, b) => cost(a) - cost(b))[0];
}
