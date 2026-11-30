'use strict';
// =====================================================================
//  LEITOR DO RELATÓRIO DO POSTO (PDF) — sem bibliotecas externas
//  O posto gera o relatório "CONSUMO POR CLIENTE" pela impressora "Microsoft Print to PDF",
//  que transforma cada letra num desenho (não fica texto dentro do PDF). Como a fonte tem
//  todas as letras com a mesma largura, cada linha é dividida em "casas" e cada letra é
//  reconhecida pelo próprio desenho, comparando com o dicionário posto-glifos.json.
//  Se o PDF tiver texto de verdade, ele também é lido (operadores Tj/TJ).
// =====================================================================
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

const ARQ_GLIFOS = path.join(__dirname, 'posto-glifos.json');
let GLIFOS = null;
// dicionário: [{ c: letra, k: tipos de traço, ss: pontos normalizados }]
const glifos = () => (GLIFOS ||= fs.existsSync(ARQ_GLIFOS) ? JSON.parse(fs.readFileSync(ARQ_GLIFOS, 'utf8')) : []);

// ---------------------------------------------------------------- estrutura do PDF
function objetos(buf) {
  const s = buf.toString('latin1'), mapa = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  while ((m = re.exec(s))) {
    const ini = m.index + m[0].length, fim = s.indexOf('endobj', ini);
    if (fim < 0) break;
    const corpo = s.slice(ini, fim);
    const st = corpo.search(/stream\r?\n/);
    let dados = null;
    if (st >= 0) {
      const a = ini + st + corpo.slice(st).match(/stream\r?\n/)[0].length;
      const e = s.lastIndexOf('endstream', fim);
      let bruto = buf.subarray(a, e);
      if (/\/FlateDecode/.test(corpo.slice(0, st))) { try { bruto = zlib.inflateSync(bruto); } catch { try { bruto = zlib.inflateSync(bruto.subarray(0, bruto.length - 2)); } catch { bruto = Buffer.alloc(0); } } }
      dados = bruto;
    }
    mapa.set(Number(m[1]), { dic: st >= 0 ? corpo.slice(0, st) : corpo, dados });
    re.lastIndex = fim;
  }
  return mapa;
}
const refs = (txt) => [...String(txt).matchAll(/(\d+)\s+0\s+R/g)].map((x) => Number(x[1]));

// conteúdo de cada página, na ordem
function paginas(buf) {
  if (/\/Encrypt\b/.test(buf.toString('latin1'))) throw new Error('PDF protegido por senha.');
  const objs = objetos(buf), out = [];
  const raiz = [...objs.values()].find((o) => /\/Type\s*\/Pages\b/.test(o.dic) && !/\/Parent/.test(o.dic)) || [...objs.values()].find((o) => /\/Type\s*\/Pages\b/.test(o.dic));
  const visita = (n) => {
    const o = objs.get(n); if (!o) return;
    if (/\/Type\s*\/Pages\b/.test(o.dic)) { const k = o.dic.match(/\/Kids\s*\[([^\]]*)\]/); if (k) refs(k[1]).forEach(visita); return; }
    const c = o.dic.match(/\/Contents\s*(\[[^\]]*\]|\d+\s+0\s+R)/);
    if (c) out.push(Buffer.concat(refs(c[1]).map((r) => (objs.get(r) || {}).dados || Buffer.alloc(0)).flatMap((b) => [b, Buffer.from('\n')])).toString('latin1'));
  };
  if (raiz) { const k = raiz.dic.match(/\/Kids\s*\[([^\]]*)\]/); if (k) refs(k[1]).forEach(visita); }
  return out;
}

// ---------------------------------------------------------------- PDF com texto de verdade
function textoReal(conteudo) {
  if (!/\bBT\b/.test(conteudo)) return null;
  const linhas = []; let atual = [], y = null;
  const re = /(-?[\d.]+)\s+(-?[\d.]+)\s+(?:Td|TD)|(-?[\d.]+\s+){4}(-?[\d.]+)\s+(-?[\d.]+)\s+Tm|\((?:\\.|[^\\)])*\)\s*Tj|\[(?:[^\]])*\]\s*TJ|T\*|ET/g;
  let m;
  const str = (t) => t.replace(/\\([nrtbf()\\]|\d{1,3})/g, (x, c) => (/\d/.test(c) ? String.fromCharCode(parseInt(c, 8)) : { n: '\n', r: '', t: '\t', b: '', f: '', '(': '(', ')': ')', '\\': '\\' }[c]));
  while ((m = re.exec(conteudo))) {
    const t = m[0];
    if (/T[dD]$/.test(t)) { if (Number(m[2]) !== 0) { linhas.push(atual.join('')); atual = []; } }
    else if (/Tm$/.test(t)) { const ny = Number(m[6]); if (y !== null && Math.abs(ny - y) > 1) { linhas.push(atual.join('')); atual = []; } y = ny; }
    else if (/Tj$/.test(t)) atual.push(str(t.slice(t.indexOf('(') + 1, t.lastIndexOf(')'))));
    else if (/TJ$/.test(t)) atual.push([...t.matchAll(/\((?:\\.|[^\\)])*\)/g)].map((x) => str(x[0].slice(1, -1))).join(''));
    else if (t === 'T*') { linhas.push(atual.join('')); atual = []; }
  }
  linhas.push(atual.join(''));
  return linhas.filter((l) => l.trim());
}

// ---------------------------------------------------------------- PDF "desenhado" (letras viraram formas)
// cada bloco q...cm...f...Q é uma linha do relatório; as coordenadas dentro do bloco correm ao longo da linha
function blocosDesenhados(conteudo) {
  const tk = conteudo.split(/\s+/).filter(Boolean);
  const blocos = []; let pilha = [], nums = [], atual = null, sub = null, ty = 0;
  const fecha = () => { if (sub && sub.pts.length) atual.subs.push(sub); sub = null; };
  for (const t of tk) {
    if (/^-?\d*\.?\d+$/.test(t)) { nums.push(Number(t)); continue; }
    if (t === 'q') pilha.push(ty);
    else if (t === 'Q') { ty = pilha.pop() || 0; }
    else if (t === 'cm') { const v = nums.slice(-6); if (v[0] === 1 && v[3] === 1) ty = v[5]; }
    else if (t === 'm') { if (!atual) atual = { y: ty, subs: [] }; fecha(); sub = { ops: 'm', pts: [nums.slice(-2)] }; }
    else if (t === 'l' && sub) { sub.ops += 'l'; sub.pts.push(nums.slice(-2)); }
    else if (t === 'c' && sub) { sub.ops += 'c'; const v = nums.slice(-6); sub.pts.push(v.slice(0, 2), v.slice(2, 4), v.slice(4, 6)); }
    else if (t === 'h') fecha();
    else if (t === 'f' || t === 'f*') { fecha(); if (atual) blocos.push(atual); atual = null; }
    nums = [];
  }
  return blocos;
}

function larguraLetra(blocos) {
  // a linha com mais desenhos (bordas "+-----") dá o passo entre letras: distância total / quantidade
  const b = blocos.reduce((a, x) => (x.subs.length > (a ? a.subs.length : 0) ? x : a), null);
  if (!b || b.subs.length < 3) return null;
  const xs = b.subs.map((s) => Math.min(...s.pts.map((p) => p[0]))).sort((a, c) => a - c);
  return (xs[xs.length - 1] - xs[0]) / (xs.length - 1);
}

// separa as letras de uma linha: desenhos que se sobrepõem na horizontal (acento, pingo do i) são a mesma letra
function letrasDaLinha(subs, adv) {
  const itens = subs.map((s) => { const xs = s.pts.map((p) => p[0]); return { s, a: Math.min(...xs), b: Math.max(...xs) }; }).sort((x, y) => x.a - y.a);
  const letras = [];
  for (const it of itens) {
    const ult = letras[letras.length - 1];
    if (ult && it.a < ult.b - adv * 0.02) { ult.subs.push(it.s); ult.b = Math.max(ult.b, it.b); } else letras.push({ subs: [it.s], a: it.a, b: it.b });
  }
  return letras;
}

// forma de uma letra: pontos em frações da largura da letra; x a partir da borda esquerda da letra,
// y a partir da linha de base (assim vírgula e apóstrofo não se confundem)
function forma(subs, adv) {
  let x0 = Infinity;
  for (const s of subs) for (const p of s.pts) if (p[0] < x0) x0 = p[0];
  const ss = subs.map((s) => ({ ops: s.ops, pts: s.pts.map((p) => [(p[0] - x0) / adv, p[1] / adv]) }));
  ss.sort((a, b) => a.ops.localeCompare(b.ops) || a.pts[0][0] - b.pts[0][0] || a.pts[0][1] - b.pts[0][1]);
  return { k: ss.map((s) => s.ops).join('|'), ss };
}
const TOLERANCIA = 0.06; // diferença máxima aceita (fração da largura da letra)
function distancia(a, b) {
  if (a.k !== b.k) return Infinity;
  let m = 0;
  for (let i = 0; i < a.ss.length; i++) {
    const A = a.ss[i].pts, Bp = b.ss[i].pts;
    for (let j = 0; j < A.length; j++) m = Math.max(m, Math.abs(A[j][0] - Bp[j][0]), Math.abs(A[j][1] - Bp[j][1]));
  }
  return m;
}
function reconhecer(f) {
  let melhor = null, d = Infinity;
  for (const g of glifos()) { const x = distancia(g, f); if (x < d) { d = x; melhor = g; } }
  return melhor && d <= TOLERANCIA ? melhor.c : null;
}

// converte o PDF desenhado em linhas de texto; devolve também quantas letras não foram reconhecidas
function linhasDesenhadas(conteudo) {
  const blocos = blocosDesenhados(conteudo);
  const adv = larguraLetra(blocos);
  if (!adv) return { linhas: [], desconhecidas: 0 };
  let desconhecidas = 0;
  const porLinha = new Map();
  for (const b of blocos) { const k = b.y.toFixed(1); if (!porLinha.has(k)) porLinha.set(k, []); porLinha.get(k).push(...b.subs); }
  const linhas = [...porLinha.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([, subs]) => {
    const casas = new Map();
    for (const l of letrasDaLinha(subs, adv)) {
      let c = Math.max(0, Math.round((l.a + l.b) / 2 / adv - 0.5));
      while (casas.has(c)) c++;
      const ch = reconhecer(forma(l.subs, adv));
      if (ch === null) desconhecidas++;
      casas.set(c, ch === null ? '□' : ch);
    }
    const max = casas.size ? Math.max(...casas.keys()) : -1;
    let txt = '';
    for (let c = 0; c <= max; c++) txt += casas.has(c) ? casas.get(c) : ' ';
    return txt.replace(/\s+$/, '');
  });
  return { linhas, desconhecidas, adv };
}

// texto do relatório, página por página
function lerPdf(buf) {
  const pags = paginas(buf);
  if (!pags.length) throw new Error('Não encontrei páginas neste PDF.');
  const linhas = [];
  let desenhado = false, desconhecidas = 0;
  for (const c of pags) {
    const t = textoReal(c);
    if (t && t.length) { linhas.push(...t); continue; }
    desenhado = true;
    const r = linhasDesenhadas(c);
    linhas.push(...r.linhas);
    desconhecidas += r.desconhecidas;
  }
  return { linhas, desenhado, desconhecidas };
}

module.exports = { lerPdf, letrasDaLinha, forma, distancia, linhasDesenhadas, blocosDesenhados, larguraLetra, paginas, ARQ_GLIFOS };
