'use strict';
// Cria um banco DE EXEMPLO (nunca o real) para ver as telas funcionando.
// Uso: node testes/criar_exemplo.js   -> pasta testes/dados-exemplo (porta 8091 no INICIAR_EXEMPLO.bat)
// Usuários de exemplo (senha "exemplo123" para todos):
//   admin (Master) · sen.edu (Sênior Educação) · jun.edu (Júnior Educação) · sen.sau (Sênior Saúde)
const fs = require('node:fs');
const path = require('node:path');
const pasta = path.join(__dirname, 'dados-exemplo');
fs.rmSync(pasta, { recursive: true, force: true });
process.env.FROTA_DADOS = pasta;
const B = require('../app/banco');
const U = require('../app/util');

const SENHA = 'exemplo123';
const { sal, hash } = U.hashSenha(SENHA);
B.run("UPDATE usuarios SET sal=?, hash=?, trocar_senha=0 WHERE login='admin'", sal, hash);
const admin = B.get("SELECT * FROM usuarios WHERE login='admin'");
const EDU = B.get('SELECT id FROM secretarias LIMIT 1').id;
const SAU = B.inserir('secretarias', { nome: 'Secretaria Municipal de Saúde (EXEMPLO)', responsavel: 'Responsável Exemplo', exemplo: 1 }, admin);
B.inserir('secretarias', { nome: 'Secretaria de Obras (EXEMPLO)', responsavel: '', exemplo: 1 }, admin);
for (const [login, nome, nivel, sec] of [['sen.edu', 'Sênior Exemplo Educação', 'senior', EDU], ['jun.edu', 'Júnior Exemplo Educação', 'junior', EDU], ['sen.sau', 'Sênior Exemplo Saúde', 'senior', SAU]]) {
  B.inserir('usuarios', { login, nome, funcao: 'Exemplo', nivel, secretaria_id: sec, sal, hash, trocar_senha: 0, ativo: 1 }, admin);
}
for (const v of [
  { placa: 'MPS5182', modelo: 'Fiat Doblô Essence 1.8', ano: '2015', secretaria_id: EDU, combustivel: 'Flex', km_inicial: 236456, consumo_ref: 9.5, intervalo_oleo: 10000 },
  { placa: 'EXE1A23', modelo: 'Ônibus escolar (EXEMPLO)', ano: '2019', secretaria_id: EDU, combustivel: 'Diesel', km_inicial: 98200, consumo_ref: 3.2, intervalo_oleo: 15000 },
  { placa: 'EXE2B34', modelo: 'Ambulância (EXEMPLO)', ano: '2021', secretaria_id: SAU, combustivel: 'Diesel', km_inicial: 45120, consumo_ref: 8, intervalo_oleo: 10000 },
]) B.inserir('veiculos', { ...v, exemplo: 1 }, admin);
// viagens e talões de abril/2026 copiados do modelo da Controladoria (MPS5182), marcados como exemplo
const dob = B.get("SELECT id FROM veiculos WHERE placa='MPS5182'").id;
const senEdu = B.get("SELECT * FROM usuarios WHERE login='sen.edu'");
const mapa = [
  ['06', 'GUAÇUI/DRP', 236456, '9:30', 236487, '10:00', 'MOTORISTA A'], ['06', 'DRP/BAMBU/PP/DRP', 236487, '13:50', 236510, '15:00', 'MOTORISTA A'],
  ['06', 'DRP/PP/ASR/DRP', 236510, '16:56', 236532, '18:00', 'MOTORISTA A'], ['08', 'DRP/BAMBU/ARAS/REFORÇO/DRP', 236532, '13:50', 236552, '15:00', 'MOTORISTA A'],
  ['08', 'DRP/PP/ASR/DRP', 236552, '16:50', 236576, '18:00', 'MOTORISTA A'], ['09', 'DRP/B.JARDIM/DRP', 236576, '9:00', 236586, '9:15', 'MOTORISTA B'],
  ['09', 'DRP/SERRO/DRP', 236586, '13:20', 236611, '15:00', 'MOTORISTA B', ['35.457', 44.88, 236610, 288.12]], ['09', 'DRP/ASR/DRP', 236611, '16:45', 236632, '18:05', 'MOTORISTA B'],
  ['10', 'DRP/PP/ASR/DRP', 236632, '10:50', 236678, '12:40', 'MOTORISTA A'], ['10', 'DRP/PP/REFORÇO/DRP', 236678, '14:10', 236694, '15:10', 'MOTORISTA A'],
  ['22', 'DRP/PP/ASR/DRP', 236694, '5:00', 236717, '6:40', 'MOTORISTA A', ['35.523', 47.897, 236717, 307.49]], ['28', 'DRP/PP/ASR/DRP', 236717, '16:50', 236742, '18:00', 'MOTORISTA A', ['35.481', 40.382, 236718, 259.25]],
  ['30', 'DRP/EF/PNEU/DRP', 236742, '7:00', 236778, '15:00', 'MOTORISTA A'],
];
for (const [dia, destino, ks, hs, kc, hc, condutor, req] of mapa) {
  const data = `2026-04-${dia}`;
  const tid = B.inserir('viagens', { veiculo_id: dob, secretaria_id: EDU, data, destino, km_saida: ks, hora_saida: hs, km_chegada: kc, hora_chegada: hc, condutor, exemplo: 1 }, senEdu);
  if (req) B.inserir('abastecimentos', { veiculo_id: dob, secretaria_id: EDU, viagem_id: tid, data, talao: req[0], talao_num: U.soDigitos(req[0]), combustivel: 'G', litros: req[1], hodometro: req[2], valor: req[3], operador: senEdu.nome, exemplo: 1 }, senEdu);
}
B.inserir('manutencoes', { veiculo_id: dob, secretaria_id: EDU, data: '2026-04-30', km: 236760, tipo: 'Troca de pneu', descricao: 'EXEMPLO: troca de pneu na borracharia', fornecedor: 'Borracharia Exemplo', valor: 380, exemplo: 1 }, senEdu);
B.inserir('manutencoes', { veiculo_id: dob, secretaria_id: EDU, data: '2026-03-15', km: 228900, tipo: 'Troca de óleo', descricao: 'EXEMPLO: óleo 5W30 + filtro', valor: 210, exemplo: 1 }, senEdu);
// viagens recentes do ônibus com problemas DE PROPÓSITO, para os alertas do Painel aparecerem
const oni = B.get("SELECT id FROM veiculos WHERE placa='EXE1A23'").id;
const diaAtras = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
for (const [n, ks, kc] of [[5, 98200, 98260], [4, 98260, 98320], [3, 98335, 98390], [1, 98390, null]]) {
  B.inserir('viagens', { veiculo_id: oni, secretaria_id: EDU, data: diaAtras(n), destino: 'ROTA ESCOLAR EXEMPLO', km_saida: ks, hora_saida: '6:00', km_chegada: kc, hora_chegada: kc ? '8:10' : '', condutor: 'MOTORISTA EXEMPLO', exemplo: 1 }, senEdu);
}
B.inserir('manutencoes', { veiculo_id: oni, secretaria_id: EDU, data: diaAtras(60), km: 83600, tipo: 'Troca de óleo', descricao: 'EXEMPLO', valor: 900, exemplo: 1 }, senEdu);
B.run("INSERT INTO solicitacoes (nome,login,secretaria_id,funcao,criado_em) VALUES ('Motorista Exemplo','motorista.ex',?, 'Motorista', ?)", EDU, U.agora());
// condutores e autorização DE EXEMPLO (nomes e CNHs inventados)
B.run("UPDATE secretarias SET secretario_nome='Secretária Exemplo da Silva', secretario_cargo='Secretária Municipal de Educação' WHERE id=?", EDU);
const ano = U.hoje().slice(0, 4);
const c1 = B.inserir('condutores', { nome: 'Motorista Exemplo Borges', cnh_numero: '00000000001', cnh_categoria: 'D', cnh_validade: `${Number(ano) + 3}-06-30`, secretaria_id: EDU, exemplo: 1 }, senEdu);
B.inserir('condutores', { nome: 'Motorista Exemplo Vencido', cnh_numero: '00000000002', cnh_categoria: 'B', cnh_validade: diaAtras(20), secretaria_id: EDU, exemplo: 1 }, senEdu);
const aut = B.inserir('autorizacoes', { condutor_id: c1, secretaria_id: EDU, data_inicio: `${ano}-01-02`, data_fim: `${ano}-12-31`, data_emissao: `${ano}-01-02`, autorizante_nome: 'Secretária Exemplo da Silva', autorizante_cargo: 'Secretária Municipal de Educação', exemplo: 1 }, senEdu);
for (const p of ['MPS5182', 'EXE1A23']) B.run('INSERT INTO autorizacao_veiculos (autorizacao_id, veiculo_id) VALUES (?, (SELECT id FROM veiculos WHERE placa=?))', aut, p);
console.log('Banco de exemplo criado em', pasta, '— senha de todos:', SENHA);
