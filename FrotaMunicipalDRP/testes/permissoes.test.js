'use strict';
// Tabela de permissões (docs/ESPECIFICACAO.md, seção 2) conferida regra por regra.
const test = require('node:test');
const assert = require('node:assert/strict');
const { pode } = require('../app/permissoes');

const EDU = 1, SAU = 2;
const jun = { id: 10, nivel: 'junior', secretaria_id: EDU, ativo: 1 };
const sen = { id: 20, nivel: 'senior', secretaria_id: EDU, ativo: 1 };
const mas = { id: 30, nivel: 'master', secretaria_id: null, ativo: 1 };
const dono = { id: 1, nivel: 'master', secretaria_id: null, ativo: 1, proprietario: 1 };
const off = { ...sen, id: 21, ativo: 0 };
const lanc = (criado_por, sec = EDU) => ({ id: 99, criado_por, secretaria_id: sec });

test('usuário desativado não pode nada', () => {
  for (const a of ['ver', 'lancar', 'gerir_veiculos', 'ver_usuarios']) assert.equal(pode(off, a, EDU), false, a);
});

test('ver e lançar: só na própria secretaria (Master em todas)', () => {
  assert.ok(pode(jun, 'lancar', EDU)); assert.ok(!pode(jun, 'lancar', SAU));
  assert.ok(pode(sen, 'ver', EDU)); assert.ok(!pode(sen, 'ver', SAU));
  assert.ok(pode(mas, 'lancar', SAU));
});

test('editar lançamento: Júnior só os próprios; Sênior qualquer da secretaria; Master qualquer', () => {
  assert.ok(pode(jun, 'editar_lancamento', lanc(jun.id)));
  assert.ok(!pode(jun, 'editar_lancamento', lanc(sen.id)));
  assert.ok(!pode(jun, 'editar_lancamento', lanc(jun.id, SAU)), 'nem o próprio, se for de outra secretaria');
  assert.ok(pode(sen, 'editar_lancamento', lanc(jun.id)));
  assert.ok(!pode(sen, 'editar_lancamento', lanc(jun.id, SAU)));
  assert.ok(pode(mas, 'editar_lancamento', lanc(jun.id, SAU)));
  assert.ok(!pode(mas, 'editar_lancamento', { ...lanc(1), excluido_em: '2026-11-11' }), 'excluído não se edita');
});

test('excluir lançamento: Júnior nunca; Sênior da secretaria; Master qualquer', () => {
  assert.ok(!pode(jun, 'excluir_lancamento', lanc(jun.id)));
  assert.ok(pode(sen, 'excluir_lancamento', lanc(jun.id)));
  assert.ok(!pode(sen, 'excluir_lancamento', lanc(jun.id, SAU)));
  assert.ok(pode(mas, 'excluir_lancamento', lanc(jun.id, SAU)));
});

test('veículos, conferência e importação: Sênior na secretaria, Master em todas', () => {
  for (const a of ['gerir_veiculos', 'conferencia', 'importar_lancamentos', 'gerir_condutores']) {
    assert.ok(!pode(jun, a, EDU), a); assert.ok(pode(sen, a, EDU), a); assert.ok(!pode(sen, a, SAU), a); assert.ok(pode(mas, a, SAU), a);
  }
});

test('criar usuário: Sênior só Júnior/Sênior da secretaria; Master qualquer; Júnior nunca', () => {
  assert.ok(!pode(jun, 'criar_usuario', { nivel: 'junior', secretaria_id: EDU }));
  assert.ok(pode(sen, 'criar_usuario', { nivel: 'senior', secretaria_id: EDU }));
  assert.ok(!pode(sen, 'criar_usuario', { nivel: 'junior', secretaria_id: SAU }));
  assert.ok(!pode(sen, 'criar_usuario', { nivel: 'master', secretaria_id: EDU }));
  assert.ok(pode(mas, 'criar_usuario', { nivel: 'master', secretaria_id: null }));
  assert.ok(!pode(mas, 'criar_usuario', { nivel: 'junior', secretaria_id: null }), 'Júnior precisa de secretaria');
});

test('gerir usuário: ninguém mexe em si mesmo nem no proprietário', () => {
  assert.ok(pode(sen, 'gerir_usuario', jun));
  assert.ok(!pode(sen, 'gerir_usuario', sen));
  assert.ok(!pode(sen, 'gerir_usuario', { ...jun, secretaria_id: SAU }));
  assert.ok(!pode(sen, 'gerir_usuario', mas));
  assert.ok(pode(mas, 'gerir_usuario', sen));
  assert.ok(!pode(mas, 'gerir_usuario', dono));
  assert.ok(!pode(jun, 'gerir_usuario', { ...jun, id: 11 }));
});

test('secretarias, painel central, backup e auditoria: só Master', () => {
  for (const a of ['gerir_secretarias', 'painel_central', 'backup', 'auditoria']) {
    assert.ok(!pode(jun, a), a); assert.ok(!pode(sen, a), a); assert.ok(pode(mas, a), a);
  }
});
