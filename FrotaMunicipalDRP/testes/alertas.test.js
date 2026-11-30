'use strict';
// Alertas do Painel com dados DE EXEMPLO num banco temporário.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.FROTA_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'frota-alertas-'));
const B = require('../app/banco');
const A = require('../app/alertas');
const C = require('../app/consultas');
test.after(() => { B.db.close(); fs.rmSync(process.env.FROTA_DADOS, { recursive: true, force: true }); });

const admin = B.get("SELECT * FROM usuarios WHERE login='admin'");
const SEC = B.get('SELECT id FROM secretarias LIMIT 1').id;
const HOJE = '2026-04-30';
const novoVeic = (placa, km, int = 10000) => C.veiculo(B.inserir('veiculos', { placa, modelo: 'EXEMPLO', secretaria_id: SEC, km_inicial: km, intervalo_oleo: int, exemplo: 1 }, admin));
const viagem = (v, data, ks, kc) => B.inserir('viagens', { veiculo_id: v.id, secretaria_id: SEC, data, destino: 'EXEMPLO', km_saida: ks, km_chegada: kc, condutor: 'X', exemplo: 1 }, admin);
const abast = (v, data, talao, hod, viagem_id) => B.inserir('abastecimentos', { veiculo_id: v.id, secretaria_id: SEC, viagem_id, data, talao, talao_num: talao, combustivel: 'G', litros: 40, hodometro: hod, valor: 250, exemplo: 1 }, admin);
const textos = (v) => A.alertasVeiculo(v, HOJE).map((a) => `${a.nivel}: ${a.texto}`);

test('troca de óleo vencida (vermelho) e próxima (amarelo)', () => {
  const v1 = novoVeic('OLE1A11', 100000);
  B.inserir('manutencoes', { veiculo_id: v1.id, secretaria_id: SEC, data: '2026-01-10', km: 100000, tipo: 'Troca de óleo', exemplo: 1 }, admin);
  viagem(v1, '2026-04-10', 100000, 110500);
  assert.ok(textos(v1).some((t) => t.startsWith('bad: Troca de óleo vencida há 500 km')), textos(v1).join(' | '));
  const v2 = novoVeic('OLE2B22', 50000);
  viagem(v2, '2026-04-10', 50000, 59200);
  assert.ok(textos(v2).some((t) => t === 'warn: Troca de óleo em 800 km.'), textos(v2).join(' | '));
});

test('viagem sem chegada, lacuna de km e km voltando para trás', () => {
  const v = novoVeic('KMS3C33', 236000);
  viagem(v, '2026-04-06', 236000, 236031);
  viagem(v, '2026-04-07', 236040, 236060); // 9 km sem registro
  viagem(v, '2026-04-08', 236050, 236070); // voltou 10 km
  viagem(v, '2026-04-29', 236070, null); // ficou aberta
  const t = textos(v);
  assert.ok(t.includes('warn: 9 km sem registro entre 06/04/2026 e 07/04/2026.'), t.join(' | '));
  assert.ok(t.some((x) => x.startsWith('bad: Km de saída em 08/04/2026')), t.join(' | '));
  assert.ok(t.some((x) => x.startsWith('warn: Viagem de 29/04/2026') && x.includes('sem km de chegada')), t.join(' | '));
});

test('hodômetro fora do km da viagem e menor que o anterior', () => {
  const v = novoVeic('HOD4D44', 10000);
  const t1 = viagem(v, '2026-04-09', 10000, 10025);
  abast(v, '2026-04-09', '9001', 10100, t1); // fora da viagem (10.000 a 10.025)
  abast(v, '2026-04-20', '9002', 10050, null); // menor que o anterior (10.100)
  const t = textos(v);
  assert.ok(t.includes('warn: Hodômetro do talão 9001 fora do km da viagem de 09/04/2026.'), t.join(' | '));
  assert.ok(t.includes('bad: Hodômetro do talão 9002 (20/04/2026) é menor que o do abastecimento anterior.'), t.join(' | '));
});

test('veículo em ordem não gera alerta', () => {
  const v = novoVeic('OKK5E55', 20000);
  const t1 = viagem(v, '2026-04-09', 20000, 20025);
  viagem(v, '2026-04-10', 20025, 20050);
  abast(v, '2026-04-09', '9100', 20024, t1);
  assert.deepEqual(textos(v), []);
});

test('lista geral põe os vermelhos primeiro', () => {
  const todos = A.alertas(B.all('SELECT * FROM veiculos'), HOJE);
  const i = todos.findIndex((a) => a.nivel === 'warn');
  assert.ok(i > 0 && todos.slice(i).every((a) => a.nivel === 'warn'));
});
