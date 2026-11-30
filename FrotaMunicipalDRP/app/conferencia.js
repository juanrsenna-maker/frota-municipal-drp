'use strict';
// Conferência do combustível (docs/ESPECIFICACAO.md, seção 5): km dos mapas × talões lançados × relatório do posto.
// Casamento talão × posto: mesma placa, data com até 1 dia de diferença e litros com até 0,5 L de diferença.
const U = require('./util');
const B = require('./banco');
const C = require('./consultas');
const { ATIVO } = C;

const TOL_LITROS = 0.5, TOL_DIAS = 1, TOL_KM = 10;
const dias = (a, b) => Math.abs(Date.parse(a + 'T12:00:00') - Date.parse(b + 'T12:00:00')) / 864e5;

// importações que o usuário enxerga: Master na visão central vê todas; os demais, as da sua secretaria
function filtroImportacoes(req) {
  if (req.escopo === 'central') return { sql: 'i.excluido_em IS NULL', p: [] };
  return { sql: 'i.excluido_em IS NULL AND (i.secretaria_id=? OR i.secretaria_id IS NULL)', p: [req.escopo === 'nenhuma' ? -1 : req.escopo] };
}
function importacoes(req) {
  const f = filtroImportacoes(req);
  return B.all(`SELECT i.*, (SELECT COUNT(*) FROM importacao_linhas l WHERE l.importacao_id=i.id) linhas,
    (SELECT COALESCE(SUM(valor),0) FROM importacao_linhas l WHERE l.importacao_id=i.id) total, u.nome lancou
    FROM importacoes i LEFT JOIN usuarios u ON u.id=i.criado_por WHERE ${f.sql} ORDER BY i.periodo_fim DESC, i.id DESC`, ...f.p);
}
function linhasPosto(req, de, ate) {
  const f = filtroImportacoes(req);
  return B.all(`SELECT l.*, i.nome importacao FROM importacao_linhas l JOIN importacoes i ON i.id=l.importacao_id
    WHERE ${f.sql} AND l.data BETWEEN ? AND ? ORDER BY l.data, l.hora, l.id`, ...f.p, de, ate);
}

function conferir(req, de, ate) {
  const vs = C.veiculosDoEscopo(req);
  const f = filtroImportacoes(req);
  const cobre = !!B.get(`SELECT 1 FROM importacoes i WHERE ${f.sql} AND i.periodo_ini<=? AND i.periodo_fim>=?`, ...f.p, ate, de);
  const posto = linhasPosto(req, de, ate);
  const comb = posto.filter((l) => l.combustivel), mercadorias = posto.filter((l) => !l.combustivel);
  const placas = new Set(vs.map((v) => U.normPlaca(v.placa)));
  const res = [], semPosto = [], semTalao = [], kmDiferente = [];
  for (const v of vs) {
    const placa = U.normPlaca(v.placa);
    const viagens = B.all(`SELECT * FROM viagens WHERE veiculo_id=? AND ${ATIVO} AND data BETWEEN ? AND ?`, v.id, de, ate);
    const kmMapa = viagens.reduce((s, t) => s + (t.km_chegada !== null ? Math.max(0, t.km_chegada - t.km_saida) : 0), 0);
    const abs = B.all(`SELECT * FROM abastecimentos WHERE veiculo_id=? AND ${ATIVO} AND data BETWEEN ? AND ? ORDER BY data, hodometro`, v.id, de, ate);
    const pr = comb.filter((l) => l.placa === placa);
    const L = abs.reduce((s, a) => s + a.litros, 0), V = abs.reduce((s, a) => s + (a.valor || 0), 0);
    const LP = pr.reduce((s, l) => s + (l.litros || 0), 0), VP = pr.reduce((s, l) => s + (l.valor || 0), 0);
    const usados = new Set(); let faltam = 0;
    for (const a of abs) {
      const p = pr.filter((l) => !usados.has(l.id) && dias(l.data, a.data) <= TOL_DIAS && Math.abs((l.litros || 0) - a.litros) <= TOL_LITROS)
        .sort((x, y) => Math.abs(x.litros - a.litros) - Math.abs(y.litros - a.litros))[0];
      if (p) {
        usados.add(p.id);
        if (p.km && a.hodometro && Math.abs(p.km - a.hodometro) > TOL_KM) kmDiferente.push({ v, a, p });
      } else { faltam++; if (cobre) semPosto.push({ v, a }); }
    }
    const extras = pr.filter((l) => !usados.has(l.id));
    extras.forEach((p) => semTalao.push({ v, p }));
    const lit = L || LP, kml = lit > 0 ? kmMapa / lit : null, ref = Number(v.consumo_ref) || null;
    const desvio = kml !== null && ref ? (kml - ref) / ref : null;
    const diasViagem = new Set(viagens.map((t) => t.data));
    const motivos = []; let nivel = 'ok';
    const sobe = (n) => { if (n === 'bad' || nivel === 'ok') nivel = n; };
    if (lit > 0 && kmMapa === 0) { sobe('bad'); motivos.push('abasteceu sem viagem registrada'); }
    if (desvio !== null && desvio < -0.25) { sobe('bad'); motivos.push(`consumo ${U.n0(-desvio * 100)}% pior que a referência`); }
    else if (desvio !== null && desvio < -0.12) { sobe('warn'); motivos.push(`consumo ${U.n0(-desvio * 100)}% abaixo da referência`); }
    if (desvio !== null && desvio > 0.35) { sobe('warn'); motivos.push('rendimento alto demais: confira os km'); }
    if (cobre && faltam) { sobe('bad'); motivos.push(`${faltam} talão(ões) sem registro no posto`); }
    if (extras.length) { sobe('bad'); motivos.push(`${extras.length} abastecimento(s) no posto sem talão lançado`); }
    if (cobre && Math.abs(V - VP) > 1 && (abs.length || pr.length)) { sobe('warn'); motivos.push(`diferença de ${U.brl(Math.abs(V - VP))} entre talões e posto`); }
    const kmd = kmDiferente.filter((x) => x.v.id === v.id).length;
    if (kmd) { sobe('warn'); motivos.push(`${kmd} abastecimento(s) com km do posto diferente do hodômetro do talão`); }
    const fora = abs.filter((a) => !diasViagem.has(a.data)).length;
    if (fora) { sobe('warn'); motivos.push(`${fora} abastecimento(s) em dia sem viagem`); }
    if (!lit && !kmMapa && !pr.length) nivel = 'none';
    res.push({ v, kmMapa, L, V, LP, VP, kml, ref, nivel, motivos });
  }
  const ordem = { bad: 0, warn: 1, ok: 2, none: 3 };
  res.sort((a, b) => ordem[a.nivel] - ordem[b.nivel] || a.v.placa.localeCompare(b.v.placa));
  const orfas = [...new Set(posto.filter((l) => !placas.has(l.placa)).map((l) => l.placa))];
  return { res, cobre, semPosto, semTalao, kmDiferente, mercadorias: mercadorias.filter((l) => placas.has(l.placa)), orfas,
    postoQtd: comb.filter((l) => placas.has(l.placa)).length, postoTotal: comb.filter((l) => placas.has(l.placa)).reduce((s, l) => s + (l.valor || 0), 0) };
}

// linha já importada antes (mesmo cupom e produto, ou mesma placa/data/quantidade/valor quando não há cupom)
function jaImportada(l) {
  if (l.cupom) return !!B.get(`SELECT 1 FROM importacao_linhas x JOIN importacoes i ON i.id=x.importacao_id WHERE i.excluido_em IS NULL
    AND x.cupom=? AND x.placa=? AND COALESCE(x.descricao,'')=? AND x.data=?`, l.cupom, l.placa, l.descricao || '', l.data);
  return !!B.get(`SELECT 1 FROM importacao_linhas x JOIN importacoes i ON i.id=x.importacao_id WHERE i.excluido_em IS NULL
    AND x.placa=? AND x.data=? AND ABS(x.litros-?)<0.001 AND ABS(COALESCE(x.valor,0)-?)<0.01`, l.placa, l.data, l.quantidade, l.valor || 0);
}

module.exports = { conferir, importacoes, linhasPosto, jaImportada, TOL_LITROS, TOL_DIAS, TOL_KM };
