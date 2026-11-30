'use strict';
// Teste de ponta a ponta: sobe o servidor com um banco DE EXEMPLO numa pasta temporária
// e confere, pela rede, que cada nível só consegue o que a tabela de permissões deixa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.FROTA_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'frota-teste-'));
const { servidor } = require('../app/servidor');
const B = require('../app/banco');

let base;
test.before(() => new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${servidor.address().port}`; ok(); })));
test.after(() => { servidor.close(); B.db.close(); fs.rmSync(process.env.FROTA_DADOS, { recursive: true, force: true }); });

// navegador simples: guarda o cookie e o código de proteção (_csrf) da última página
class Cliente {
  constructor() { this.cookie = ''; this.csrf = ''; }
  async req(metodo, url, dados) {
    const r = await fetch(base + url, {
      method: metodo, redirect: 'manual',
      headers: { cookie: this.cookie, ...(dados ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      body: dados ? new URLSearchParams({ _csrf: this.csrf, ...dados }).toString() : undefined,
    });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const corpo = await r.text();
    const m = corpo.match(/name="_csrf" value="([^"]+)"/); if (m) this.csrf = m[1];
    return { status: r.status, local: r.headers.get('location'), corpo };
  }
  get(u) { return this.req('GET', u); }
  post(u, d) { return this.req('POST', u, d); }
  async entrar(login, senha, nova) {
    const r = await this.post('/login', { login, senha });
    if (r.local === '/senha' && nova) { await this.get('/senha'); await this.post('/senha', { atual: senha, nova, conf: nova }); }
    await this.get('/');
    return r;
  }
}
const idPor = (sql, ...p) => (B.get(sql, ...p) || {}).id;

test('fluxo completo de permissões no servidor', async (t) => {
  const master = new Cliente();
  await t.test('primeiro acesso do admin obriga a trocar a senha', async () => {
    const r = await master.post('/login', { login: 'admin', senha: 'admin' });
    assert.equal(r.local, '/senha');
    assert.equal((await master.get('/veiculos')).local, '/senha', 'nada abre antes de trocar a senha');
    await master.get('/senha');
    assert.equal((await master.post('/senha', { atual: 'admin', nova: 'senha-master', conf: 'senha-master' })).local, '/');
  });

  const EDU = idPor("SELECT id FROM secretarias WHERE nome LIKE 'Secretaria Municipal de Educa%'");
  await master.get('/secretarias');
  await master.post('/secretarias', { nome: 'Secretaria de Saúde (EXEMPLO)', responsavel: '' });
  const SAU = idPor("SELECT id FROM secretarias WHERE nome LIKE '%Saúde (EXEMPLO)'");
  assert.ok(EDU && SAU);

  await master.get('/usuarios');
  for (const [login, nivel, sec] of [['sen.edu', 'senior', EDU], ['jun.edu', 'junior', EDU], ['sen.sau', 'senior', SAU]]) {
    const r = await master.post('/usuarios', { nome: 'Exemplo ' + login, login, nivel, secretaria_id: String(sec), senha: 'provisoria1' });
    assert.equal(r.status, 303, 'Master cadastra ' + login);
  }

  const senEdu = new Cliente(), junEdu = new Cliente(), senSau = new Cliente();
  await senEdu.entrar('sen.edu', 'provisoria1', 'senha-sen-edu');
  await junEdu.entrar('jun.edu', 'provisoria1', 'senha-jun-edu');
  await senSau.entrar('sen.sau', 'provisoria1', 'senha-sen-sau');

  await t.test('Sênior cadastra veículo só na própria secretaria (mesmo se tentar outra)', async () => {
    await senEdu.get('/veiculos');
    const r = await senEdu.post('/veiculos', { placa: 'ABC1D23', modelo: 'Carro de EXEMPLO', secretaria_id: String(SAU), combustivel: 'Flex', km_inicial: '1.000', intervalo_oleo: '10.000' });
    assert.equal(r.status, 303);
    assert.equal(B.get("SELECT secretaria_id s FROM veiculos WHERE placa='ABC1D23'").s, EDU);
    const dup = await senEdu.post('/veiculos', { placa: 'abc-1d23', modelo: 'Outro', combustivel: 'Flex' });
    assert.equal(dup.status, 422, 'placa repetida é recusada');
    assert.equal((await senEdu.post('/veiculos', { placa: 'XX12', modelo: 'X' })).status, 422, 'placa inválida é recusada');
  });
  const VEIC = idPor("SELECT id FROM veiculos WHERE placa='ABC1D23'");

  await t.test('Sênior de outra secretaria não vê nem mexe no veículo', async () => {
    const lista = await senSau.get('/veiculos');
    assert.ok(!lista.corpo.includes('ABC1D23'));
    assert.equal((await senSau.post(`/veiculos/${VEIC}`, { placa: 'ABC1D23', modelo: 'Hackeado', combustivel: 'Flex' })).status, 403);
    assert.equal((await senSau.post(`/veiculos/${VEIC}/excluir`, { motivo: 'teste indevido' })).status, 403);
    assert.equal(B.get('SELECT modelo FROM veiculos WHERE id=?', VEIC).modelo, 'Carro de EXEMPLO');
  });

  await t.test('Júnior não acessa veículos, usuários nem secretarias', async () => {
    for (const u of ['/veiculos', '/usuarios', '/secretarias']) assert.equal((await junEdu.get(u)).status, 403, u);
    await junEdu.get('/');
    assert.equal((await junEdu.post('/veiculos', { placa: 'JUN1234', modelo: 'X', combustivel: 'Flex' })).status, 403);
    assert.equal((await junEdu.post('/usuarios', { nome: 'Fulano', login: 'fulano', nivel: 'junior', senha: '123456' })).status, 403);
    assert.ok(!B.get("SELECT 1 FROM veiculos WHERE placa='JUN1234'"));
    assert.ok(!(await junEdu.get('/')).corpo.includes('href="/veiculos"'), 'menu do Júnior não mostra Veículos');
  });

  await t.test('Sênior não cria Master nem mexe em usuário de outra secretaria ou em si mesmo', async () => {
    await senEdu.get('/usuarios');
    assert.equal((await senEdu.post('/usuarios', { nome: 'Quer ser Master', login: 'quer.master', nivel: 'master', senha: '123456' })).status, 403);
    const senSauId = idPor("SELECT id FROM usuarios WHERE login='sen.sau'"), senEduId = idPor("SELECT id FROM usuarios WHERE login='sen.edu'");
    assert.equal((await senEdu.post(`/usuarios/${senSauId}`, { acao: 'desativar' })).status, 403);
    assert.equal((await senEdu.post(`/usuarios/${senEduId}`, { acao: 'nivel:master' })).status, 403);
    assert.equal(B.get('SELECT ativo FROM usuarios WHERE id=?', senSauId).ativo, 1);
    const adminId = idPor("SELECT id FROM usuarios WHERE login='admin'");
    await master.get('/usuarios');
    assert.equal((await master.post(`/usuarios/${adminId}`, { acao: 'desativar' })).status, 403, 'proprietário não pode ser desativado');
  });

  await t.test('formulário sem o código de proteção é recusado', async () => {
    const intruso = new Cliente(); intruso.cookie = senEdu.cookie; intruso.csrf = 'falso';
    assert.equal((await intruso.post('/veiculos', { placa: 'CSR1234', modelo: 'X', combustivel: 'Flex' })).status, 403);
  });

  await t.test('pedido de acesso: só o Sênior da secretaria pedida aprova', async () => {
    const anon = new Cliente();
    assert.equal((await anon.post('/solicitar', { nome: 'Motorista Exemplo', login: 'motorista.ex', secretaria_id: String(EDU), funcao: 'Motorista' })).local, '/login?pedido=1');
    const pid = idPor("SELECT id FROM solicitacoes WHERE login='motorista.ex'");
    await senSau.get('/usuarios');
    assert.equal((await senSau.post(`/pedidos/${pid}/aprovar`, { nivel: 'junior', senha: '123456' })).status, 403);
    await senEdu.get('/usuarios');
    assert.equal((await senEdu.post(`/pedidos/${pid}/aprovar`, { nivel: 'junior', senha: '123456' })).status, 303);
    const novo = B.get("SELECT * FROM usuarios WHERE login='motorista.ex'");
    assert.equal(novo.nivel, 'junior'); assert.equal(novo.secretaria_id, EDU); assert.equal(novo.trocar_senha, 1);
  });

  await t.test('exclusão de veículo pede motivo, não apaga e fica na auditoria', async () => {
    await senEdu.get('/veiculos');
    assert.equal((await senEdu.post(`/veiculos/${VEIC}/excluir`, { motivo: '' })).status, 303);
    assert.equal(B.get('SELECT excluido_em FROM veiculos WHERE id=?', VEIC).excluido_em, null, 'sem motivo não exclui');
    await senEdu.get('/veiculos');
    await senEdu.post(`/veiculos/${VEIC}/excluir`, { motivo: 'cadastro de exemplo' });
    const v = B.get('SELECT * FROM veiculos WHERE id=?', VEIC);
    assert.ok(v.excluido_em, 'continua no banco, marcado como excluído');
    assert.equal(v.motivo_exclusao, 'cadastro de exemplo');
    assert.ok(B.get("SELECT 1 FROM auditoria WHERE tabela='veiculos' AND registro_id=? AND acao='excluiu'", VEIC));
  });

  await t.test('usuário desativado perde o acesso na hora', async () => {
    const junId = idPor("SELECT id FROM usuarios WHERE login='jun.edu'");
    await senEdu.get('/usuarios');
    await senEdu.post(`/usuarios/${junId}`, { acao: 'desativar' });
    assert.equal((await junEdu.get('/')).local, '/login');
  });

  await t.test('5 senhas erradas bloqueiam o login por alguns minutos', async () => {
    const c = new Cliente();
    for (let i = 0; i < 5; i++) await c.post('/login', { login: 'sen.sau', senha: 'errada' });
    const r = await c.post('/login', { login: 'sen.sau', senha: 'senha-sen-sau' });
    assert.ok(r.corpo.includes('Muitas tentativas'));
  });
});
