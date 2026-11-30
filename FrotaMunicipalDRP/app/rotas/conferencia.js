'use strict';
// Conferência do posto (Sênior da secretaria e Master): importar o relatório do posto, revisar, salvar e conferir.
const U = require('../util');
const B = require('../banco');
const W = require('../web');
const P = require('../permissoes');
const C = require('../consultas');
const K = require('../conferencia');
const { lerRelatorio } = require('../posto');
const { esc } = U;

const voltar = (req, res, url, tipo, msg) => { W.flash(req, tipo, msg); W.redirecionar(res, url); };
const pode = (req) => P.ehMaster(req.usuario) || P.pode(req.usuario, 'conferencia', req.usuario.secretaria_id);
const optsComb = (sel) => `<option value="">— mercadoria</option>` + Object.entries(U.COMB).map(([k, l]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${k} · ${l}</option>`).join('');
const MAX_LINHAS = 600;

function primeiroDoMes() { return U.mesAtual() + '-01'; }

// ---------------------------------------------------------------- revisão das linhas lidas
function telaRevisao(req, r, nome, erro) {
  const placas = new Set(C.veiculosDoEscopo(req).map((v) => U.normPlaca(v.placa)));
  const todas = new Set(B.all(`SELECT placa FROM veiculos WHERE ${C.ATIVO}`).map((v) => U.normPlaca(v.placa)));
  const linhas = r.linhas.slice(0, MAX_LINHAS);
  const ja = linhas.map((l) => K.jaImportada(l));
  const marca = (l) => (!todas.has(l.placa) ? '<span class="pill warn">placa não cadastrada</span>' : !placas.has(l.placa) ? '<span class="pill neutral">outra secretaria</span>' : '');
  const banner = r.confere === true ? `<div class="notice ok"><strong>Leitura conferida:</strong> as ${linhas.length} linhas somam ${U.n3(r.soma.quantidade)} e ${U.brl(r.soma.valor)}, igual ao "Total do cliente" do relatório.</div>`
    : r.confere === false ? `<div class="notice bad"><strong>Atenção:</strong> a soma lida (${U.n3(r.soma.quantidade)} · ${U.brl(r.soma.valor)}) não bate com o "Total do cliente" do relatório (${U.n3(r.total.quantidade)} · ${U.brl(r.total.valorFinal)}). Confira linha por linha antes de salvar.</div>`
      : `<div class="notice">Formato: <strong>${esc(r.formato)}</strong>. O relatório não traz total para conferir a leitura: revise as linhas com atenção.</div>`;
  return `<section class="panel"><h3>Revisar a leitura do relatório</h3>
${erro ? `<div class="notice bad">${esc(erro)}</div>` : ''}${r.aviso ? `<div class="notice bad">${esc(r.aviso)}</div>` : ''}${banner}
${ja.some(Boolean) ? `<div class="notice">${ja.filter(Boolean).length} linha(s) já tinham sido importadas antes e vêm desmarcadas.</div>` : ''}
<form method="post" action="/conferencia/salvar" class="grid-form">${W.campoCsrf(req)}
  <input type="hidden" name="n" value="${linhas.length}"><input type="hidden" name="formato" value="${esc(r.formato)}"><input type="hidden" name="confere" value="${r.confere ? 1 : 0}"><input type="hidden" name="cliente" value="${esc(r.cliente)}">
  <div class="field span-2"><label for="iNome">Nome da importação</label><input id="iNome" name="nome" value="${esc(nome)}" maxlength="120" required></div>
  <div class="field"><label for="iIni">Período de</label><input type="date" id="iIni" name="ini" value="${esc(r.periodoIni)}" required></div>
  <div class="field"><label for="iFim">até</label><input type="date" id="iFim" name="fim" value="${esc(r.periodoFim)}" required></div>
  ${P.ehMaster(req.usuario) ? `<div class="field"><label for="iSec">Secretaria</label><select id="iSec" name="secretaria_id">${req.escopo !== 'central' ? '' : '<option value="">Todas as secretarias</option>'}${W.opcoes(W.secretarias().map((s) => [s.id, s.nome]), req.escopo !== 'central' ? req.escopo : '')}</select></div>` : ''}
  <div class="span-all tbl"><table><thead><tr><th>Usar</th><th>Data</th><th>Hora</th><th>Placa</th><th>Produto</th><th>Comb.</th><th class="n">Quantidade</th><th class="n">Valor final R$</th><th class="n">Km posto</th><th>Cupom</th></tr></thead><tbody>
  ${linhas.map((l, i) => `<tr class="${ja[i] ? 'off' : ''}">
    <td><input type="checkbox" name="u_${i}" value="1" ${ja[i] ? '' : 'checked'} aria-label="Usar linha ${i + 1}"></td>
    <td><input type="date" name="d_${i}" value="${esc(l.data)}"></td><td class="mono">${esc(l.hora)}<input type="hidden" name="h_${i}" value="${esc(l.hora)}"></td>
    <td><input name="p_${i}" value="${esc(l.placa)}" size="8" maxlength="8"> ${marca(l)}</td>
    <td class="tiny">${esc(l.descricao)}<input type="hidden" name="ds_${i}" value="${esc(l.descricao)}"><input type="hidden" name="un_${i}" value="${esc(l.unidade)}"><input type="hidden" name="pr_${i}" value="${l.preco ?? ''}"><input type="hidden" name="vb_${i}" value="${l.valorBruto ?? ''}"><input type="hidden" name="de_${i}" value="${l.desconto ?? ''}"></td>
    <td><select name="c_${i}">${optsComb(l.combustivel)}</select></td>
    <td><input name="q_${i}" value="${esc(U.n3(l.quantidade))}" size="7" inputmode="decimal"></td>
    <td><input name="v_${i}" value="${esc(U.n2(l.valor))}" size="8" inputmode="decimal" title="${l.valorBruto != null ? `Valor ${U.n2(l.valorBruto)} − desconto ${U.n2(l.desconto)}` : ''}"></td>
    <td><input name="k_${i}" value="${l.km ? esc(U.n0(l.km)) : ''}" size="8" inputmode="numeric"></td>
    <td class="mono tiny">${esc(l.cupom)}<input type="hidden" name="cp_${i}" value="${esc(l.cupom)}"></td></tr>`).join('')}
  </tbody></table></div>
  <div class="field actions span-all"><button class="btn primary">Salvar importação</button><a class="btn" href="/conferencia">Descartar</a></div>
</form>
<p class="tiny muted">Linhas sem combustível (óleo, ARLA, filtros) ficam guardadas como mercadoria e não entram na conta dos litros. O valor usado é o <b>Valor final</b> (já com o desconto do contrato).</p></section>`;
}

// ---------------------------------------------------------------- tela principal
function tela(req, res, q, extra = '') {
  if (!pode(req)) return W.negar(req, res, 'Só o Sênior da secretaria e o Master fazem a conferência do posto.');
  const imps = K.importacoes(req);
  const de = U.dataValida(q.get('de')) ? q.get('de') : (imps[0] && imps[0].periodo_ini) || primeiroDoMes();
  const ate = U.dataValida(q.get('ate')) ? q.get('ate') : (imps[0] && imps[0].periodo_fim) || U.hoje();
  const R = K.conferir(req, de, ate);
  const rot = { ok: 'Confere', warn: 'Atenção', bad: 'Divergente' };
  const h = `${W.cabecalho(req, 'Conferência com o posto', 'Envie o relatório do posto (PDF ou CSV). O sistema lê as linhas, você revisa e salva, e cada abastecimento do posto é cruzado com os talões lançados e com os km dos mapas do período.')}
<section class="panel"><h3>Importar relatório do posto</h3>
<form method="post" action="/conferencia/ler" id="fArq">${W.campoCsrf(req)}<input type="hidden" name="arquivo" id="arqDados"><input type="hidden" name="nome" id="arqNome">
<label class="drop" for="arqEntrada"><strong>Escolher o arquivo do posto</strong><span class="muted tiny">PDF do relatório "Consumo por cliente" ou planilha CSV</span><span class="tiny" id="arqStatus"></span></label>
<input type="file" id="arqEntrada" accept=".pdf,.csv,.txt,application/pdf,text/csv" data-arquivo hidden></form></section>
${extra}
<section class="panel"><div class="sechead mb"><h3 style="margin:0">Conferência · ${esc(W.tituloEscopo(req))}</h3>
<form method="get" action="/conferencia" class="row"><div class="field"><label for="cDe">De</label><input type="date" id="cDe" name="de" value="${esc(de)}" data-autoenvio></div><div class="field"><label for="cAte">Até</label><input type="date" id="cAte" name="ate" value="${esc(ate)}" data-autoenvio></div>
<a class="btn" href="/conferencia.csv?de=${esc(de)}&ate=${esc(ate)}">Baixar conferência (CSV)</a></form></div>
<p class="tiny muted">${R.cobre ? `${R.postoQtd} abastecimentos de combustível no relatório do posto neste período · ${U.brl(R.postoTotal)}.` : 'Nenhum relatório do posto cobre este período: a conferência usa só os talões e os mapas.'} O rendimento compara com o consumo de referência (km/l) de cada veículo.</p>
${R.orfas.length ? `<div class="notice mb">Placas no relatório do posto que não estão cadastradas ${req.escopo === 'central' ? '' : 'nesta secretaria'}: ${R.orfas.map((p) => W.placa(p)).join(' ')}</div>` : ''}
<div class="tbl"><table><thead><tr><th>Placa</th><th class="n">Km mapas</th><th class="n">Litros talões</th><th class="n">Litros posto</th><th class="n">R$ talões</th><th class="n">R$ posto</th><th class="n">Km/l real</th><th class="n">Km/l ref.</th><th>Situação</th></tr></thead><tbody>
${R.res.length ? R.res.map((r) => `<tr><td>${W.placa(r.v.placa)}<div class="tiny muted">${esc(r.v.modelo)}</div></td><td class="n">${U.n0(r.kmMapa)}</td><td class="n">${U.n3(r.L)}</td><td class="n">${R.cobre ? U.n3(r.LP) : '—'}</td><td class="n">${U.brl(r.V)}</td><td class="n">${R.cobre ? U.brl(r.VP) : '—'}</td>
<td class="n">${r.kml !== null ? U.n2(r.kml) : '—'}</td><td class="n">${r.ref ? U.n1(r.ref) : '—'}</td>
<td>${r.nivel === 'none' ? '<span class="pill neutral">Sem movimento</span>' : `<span class="pill ${r.nivel}">${rot[r.nivel]}</span>`}${r.motivos.length ? `<div class="tiny muted">${esc(r.motivos.join('; '))}</div>` : ''}</td></tr>`).join('') : '<tr><td colspan="9" class="empty">Cadastre veículos para comparar.</td></tr>'}
</tbody></table></div>
${R.semPosto.length || R.semTalao.length || R.kmDiferente.length ? `<div class="split" style="margin-top:16px">
<div><h3>Talões sem registro no posto</h3>${R.semPosto.length ? `<ul class="alerts">${R.semPosto.map(({ v, a }) => `<li class="bad">${W.placa(v.placa)}<span>Talão ${esc(a.talao)} · ${U.fdata(a.data)} · ${U.n3(a.litros)} L · ${U.brl(a.valor)}</span></li>`).join('')}</ul>` : '<p class="muted tiny">Nenhum.</p>'}</div>
<div><h3>Posto sem talão lançado</h3>${R.semTalao.length ? `<ul class="alerts">${R.semTalao.map(({ v, p }) => `<li class="bad">${W.placa(v.placa)}<span>${U.fdata(p.data)} ${esc(p.hora || '')} · ${U.n3(p.litros)} L · ${U.brl(p.valor)}${p.km ? ' · km ' + U.n0(p.km) : ''}${p.cupom ? ' · cupom ' + esc(p.cupom) : ''}</span></li>`).join('')}</ul>` : '<p class="muted tiny">Nenhum.</p>'}</div></div>
${R.kmDiferente.length ? `<h3 style="margin-top:16px">Km do posto diferente do hodômetro do talão</h3><ul class="alerts">${R.kmDiferente.map(({ v, a, p }) => `<li class="warn">${W.placa(v.placa)}<span>Talão ${esc(a.talao)} (${U.fdata(a.data)}): hodômetro ${U.n0(a.hodometro)} · posto ${U.n0(p.km)} (diferença de ${U.n0(Math.abs(p.km - a.hodometro))} km)</span></li>`).join('')}</ul>` : ''}` : ''}
${R.mercadorias.length ? `<details class="mt"><summary class="tiny"><b>${R.mercadorias.length} mercadoria(s)</b> no relatório do posto (óleo, ARLA, filtros): ${U.brl(R.mercadorias.reduce((s, l) => s + (l.valor || 0), 0))}. Lance em Manutenções, se ainda não lançou.</summary>
<ul class="tiny">${R.mercadorias.map((l) => `<li>${U.fdata(l.data)} · ${esc(l.placa)} · ${esc(l.descricao)} · ${U.n3(l.litros)} ${esc(l.unidade || '')} · ${U.brl(l.valor)}</li>`).join('')}</ul></details>` : ''}
</section>
<section><h3>Importações salvas</h3><div class="tbl"><table><thead><tr><th>Nome</th><th>Período</th><th>Formato</th><th class="n">Linhas</th><th class="n">Total</th><th>Leitura</th><th>Importado por</th><th></th></tr></thead><tbody>
${imps.length ? imps.map((im) => `<tr><td>${esc(im.nome)}</td><td class="mono">${U.fdata(im.periodo_ini)} a ${U.fdata(im.periodo_fim)}</td><td class="tiny">${esc(im.formato || '—')}${im.secretaria_id ? '' : ' · todas as secretarias'}</td><td class="n">${im.linhas}</td><td class="n">${U.brl(im.total)}</td>
<td>${im.total_conferido ? '<span class="pill ok">bateu com o total</span>' : '<span class="pill neutral">revisada</span>'}</td><td class="tiny">${esc(im.lancou || '—')}</td>
<td class="acts"><a class="btn small" href="/conferencia?de=${esc(im.periodo_ini)}&ate=${esc(im.periodo_fim)}">Conferir este período</a>${W.botaoExcluir(req, `/conferencia/importacoes/${im.id}/excluir`)}</td></tr>`).join('') : '<tr><td colspan="8" class="empty">Nenhum relatório do posto importado ainda.</td></tr>'}
</tbody></table></div></section>`;
  W.enviar(res, 200, W.pagina(req, '/conferencia', 'Conferência do posto', h));
}

module.exports = (rota) => {
  rota('GET', '/conferencia', false, (req, res, f, q) => tela(req, res, q));

  rota('POST', '/conferencia/ler', false, (req, res, f) => {
    if (!pode(req)) return W.negar(req, res);
    const nome = String(f.get('nome') || 'relatorio').slice(0, 120);
    const dados = String(f.get('arquivo') || '');
    if (!dados) return voltar(req, res, '/conferencia', 'erro', 'Escolha o arquivo do posto.');
    let r;
    try { r = lerRelatorio(nome, Buffer.from(dados, 'base64')); } catch (e) {
      return voltar(req, res, '/conferencia', 'erro', `Não consegui ler este arquivo (${esc(e.message)}). Se for PDF escaneado (foto), peça ao posto o relatório em PDF normal ou CSV.`);
    }
    if (!r.linhas.length) return voltar(req, res, '/conferencia', 'erro', 'Não encontrei abastecimentos neste arquivo. Confira se é o relatório "Consumo por cliente" ou envie um CSV.');
    B.auditar(req.usuario, 'leu relatório do posto', 'importacoes', null, null, null, `${nome} · ${r.linhas.length} linhas · ${r.formato}`);
    tela(req, res, new URLSearchParams({ de: r.periodoIni, ate: r.periodoFim }), telaRevisao(req, r, nome.replace(/\.[^.]+$/, '')));
  });

  rota('POST', '/conferencia/salvar', false, (req, res, f) => {
    if (!pode(req)) return W.negar(req, res);
    const n = Math.min(Number(f.get('n')) || 0, MAX_LINHAS);
    const ini = String(f.get('ini') || ''), fim = String(f.get('fim') || '');
    if (!U.dataValida(ini) || !U.dataValida(fim) || ini > fim) return voltar(req, res, '/conferencia', 'erro', 'Período inválido.');
    let sec = req.usuario.secretaria_id;
    if (P.ehMaster(req.usuario)) sec = Number(f.get('secretaria_id')) || null;
    const linhas = []; let repetidas = 0;
    for (let i = 0; i < n; i++) {
      if (f.get('u_' + i) !== '1') continue;
      const l = {
        data: String(f.get('d_' + i) || ''), hora: String(f.get('h_' + i) || '').slice(0, 5), placa: U.normPlaca(f.get('p_' + i)), combustivel: String(f.get('c_' + i) || ''),
        quantidade: U.dec(f.get('q_' + i)), valor: U.dec(f.get('v_' + i)), km: U.num(f.get('k_' + i)), cupom: U.soDigitos(f.get('cp_' + i)).slice(0, 20),
        descricao: String(f.get('ds_' + i) || '').slice(0, 80), unidade: String(f.get('un_' + i) || '').slice(0, 4), preco: U.dec(f.get('pr_' + i)), valorBruto: U.dec(f.get('vb_' + i)), desconto: U.dec(f.get('de_' + i)),
      };
      if (!U.dataValida(l.data) || !l.placa || !(l.quantidade > 0)) continue;
      if (!U.COMB[l.combustivel]) l.combustivel = '';
      if (K.jaImportada(l)) { repetidas++; continue; }
      linhas.push(l);
    }
    if (!linhas.length) return voltar(req, res, '/conferencia', 'erro', repetidas ? 'Todas as linhas marcadas já tinham sido importadas.' : 'Nenhuma linha completa (data, placa e quantidade).');
    const id = B.tx(() => {
      const imp = B.inserir('importacoes', { nome: String(f.get('nome') || 'Relatório do posto').slice(0, 120), secretaria_id: sec, periodo_ini: ini, periodo_fim: fim,
        formato: String(f.get('formato') || '').slice(0, 40), cliente: String(f.get('cliente') || '').slice(0, 120), total_conferido: f.get('confere') === '1' ? 1 : 0 }, req.usuario, 'importou relatório do posto');
      for (const l of linhas) {
        B.run(`INSERT INTO importacao_linhas (importacao_id,data,hora,placa,combustivel,litros,valor,km,cupom,descricao,unidade,preco,valor_bruto,desconto) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          imp, l.data, l.hora, l.placa, l.combustivel, l.quantidade, l.valor, l.km, l.cupom, l.descricao, l.unidade, l.preco, l.valorBruto, l.desconto);
      }
      return imp;
    });
    voltar(req, res, `/conferencia?de=${ini}&ate=${fim}`, 'ok', `${linhas.length} linhas do posto salvas${repetidas ? ` (${repetidas} já importadas antes foram ignoradas)` : ''}.`);
    return id;
  });

  rota('POST', '/conferencia/importacoes/:id/excluir', false, (req, res, f, q, p) => {
    if (!pode(req)) return W.negar(req, res);
    const im = B.get('SELECT * FROM importacoes WHERE id=? AND excluido_em IS NULL', Number(p.id));
    if (!im) return voltar(req, res, '/conferencia', 'erro', 'Importação não encontrada.');
    if (!P.ehMaster(req.usuario) && Number(im.secretaria_id) !== Number(req.usuario.secretaria_id)) return W.negar(req, res);
    const motivo = String(f.get('motivo') || '').trim().slice(0, 200);
    if (motivo.length < 3) return voltar(req, res, '/conferencia', 'erro', 'Informe o motivo da exclusão.');
    B.excluir('importacoes', im.id, req.usuario, motivo);
    voltar(req, res, '/conferencia', 'ok', 'Importação excluída. As linhas dela saem da conferência.');
  });

  rota('GET', '/conferencia.csv', false, (req, res, f, q) => {
    if (!pode(req)) return W.negar(req, res);
    const de = U.dataValida(q.get('de')) ? q.get('de') : primeiroDoMes(), ate = U.dataValida(q.get('ate')) ? q.get('ate') : U.hoje();
    const R = K.conferir(req, de, ate), rot = { ok: 'Confere', warn: 'Atenção', bad: 'Divergente', none: 'Sem movimento' };
    W.csv(res, `conferencia-combustivel-${de}-a-${ate}.csv`, [
      ['CONFERÊNCIA DE COMBUSTÍVEL', W.tituloEscopo(req), `${U.fdata(de)} a ${U.fdata(ate)}`], [],
      ['Placa', 'Modelo', 'Secretaria', 'Km mapas', 'Litros talões', 'Litros posto', 'R$ talões', 'R$ posto', 'Km/l real', 'Km/l ref', 'Situação', 'Observações'],
      ...R.res.map((r) => [U.normPlaca(r.v.placa), r.v.modelo, W.nomeSec(r.v.secretaria_id), r.kmMapa, U.n3(r.L), U.n3(r.LP), U.n2(r.V), U.n2(r.VP), r.kml !== null ? U.n2(r.kml) : '', r.ref ? U.n1(r.ref) : '', rot[r.nivel], r.motivos.join('; ')]),
      [], ['TALÕES SEM REGISTRO NO POSTO'], ...R.semPosto.map(({ v, a }) => [U.normPlaca(v.placa), a.talao, U.fdata(a.data), U.n3(a.litros), U.n2(a.valor)]),
      [], ['POSTO SEM TALÃO LANÇADO'], ...R.semTalao.map(({ v, p }) => [U.normPlaca(v.placa), p.cupom, U.fdata(p.data), U.n3(p.litros), U.n2(p.valor), p.km || '']),
    ]);
  });
};
