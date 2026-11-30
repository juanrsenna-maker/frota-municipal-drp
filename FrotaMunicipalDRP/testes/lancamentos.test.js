'use strict';
// Regras dos lançamentos (viagens, talões, hodômetro) e permissões de edição/exclusão, testadas pela rede
// com um banco DE EXEMPLO numa pasta temporária. Os números vêm do modelo MPS5182 (abril/2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.FROTA_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'frota-lanc-'));
const { servidor } = require('../app/servidor');
const B = require('../app/banco');
const U = require('../app/util');
const F = require('../app/frota');

let base;
test.before(() => new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${servidor.address().port}`; ok(); })));
test.after(() => { servidor.close(); B.db.close(); fs.rmSync(process.env.FROTA_DADOS, { recursive: true, force: true }); });

class Cliente {
  constructor() { this.cookie = ''; this.csrf = ''; }
  async req(metodo, url, dados) {
    const r = await fetch(base + url, { method: metodo, redirect: 'manual', headers: { cookie: this.cookie, ...(dados ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      body: dados ? new URLSearchParams({ _csrf: this.csrf, ...dados }).toString() : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const corpo = await r.text(); const m = corpo.match(/name="_csrf" value="([^"]+)"/); if (m) this.csrf = m[1];
    return { status: r.status, local: r.headers.get('location'), corpo };
  }
  get(u) { return this.req('GET', u); }
  post(u, d) { return this.req('POST', u, d); }
  async entrar(login) { await this.post('/login', { login, senha: 'exemplo123' }); await this.get('/'); return this; }
}

// ---- banco de exemplo
const { sal, hash } = U.hashSenha('exemplo123');
const admin = B.get("SELECT * FROM usuarios WHERE login='admin'");
const EDU = B.get('SELECT id FROM secretarias LIMIT 1').id;
const SAU = B.inserir('secretarias', { nome: 'Saúde (EXEMPLO)', exemplo: 1 }, admin);
for (const [login, nivel, sec] of [['jun1', 'junior', EDU], ['jun2', 'junior', EDU], ['sen.edu', 'senior', EDU], ['sen.sau', 'senior', SAU]]) {
  B.inserir('usuarios', { login, nome: 'Exemplo ' + login, nivel, secretaria_id: sec, sal, hash, trocar_senha: 0, ativo: 1 }, admin);
}
const VE = B.inserir('veiculos', { placa: 'MPS5182', modelo: 'Doblô (EXEMPLO)', secretaria_id: EDU, combustivel: 'Flex', km_inicial: 236456, consumo_ref: 9.5, exemplo: 1 }, admin);
B.inserir('veiculos', { placa: 'SAU1A11', modelo: 'Ambulância (EXEMPLO)', secretaria_id: SAU, combustivel: 'Diesel', km_inicial: 1000, exemplo: 1 }, admin);
const viagem = (o) => ({ veiculo_id: String(VE), data: '2026-04-06', destino: 'GUAÇUI/DRP', km_saida: '236.456', hora_saida: '9:30', km_chegada: '236.487', hora_chegada: '10:00', condutor: 'MOTORISTA A', ...o });

test('lançamentos: regras e permissões', async (t) => {
  const jun1 = await new Cliente().entrar('jun1'), jun2 = await new Cliente().entrar('jun2');
  const senEdu = await new Cliente().entrar('sen.edu'), senSau = await new Cliente().entrar('sen.sau');

  await t.test('Júnior lança viagem com requisição de combustível', async () => {
    await jun1.get('/viagens');
    const r = await jun1.post('/viagens?mes=2026-04', viagem({ a_talao: '35.457', a_combustivel: 'G', a_litros: '44,880', a_hodometro: '236.480', a_valor: '288,12' }));
    assert.equal(r.status, 303, r.corpo.match(/notice bad">([^<]+)/)?.[1]);
    const v = B.get("SELECT * FROM viagens WHERE destino='GUAÇUI/DRP'");
    assert.equal(v.km_saida, 236456); assert.equal(v.km_chegada, 236487);
    const a = B.get("SELECT * FROM abastecimentos WHERE talao_num='35457'");
    assert.equal(a.viagem_id, v.id); assert.equal(a.litros, 44.88); assert.equal(a.valor, 288.12); assert.equal(a.operador, 'Exemplo jun1');
  });

  await t.test('km de saída vazio usa a chegada da viagem anterior', async () => {
    await jun1.get('/viagens');
    assert.equal((await jun1.post('/viagens?mes=2026-04', viagem({ destino: 'DRP/BAMBU/PP/DRP', km_saida: '', hora_saida: '13:50', km_chegada: '236.510', hora_chegada: '15:00' }))).status, 303);
    assert.equal(B.get("SELECT km_saida k FROM viagens WHERE destino='DRP/BAMBU/PP/DRP'").k, 236487);
  });

  await t.test('km de chegada menor que o de saída é recusado', async () => {
    await jun1.get('/viagens');
    const r = await jun1.post('/viagens?mes=2026-04', viagem({ destino: 'ERRADA', km_saida: '236.510', km_chegada: '236.500' }));
    assert.equal(r.status, 422); assert.match(r.corpo, /não pode ser menor/);
    assert.ok(!B.get("SELECT 1 FROM viagens WHERE destino='ERRADA'"));
  });

  await t.test('talão repetido é recusado, mesmo escrito diferente (35457 = 35.457)', async () => {
    await jun2.get('/abastecimentos');
    const r = await jun2.post('/abastecimentos', { veiculo_id: String(VE), data: '2026-04-09', talao: '35457', combustivel: 'G', litros: '10', hodometro: '236.610', valor: '60' });
    assert.equal(r.status, 422); assert.match(r.corpo, /já foi lançado/);
  });

  await t.test('hodômetro menor que o do abastecimento anterior é recusado', async () => {
    await jun2.get('/abastecimentos');
    const r = await jun2.post('/abastecimentos', { veiculo_id: String(VE), data: '2026-04-22', talao: '35.523', combustivel: 'G', litros: '47,897', hodometro: '236.400', valor: '307,49' });
    assert.equal(r.status, 422); assert.match(r.corpo, /menor que o de um abastecimento anterior/);
  });

  await t.test('requisição avulsa é ligada sozinha à viagem do mesmo dia (±2 km)', async () => {
    await jun2.get('/viagens');
    await jun2.post('/viagens?mes=2026-04', viagem({ data: '2026-04-22', destino: 'DRP/PP/ASR/DRP', km_saida: '236.999', hora_saida: '5:00', km_chegada: '237.020', hora_chegada: '6:40', condutor: 'MOTORISTA A' }));
    await jun2.get('/abastecimentos');
    assert.equal((await jun2.post('/abastecimentos', { veiculo_id: String(VE), data: '2026-04-22', talao: '35.523', combustivel: 'G', litros: '47,897', hodometro: '237.020', valor: '307,49' })).status, 303);
    const a = B.get("SELECT * FROM abastecimentos WHERE talao_num='35523'");
    assert.equal(a.viagem_id, B.get("SELECT id FROM viagens WHERE data='2026-04-22'").id);
  });

  await t.test('km muito acima do atual pede confirmação antes de gravar', async () => {
    await jun1.get('/viagens');
    const dados = viagem({ data: '2026-04-23', destino: 'DIGITOU ERRADO', km_saida: '2.370.990', km_chegada: '2.371.000' });
    const r = await jun1.post('/viagens?mes=2026-04', dados);
    assert.equal(r.status, 422); assert.match(r.corpo, /Confira antes de salvar/);
    assert.ok(!B.get("SELECT 1 FROM viagens WHERE destino='DIGITOU ERRADO'"));
    assert.equal((await jun1.post('/viagens?mes=2026-04', { ...dados, confirmar: '1' })).status, 303, 'com a confirmação, grava');
  });

  const T1 = B.get("SELECT * FROM viagens WHERE destino='GUAÇUI/DRP'");
  await t.test('Júnior não edita viagem de outro Júnior e não exclui nem a própria', async () => {
    await jun2.get('/viagens');
    assert.equal((await jun2.post(`/viagens/${T1.id}?mes=2026-04`, viagem({ destino: 'ALTERADA' }))).status, 403);
    assert.equal((await jun2.get(`/viagens?v=${VE}&mes=2026-04&editar=${T1.id}`)).status, 403);
    assert.equal((await jun1.post(`/viagens/${T1.id}/excluir`, { motivo: 'teste' })).status, 403);
    await jun1.get('/viagens');
    assert.equal((await jun1.post(`/viagens/${T1.id}?mes=2026-04`, viagem({ obs: 'corrigido pelo autor', a_talao: '35.457', a_combustivel: 'G', a_litros: '44,880', a_hodometro: '236.480', a_valor: '288,12' }))).status, 303);
    const depois = B.get('SELECT * FROM viagens WHERE id=?', T1.id);
    assert.equal(depois.obs, 'corrigido pelo autor'); assert.ok(depois.atualizado_em, 'guarda quem alterou e quando');
  });

  await t.test('Sênior de outra secretaria não lança nem vê veículo que não é dele', async () => {
    await senSau.get('/viagens');
    assert.equal((await senSau.post('/viagens?mes=2026-04', viagem({ destino: 'INVASAO' }))).status, 403);
    assert.ok(!(await senSau.get(`/viagens?v=${VE}&mes=2026-04`)).corpo.includes('MPS5182'));
    assert.ok(!(await senSau.get('/abastecimentos?mes=2026-04')).corpo.includes('>35.457<'), 'talão de outra secretaria não aparece na lista');
  });

  await t.test('Sênior exclui viagem com motivo; o talão continua lançado, sem viagem', async () => {
    await senEdu.get('/viagens');
    assert.equal((await senEdu.post(`/viagens/${T1.id}/excluir`, { motivo: 'lançada no veículo errado' })).status, 303);
    assert.ok(B.get('SELECT excluido_em FROM viagens WHERE id=?', T1.id).excluido_em);
    const a = B.get("SELECT * FROM abastecimentos WHERE talao_num='35457'");
    assert.equal(a.excluido_em, null); assert.equal(a.viagem_id, null);
  });

  await t.test('Controle Diário soma km e tempo como o modelo', () => {
    const { tot } = F.linhasControle({ id: VE }, '2026-04');
    assert.equal(tot.viagens, 3); // 06/04 (13:50), 22/04 e 23/04 (confirmada)
    assert.equal(tot.req, 2);
  });

  await t.test('viagem que passa da meia-noite conta o tempo certo', () => {
    assert.equal(U.fmin(U.tempoViagem({ hora_saida: '23:00', hora_chegada: '1:00' })), '2:00');
    assert.equal(U.fmin(U.tempoViagem({ hora_saida: '9:30', hora_chegada: '10:00' })), '0:30');
  });
});
