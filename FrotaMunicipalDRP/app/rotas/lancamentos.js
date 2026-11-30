'use strict';
// Lançamentos: viagens (Controle Diário), requisições de combustível e manutenções.
// Júnior lança e edita só o que lançou; Sênior edita e exclui tudo da secretaria; Master tudo.
const U = require('../util');
const B = require('../banco');
const W = require('../web');
const P = require('../permissoes');
const C = require('../consultas');
const F = require('../frota');
const K = require('../condutores');
const { esc } = U;

const voltar = (req, res, url, tipo, msg) => { W.flash(req, tipo, msg); W.redirecionar(res, url); };
const mesValido = (m) => (/^\d{4}-\d{2}$/.test(String(m || '')) ? m : U.mesAtual());
const nomesUsuarios = () => new Map(B.all('SELECT id, nome FROM usuarios').map((u) => [u.id, u.nome]));
const ehTalaoDuplicado = (e) => /UNIQUE/i.test(String(e && e.message)) && /talao/i.test(String(e && e.message));
const qs = (o) => '?' + new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();

// campo de formulário com o valor atual
const campo = (F_, nome, rotulo, extra = '', classe = '') => `<div class="field ${classe}"><label for="f_${nome}">${rotulo}</label><input id="f_${nome}" name="${nome}" value="${esc(F_[nome])}" ${extra}></div>`;
const optsComb = (sel) => `<option value="">—</option>` + Object.entries(U.COMB).map(([k, l]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${k} · ${l}</option>`).join('');
const optsVeic = (vs, sel, vazio) => (vazio ? `<option value="">${esc(vazio)}</option>` : '') + vs.map((v) => `<option value="${v.id}" ${String(v.id) === String(sel) ? 'selected' : ''}>${esc(U.normPlaca(v.placa))} · ${esc(v.modelo)}</option>`).join('');
function avisos(erro, confirmar) {
  let h = '';
  if (erro) h += `<div class="notice bad">${esc(erro)}</div>`;
  if (confirmar) h += `<div class="notice"><strong>Confira antes de salvar:</strong> ${esc(confirmar)}<label class="confirma"><input type="checkbox" name="confirmar" value="1" form="formLanc"> Conferi e o valor está certo</label></div>`;
  return h;
}
const semVeiculos = (req) => `<div class="panel empty">Nenhum veículo cadastrado${req.escopo === 'central' ? '' : ' nesta secretaria'}. ${P.ehSenior(req.usuario) ? 'Comece em <a href="/veiculos">Veículos</a>.' : 'Peça ao usuário Sênior da sua secretaria para cadastrar.'}</div>`;
const cabVeiculo = (v) => `<div class="vehhead"><span class="thumb">${W.fotoVeic(v)}</span>${W.placa(v.placa)}<div><strong>${esc(v.modelo)}</strong><div class="tiny muted">${esc(W.nomeSec(v.secretaria_id))}${v.chassi ? ' · chassi ' + esc(v.chassi) : ''}</div></div></div>`;

// ================================================================ folha do Controle Diário (também usada nos relatórios)
function tabelaControle(req, v, mes, editavel) {
  const { linhas, tot, dist } = F.linhasControle(v, mes);
  const nomes = nomesUsuarios(), u = req.usuario;
  const volta = encodeURIComponent(`/viagens${qs({ v: v.id, mes })}`);
  const acoes = (t, a) => {
    const r = t || a, tipo = t ? 'viagens' : 'abastecimentos';
    let s = '';
    if (P.pode(u, 'editar_lancamento', r)) s += `<a class="btn small" href="${t ? `/viagens${qs({ v: v.id, mes, editar: t.id })}` : `/abastecimentos${qs({ mes: a.data.slice(0, 7), editar: a.id })}`}">Editar</a>`;
    if (P.pode(u, 'excluir_lancamento', r)) s += W.botaoExcluir(req, `/${tipo}/${r.id}/excluir?volta=${volta}`);
    return s;
  };
  const corpo = linhas.length ? linhas.map(({ t, a, data }) => `<tr title="Lançado por ${esc(nomes.get((t || a).criado_por) || '—')}">
<td class="mono">${U.fdata(data).slice(0, 5)}</td><td>${t ? esc(t.destino) : '<em class="muted">Abastecimento</em>'}</td>
<td class="n">${t ? U.n0(t.km_saida) : ''}</td><td class="mono">${t ? esc(t.hora_saida || '') : ''}</td>
<td class="n">${t && t.km_chegada !== null ? U.n0(t.km_chegada) : t ? '<span class="pill warn">aberta</span>' : ''}</td><td class="mono">${t ? esc(t.hora_chegada || '') : ''}</td>
<td>${t ? esc(t.condutor) : esc(a.operador || '')}</td>
<td class="mono fuel">${a ? esc(a.talao) : ''}</td><td class="fuel c">${a ? esc(a.combustivel) : ''}</td><td class="n fuel">${a ? U.n3(a.litros) : ''}</td><td class="n fuel">${a ? U.n0(a.hodometro) : ''}</td><td class="n fuel">${a ? U.n2(a.valor) : ''}</td>
<td class="tiny">${esc([t && t.obs, a && a.obs].filter(Boolean).join(' · '))}</td><td class="n">${t ? U.n0(dist(t)) : ''}</td><td class="mono">${t ? U.fmin(U.tempoViagem(t)) : ''}</td>
${editavel ? `<td class="acts">${acoes(t, a)}</td>` : ''}</tr>`).join('')
    : `<tr><td colspan="${editavel ? 16 : 15}" class="empty">Nenhum lançamento em ${U.nomeMes(mes).toLowerCase()}.</td></tr>`;
  return `<div class="tbl"><table class="mapa"><thead>
<tr><th rowspan="3">Dia</th><th colspan="6" class="grp rota">Mapa de controle de rota / viagens</th><th colspan="5" class="grp req">Requisição de combustível</th><th rowspan="3">Observação</th><th colspan="2" rowspan="2" class="grp">Total</th>${editavel ? '<th rowspan="3"></th>' : ''}</tr>
<tr><th rowspan="2" class="rota">Destino</th><th colspan="2" class="grp rota">Saída</th><th colspan="2" class="grp rota">Chegada</th><th rowspan="2" class="rota">Condutor</th><th rowspan="2" class="req">Nº req.</th><th rowspan="2" class="req">Comb.</th><th rowspan="2" class="req n">Litros</th><th rowspan="2" class="req n">Hodômetro</th><th rowspan="2" class="req n">Valor R$</th></tr>
<tr><th class="n rota">Km</th><th class="rota">Hora</th><th class="n rota">Km</th><th class="rota">Hora</th><th class="n">Km</th><th>Tempo</th></tr></thead>
<tbody>${corpo}</tbody>
${linhas.length ? `<tfoot><tr><td colspan="9" class="r">Totais · ${tot.viagens} viagens · ${tot.req} requisições</td><td class="n">${U.n3(tot.litros)}</td><td></td><td class="n">${U.n2(tot.valor)}</td><td>${tot.kml ? 'Média ' + U.n2(tot.kml) + ' km/l' : ''}</td><td class="n">${U.n0(tot.km)}</td><td class="mono">${U.fmin(tot.min)}</td>${editavel ? '<td></td>' : ''}</tr></tfoot>` : ''}
</table></div>`;
}

// destino depois de excluir: só caminhos internos
const destinoVolta = (q, padrao) => { const v = q.get('volta'); return v && /^\/[a-z]/.test(v) && !v.startsWith('//') ? v : padrao; };

module.exports = (rota) => {
  // ================================================================ VIAGENS
  function telaViagens(req, res, q, o = {}) {
    const vs = C.veiculosDoEscopo(req);
    if (!vs.length) return W.enviar(res, 200, W.pagina(req, '/viagens', 'Viagens', W.cabecalho(req, 'Controle diário de frota') + semVeiculos(req)));
    const mes = mesValido(q.get('mes'));
    const v = vs.find((x) => String(x.id) === String(q.get('v'))) || vs[0];
    const T = o.editar ? F.viagem(o.editar) : null;
    if (T && (T.veiculo_id !== v.id || !P.pode(req.usuario, 'editar_lancamento', T))) return W.negar(req, res, 'Você só pode editar viagens que você lançou.');
    const A = T ? F.abastDaViagem(T.id)[0] : null;
    const podeA = !A || P.pode(req.usuario, 'editar_lancamento', A);
    const sug = F.chegadaAnterior(v.id, U.hoje(), T && T.id) ?? C.kmAtual(v);
    const D = o.form || (T ? {
      data: T.data, destino: T.destino, km_saida: U.n0(T.km_saida), hora_saida: T.hora_saida, km_chegada: T.km_chegada !== null ? U.n0(T.km_chegada) : '', hora_chegada: T.hora_chegada, condutor: T.condutor, obs: T.obs,
      a_talao: A ? A.talao : '', a_combustivel: A ? A.combustivel : '', a_litros: A ? U.n3(A.litros) : '', a_hodometro: A ? U.n0(A.hodometro) : '', a_valor: A ? U.n2(A.valor) : '',
    } : { data: U.hoje(), a_combustivel: v.combustivel === 'Diesel' ? 'D' : '' });
    // primeiro os condutores cadastrados (ativos), depois os nomes já usados nas viagens
    const condutores = [...new Set([...B.all(`SELECT nome FROM condutores WHERE ${C.ATIVO} AND ativo=1 AND secretaria_id=? ORDER BY nome`, v.secretaria_id).map((r) => r.nome.toUpperCase()),
      ...B.all(`SELECT DISTINCT condutor FROM viagens WHERE ${C.ATIVO} AND secretaria_id=? AND condutor<>'' ORDER BY condutor LIMIT 200`, v.secretaria_id).map((r) => r.condutor)])];
    const acao = T ? `/viagens/${T.id}` : '/viagens';
    const h = `${W.cabecalho(req, 'Controle diário de frota', 'Viagens e requisições de combustível na mesma folha, no modelo enviado à Controladoria.',
      `<form method="get" action="/viagens" class="row"><div class="field"><label for="selV">Veículo</label><select id="selV" name="v" data-autoenvio>${optsVeic(vs, v.id)}</select></div>
       <div class="field"><label for="selM">Mês</label><input type="month" id="selM" name="mes" value="${esc(mes)}" data-autoenvio></div><noscript><button class="btn">Ver</button></noscript></form>`)}
<section class="panel"><h3>${T ? 'Editar viagem de ' + U.fdata(T.data) : 'Lançar viagem'}</h3>
${avisos(o.erro, o.confirmar)}
<form method="post" action="${acao}?mes=${esc(mes)}" class="grid-form" id="formLanc">${W.campoCsrf(req)}<input type="hidden" name="veiculo_id" value="${v.id}">
  ${campo(D, 'data', 'Dia', 'type="date" required max="' + U.hoje() + '"')}
  ${campo(D, 'destino', 'Destino', 'placeholder="DRP/PP/ASR/DRP" maxlength="120" required', 'span-2')}
  ${campo(D, 'km_saida', 'Km saída', `inputmode="numeric" placeholder="${U.n0(sug)}"`)}
  ${campo(D, 'hora_saida', 'Hora saída', 'type="time"')}
  ${campo(D, 'km_chegada', 'Km chegada', 'inputmode="numeric"')}
  ${campo(D, 'hora_chegada', 'Hora chegada', 'type="time"')}
  ${campo(D, 'condutor', 'Condutor', 'list="condList" maxlength="60" required')}
  <datalist id="condList">${condutores.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
  ${campo(D, 'obs', 'Observação', 'maxlength="200" placeholder="Ex.: troca de pneu na borracharia"', 'span-2')}
  <fieldset><legend>Requisição de combustível nesta viagem (opcional)</legend>
  ${podeA ? `${campo(D, 'a_talao', 'Nº req. / talão', 'inputmode="numeric" maxlength="20"')}
    <div class="field"><label for="f_a_comb">Combustível</label><select id="f_a_comb" name="a_combustivel">${optsComb(D.a_combustivel)}</select></div>
    ${campo(D, 'a_litros', 'Litros', 'inputmode="decimal" placeholder="44,880"')}
    ${campo(D, 'a_hodometro', 'Hodômetro', 'inputmode="numeric" placeholder="igual ao km de chegada"')}
    ${campo(D, 'a_valor', 'Valor (R$)', 'inputmode="decimal" placeholder="288,12"')}`
    : `<p class="tiny muted span-all">Talão ${esc(A.talao)} · ${U.n3(A.litros)} L · ${U.brl(A.valor)}. Lançado por outra pessoa: só o Sênior pode alterar.</p>`}
  </fieldset>
  <div class="field actions"><button class="btn primary">${T ? 'Salvar alterações' : 'Lançar viagem'}</button>${T ? `<a class="btn" href="/viagens${qs({ v: v.id, mes })}">Cancelar</a>` : ''}</div>
</form>
<p class="muted tiny">Km de saída vazio usa a chegada da viagem anterior (${U.n0(sug)}). Pode lançar a saída agora e completar a chegada depois em Editar.${P.ehSenior(req.usuario) ? '' : ' Você pode editar só as viagens que você lançou.'}</p></section>
<section class="panel"><div class="sechead mb">${cabVeiculo(v)}<span class="tiny muted">${U.nomeMes(mes)}</span></div>${tabelaControle(req, v, mes, true)}</section>`;
    W.enviar(res, o.erro || o.confirmar ? 422 : 200, W.pagina(req, '/viagens', 'Viagens', h));
  }
  rota('GET', '/viagens', false, (req, res, f, q) => telaViagens(req, res, q, { editar: Number(q.get('editar')) || null }));

  function salvarViagem(req, res, f, q, id) {
    const antiga = id ? F.viagem(id) : null;
    if (id && !antiga) return voltar(req, res, '/viagens', 'erro', 'Viagem não encontrada.');
    const v = C.veiculo(antiga ? antiga.veiculo_id : f.get('veiculo_id'));
    if (!v || !P.pode(req.usuario, 'lancar', v.secretaria_id)) return W.negar(req, res);
    if (antiga && !P.pode(req.usuario, 'editar_lancamento', antiga)) return W.negar(req, res, 'Você só pode editar viagens que você lançou.');
    const mes = mesValido(q.get('mes'));
    const qv = new URLSearchParams({ v: v.id, mes });
    const form = Object.fromEntries(f);
    const confirmado = f.get('confirmar') === '1';
    const de_novo = (o) => telaViagens(req, res, qv, { editar: id, form, ...o });
    const r = F.validarViagem(v, f, antiga, confirmado);
    if (r.erro) return de_novo({ erro: r.erro });
    const oldA = antiga ? F.abastDaViagem(antiga.id)[0] : null;
    const podeA = !oldA || P.pode(req.usuario, 'editar_lancamento', oldA);
    const temComb = ['a_talao', 'a_litros', 'a_valor'].some((k) => String(f.get(k) || '').trim());
    let ra = null;
    if (podeA && temComb) {
      ra = F.validarAbastecimento(v, f, oldA, confirmado, { prefixo: 'a_', data: r.dados.data, hodPadrao: r.dados.km_chegada ?? r.dados.km_saida });
      if (ra.erro) return de_novo({ erro: 'Requisição de combustível: ' + ra.erro });
    }
    if (r.confirmar || (ra && ra.confirmar)) return de_novo({ confirmar: [r.confirmar, ra && ra.confirmar].filter(Boolean).join(' ') });
    let aviso = '';
    try {
      B.tx(() => {
        let tid = id;
        if (antiga) B.atualizar('viagens', id, r.dados, req.usuario);
        else tid = B.inserir('viagens', { ...r.dados, veiculo_id: v.id, secretaria_id: v.secretaria_id }, req.usuario);
        if (ra) {
          const ad = { ...ra.dados, viagem_id: tid, veiculo_id: v.id, secretaria_id: v.secretaria_id };
          if (oldA) B.atualizar('abastecimentos', oldA.id, ad, req.usuario);
          else B.inserir('abastecimentos', { ...ad, operador: req.usuario.nome }, req.usuario);
        } else if (oldA && podeA) {
          B.atualizar('abastecimentos', oldA.id, { viagem_id: null }, req.usuario, 'desvinculou da viagem');
          aviso = ` O talão ${esc(oldA.talao)} continua lançado, agora sem viagem (veja em Abastecimentos).`;
        }
      });
    } catch (e) {
      if (ehTalaoDuplicado(e)) return de_novo({ erro: 'Este talão acabou de ser lançado por outra pessoa.' });
      throw e;
    }
    // condutor sem autorização vigente ou com CNH vencida: grava, mas avisa (e aparece nos Alertas do Painel)
    const semAut = K.avisoViagem(v, r.dados.condutor, r.dados.data);
    voltar(req, res, `/viagens${qs({ v: v.id, mes: r.dados.data.slice(0, 7) })}`, semAut ? 'erro' : 'ok', (antiga ? 'Viagem atualizada.' : 'Viagem lançada.') + aviso + (semAut ? ' <b>Atenção:</b> ' + esc(semAut) : ''));
  }
  rota('POST', '/viagens', false, (req, res, f, q) => salvarViagem(req, res, f, q, null));
  rota('POST', '/viagens/:id', false, (req, res, f, q, p) => salvarViagem(req, res, f, q, Number(p.id)));
  rota('POST', '/viagens/:id/excluir', false, (req, res, f, q, p) => {
    const t = F.viagem(p.id), volta = destinoVolta(q, '/viagens');
    if (!t) return voltar(req, res, volta, 'erro', 'Viagem não encontrada.');
    if (!P.pode(req.usuario, 'excluir_lancamento', t)) return W.negar(req, res, 'Seu nível não permite excluir lançamentos.');
    const motivo = String(f.get('motivo') || '').trim().slice(0, 200);
    if (motivo.length < 3) return voltar(req, res, volta, 'erro', 'Informe o motivo da exclusão.');
    const ligados = F.abastDaViagem(t.id);
    B.tx(() => {
      for (const a of ligados) B.atualizar('abastecimentos', a.id, { viagem_id: null }, req.usuario, 'desvinculou da viagem excluída');
      B.excluir('viagens', t.id, req.usuario, motivo);
    });
    voltar(req, res, volta, 'ok', `Viagem de ${U.fdata(t.data)} excluída.${ligados.length ? ` ${ligados.length === 1 ? 'O talão ligado a ela continua' : 'Os talões ligados a ela continuam'} lançado(s), sem viagem.` : ''}`);
  });

  // ================================================================ ABASTECIMENTOS
  function telaAbast(req, res, q, o = {}) {
    const vs = C.veiculosDoEscopo(req);
    if (!vs.length) return W.enviar(res, 200, W.pagina(req, '/abastecimentos', 'Abastecimentos', W.cabecalho(req, 'Requisições de combustível') + semVeiculos(req)));
    const mes = mesValido(q.get('mes')), fe = W.filtroEscopo(req, 'a.secretaria_id');
    const E = o.editar ? F.abastecimento(o.editar) : null;
    if (o.editar && (!E || !P.pode(req.usuario, 'editar_lancamento', E))) return W.negar(req, res, 'Você só pode editar requisições que você lançou.');
    const D = o.form || (E ? { veiculo_id: E.veiculo_id, data: E.data, talao: E.talao, combustivel: E.combustivel, litros: U.n3(E.litros), hodometro: U.n0(E.hodometro), valor: U.n2(E.valor), posto: E.posto, obs: E.obs } : { data: U.hoje(), veiculo_id: q.get('v') || '' });
    const lista = B.all(`SELECT a.*, v.placa, t.destino, u.nome lancou FROM abastecimentos a JOIN veiculos v ON v.id=a.veiculo_id LEFT JOIN viagens t ON t.id=a.viagem_id AND t.excluido_em IS NULL
      LEFT JOIN usuarios u ON u.id=a.criado_por WHERE a.excluido_em IS NULL AND a.data LIKE ? AND ${fe.sql} ORDER BY a.data DESC, a.hodometro DESC`, mes + '%', ...fe.p);
    const postos = B.all(`SELECT DISTINCT posto FROM abastecimentos WHERE ${C.ATIVO} AND posto<>'' ORDER BY posto LIMIT 50`).map((r) => r.posto);
    const volta = encodeURIComponent(`/abastecimentos?mes=${mes}`);
    const tL = lista.reduce((s, a) => s + a.litros, 0), tV = lista.reduce((s, a) => s + (a.valor || 0), 0);
    const h = `${W.cabecalho(req, 'Requisições de combustível', 'Lançamento dos talões. A requisição é ligada sozinha à viagem do mesmo dia quando o hodômetro cai dentro do km dela.',
      `<form method="get" action="/abastecimentos" class="row"><div class="field"><label for="selM">Mês</label><input type="month" id="selM" name="mes" value="${esc(mes)}" data-autoenvio></div><noscript><button class="btn">Ver</button></noscript></form>`)}
<section class="panel"><h3>${E ? 'Editar requisição ' + esc(E.talao) : 'Lançar requisição'}</h3>${avisos(o.erro, o.confirmar)}
<form method="post" action="${E ? '/abastecimentos/' + E.id : '/abastecimentos'}" class="grid-form" id="formLanc">${W.campoCsrf(req)}
  <div class="field"><label for="f_veic">Veículo</label><select id="f_veic" name="veiculo_id" required>${optsVeic(vs, D.veiculo_id, 'Escolha…')}</select></div>
  ${campo(D, 'data', 'Data', 'type="date" required max="' + U.hoje() + '"')}
  ${campo(D, 'talao', 'Nº req. / talão', 'inputmode="numeric" maxlength="20" required placeholder="35.457"')}
  <div class="field"><label for="f_comb">Combustível</label><select id="f_comb" name="combustivel" required>${optsComb(D.combustivel)}</select></div>
  ${campo(D, 'litros', 'Litros', 'inputmode="decimal" required placeholder="44,880"')}
  ${campo(D, 'hodometro', 'Hodômetro', 'inputmode="numeric" required placeholder="236.610"')}
  ${campo(D, 'valor', 'Valor (R$)', 'inputmode="decimal" required placeholder="288,12"')}
  ${campo(D, 'posto', 'Posto', 'list="postoList" maxlength="80"')}<datalist id="postoList">${postos.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
  ${campo(D, 'obs', 'Observação', 'maxlength="200"', 'span-2')}
  <div class="field actions"><button class="btn primary">${E ? 'Salvar alterações' : 'Lançar requisição'}</button>${E ? `<a class="btn" href="/abastecimentos?mes=${esc(mes)}">Cancelar</a>` : ''}</div>
</form><p class="tiny muted">Operador: ${esc(E ? E.operador : req.usuario.nome)}. O sistema registra quem lançou e quem alterou cada requisição.</p></section>
<section><div class="tbl"><table><thead><tr><th>Data</th><th>Veículo</th><th>Nº req.</th><th>Comb.</th><th class="n">Litros</th><th class="n">Hodômetro</th><th class="n">Valor</th><th class="n">R$/L</th><th>Viagem</th><th>Lançado por</th><th></th></tr></thead><tbody>
${lista.length ? lista.map((a) => `<tr><td class="mono">${U.fdata(a.data)}</td><td>${W.placa(a.placa)}</td><td class="mono">${esc(a.talao)}</td><td>${esc(a.combustivel)}</td><td class="n">${U.n3(a.litros)}</td><td class="n">${U.n0(a.hodometro)}</td><td class="n">${U.brl(a.valor)}</td><td class="n">${a.litros && a.valor ? U.n2(a.valor / a.litros) : '—'}</td>
<td class="tiny">${a.destino ? esc(a.destino) : '<span class="muted">sem vínculo</span>'}</td><td class="tiny">${esc(a.lancou || a.operador || '—')}</td>
<td class="acts">${P.pode(req.usuario, 'editar_lancamento', a) ? `<a class="btn small" href="/abastecimentos?mes=${esc(mes)}&editar=${a.id}">Editar</a>` : ''}${P.pode(req.usuario, 'excluir_lancamento', a) ? W.botaoExcluir(req, `/abastecimentos/${a.id}/excluir?volta=${volta}`) : ''}</td></tr>`).join('')
  : `<tr><td colspan="11" class="empty">Nenhuma requisição lançada em ${U.nomeMes(mes).toLowerCase()}.</td></tr>`}
</tbody>${lista.length ? `<tfoot><tr><td colspan="4">Total do mês</td><td class="n">${U.n3(tL)}</td><td></td><td class="n">${U.brl(tV)}</td><td class="n">${tL ? U.n2(tV / tL) : ''}</td><td colspan="3"></td></tr></tfoot>` : ''}</table></div></section>`;
    W.enviar(res, o.erro || o.confirmar ? 422 : 200, W.pagina(req, '/abastecimentos', 'Abastecimentos', h));
  }
  rota('GET', '/abastecimentos', false, (req, res, f, q) => telaAbast(req, res, q, { editar: Number(q.get('editar')) || null }));

  function salvarAbast(req, res, f, q, id) {
    const antigo = id ? F.abastecimento(id) : null;
    if (id && !antigo) return voltar(req, res, '/abastecimentos', 'erro', 'Requisição não encontrada.');
    if (antigo && !P.pode(req.usuario, 'editar_lancamento', antigo)) return W.negar(req, res, 'Você só pode editar requisições que você lançou.');
    const v = C.veiculo(f.get('veiculo_id'));
    const form = Object.fromEntries(f);
    const qm = new URLSearchParams({ mes: String(f.get('data') || '').slice(0, 7) });
    if (!v) return telaAbast(req, res, qm, { editar: id, form, erro: 'Escolha o veículo.' });
    if (!P.pode(req.usuario, 'lancar', v.secretaria_id)) return W.negar(req, res);
    const r = F.validarAbastecimento(v, f, antigo, f.get('confirmar') === '1');
    if (r.erro) return telaAbast(req, res, qm, { editar: id, form, erro: r.erro });
    if (r.confirmar) return telaAbast(req, res, qm, { editar: id, form, confirmar: r.confirmar });
    const d = { ...r.dados, veiculo_id: v.id, secretaria_id: v.secretaria_id };
    // vínculo com a viagem: procura a do mesmo dia; se não achar, mantém o vínculo antigo quando ainda faz sentido
    const achada = F.viagemDoHodometro(v.id, d.data, d.hodometro);
    const velha = antigo && antigo.viagem_id ? F.viagem(antigo.viagem_id) : null;
    d.viagem_id = achada || (velha && velha.veiculo_id === v.id && velha.data === d.data ? velha.id : null);
    try {
      if (antigo) B.atualizar('abastecimentos', id, d, req.usuario);
      else B.inserir('abastecimentos', { ...d, operador: req.usuario.nome }, req.usuario);
    } catch (e) {
      if (ehTalaoDuplicado(e)) return telaAbast(req, res, qm, { editar: id, form, erro: 'Este talão acabou de ser lançado por outra pessoa.' });
      throw e;
    }
    voltar(req, res, `/abastecimentos?mes=${d.data.slice(0, 7)}`, 'ok', `${antigo ? 'Requisição atualizada' : 'Requisição lançada'}${d.viagem_id ? ' e ligada à viagem do dia' : ''}.`);
  }
  rota('POST', '/abastecimentos', false, (req, res, f, q) => salvarAbast(req, res, f, q, null));
  rota('POST', '/abastecimentos/:id', false, (req, res, f, q, p) => salvarAbast(req, res, f, q, Number(p.id)));
  rota('POST', '/abastecimentos/:id/excluir', false, (req, res, f, q, p) => {
    const a = F.abastecimento(p.id), volta = destinoVolta(q, '/abastecimentos');
    if (!a) return voltar(req, res, volta, 'erro', 'Requisição não encontrada.');
    if (!P.pode(req.usuario, 'excluir_lancamento', a)) return W.negar(req, res, 'Seu nível não permite excluir lançamentos.');
    const motivo = String(f.get('motivo') || '').trim().slice(0, 200);
    if (motivo.length < 3) return voltar(req, res, volta, 'erro', 'Informe o motivo da exclusão.');
    B.excluir('abastecimentos', a.id, req.usuario, motivo);
    voltar(req, res, volta, 'ok', `Requisição ${esc(a.talao)} excluída.`);
  });

  // ================================================================ MANUTENÇÕES
  function telaManut(req, res, q, o = {}) {
    const vs = C.veiculosDoEscopo(req);
    if (!vs.length) return W.enviar(res, 200, W.pagina(req, '/manutencoes', 'Manutenções', W.cabecalho(req, 'Manutenções') + semVeiculos(req)));
    const fe = W.filtroEscopo(req, 'm.secretaria_id');
    const E = o.editar ? F.manutencao(o.editar) : null;
    if (o.editar && (!E || !P.pode(req.usuario, 'editar_lancamento', E))) return W.negar(req, res, 'Você só pode editar serviços que você lançou.');
    const D = o.form || (E ? { veiculo_id: E.veiculo_id, data: E.data, km: U.n0(E.km), tipo: E.tipo, descricao: E.descricao, fornecedor: E.fornecedor, nf: E.nf, valor: E.valor ? U.n2(E.valor) : '' } : { data: U.hoje(), tipo: 'Troca de óleo' });
    const filtroV = q.get('v') ? Number(q.get('v')) : null;
    const lista = B.all(`SELECT m.*, v.placa, u.nome lancou FROM manutencoes m JOIN veiculos v ON v.id=m.veiculo_id LEFT JOIN usuarios u ON u.id=m.criado_por
      WHERE m.excluido_em IS NULL AND ${fe.sql} ${filtroV ? 'AND m.veiculo_id=?' : ''} ORDER BY m.data DESC, m.id DESC LIMIT 300`, ...fe.p, ...(filtroV ? [filtroV] : []));
    const h = `${W.cabecalho(req, 'Manutenções, peças e acessórios', 'Borracharia, óleo, pneus, peças e acessórios por veículo, com o km do dia do serviço. A troca de óleo alimenta o alerta do Painel.')}
<section class="panel"><h3>${E ? 'Editar serviço de ' + U.fdata(E.data) : 'Registrar serviço'}</h3>${avisos(o.erro, o.confirmar)}
<form method="post" action="${E ? '/manutencoes/' + E.id : '/manutencoes'}" class="grid-form" id="formLanc">${W.campoCsrf(req)}
  <div class="field"><label for="f_veic">Veículo</label><select id="f_veic" name="veiculo_id" required>${optsVeic(vs, D.veiculo_id, 'Escolha…')}</select></div>
  ${campo(D, 'data', 'Data', 'type="date" required max="' + U.hoje() + '"')}
  ${campo(D, 'km', 'Km no serviço', 'inputmode="numeric" required')}
  <div class="field"><label for="f_tipo">Tipo</label><select id="f_tipo" name="tipo">${W.opcoes(F.TIPOS_MANUT, D.tipo)}</select></div>
  ${campo(D, 'descricao', 'Descrição / peça', 'maxlength="200" placeholder="Ex.: 4 pneus 185/65 R15; óleo 5W30 + filtro"', 'span-2')}
  ${campo(D, 'fornecedor', 'Fornecedor', 'maxlength="80"')}
  ${campo(D, 'nf', 'Nota fiscal', 'maxlength="30"')}
  ${campo(D, 'valor', 'Valor (R$)', 'inputmode="decimal" placeholder="0,00"')}
  <div class="field actions"><button class="btn primary">${E ? 'Salvar alterações' : 'Registrar'}</button>${E ? '<a class="btn" href="/manutencoes">Cancelar</a>' : ''}</div>
</form></section>
<section><div class="sechead mb"><h3>Serviços registrados</h3><form method="get" action="/manutencoes" class="row"><div class="field"><label for="fv">Veículo</label><select id="fv" name="v" data-autoenvio>${optsVeic(vs, filtroV || '', 'Todos')}</select></div></form></div>
<div class="tbl"><table><thead><tr><th>Data</th><th>Veículo</th><th>Tipo</th><th>Descrição</th><th class="n">Km</th><th>Fornecedor / NF</th><th class="n">Valor</th><th>Lançado por</th><th></th></tr></thead><tbody>
${lista.length ? lista.map((m) => `<tr><td class="mono">${U.fdata(m.data)}</td><td>${W.placa(m.placa)}</td><td><span class="pill neutral">${esc(m.tipo)}</span></td><td>${esc(m.descricao)}</td><td class="n">${U.n0(m.km)}</td><td>${esc(m.fornecedor)}${m.nf ? ' · NF ' + esc(m.nf) : ''}</td><td class="n">${m.valor ? U.brl(m.valor) : '—'}</td><td class="tiny">${esc(m.lancou || '—')}</td>
<td class="acts">${P.pode(req.usuario, 'editar_lancamento', m) ? `<a class="btn small" href="/manutencoes?editar=${m.id}">Editar</a>` : ''}${P.pode(req.usuario, 'excluir_lancamento', m) ? W.botaoExcluir(req, `/manutencoes/${m.id}/excluir`) : ''}</td></tr>`).join('')
  : '<tr><td colspan="9" class="empty">Nenhum serviço registrado.</td></tr>'}
</tbody></table></div></section>`;
    W.enviar(res, o.erro || o.confirmar ? 422 : 200, W.pagina(req, '/manutencoes', 'Manutenções', h));
  }
  rota('GET', '/manutencoes', false, (req, res, f, q) => telaManut(req, res, q, { editar: Number(q.get('editar')) || null }));

  function salvarManut(req, res, f, q, id) {
    const antiga = id ? F.manutencao(id) : null;
    if (id && !antiga) return voltar(req, res, '/manutencoes', 'erro', 'Serviço não encontrado.');
    if (antiga && !P.pode(req.usuario, 'editar_lancamento', antiga)) return W.negar(req, res, 'Você só pode editar serviços que você lançou.');
    const v = C.veiculo(f.get('veiculo_id')), form = Object.fromEntries(f);
    if (!v) return telaManut(req, res, q, { editar: id, form, erro: 'Escolha o veículo.' });
    if (!P.pode(req.usuario, 'lancar', v.secretaria_id)) return W.negar(req, res);
    const r = F.validarManutencao(v, f, antiga, f.get('confirmar') === '1');
    if (r.erro) return telaManut(req, res, q, { editar: id, form, erro: r.erro });
    if (r.confirmar) return telaManut(req, res, q, { editar: id, form, confirmar: r.confirmar });
    const d = { ...r.dados, veiculo_id: v.id, secretaria_id: v.secretaria_id };
    if (antiga) B.atualizar('manutencoes', id, d, req.usuario); else B.inserir('manutencoes', d, req.usuario);
    voltar(req, res, '/manutencoes', 'ok', antiga ? 'Serviço atualizado.' : 'Serviço registrado.');
  }
  rota('POST', '/manutencoes', false, (req, res, f, q) => salvarManut(req, res, f, q, null));
  rota('POST', '/manutencoes/:id', false, (req, res, f, q, p) => salvarManut(req, res, f, q, Number(p.id)));
  rota('POST', '/manutencoes/:id/excluir', false, (req, res, f, q, p) => {
    const m = F.manutencao(p.id);
    if (!m) return voltar(req, res, '/manutencoes', 'erro', 'Serviço não encontrado.');
    if (!P.pode(req.usuario, 'excluir_lancamento', m)) return W.negar(req, res, 'Seu nível não permite excluir lançamentos.');
    const motivo = String(f.get('motivo') || '').trim().slice(0, 200);
    if (motivo.length < 3) return voltar(req, res, '/manutencoes', 'erro', 'Informe o motivo da exclusão.');
    B.excluir('manutencoes', m.id, req.usuario, motivo);
    voltar(req, res, '/manutencoes', 'ok', 'Serviço excluído.');
  });
};
module.exports.tabelaControle = tabelaControle;
