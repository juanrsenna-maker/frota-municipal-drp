'use strict';
// =====================================================================
//  FROTA MUNICIPAL DRP — controle de km, viagens e combustível
//  Prefeitura Municipal de Dores do Rio Preto - ES
//  Servidor web para intranet (Node.js puro, sem pacotes externos)
// =====================================================================
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const U = require('./util');
const B = require('./banco');
const W = require('./web');

// ------------------------------------------------------------------ rotas
// publico = true: abre sem login (entrar, pedir acesso). Todo o resto exige login,
// e a permissão de cada ação é conferida dentro da rota (app/permissoes.js).
const rotas = [];
function rota(metodo, padrao, publico, fn) {
  rotas.push({ metodo, publico, fn, re: new RegExp('^' + padrao.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '/?$') });
}
require('./rotas/conta')(rota);
require('./rotas/painel')(rota);
require('./rotas/cadastros')(rota);
require('./rotas/lancamentos')(rota);
require('./rotas/relatorios')(rota);
require('./rotas/conferencia')(rota);
require('./rotas/importar')(rota);
require('./rotas/admin')(rota);
require('./rotas/condutores')(rota);

// ------------------------------------------------------------------ sessão
const HORAS_SESSAO = 12;
const expiraEm = () => new Date(Date.now() + HORAS_SESSAO * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
function carregarSessao(req) {
  const t = W.cookies(req).sid;
  if (!t) return;
  const s = B.get('SELECT * FROM sessoes WHERE token=? AND expira>?', t, new Date().toISOString().replace('T', ' ').slice(0, 19));
  if (!s) return;
  const u = B.get('SELECT * FROM usuarios WHERE id=? AND ativo=1', s.usuario_id);
  if (!u) return;
  req.sessao = s; req.usuario = u;
  B.run('UPDATE sessoes SET expira=? WHERE token=?', expiraEm(), t);
  W.definirEscopo(req);
}

// ------------------------------------------------------------------ arquivos estáticos
const PUBLICO = path.join(__dirname, 'public');
const TIPOS = { '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const servidor = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://local');
    const caminho = decodeURIComponent(url.pathname);
    if (caminho.startsWith('/static/')) {
      const arq = path.join(PUBLICO, path.basename(caminho));
      if (!fs.existsSync(arq)) return W.enviar(res, 404, 'não encontrado', 'text/plain');
      return W.enviar(res, 200, fs.readFileSync(arq), TIPOS[path.extname(arq)] || 'application/octet-stream', { 'Cache-Control': 'max-age=300' });
    }
    if (caminho === '/favicon.ico') return W.redirecionar(res, '/static/icone.svg');
    carregarSessao(req);
    const r = rotas.find((x) => x.metodo === req.method && x.re.test(caminho));
    if (!r) {
      if (!req.usuario) return W.redirecionar(res, '/login');
      return W.enviar(res, 404, W.pagina(req, '', 'Não encontrado', '<div class="gate"><h2>Página não encontrada</h2><p><a class="btn" href="/">Voltar ao painel</a></p></div>'));
    }
    if (!r.publico) {
      if (!req.usuario) return W.redirecionar(res, '/login');
      if (req.usuario.trocar_senha && !['/senha', '/sair'].includes(caminho)) return W.redirecionar(res, '/senha');
    }
    let form = new URLSearchParams();
    if (req.method === 'POST') {
      form = new URLSearchParams(await W.lerCorpo(req, ['/conferencia/ler', '/importar/previa', '/importar/confirmar'].includes(caminho) ? 25e6 : 3e6));
      // proteção contra formulários enviados por outros sites
      if (req.sessao && form.get('_csrf') !== req.sessao.csrf) {
        return W.enviar(res, 403, W.pagina(req, '', 'Formulário expirado', '<div class="gate"><h2>Formulário expirado</h2><p>Recarregue a página e tente de novo.</p></div>'));
      }
    }
    await r.fn(req, res, form, url.searchParams, r.re.exec(caminho).groups || {});
  } catch (e) {
    console.error(new Date().toISOString(), req.method, req.url, e);
    if (!res.headersSent) W.enviar(res, 500, `<!doctype html><meta charset="utf-8"><h1>Erro interno</h1><p>${U.esc(e.message)}</p><p><a href="/">Voltar</a></p>`);
  }
});

function enderecosRede() {
  const r = [];
  for (const lista of Object.values(os.networkInterfaces())) for (const a of lista || []) if (a.family === 'IPv4' && !a.internal) r.push(a.address);
  return r;
}
const limparSessoes = () => B.run('DELETE FROM sessoes WHERE expira<?', new Date().toISOString().replace('T', ' ').slice(0, 19));

if (require.main === module) {
  try { B.backup('inicio'); } catch (e) { console.error('Falha no backup inicial:', e.message); }
  setInterval(() => { try { B.backup(); limparSessoes(); } catch (e) { console.error(e); } }, 24 * 3600e3);
  servidor.listen(W.CONFIG.porta, '0.0.0.0', () => {
    console.log('==============================================================');
    console.log('  FROTA MUNICIPAL DRP v' + W.VERSAO + ' — em funcionamento');
    console.log('==============================================================');
    console.log('  Neste computador:   http://localhost:' + W.CONFIG.porta);
    for (const ip of enderecosRede()) console.log('  Nos outros da rede: http://' + ip + ':' + W.CONFIG.porta);
    console.log('');
    console.log('  Mantenha esta janela aberta (pode minimizar).');
    console.log('  Para desligar o sistema, feche esta janela.');
    console.log('==============================================================');
    if (process.platform === 'win32' && W.CONFIG.abrir_navegador !== false && !process.env.FROTA_SEM_NAVEGADOR) {
      require('node:child_process').exec(`start "" http://localhost:${W.CONFIG.porta}`);
    }
  });
  servidor.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `\nA porta ${W.CONFIG.porta} já está em uso. O sistema já está aberto? Se precisar, altere a porta no arquivo config.json.` : e);
    process.exitCode = 1;
  });
}
module.exports = { servidor, expiraEm };
