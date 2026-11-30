'use strict';
// Relatórios: conteúdo da folha do Controle Diário, CSV, resumo e quem pode ver o quê (dados DE EXEMPLO).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.FROTA_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'frota-rel-'));
const { servidor } = require('../app/servidor');
const B = require('../app/banco');
const U = require('../app/util');

let base;
test.before(() => new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${servidor.address().port}`; ok(); })));
test.after(() => { servidor.close(); B.db.close(); fs.rmSync(process.env.FROTA_DADOS, { recursive: true, force: true }); });

async function entrar(login) {
  const r = await fetch(base + '/login', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ login, senha: 'exemplo123' }).toString() });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return async (url) => {
    const x = await fetch(base + url, { redirect: 'manual', headers: { cookie } });
    const bytes = Buffer.from(await x.arrayBuffer());
    return { status: x.status, tipo: x.headers.get('content-type'), bytes, corpo: bytes.toString('utf8').replace(/^﻿/, '') };
  };
}

const { sal, hash } = U.hashSenha('exemplo123');
const admin = B.get("SELECT * FROM usuarios WHERE login='admin'");
const EDU = B.get('SELECT id FROM secretarias LIMIT 1').id;
const SAU = B.inserir('secretarias', { nome: 'Saúde (EXEMPLO)', exemplo: 1 }, admin);
for (const [login, nivel, sec] of [['jun.edu', 'junior', EDU], ['sen.sau', 'senior', SAU]]) B.inserir('usuarios', { login, nome: 'Exemplo ' + login, nivel, secretaria_id: sec, sal, hash, trocar_senha: 0, ativo: 1 }, admin);
const VE = B.inserir('veiculos', { placa: 'MPS5182', modelo: 'Fiat Doblô Essence 1.8', secretaria_id: EDU, km_inicial: 236456, consumo_ref: 9.5, exemplo: 1 }, admin);
const VS = B.inserir('veiculos', { placa: 'SAU1A11', modelo: 'Ambulância', secretaria_id: SAU, km_inicial: 1000, exemplo: 1 }, admin);
const t1 = B.inserir('viagens', { veiculo_id: VE, secretaria_id: EDU, data: '2026-04-09', destino: 'DRP/SERRO/DRP', km_saida: 236586, hora_saida: '13:20', km_chegada: 236611, hora_chegada: '15:00', condutor: 'MOTORISTA B', exemplo: 1 }, admin);
B.inserir('viagens', { veiculo_id: VE, secretaria_id: EDU, data: '2026-04-09', destino: 'DRP/ASR/DRP', km_saida: 236611, hora_saida: '16:45', km_chegada: 236632, hora_chegada: '18:05', condutor: 'MOTORISTA B', exemplo: 1 }, admin);
B.inserir('abastecimentos', { veiculo_id: VE, secretaria_id: EDU, viagem_id: t1, data: '2026-04-09', talao: '35.457', talao_num: '35457', combustivel: 'G', litros: 44.88, hodometro: 236610, valor: 288.12, exemplo: 1 }, admin);
B.inserir('manutencoes', { veiculo_id: VE, secretaria_id: EDU, data: '2026-04-30', km: 236700, tipo: 'Troca de pneu', valor: 380, exemplo: 1 }, admin);

test('folha do Controle Diário traz o layout e os números do modelo', async () => {
  const get = await entrar('jun.edu');
  const r = await get(`/relatorios/controle?v=${VE}&mes=2026-04`);
  assert.equal(r.status, 200);
  for (const txt of ['PREFEITURA MUNICIPAL DE DORES DO RIO PRETO', 'CONTROLE DIÁRIO DE FROTA', 'PLACA VEÍCULO', 'MPS5182', 'MAPA DE CONTROLE DE ROTA / VIAGENS', 'REQUISIÇÃO DE COMBUSTÍVEL',
    'TEMPO<br>GASTO', '09/04/2026', 'DRP/SERRO/DRP', '236.586', '13:20', '35.457', '44,880', '236.610', '288,12', '>25<', '1:40', 'Responsável pelo veículo', 'Secretário(a) Municipal', 'Controladoria',
    'TOTAIS DO MÊS · 2 viagens · 1 requisição', '>46<', '3:00', 'brasao.png']) {
    assert.ok(r.corpo.includes(txt), 'falta: ' + txt);
  }
});

test('outra secretaria não consegue abrir a folha nem o CSV', async () => {
  const get = await entrar('sen.sau');
  assert.equal((await get(`/relatorios/controle?v=${VE}&mes=2026-04`)).status, 403);
  assert.equal((await get(`/relatorios/controle.csv?v=${VE}&mes=2026-04`)).status, 403);
  const todos = await get('/relatorios/controle?todos=1&mes=2026-04');
  assert.ok(todos.corpo.includes('SAU1A11') && !todos.corpo.includes('MPS5182'), '"todos" traz só os veículos da secretaria');
});

test('CSV abre no Excel (BOM, ponto e vírgula) com os mesmos números', async () => {
  const get = await entrar('jun.edu');
  const r = await get(`/relatorios/controle.csv?v=${VE}&mes=2026-04`);
  assert.match(r.tipo, /text\/csv/);
  assert.deepEqual([...r.bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'começa com a marca UTF-8 que o Excel usa para acentos');
  assert.ok(r.corpo.includes('09/04/2026;DRP/SERRO/DRP;236.586;13:20;236.611;15:00;MOTORISTA B;35.457;G;44,880;236.610;288,12;;25;1:40'), r.corpo);
});

test('resumo mensal soma por veículo e no total', async () => {
  const get = await entrar('jun.edu');
  const r = await get('/relatorios/resumo.csv?mes=2026-04');
  const linha = r.corpo.split('\r\n').find((l) => l.startsWith('MPS5182'));
  assert.equal(linha, 'MPS5182;Fiat Doblô Essence 1.8;Secretaria Municipal de Educação;2;46;3:00;1;44,880;288,12;1,02;9,5;6,26;380,00');
  assert.ok(!r.corpo.includes('SAU1A11'));
  assert.equal((await get('/relatorios/resumo?mes=2026-04')).status, 200);
  assert.equal((await get('/relatorios?mes=2026-04')).status, 200);
});
