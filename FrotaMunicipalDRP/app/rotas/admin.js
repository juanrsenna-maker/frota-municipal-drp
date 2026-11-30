'use strict';
// Administração (só Master): cópias de segurança e histórico de alterações (auditoria).
const fs = require('node:fs');
const path = require('node:path');
const U = require('../util');
const B = require('../banco');
const W = require('../web');
const P = require('../permissoes');
const { esc } = U;

const voltar = (req, res, url, tipo, msg) => { W.flash(req, tipo, msg); W.redirecionar(res, url); };
const tamanho = (b) => (b > 1048576 ? U.n1(b / 1048576) + ' MB' : U.n0(Math.max(1, b / 1024)) + ' KB');
// "frota_20261112_0930_manual.db" -> "12/11/2026 09:30 · manual"
function quando(nome) {
  const m = nome.match(/^frota_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(?:_(\w+))?\.db$/);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}${m[6] ? ' · ' + ({ inicio: 'ao iniciar o sistema', manual: 'feita à mão' }[m[6]] || m[6]) : ' · automática (24 h)'}` : nome;
}

const NOME_TABELA = { viagens: 'Viagem', abastecimentos: 'Talão', manutencoes: 'Manutenção', veiculos: 'Veículo', usuarios: 'Usuário', secretarias: 'Secretaria', importacoes: 'Relatório do posto', solicitacoes: 'Pedido de acesso' };
const IGNORAR = new Set(['atualizado_em', 'atualizado_por', 'criado_em', 'criado_por', 'id']);
// o que mudou numa alteração: "km_chegada: 236.600 → 236.611"
function mudancas(a) {
  try {
    const antes = a.antes ? JSON.parse(a.antes) : null, depois = a.depois ? JSON.parse(a.depois) : null;
    if (antes && depois) {
      return Object.keys(depois).filter((k) => !IGNORAR.has(k) && String(antes[k] ?? '') !== String(depois[k] ?? ''))
        .map((k) => `${k.replace(/_/g, ' ')}: ${antes[k] ?? '—'} → ${depois[k] ?? '—'}`).join('; ');
    }
    const r = depois || antes;
    if (!r) return '';
    return ['placa', 'destino', 'data', 'talao', 'litros', 'valor', 'nome', 'login', 'tipo'].filter((k) => r[k] !== undefined && r[k] !== null && r[k] !== '').map((k) => `${k}: ${r[k]}`).join(' · ');
  } catch { return ''; }
}

module.exports = (rota) => {
  // ---------------------------------------------------------------- cópias de segurança
  rota('GET', '/backup', false, (req, res) => {
    if (!P.pode(req.usuario, 'backup')) return W.negar(req, res);
    const lista = B.listarBackups();
    const tamDb = fs.existsSync(B.ARQ_DB) ? fs.statSync(B.ARQ_DB).size : 0;
    const h = `${W.cabecalho(req, 'Cópias de segurança', 'O sistema copia o banco de dados sozinho ao iniciar e a cada 24 horas, guardando as 60 cópias mais recentes. Aqui você faz uma cópia na hora e baixa qualquer uma delas.')}
<div class="kpis"><div class="kpi"><div class="k">Banco atual</div><div class="v">${tamanho(tamDb)}</div><div class="s">dados\\frota.db</div></div>
<div class="kpi"><div class="k">Cópias guardadas</div><div class="v">${lista.length}</div><div class="s">em dados\\backups</div></div>
<div class="kpi"><div class="k">Última cópia</div><div class="v" style="font-size:18px">${lista[0] ? esc(quando(lista[0].nome).split(' · ')[0]) : '—'}</div><div class="s">${lista[0] ? esc(quando(lista[0].nome).split(' · ')[1] || '') : 'nenhuma ainda'}</div></div></div>
<section class="panel"><h3>Fazer uma cópia agora</h3><form method="post" action="/backup" class="row">${W.campoCsrf(req)}<button class="btn primary">Fazer cópia agora</button></form>
<p class="tiny muted">Recomendação: toda semana, baixe a cópia mais recente e guarde num pen drive ou em outro computador. Se o computador do sistema quebrar, é com ela que os dados voltam.</p></section>
<section><div class="tbl"><table><thead><tr><th>Cópia</th><th>Quando</th><th class="n">Tamanho</th><th></th></tr></thead><tbody>
${lista.length ? lista.map((b) => `<tr><td class="mono tiny">${esc(b.nome)}</td><td>${esc(quando(b.nome))}</td><td class="n">${tamanho(b.tamanho)}</td><td class="acts"><a class="btn small" href="/backup/${encodeURIComponent(b.nome)}">Baixar</a></td></tr>`).join('') : '<tr><td colspan="4" class="empty">Nenhuma cópia ainda.</td></tr>'}
</tbody></table></div></section>
<section class="panel"><h3>Como voltar uma cópia</h3><ol class="tiny">
<li>Feche a janela preta do sistema (isso desliga o sistema para todos).</li>
<li>Na pasta <b>dados</b>, mova o arquivo <b>frota.db</b> (e <b>frota.db-wal</b> / <b>frota.db-shm</b>, se existirem) para outra pasta, por segurança.</li>
<li>Copie a cópia escolhida para a pasta <b>dados</b> e renomeie para <b>frota.db</b>.</li>
<li>Abra de novo o <b>INICIAR_SISTEMA.bat</b>.</li></ol></section>`;
    W.enviar(res, 200, W.pagina(req, '/backup', 'Cópias de segurança', h));
  });

  rota('POST', '/backup', false, (req, res) => {
    if (!P.pode(req.usuario, 'backup')) return W.negar(req, res);
    const arq = B.backup('manual');
    B.auditar(req.usuario, 'fez cópia de segurança', null, null, null, null, path.basename(arq));
    voltar(req, res, '/backup', 'ok', `Cópia feita: <b>${esc(path.basename(arq))}</b>. Use "Baixar" para guardar fora do computador.`);
  });

  rota('GET', '/backup/:nome', false, (req, res, f, q, p) => {
    if (!P.pode(req.usuario, 'backup')) return W.negar(req, res);
    const b = B.listarBackups().find((x) => x.nome === p.nome); // só arquivos da lista (nada de caminhos)
    if (!b) return voltar(req, res, '/backup', 'erro', 'Cópia não encontrada.');
    B.auditar(req.usuario, 'baixou cópia de segurança', null, null, null, null, b.nome);
    W.enviar(res, 200, fs.readFileSync(path.join(B.PASTA_BACKUP, b.nome)), 'application/octet-stream', { 'Content-Disposition': `attachment; filename="${b.nome}"` });
  });

  // ---------------------------------------------------------------- auditoria
  rota('GET', '/auditoria', false, (req, res, f, q) => {
    if (!P.pode(req.usuario, 'auditoria')) return W.negar(req, res);
    const de = U.dataValida(q.get('de')) ? q.get('de') : (() => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10); })();
    const ate = U.dataValida(q.get('ate')) ? q.get('ate') : U.hoje();
    const quem = String(q.get('quem') || ''), tab = String(q.get('tab') || ''), soMud = q.get('mud') === '1';
    const cond = ['quando BETWEEN ? AND ?'], par = [de + ' 00:00:00', ate + ' 23:59:59'];
    if (quem) { cond.push('usuario_login=?'); par.push(quem); }
    if (tab && NOME_TABELA[tab]) { cond.push('tabela=?'); par.push(tab); }
    if (soMud) cond.push("acao IN ('alterou','excluiu','desvinculou da viagem','desvinculou da viagem excluída','mudou nível','mudou secretaria','desativou usuário','reativou usuário','redefiniu senha')");
    const lista = B.all(`SELECT * FROM auditoria WHERE ${cond.join(' AND ')} ORDER BY id DESC LIMIT 500`, ...par);
    const logins = B.all('SELECT DISTINCT usuario_login l FROM auditoria ORDER BY l').map((r) => r.l).filter(Boolean);
    const h = `${W.cabecalho(req, 'Auditoria', 'Quem fez o quê e quando: lançamentos, alterações (com o valor antes e depois), exclusões com motivo, entradas no sistema e relatórios gerados.')}
<form method="get" action="/auditoria" class="panel row">
  <div class="field"><label for="aDe">De</label><input type="date" id="aDe" name="de" value="${esc(de)}"></div>
  <div class="field"><label for="aAte">Até</label><input type="date" id="aAte" name="ate" value="${esc(ate)}"></div>
  <div class="field"><label for="aQuem">Usuário</label><select id="aQuem" name="quem"><option value="">Todos</option>${W.opcoes(logins, quem)}</select></div>
  <div class="field"><label for="aTab">Assunto</label><select id="aTab" name="tab"><option value="">Todos</option>${W.opcoes(Object.entries(NOME_TABELA), tab)}</select></div>
  <label class="btn ghost"><input type="checkbox" name="mud" value="1" ${soMud ? 'checked' : ''}> Só alterações e exclusões</label>
  <button class="btn primary">Filtrar</button></form>
<section><div class="tbl"><table><thead><tr><th>Quando</th><th>Usuário</th><th>Ação</th><th>Assunto</th><th>Detalhe</th></tr></thead><tbody>
${lista.length ? lista.map((a) => `<tr><td class="mono tiny">${U.fdataHora(a.quando)}</td><td>${esc(a.usuario_login)}</td><td><span class="pill ${/exclu/.test(a.acao) ? 'bad' : /alter|mudou|desativ|redefin|desvinc/.test(a.acao) ? 'warn' : 'neutral'}">${esc(a.acao)}</span></td>
<td class="tiny">${esc(NOME_TABELA[a.tabela] || '')}${a.registro_id ? ' nº ' + a.registro_id : ''}</td><td class="tiny">${esc(mudancas(a))}${a.motivo ? `<div><b>Motivo/obs.:</b> ${esc(a.motivo)}</div>` : ''}</td></tr>`).join('') : '<tr><td colspan="5" class="empty">Nada no período.</td></tr>'}
</tbody></table></div>${lista.length === 500 ? '<p class="tiny muted">Mostrando os 500 registros mais recentes. Use os filtros para ver mais antigos.</p>' : ''}</section>`;
    W.enviar(res, 200, W.pagina(req, '/auditoria', 'Auditoria', h));
  });
};
