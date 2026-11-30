'use strict';
// Leitura do relatório do posto e conferência, com dados DE EXEMPLO (placas e valores inventados).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.FROTA_DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'frota-posto-'));
const { servidor } = require('../app/servidor');
const B = require('../app/banco');
const U = require('../app/util');
const { lerPdf } = require('../app/posto-pdf');
const P = require('../app/posto');
const { pdfDesenhado, relatorioExemplo } = require('./ajuda-pdf');

let base;
test.before(() => new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${servidor.address().port}`; ok(); })));
test.after(() => { servidor.close(); B.db.close(); fs.rmSync(process.env.FROTA_DADOS, { recursive: true, force: true }); });

// abril/2026 de exemplo: EXE1A11 tem 2 talões lançados; o posto registra 1 deles, 1 abastecimento sem talão e 1 mercadoria
const LINHAS = [
  ['09/04/2026 10:15', 'EXE1A11', 236610, '9000001', 'GASOLINA COMUM', '44,880', 'L', '6,420', '295,77', '7,65', '288,12'],
  ['15/04/2026 08:02', 'EXE1A11', 236900, '9000002', 'GASOLINA COMUM', '30,000', 'L', '6,420', '197,70', '5,10', '192,60'],
  ['20/04/2026 12:00', 'EXE1A11', '', '9000003', 'SHELL HELIX HX6 15W40 1 LT', '1,000', 'UN', '61,000', '65,00', '4,00', '61,00'],
  ['22/04/2026 07:30', 'XXX9X99', 5000, '9000004', 'DIESEL B S10 COMUM', '50,000', 'L', '6,810', '340,50', '0,00', '340,50'],
];
const TOTAL = ['125,880', '898,97', '16,75', '882,22'];
const TEXTO = relatorioExemplo(LINHAS, TOTAL);

test('lê de volta o texto de um PDF desenhado (letras como formas)', () => {
  const r = lerPdf(pdfDesenhado(TEXTO));
  assert.equal(r.desenhado, true);
  assert.equal(r.desconhecidas, 0);
  const lidas = r.linhas.map((l) => l.trim());
  for (const l of TEXTO) assert.ok(lidas.includes(l.trim()), 'faltou a linha: ' + l);
});

test('interpreta o "Consumo por cliente": combustível, mercadoria e total conferido', () => {
  const r = P.lerRelatorio('posto.pdf', pdfDesenhado(TEXTO));
  assert.equal(r.formato, 'Consumo por cliente');
  assert.equal(r.periodoIni, '2026-04-01'); assert.equal(r.periodoFim, '2026-04-30');
  assert.equal(r.linhas.length, 4);
  assert.deepEqual(r.linhas.map((l) => l.combustivel), ['G', 'G', '', 'D']);
  assert.deepEqual(r.linhas[0], { data: '2026-04-09', hora: '10:15', placa: 'EXE1A11', km: 236610, cupom: '9000001', descricao: 'GASOLINA COMUM', quantidade: 44.88, unidade: 'L', preco: 6.42, valorBruto: 295.77, desconto: 7.65, valor: 288.12, combustivel: 'G' });
  assert.equal(r.confere, true, 'soma das linhas = Total do cliente');
  const errado = P.lerRelatorio('posto.pdf', pdfDesenhado(relatorioExemplo(LINHAS, ['125,880', '898,97', '16,75', '900,00'])));
  assert.equal(errado.confere, false, 'total diferente é denunciado');
});

test('aceita planilha CSV com cabeçalho', () => {
  const r = P.lerRelatorio('posto.csv', Buffer.from('﻿Data;Placa;Produto;Litros;Valor;KM\r\n09/04/2026;EXE-1A11;GASOLINA COMUM;44,880;288,12;236.610\r\n'));
  assert.equal(r.formato, 'Planilha CSV');
  assert.deepEqual([r.linhas[0].data, r.linhas[0].placa, r.linhas[0].quantidade, r.linhas[0].valor, r.linhas[0].km, r.linhas[0].combustivel], ['2026-04-09', 'EXE1A11', 44.88, 288.12, 236610, 'G']);
});

// ---------------------------------------------------------------- conferência pela rede
async function entrar(login) {
  let cookie = '', csrf = '';
  const req = async (metodo, url, dados) => {
    const r = await fetch(base + url, { method: metodo, redirect: 'manual', headers: { cookie, ...(dados ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: dados ? new URLSearchParams({ _csrf: csrf, ...dados }).toString() : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const corpo = await r.text(); const m = corpo.match(/name="_csrf" value="([^"]+)"/); if (m) csrf = m[1];
    return { status: r.status, local: r.headers.get('location'), corpo };
  };
  await req('POST', '/login', { login, senha: 'exemplo123' }); await req('GET', '/');
  return req;
}
// lê os campos do formulário de revisão como o navegador enviaria
function camposRevisao(html) {
  const f = html.slice(html.indexOf('action="/conferencia/salvar"'));
  const out = {};
  for (const m of f.matchAll(/<input([^>]*)>/g)) {
    const a = m[1], nome = (a.match(/name="([^"]+)"/) || [])[1]; if (!nome) continue;
    if (/type="checkbox"/.test(a)) { if (/checked/.test(a)) out[nome] = '1'; continue; }
    out[nome] = U.esc((a.match(/value="([^"]*)"/) || [])[1] || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  }
  for (const m of f.matchAll(/<select[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) { const s = m[2].match(/<option value="([^"]*)" selected/); out[m[1]] = s ? s[1] : ''; }
  return out;
}

const { sal, hash } = U.hashSenha('exemplo123');
const admin = B.get("SELECT * FROM usuarios WHERE login='admin'");
const EDU = B.get('SELECT id FROM secretarias LIMIT 1').id;
const SAU = B.inserir('secretarias', { nome: 'Saúde (EXEMPLO)', exemplo: 1 }, admin);
for (const [login, nivel, sec] of [['sen.edu', 'senior', EDU], ['jun.edu', 'junior', EDU], ['sen.sau', 'senior', SAU]]) B.inserir('usuarios', { login, nome: 'Exemplo ' + login, nivel, secretaria_id: sec, sal, hash, trocar_senha: 0, ativo: 1 }, admin);
const VE = B.inserir('veiculos', { placa: 'EXE1A11', modelo: 'Carro EXEMPLO', secretaria_id: EDU, km_inicial: 236500, consumo_ref: 9.5, exemplo: 1 }, admin);
const t1 = B.inserir('viagens', { veiculo_id: VE, secretaria_id: EDU, data: '2026-04-09', destino: 'EXEMPLO', km_saida: 236586, km_chegada: 236611, condutor: 'X', exemplo: 1 }, admin);
B.inserir('abastecimentos', { veiculo_id: VE, secretaria_id: EDU, viagem_id: t1, data: '2026-04-09', talao: '35.457', talao_num: '35457', combustivel: 'G', litros: 44.88, hodometro: 236640, valor: 288.12, exemplo: 1 }, admin);
B.inserir('abastecimentos', { veiculo_id: VE, secretaria_id: EDU, data: '2026-04-28', talao: '35.481', talao_num: '35481', combustivel: 'G', litros: 40.382, hodometro: 236990, valor: 259.25, exemplo: 1 }, admin);

test('importar, revisar, salvar e conferir', async (t) => {
  const sen = await entrar('sen.edu');
  const arquivo = pdfDesenhado(TEXTO).toString('base64');

  await t.test('Júnior não acessa a conferência', async () => {
    const jun = await entrar('jun.edu');
    assert.equal((await jun('GET', '/conferencia')).status, 403);
    assert.equal((await jun('POST', '/conferencia/ler', { arquivo, nome: 'x.pdf' })).status, 403);
  });

  let campos;
  await t.test('leitura mostra a revisão com o total conferido e as marcações', async () => {
    await sen('GET', '/conferencia');
    const r = await sen('POST', '/conferencia/ler', { arquivo, nome: 'posto-abril.pdf' });
    assert.equal(r.status, 200);
    assert.match(r.corpo, /Leitura conferida/);
    assert.match(r.corpo, /placa não cadastrada/);
    campos = camposRevisao(r.corpo);
    assert.equal(campos.n, '4'); assert.equal(campos.p_0, 'EXE1A11'); assert.equal(campos.q_0, '44,880'); assert.equal(campos.c_2, '');
  });

  await t.test('salva e a conferência aponta o que bate e o que diverge', async () => {
    const s = await sen('POST', '/conferencia/salvar', campos);
    assert.equal(s.status, 303);
    assert.equal(B.get('SELECT COUNT(*) n FROM importacao_linhas').n, 4);
    const c = await sen('GET', '/conferencia?de=2026-04-01&ate=2026-04-30');
    assert.match(c.corpo, /Talão 35\.481 · 28\/04\/2026/, 'talão sem registro no posto');
    assert.match(c.corpo, /15\/04\/2026 08:02 · 30,000 L/, 'posto sem talão lançado');
    assert.match(c.corpo, /hodômetro 236\.640 · posto 236\.610/, 'km do posto diferente do hodômetro');
    assert.match(c.corpo, /XXX9X99/, 'placa não cadastrada listada');
    assert.match(c.corpo, /1 mercadoria\(s\)/);
    assert.match(c.corpo, /Divergente/);
  });

  await t.test('importar o mesmo relatório de novo não duplica as linhas', async () => {
    await sen('GET', '/conferencia');
    const r = await sen('POST', '/conferencia/ler', { arquivo, nome: 'posto-abril.pdf' });
    assert.match(r.corpo, /já tinham sido importadas/);
    const s = await sen('POST', '/conferencia/salvar', { ...camposRevisao(r.corpo), u_0: '1', u_1: '1', u_2: '1', u_3: '1' });
    assert.equal(s.status, 303);
    assert.equal(B.get('SELECT COUNT(*) n FROM importacao_linhas').n, 4);
  });

  await t.test('outra secretaria não vê a importação nem os talões', async () => {
    const sau = await entrar('sen.sau');
    const c = await sau('GET', '/conferencia?de=2026-04-01&ate=2026-04-30');
    assert.equal(c.status, 200);
    assert.ok(!c.corpo.includes('posto-abril') && !c.corpo.includes('35.481'));
  });

  await t.test('excluir a importação pede motivo e tira as linhas da conferência', async () => {
    const id = B.get('SELECT id FROM importacoes').id;
    await sen('GET', '/conferencia');
    await sen('POST', `/conferencia/importacoes/${id}/excluir`, { motivo: 'importada de teste' });
    assert.ok(B.get('SELECT excluido_em FROM importacoes WHERE id=?', id).excluido_em);
    const c = await sen('GET', '/conferencia?de=2026-04-01&ate=2026-04-30');
    assert.match(c.corpo, /Nenhum relatório do posto cobre este período/);
  });
});
