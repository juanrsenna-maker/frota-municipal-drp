'use strict';
// Importação de lançamentos antigos (viagens e talões) de planilha CSV.
// Aceita o modelo do sistema e também o CSV do Controle Diário exportado pelo próprio sistema.
// Cada linha passa pelas MESMAS regras do lançamento normal (app/frota.js). A prévia roda a importação
// inteira dentro de uma transação e desfaz no fim; a confirmação roda de novo e grava.
const U = require('./util');
const B = require('./banco');
const P = require('./permissoes');
const C = require('./consultas');
const F = require('./frota');

const MODELO = [['PLACA', 'DIA', 'DESTINO', 'KM SAÍDA', 'HORA SAÍDA', 'KM CHEGADA', 'HORA CHEGADA', 'CONDUTOR', 'Nº REQ.', 'COMB.', 'LITROS', 'HODÔMETRO', 'VALOR (R$)', 'OBSERVAÇÃO'],
  ['MPS5182', '09/04/2026', 'DRP/SERRO/DRP', '236.586', '13:20', '236.611', '15:00', 'MOTORISTA B', '35.457', 'G', '44,880', '236.610', '288,12', 'EXEMPLO: apague esta linha'],
  ['MPS5182', '09/04/2026', 'DRP/ASR/DRP', '236.611', '16:45', '236.632', '18:05', 'MOTORISTA B', '', '', '', '', '', 'EXEMPLO: viagem sem abastecimento'],
  ['MPS5182', '10/04/2026', 'ABASTECIMENTO', '', '', '', '', '', '35.460', 'G', '30,000', '236.640', '192,60', 'EXEMPLO: talão sem viagem']];
const MAX = 3000;

const semAcento = (t) => String(t || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
function dataISO(t) {
  const s = String(t || '').trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
const horaHHMM = (h) => { const m = String(h || '').trim().match(/^(\d{1,2}):(\d{2})/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };

// ---------------------------------------------------------------- leitura do CSV
function lerPlanilha(texto) {
  const linhas = String(texto).replace(/^﻿/, '').split(/\r?\n/);
  const sep = linhas.slice(0, 10).join('\n').split(';').length >= linhas.slice(0, 10).join('\n').split(',').length ? ';' : ',';
  const quebra = (l) => { const out = []; let cur = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (ch === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (ch === sep && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
  let placaFixa = '', cab = null, iCab = -1;
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const c = quebra(linhas[i]).map(semAcento);
    const ip = c.indexOf('PLACA');
    if (ip >= 0 && c[ip + 1] && /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(U.normPlaca(quebra(linhas[i])[ip + 1]))) placaFixa = U.normPlaca(quebra(linhas[i])[ip + 1]); // CSV do Controle Diário
    if ((c.includes('DIA') || c.includes('DATA')) && c.includes('DESTINO')) { cab = c; iCab = i; break; }
  }
  if (!cab) return { erro: 'Não encontrei a linha de títulos (DIA, DESTINO...). Use o modelo da planilha.' };
  const col = (...nomes) => cab.findIndex((h) => nomes.includes(h));
  const ix = {
    placa: col('PLACA'), data: col('DIA', 'DATA'), destino: col('DESTINO'), kmS: col('KM SAIDA'), hS: col('HORA SAIDA'), kmC: col('KM CHEGADA'), hC: col('HORA CHEGADA'),
    condutor: col('CONDUTOR', 'MOTORISTA'), talao: col('N REQ', 'NO REQ', 'REQUISICAO', 'TALAO', 'N REQUISICAO'), comb: col('COMB', 'COMBUSTIVEL'), litros: col('LITROS'),
    hod: col('HODOMETRO'), valor: col('VALOR R', 'VALOR'), obs: col('OBSERVACAO', 'OBS'),
  };
  if (ix.placa < 0 && !placaFixa) return { erro: 'A planilha precisa da coluna PLACA.' };
  const pega = (c, i) => (i >= 0 ? c[i] || '' : '');
  const out = [];
  for (let i = iCab + 1; i < linhas.length && out.length < MAX; i++) {
    if (!linhas[i].trim()) continue;
    const c = quebra(linhas[i]);
    const dataTxt = pega(c, ix.data);
    if (!dataTxt || /^TOTA/i.test(c[0])) continue;
    out.push({
      n: i + 1, placa: U.normPlaca(pega(c, ix.placa) || placaFixa), data: dataISO(dataTxt), dataTxt, destino: pega(c, ix.destino),
      km_saida: pega(c, ix.kmS), hora_saida: horaHHMM(pega(c, ix.hS)), km_chegada: pega(c, ix.kmC), hora_chegada: horaHHMM(pega(c, ix.hC)), condutor: pega(c, ix.condutor),
      talao: pega(c, ix.talao), combustivel: U.combCodigo(pega(c, ix.comb)), litros: pega(c, ix.litros), hodometro: pega(c, ix.hod), valor: pega(c, ix.valor), obs: pega(c, ix.obs),
    });
  }
  return { linhas: out, placaFixa };
}

// ---------------------------------------------------------------- processamento (prévia ou gravação)
// devolve cada linha com situação: 'ok' (importada), 'existe' (já estava no sistema) ou 'erro' (motivo)
function processar(usuario, linhas, gravar) {
  const res = [];
  const ordem = linhas.slice().sort((a, b) => a.placa.localeCompare(b.placa) || a.data.localeCompare(b.data) || (U.num(a.km_saida) || U.num(a.hodometro) || 0) - (U.num(b.km_saida) || U.num(b.hodometro) || 0));
  B.db.exec('BEGIN IMMEDIATE');
  try {
    for (const l of ordem) {
      const r = { ...l };
      res.push(r);
      const erro = (m) => { r.situacao = 'erro'; r.motivo = m; };
      const v = B.get(`SELECT ${C.COLS_VEIC} FROM veiculos WHERE placa=? AND ${C.ATIVO}`, l.placa);
      if (!v) { erro('Placa não cadastrada.'); continue; }
      if (!P.pode(usuario, 'importar_lancamentos', v.secretaria_id)) { erro('Veículo de outra secretaria.'); continue; }
      if (!l.data) { erro(`Data inválida (${l.dataTxt}).`); continue; }
      const temViagem = l.destino && semAcento(l.destino) !== 'ABASTECIMENTO';
      const temComb = !!(String(l.talao).trim() || String(l.litros).trim());
      if (!temViagem && !temComb) { erro('Linha sem viagem e sem abastecimento.'); continue; }
      // 1) confere tudo antes de gravar qualquer coisa da linha
      let viagemExistente = null, rv = null, ra = null, talaoExiste = false;
      if (temViagem) {
        const kmS = U.num(l.km_saida);
        viagemExistente = kmS !== null ? B.get(`SELECT id FROM viagens WHERE veiculo_id=? AND data=? AND km_saida=? AND ${C.ATIVO}`, v.id, l.data, Math.round(kmS)) : null;
        if (!viagemExistente) {
          rv = F.validarViagem(v, new URLSearchParams({ data: l.data, destino: l.destino, km_saida: l.km_saida, hora_saida: l.hora_saida, km_chegada: l.km_chegada, hora_chegada: l.hora_chegada, condutor: l.condutor || 'NÃO INFORMADO', obs: l.obs }), null, true);
          if (rv.erro) { erro(rv.erro); continue; }
        }
      }
      if (temComb) {
        // talão já no sistema: se for o MESMO abastecimento (veículo, dia e litros), a linha já foi importada; se não, é talão repetido
        const rep = F.talaoRepetido(l.talao);
        if (rep && !(rep.veiculo_id === v.id && rep.data === l.data && Math.abs(rep.litros - (U.dec(l.litros) || 0)) < 0.001)) {
          erro(`O talão ${l.talao} já foi lançado em ${U.fdata(rep.data)} no veículo ${rep.placa}.`); continue;
        }
        talaoExiste = !!rep;
        if (!talaoExiste) {
          ra = F.validarAbastecimento(v, new URLSearchParams({ talao: l.talao, combustivel: l.combustivel, litros: l.litros, hodometro: l.hodometro, valor: l.valor, obs: temViagem ? '' : l.obs }), null, true,
            { data: l.data, hodPadrao: temViagem && rv ? rv.dados.km_chegada ?? rv.dados.km_saida : null });
          if (ra.erro) { erro((temViagem ? 'Talão: ' : '') + ra.erro); continue; }
        }
      }
      // 2) grava
      let tid = viagemExistente ? viagemExistente.id : null;
      if (rv) tid = B.inserir('viagens', { ...rv.dados, veiculo_id: v.id, secretaria_id: v.secretaria_id }, usuario, 'importou viagem da planilha');
      if (ra) B.inserir('abastecimentos', { ...ra.dados, viagem_id: tid || F.viagemDoHodometro(v.id, l.data, ra.dados.hodometro), veiculo_id: v.id, secretaria_id: v.secretaria_id, operador: usuario.nome }, usuario, 'importou talão da planilha');
      if (!rv && !ra) { r.situacao = 'existe'; r.motivo = temViagem && temComb ? 'Viagem e talão já lançados.' : temViagem ? 'Viagem já lançada.' : 'Talão já lançado.'; continue; }
      r.situacao = 'ok';
      if (viagemExistente) r.motivo = 'Viagem já existia; talão incluído.';
      if (talaoExiste) r.motivo = `Viagem incluída; o talão ${l.talao} já estava lançado.`;
    }
    B.db.exec(gravar ? 'COMMIT' : 'ROLLBACK');
  } catch (e) { B.db.exec('ROLLBACK'); throw e; }
  res.sort((a, b) => a.n - b.n);
  return { linhas: res, ok: res.filter((x) => x.situacao === 'ok').length, existe: res.filter((x) => x.situacao === 'existe').length, erros: res.filter((x) => x.situacao === 'erro').length };
}

module.exports = { MODELO, lerPlanilha, processar };
