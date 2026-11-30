'use strict';
// Condutores habilitados e autorizações de autocondução (IN SCI nº 04/2013 e Decreto nº 2602/2013).
// LGPD: guardamos só nome, nº da CNH, categoria e validade.
const U = require('./util');
const B = require('./banco');
const W = require('./web');
const { ATIVO } = require('./consultas');

const CATEGORIAS = ['A', 'B', 'AB', 'C', 'AC', 'D', 'AD', 'E', 'AE'];
const DIAS_CNH = 30, DIAS_AUTORIZACAO = 15;
const normNome = (n) => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const somaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const diasAte = (iso, hoje = U.hoje()) => Math.round((Date.parse(iso + 'T12:00:00') - Date.parse(hoje + 'T12:00:00')) / 864e5);
const dataExtenso = (iso) => { const [y, m, d] = String(iso).split('-'); return `${Number(d)} de ${U.MESES[Number(m) - 1].toLowerCase()} de ${y}`; };
const placaTraco = (p) => { p = U.normPlaca(p); return p.length === 7 ? p.slice(0, 3) + '-' + p.slice(3) : p; };

function situacaoCnh(c, hoje = U.hoje()) {
  const d = diasAte(c.cnh_validade, hoje);
  if (d < 0) return { nivel: 'bad', texto: `CNH vencida desde ${U.fdata(c.cnh_validade)}` };
  if (d <= DIAS_CNH) return { nivel: 'warn', texto: `CNH vence em ${d} dia(s) (${U.fdata(c.cnh_validade)})` };
  return { nivel: 'ok', texto: `válida até ${U.fdata(c.cnh_validade)}` };
}
function situacaoAutorizacao(a, hoje = U.hoje()) {
  if (a.revogada_em) return { nivel: 'neutral', texto: 'revogada' };
  if (a.data_fim < hoje) return { nivel: 'neutral', texto: 'vencida' };
  if (a.data_inicio > hoje) return { nivel: 'warn', texto: 'a começar' };
  const d = diasAte(a.data_fim, hoje);
  return d <= DIAS_AUTORIZACAO ? { nivel: 'warn', texto: `vigente · vence em ${d} dia(s)` } : { nivel: 'ok', texto: 'vigente' };
}

const condutor = (id) => B.get(`SELECT * FROM condutores WHERE id=? AND ${ATIVO}`, Number(id));
function condutoresDoEscopo(req, soAtivos) {
  const f = W.filtroEscopo(req);
  return B.all(`SELECT * FROM condutores WHERE ${ATIVO} AND ${f.sql} ${soAtivos ? 'AND ativo=1' : ''} ORDER BY nome COLLATE NOCASE`, ...f.p);
}
function autorizacoes(where, ...p) {
  return B.all(`SELECT a.*, c.nome condutor, c.cnh_numero, c.cnh_validade, (SELECT GROUP_CONCAT(v.placa, ' ') FROM autorizacao_veiculos av JOIN veiculos v ON v.id=av.veiculo_id WHERE av.autorizacao_id=a.id) placas
    FROM autorizacoes a JOIN condutores c ON c.id=a.condutor_id WHERE a.excluido_em IS NULL AND ${where} ORDER BY a.data_fim DESC, a.id DESC`, ...p);
}
const autorizacao = (id) => autorizacoes('a.id=?', Number(id))[0] || null;

// autorização válida (não revogada) do condutor para o veículo na data
const autorizado = (condutorId, veiculoId, data) => !!B.get(`SELECT 1 FROM autorizacoes a WHERE a.excluido_em IS NULL AND a.revogada_em IS NULL AND a.condutor_id=? AND ? BETWEEN a.data_inicio AND a.data_fim
  AND (a.todos_veiculos=1 OR EXISTS (SELECT 1 FROM autorizacao_veiculos av WHERE av.autorizacao_id=a.id AND av.veiculo_id=?))`, condutorId, data, veiculoId);
// texto dos veículos de uma autorização
const veiculosTexto = (a) => (a.todos_veiculos ? 'todos os veículos da secretaria' : String(a.placas || '').split(' ').filter(Boolean).map(placaTraco).join(', '));

// aviso para a viagem (não impede o lançamento). Só vale para secretarias que já usam o cadastro de condutores.
function avisoViagem(v, nomeCondutor, data) {
  if (!B.get(`SELECT 1 FROM condutores WHERE secretaria_id=? AND ${ATIVO} LIMIT 1`, v.secretaria_id)) return null;
  const c = B.all(`SELECT * FROM condutores WHERE secretaria_id=? AND ${ATIVO}`, v.secretaria_id).find((x) => normNome(x.nome) === normNome(nomeCondutor));
  if (!c) return `${nomeCondutor} não está no cadastro de condutores desta secretaria.`;
  if (c.cnh_validade < data) return `a CNH de ${c.nome} estava vencida em ${U.fdata(data)}.`;
  if (!autorizado(c.id, v.id, data)) return `${c.nome} não tinha autorização vigente para o veículo ${placaTraco(v.placa)} em ${U.fdata(data)}.`;
  return null;
}

// alertas do Painel: CNH, autorização vencendo e viagens com condutor sem autorização
function alertas(req, hoje = U.hoje()) {
  const out = [];
  const add = (nivel, texto, placa) => out.push({ nivel, texto, v: { placa: placa || '' }, link: '/condutores' });
  for (const c of condutoresDoEscopo(req, true)) {
    const s = situacaoCnh(c, hoje);
    if (s.nivel !== 'ok') add(s.nivel, `${c.nome}: ${s.texto}.`);
  }
  const f = W.filtroEscopo(req, 'a.secretaria_id');
  for (const a of autorizacoes(`a.revogada_em IS NULL AND a.data_fim BETWEEN ? AND ? AND ${f.sql}`, hoje, somaDias(hoje, DIAS_AUTORIZACAO), ...f.p)) {
    add('warn', `Autorização de ${a.condutor} vence em ${U.fdata(a.data_fim)} (${veiculosTexto(a)}).`);
  }
  // viagens desde a primeira autorização da secretaria, nos últimos 60 dias
  const desde = somaDias(hoje, -60);
  const fv = W.filtroEscopo(req, 't.secretaria_id');
  const viagens = B.all(`SELECT t.veiculo_id, t.secretaria_id, t.condutor, t.data, v.placa FROM viagens t JOIN veiculos v ON v.id=t.veiculo_id
    WHERE t.excluido_em IS NULL AND t.data>=? AND ${fv.sql}
    AND t.data >= (SELECT MIN(a.data_inicio) FROM autorizacoes a WHERE a.secretaria_id=t.secretaria_id AND a.excluido_em IS NULL)`, desde, ...fv.p);
  const grupos = new Map();
  for (const t of viagens) {
    const aviso = avisoViagem({ id: t.veiculo_id, secretaria_id: t.secretaria_id, placa: t.placa }, t.condutor, t.data);
    if (!aviso) continue;
    const k = normNome(t.condutor) + '|' + t.placa;
    const g = grupos.get(k) || { n: 0, t, aviso }; g.n++; grupos.set(k, g);
  }
  for (const { n, t } of grupos.values()) add('warn', `${n} viagem(ns) de ${t.condutor} no ${placaTraco(t.placa)} sem autorização vigente ou com CNH vencida.`, t.placa);
  return out;
}

module.exports = { CATEGORIAS, normNome, situacaoCnh, situacaoAutorizacao, condutor, condutoresDoEscopo, autorizacoes, autorizacao, autorizado, veiculosTexto, avisoViagem, alertas, dataExtenso, placaTraco, somaDias };
