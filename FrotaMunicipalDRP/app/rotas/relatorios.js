'use strict';
// Relatórios para a Controladoria: Controle Diário de Frota (A4 paisagem, layout do modelo MPS5182),
// todos os veículos num arquivo só, Resumo mensal e as mesmas informações em CSV (Excel).
// O PDF sai pelo próprio navegador: Imprimir -> "Salvar como PDF". Nenhuma biblioteca externa.
const U = require('../util');
const B = require('../banco');
const W = require('../web');
const C = require('../consultas');
const F = require('../frota');
const { tabelaControle } = require('./lancamentos');
const { esc } = U;

const mesValido = (m) => (/^\d{4}-\d{2}$/.test(String(m || '')) ? m : U.mesAtual());
const PREFEITURA = 'PREFEITURA MUNICIPAL DE DORES DO RIO PRETO';
const optsVeic = (vs, sel) => vs.map((v) => `<option value="${v.id}" ${String(v.id) === String(sel) ? 'selected' : ''}>${esc(U.normPlaca(v.placa))} · ${esc(v.modelo)}</option>`).join('');

// ---------------------------------------------------------------- folha do Controle Diário
// larguras em mm (A4 paisagem = 281 mm úteis); a Observação fica com o que sobra
const COLS = [16, 42, 14, 10, 14, 10, 26, 13, 10, 13, 17, 14, null, 11, 12];
function folhaControle(v, mes) {
  const { linhas, tot, dist } = F.linhasControle(v, mes);
  const corpo = linhas.length ? linhas.map(({ t, a, data }) => `<tr>
<td>${U.fdata(data)}</td><td class="dest">${t ? esc(t.destino) : 'ABASTECIMENTO'}</td>
<td>${t ? U.n0(t.km_saida) : ''}</td><td>${t ? esc(t.hora_saida || '') : ''}</td><td>${t && t.km_chegada !== null ? U.n0(t.km_chegada) : ''}</td><td>${t ? esc(t.hora_chegada || '') : ''}</td>
<td>${t ? esc(t.condutor) : esc(a.operador || '')}</td>
<td>${a ? esc(a.talao) : ''}</td><td>${a ? esc(a.combustivel) : ''}</td><td>${a ? U.n3(a.litros) : ''}</td><td>${a ? U.n0(a.hodometro) : ''}</td><td>${a ? U.n2(a.valor) : ''}</td>
<td class="l">${esc([t && t.obs, a && a.obs].filter(Boolean).join(' · '))}</td><td>${t ? U.n0(dist(t)) : ''}</td><td>${t ? U.fmin(U.tempoViagem(t)) : ''}</td></tr>`).join('')
    + `<tr class="tot"><td colspan="9" style="text-align:right">TOTAIS DO MÊS · ${tot.viagens} ${tot.viagens === 1 ? 'viagem' : 'viagens'} · ${tot.req} ${tot.req === 1 ? 'requisição' : 'requisições'}</td><td>${U.n3(tot.litros)}</td><td></td><td>${U.n2(tot.valor)}</td><td class="l">${tot.kml ? 'Média: ' + U.n2(tot.kml) + ' km/l' : ''}</td><td>${U.n0(tot.km)}</td><td>${U.fmin(tot.min)}</td></tr>`
    : '<tr><td colspan="15" class="vazio">Nenhum lançamento neste mês.</td></tr>';
  return `<section class="folha">
<div class="cab"><div class="brasao"><img src="/static/brasao.png" alt="Brasão de Dores do Rio Preto"></div>
<div class="titulo"><div class="pref">${PREFEITURA}</div><h1>CONTROLE DIÁRIO DE FROTA</h1>
<div class="sub">${esc(W.nomeSec(v.secretaria_id).toUpperCase())} · ${esc(String(v.modelo || '').toUpperCase())} · MÊS: ${esc(U.nomeMes(mes).toUpperCase())}</div></div>
<div class="placa"><b>PLACA VEÍCULO</b><span>${esc(U.normPlaca(v.placa))}</span></div></div>
<table class="cd"><colgroup>${COLS.map((w) => (w ? `<col style="width:${w}mm">` : '<col>')).join('')}</colgroup><thead>
<tr><th class="y"></th><th class="y" colspan="6">MAPA DE CONTROLE DE ROTA / VIAGENS</th><th class="bl" colspan="5">REQUISIÇÃO DE COMBUSTÍVEL</th><th class="w" rowspan="3">OBSERVAÇÃO</th><th class="gr" colspan="2" rowspan="2">TOTAL</th></tr>
<tr><th class="y" rowspan="2">DIA</th><th class="y" rowspan="2">DESTINO</th><th class="y" colspan="2">SAÍDA</th><th class="y" colspan="2">CHEGADA</th><th class="y" rowspan="2">CONDUTOR</th>
<th class="bl2" rowspan="2">Nº<br>REQ.</th><th class="bl2" rowspan="2">COMB.<br>(A/G/D)</th><th class="bl2" rowspan="2">LITROS</th><th class="bl2 sm" rowspan="2">HODÔMETRO</th><th class="bl2" rowspan="2">VALOR<br>(R$)</th></tr>
<tr><th class="y">KM</th><th class="y">HORA</th><th class="y">KM</th><th class="y">HORA</th><th class="gr">KM</th><th class="gr">TEMPO<br>GASTO</th></tr></thead>
<tbody>${corpo}</tbody></table>
<div class="assin"><div>Responsável pelo veículo</div><div>Secretário(a) Municipal<small>${esc(W.nomeSec(v.secretaria_id))}</small></div><div>Controladoria<small>Conferido por</small></div></div>
</section>`;
}

function paginaImpressao(req, titulo, folhas, voltar) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)}</title><link rel="stylesheet" href="/static/impressao.css?v=${W.VERSAO}"><link rel="icon" href="/static/icone.svg" type="image/svg+xml"></head><body>
<div class="barra"><button class="imp" data-imprimir>Imprimir / salvar PDF</button><a href="${esc(voltar)}">Voltar</a>
<span class="dica">Na janela de impressão escolha <b>Salvar como PDF</b>, orientação <b>Paisagem</b> e desmarque <b>Cabeçalhos e rodapés</b>.</span></div>
${folhas}
<div class="rodape" style="width:281mm;margin:0 auto 16px">Gerado em ${U.fdataHora(U.agora())} por ${esc(req.usuario.nome)} · Frota Municipal DRP</div>
<script src="/static/app.js?v=${W.VERSAO}"></script></body></html>`;
}

// ---------------------------------------------------------------- resumo mensal
function resumo(req, mes) {
  const linhas = C.veiculosDoEscopo(req).map((v) => {
    const { tot } = F.linhasControle(v, mes);
    const man = B.get(`SELECT COALESCE(SUM(valor),0) s FROM manutencoes WHERE veiculo_id=? AND ${C.ATIVO} AND data LIKE ?`, v.id, mes + '%').s;
    return { v, ...tot, man };
  });
  const T = linhas.reduce((s, r) => ({ km: s.km + r.km, min: s.min + r.min, litros: s.litros + r.litros, valor: s.valor + r.valor, man: s.man + r.man, viagens: s.viagens + r.viagens, req: s.req + r.req }),
    { km: 0, min: 0, litros: 0, valor: 0, man: 0, viagens: 0, req: 0 });
  return { linhas, T };
}
const COLS_RESUMO = ['Placa', 'Modelo', 'Secretaria', 'Viagens', 'Km', 'Tempo', 'Req.', 'Litros', 'Combustível R$', 'Km/l', 'Km/l ref.', 'R$/km', 'Manutenção R$'];
const celulasResumo = (r) => [U.normPlaca(r.v.placa), r.v.modelo, W.nomeSec(r.v.secretaria_id), r.viagens, U.n0(r.km), U.fmin(r.min) || '0:00', r.req, U.n3(r.litros), U.n2(r.valor),
  r.kml ? U.n2(r.kml) : '—', r.v.consumo_ref ? U.n1(r.v.consumo_ref) : '—', r.km ? U.n2(r.valor / r.km) : '—', U.n2(r.man)];
const celulasTotal = (T) => ['TOTAL', '', '', T.viagens, U.n0(T.km), U.fmin(T.min) || '0:00', T.req, U.n3(T.litros), U.n2(T.valor), T.litros ? U.n2(T.km / T.litros) : '—', '', T.km ? U.n2(T.valor / T.km) : '—', U.n2(T.man)];

module.exports = (rota) => {
  rota('GET', '/relatorios', false, (req, res, f, q) => {
    const vs = C.veiculosDoEscopo(req), mes = mesValido(q.get('mes'));
    if (!vs.length) return W.enviar(res, 200, W.pagina(req, '/relatorios', 'Relatórios', W.cabecalho(req, 'Relatórios para a Controladoria') + '<div class="panel empty">Nenhum veículo cadastrado.</div>'));
    const v = vs.find((x) => String(x.id) === String(q.get('v'))) || vs[0];
    const { linhas, T } = resumo(req, mes);
    const central = req.escopo === 'central';
    const h = `${W.cabecalho(req, 'Relatórios para a Controladoria', 'Controle Diário de Frota em A4 paisagem, no modelo da Controladoria, com totais do mês, brasão e campos de assinatura. Para gerar o PDF, abra a folha e use Imprimir → Salvar como PDF.',
      `<form method="get" action="/relatorios" class="row"><input type="hidden" name="v" value="${v.id}"><div class="field"><label for="rMes">Mês de referência</label><input type="month" id="rMes" name="mes" value="${esc(mes)}" data-autoenvio></div></form>`)}
<section class="panel"><div class="sechead mb"><h3 style="margin:0">Por veículo</h3>
  <form method="get" action="/relatorios" class="row"><input type="hidden" name="mes" value="${esc(mes)}"><div class="field"><label for="rV">Veículo</label><select id="rV" name="v" data-autoenvio>${optsVeic(vs, v.id)}</select></div></form>
  <div class="row"><a class="btn primary" target="_blank" href="/relatorios/controle?v=${v.id}&mes=${esc(mes)}">Controle Diário (PDF)</a><a class="btn" href="/relatorios/controle.csv?v=${v.id}&mes=${esc(mes)}">Planilha (CSV)</a></div></div>
  ${tabelaControle(req, v, mes, false)}</section>
<section class="panel"><div class="sechead mb"><h3 style="margin:0">Todos os veículos · ${esc(W.tituloEscopo(req))} · ${U.nomeMes(mes)}</h3>
  <div class="row"><a class="btn primary" target="_blank" href="/relatorios/controle?todos=1&mes=${esc(mes)}">Controle Diário de todos (PDF)</a><a class="btn" target="_blank" href="/relatorios/resumo?mes=${esc(mes)}">Resumo mensal (PDF)</a><a class="btn" href="/relatorios/resumo.csv?mes=${esc(mes)}">Resumo (CSV)</a></div></div>
  <div class="tbl"><table><thead><tr><th>Placa</th><th>Modelo</th>${central ? '<th>Secretaria</th>' : ''}<th class="n">Viagens</th><th class="n">Km</th><th class="n">Tempo</th><th class="n">Req.</th><th class="n">Litros</th><th class="n">Combustível</th><th class="n">Km/l</th><th class="n">Km/l ref.</th><th class="n">R$/km</th><th class="n">Manutenção</th></tr></thead><tbody>
  ${linhas.map((r) => `<tr><td>${W.placa(r.v.placa)}</td><td>${esc(r.v.modelo)}</td>${central ? `<td>${esc(W.nomeSec(r.v.secretaria_id))}</td>` : ''}<td class="n">${r.viagens}</td><td class="n">${U.n0(r.km)}</td><td class="n">${U.fmin(r.min) || '0:00'}</td><td class="n">${r.req}</td><td class="n">${U.n3(r.litros)}</td><td class="n">${U.brl(r.valor)}</td>
  <td class="n ${r.kml && r.v.consumo_ref && r.kml < r.v.consumo_ref * 0.75 ? 'bad-t' : ''}">${r.kml ? U.n2(r.kml) : '—'}</td><td class="n">${r.v.consumo_ref ? U.n1(r.v.consumo_ref) : '—'}</td><td class="n">${r.km ? U.n2(r.valor / r.km) : '—'}</td><td class="n">${U.brl(r.man)}</td></tr>`).join('')}
  </tbody><tfoot><tr><td colspan="${central ? 3 : 2}">Total</td><td class="n">${T.viagens}</td><td class="n">${U.n0(T.km)}</td><td class="n">${U.fmin(T.min) || '0:00'}</td><td class="n">${T.req}</td><td class="n">${U.n3(T.litros)}</td><td class="n">${U.brl(T.valor)}</td><td class="n">${T.litros ? U.n2(T.km / T.litros) : '—'}</td><td></td><td class="n">${T.km ? U.n2(T.valor / T.km) : '—'}</td><td class="n">${U.brl(T.man)}</td></tr></tfoot></table></div></section>`;
    W.enviar(res, 200, W.pagina(req, '/relatorios', 'Relatórios', h));
  });

  rota('GET', '/relatorios/controle', false, (req, res, f, q) => {
    const vs = C.veiculosDoEscopo(req), mes = mesValido(q.get('mes'));
    const lista = q.get('todos') ? vs : vs.filter((x) => String(x.id) === String(q.get('v')));
    if (!lista.length) return W.negar(req, res, 'Veículo não encontrado ou de outra secretaria.');
    const titulo = lista.length === 1 ? `controle-diario-${U.normPlaca(lista[0].placa)}-${mes}` : `controle-diario-frota-${mes}`;
    B.auditar(req.usuario, 'gerou Controle Diário', 'veiculos', lista.length === 1 ? lista[0].id : null, null, null, `${mes} · ${lista.map((v) => v.placa).join(', ')}`);
    W.enviar(res, 200, paginaImpressao(req, titulo, lista.map((v) => folhaControle(v, mes)).join(''), `/relatorios?mes=${mes}`));
  });

  rota('GET', '/relatorios/controle.csv', false, (req, res, f, q) => {
    const mes = mesValido(q.get('mes')), v = C.veiculosDoEscopo(req).find((x) => String(x.id) === String(q.get('v')));
    if (!v) return W.negar(req, res, 'Veículo não encontrado ou de outra secretaria.');
    const { linhas, tot, dist } = F.linhasControle(v, mes);
    W.csv(res, `controle-diario-${U.normPlaca(v.placa)}-${mes}.csv`, [
      [PREFEITURA], ['CONTROLE DIÁRIO DE FROTA'], ['PLACA', U.normPlaca(v.placa), 'MODELO', v.modelo, 'SECRETARIA', W.nomeSec(v.secretaria_id), 'MÊS', U.nomeMes(mes)], [],
      ['DIA', 'DESTINO', 'KM SAÍDA', 'HORA SAÍDA', 'KM CHEGADA', 'HORA CHEGADA', 'CONDUTOR', 'Nº REQ.', 'COMB.', 'LITROS', 'HODÔMETRO', 'VALOR (R$)', 'OBSERVAÇÃO', 'KM', 'TEMPO GASTO'],
      ...linhas.map(({ t, a, data }) => [U.fdata(data), t ? t.destino : 'ABASTECIMENTO', t ? U.n0(t.km_saida) : '', t ? t.hora_saida || '' : '', t && t.km_chegada !== null ? U.n0(t.km_chegada) : '', t ? t.hora_chegada || '' : '',
        t ? t.condutor : a.operador || '', a ? a.talao : '', a ? a.combustivel : '', a ? U.n3(a.litros) : '', a ? U.n0(a.hodometro) : '', a ? U.n2(a.valor) : '',
        [t && t.obs, a && a.obs].filter(Boolean).join(' · '), t ? dist(t) : '', t ? U.fmin(U.tempoViagem(t)) : '']),
      [], ['TOTAIS', '', '', '', '', '', '', '', '', U.n3(tot.litros), '', U.n2(tot.valor), tot.kml ? 'Média ' + U.n2(tot.kml) + ' km/l' : '', tot.km, U.fmin(tot.min)],
    ]);
  });

  rota('GET', '/relatorios/resumo', false, (req, res, f, q) => {
    const mes = mesValido(q.get('mes')), { linhas, T } = resumo(req, mes);
    const folha = `<section class="folha" style="padding:0">
<div class="cab"><div class="brasao"><img src="/static/brasao.png" alt="Brasão de Dores do Rio Preto"></div>
<div class="titulo"><div class="pref">${PREFEITURA}</div><h1>RESUMO MENSAL DA FROTA</h1><div class="sub">${esc(W.tituloEscopo(req).toUpperCase())} · ${esc(U.nomeMes(mes).toUpperCase())}</div></div>
<div class="placa"><b>VEÍCULOS</b><span>${linhas.length}</span></div></div>
<table class="res"><thead><tr>${COLS_RESUMO.map((c) => `<th>${c.toUpperCase()}</th>`).join('')}</tr></thead>
<tbody>${linhas.map((r) => `<tr>${celulasResumo(r).map((c, i) => `<td class="${i > 2 ? 'n' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="13">Nenhum veículo.</td></tr>'}</tbody>
<tfoot><tr>${celulasTotal(T).map((c, i) => `<td class="${i > 2 ? 'n' : ''}">${esc(c)}</td>`).join('')}</tr></tfoot></table>
<div class="assin duas"><div>Responsável pela frota</div><div>Controladoria<small>Conferido por</small></div></div></section>`;
    W.enviar(res, 200, paginaImpressao(req, `resumo-frota-${mes}`, folha, `/relatorios?mes=${mes}`));
  });

  rota('GET', '/relatorios/resumo.csv', false, (req, res, f, q) => {
    const mes = mesValido(q.get('mes')), { linhas, T } = resumo(req, mes);
    W.csv(res, `resumo-frota-${mes}.csv`, [[PREFEITURA], ['RESUMO MENSAL DA FROTA', W.tituloEscopo(req), U.nomeMes(mes)], [], COLS_RESUMO, ...linhas.map(celulasResumo), celulasTotal(T)]);
  });
};
module.exports.folhaControle = folhaControle;
