'use strict';
// Alertas do Painel (docs/ESPECIFICACAO.md, seção 6), calculados para os veículos que o usuário enxerga.
//   bad  (vermelho): óleo vencido, km voltando para trás, hodômetro menor que o anterior, talão repetido
//   warn (amarelo) : óleo a ≤ 1.000 km, viagem sem chegada, lacuna de km, hodômetro fora da viagem
const U = require('./util');
const B = require('./banco');
const C = require('./consultas');
const { ATIVO } = C;

const MESES_LACUNA = 6; // lacunas de km só dos últimos meses (as antigas já foram conferidas)

function inicioJanela(hoje) {
  const d = new Date(hoje + 'T12:00:00');
  d.setMonth(d.getMonth() - MESES_LACUNA);
  return d.toISOString().slice(0, 10);
}

function alertasVeiculo(v, hoje = U.hoje()) {
  const out = [];
  const add = (nivel, texto, link) => out.push({ nivel, texto, v, link });
  const o = C.infoOleo(v);
  const temViagem = !!B.get(`SELECT 1 FROM viagens WHERE veiculo_id=? AND ${ATIVO} LIMIT 1`, v.id);
  if (o.temHistorico || temViagem) {
    if (o.falta <= 0) add('bad', `Troca de óleo vencida há ${U.n0(-o.falta)} km (última em ${U.n0(o.base)} km).`, '/manutencoes');
    else if (o.falta <= 1000) add('warn', `Troca de óleo em ${U.n0(o.falta)} km.`, '/manutencoes');
  }

  const desde = inicioJanela(hoje);
  const viagens = B.all(`SELECT * FROM viagens WHERE veiculo_id=? AND ${ATIVO} AND data>=? ORDER BY data, km_saida, id`, v.id, desde);
  let ant = null;
  for (const t of viagens) {
    const link = `/viagens?v=${v.id}&mes=${t.data.slice(0, 7)}`;
    if (t.km_chegada === null && t.data < hoje) add('warn', `Viagem de ${U.fdata(t.data)} (${t.destino}) sem km de chegada.`, link);
    if (ant && ant.km_chegada !== null) {
      const g = t.km_saida - ant.km_chegada;
      if (g > 2) add('warn', `${U.n0(g)} km sem registro entre ${U.fdata(ant.data)} e ${U.fdata(t.data)}.`, link);
      if (g < 0) add('bad', `Km de saída em ${U.fdata(t.data)} (${U.n0(t.km_saida)}) é menor que a chegada anterior (${U.fdata(ant.data)}, ${U.n0(ant.km_chegada)}).`, link);
    }
    ant = t;
  }

  const abs = B.all(`SELECT a.*, t.km_saida t_saida, t.km_chegada t_chegada, t.data t_data FROM abastecimentos a
    LEFT JOIN viagens t ON t.id=a.viagem_id AND t.excluido_em IS NULL WHERE a.veiculo_id=? AND a.excluido_em IS NULL AND a.data>=? ORDER BY a.data, a.hodometro, a.id`, v.id, desde);
  let ph = null;
  for (const a of abs) {
    const link = `/abastecimentos?mes=${a.data.slice(0, 7)}`;
    if (ph && a.hodometro !== null && ph.hodometro !== null && a.data > ph.data && a.hodometro < ph.hodometro) {
      add('bad', `Hodômetro do talão ${a.talao} (${U.fdata(a.data)}) é menor que o do abastecimento anterior.`, link);
    }
    if (a.t_saida !== null && a.t_saida !== undefined && a.hodometro !== null && (a.hodometro < a.t_saida - 2 || a.hodometro > (a.t_chegada ?? a.t_saida) + 2)) {
      add('warn', `Hodômetro do talão ${a.talao} fora do km da viagem de ${U.fdata(a.t_data)}.`, link);
    }
    if (a.hodometro !== null) ph = a;
  }
  return out;
}

function alertas(veiculos, hoje) {
  const out = veiculos.flatMap((v) => alertasVeiculo(v, hoje));
  // talões repetidos (só aparecem se vieram de importação antiga; o lançamento normal já impede)
  if (veiculos.length) {
    const ids = veiculos.map((v) => v.id);
    const reps = B.all(`SELECT talao_num, MIN(talao) talao, COUNT(*) n, MIN(veiculo_id) veic FROM abastecimentos WHERE ${ATIVO}
      AND veiculo_id IN (${ids.map(() => '?').join(',')}) GROUP BY talao_num HAVING COUNT(*)>1`, ...ids);
    for (const r of reps) out.push({ nivel: 'bad', texto: `Talão nº ${r.talao} lançado ${r.n} vezes.`, v: veiculos.find((v) => v.id === r.veic), link: '/abastecimentos' });
  }
  return out.sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'bad' ? -1 : 1));
}

module.exports = { alertas, alertasVeiculo };
