'use strict';
// Consultas usadas em várias telas (km atual, troca de óleo, veículos do escopo)
const B = require('./banco');
const W = require('./web');

const ATIVO = 'excluido_em IS NULL';
const COLS_VEIC = `id, placa, modelo, ano, chassi, renavam, secretaria_id, combustivel, km_inicial, consumo_ref, intervalo_oleo,
  (foto IS NOT NULL AND foto<>'') AS tem_foto, criado_por, criado_em, atualizado_em, exemplo`;

function veiculosDoEscopo(req) {
  const f = W.filtroEscopo(req);
  return B.all(`SELECT ${COLS_VEIC} FROM veiculos WHERE ${ATIVO} AND ${f.sql} ORDER BY placa`, ...f.p);
}
const veiculo = (id) => B.get(`SELECT ${COLS_VEIC} FROM veiculos WHERE id=? AND ${ATIVO}`, Number(id));

// maior km conhecido do veículo (km inicial, viagens, abastecimentos e manutenções válidos)
function kmAtual(v) {
  const r = B.get(`SELECT MAX(k) k FROM (
    SELECT MAX(COALESCE(km_chegada, km_saida)) k FROM viagens WHERE veiculo_id=? AND ${ATIVO}
    UNION ALL SELECT MAX(hodometro) FROM abastecimentos WHERE veiculo_id=? AND ${ATIVO}
    UNION ALL SELECT MAX(km) FROM manutencoes WHERE veiculo_id=? AND ${ATIVO})`, v.id, v.id, v.id);
  return Math.max(Number(v.km_inicial) || 0, Number(r && r.k) || 0);
}
function ultimaTrocaOleo(v) {
  return B.get(`SELECT * FROM manutencoes WHERE veiculo_id=? AND tipo='Troca de óleo' AND ${ATIVO} ORDER BY km DESC LIMIT 1`, v.id);
}
function infoOleo(v) {
  const k = kmAtual(v), uo = ultimaTrocaOleo(v), int = Number(v.intervalo_oleo) || 10000;
  const base = uo ? Number(uo.km) || 0 : Number(v.km_inicial) || 0;
  const falta = base + int - k;
  return { k, base, prox: base + int, falta, pct: Math.max(0, Math.min(1, (k - base) / int)), nivel: falta <= 0 ? 'bad' : falta <= 1000 ? 'warn' : 'ok', temHistorico: !!uo };
}
const ultimaViagem = (v) => B.get(`SELECT * FROM viagens WHERE veiculo_id=? AND ${ATIVO} ORDER BY data DESC, km_saida DESC LIMIT 1`, v.id);
const temLancamentos = (veicId) => !!B.get(`SELECT 1 FROM viagens WHERE veiculo_id=? AND ${ATIVO}
  UNION ALL SELECT 1 FROM abastecimentos WHERE veiculo_id=? AND ${ATIVO} UNION ALL SELECT 1 FROM manutencoes WHERE veiculo_id=? AND ${ATIVO} LIMIT 1`, veicId, veicId, veicId);

module.exports = { ATIVO, COLS_VEIC, veiculosDoEscopo, veiculo, kmAtual, infoOleo, ultimaViagem, temLancamentos };
