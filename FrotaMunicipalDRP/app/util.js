'use strict';
// Funções utilitárias da Frota Municipal DRP (formatação pt-BR, datas, senhas)
const crypto = require('node:crypto');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nf = (min, max) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max });
const NF0 = nf(0, 0), NF1 = nf(1, 1), NF2 = nf(2, 2), NF3 = nf(3, 3);
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const ok = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
const n0 = (v) => (ok(v) ? NF0.format(v) : '');
const n1 = (v) => (ok(v) ? NF1.format(v) : '');
const n2 = (v) => (ok(v) ? NF2.format(v) : '');
const n3 = (v) => (ok(v) ? NF3.format(v) : '');
const brl = (v) => BRL.format(Number(v) || 0);

// aceita "236.610", "44,880", "1.234,56", "1234.5"
function num(v) {
  if (v === '' || v === null || v === undefined) return null;
  let t = String(v).trim();
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// números com casas decimais (litros, R$): "44,880" ou "44.88" -> ponto é decimal quando não há vírgula
function dec(v) {
  if (v === '' || v === null || v === undefined) return null;
  let t = String(v).trim().replace(/^R\$\s*/, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
const horaValida = (h) => { const m = String(h || '').match(/^(\d{1,2}):(\d{2})$/); return !!m && Number(m[1]) < 24 && Number(m[2]) < 60; };

const pad = (n) => String(n).padStart(2, '0');
function hoje() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function agora() { const d = new Date(); return `${hoje()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; }
const mesAtual = () => hoje().slice(0, 7);
function fdata(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; }
function fdataHora(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : ''; }
const dataValida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const nomeMes = (ym) => { const [y, m] = String(ym).split('-'); return MESES[Number(m) - 1] ? `${MESES[Number(m) - 1]} de ${y}` : ''; };

// horas "9:30" -> minutos; viagem que passa da meia-noite soma 24 h
const toMin = (h) => { const m = String(h || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
function tempoViagem(t) {
  const a = toMin(t.hora_saida), b = toMin(t.hora_chegada);
  if (a === null || b === null) return null;
  return b >= a ? b - a : b + 1440 - a;
}
const fmin = (m) => (m === null || m === undefined ? '' : `${Math.floor(m / 60)}:${pad(m % 60)}`);

const normPlaca = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const placaValida = (p) => /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(normPlaca(p));
const soDigitos = (t) => String(t || '').replace(/\D/g, '');
const COMB = { G: 'Gasolina', A: 'Álcool/Etanol', D: 'Diesel' };
function combCodigo(c) {
  c = String(c || '').toUpperCase();
  if (/^D$|DIESEL|S-?10|S-?500/.test(c)) return 'D';
  if (/^[AE]$|ETANOL|ALCOOL|ÁLCOOL/.test(c)) return 'A';
  if (/^G$|GASOL/.test(c)) return 'G';
  return '';
}

function hashSenha(senha, sal) {
  sal = sal || crypto.randomBytes(16).toString('hex');
  return { sal, hash: crypto.pbkdf2Sync(String(senha), sal, 120000, 32, 'sha256').toString('hex') };
}
function confereSenha(senha, sal, hash) {
  const h = crypto.pbkdf2Sync(String(senha), sal, 120000, 32, 'sha256');
  const esperado = Buffer.from(String(hash), 'hex');
  return esperado.length === h.length && crypto.timingSafeEqual(h, esperado);
}
const token = () => crypto.randomBytes(24).toString('hex');
const COLLATOR = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

module.exports = {
  esc, n0, n1, n2, n3, brl, num, dec, horaValida, hoje, agora, mesAtual, fdata, fdataHora, dataValida, MESES, nomeMes,
  toMin, tempoViagem, fmin, normPlaca, placaValida, soDigitos, COMB, combCodigo, hashSenha, confereSenha, token, COLLATOR,
};
