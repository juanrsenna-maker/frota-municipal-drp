'use strict';
// Peças comuns das páginas: respostas HTTP, layout (barra lateral cor de asfalto), placas Mercosul, mensagens.
const fs = require('node:fs');
const path = require('node:path');
const U = require('./util');
const B = require('./banco');
const P = require('./permissoes');
const { esc } = U;

const CONFIG_ARQ = path.join(__dirname, '..', 'config.json');
const CONFIG = Object.assign({ porta: 8090, nome_orgao: 'Prefeitura Municipal de Dores do Rio Preto - ES', abrir_navegador: true },
  fs.existsSync(CONFIG_ARQ) ? JSON.parse(fs.readFileSync(CONFIG_ARQ, 'utf8')) : {});
if (process.env.FROTA_PORTA) CONFIG.porta = Number(process.env.FROTA_PORTA);
const VERSAO = '1.2.0';

// ------------------------------------------------------------------ HTTP
const CABECALHOS = {
  'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; form-action 'self'; frame-ancestors 'self'",
};
function enviar(res, status, corpo, tipo = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(status, Object.assign({ 'Content-Type': tipo }, CABECALHOS, extra));
  res.end(corpo);
}
const redirecionar = (res, url, extra = {}) => { res.writeHead(303, Object.assign({ Location: url }, extra)); res.end(); };
function lerCorpo(req, limite = 3e6) {
  return new Promise((ok, erro) => {
    const partes = []; let tam = 0;
    req.on('data', (c) => { tam += c.length; if (tam > limite) { erro(new Error('Envio muito grande')); req.destroy(); } else partes.push(c); });
    req.on('end', () => ok(Buffer.concat(partes).toString('utf8')));
    req.on('error', erro);
  });
}
function cookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach((p) => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return o;
}
function csv(res, nome, linhas) {
  const txt = '﻿' + linhas.map((l) => l.map((v) => {
    const s = String(v ?? '');
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(';')).join('\r\n');
  enviar(res, 200, txt, 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="${nome}"` });
}

// mensagens de uma página para a próxima (aparecem como aviso flutuante)
const flashes = new Map();
function flash(req, tipo, texto) { if (req.sessao) flashes.set(req.sessao.token, { tipo, texto }); }

// ------------------------------------------------------------------ escopo (qual secretaria o usuário está vendo)
// Júnior e Sênior: sempre a própria secretaria. Master: "central" (todas) ou uma secretaria escolhida.
function definirEscopo(req) {
  const u = req.usuario;
  if (P.ehMaster(u)) {
    const e = req.sessao.escopo;
    const sec = e && e !== 'central' ? B.get('SELECT id FROM secretarias WHERE id=? AND excluido_em IS NULL', Number(e)) : null;
    req.escopo = sec ? sec.id : 'central';
  } else req.escopo = u.secretaria_id || 'nenhuma';
}
// trecho SQL que limita as consultas ao escopo — use sempre nas listas
function filtroEscopo(req, col = 'secretaria_id') {
  if (req.escopo === 'central') return { sql: '1=1', p: [] };
  return { sql: `${col}=?`, p: [req.escopo === 'nenhuma' ? -1 : req.escopo] };
}
const secretarias = () => B.all('SELECT * FROM secretarias WHERE excluido_em IS NULL ORDER BY nome COLLATE NOCASE');
const nomeSec = (id) => (id ? (B.get('SELECT nome FROM secretarias WHERE id=?', id) || {}).nome || '—' : '—');
const tituloEscopo = (req) => (req.escopo === 'central' ? 'Todas as secretarias' : req.escopo === 'nenhuma' ? 'Sem secretaria' : nomeSec(req.escopo));

// ------------------------------------------------------------------ peças visuais
const ICONES = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h8"/>',
  fuel: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12"/><path d="M14 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/><path d="M7 7h4v3H7z"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  doc: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  check: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
  car: '<path d="M5 16v-5l2.2-5h9.6L19 11v5M5 16h14M5 16v2.5M19 16v2.5M3.5 11h17"/><circle cx="8" cy="13.5" r=".9"/><circle cx="16" cy="13.5" r=".9"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  building: '<path d="M4 21V7l8-4 8 4v14M2 21h20"/><path d="M9 21v-5h6v5M8 10h.01M12 10h.01M16 10h.01"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  disk: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>',
  idcard: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16a3.5 3.5 0 0 1 6.4 0M14 10h4M14 13.5h4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
  out: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3"/>',
};
const icone = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONES[k] || ''}</svg>`;
const placa = (p, tam) => `<span class="plate ${tam || ''}"><b>BRASIL</b><span>${esc(U.normPlaca(p))}</span></span>`;
const CARRO_SVG = '<svg class="car-ph" viewBox="0 0 150 100" aria-hidden="true"><rect class="h" width="150" height="100"/><path class="b" d="M16 74V56q0-5 4-8l18-15q5-4 11-4h52q9 0 14 7l12 18q4 5 4 11v9z"/><path class="w" d="M44 50l12-13q3-3 7-3h17v16zM86 34h16q5 0 8 4l8 12H86z"/><circle class="t" cx="45" cy="75" r="11"/><circle class="h" cx="45" cy="75" r="4.5"/><circle class="t" cx="112" cy="75" r="11"/><circle class="h" cx="112" cy="75" r="4.5"/></svg>';
const fotoVeic = (v) => (v && v.tem_foto ? `<img src="/veiculos/${v.id}/foto?v=${esc(String(v.atualizado_em || v.criado_em || '').replace(/\D/g, ''))}" alt="Foto do ${esc(v.modelo || 'veículo')}" loading="lazy">` : CARRO_SVG);
const tagNivel = (n) => (n ? `<span class="lvl ${esc(n)}">${P.NOME_NIVEL[n] || ''}</span>` : '');
const iniciais = (nome) => esc((String(nome || '?').trim().split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('') || '?').toUpperCase());
const avatar = (nome) => `<span class="av" aria-hidden="true">${iniciais(nome)}</span>`;
const campoCsrf = (req) => `<input type="hidden" name="_csrf" value="${esc(req.sessao.csrf)}">`;
const opcoes = (lista, sel) => lista.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(t)}</option>`; }).join('');
const cabecalho = (req, titulo, lead, direita) => `<div class="pagehead"><div><span class="eyebrow">${esc(tituloEscopo(req))}</span><h2>${titulo}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}</div>${direita || ''}</div>`;
// botão de exclusão com motivo obrigatório (abre um pequeno formulário)
const botaoExcluir = (req, acao, rotulo = 'Excluir', pergunta = 'Motivo da exclusão') => `<details class="del"><summary class="btn small danger">${esc(rotulo)}</summary>
<form method="post" action="${esc(acao)}" class="del-form">${campoCsrf(req)}<label>${esc(pergunta)}<input name="motivo" required minlength="3" maxlength="200" placeholder="Ex.: lançado em duplicidade"></label>
<button class="btn small armed">Confirmar exclusão</button></form></details>`;

// ------------------------------------------------------------------ menu e página
const ABAS = [
  ['/', 'Painel', 'grid', () => true],
  ['/viagens', 'Viagens', 'route', () => true],
  ['/abastecimentos', 'Abastecimentos', 'fuel', () => true],
  ['/manutencoes', 'Manutenções', 'wrench', () => true],
  ['/relatorios', 'Relatórios', 'doc', () => true],
  ['/importar', 'Importar planilha', 'upload', (u) => P.ehSenior(u)],
  ['/conferencia', 'Conferência do posto', 'check', (u) => P.ehSenior(u)],
  ['/veiculos', 'Veículos', 'car', (u) => P.ehSenior(u)],
  ['/condutores', 'Condutores', 'idcard', (u) => P.ehSenior(u)],
  ['/usuarios', 'Usuários', 'users', (u) => P.ehSenior(u)],
  ['/secretarias', 'Secretarias', 'building', (u) => P.ehMaster(u)],
  ['/auditoria', 'Auditoria', 'shield', (u) => P.ehMaster(u)],
  ['/backup', 'Cópias de segurança', 'disk', (u) => P.ehMaster(u)],
];
const EM_BREVE = new Set([]);

function pagina(req, ativo, titulo, corpo) {
  const u = req.usuario;
  let msg = '';
  if (req.sessao && flashes.has(req.sessao.token)) {
    const f = flashes.get(req.sessao.token); flashes.delete(req.sessao.token);
    msg = `<div class="toast ${esc(f.tipo)}" role="status">${f.texto}</div>`;
  }
  const nav = ABAS.filter((a) => a[3](u)).map(([href, nome, ic]) =>
    `<a href="${href}" ${href === ativo ? 'aria-current="page"' : ''}>${icone(ic)}<span>${nome}</span>${EM_BREVE.has(href) ? '<em class="soon">em breve</em>' : ''}</a>`).join('');
  const seletor = P.ehMaster(u) ? `<form class="scope" method="post" action="/escopo">${campoCsrf(req)}<label for="escopoSel">Programa</label>
<select id="escopoSel" name="escopo" data-autoenvio>${opcoes([['central', 'Central · todas as secretarias'], ...secretarias().map((s) => [s.id, s.nome])], req.escopo)}</select><noscript><button class="btn small">Ir</button></noscript></form>` : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)} · Frota Municipal DRP</title><link rel="stylesheet" href="/static/estilo.css?v=${VERSAO}"><link rel="icon" href="/static/icone.svg" type="image/svg+xml"></head><body>
<div class="app">
<aside class="side">
  <a class="brand" href="/"><span class="brand-mark" aria-hidden="true">DRP</span><div><div class="brand-name">Frota Municipal</div><div class="brand-sub">Dores do Rio Preto · ES</div></div></a>
  ${seletor}
  <nav class="nav" aria-label="Seções">${nav}</nav>
  <div class="userchip">${avatar(u.nome)}<div class="uc-txt"><strong>${esc(u.nome)}</strong><div class="uc-sub">${tagNivel(u.nivel)} ${esc(P.ehMaster(u) ? 'Todas' : nomeSec(u.secretaria_id))}</div>
  <div class="uc-links"><a href="/senha">${icone('key')}Senha</a><a href="/sair">${icone('out')}Sair</a></div></div></div>
</aside>
<main class="main"><div class="wrap">${req.escopo === 'nenhuma' ? '<div class="notice">Seu usuário ainda não está ligado a uma secretaria. Peça a um usuário Master para definir.</div>' : ''}${corpo}</div></main>
</div>${msg}
<script src="/static/app.js?v=${VERSAO}"></script></body></html>`;
}

// tela solta (login, troca de senha, pedido de acesso): fundo de estrada com o brasão
function telaSolta(titulo, corpo) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)} · Frota Municipal DRP</title><link rel="stylesheet" href="/static/estilo.css?v=${VERSAO}"><link rel="icon" href="/static/icone.svg" type="image/svg+xml"></head>
<body class="solo"><div class="solo-wrap">
<section class="solo-hero" aria-hidden="true"><img src="/static/brasao.png" alt=""><div class="solo-title">Frota<br>Municipal</div>
<div class="solo-sub">${esc(CONFIG.nome_orgao)}</div><div class="road"><i></i></div></section>
<section class="solo-card">${corpo}</section></div><script src="/static/app.js?v=${VERSAO}"></script></body></html>`;
}

function negar(req, res, texto) {
  return enviar(res, 403, pagina(req, '', 'Sem permissão', `<div class="gate"><span class="eyebrow">Acesso</span><h2>Sem permissão</h2><p>${esc(texto || 'Seu nível de acesso não permite esta ação.')}</p><p><a class="btn" href="/">Voltar ao painel</a></p></div>`));
}

module.exports = {
  CONFIG, VERSAO, enviar, redirecionar, lerCorpo, cookies, csv, flash, definirEscopo, filtroEscopo, secretarias, nomeSec, tituloEscopo,
  icone, placa, fotoVeic, CARRO_SVG, tagNivel, avatar, campoCsrf, opcoes, cabecalho, botaoExcluir, pagina, telaSolta, negar, EM_BREVE, ABAS,
};
