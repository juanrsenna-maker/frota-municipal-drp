'use strict';
// Painel inicial: indicadores do mês, garagem e (Master, visão central) quadro por secretaria
const U = require('../util');
const B = require('../banco');
const W = require('../web');
const P = require('../permissoes');
const C = require('../consultas');
const A = require('../alertas');
const { esc } = U;

function totaisMes(filtro, mes) {
  const like = mes + '%';
  const km = B.get(`SELECT COALESCE(SUM(km_chegada-km_saida),0) km, COUNT(*) n FROM viagens WHERE ${C.ATIVO} AND km_chegada IS NOT NULL AND data LIKE ? AND ${filtro.sql}`, like, ...filtro.p);
  const ab = B.get(`SELECT COALESCE(SUM(valor),0) v, COALESCE(SUM(litros),0) l, COUNT(*) n FROM abastecimentos WHERE ${C.ATIVO} AND data LIKE ? AND ${filtro.sql}`, like, ...filtro.p);
  const man = B.get(`SELECT COALESCE(SUM(valor),0) v FROM manutencoes WHERE ${C.ATIVO} AND data LIKE ? AND ${filtro.sql}`, like, ...filtro.p);
  return { km: km.km, viagens: km.n, comb: ab.v, litros: ab.l, req: ab.n, man: man.v };
}

// gráfico de barras em SVG feito no servidor (sem bibliotecas)
function topoBonito(v) { const p = 10 ** Math.floor(Math.log10(v)); for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p; return v; }
function graficoKm(filtro, mes) {
  const [y, m] = mes.split('-').map(Number), nd = new Date(y, m, 0).getDate();
  const porDia = Array(nd).fill(0);
  for (const r of B.all(`SELECT data, SUM(km_chegada-km_saida) km FROM viagens WHERE ${C.ATIVO} AND km_chegada IS NOT NULL AND data LIKE ? AND ${filtro.sql} GROUP BY data`, mes + '%', ...filtro.p)) {
    porDia[Number(r.data.slice(8)) - 1] = r.km;
  }
  const mx = Math.max(...porDia), topo = mx > 0 ? topoBonito(mx) : 100;
  const W_ = 640, H = 210, pl = 44, pr = 6, pt = 12, pb = 26, iw = W_ - pl - pr, ih = H - pt - pb, bw = iw / nd;
  const hojeDia = mes === U.mesAtual() ? Number(U.hoje().slice(8)) : 0;
  let s = `<svg viewBox="0 0 ${W_} ${H}" role="img" aria-label="Km rodados por dia em ${U.nomeMes(mes)}">`;
  for (const fr of [0, 0.5, 1]) { const yy = pt + ih - fr * ih; s += `<line class="gl" x1="${pl}" x2="${W_ - pr}" y1="${yy}" y2="${yy}"/><text class="ax" x="${pl - 8}" y="${yy + 4}" text-anchor="end">${U.n0(topo * fr)}</text>`; }
  porDia.forEach((k, i) => {
    if (!k) return;
    const hh = Math.max(2, (k / topo) * ih);
    s += `<rect class="br${i + 1 === hojeDia ? ' today' : ''}" x="${(pl + i * bw + bw * 0.17).toFixed(1)}" y="${(pt + ih - hh).toFixed(1)}" width="${(bw * 0.66).toFixed(1)}" height="${hh.toFixed(1)}" rx="2"><title>${i + 1}/${m}: ${U.n0(k)} km</title></rect>`;
  });
  for (const d of [...new Set([1, 5, 10, 15, 20, 25, nd])]) s += `<text class="ax" x="${(pl + (d - 0.5) * bw).toFixed(1)}" y="${H - 8}" text-anchor="middle">${d}</text>`;
  const tot = porDia.reduce((a, b) => a + b, 0), dias = porDia.filter(Boolean).length;
  return `<div class="chart">${s}</svg></div><p class="tiny muted chart-legenda">${U.n0(tot)} km em ${dias} ${dias === 1 ? 'dia' : 'dias'} com viagem${dias ? ` · média de ${U.n0(tot / dias)} km por dia rodado` : ''}</p>`;
}

function cartaoVeiculo(req, v) {
  const o = C.infoOleo(v), ult = C.ultimaViagem(v);
  return `<article class="car"><div class="car-photo">${W.fotoVeic(v)}${W.placa(v.placa, 'lg')}${v.exemplo ? '<span class="ex-tag">exemplo</span>' : ''}</div><div class="car-body">
  <div><div class="car-model">${esc(v.modelo)}</div>${req.escopo === 'central' ? `<div class="tiny muted">${esc(W.nomeSec(v.secretaria_id))}</div>` : ''}</div>
  <div class="car-km"><span class="tiny muted">Km atual</span><strong class="mono">${U.n0(o.k)}</strong></div>
  <div class="oil"><div class="tiny"><span class="muted">Troca de óleo</span><span class="${o.nivel}-t">${o.falta <= 0 ? 'vencida há ' + U.n0(-o.falta) + ' km' : 'faltam ' + U.n0(o.falta) + ' km'}</span></div>
  <div class="bar ${o.nivel}"><i style="width:${(o.pct * 100).toFixed(0)}%"></i></div></div>
  <div class="tiny muted">${ult ? `Última viagem ${U.fdata(ult.data)} · ${esc(ult.destino)}` : 'Nenhuma viagem lançada'}</div></div></article>`;
}

module.exports = (rota) => {
  rota('GET', '/', false, (req, res, f0, q) => {
    const u = req.usuario, f = W.filtroEscopo(req), vs = C.veiculosDoEscopo(req);
    const mes = /^\d{4}-\d{2}$/.test(q.get('mes') || '') && q.get('mes') <= U.mesAtual() ? q.get('mes') : U.mesAtual();
    const t = totaisMes(f, mes);
    const al = A.alertas(vs).concat(require('../condutores').alertas(req)).sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'bad' ? -1 : 1));
    let h = `<div class="pagehead"><div><span class="eyebrow">${esc(W.tituloEscopo(req))} · ${U.nomeMes(mes)}</span><h2>Olá, ${esc(u.nome.split(' ')[0])}</h2></div>
    <div class="row"><form method="get" action="/" class="field"><label for="pMes">Mês</label><input type="month" id="pMes" name="mes" value="${esc(mes)}" max="${U.mesAtual()}" data-autoenvio></form>
    <a class="btn primary" href="/viagens">Lançar viagem</a><a class="btn" href="/abastecimentos">Lançar abastecimento</a></div></div>`;
    if (P.ehSenior(u)) {
      const pf = req.escopo === 'central' ? { sql: '1=1', p: [] } : { sql: 'secretaria_id=?', p: [req.escopo] };
      const n = B.get(`SELECT COUNT(*) n FROM solicitacoes WHERE situacao='pendente' AND ${pf.sql}`, ...pf.p).n;
      if (n) h += `<div class="notice"><strong>${n}</strong> ${n === 1 ? 'pedido de acesso aguarda' : 'pedidos de acesso aguardam'} aprovação. <a href="/usuarios">Ver pedidos</a></div>`;
    }
    h += `<div class="kpis">
      <div class="kpi"><div class="k">Veículos</div><div class="v">${vs.length}</div><div class="s">${U.n0(t.viagens)} viagens no mês</div></div>
      <div class="kpi"><div class="k">Km rodados</div><div class="v">${U.n0(t.km)}</div><div class="s">${t.litros ? U.n2(t.km / t.litros) + ' km/l de média' : 'pelos mapas de viagem'}</div></div>
      <div class="kpi"><div class="k">Combustível</div><div class="v">${U.brl(t.comb)}</div><div class="s">${U.n1(t.litros)} L em ${t.req} requisições</div></div>
      <div class="kpi"><div class="k">Manutenção</div><div class="v">${U.brl(t.man)}</div><div class="s">peças, óleo, pneus e serviços</div></div></div>
    <div class="split">
      <section class="panel"><div class="sechead"><h3>Km rodados por dia</h3><span class="tiny muted">${U.nomeMes(mes)}</span></div>${graficoKm(f, mes)}</section>
      <section class="panel"><div class="sechead"><h3>Alertas</h3>${al.length ? `<span class="pill ${al.some((a) => a.nivel === 'bad') ? 'bad' : 'warn'}">${al.length}</span>` : ''}</div>
      ${al.length ? `<ul class="alerts">${al.slice(0, 60).map((a) => `<li class="${a.nivel}">${a.v.placa ? W.placa(a.v.placa) : '<span class="pill neutral">condutor</span>'}<a href="${esc(a.link)}">${esc(a.texto)}</a></li>`).join('')}</ul>`
    : '<p class="muted">Nenhum alerta. Óleo em dia, km sem lacunas e talões sem repetição.</p>'}</section>
    </div>`;
    h += vs.length
      ? `<section><div class="sechead"><h3>Garagem</h3><span class="tiny muted">${vs.length} ${vs.length === 1 ? 'veículo' : 'veículos'}</span></div><div class="garage">${vs.map((v) => cartaoVeiculo(req, v)).join('')}</div></section>`
      : `<div class="panel empty">Nenhum veículo cadastrado${req.escopo === 'central' ? '' : ' nesta secretaria'}. ${P.ehSenior(u) ? 'Comece em <a href="/veiculos">Veículos</a>.' : 'Peça ao usuário Sênior da sua secretaria para cadastrar.'}</div>`;
    if (req.escopo === 'central') {
      const linhas = W.secretarias().map((s) => {
        const x = totaisMes({ sql: 'secretaria_id=?', p: [s.id] }, mes);
        const nv = B.get(`SELECT COUNT(*) n FROM veiculos WHERE ${C.ATIVO} AND secretaria_id=?`, s.id).n;
        return `<tr><td>${esc(s.nome)}</td><td class="n">${nv}</td><td class="n">${U.n0(x.km)}</td><td class="n">${U.n1(x.litros)}</td><td class="n">${U.brl(x.comb)}</td><td class="n">${U.brl(x.man)}</td></tr>`;
      }).join('');
      h += `<section><h3>Por secretaria · ${U.nomeMes(mes)}</h3><div class="tbl"><table><thead><tr><th>Secretaria</th><th class="n">Veículos</th><th class="n">Km no mês</th><th class="n">Litros</th><th class="n">Combustível</th><th class="n">Manutenção</th></tr></thead><tbody>${linhas}</tbody></table></div></section>`;
    }
    W.enviar(res, 200, W.pagina(req, '/', 'Painel', h));
  });

  // telas das próximas etapas
  for (const [href, nome] of W.ABAS.filter((a) => W.EM_BREVE.has(a[0])).map((a) => [a[0], a[1]])) {
    rota('GET', href, false, (req, res) => W.enviar(res, 200, W.pagina(req, href, nome,
      `${W.cabecalho(req, esc(nome))}<div class="panel empty"><p><strong>Em construção.</strong> Esta tela entra nas próximas etapas da Fase 1.</p></div>`)));
  }
};
