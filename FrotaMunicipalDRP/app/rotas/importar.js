'use strict';
// Importar planilha de lançamentos antigos (Sênior da secretaria e Master).
const U = require('../util');
const B = require('../banco');
const W = require('../web');
const P = require('../permissoes');
const I = require('../importar');
const { esc } = U;

const voltar = (req, res, url, tipo, msg) => { W.flash(req, tipo, msg); W.redirecionar(res, url); };
const pode = (req) => P.ehMaster(req.usuario) || P.pode(req.usuario, 'importar_lancamentos', req.usuario.secretaria_id);
const ROTULO = { ok: ['ok', 'será importada'], existe: ['neutral', 'já está no sistema'], erro: ['bad', 'com erro'] };

function tela(req, res, extra = '') {
  if (!pode(req)) return W.negar(req, res, 'Só o Sênior da secretaria e o Master importam planilhas.');
  const h = `${W.cabecalho(req, 'Importar lançamentos antigos', 'Traga para o sistema as viagens e os talões que estavam em planilha. Cada linha passa pelas mesmas regras do lançamento normal (talão único, km de chegada maior que o de saída, hodômetro em ordem). Antes de gravar, o sistema mostra uma prévia linha por linha.')}
<section class="panel"><h3>1. Prepare a planilha</h3>
<p>Use o modelo (abre no Excel). Uma linha por viagem; o talão abastecido na viagem vai na mesma linha. Talão sem viagem: escreva <b>ABASTECIMENTO</b> no destino. Também serve o CSV do Controle Diário baixado em Relatórios.</p>
<p><a class="btn" href="/importar/modelo.csv">Baixar modelo da planilha (CSV)</a></p>
<p class="tiny muted">Datas dd/mm/aaaa; km com ou sem ponto (236.610); litros e valores com vírgula (44,880 · 288,12); combustível A, G ou D. No Excel, salve como <b>CSV (separado por ponto e vírgula)</b>.</p></section>
<section class="panel"><h3>2. Envie a planilha</h3>
<form method="post" action="/importar/previa" id="fArq">${W.campoCsrf(req)}<input type="hidden" name="arquivo" id="arqDados"><input type="hidden" name="nome" id="arqNome">
<label class="drop" for="arqEntrada"><strong>Escolher a planilha (.csv)</strong><span class="muted tiny">Nada é gravado agora: primeiro aparece a prévia.</span><span class="tiny" id="arqStatus"></span></label>
<input type="file" id="arqEntrada" accept=".csv,.txt,text/csv" data-arquivo hidden></form></section>
${extra}`;
  W.enviar(res, 200, W.pagina(req, '/importar', 'Importar planilha', h));
}

function tabela(r) {
  return `<div class="tbl"><table><thead><tr><th class="n">Linha</th><th>Placa</th><th>Dia</th><th>Destino</th><th class="n">Km saída</th><th class="n">Km chegada</th><th>Talão</th><th class="n">Litros</th><th class="n">Valor</th><th>Situação</th></tr></thead><tbody>
${r.linhas.map((l) => `<tr class="${l.situacao === 'existe' ? 'off' : ''}"><td class="n">${l.n}</td><td class="mono">${esc(l.placa)}</td><td class="mono">${esc(l.dataTxt)}</td><td>${esc(l.destino)}</td><td class="n">${esc(l.km_saida)}</td><td class="n">${esc(l.km_chegada)}</td><td class="mono">${esc(l.talao)}</td><td class="n">${esc(l.litros)}</td><td class="n">${esc(l.valor)}</td>
<td><span class="pill ${ROTULO[l.situacao][0]}">${ROTULO[l.situacao][1]}</span>${l.motivo ? `<div class="tiny muted">${esc(l.motivo)}</div>` : ''}</td></tr>`).join('')}
</tbody></table></div>`;
}

function ler(f) {
  const dados = String(f.get('arquivo') || '');
  if (!dados) return { erro: 'Escolha a planilha.' };
  const r = I.lerPlanilha(Buffer.from(dados, 'base64').toString('utf8'));
  if (r.erro) return r;
  if (!r.linhas.length) return { erro: 'A planilha não tem linhas com data.' };
  return { ...r, dados };
}

module.exports = (rota) => {
  rota('GET', '/importar', false, (req, res) => tela(req, res));

  rota('GET', '/importar/modelo.csv', false, (req, res) => {
    if (!pode(req)) return W.negar(req, res);
    W.csv(res, 'modelo-importacao-frota.csv', I.MODELO);
  });

  rota('POST', '/importar/previa', false, (req, res, f) => {
    if (!pode(req)) return W.negar(req, res);
    const p = ler(f);
    if (p.erro) return voltar(req, res, '/importar', 'erro', esc(p.erro));
    const r = I.processar(req.usuario, p.linhas, false);
    tela(req, res, `<section class="panel"><h3>3. Prévia: ${p.linhas.length} linha(s) lidas</h3>
<div class="kpis mb"><div class="kpi"><div class="k">Serão importadas</div><div class="v">${r.ok}</div></div><div class="kpi"><div class="k">Já estão no sistema</div><div class="v">${r.existe}</div></div><div class="kpi"><div class="k">Com erro</div><div class="v ${r.erros ? 'bad-t' : ''}">${r.erros}</div></div></div>
${r.erros ? '<div class="notice bad mb">As linhas com erro <b>não</b> serão gravadas. Corrija a planilha e envie de novo, ou importe só as boas e lance as outras à mão.</div>' : ''}
${tabela(r)}
${r.ok ? `<form method="post" action="/importar/confirmar" class="row mt">${W.campoCsrf(req)}<input type="hidden" name="arquivo" value="${esc(p.dados)}"><input type="hidden" name="nome" value="${esc(f.get('nome'))}">
<button class="btn primary">Importar ${r.ok} linha(s)</button><a class="btn" href="/importar">Cancelar</a></form>` : '<p class="mt"><a class="btn" href="/importar">Voltar</a></p>'}</section>`);
  });

  rota('POST', '/importar/confirmar', false, (req, res, f) => {
    if (!pode(req)) return W.negar(req, res);
    const p = ler(f);
    if (p.erro) return voltar(req, res, '/importar', 'erro', esc(p.erro));
    const r = I.processar(req.usuario, p.linhas, true);
    B.auditar(req.usuario, 'importou planilha de lançamentos', null, null, null, null, `${String(f.get('nome') || '').slice(0, 100)} · ${r.ok} importadas · ${r.existe} já existiam · ${r.erros} com erro`);
    tela(req, res, `<section class="panel"><h3>Importação concluída</h3>
<div class="notice ok mb"><b>${r.ok}</b> linha(s) importada(s).${r.existe ? ` ${r.existe} já estavam no sistema.` : ''}${r.erros ? ` <b>${r.erros}</b> com erro não foram gravadas (veja abaixo).` : ''} Confira em <a href="/viagens">Viagens</a>.</div>
${tabela(r)}</section>`);
  });
};
