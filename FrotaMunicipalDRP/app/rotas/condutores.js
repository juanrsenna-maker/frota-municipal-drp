'use strict';
// Condutores habilitados, autorizações de autocondução e o Termo em duas vias (Sênior da secretaria e Master).
const U = require('../util');
const B = require('../banco');
const W = require('../web');
const P = require('../permissoes');
const C = require('../consultas');
const K = require('../condutores');
const { esc } = U;

const voltar = (req, res, url, tipo, msg) => { W.flash(req, tipo, msg); W.redirecionar(res, url); };
const pode = (req, sec) => P.pode(req.usuario, 'gerir_condutores', sec ?? req.usuario.secretaria_id) || P.ehMaster(req.usuario);
const txt = (f, k, max = 120) => String(f.get(k) || '').trim().slice(0, max);
const secDoForm = (req, f) => (P.ehMaster(req.usuario) ? Number(f.get('secretaria_id')) || null : req.usuario.secretaria_id);

function tela(req, res, o = {}) {
  if (!pode(req)) return W.negar(req, res, 'Só o Sênior da secretaria e o Master cuidam dos condutores.');
  const u = req.usuario, central = req.escopo === 'central';
  const cs = K.condutoresDoEscopo(req), ativos = cs.filter((c) => c.ativo);
  const E = o.editar ? K.condutor(o.editar) : null;
  if (E && !pode(req, E.secretaria_id)) return W.negar(req, res);
  const D = o.form || (E ? { ...E } : { cnh_categoria: 'B', secretaria_id: central ? '' : req.escopo });
  const fa = W.filtroEscopo(req, 'a.secretaria_id');
  const auts = K.autorizacoes(fa.sql, ...fa.p);
  const vs = C.veiculosDoEscopo(req);
  const sec = !central && req.escopo !== 'nenhuma' ? B.get('SELECT * FROM secretarias WHERE id=?', req.escopo) : null;
  const vigentes = (c) => auts.filter((a) => a.condutor_id === c.id && K.situacaoAutorizacao(a).nivel !== 'neutral');
  const selSec = (sel) => (P.ehMaster(u) ? `<select id="fSec" name="secretaria_id" required><option value="">Escolha…</option>${W.opcoes(W.secretarias().map((s) => [s.id, s.nome]), sel)}</select>` : `<select id="fSec" disabled><option>${esc(W.nomeSec(u.secretaria_id))}</option></select>`);
  const h = `${W.cabecalho(req, 'Condutores habilitados', 'Servidores autorizados a dirigir os veículos oficiais. O Termo de Autorização sai em duas vias: uma fica arquivada e a outra vai para o condutor. Guardamos só nome, nº, categoria e validade da CNH (LGPD).')}
${o.erro ? `<div class="notice bad">${esc(o.erro)}</div>` : ''}
${sec ? `<details class="panel" ${sec.secretario_nome ? '' : 'open'}><summary><h3 style="display:inline">Quem assina o termo · ${esc(sec.nome)}</h3>${sec.secretario_nome ? ` <span class="tiny muted">${esc(sec.secretario_nome)} · ${esc(sec.secretario_cargo || '')}</span>` : ' <span class="pill warn">preencha antes de emitir</span>'}</summary>
<form method="post" action="/condutores/termo-dados" class="grid-form mt">${W.campoCsrf(req)}
  <div class="field span-2"><label for="tNome">Nome do(a) Secretário(a)</label><input id="tNome" name="secretario_nome" value="${esc(sec.secretario_nome)}" maxlength="100" required></div>
  <div class="field span-2"><label for="tCargo">Cargo</label><input id="tCargo" name="secretario_cargo" value="${esc(sec.secretario_cargo)}" maxlength="100" placeholder="Secretária Municipal de Educação" required></div>
  <div class="field span-all"><label for="tRod">Rodapé do termo (endereço, e-mail, telefone)</label><textarea id="tRod" name="rodape" rows="2" maxlength="300">${esc(sec.rodape)}</textarea></div>
  <div class="field actions"><button class="btn primary">Salvar</button></div></form></details>`
    : '<div class="notice">Para preencher quem assina o termo, escolha uma secretaria no seletor "Programa" da barra lateral.</div>'}
<section class="panel"><h3>${E ? 'Editar condutor' : 'Cadastrar condutor'}</h3>
<form method="post" action="${E ? '/condutores/' + E.id : '/condutores'}" class="grid-form">${W.campoCsrf(req)}
  <div class="field span-2"><label for="cNome">Nome completo</label><input id="cNome" name="nome" value="${esc(D.nome)}" maxlength="100" required></div>
  <div class="field"><label for="cCnh">Nº da CNH</label><input id="cCnh" name="cnh_numero" value="${esc(D.cnh_numero)}" inputmode="numeric" maxlength="15" required></div>
  <div class="field"><label for="cCat">Categoria</label><select id="cCat" name="cnh_categoria">${W.opcoes(K.CATEGORIAS, D.cnh_categoria)}</select></div>
  <div class="field"><label for="cVal">Validade da CNH</label><input type="date" id="cVal" name="cnh_validade" value="${esc(D.cnh_validade)}" required></div>
  <div class="field"><label for="fSec">Secretaria</label>${selSec(D.secretaria_id)}</div>
  <div class="field actions"><button class="btn primary">${E ? 'Salvar alterações' : 'Cadastrar'}</button>${E ? '<a class="btn" href="/condutores">Cancelar</a>' : ''}</div>
</form></section>
<section><div class="tbl"><table><thead><tr><th>Condutor</th><th>CNH</th><th>Cat.</th><th>Validade</th>${central ? '<th>Secretaria</th>' : ''}<th>Autorização</th><th></th></tr></thead><tbody>
${cs.length ? cs.map((c) => { const s = K.situacaoCnh(c), vg = vigentes(c);
    return `<tr class="${c.ativo ? '' : 'off'}"><td><strong>${esc(c.nome)}</strong>${c.ativo ? '' : ' <span class="pill neutral">inativo</span>'}</td><td class="mono">${esc(c.cnh_numero)}</td><td>${esc(c.cnh_categoria)}</td>
<td><span class="pill ${s.nivel}">${esc(s.texto)}</span></td>${central ? `<td>${esc(W.nomeSec(c.secretaria_id))}</td>` : ''}
<td class="tiny">${vg.length ? vg.map((a) => `${esc(K.veiculosTexto(a))} até ${U.fdata(a.data_fim)}`).join('<br>') : '<span class="muted">nenhuma vigente</span>'}</td>
<td class="acts"><a class="btn small" href="/condutores?editar=${c.id}">Editar</a><form method="post" action="/condutores/${c.id}/ativo" class="inline">${W.campoCsrf(req)}<button class="btn small">${c.ativo ? 'Desativar' : 'Reativar'}</button></form></td></tr>`; }).join('')
    : '<tr><td colspan="7" class="empty">Nenhum condutor cadastrado.</td></tr>'}
</tbody></table></div></section>
<section class="panel"><h3>Emitir autorização</h3>
${ativos.length && vs.length ? `<form method="post" action="/autorizacoes" class="grid-form">${W.campoCsrf(req)}
  <div class="field span-2"><label for="aCond">Condutor</label><select id="aCond" name="condutor_id" required><option value="">Escolha…</option>${W.opcoes(ativos.map((c) => [c.id, `${c.nome}${central ? ' · ' + W.nomeSec(c.secretaria_id) : ''}`]), o.aut && o.aut.condutor_id)}</select></div>
  <div class="field"><label for="aIni">De</label><input type="date" id="aIni" name="data_inicio" value="${esc((o.aut && o.aut.data_inicio) || U.hoje())}" required></div>
  <div class="field"><label for="aFim">Até</label><input type="date" id="aFim" name="data_fim" value="${esc((o.aut && o.aut.data_fim) || U.hoje().slice(0, 4) + '-12-31')}" required></div>
  <div class="field"><label for="aEmi">Data do termo</label><input type="date" id="aEmi" name="data_emissao" value="${esc((o.aut && o.aut.data_emissao) || U.hoje())}" required></div>
  <fieldset><legend>Veículos autorizados</legend><label class="chk todos"><input type="checkbox" name="todos" value="1"> <b>Todos os veículos da secretaria</b> <span class="tiny">(sem vincular placas)</span></label>${vs.map((v) => `<label class="chk"><input type="checkbox" name="veiculo" value="${v.id}"> ${W.placa(v.placa)} <span class="tiny">${esc(v.modelo)}${central ? ' · ' + esc(W.nomeSec(v.secretaria_id)) : ''}</span></label>`).join('')}</fieldset>
  <div class="field actions"><button class="btn primary">Emitir autorização</button></div></form>`
    : '<p class="muted">Cadastre ao menos um condutor ativo e um veículo para emitir autorizações.</p>'}</section>
<section><h3>Autorizações emitidas</h3><div class="tbl"><table><thead><tr><th>Condutor</th><th>Veículos</th><th>Período</th><th>Emitida em</th><th>Situação</th><th></th></tr></thead><tbody>
${auts.length ? auts.map((a) => { const s = K.situacaoAutorizacao(a);
    return `<tr class="${s.nivel === 'neutral' ? 'off' : ''}"><td>${esc(a.condutor)}</td><td>${a.todos_veiculos ? '<span class="pill neutral">todos os veículos</span>' : a.placas.split(' ').map((p) => W.placa(p)).join(' ')}</td><td class="mono">${U.fdata(a.data_inicio)} a ${U.fdata(a.data_fim)}</td><td class="mono">${U.fdata(a.data_emissao)}</td>
<td><span class="pill ${s.nivel}">${esc(s.texto)}</span>${a.motivo_revogacao ? `<div class="tiny muted">${esc(a.motivo_revogacao)}</div>` : ''}</td>
<td class="acts"><a class="btn small" target="_blank" href="/autorizacoes/${a.id}/termo">Imprimir termo</a>${!a.revogada_em && a.data_fim >= U.hoje() ? W.botaoExcluir(req, `/autorizacoes/${a.id}/revogar`, 'Revogar', 'Motivo da revogação') : ''}</td></tr>`; }).join('')
    : '<tr><td colspan="6" class="empty">Nenhuma autorização emitida.</td></tr>'}
</tbody></table></div></section>`;
  W.enviar(res, o.erro ? 422 : 200, W.pagina(req, '/condutores', 'Condutores', h));
}

// ---------------------------------------------------------------- Termo de Autorização (A4 retrato, 2 vias)
function termo(a, sec, veiculos) {
  const placas = veiculos.map((v) => K.placaTraco(v.placa)).join('; ') + ';';
  const via = (n, quem) => `<section class="via"><div class="via-tag">${n}ª via · ${quem}</div>
<header class="timbre">${sec.timbre ? `<img src="/static/${esc(sec.timbre)}" alt="Timbre">` : `<img class="brasao" src="/static/brasao.png" alt="Brasão"><div><b>PREFEITURA MUNICIPAL DE DORES DO RIO PRETO</b><br>${esc(sec.nome.toUpperCase())}</div>`}</header>
<h1>TERMO DE AUTORIZAÇÃO PARA AUTOCONDUÇÃO DE VEÍCULO OFICIAL</h1>
<p class="corpo">Eu, <b>${esc(a.autorizante_nome)}</b>, ${esc(a.autorizante_cargo)}, <b>AUTORIZO</b> o(a) Servidor(a) <b>${esc(a.condutor)}</b>, portador(a) da Carteira Nacional de Habilitação nº. <b>${esc(a.cnh_numero)}</b>, a conduzir ${a.todos_veiculos ? `os veículos oficiais pertencentes à ${esc(sec.nome)},` : `o veículo oficial, ${veiculos.length > 1 ? 'Placas' : 'Placa'} <b>${esc(placas)}</b> Pertencente à ${esc(sec.nome)},`} do dia <b>${U.fdata(a.data_inicio)}</b> ao dia <b>${U.fdata(a.data_fim)}</b>, nos termos da IN SCI nº. 04/2013, que "Estabelece e disciplina normas e procedimentos referentes ao uso, guarda, conservação, manutenção e abastecimento dos veículos oficiais e equipamentos pesados da Prefeitura Municipal de Dores do Rio Preto/ES" e Decreto nº. 2602 de 19/12/2013, que "Dispõe sobre a Autocondução de veículos municipais e dá outras providências".</p>
<p class="data">Dores do Rio Preto/ES, ${K.dataExtenso(a.data_emissao)}.</p>
<div class="assina"><div class="linha"></div>${esc(a.autorizante_nome)}<br>${esc(a.autorizante_cargo)}.<br><small>(Assinatura e carimbo)</small></div>
<p class="ciente">Declaro estar ciente das normas que regulamentam e disciplinam a Autocondução de veículos oficiais.</p>
<div class="assina"><div class="linha"></div>Condutor</div>
<p class="obs"><b>OBS:</b> O condutor de veículo oficial deverá estar portando os seguintes documentos:<br>I - Carteira de Identidade Civil;<br>II - Carteira Nacional de Habilitação;<br>III - Certificado de Registro, Licença e Seguro Obrigatório do Veículo.</p>
<footer class="rodape">${esc(sec.rodape || '').replace(/\n/g, '<br>')}</footer></section>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>termo-autorizacao-${esc(K.normNome(a.condutor).replace(/\s+/g, '-').toLowerCase())}-${a.data_inicio}</title><link rel="stylesheet" href="/static/termo.css?v=${W.VERSAO}"><link rel="icon" href="/static/icone.svg" type="image/svg+xml"></head><body>
<div class="barra"><button class="imp" data-imprimir>Imprimir / salvar PDF</button><a href="/condutores">Voltar</a><span class="dica">Saem duas folhas: 1ª via para arquivar e 2ª via para o condutor. Desmarque "Cabeçalhos e rodapés" na impressão.</span></div>
${via(1, 'arquivo da secretaria')}${via(2, 'condutor')}
<script src="/static/app.js?v=${W.VERSAO}"></script></body></html>`;
}

module.exports = (rota) => {
  rota('GET', '/condutores', false, (req, res, f, q) => tela(req, res, { editar: Number(q.get('editar')) || null }));

  function salvar(req, res, f, id) {
    const antigo = id ? K.condutor(id) : null;
    if (id && !antigo) return voltar(req, res, '/condutores', 'erro', 'Condutor não encontrado.');
    const d = { nome: txt(f, 'nome', 100).replace(/\s+/g, ' '), cnh_numero: U.soDigitos(f.get('cnh_numero')).slice(0, 15), cnh_categoria: txt(f, 'cnh_categoria', 3).toUpperCase(), cnh_validade: txt(f, 'cnh_validade', 10), secretaria_id: secDoForm(req, f) };
    const erro = (m) => tela(req, res, { editar: id, form: d, erro: m });
    if (antigo && !pode(req, antigo.secretaria_id)) return W.negar(req, res);
    if (!d.secretaria_id || !pode(req, d.secretaria_id)) return erro('Escolha a secretaria do condutor.');
    if (d.nome.length < 5) return erro('Informe o nome completo.');
    if (d.cnh_numero.length < 9) return erro('Nº da CNH inválido (só números, 9 a 15 dígitos).');
    if (!K.CATEGORIAS.includes(d.cnh_categoria)) return erro('Escolha a categoria da CNH.');
    if (!U.dataValida(d.cnh_validade)) return erro('Informe a validade da CNH.');
    if (B.get(`SELECT 1 FROM condutores WHERE cnh_numero=? AND ${C.ATIVO} AND id<>?`, d.cnh_numero, id || 0)) return erro('Esta CNH já está cadastrada.');
    if (antigo) B.atualizar('condutores', id, d, req.usuario); else B.inserir('condutores', d, req.usuario);
    voltar(req, res, '/condutores', 'ok', antigo ? 'Condutor atualizado.' : 'Condutor cadastrado.');
  }
  // antes de /condutores/:id, senão "termo-dados" seria lido como número de condutor
  rota('POST', '/condutores/termo-dados', false, (req, res, f) => {
    if (req.escopo === 'central' || req.escopo === 'nenhuma' || !pode(req, req.escopo)) return W.negar(req, res);
    B.atualizar('secretarias', req.escopo, { secretario_nome: txt(f, 'secretario_nome', 100), secretario_cargo: txt(f, 'secretario_cargo', 100), rodape: txt(f, 'rodape', 300) }, req.usuario, 'alterou dados do termo');
    voltar(req, res, '/condutores', 'ok', 'Dados do termo salvos.');
  });

  rota('POST', '/condutores', false, (req, res, f) => salvar(req, res, f, null));
  rota('POST', '/condutores/:id', false, (req, res, f, q, p) => salvar(req, res, f, Number(p.id)));
  rota('POST', '/condutores/:id/ativo', false, (req, res, f, q, p) => {
    const c = K.condutor(p.id);
    if (!c || !pode(req, c.secretaria_id)) return W.negar(req, res);
    B.atualizar('condutores', c.id, { ativo: c.ativo ? 0 : 1 }, req.usuario, c.ativo ? 'desativou condutor' : 'reativou condutor');
    voltar(req, res, '/condutores', 'ok', `${esc(c.nome)} ${c.ativo ? 'desativado' : 'reativado'}.`);
  });

  rota('POST', '/autorizacoes', false, (req, res, f) => {
    const c = K.condutor(f.get('condutor_id'));
    const aut = { condutor_id: f.get('condutor_id'), data_inicio: txt(f, 'data_inicio', 10), data_fim: txt(f, 'data_fim', 10), data_emissao: txt(f, 'data_emissao', 10) };
    const erro = (m) => tela(req, res, { erro: m, aut });
    if (!c) return erro('Escolha o condutor.');
    if (!pode(req, c.secretaria_id)) return W.negar(req, res);
    if (!c.ativo) return erro('Este condutor está desativado.');
    if (![aut.data_inicio, aut.data_fim, aut.data_emissao].every(U.dataValida) || aut.data_fim < aut.data_inicio) return erro('Confira as datas: o fim não pode ser antes do início.');
    if (c.cnh_validade < aut.data_inicio) return erro(`A CNH de ${c.nome} está vencida (${U.fdata(c.cnh_validade)}). Atualize a validade antes de autorizar.`);
    const todos = f.get('todos') === '1';
    const ids = todos ? [] : [...new Set(f.getAll('veiculo').map(Number))];
    const vs = ids.map((id) => C.veiculo(id)).filter(Boolean);
    if (!todos && (!vs.length || vs.length !== ids.length)) return erro('Marque ao menos um veículo, ou "Todos os veículos da secretaria".');
    if (vs.some((v) => v.secretaria_id !== c.secretaria_id)) return erro('Só podem ser autorizados veículos da mesma secretaria do condutor.');
    const sec = B.get('SELECT * FROM secretarias WHERE id=?', c.secretaria_id);
    if (!sec.secretario_nome || !sec.secretario_cargo) return erro(`Preencha antes "Quem assina o termo" da ${sec.nome}.`);
    const id = B.tx(() => {
      const a = B.inserir('autorizacoes', { condutor_id: c.id, secretaria_id: c.secretaria_id, data_inicio: aut.data_inicio, data_fim: aut.data_fim, data_emissao: aut.data_emissao,
        autorizante_nome: sec.secretario_nome, autorizante_cargo: sec.secretario_cargo, todos_veiculos: todos ? 1 : 0 }, req.usuario, 'emitiu autorização de condução');
      for (const v of vs) B.run('INSERT INTO autorizacao_veiculos (autorizacao_id, veiculo_id) VALUES (?,?)', a, v.id);
      return a;
    });
    const aviso = c.cnh_validade < aut.data_fim ? ` Atenção: a CNH vence em ${U.fdata(c.cnh_validade)}, antes do fim da autorização.` : '';
    W.flash(req, 'ok', `Autorização emitida para ${esc(c.nome)}. <a href="/autorizacoes/${id}/termo" target="_blank">Imprimir o termo</a>.${aviso}`);
    W.redirecionar(res, '/condutores');
  });

  rota('POST', '/autorizacoes/:id/revogar', false, (req, res, f, q, p) => {
    const a = K.autorizacao(p.id);
    if (!a || !pode(req, a.secretaria_id)) return W.negar(req, res);
    const motivo = txt(f, 'motivo', 200);
    if (motivo.length < 3) return voltar(req, res, '/condutores', 'erro', 'Informe o motivo da revogação.');
    if (a.revogada_em) return voltar(req, res, '/condutores', 'erro', 'Esta autorização já foi revogada.');
    B.atualizar('autorizacoes', a.id, { revogada_em: U.agora(), revogada_por: req.usuario.id, motivo_revogacao: motivo }, req.usuario, 'revogou autorização de condução');
    voltar(req, res, '/condutores', 'ok', `Autorização de ${esc(a.condutor)} revogada.`);
  });

  rota('GET', '/autorizacoes/:id/termo', false, (req, res, f, q, p) => {
    const a = K.autorizacao(p.id);
    if (!a || !pode(req, a.secretaria_id)) return W.negar(req, res);
    const sec = B.get('SELECT * FROM secretarias WHERE id=?', a.secretaria_id);
    const vs = B.all('SELECT v.placa FROM autorizacao_veiculos av JOIN veiculos v ON v.id=av.veiculo_id WHERE av.autorizacao_id=? ORDER BY v.placa', a.id);
    B.auditar(req.usuario, 'imprimiu termo de autorização', 'autorizacoes', a.id);
    W.enviar(res, 200, termo(a, sec, vs));
  });
};
