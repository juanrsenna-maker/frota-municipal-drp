'use strict';
// Cópias de segurança e auditoria (só Master), com banco DE EXEMPLO temporário.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.FROTA_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'frota-adm-'));
const { servidor } = require('../app/servidor');
const B = require('../app/banco');
const U = require('../app/util');

let base;
test.before(() => new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${servidor.address().port}`; ok(); })));
test.after(() => { servidor.close(); B.db.close(); fs.rmSync(process.env.FROTA_DADOS, { recursive: true, force: true }); });

async function entrar(login) {
  let cookie = '', csrf = '';
  const req = async (metodo, url, dados) => {
    const r = await fetch(base + url, { method: metodo, redirect: 'manual', headers: { cookie, ...(dados ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: dados ? new URLSearchParams({ _csrf: csrf, ...dados }).toString() : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const b = Buffer.from(await r.arrayBuffer()); const corpo = b.toString('latin1'); const m = corpo.match(/name="_csrf" value="([^"]+)"/); if (m) csrf = m[1];
    return { status: r.status, corpo, b, tipo: r.headers.get('content-type') };
  };
  await req('POST', '/login', { login, senha: 'exemplo123' }); await req('GET', '/');
  return req;
}

const { sal, hash } = U.hashSenha('exemplo123');
B.run("UPDATE usuarios SET sal=?, hash=?, trocar_senha=0 WHERE login='admin'", sal, hash);
const admin = B.get("SELECT * FROM usuarios WHERE login='admin'");
const EDU = B.get('SELECT id FROM secretarias LIMIT 1').id;
B.inserir('usuarios', { login: 'sen.edu', nome: 'Sênior Exemplo', nivel: 'senior', secretaria_id: EDU, sal, hash, trocar_senha: 0, ativo: 1 }, admin);
const V = B.inserir('veiculos', { placa: 'EXE1A11', modelo: 'Carro EXEMPLO', secretaria_id: EDU, km_inicial: 1000, exemplo: 1 }, admin);
B.atualizar('veiculos', V, { modelo: 'Carro EXEMPLO alterado' }, admin);

test('Sênior não vê cópias de segurança nem auditoria', async () => {
  const sen = await entrar('sen.edu');
  assert.equal((await sen('GET', '/backup')).status, 403);
  assert.equal((await sen('POST', '/backup', {})).status, 403);
  assert.equal((await sen('GET', '/auditoria')).status, 403);
});

test('Master faz cópia agora e baixa um banco SQLite válido', async () => {
  const m = await entrar('admin');
  await m('GET', '/backup');
  assert.equal((await m('POST', '/backup', {})).status, 303);
  const lista = B.listarBackups();
  assert.ok(lista.some((b) => /_manual\.db$/.test(b.nome)));
  const d = await m('GET', '/backup/' + encodeURIComponent(lista[0].nome));
  assert.equal(d.b.subarray(0, 15).toString(), 'SQLite format 3');
  assert.equal((await m('GET', '/backup/' + encodeURIComponent('..\\frota.db'))).status, 303, 'nome fora da lista é recusado');
});

test('auditoria mostra o que mudou (antes → depois)', async () => {
  const m = await entrar('admin');
  const r = await m('GET', '/auditoria?mud=1');
  const html = Buffer.from(r.b).toString('utf8');
  assert.match(html, /modelo: Carro EXEMPLO → Carro EXEMPLO alterado/);
});
