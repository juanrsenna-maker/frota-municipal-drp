'use strict';
// Importação de planilha de lançamentos antigos, com dados DE EXEMPLO.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.FROTA_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'frota-imp-'));
const { servidor } = require('../app/servidor');
const B = require('../app/banco');
const U = require('../app/util');
const I = require('../app/importar');

let base;
test.before(() => new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${servidor.address().port}`; ok(); })));
test.after(() => { servidor.close(); B.db.close(); fs.rmSync(process.env.FROTA_DADOS, { recursive: true, force: true }); });

async function entrar(login) {
  let cookie = '', csrf = '';
  const req = async (metodo, url, dados) => {
    const r = await fetch(base + url, { method: metodo, redirect: 'manual', headers: { cookie, ...(dados ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: dados ? new URLSearchParams({ _csrf: csrf, ...dados }).toString() : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const b = Buffer.from(await r.arrayBuffer()); const corpo = b.toString('utf8'); const m = corpo.match(/name="_csrf" value="([^"]+)"/); if (m) csrf = m[1];
    return { status: r.status, corpo };
  };
  await req('POST', '/login', { login, senha: 'exemplo123' }); await req('GET', '/');
  return req;
}

const { sal, hash } = U.hashSenha('exemplo123');
const admin = B.get("SELECT * FROM usuarios WHERE login='admin'");
const EDU = B.get('SELECT id FROM secretarias LIMIT 1').id;
const SAU = B.inserir('secretarias', { nome: 'Saúde (EXEMPLO)', exemplo: 1 }, admin);
for (const [login, nivel, sec] of [['sen.edu', 'senior', EDU], ['jun.edu', 'junior', EDU]]) B.inserir('usuarios', { login, nome: 'Exemplo ' + login, nivel, secretaria_id: sec, sal, hash, trocar_senha: 0, ativo: 1 }, admin);
const VE = B.inserir('veiculos', { placa: 'EXE1A11', modelo: 'Carro EXEMPLO', secretaria_id: EDU, km_inicial: 236400, exemplo: 1 }, admin);
B.inserir('veiculos', { placa: 'SAU2B22', modelo: 'Ambulância EXEMPLO', secretaria_id: SAU, km_inicial: 1000, exemplo: 1 }, admin);

const PLANILHA = [
  'PLACA;DIA;DESTINO;KM SAÍDA;HORA SAÍDA;KM CHEGADA;HORA CHEGADA;CONDUTOR;Nº REQ.;COMB.;LITROS;HODÔMETRO;VALOR (R$);OBSERVAÇÃO',
  'EXE1A11;09/04/2026;DRP/SERRO/DRP;236.586;13:20;236.611;15:00;MOTORISTA B;35.457;G;44,880;236.610;288,12;',
  'EXE1A11;09/04/2026;DRP/ASR/DRP;236.611;16:45;236.632;18:05;MOTORISTA B;;;;;;',
  'EXE1A11;10/04/2026;ABASTECIMENTO;;;;;;35.460;G;30,000;236.640;192,60;posto',
  'EXE1A11;11/04/2026;CHEGADA ERRADA;236.700;8:00;236.650;9:00;ZE;;;;;;',
  'EXE1A11;12/04/2026;TALAO REPETIDO;236.700;8:00;236.720;9:00;ZE;35457;G;10;236.715;64,20;',
  'SAU2B22;09/04/2026;OUTRA SECRETARIA;1.000;8:00;1.020;9:00;ZE;;;;;;',
  'XYZ9999;09/04/2026;SEM CADASTRO;1;8:00;2;9:00;ZE;;;;;;',
].join('\r\n');
const b64 = (t) => Buffer.from('﻿' + t).toString('base64');

test('lê o modelo e o CSV do Controle Diário (placa no cabeçalho)', () => {
  const r = I.lerPlanilha(PLANILHA);
  assert.equal(r.linhas.length, 7);
  assert.deepEqual([r.linhas[0].placa, r.linhas[0].data, r.linhas[0].hora_saida, r.linhas[0].combustivel], ['EXE1A11', '2026-04-09', '13:20', 'G']);
  const cd = I.lerPlanilha('PREFEITURA MUNICIPAL DE DORES DO RIO PRETO\r\nCONTROLE DIÁRIO DE FROTA\r\nPLACA;EXE1A11;MODELO;X\r\n\r\nDIA;DESTINO;KM SAÍDA;HORA SAÍDA;KM CHEGADA;HORA CHEGADA;CONDUTOR;Nº REQ.;COMB.;LITROS;HODÔMETRO;VALOR (R$);OBSERVAÇÃO;KM;TEMPO GASTO\r\n09/04/2026;A/B;1.000;8:00;1.010;9:00;ZE;;;;;;;10;1:00\r\n\r\nTOTAIS;;;;;;;;;;;;;10;1:00');
  assert.equal(cd.linhas.length, 1); assert.equal(cd.linhas[0].placa, 'EXE1A11');
});

test('prévia não grava; confirmação grava só as linhas boas', async () => {
  const jun = await entrar('jun.edu');
  assert.equal((await jun('GET', '/importar')).status, 403, 'Júnior não importa');

  const sen = await entrar('sen.edu');
  await sen('GET', '/importar');
  const p = await sen('POST', '/importar/previa', { arquivo: b64(PLANILHA), nome: 'antigas.csv' });
  assert.equal(p.status, 200);
  assert.equal(B.get('SELECT COUNT(*) n FROM viagens').n, 0, 'a prévia não grava nada');
  assert.match(p.corpo, /O km de chegada não pode ser menor/);
  assert.match(p.corpo, /O talão 35457 já foi lançado|já foi lançado/);
  assert.match(p.corpo, /Veículo de outra secretaria/);
  assert.match(p.corpo, /Placa não cadastrada/);
  assert.match(p.corpo, /Importar 3 linha\(s\)/);

  const c = await sen('POST', '/importar/confirmar', { arquivo: b64(PLANILHA), nome: 'antigas.csv' });
  assert.match(c.corpo, /<b>3<\/b> linha\(s\) importada\(s\)/);
  assert.equal(B.get('SELECT COUNT(*) n FROM viagens WHERE excluido_em IS NULL').n, 2);
  const t1 = B.get("SELECT * FROM viagens WHERE destino='DRP/SERRO/DRP'");
  const a1 = B.get("SELECT * FROM abastecimentos WHERE talao_num='35457'");
  assert.equal(a1.viagem_id, t1.id); assert.equal(a1.litros, 44.88); assert.equal(a1.valor, 288.12);
  const a2 = B.get("SELECT * FROM abastecimentos WHERE talao_num='35460'");
  assert.equal(a2.viagem_id, null, 'talão sem viagem fica avulso'); assert.equal(a2.obs, 'posto');
  assert.ok(B.get("SELECT 1 FROM auditoria WHERE acao='importou planilha de lançamentos'"));

  const de_novo = await sen('POST', '/importar/previa', { arquivo: b64(PLANILHA), nome: 'antigas.csv' });
  assert.ok(!/Importar \d+ linha/.test(de_novo.corpo), 'importar de novo não duplica');
  assert.match(de_novo.corpo, /já está no sistema/);
});

test('o CSV do Controle Diário exportado pelo sistema volta sem duplicar', async () => {
  const sen = await entrar('sen.edu');
  const csv = await sen('GET', `/relatorios/controle.csv?v=${VE}&mes=2026-04`);
  await sen('GET', '/importar');
  const p = await sen('POST', '/importar/previa', { arquivo: Buffer.from(csv.corpo).toString('base64'), nome: 'cd.csv' });
  assert.match(p.corpo, /já está no sistema/);
  assert.ok(!/Importar \d+ linha/.test(p.corpo));
});
