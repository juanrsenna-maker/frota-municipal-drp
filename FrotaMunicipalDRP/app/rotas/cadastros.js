'use strict';
// Cadastros: veículos (Sênior/Master), usuários e pedidos de acesso (Sênior/Master), secretarias (Master)
const U = require('../util');
const B = require('../banco');
const W = require('../web');
const P = require('../permissoes');
const C = require('../consultas');
const { LOGIN_OK } = require('./conta');
const { esc } = U;

const COMBUSTIVEIS = ['Flex', 'Gasolina', 'Etanol', 'Diesel'];
const FOTO_OK = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const txt = (f, k, max = 120) => String(f.get(k) || '').trim().slice(0, max);
const voltar = (req, res, url, tipo, msg) => { W.flash(req, tipo, msg); W.redirecionar(res, url); };
const nomeUsuario = (id) => (id ? (B.get('SELECT nome FROM usuarios WHERE id=?', id) || {}).nome || '—' : '—');
// secretaria escolhida no formulário: Master escolhe; os demais ficam presos à própria
const secDoForm = (req, f) => (P.ehMaster(req.usuario) ? Number(f.get('secretaria_id')) || null : req.usuario.secretaria_id);
const selSecretaria = (req, sel, vazio) => (P.ehMaster(req.usuario)
  ? `<select id="fSec" name="secretaria_id">${vazio ? `<option value="">${esc(vazio)}</option>` : ''}${W.opcoes(W.secretarias().map((s) => [s.id, s.nome]), sel)}</select>`
  : `<select id="fSec" disabled><option>${esc(W.nomeSec(req.usuario.secretaria_id))}</option></select>`);

module.exports = (rota) => {
  // ================================================================ VEÍCULOS
  function telaVeiculos(req, res, editarId, erro, dados) {
    if (!P.ehSenior(req.usuario)) return W.negar(req, res);
    const vs = C.veiculosDoEscopo(req);
    const e = editarId ? C.veiculo(editarId) : null;
    if (e && !P.pode(req.usuario, 'gerir_veiculos', e.secretaria_id)) return W.negar(req, res);
    const V = dados || e || { intervalo_oleo: 10000, combustivel: 'Flex', secretaria_id: req.escopo !== 'central' ? req.escopo : '' };
    const central = req.escopo === 'central';
    const h = `${W.cabecalho(req, 'Veículos', 'Cadastro da frota com foto, placa, chassi e os parâmetros usados nos alertas e na conferência de combustível.')}
${erro ? `<div class="notice bad">${esc(erro)}</div>` : ''}
<section class="panel"><h3>${e ? 'Editar ' + esc(U.normPlaca(e.placa)) : 'Cadastrar veículo'}</h3>
<form method="post" action="${e ? '/veiculos/' + e.id : '/veiculos'}" class="grid-form">${W.campoCsrf(req)}
  <div class="field span-all"><span class="flabel">Foto do veículo</span><div class="photo-pick">
    <span class="thumb lg" id="fotoPrev">${W.fotoVeic(e && !dados ? e : null)}</span>
    <div class="row"><label class="btn" for="fotoArq">${e && e.tem_foto ? 'Trocar foto' : 'Escolher foto'}</label>${e && e.tem_foto ? '<label class="btn ghost"><input type="checkbox" name="remover_foto" value="1"> Remover foto</label>' : ''}</div>
    <input type="file" id="fotoArq" accept="image/jpeg,image/png,image/webp" data-foto="foto" data-prev="fotoPrev" hidden><input type="hidden" name="foto" id="foto"></div>
    <span class="tiny muted">A foto é reduzida no seu computador antes de enviar (miniatura 420×280).</span></div>
  <div class="field"><label for="fPlaca">Placa</label><input id="fPlaca" name="placa" value="${esc(U.normPlaca(V.placa))}" placeholder="MPS5182" maxlength="8" required></div>
  <div class="field span-2"><label for="fModelo">Modelo</label><input id="fModelo" name="modelo" value="${esc(V.modelo)}" placeholder="Fiat Doblô Essence 1.8" maxlength="80" required></div>
  <div class="field"><label for="fAno">Ano</label><input id="fAno" name="ano" value="${esc(V.ano)}" inputmode="numeric" maxlength="9"></div>
  <div class="field span-2"><label for="fChassi">Chassi</label><input id="fChassi" name="chassi" value="${esc(V.chassi)}" maxlength="20"></div>
  <div class="field"><label for="fRenavam">Renavam</label><input id="fRenavam" name="renavam" value="${esc(V.renavam)}" inputmode="numeric" maxlength="15"></div>
  <div class="field"><label for="fSec">Secretaria</label>${selSecretaria(req, V.secretaria_id, 'Escolha…')}</div>
  <div class="field"><label for="fComb">Combustível</label><select id="fComb" name="combustivel">${W.opcoes(COMBUSTIVEIS, V.combustivel)}</select></div>
  <div class="field"><label for="fKm">Km inicial</label><input id="fKm" name="km_inicial" value="${V.km_inicial != null && V.km_inicial !== '' ? esc(U.n0(V.km_inicial)) : ''}" inputmode="numeric" placeholder="236.456"></div>
  <div class="field"><label for="fRef">Consumo ref. (km/l)</label><input id="fRef" name="consumo_ref" value="${V.consumo_ref ? esc(U.n1(V.consumo_ref)) : ''}" inputmode="decimal" placeholder="9,5"></div>
  <div class="field"><label for="fOleo">Troca de óleo a cada (km)</label><input id="fOleo" name="intervalo_oleo" value="${esc(U.n0(V.intervalo_oleo || 10000))}" inputmode="numeric"></div>
  <div class="field actions"><button class="btn primary">${e ? 'Salvar alterações' : 'Cadastrar'}</button>${e ? '<a class="btn" href="/veiculos">Cancelar</a>' : ''}</div>
</form></section>
<section><div class="tbl"><table><thead><tr><th>Veículo</th><th>Modelo</th><th>Ano</th><th>Chassi</th>${central ? '<th>Secretaria</th>' : ''}<th class="n">Km atual</th><th class="n">Km/l ref.</th><th>Cadastrado por</th><th></th></tr></thead><tbody>
${vs.length ? vs.map((v) => `<tr><td><div class="vehhead"><span class="thumb">${W.fotoVeic(v)}</span>${W.placa(v.placa)}</div></td><td>${esc(v.modelo)}${v.exemplo ? ' <span class="pill neutral">exemplo</span>' : ''}</td><td class="mono">${esc(v.ano)}</td><td class="mono tiny">${esc(v.chassi || '—')}</td>${central ? `<td>${esc(W.nomeSec(v.secretaria_id))}</td>` : ''}<td class="n">${U.n0(C.kmAtual(v))}</td><td class="n">${v.consumo_ref ? U.n1(v.consumo_ref) : '—'}</td><td class="tiny">${esc(nomeUsuario(v.criado_por))}</td>
<td class="acts"><a class="btn small" href="/veiculos?editar=${v.id}">Editar</a>${W.botaoExcluir(req, `/veiculos/${v.id}/excluir`)}</td></tr>`).join('') : `<tr><td colspan="9" class="empty">Nenhum veículo cadastrado.</td></tr>`}
</tbody></table></div></section>`;
    W.enviar(res, erro ? 422 : 200, W.pagina(req, '/veiculos', 'Veículos', h));
  }
  rota('GET', '/veiculos', false, (req, res, f, q) => telaVeiculos(req, res, Number(q.get('editar')) || null));

  function salvarVeiculo(req, res, f, id) {
    if (!P.ehSenior(req.usuario)) return W.negar(req, res);
    const antigo = id ? C.veiculo(id) : null;
    if (id && !antigo) return voltar(req, res, '/veiculos', 'erro', 'Veículo não encontrado.');
    if (antigo && !P.pode(req.usuario, 'gerir_veiculos', antigo.secretaria_id)) return W.negar(req, res);
    const d = {
      placa: U.normPlaca(f.get('placa')), modelo: txt(f, 'modelo', 80), ano: txt(f, 'ano', 9), chassi: txt(f, 'chassi', 20).toUpperCase(),
      renavam: U.soDigitos(f.get('renavam')).slice(0, 15), secretaria_id: secDoForm(req, f), combustivel: f.get('combustivel'),
      km_inicial: Math.round(U.num(f.get('km_inicial')) || 0), consumo_ref: U.num(f.get('consumo_ref')), intervalo_oleo: Math.round(U.num(f.get('intervalo_oleo')) || 10000),
    };
    const erro = (m) => telaVeiculos(req, res, id, m, d);
    if (!U.placaValida(d.placa)) return erro('Placa inválida. Use o formato ABC1234 ou ABC1D23.');
    if (!d.modelo) return erro('Informe o modelo.');
    if (!d.secretaria_id || !B.get('SELECT id FROM secretarias WHERE id=? AND excluido_em IS NULL', d.secretaria_id)) return erro('Escolha a secretaria do veículo.');
    if (!P.pode(req.usuario, 'gerir_veiculos', d.secretaria_id)) return W.negar(req, res);
    if (!COMBUSTIVEIS.includes(d.combustivel)) d.combustivel = 'Flex';
    if (d.km_inicial < 0 || d.km_inicial > 3e6) return erro('Km inicial fora do normal.');
    if (d.consumo_ref !== null && (d.consumo_ref <= 0 || d.consumo_ref > 60)) return erro('Consumo de referência fora do normal (km por litro).');
    if (d.intervalo_oleo < 500 || d.intervalo_oleo > 100000) return erro('Intervalo de troca de óleo fora do normal.');
    if (B.get(`SELECT id FROM veiculos WHERE placa=? AND ${C.ATIVO} AND id<>?`, d.placa, id || 0)) return erro('Esta placa já está cadastrada.');
    const foto = String(f.get('foto') || '');
    if (foto) { if (!FOTO_OK.test(foto) || foto.length > 400000) return erro('A foto não pôde ser lida. Use uma imagem JPG ou PNG.'); d.foto = foto; }
    else if (f.get('remover_foto')) d.foto = null;
    if (antigo) B.atualizar('veiculos', id, d, req.usuario);
    else B.inserir('veiculos', d, req.usuario);
    voltar(req, res, '/veiculos', 'ok', antigo ? 'Veículo atualizado.' : 'Veículo cadastrado.');
  }
  rota('POST', '/veiculos', false, (req, res, f) => salvarVeiculo(req, res, f, null));
  rota('POST', '/veiculos/:id', false, (req, res, f, q, p) => salvarVeiculo(req, res, f, Number(p.id)));
  rota('POST', '/veiculos/:id/excluir', false, (req, res, f, q, p) => {
    const v = C.veiculo(p.id);
    if (!v) return voltar(req, res, '/veiculos', 'erro', 'Veículo não encontrado.');
    if (!P.pode(req.usuario, 'gerir_veiculos', v.secretaria_id)) return W.negar(req, res);
    if (C.temLancamentos(v.id)) return voltar(req, res, '/veiculos', 'erro', 'Este veículo tem lançamentos. Ele não pode ser excluído.');
    const motivo = txt(f, 'motivo', 200);
    if (motivo.length < 3) return voltar(req, res, '/veiculos', 'erro', 'Informe o motivo da exclusão.');
    B.excluir('veiculos', v.id, req.usuario, motivo);
    voltar(req, res, '/veiculos', 'ok', `Veículo ${esc(v.placa)} excluído.`);
  });
  rota('GET', '/veiculos/:id/foto', false, (req, res, f, q, p) => {
    const v = B.get(`SELECT foto, secretaria_id FROM veiculos WHERE id=? AND ${C.ATIVO}`, Number(p.id));
    if (!v || !v.foto || !P.pode(req.usuario, 'ver', v.secretaria_id)) return W.enviar(res, 404, '', 'text/plain');
    W.enviar(res, 200, Buffer.from(v.foto.split(',')[1], 'base64'), 'image/jpeg', { 'Cache-Control': 'private, max-age=86400' });
  });

  // ================================================================ USUÁRIOS E PEDIDOS
  const NIVEIS_PARA = (u) => Object.keys(P.NIVEIS).filter((n) => P.ehMaster(u) || n !== 'master').map((n) => [n, P.NOME_NIVEL[n]]);
  function usuariosVisiveis(req) {
    if (P.ehMaster(req.usuario)) {
      const f = W.filtroEscopo(req);
      return B.all(`SELECT * FROM usuarios WHERE ${req.escopo === 'central' ? '1=1' : `(${f.sql} OR nivel='master')`} ORDER BY ativo DESC, nome COLLATE NOCASE`, ...f.p);
    }
    return B.all("SELECT * FROM usuarios WHERE secretaria_id=? AND nivel<>'master' ORDER BY ativo DESC, nome COLLATE NOCASE", req.usuario.secretaria_id);
  }
  function pedidosVisiveis(req) {
    if (P.ehMaster(req.usuario)) return B.all("SELECT * FROM solicitacoes WHERE situacao='pendente' ORDER BY criado_em");
    return B.all("SELECT * FROM solicitacoes WHERE situacao='pendente' AND secretaria_id=? ORDER BY criado_em", req.usuario.secretaria_id);
  }
  function telaUsuarios(req, res, erro, d = {}) {
    const u = req.usuario;
    if (!P.pode(u, 'ver_usuarios')) return W.negar(req, res);
    const pend = pedidosVisiveis(req), us = usuariosVisiveis(req);
    let h = `${W.cabecalho(req, 'Usuários', 'Quem pode usar o programa e o que cada nível pode fazer.')}
${erro ? `<div class="notice bad">${esc(erro)}</div>` : ''}
<div class="levels">
  <div class="level">${W.tagNivel('junior')}<p>Lança viagens, abastecimentos e manutenções da sua secretaria, corrige os próprios lançamentos e baixa os relatórios.</p></div>
  <div class="level">${W.tagNivel('senior')}<p>Tudo do Júnior, mais: cadastra veículos e usuários da secretaria, edita e exclui qualquer lançamento e faz a conferência do posto.</p></div>
  <div class="level">${W.tagNivel('master')}<p>Acesso total em todas as secretarias: cria secretarias, define outros usuários Master e vê o painel central.</p></div>
</div>`;
    if (pend.length) {
      h += `<section class="panel"><h3>Pedidos de acesso (${pend.length})</h3><div class="reqs">${pend.map((s) => `<form class="reqcard" method="post" action="/pedidos/${s.id}/aprovar">${W.campoCsrf(req)}
  <div class="who">${W.avatar(s.nome)}<div><strong>${esc(s.nome)}</strong><div class="tiny muted">usuário <b>${esc(s.login)}</b> · ${esc(s.funcao || 'sem função informada')} · ${esc(W.nomeSec(s.secretaria_id))} · pedido em ${U.fdataHora(s.criado_em)}</div></div></div>
  <div class="row"><div class="field"><label>Nível</label><select name="nivel">${W.opcoes(NIVEIS_PARA(u), 'junior')}</select></div>
  ${P.ehMaster(u) ? `<div class="field"><label>Secretaria</label><select name="secretaria_id"><option value="">Nenhuma (só Master)</option>${W.opcoes(W.secretarias().map((x) => [x.id, x.nome]), s.secretaria_id)}</select></div>` : ''}
  <div class="field"><label>Senha provisória</label><input name="senha" minlength="6" required autocomplete="off" placeholder="mín. 6 caracteres"></div>
  <button class="btn primary">Aprovar</button><button class="btn danger" formaction="/pedidos/${s.id}/recusar" formnovalidate>Recusar</button></div></form>`).join('')}</div></section>`;
    }
    h += `<section class="panel"><h3>Cadastrar usuário</h3>
<form method="post" action="/usuarios" class="grid-form">${W.campoCsrf(req)}
  <div class="field span-2"><label for="nNome">Nome completo</label><input id="nNome" name="nome" value="${esc(d.nome)}" maxlength="80" required></div>
  <div class="field"><label for="nLogin">Usuário (para entrar)</label><input id="nLogin" name="login" value="${esc(d.login)}" autocapitalize="none" placeholder="maria.silva" pattern="[a-z0-9._\\-]{3,30}" required></div>
  <div class="field"><label for="nFunc">Função</label><input id="nFunc" name="funcao" value="${esc(d.funcao)}" maxlength="60" placeholder="Motorista, operador…"></div>
  <div class="field"><label for="nNiv">Nível</label><select id="nNiv" name="nivel">${W.opcoes(NIVEIS_PARA(u), d.nivel || 'junior')}</select></div>
  <div class="field"><label for="fSec">Secretaria</label>${selSecretaria(req, d.secretaria_id || (req.escopo !== 'central' ? req.escopo : ''), 'Nenhuma (só Master)')}</div>
  <div class="field"><label for="nSenha">Senha provisória</label><input id="nSenha" name="senha" minlength="6" required autocomplete="off"></div>
  <div class="field actions"><button class="btn primary">Cadastrar</button></div>
</form><p class="tiny muted">Na primeira entrada o sistema pede para a pessoa criar a própria senha. Passe a senha provisória pessoalmente.</p></section>
<section><div class="tbl"><table><thead><tr><th>Usuário</th><th>Nível</th><th>Secretaria</th><th>Situação</th><th>Último acesso</th><th>Ações</th></tr></thead><tbody>
${us.map((x) => {
    const ed = P.pode(u, 'gerir_usuario', x), eu = x.id === u.id;
    const acoes = ed ? `<form method="post" action="/usuarios/${x.id}" class="inline">${W.campoCsrf(req)}<select name="acao" aria-label="Ação para ${esc(x.nome)}" data-autoenvio><option value="">Escolha…</option>
      ${NIVEIS_PARA(u).filter(([n]) => n !== x.nivel).map(([n, t]) => `<option value="nivel:${n}">tornar ${t}</option>`).join('')}
      ${P.ehMaster(u) ? W.secretarias().filter((s) => s.id !== x.secretaria_id).map((s) => `<option value="sec:${s.id}">mover para ${esc(s.nome)}</option>`).join('') : ''}
      <option value="${x.ativo ? 'desativar' : 'reativar'}">${x.ativo ? 'desativar' : 'reativar'}</option><option value="senha">nova senha provisória…</option></select>
      <input name="senha" class="senha-prov" minlength="6" placeholder="senha provisória" autocomplete="off" hidden><noscript><button class="btn small">Aplicar</button></noscript></form>`
      : `<span class="tiny muted">${eu ? 'você' : x.proprietario ? 'proprietário' : '—'}</span>`;
    return `<tr class="${x.ativo ? '' : 'off'}"><td><div class="who">${W.avatar(x.nome)}<div><strong>${esc(x.nome)}</strong><div class="tiny muted">${esc(x.login)}${x.funcao ? ' · ' + esc(x.funcao) : ''}</div></div></div></td>
<td>${W.tagNivel(x.nivel)}</td><td>${esc(x.nivel === 'master' && !x.secretaria_id ? 'Todas' : W.nomeSec(x.secretaria_id))}</td>
<td>${x.ativo ? (x.trocar_senha ? '<span class="pill warn">aguarda 1º acesso</span>' : '<span class="pill ok">Ativo</span>') : '<span class="pill bad">Desativado</span>'}</td>
<td class="tiny">${U.fdataHora(x.ultimo_acesso) || '—'}</td><td>${acoes}</td></tr>`;
  }).join('')}
</tbody></table></div></section>`;
    W.enviar(res, erro ? 422 : 200, W.pagina(req, '/usuarios', 'Usuários', h));
  }
  rota('GET', '/usuarios', false, (req, res) => telaUsuarios(req, res));

  rota('POST', '/usuarios', false, (req, res, f) => {
    const d = { nome: txt(f, 'nome', 80), login: txt(f, 'login', 30).toLowerCase(), funcao: txt(f, 'funcao', 60), nivel: f.get('nivel'), secretaria_id: secDoForm(req, f) };
    if (d.nivel === 'master' && !f.get('secretaria_id')) d.secretaria_id = null;
    const senha = String(f.get('senha') || '');
    if (!P.pode(req.usuario, 'ver_usuarios')) return W.negar(req, res);
    if (d.nome.length < 3) return telaUsuarios(req, res, 'Informe o nome completo.', d);
    if (!LOGIN_OK.test(d.login)) return telaUsuarios(req, res, 'Usuário inválido: use de 3 a 30 letras minúsculas, números, ponto ou traço.', d);
    if (B.get('SELECT id FROM usuarios WHERE login=?', d.login)) return telaUsuarios(req, res, 'Este usuário já existe.', d);
    if (senha.length < 6) return telaUsuarios(req, res, 'A senha provisória precisa ter pelo menos 6 caracteres.', d);
    if (d.nivel !== 'master' && !d.secretaria_id) return telaUsuarios(req, res, 'Júnior e Sênior precisam estar ligados a uma secretaria.', d);
    if (!P.pode(req.usuario, 'criar_usuario', d)) return W.negar(req, res, 'Você só pode cadastrar Júnior e Sênior da sua secretaria.');
    const { sal, hash } = U.hashSenha(senha);
    B.inserir('usuarios', { ...d, sal, hash, trocar_senha: 1, ativo: 1 }, req.usuario, 'criou usuário');
    voltar(req, res, '/usuarios', 'ok', `Usuário <b>${esc(d.login)}</b> cadastrado como ${P.NOME_NIVEL[d.nivel]}. Passe a senha provisória para a pessoa.`);
  });

  rota('POST', '/usuarios/:id', false, (req, res, f, q, p) => {
    const alvo = B.get('SELECT * FROM usuarios WHERE id=?', Number(p.id));
    if (!alvo || !P.pode(req.usuario, 'gerir_usuario', alvo)) return W.negar(req, res);
    const acao = String(f.get('acao') || '');
    if (acao.startsWith('nivel:')) {
      const nivel = acao.slice(6), novo = { ...alvo, nivel };
      if (!P.pode(req.usuario, 'criar_usuario', novo)) return voltar(req, res, '/usuarios', 'erro', nivel !== 'master' && !alvo.secretaria_id ? 'Ligue o usuário a uma secretaria antes.' : 'Você não pode dar este nível.');
      B.atualizar('usuarios', alvo.id, { nivel }, req.usuario, 'mudou nível');
      B.run('DELETE FROM sessoes WHERE usuario_id=?', alvo.id);
      return voltar(req, res, '/usuarios', 'ok', `${esc(alvo.nome)} agora é ${P.NOME_NIVEL[nivel]}.`);
    }
    if (acao.startsWith('sec:')) {
      if (!P.ehMaster(req.usuario)) return W.negar(req, res);
      const sec = B.get('SELECT id, nome FROM secretarias WHERE id=? AND excluido_em IS NULL', Number(acao.slice(4)));
      if (!sec) return voltar(req, res, '/usuarios', 'erro', 'Secretaria não encontrada.');
      B.atualizar('usuarios', alvo.id, { secretaria_id: sec.id }, req.usuario, 'mudou secretaria');
      B.run('DELETE FROM sessoes WHERE usuario_id=?', alvo.id);
      return voltar(req, res, '/usuarios', 'ok', `${esc(alvo.nome)} movido para ${esc(sec.nome)}.`);
    }
    if (acao === 'desativar' || acao === 'reativar') {
      B.atualizar('usuarios', alvo.id, { ativo: acao === 'reativar' ? 1 : 0 }, req.usuario, acao === 'reativar' ? 'reativou usuário' : 'desativou usuário');
      if (acao === 'desativar') B.run('DELETE FROM sessoes WHERE usuario_id=?', alvo.id);
      return voltar(req, res, '/usuarios', 'ok', `${esc(alvo.nome)} ${acao === 'reativar' ? 'reativado' : 'desativado'}.`);
    }
    if (acao === 'senha') {
      const senha = String(f.get('senha') || '');
      if (senha.length < 6) return voltar(req, res, '/usuarios', 'erro', 'Digite a senha provisória (mínimo 6 caracteres).');
      const { sal, hash } = U.hashSenha(senha);
      B.run('UPDATE usuarios SET sal=?, hash=?, trocar_senha=1, atualizado_por=?, atualizado_em=? WHERE id=?', sal, hash, req.usuario.id, U.agora(), alvo.id);
      B.run('DELETE FROM sessoes WHERE usuario_id=?', alvo.id);
      B.run('DELETE FROM tentativas_login WHERE login=?', alvo.login);
      B.auditar(req.usuario, 'redefiniu senha', 'usuarios', alvo.id);
      return voltar(req, res, '/usuarios', 'ok', `Senha provisória definida para ${esc(alvo.nome)}. Ela será trocada no próximo acesso.`);
    }
    voltar(req, res, '/usuarios', 'erro', 'Escolha uma ação.');
  });

  function pedidoVisivel(req, id) {
    const s = B.get("SELECT * FROM solicitacoes WHERE id=? AND situacao='pendente'", Number(id));
    if (!s) return null;
    if (P.ehMaster(req.usuario) || (P.ehSenior(req.usuario) && Number(s.secretaria_id) === Number(req.usuario.secretaria_id))) return s;
    return null;
  }
  rota('POST', '/pedidos/:id/aprovar', false, (req, res, f, q, p) => {
    const s = pedidoVisivel(req, p.id);
    if (!s) return W.negar(req, res, 'Pedido não encontrado ou de outra secretaria.');
    const d = { nome: s.nome, login: s.login, funcao: s.funcao, nivel: f.get('nivel'), secretaria_id: P.ehMaster(req.usuario) ? Number(f.get('secretaria_id')) || null : req.usuario.secretaria_id };
    const senha = String(f.get('senha') || '');
    if (senha.length < 6) return telaUsuarios(req, res, 'Digite a senha provisória (mínimo 6 caracteres) para aprovar.');
    if (B.get('SELECT id FROM usuarios WHERE login=?', d.login)) return telaUsuarios(req, res, `O usuário "${d.login}" já existe. Recuse o pedido e cadastre a pessoa com outro usuário.`);
    if (!P.pode(req.usuario, 'criar_usuario', d)) return telaUsuarios(req, res, d.nivel !== 'master' && !d.secretaria_id ? 'Escolha a secretaria do usuário.' : 'Você não pode dar este nível.');
    const { sal, hash } = U.hashSenha(senha);
    B.tx(() => {
      B.inserir('usuarios', { ...d, sal, hash, trocar_senha: 1, ativo: 1 }, req.usuario, 'aprovou pedido de acesso');
      B.run("UPDATE solicitacoes SET situacao='aprovada', resolvido_por=?, resolvido_em=? WHERE id=?", req.usuario.id, U.agora(), s.id);
    });
    voltar(req, res, '/usuarios', 'ok', `${esc(s.nome)} aprovado como ${P.NOME_NIVEL[d.nivel]}. Usuário: <b>${esc(d.login)}</b>.`);
  });
  rota('POST', '/pedidos/:id/recusar', false, (req, res, f, q, p) => {
    const s = pedidoVisivel(req, p.id);
    if (!s) return W.negar(req, res, 'Pedido não encontrado ou de outra secretaria.');
    B.run("UPDATE solicitacoes SET situacao='recusada', resolvido_por=?, resolvido_em=? WHERE id=?", req.usuario.id, U.agora(), s.id);
    B.auditar(req.usuario, 'recusou pedido de acesso', 'solicitacoes', s.id, s);
    voltar(req, res, '/usuarios', 'ok', `Pedido de ${esc(s.nome)} recusado.`);
  });

  // ================================================================ SECRETARIAS (Master)
  function telaSecretarias(req, res, editarId, erro) {
    if (!P.pode(req.usuario, 'gerir_secretarias')) return W.negar(req, res);
    const ss = W.secretarias();
    const e = editarId ? ss.find((s) => s.id === editarId) : null;
    const h = `${W.cabecalho(req, 'Secretarias', 'Cada secretaria funciona como um programa próprio. Júnior e Sênior veem só a secretaria deles; o Master escolhe no seletor da barra lateral.')}
${erro ? `<div class="notice bad">${esc(erro)}</div>` : ''}
<section class="panel"><h3>${e ? 'Editar secretaria' : 'Nova secretaria'}</h3><form method="post" action="${e ? '/secretarias/' + e.id : '/secretarias'}" class="row">${W.campoCsrf(req)}
  <div class="field grow-2"><label for="sNome">Nome da secretaria</label><input id="sNome" name="nome" value="${esc(e && e.nome)}" placeholder="Secretaria Municipal de Saúde" maxlength="100" required></div>
  <div class="field grow-1"><label for="sResp">Responsável pela frota</label><input id="sResp" name="responsavel" value="${esc(e && e.responsavel)}" maxlength="80"></div>
  <button class="btn primary">${e ? 'Salvar' : 'Adicionar'}</button>${e ? '<a class="btn" href="/secretarias">Cancelar</a>' : ''}</form></section>
<section><div class="tbl"><table><thead><tr><th>Secretaria</th><th>Responsável</th><th class="n">Veículos</th><th class="n">Usuários</th><th></th></tr></thead><tbody>
${ss.map((s) => `<tr><td>${esc(s.nome)}</td><td>${esc(s.responsavel || '—')}</td><td class="n">${B.get(`SELECT COUNT(*) n FROM veiculos WHERE secretaria_id=? AND ${C.ATIVO}`, s.id).n}</td><td class="n">${B.get('SELECT COUNT(*) n FROM usuarios WHERE secretaria_id=? AND ativo=1', s.id).n}</td>
<td class="acts"><form method="post" action="/escopo" class="inline">${W.campoCsrf(req)}<input type="hidden" name="escopo" value="${s.id}"><input type="hidden" name="ir" value="painel"><button class="btn small">Abrir programa</button></form><a class="btn small" href="/secretarias?editar=${s.id}">Editar</a>${W.botaoExcluir(req, `/secretarias/${s.id}/excluir`)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nenhuma secretaria criada.</td></tr>'}
</tbody></table></div></section>`;
    W.enviar(res, erro ? 422 : 200, W.pagina(req, '/secretarias', 'Secretarias', h));
  }
  rota('GET', '/secretarias', false, (req, res, f, q) => telaSecretarias(req, res, Number(q.get('editar')) || null));
  function salvarSecretaria(req, res, f, id) {
    if (!P.pode(req.usuario, 'gerir_secretarias')) return W.negar(req, res);
    const d = { nome: txt(f, 'nome', 100), responsavel: txt(f, 'responsavel', 80) };
    if (d.nome.length < 3) return telaSecretarias(req, res, id, 'Informe o nome da secretaria.');
    if (B.get(`SELECT id FROM secretarias WHERE nome=? COLLATE NOCASE AND ${C.ATIVO} AND id<>?`, d.nome, id || 0)) return telaSecretarias(req, res, id, 'Já existe uma secretaria com este nome.');
    if (id) B.atualizar('secretarias', id, d, req.usuario); else B.inserir('secretarias', d, req.usuario);
    voltar(req, res, '/secretarias', 'ok', id ? 'Secretaria atualizada.' : 'Secretaria criada.');
  }
  rota('POST', '/secretarias', false, (req, res, f) => salvarSecretaria(req, res, f, null));
  rota('POST', '/secretarias/:id', false, (req, res, f, q, p) => salvarSecretaria(req, res, f, Number(p.id)));
  rota('POST', '/secretarias/:id/excluir', false, (req, res, f, q, p) => {
    if (!P.pode(req.usuario, 'gerir_secretarias')) return W.negar(req, res);
    const id = Number(p.id);
    if (B.get(`SELECT 1 FROM veiculos WHERE secretaria_id=? AND ${C.ATIVO}`, id)) return voltar(req, res, '/secretarias', 'erro', 'Mova ou exclua os veículos desta secretaria antes.');
    if (B.get('SELECT 1 FROM usuarios WHERE secretaria_id=? AND ativo=1', id)) return voltar(req, res, '/secretarias', 'erro', 'Mova ou desative os usuários desta secretaria antes.');
    const motivo = txt(f, 'motivo', 200);
    if (motivo.length < 3) return voltar(req, res, '/secretarias', 'erro', 'Informe o motivo da exclusão.');
    B.excluir('secretarias', id, req.usuario, motivo);
    voltar(req, res, '/secretarias', 'ok', 'Secretaria excluída.');
  });
};
