'use strict';
// Banco de dados SQLite da Frota Municipal (arquivo dados/frota.db)
// Regra: nada é apagado de verdade. Exclusão = marcar excluido_em/por + motivo, sempre com registro na auditoria.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const U = require('./util');

const PASTA_DADOS = process.env.FROTA_DADOS || path.join(__dirname, '..', 'dados');
const PASTA_BACKUP = path.join(PASTA_DADOS, 'backups');
const ARQ_DB = path.join(PASTA_DADOS, 'frota.db');
fs.mkdirSync(PASTA_BACKUP, { recursive: true });

const db = new DatabaseSync(ARQ_DB);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

// campos comuns de quem lançou / alterou / excluiu
const RASTRO = `criado_por INTEGER, criado_em TEXT, atualizado_por INTEGER, atualizado_em TEXT,
  excluido_por INTEGER, excluido_em TEXT, motivo_exclusao TEXT, exemplo INTEGER DEFAULT 0`;

db.exec(`
CREATE TABLE IF NOT EXISTS secretarias (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, responsavel TEXT, ${RASTRO});
CREATE UNIQUE INDEX IF NOT EXISTS ux_sec_nome ON secretarias(nome) WHERE excluido_em IS NULL;

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, funcao TEXT,
  nivel TEXT NOT NULL CHECK (nivel IN ('junior','senior','master')),
  secretaria_id INTEGER REFERENCES secretarias(id),
  sal TEXT NOT NULL, hash TEXT NOT NULL, trocar_senha INTEGER DEFAULT 1, ativo INTEGER DEFAULT 1,
  proprietario INTEGER DEFAULT 0, ultimo_acesso TEXT,
  criado_por INTEGER, criado_em TEXT, atualizado_por INTEGER, atualizado_em TEXT);

CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, csrf TEXT NOT NULL, expira TEXT NOT NULL, escopo TEXT DEFAULT 'central');

CREATE TABLE IF NOT EXISTS solicitacoes (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, login TEXT NOT NULL, secretaria_id INTEGER, funcao TEXT,
  situacao TEXT DEFAULT 'pendente' CHECK (situacao IN ('pendente','aprovada','recusada')),
  criado_em TEXT, resolvido_por INTEGER, resolvido_em TEXT);

CREATE TABLE IF NOT EXISTS veiculos (
  id INTEGER PRIMARY KEY, placa TEXT NOT NULL, modelo TEXT NOT NULL, ano TEXT, chassi TEXT, renavam TEXT,
  secretaria_id INTEGER NOT NULL REFERENCES secretarias(id),
  combustivel TEXT DEFAULT 'Flex', km_inicial INTEGER DEFAULT 0, consumo_ref REAL, intervalo_oleo INTEGER DEFAULT 10000,
  foto TEXT, ${RASTRO});
CREATE UNIQUE INDEX IF NOT EXISTS ux_placa ON veiculos(placa) WHERE excluido_em IS NULL;

CREATE TABLE IF NOT EXISTS viagens (
  id INTEGER PRIMARY KEY, veiculo_id INTEGER NOT NULL REFERENCES veiculos(id), secretaria_id INTEGER NOT NULL,
  data TEXT NOT NULL, destino TEXT NOT NULL, km_saida INTEGER NOT NULL, hora_saida TEXT,
  km_chegada INTEGER, hora_chegada TEXT, condutor TEXT, obs TEXT, ${RASTRO},
  CHECK (km_chegada IS NULL OR km_chegada >= km_saida));
CREATE INDEX IF NOT EXISTS ix_viagens_veic ON viagens(veiculo_id, data);

CREATE TABLE IF NOT EXISTS abastecimentos (
  id INTEGER PRIMARY KEY, veiculo_id INTEGER NOT NULL REFERENCES veiculos(id), secretaria_id INTEGER NOT NULL,
  viagem_id INTEGER REFERENCES viagens(id), data TEXT NOT NULL, talao TEXT NOT NULL, talao_num TEXT NOT NULL,
  combustivel TEXT CHECK (combustivel IN ('A','G','D')), litros REAL NOT NULL, hodometro INTEGER, valor REAL,
  posto TEXT, operador TEXT, obs TEXT, ${RASTRO});
CREATE UNIQUE INDEX IF NOT EXISTS ux_talao ON abastecimentos(talao_num) WHERE excluido_em IS NULL;
CREATE INDEX IF NOT EXISTS ix_abast_veic ON abastecimentos(veiculo_id, data);

CREATE TABLE IF NOT EXISTS manutencoes (
  id INTEGER PRIMARY KEY, veiculo_id INTEGER NOT NULL REFERENCES veiculos(id), secretaria_id INTEGER NOT NULL,
  data TEXT NOT NULL, km INTEGER, tipo TEXT NOT NULL, descricao TEXT, fornecedor TEXT, nf TEXT, valor REAL, ${RASTRO});
CREATE INDEX IF NOT EXISTS ix_manut_veic ON manutencoes(veiculo_id, data);

CREATE TABLE IF NOT EXISTS importacoes (
  id INTEGER PRIMARY KEY, nome TEXT, secretaria_id INTEGER, periodo_ini TEXT, periodo_fim TEXT, arquivo TEXT, ${RASTRO});
CREATE TABLE IF NOT EXISTS importacao_linhas (
  id INTEGER PRIMARY KEY, importacao_id INTEGER NOT NULL REFERENCES importacoes(id),
  data TEXT, placa TEXT, combustivel TEXT, litros REAL, valor REAL, km INTEGER);

CREATE TABLE IF NOT EXISTS condutores (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, cnh_numero TEXT NOT NULL, cnh_categoria TEXT, cnh_validade TEXT NOT NULL,
  secretaria_id INTEGER NOT NULL REFERENCES secretarias(id), ativo INTEGER DEFAULT 1, ${RASTRO});
CREATE UNIQUE INDEX IF NOT EXISTS ux_cnh ON condutores(cnh_numero) WHERE excluido_em IS NULL;

CREATE TABLE IF NOT EXISTS autorizacoes (
  id INTEGER PRIMARY KEY, condutor_id INTEGER NOT NULL REFERENCES condutores(id), secretaria_id INTEGER NOT NULL,
  data_inicio TEXT NOT NULL, data_fim TEXT NOT NULL, data_emissao TEXT NOT NULL,
  autorizante_nome TEXT, autorizante_cargo TEXT, revogada_em TEXT, revogada_por INTEGER, motivo_revogacao TEXT, ${RASTRO},
  CHECK (data_fim >= data_inicio));
CREATE TABLE IF NOT EXISTS autorizacao_veiculos (
  autorizacao_id INTEGER NOT NULL REFERENCES autorizacoes(id), veiculo_id INTEGER NOT NULL REFERENCES veiculos(id), PRIMARY KEY (autorizacao_id, veiculo_id));

CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY, quando TEXT, usuario_id INTEGER, usuario_login TEXT, acao TEXT,
  tabela TEXT, registro_id INTEGER, antes TEXT, depois TEXT, motivo TEXT);
CREATE TABLE IF NOT EXISTS tentativas_login (login TEXT PRIMARY KEY, falhas INTEGER, bloqueado_ate TEXT);
CREATE TABLE IF NOT EXISTS configuracoes (chave TEXT PRIMARY KEY, valor TEXT);
`);

// colunas novas (Etapa 6): acrescentadas sem mexer nos dados existentes
function colunaNova(tabela, coluna, tipo) {
  if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
}
for (const [c, t] of [['hora', 'TEXT'], ['cupom', 'TEXT'], ['descricao', 'TEXT'], ['unidade', 'TEXT'], ['preco', 'REAL'], ['valor_bruto', 'REAL'], ['desconto', 'REAL']]) colunaNova('importacao_linhas', c, t);
for (const [c, t] of [['formato', 'TEXT'], ['cliente', 'TEXT'], ['total_conferido', 'INTEGER']]) colunaNova('importacoes', c, t);
// dados do Termo de Autorização (quem assina e rodapé), por secretaria
colunaNova('autorizacoes', 'todos_veiculos', 'INTEGER DEFAULT 0'); // autorização sem vincular placas: vale para todos os veículos da secretaria
for (const [c, t] of [['secretario_nome', 'TEXT'], ['secretario_cargo', 'TEXT'], ['rodape', 'TEXT'], ['timbre', 'TEXT']]) colunaNova('secretarias', c, t);
db.exec('CREATE INDEX IF NOT EXISTS ix_implin_cupom ON importacao_linhas(cupom); CREATE INDEX IF NOT EXISTS ix_implin_placa ON importacao_linhas(placa, data);');

const all = (sql, ...p) => db.prepare(sql).all(...p);
const get = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------------------------------------------------------------- auditoria
const semFoto = (o) => { if (!o) return o; const c = { ...o }; if (c.foto) c.foto = '[foto]'; delete c.sal; delete c.hash; return c; };
function auditar(usuario, acao, tabela, registroId, antes, depois, motivo) {
  run('INSERT INTO auditoria (quando,usuario_id,usuario_login,acao,tabela,registro_id,antes,depois,motivo) VALUES (?,?,?,?,?,?,?,?,?)',
    U.agora(), (usuario && usuario.id) ?? null, (usuario && usuario.login) || '-', acao, tabela || null, registroId ?? null,
    antes ? JSON.stringify(semFoto(antes)) : null, depois ? JSON.stringify(semFoto(depois)) : null, motivo || null);
}

// ---------------------------------------------------------------- gravação com rastro e auditoria
const NOME_OK = /^[a-z_]+$/;
function inserir(tabela, dados, usuario, acao) {
  if (!NOME_OK.test(tabela)) throw new Error('tabela inválida');
  const d = { ...dados, criado_por: usuario ? usuario.id : null, criado_em: U.agora() };
  const cols = Object.keys(d).filter((c) => NOME_OK.test(c));
  const r = run(`INSERT INTO ${tabela} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map((c) => d[c] ?? null));
  const id = Number(r.lastInsertRowid);
  auditar(usuario, acao || 'incluiu', tabela, id, null, get(`SELECT * FROM ${tabela} WHERE id=?`, id));
  return id;
}
function atualizar(tabela, id, dados, usuario, acao) {
  if (!NOME_OK.test(tabela)) throw new Error('tabela inválida');
  const antes = get(`SELECT * FROM ${tabela} WHERE id=?`, id);
  if (!antes) throw new Error('registro não encontrado');
  const d = { ...dados, atualizado_por: usuario ? usuario.id : null, atualizado_em: U.agora() };
  const cols = Object.keys(d).filter((c) => NOME_OK.test(c) && c !== 'id');
  run(`UPDATE ${tabela} SET ${cols.map((c) => c + '=?').join(',')} WHERE id=?`, ...cols.map((c) => d[c] ?? null), id);
  auditar(usuario, acao || 'alterou', tabela, id, antes, get(`SELECT * FROM ${tabela} WHERE id=?`, id));
}
function excluir(tabela, id, usuario, motivo) {
  if (!NOME_OK.test(tabela)) throw new Error('tabela inválida');
  const antes = get(`SELECT * FROM ${tabela} WHERE id=? AND excluido_em IS NULL`, id);
  if (!antes) throw new Error('registro não encontrado');
  run(`UPDATE ${tabela} SET excluido_por=?, excluido_em=?, motivo_exclusao=? WHERE id=?`, usuario ? usuario.id : null, U.agora(), motivo || '', id);
  auditar(usuario, 'excluiu', tabela, id, antes, null, motivo);
}

// ---------------------------------------------------------------- carga inicial
(function seed() {
  if (!get('SELECT id FROM secretarias LIMIT 1')) {
    run('INSERT INTO secretarias (nome, responsavel, criado_em) VALUES (?,?,?)', 'Secretaria Municipal de Educação', '', U.agora());
  }
  if (!get('SELECT id FROM usuarios LIMIT 1')) {
    const { sal, hash } = U.hashSenha('admin');
    run("INSERT INTO usuarios (login,nome,funcao,nivel,sal,hash,trocar_senha,proprietario,criado_em) VALUES ('admin','Administrador','Responsável pelo sistema','master',?,?,1,1,?)", sal, hash, U.agora());
  }
})();

// timbre e rodapé da SEME (modelo do Termo de Autorização) para a Secretaria de Educação, se ainda não preenchidos
run(`UPDATE secretarias SET timbre='timbre-seme.png', rodape=? WHERE nome LIKE 'Secretaria Municipal de Educa%' AND timbre IS NULL`,
  'Avenida Firmino Dias, nº 438 – Centro – Dores do Rio Preto – ES – CEP 29.580-000\nE-mail: educacao@pmdrp.es.gov.br – Tel. (28) 3559-1506');

// ---------------------------------------------------------------- backup automático (cópia íntegra do banco)
function backup(motivo) {
  const d = new Date();
  const nome = `frota_${U.hoje().replace(/-/g, '')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${motivo ? '_' + motivo : ''}.db`;
  const destino = path.join(PASTA_BACKUP, nome);
  if (fs.existsSync(destino)) fs.unlinkSync(destino);
  db.exec(`VACUUM INTO '${destino.replace(/'/g, "''")}'`);
  const arqs = fs.readdirSync(PASTA_BACKUP).filter((f) => /^frota_.*\.db$/.test(f)).sort();
  while (arqs.length > 60) fs.unlinkSync(path.join(PASTA_BACKUP, arqs.shift()));
  return destino;
}
const listarBackups = () => fs.readdirSync(PASTA_BACKUP).filter((f) => /^frota_.*\.db$/.test(f)).sort().reverse()
  .map((f) => ({ nome: f, tamanho: fs.statSync(path.join(PASTA_BACKUP, f)).size }));

function config(chave, valor) {
  if (valor === undefined) { const r = get('SELECT valor FROM configuracoes WHERE chave=?', chave); return r ? r.valor : null; }
  run('INSERT INTO configuracoes (chave, valor) VALUES (?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor', chave, String(valor));
}

module.exports = { db, all, get, run, tx, auditar, inserir, atualizar, excluir, backup, listarBackups, config, ARQ_DB, PASTA_DADOS, PASTA_BACKUP };
