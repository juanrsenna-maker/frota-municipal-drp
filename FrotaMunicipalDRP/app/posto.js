'use strict';
// Interpreta o relatório do posto (PDF ou CSV) e devolve as linhas de abastecimento para revisão.
// Formato principal: "CONSUMO POR CLIENTE" do Posto Fronteira (colunas separadas por "|").
// Outros formatos caem numa leitura aproximada (como no protótipo) e SEMPRE passam pela revisão.
const U = require('./util');
const { lerPdf } = require('./posto-pdf');

const dataISO = (d) => { const m = String(d || '').match(/(\d{2})\/(\d{2})\/(\d{2,4})/); if (!m) return ''; const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2]}-${m[1]}`; };
// combustível pela descrição; vazio = mercadoria (óleo, ARLA, filtro...)
function combDaDescricao(desc) {
  const d = String(desc || '').toUpperCase();
  if (/ARLA/.test(d)) return '';
  if (/DIESEL|S-?10\b|S-?500/.test(d)) return 'D';
  if (/ETANOL|ALCOOL|ÁLCOOL/.test(d)) return 'A';
  if (/GASOL/.test(d)) return 'G';
  return '';
}

// ---------------------------------------------------------------- "CONSUMO POR CLIENTE"
function lerConsumoPorCliente(linhas) {
  const r = { formato: 'Consumo por cliente', periodoIni: '', periodoFim: '', cliente: '', linhas: [], total: null };
  for (const l of linhas) {
    const p = l.match(/Per[ií]odo:\s*(\d{2}\/\d{2}\/\d{4})\s*a\s*(\d{2}\/\d{2}\/\d{4})/);
    if (p) { r.periodoIni = dataISO(p[1]); r.periodoFim = dataISO(p[2]); }
    const c = l.match(/Cliente:\s*\d+\s*-\s*(.+?)\s{2,}|Cliente:\s*\d+\s*-\s*(.+)$/);
    if (c && !r.cliente) r.cliente = (c[1] || c[2] || '').trim();
    if (/^\|\s*Total do cliente/i.test(l)) {
      const n = l.split('|').map((x) => x.trim());
      r.total = { quantidade: U.dec(n[2]), valor: U.dec(n[5]), desconto: U.dec(n[6]), valorFinal: U.dec(n[7]) };
      continue;
    }
    const m = l.match(/^\|\s*(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})\s*\|/);
    if (!m) continue;
    const c2 = l.split('|').map((x) => x.trim());
    // | data hora | placa | km | cp/nf | doc | descrição | quantidade | un | preço | valor | desc | valor final |
    const [, , placa, km, cupom, , descricao, qtd, un, preco, valor, desc, valorFinal] = c2;
    r.linhas.push({
      data: dataISO(m[1]), hora: m[2], placa: U.normPlaca(placa), km: U.num(km), cupom: (cupom || '').replace(/\D/g, ''), descricao: descricao || '',
      quantidade: U.dec(qtd), unidade: (un || '').toUpperCase(), preco: U.dec(preco), valorBruto: U.dec(valor), desconto: U.dec(desc), valor: U.dec(valorFinal),
      combustivel: (un || '').toUpperCase() === 'L' ? combDaDescricao(descricao) : '',
    });
  }
  return r;
}

// ---------------------------------------------------------------- CSV (cabeçalho com nomes de colunas)
function lerCsv(texto) {
  const linhas = texto.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!linhas.length) return null;
  const sep = (linhas[0].match(/;/g) || []).length >= (linhas[0].match(/,/g) || []).length ? ';' : ',';
  const quebra = (l) => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
  const cab = quebra(linhas[0]).map((h) => h.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
  const col = (...nomes) => cab.findIndex((h) => nomes.some((n) => h.includes(n)));
  const iD = col('DATA'), iP = col('PLACA'), iQ = col('LITRO', 'QUANT', 'QTD'), iV = col('VALOR FINAL', 'TOTAL', 'VALOR'), iK = col('KM', 'HODOM'), iC = col('COMB', 'PRODUTO', 'DESCR');
  if (iD < 0 || iP < 0 || iQ < 0) return null;
  const r = { formato: 'Planilha CSV', periodoIni: '', periodoFim: '', cliente: '', linhas: [], total: null };
  for (const l of linhas.slice(1)) {
    const c = quebra(l);
    const data = dataISO(c[iD]) || (/^\d{4}-\d{2}-\d{2}/.test(c[iD]) ? c[iD].slice(0, 10) : '');
    if (!data) continue;
    const desc = iC >= 0 ? c[iC] : '';
    r.linhas.push({ data, hora: '', placa: U.normPlaca(c[iP]), km: iK >= 0 ? U.num(c[iK]) : null, cupom: '', descricao: desc, quantidade: U.dec(c[iQ]), unidade: 'L',
      preco: null, valorBruto: null, desconto: null, valor: iV >= 0 ? U.dec(c[iV]) : null, combustivel: U.combCodigo(desc) || combDaDescricao(desc) });
  }
  return r;
}

// ---------------------------------------------------------------- leitura aproximada (outros formatos)
function lerAproximado(linhas) {
  const r = { formato: 'Leitura aproximada', periodoIni: '', periodoFim: '', cliente: '', linhas: [], total: null };
  let ultData = null, ultPlaca = null;
  const reP = /\b([A-Z]{3})[-\s]?(\d[A-Z0-9]\d{2})\b/, reD = /\b(\d{2})\/(\d{2})\/(\d{2,4})\b/;
  for (const bruta of linhas) {
    const l = bruta.toUpperCase(), pm = l.match(reP), dm = l.match(reD);
    if (pm) ultPlaca = pm[1] + pm[2];
    if (dm) ultData = dataISO(dm[0]);
    const resto = l.replace(reD, ' ').replace(reP, ' ').replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ');
    const decs = (resto.match(/\d{1,3}(?:\.\d{3})*,\d{1,4}/g) || []).map(U.dec);
    if (decs.length < 2 || !ultPlaca || !ultData) continue;
    const total = Math.max(...decs); let litros = null;
    for (const a of decs) for (const b of decs) if (a !== b && a !== total && b !== total && Math.abs(a * b - total) / total < 0.03 && b >= 3 && b <= 15 && a > b) litros = a;
    if (litros === null) { const cand = decs.filter((x) => x !== total && !(x >= 3 && x <= 15)); litros = cand.length ? Math.max(...cand) : null; }
    if (!litros) continue;
    const ints = (resto.replace(/\d{1,3}(?:\.\d{3})*,\d{1,4}/g, ' ').match(/\b\d{1,3}(?:\.\d{3})+\b|\b\d{4,7}\b/g) || []).map((s) => Number(s.replace(/\./g, ''))).filter((n) => n >= 100 && n < 2e6);
    r.linhas.push({ data: ultData, hora: '', placa: ultPlaca, km: ints.length ? Math.max(...ints) : null, cupom: '', descricao: '', quantidade: Math.round(litros * 1000) / 1000, unidade: 'L',
      preco: null, valorBruto: null, desconto: null, valor: Math.round(total * 100) / 100, combustivel: combDaDescricao(l) });
  }
  return r;
}

// ---------------------------------------------------------------- entrada única
function lerRelatorio(nome, buf) {
  let texto = [], aviso = '';
  if (/\.pdf$/i.test(nome) || buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    const p = lerPdf(buf);
    texto = p.linhas;
    if (p.desconhecidas) aviso = `${p.desconhecidas} letra(s) do PDF não foram reconhecidas e aparecem como "□". Confira as linhas marcadas.`;
  } else {
    const t = buf.toString('utf8');
    const csv = lerCsv(t);
    if (csv && csv.linhas.length) return fechar(csv, '');
    texto = t.split(/\r?\n/);
  }
  const r = texto.some((l) => /Data\/Hora/.test(l) && /Placa/.test(l)) ? lerConsumoPorCliente(texto) : lerAproximado(texto);
  return fechar(r, aviso);
}

// confere a leitura com o "Total do cliente" impresso no próprio relatório
function fechar(r, aviso) {
  const soma = (k) => Math.round(r.linhas.reduce((s, l) => s + (l[k] || 0), 0) * 1000) / 1000;
  r.soma = { quantidade: soma('quantidade'), valor: soma('valor') };
  r.confere = r.total ? Math.abs(r.soma.quantidade - r.total.quantidade) < 0.001 && Math.abs(r.soma.valor - r.total.valorFinal) < 0.01 : null;
  r.aviso = aviso;
  if (!r.periodoIni && r.linhas.length) { const ds = r.linhas.map((l) => l.data).sort(); r.periodoIni = ds[0]; r.periodoFim = ds[ds.length - 1]; }
  return r;
}

module.exports = { lerRelatorio, lerConsumoPorCliente, lerCsv, lerAproximado, combDaDescricao, dataISO };
