'use strict';
// Entrar, sair, trocar senha, pedir acesso e escolher a secretaria (Master)
const U = require('../util');
const B = require('../banco');
const W = require('../web');
const P = require('../permissoes');
const { esc } = U;

const HORAS_SESSAO = 12;
const utc = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
const MAX_FALHAS = 5, MIN_BLOQUEIO = 5;
const LOGIN_OK = /^[a-z0-9._-]{3,30}$/;

function telaLogin(erro, aviso) {
  return W.telaSolta('Entrar', `<span class="eyebrow">Acesso ao sistema</span><h1>Entrar</h1>
${erro ? `<div class="notice bad">${esc(erro)}</div>` : ''}${aviso ? `<div class="notice ok">${aviso}</div>` : ''}
<form method="post" action="/login" class="grid-form one">
  <div class="field"><label for="login">Usuário</label><input id="login" name="login" autocomplete="username" autocapitalize="none" autofocus required></div>
  <div class="field"><label for="senha">Senha</label><input id="senha" name="senha" type="password" autocomplete="current-password" required></div>
  <button class="btn primary big">Entrar</button>
</form>
<p class="tiny muted">Ainda não tem usuário? <a href="/solicitar">Solicitar acesso</a></p>`);
}

module.exports = (rota) => {
  rota('GET', '/login', true, (req, res, f, q) => {
    if (req.usuario) return W.redirecionar(res, '/');
    W.enviar(res, 200, telaLogin(null, q.get('pedido') ? 'Pedido enviado. Quando for aprovado, você recebe o usuário e a senha provisória do responsável da sua secretaria.' : ''));
  });

  rota('POST', '/login', true, (req, res, f) => {
    const login = String(f.get('login') || '').trim().toLowerCase();
    const t = B.get('SELECT * FROM tentativas_login WHERE login=?', login);
    if (t && t.bloqueado_ate && t.bloqueado_ate > utc(Date.now())) {
      return W.enviar(res, 200, telaLogin(`Muitas tentativas erradas. Aguarde ${MIN_BLOQUEIO} minutos e tente de novo.`));
    }
    const u = B.get('SELECT * FROM usuarios WHERE login=? AND ativo=1', login);
    if (!u || !U.confereSenha(f.get('senha') || '', u.sal, u.hash)) {
      const falhas = (t ? t.falhas : 0) + 1;
      B.run('INSERT INTO tentativas_login (login,falhas,bloqueado_ate) VALUES (?,?,?) ON CONFLICT(login) DO UPDATE SET falhas=excluded.falhas, bloqueado_ate=excluded.bloqueado_ate',
        login, falhas >= MAX_FALHAS ? 0 : falhas, falhas >= MAX_FALHAS ? utc(Date.now() + MIN_BLOQUEIO * 60e3) : null);
      B.auditar({ login: login || '?' }, 'login falhou', 'usuarios', u ? u.id : null);
      return W.enviar(res, 200, telaLogin('Usuário ou senha incorretos.'));
    }
    B.run('DELETE FROM tentativas_login WHERE login=?', login);
    const tok = U.token();
    B.run('INSERT INTO sessoes (token, usuario_id, csrf, expira, escopo) VALUES (?,?,?,?,?)', tok, u.id, U.token(), utc(Date.now() + HORAS_SESSAO * 3600e3), 'central');
    B.run('UPDATE usuarios SET ultimo_acesso=? WHERE id=?', U.agora(), u.id);
    B.auditar(u, 'entrou', 'usuarios', u.id);
    W.redirecionar(res, u.trocar_senha ? '/senha' : '/', { 'Set-Cookie': `sid=${tok}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${HORAS_SESSAO * 3600}` });
  });

  rota('GET', '/sair', false, (req, res) => {
    B.run('DELETE FROM sessoes WHERE token=?', req.sessao.token);
    W.redirecionar(res, '/login', { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  });

  // ---------------------------------------------------------------- troca de senha
  function telaSenha(req, erro) {
    const obrig = !!req.usuario.trocar_senha;
    return W.telaSolta('Trocar senha', `<span class="eyebrow">${esc(req.usuario.nome)}</span><h1>${obrig ? 'Crie sua senha' : 'Trocar senha'}</h1>
${obrig ? '<p class="muted">Este é o seu primeiro acesso (ou a senha foi redefinida). Escolha uma senha só sua.</p>' : ''}
${erro ? `<div class="notice bad">${esc(erro)}</div>` : ''}
<form method="post" action="/senha" class="grid-form one">${W.campoCsrf(req)}
  <div class="field"><label for="atual">Senha atual${obrig ? ' (a provisória)' : ''}</label><input id="atual" name="atual" type="password" autocomplete="current-password" required></div>
  <div class="field"><label for="nova">Nova senha</label><input id="nova" name="nova" type="password" autocomplete="new-password" minlength="6" required></div>
  <div class="field"><label for="conf">Repita a nova senha</label><input id="conf" name="conf" type="password" autocomplete="new-password" minlength="6" required></div>
  <button class="btn primary big">Salvar senha</button>
</form><p class="tiny muted">Mínimo de 6 caracteres. ${obrig ? '<a href="/sair">Sair</a>' : '<a href="/">Voltar ao painel</a>'}</p>`);
  }
  rota('GET', '/senha', false, (req, res) => W.enviar(res, 200, telaSenha(req)));
  rota('POST', '/senha', false, (req, res, f) => {
    const u = req.usuario, nova = String(f.get('nova') || '');
    if (!U.confereSenha(f.get('atual') || '', u.sal, u.hash)) return W.enviar(res, 200, telaSenha(req, 'A senha atual não confere.'));
    if (nova.length < 6) return W.enviar(res, 200, telaSenha(req, 'A nova senha precisa ter pelo menos 6 caracteres.'));
    if (nova !== f.get('conf')) return W.enviar(res, 200, telaSenha(req, 'As duas senhas novas não são iguais.'));
    if (nova === f.get('atual') || nova.toLowerCase() === u.login || nova === 'admin') return W.enviar(res, 200, telaSenha(req, 'Escolha uma senha diferente da atual e do nome de usuário.'));
    const { sal, hash } = U.hashSenha(nova);
    B.run('UPDATE usuarios SET sal=?, hash=?, trocar_senha=0 WHERE id=?', sal, hash, u.id);
    B.run('DELETE FROM sessoes WHERE usuario_id=? AND token<>?', u.id, req.sessao.token); // derruba outras sessões abertas
    B.auditar(u, 'trocou a senha', 'usuarios', u.id);
    W.flash(req, 'ok', 'Senha alterada.');
    W.redirecionar(res, '/');
  });

  // ---------------------------------------------------------------- pedido de acesso (sem login)
  function telaPedido(erro, d = {}) {
    return W.telaSolta('Solicitar acesso', `<span class="eyebrow">Primeiro acesso</span><h1>Solicitar acesso</h1>
<p class="muted">Preencha seus dados. O responsável (Sênior) da sua secretaria aprova, define o seu nível e passa a senha provisória.</p>
${erro ? `<div class="notice bad">${esc(erro)}</div>` : ''}
<form method="post" action="/solicitar" class="grid-form one">
  <div class="field"><label for="nome">Nome completo</label><input id="nome" name="nome" value="${esc(d.nome)}" maxlength="80" required></div>
  <div class="field"><label for="login">Usuário desejado</label><input id="login" name="login" value="${esc(d.login)}" autocapitalize="none" placeholder="ex.: maria.silva" pattern="[a-z0-9._\\-]{3,30}" required><span class="tiny muted">Letras minúsculas, números, ponto ou traço. Sem espaço e sem acento.</span></div>
  <div class="field"><label for="sec">Secretaria</label><select id="sec" name="secretaria_id" required><option value="">Escolha…</option>${W.opcoes(W.secretarias().map((s) => [s.id, s.nome]), d.secretaria_id)}</select></div>
  <div class="field"><label for="funcao">Função</label><input id="funcao" name="funcao" value="${esc(d.funcao)}" maxlength="60" placeholder="Motorista, operador do sistema…"></div>
  <button class="btn primary big">Enviar pedido</button>
</form><p class="tiny muted"><a href="/login">Voltar para Entrar</a></p>`);
  }
  rota('GET', '/solicitar', true, (req, res) => W.enviar(res, 200, telaPedido()));
  rota('POST', '/solicitar', true, (req, res, f) => {
    const d = { nome: String(f.get('nome') || '').trim(), login: String(f.get('login') || '').trim().toLowerCase(), secretaria_id: Number(f.get('secretaria_id')) || null, funcao: String(f.get('funcao') || '').trim() };
    if (d.nome.length < 3) return W.enviar(res, 200, telaPedido('Informe o nome completo.', d));
    if (!LOGIN_OK.test(d.login)) return W.enviar(res, 200, telaPedido('Usuário inválido: use de 3 a 30 letras minúsculas, números, ponto ou traço.', d));
    if (!d.secretaria_id || !B.get('SELECT id FROM secretarias WHERE id=? AND excluido_em IS NULL', d.secretaria_id)) return W.enviar(res, 200, telaPedido('Escolha a secretaria.', d));
    if (B.get('SELECT id FROM usuarios WHERE login=?', d.login)) return W.enviar(res, 200, telaPedido('Este usuário já existe. Escolha outro.', d));
    if (B.get("SELECT id FROM solicitacoes WHERE login=? AND situacao='pendente'", d.login)) return W.enviar(res, 200, telaPedido('Já existe um pedido pendente com este usuário.', d));
    if (B.get("SELECT COUNT(*) n FROM solicitacoes WHERE situacao='pendente'").n >= 50) return W.enviar(res, 200, telaPedido('Há muitos pedidos aguardando. Fale com o responsável da sua secretaria.', d));
    const r = B.run('INSERT INTO solicitacoes (nome,login,secretaria_id,funcao,criado_em) VALUES (?,?,?,?,?)', d.nome, d.login, d.secretaria_id, d.funcao, U.agora());
    B.auditar({ login: d.login }, 'pediu acesso', 'solicitacoes', Number(r.lastInsertRowid));
    W.redirecionar(res, '/login?pedido=1');
  });

  // ---------------------------------------------------------------- escolha da secretaria (só Master)
  rota('POST', '/escopo', false, (req, res, f) => {
    if (!P.ehMaster(req.usuario)) return W.negar(req, res);
    const e = f.get('escopo');
    const ok = e === 'central' || B.get('SELECT id FROM secretarias WHERE id=? AND excluido_em IS NULL', Number(e));
    B.run('UPDATE sessoes SET escopo=? WHERE token=?', ok ? String(e) : 'central', req.sessao.token);
    if (f.get('ir') === 'painel') return W.redirecionar(res, '/');
    W.redirecionar(res, req.headers.referer && /^https?:\/\/[^/]+\/[^?#]*/.test(req.headers.referer) ? new URL(req.headers.referer).pathname : '/');
  });
};
module.exports.LOGIN_OK = LOGIN_OK;
