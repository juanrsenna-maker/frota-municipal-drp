'use strict';
// Regras dos lançamentos (viagens, requisições de combustível, manutenções) e a folha do Controle Diário.
// Todas as validações valem no servidor, para qualquer nível.
const U = require('./util');
const B = require('./banco');
const C = require('./consultas');
const { ATIVO } = C;

const TIPOS_MANUT = ['Troca de óleo', 'Borracharia', 'Troca de pneu', 'Peça', 'Acessório', 'Revisão', 'Lavagem', 'Outro'];
const SALTO_KM = 1000; // km acima do atual que pedem confirmação (evita erro de digitação)
const VIAGEM_LONGA = 1500; // km numa única viagem que pedem confirmação

const viagem = (id) => B.get(`SELECT * FROM viagens WHERE id=? AND ${ATIVO}`, Number(id));
const abastecimento = (id) => B.get(`SELECT * FROM abastecimentos WHERE id=? AND ${ATIVO}`, Number(id));
const manutencao = (id) => B.get(`SELECT * FROM manutencoes WHERE id=? AND ${ATIVO}`, Number(id));
const abastDaViagem = (tid) => B.all(`SELECT * FROM abastecimentos WHERE viagem_id=? AND ${ATIVO} ORDER BY hodometro, id`, tid);

// chegada da viagem anterior (pela data e km) — sugestão do km de saída
function chegadaAnterior(veicId, data, ignorarId) {
  const t = B.get(`SELECT COALESCE(km_chegada, km_saida) k FROM viagens WHERE veiculo_id=? AND ${ATIVO} AND id<>? AND data<=?
    ORDER BY data DESC, km_saida DESC LIMIT 1`, veicId, ignorarId || 0, data || '9999-12-31');
  return t ? t.k : null;
}

// talão já usado (compara só os dígitos: "35.457" = "35457")
const talaoRepetido = (talao, ignorarId) => B.get(`SELECT a.*, v.placa FROM abastecimentos a JOIN veiculos v ON v.id=a.veiculo_id
  WHERE a.talao_num=? AND a.${ATIVO} AND a.id<>?`, U.soDigitos(talao), ignorarId || 0);

// hodômetro não pode ser menor que o do abastecimento anterior (por data) nem maior que o do seguinte
function conflitoHodometro(veicId, data, hod, ignorarId) {
  if (hod === null || hod === undefined) return null;
  const ant = B.get(`SELECT MAX(hodometro) h, MAX(data) d FROM abastecimentos WHERE veiculo_id=? AND ${ATIVO} AND id<>? AND data<? AND hodometro IS NOT NULL`, veicId, ignorarId || 0, data);
  if (ant && ant.h !== null && hod < ant.h) return `O hodômetro (${U.n0(hod)}) é menor que o de um abastecimento anterior deste veículo (${U.n0(ant.h)}).`;
  const seg = B.get(`SELECT MIN(hodometro) h FROM abastecimentos WHERE veiculo_id=? AND ${ATIVO} AND id<>? AND data>? AND hodometro IS NOT NULL`, veicId, ignorarId || 0, data);
  if (seg && seg.h !== null && hod > seg.h) return `O hodômetro (${U.n0(hod)}) é maior que o de um abastecimento posterior deste veículo (${U.n0(seg.h)}).`;
  return null;
}

// liga o abastecimento avulso à viagem do mesmo dia cujo km contém o hodômetro (±2 km)
function viagemDoHodometro(veicId, data, hod) {
  if (hod === null || hod === undefined) return null;
  const t = B.get(`SELECT id FROM viagens WHERE veiculo_id=? AND data=? AND ${ATIVO} AND ? BETWEEN km_saida-2 AND COALESCE(km_chegada, km_saida)+2
    ORDER BY km_saida LIMIT 1`, veicId, data, hod);
  return t ? t.id : null;
}

// ---------------------------------------------------------------- validação de cada tipo
// Devolve { erro } ou { confirmar } (valor estranho que o usuário precisa confirmar) ou { dados }.
function validarViagem(v, f, antiga, confirmado) {
  const d = {
    data: String(f.get('data') || ''), destino: String(f.get('destino') || '').trim().toUpperCase().slice(0, 120),
    km_saida: U.num(f.get('km_saida')), hora_saida: String(f.get('hora_saida') || '').trim(),
    km_chegada: U.num(f.get('km_chegada')), hora_chegada: String(f.get('hora_chegada') || '').trim(),
    condutor: String(f.get('condutor') || '').trim().toUpperCase().slice(0, 60), obs: String(f.get('obs') || '').trim().slice(0, 200),
  };
  if (!U.dataValida(d.data)) return { erro: 'Informe o dia da viagem.' };
  if (d.data > U.hoje()) return { erro: 'A data da viagem não pode ser futura.' };
  if (!d.destino) return { erro: 'Informe o destino (ex.: DRP/PP/ASR/DRP).' };
  if (!d.condutor) return { erro: 'Informe o condutor.' };
  if (d.km_saida === null) d.km_saida = chegadaAnterior(v.id, d.data, antiga && antiga.id) ?? C.kmAtual(v);
  d.km_saida = Math.round(d.km_saida);
  if (d.km_chegada !== null) d.km_chegada = Math.round(d.km_chegada);
  if (d.km_saida < 0 || d.km_saida > 3e6) return { erro: 'Km de saída fora do normal.' };
  if (d.km_chegada !== null && d.km_chegada < d.km_saida) return { erro: 'O km de chegada não pode ser menor que o de saída.' };
  if (d.hora_saida && !U.horaValida(d.hora_saida)) return { erro: 'Hora de saída inválida.' };
  if (d.hora_chegada && !U.horaValida(d.hora_chegada)) return { erro: 'Hora de chegada inválida.' };
  if (!confirmado) {
    const atual = C.kmAtual(v);
    if (d.km_saida > atual + SALTO_KM) return { confirmar: `O km de saída (${U.n0(d.km_saida)}) está ${U.n0(d.km_saida - atual)} km acima do km atual do veículo (${U.n0(atual)}).`, dados: d };
    if (d.km_chegada !== null && d.km_chegada - d.km_saida > VIAGEM_LONGA) return { confirmar: `Esta viagem teria ${U.n0(d.km_chegada - d.km_saida)} km.`, dados: d };
  }
  return { dados: d };
}

// requisição de combustível (avulsa ou dentro da viagem). prefixo = nomes dos campos no formulário
function validarAbastecimento(v, f, antigo, confirmado, opc = {}) {
  const p = opc.prefixo || '';
  const d = {
    data: opc.data || String(f.get(p + 'data') || ''), talao: String(f.get(p + 'talao') || '').trim().slice(0, 20),
    combustivel: String(f.get(p + 'combustivel') || '').toUpperCase(), litros: U.dec(f.get(p + 'litros')),
    hodometro: U.num(f.get(p + 'hodometro')), valor: U.dec(f.get(p + 'valor')),
    posto: String(f.get(p + 'posto') || (antigo && antigo.posto) || '').trim().slice(0, 80), obs: String(f.get(p + 'obs') || (antigo && antigo.obs) || '').trim().slice(0, 200),
  };
  if (d.hodometro === null && opc.hodPadrao != null) d.hodometro = opc.hodPadrao;
  if (d.hodometro !== null) d.hodometro = Math.round(d.hodometro);
  d.talao_num = U.soDigitos(d.talao);
  if (!U.dataValida(d.data)) return { erro: 'Informe a data do abastecimento.' };
  if (d.data > U.hoje()) return { erro: 'A data do abastecimento não pode ser futura.' };
  if (!d.talao_num) return { erro: 'Informe o nº da requisição (talão).' };
  const rep = talaoRepetido(d.talao, antigo && antigo.id);
  if (rep) return { erro: `O talão ${d.talao} já foi lançado em ${U.fdata(rep.data)} no veículo ${rep.placa}.` };
  if (!U.COMB[d.combustivel]) return { erro: 'Escolha o combustível (A, G ou D).' };
  if (!(d.litros > 0) || d.litros > 1000) return { erro: 'Informe os litros.' };
  d.litros = Math.round(d.litros * 1000) / 1000;
  if (d.valor === null || d.valor < 0) return { erro: 'Informe o valor (R$).' };
  d.valor = Math.round(d.valor * 100) / 100;
  if (d.hodometro === null) return { erro: 'Informe o hodômetro.' };
  const h = conflitoHodometro(v.id, d.data, d.hodometro, antigo && antigo.id);
  if (h) return { erro: h };
  if (!confirmado) {
    const preco = d.valor / d.litros;
    if (d.valor > 0 && (preco < 2 || preco > 15)) return { confirmar: `O preço por litro ficou em ${U.brl(preco)}. Confira litros e valor.`, dados: d };
    const atual = C.kmAtual(v);
    if (d.hodometro > atual + SALTO_KM) return { confirmar: `O hodômetro (${U.n0(d.hodometro)}) está ${U.n0(d.hodometro - atual)} km acima do km atual do veículo (${U.n0(atual)}).`, dados: d };
  }
  return { dados: d };
}

function validarManutencao(v, f, antiga, confirmado) {
  const d = {
    data: String(f.get('data') || ''), km: U.num(f.get('km')), tipo: String(f.get('tipo') || ''),
    descricao: String(f.get('descricao') || '').trim().slice(0, 200), fornecedor: String(f.get('fornecedor') || '').trim().slice(0, 80),
    nf: String(f.get('nf') || '').trim().slice(0, 30), valor: U.dec(f.get('valor')),
  };
  if (!U.dataValida(d.data)) return { erro: 'Informe a data do serviço.' };
  if (d.data > U.hoje()) return { erro: 'A data do serviço não pode ser futura.' };
  if (!TIPOS_MANUT.includes(d.tipo)) return { erro: 'Escolha o tipo de serviço.' };
  if (d.km === null) return { erro: 'Informe o km do veículo no dia do serviço.' };
  d.km = Math.round(d.km);
  if (d.valor !== null && d.valor < 0) return { erro: 'Valor inválido.' };
  d.valor = d.valor === null ? 0 : Math.round(d.valor * 100) / 100;
  if (!confirmado) {
    const atual = C.kmAtual(v);
    if (d.km > atual + SALTO_KM) return { confirmar: `O km informado (${U.n0(d.km)}) está ${U.n0(d.km - atual)} km acima do km atual do veículo (${U.n0(atual)}).`, dados: d };
  }
  return { dados: d };
}

// ---------------------------------------------------------------- Controle Diário (viagens + requisições do mês)
function linhasControle(v, mes) {
  const like = mes + '%';
  const viagens = B.all(`SELECT * FROM viagens WHERE veiculo_id=? AND ${ATIVO} AND data LIKE ? ORDER BY data, km_saida, id`, v.id, like);
  const abs = B.all(`SELECT * FROM abastecimentos WHERE veiculo_id=? AND ${ATIVO} AND data LIKE ? ORDER BY data, hodometro, id`, v.id, like);
  const usados = new Set(), linhas = [];
  for (const t of viagens) {
    const fs = abs.filter((a) => a.viagem_id === t.id);
    fs.forEach((a) => usados.add(a.id));
    linhas.push({ t, a: fs[0] || null, data: t.data });
    fs.slice(1).forEach((a) => linhas.push({ t: null, a, data: a.data }));
  }
  abs.filter((a) => !usados.has(a.id)).forEach((a) => linhas.push({ t: null, a, data: a.data }));
  const chave = (x) => (x.t ? x.t.km_saida : x.a.hodometro || 0);
  linhas.sort((x, y) => x.data.localeCompare(y.data) || chave(x) - chave(y));
  const dist = (t) => (t.km_chegada !== null ? Math.max(0, t.km_chegada - t.km_saida) : 0);
  const tot = {
    km: viagens.reduce((s, t) => s + dist(t), 0), min: viagens.reduce((s, t) => s + (U.tempoViagem(t) || 0), 0),
    litros: abs.reduce((s, a) => s + (a.litros || 0), 0), valor: abs.reduce((s, a) => s + (a.valor || 0), 0), viagens: viagens.length, req: abs.length,
  };
  tot.kml = tot.litros > 0 ? tot.km / tot.litros : null;
  return { linhas, tot, dist };
}

module.exports = {
  TIPOS_MANUT, viagem, abastecimento, manutencao, abastDaViagem, chegadaAnterior, talaoRepetido, conflitoHodometro, viagemDoHodometro,
  validarViagem, validarAbastecimento, validarManutencao, linhasControle,
};
