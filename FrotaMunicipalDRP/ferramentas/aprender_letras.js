'use strict';
// Ferramenta de manutenção (não é usada pelo sistema no dia a dia).
// Ensina ao leitor do PDF do posto os desenhos das letras.
//   1) node ferramentas\aprender_letras.js RELATORIO.pdf folha.png
//      -> agrupa os desenhos diferentes e desenha a tabela folha.png (16 por linha, na ordem)
//   2) node ferramentas\aprender_letras.js RELATORIO.pdf folha.png "AUTOPS..."
//      -> grava app\posto-glifos.json com as letras informadas, na mesma ordem da tabela
//         (desenhos já conhecidos do dicionário são mantidos)
const fs = require('node:fs');
const zlib = require('node:zlib');
const L = require('../app/posto-pdf');

const [, , arqPdf, arqPng, rotulos] = process.argv;
const conhecidos = fs.existsSync(L.ARQ_GLIFOS) ? JSON.parse(fs.readFileSync(L.ARQ_GLIFOS, 'utf8')) : [];
const grupos = [];
for (const c of L.paginas(fs.readFileSync(arqPdf))) {
  const blocos = L.blocosDesenhados(c), adv = L.larguraLetra(blocos);
  if (!adv) continue;
  for (const b of blocos) for (const l of L.letrasDaLinha(b.subs, adv)) {
    const f = L.forma(l.subs, adv);
    if (conhecidos.some((g) => L.distancia(g, f) <= 0.06) || grupos.some((g) => L.distancia(g, f) <= 0.06)) continue;
    grupos.push(f);
  }
}
console.log(`${grupos.length} desenhos novos (o dicionário já tem ${conhecidos.length}).`);

if (rotulos !== undefined) {
  const r = [...rotulos];
  if (r.length !== grupos.length) { console.error(`Informe ${grupos.length} letras; vieram ${r.length}.`); process.exit(1); }
  const red = (v) => Math.round(v * 1000) / 1000;
  const novos = grupos.map((g, i) => ({ c: r[i], k: g.k, ss: g.ss.map((s) => ({ ops: s.ops, pts: s.pts.map((p) => [red(p[0]), red(p[1])]) })) }));
  fs.writeFileSync(L.ARQ_GLIFOS, JSON.stringify(conhecidos.concat(novos)));
  console.log('Gravado:', L.ARQ_GLIFOS);
  process.exit(0);
}

// tabela para conferir os desenhos (cada um na sua casa, com a linha de base)
const COL = 16, CW = 60, CH = 90, ROWS = Math.max(1, Math.ceil(grupos.length / COL)), W = COL * CW, H = ROWS * CH;
const img = new Uint8Array(W * H).fill(255);
grupos.forEach((g, i) => {
  const cx = (i % COL) * CW, cy = Math.floor(i / COL) * CH, base = cy + 62, e = 40;
  for (let x = cx; x < cx + CW; x++) { img[cy * W + x] = 150; img[base * W + x] = 220; }
  for (let y = cy; y < cy + CH; y++) img[y * W + cx] = 150;
  if (i % 5 === 0) for (let y = cy + 2; y < cy + 7; y++) for (let x = cx + 2; x < cx + 7; x++) img[y * W + x] = 0;
  const polys = g.ss.map((s) => {
    const P = s.pts.map((p) => [cx + 8 + p[0] * e, base + p[1] * e]), out = []; let k = 0;
    for (const op of s.ops) {
      if (op !== 'c') { out.push(P[k]); k++; continue; }
      const p0 = out[out.length - 1], p1 = P[k], p2 = P[k + 1], p3 = P[k + 2]; k += 3;
      for (let t = 1; t <= 8; t++) { const u = t / 8, a = (1 - u) ** 3, b = 3 * u * (1 - u) ** 2, q = 3 * u * u * (1 - u), d = u ** 3; out.push([a * p0[0] + b * p1[0] + q * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + q * p2[1] + d * p3[1]]); }
    }
    return out;
  });
  for (let y = cy; y < cy + CH; y++) {
    const yc = y + 0.5, xs = [];
    for (const pl of polys) for (let j = 0; j < pl.length; j++) { const a = pl[j], b = pl[(j + 1) % pl.length]; if ((a[1] <= yc) !== (b[1] <= yc)) xs.push(a[0] + (yc - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
    xs.sort((a, b) => a - b);
    for (let j = 0; j + 1 < xs.length; j += 2) for (let x = Math.round(xs[j]); x < Math.round(xs[j + 1]); x++) if (x >= cx && x < cx + CW) img[y * W + x] = 0;
  }
});
const raw = Buffer.alloc((W + 1) * H);
for (let y = 0; y < H; y++) { raw[y * (W + 1)] = 0; for (let x = 0; x < W; x++) raw[y * (W + 1) + 1 + x] = img[y * W + x]; }
const T = []; for (let n = 0; n < 256; n++) { let q = n; for (let k = 0; k < 8; k++) q = q & 1 ? 0xedb88320 ^ (q >>> 1) : q >>> 1; T[n] = q >>> 0; }
const crc = (b) => { let r = 0xffffffff; for (const x of b) r = T[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const q = Buffer.alloc(4); q.writeUInt32BE(crc(td)); return Buffer.concat([l, td, q]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8;
fs.writeFileSync(arqPng, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
console.log('Tabela de desenhos:', arqPng);
