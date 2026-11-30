'use strict';
// Condutores, autorizações, Termo em duas vias e aviso na viagem — nomes e CNHs INVENTADOS.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.FROTA_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'frota-cond-'));
const { servidor } = require('../app/servidor');
const B = require('../app/banco');
const U = require('../app/util');
const K = require('../app/condutores');

let base;
test.before(() => new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${servidor.address().port}`; ok(); })));
test.after(() => { servidor.close(); B.db.close(); fs.rmSync(process.env.FROTA_DADOS, { recursive: true, force: true }); });

async function entrar(login) {
  let cookie = '', csrf = '';
  const req = async (metodo, url, dados) => {
    const r = await fetch(base + url, { method: metodo, redirect: 'manual', headers: { cookie, ...(dados ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: dados ? (dados instanceof URLSearchParams ? (dados.set('_csrf', csrf), dados) : new URLSearchParams({ _csrf: csrf, ...dados })).toString() : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const corpo = await r.text(); const m = corpo.match(/name="_csrf" value="([^"]+)"/); if (m) csrf = m[1];
    return { status: r.status, local: r.headers.get('location'), corpo };
  };
  await req('POST', '/login', { login, senha: 'exemplo123' }); await req('GET', '/');
  return req;
}

const { sal, hash } = U.hashSenha('exemplo123');
const admin = B.get("SELECT * FROM usuarios WHERE login='admin'");
const EDU = B.get('SELECT id FROM secretarias LIMIT 1').id;
const SAU = B.inserir('secretarias', { nome: 'Secretaria de Saúde (EXEMPLO)', exemplo: 1 }, admin);
for (const [login, nivel, sec] of [['sen.edu', 'senior', EDU], ['jun.edu', 'junior', EDU], ['sen.sau', 'senior', SAU]]) B.inserir('usuarios', { login, nome: 'Exemplo ' + login, nivel, secretaria_id: sec, sal, hash, trocar_senha: 0, ativo: 1 }, admin);
const V1 = B.inserir('veiculos', { placa: 'EXE1A11', modelo: 'Carro EXEMPLO', secretaria_id: EDU, km_inicial: 1000, exemplo: 1 }, admin);
const V2 = B.inserir('veiculos', { placa: 'EXE2B22', modelo: 'Van EXEMPLO', secretaria_id: EDU, km_inicial: 5000, exemplo: 1 }, admin);
const VS = B.inserir('veiculos', { placa: 'SAU3C33', modelo: 'Ambulância EXEMPLO', secretaria_id: SAU, km_inicial: 100, exemplo: 1 }, admin);

test('cadastro de condutores, autorização e termo em duas vias', async (t) => {
  const sen = await entrar('sen.edu');

  await t.test('Júnior não acessa condutores', async () => {
    const jun = await entrar('jun.edu');
    assert.equal((await jun('GET', '/condutores')).status, 403);
  });

  await t.test('cadastra condutor (CNH única, só números)', async () => {
    await sen('GET', '/condutores');
    assert.equal((await sen('POST', '/condutores', { nome: 'Motorista Exemplo Silva', cnh_numero: '000.111.222-33', cnh_categoria: 'D', cnh_validade: '2030-05-10' })).status, 303);
    const c = B.get("SELECT * FROM condutores WHERE nome='Motorista Exemplo Silva'");
    assert.equal(c.cnh_numero, '00011122233'); assert.equal(c.secretaria_id, EDU);
    await sen('GET', '/condutores');
    assert.equal((await sen('POST', '/condutores', { nome: 'Outro Exemplo', cnh_numero: '00011122233', cnh_categoria: 'B', cnh_validade: '2030-01-01' })).status, 422, 'CNH repetida');
  });
  const C1 = B.get("SELECT id FROM condutores WHERE nome='Motorista Exemplo Silva'").id;

  await t.test('sem "quem assina" preenchido, não emite', async () => {
    await sen('GET', '/condutores');
    const r = await sen('POST', '/autorizacoes', new URLSearchParams([['condutor_id', C1], ['data_inicio', '2026-09-01'], ['data_fim', '2026-12-31'], ['data_emissao', '2026-09-01'], ['veiculo', V1]]));
    assert.equal(r.status, 422); assert.match(r.corpo, /Preencha antes/);
  });

  await t.test('emite autorização para dois veículos e imprime o termo em duas vias', async () => {
    await sen('GET', '/condutores');
    await sen('POST', '/condutores/termo-dados', { secretario_nome: 'Secretária Exemplo de Tal', secretario_cargo: 'Secretária Municipal de Educação', rodape: 'Rua Exemplo, 1' });
    await sen('GET', '/condutores');
    const r = await sen('POST', '/autorizacoes', new URLSearchParams([['condutor_id', C1], ['data_inicio', '2026-09-01'], ['data_fim', '2026-12-31'], ['data_emissao', '2026-09-01'], ['veiculo', V1], ['veiculo', V2]]));
    assert.equal(r.status, 303);
    const a = B.get('SELECT * FROM autorizacoes');
    assert.equal(a.autorizante_nome, 'Secretária Exemplo de Tal');
    const termo = await sen('GET', `/autorizacoes/${a.id}/termo`);
    for (const txt of ['TERMO DE AUTORIZAÇÃO PARA AUTOCONDUÇÃO DE VEÍCULO OFICIAL', 'Motorista Exemplo Silva', '00011122233', 'EXE-1A11; EXE-2B22;', 'do dia <b>01/09/2026</b> ao dia <b>31/12/2026</b>',
      'IN SCI nº. 04/2013', 'Decreto nº. 2602 de 19/12/2013', 'Dores do Rio Preto/ES, 1 de setembro de 2026.', '1ª via · arquivo da secretaria', '2ª via · condutor', 'timbre-seme.png', 'Rua Exemplo, 1']) {
      assert.ok(termo.corpo.includes(txt), 'falta no termo: ' + txt);
    }
  });

  await t.test('Sênior de outra secretaria não vê, não emite e não imprime', async () => {
    const sau = await entrar('sen.sau');
    const id = B.get('SELECT id FROM autorizacoes').id;
    assert.ok(!(await sau('GET', '/condutores')).corpo.includes('Motorista Exemplo Silva'));
    assert.equal((await sau('GET', `/autorizacoes/${id}/termo`)).status, 403);
    assert.equal((await sau('POST', '/autorizacoes', new URLSearchParams([['condutor_id', C1], ['data_inicio', '2026-09-01'], ['data_fim', '2026-12-31'], ['data_emissao', '2026-09-01'], ['veiculo', VS]]))).status, 403);
  });

  await t.test('viagem com condutor sem autorização grava, mas avisa', async () => {
    await sen('GET', '/viagens');
    const ok = await sen('POST', '/viagens?mes=2026-09', { veiculo_id: String(V1), data: '2026-09-10', destino: 'EXEMPLO', km_saida: '1.000', km_chegada: '1.020', condutor: 'motorista exemplo silva' });
    assert.equal(ok.status, 303);
    assert.equal(K.avisoViagem({ id: V1, secretaria_id: EDU, placa: 'EXE1A11' }, 'MOTORISTA EXEMPLO SILVA', '2026-09-10'), null, 'autorizado: sem aviso');
    assert.match(K.avisoViagem({ id: V1, secretaria_id: EDU, placa: 'EXE1A11' }, 'FULANO SEM CADASTRO', '2026-09-10'), /não está no cadastro/);
    assert.match(K.avisoViagem({ id: V1, secretaria_id: EDU, placa: 'EXE1A11' }, 'Motorista Exemplo Silva', '2027-01-05'), /não tinha autorização vigente/);
    await sen('GET', '/viagens');
    await sen('POST', '/viagens?mes=2026-09', { veiculo_id: String(V1), data: '2026-09-11', destino: 'EXEMPLO 2', km_saida: '1.020', km_chegada: '1.030', condutor: 'Fulano Sem Cadastro' });
    assert.ok(B.get("SELECT 1 FROM viagens WHERE destino='EXEMPLO 2'"), 'grava mesmo sem autorização');
  });

  await t.test('revogar pede motivo e a autorização deixa de valer', async () => {
    const id = B.get('SELECT id FROM autorizacoes').id;
    await sen('GET', '/condutores');
    await sen('POST', `/autorizacoes/${id}/revogar`, { motivo: 'servidor mudou de setor' });
    assert.ok(B.get('SELECT revogada_em FROM autorizacoes WHERE id=?', id).revogada_em);
    assert.equal(K.autorizado(C1, V1, '2026-09-10'), false);
  });

  await t.test('autorização sem vincular veículos vale para todos da secretaria', async () => {
    await sen('GET', '/condutores');
    const r = await sen('POST', '/autorizacoes', new URLSearchParams([['condutor_id', C1], ['data_inicio', '2027-01-01'], ['data_fim', '2027-06-30'], ['data_emissao', '2027-01-01'], ['todos', '1']]));
    assert.equal(r.status, 303);
    const a = B.get('SELECT * FROM autorizacoes WHERE todos_veiculos=1');
    assert.ok(a);
    assert.equal(B.get('SELECT COUNT(*) n FROM autorizacao_veiculos WHERE autorizacao_id=?', a.id).n, 0);
    assert.equal(K.autorizado(C1, V1, '2027-03-10'), true); assert.equal(K.autorizado(C1, V2, '2027-03-10'), true);
    assert.equal(K.avisoViagem({ id: V2, secretaria_id: EDU, placa: 'EXE2B22' }, 'Motorista Exemplo Silva', '2027-03-10'), null);
    const termo = await sen('GET', `/autorizacoes/${a.id}/termo`);
    assert.match(termo.corpo, /a conduzir os veículos oficiais pertencentes à Secretaria Municipal de Educação, do dia/);
    assert.ok(!termo.corpo.includes('Placa'), 'sem placas no termo');
    await sen('GET', '/condutores');
    assert.equal((await sen('POST', '/autorizacoes', new URLSearchParams([['condutor_id', C1], ['data_inicio', '2027-01-01'], ['data_fim', '2027-06-30'], ['data_emissao', '2027-01-01']]))).status, 422, 'sem veículo e sem "todos" é recusado');
  });

  await t.test('CNH vencida não recebe autorização e aparece nos alertas', async () => {
    B.inserir('condutores', { nome: 'Condutor Exemplo Vencido', cnh_numero: '99988877766', cnh_categoria: 'B', cnh_validade: '2026-01-31', secretaria_id: EDU }, admin);
    const cv = B.get("SELECT id FROM condutores WHERE cnh_numero='99988877766'").id;
    await sen('GET', '/condutores');
    const r = await sen('POST', '/autorizacoes', new URLSearchParams([['condutor_id', cv], ['data_inicio', '2026-09-01'], ['data_fim', '2026-12-31'], ['data_emissao', '2026-09-01'], ['veiculo', V1]]));
    assert.equal(r.status, 422); assert.match(r.corpo, /está vencida/);
    const al = K.alertas({ escopo: EDU }, '2026-09-15');
    assert.ok(al.some((a) => a.nivel === 'bad' && /Condutor Exemplo Vencido: CNH vencida/.test(a.texto)));
    assert.ok(al.some((a) => /FULANO SEM CADASTRO no EXE-1A11/.test(a.texto)), 'viagem sem autorização vira alerta');
  });
});
