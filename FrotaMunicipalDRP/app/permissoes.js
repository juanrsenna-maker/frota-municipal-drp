'use strict';
// =====================================================================
//  QUEM PODE O QUÊ — regra única, usada por TODAS as rotas do servidor.
//  Tabela completa em docs/ESPECIFICACAO.md, seção 2.
//    Júnior : lança na sua secretaria, edita só o que ele mesmo lançou, não exclui.
//    Sênior : tudo do Júnior + veículos, usuários (Júnior/Sênior) e conferência
//             da sua secretaria; edita e exclui qualquer lançamento dela.
//    Master : tudo, em todas as secretarias.
// =====================================================================
const NIVEIS = { junior: 1, senior: 2, master: 3 };
const NOME_NIVEL = { junior: 'Júnior', senior: 'Sênior', master: 'Master' };

const nivel = (u) => (u && u.ativo ? NIVEIS[u.nivel] || 0 : 0);
const ehMaster = (u) => nivel(u) >= 3;
const ehSenior = (u) => nivel(u) >= 2;
const mesmaSec = (u, secId) => !!u && u.secretaria_id != null && secId != null && Number(u.secretaria_id) === Number(secId);
// enxerga / lança na secretaria
const naSecretaria = (u, secId) => nivel(u) > 0 && (ehMaster(u) || mesmaSec(u, secId));

function pode(u, acao, alvo) {
  if (!nivel(u)) return false;
  switch (acao) {
    case 'ver': // alvo = id da secretaria
    case 'lancar':
      return naSecretaria(u, alvo);
    case 'editar_lancamento': // alvo = registro (viagem, abastecimento, manutenção)
      if (!alvo || alvo.excluido_em) return false;
      if (ehMaster(u)) return true;
      if (!mesmaSec(u, alvo.secretaria_id)) return false;
      return ehSenior(u) || Number(alvo.criado_por) === Number(u.id);
    case 'excluir_lancamento':
      if (!alvo || alvo.excluido_em) return false;
      return ehMaster(u) || (ehSenior(u) && mesmaSec(u, alvo.secretaria_id));
    case 'gerir_veiculos': // alvo = id da secretaria
    case 'importar_lancamentos':
    case 'gerir_condutores':
    case 'conferencia':
      return ehMaster(u) || (ehSenior(u) && mesmaSec(u, alvo));
    case 'ver_usuarios':
      return ehSenior(u);
    case 'criar_usuario': // alvo = { nivel, secretaria_id } do novo usuário / pedido aprovado
      if (!alvo || !NIVEIS[alvo.nivel]) return false;
      if (alvo.nivel !== 'master' && !alvo.secretaria_id) return false; // Júnior e Sênior sempre ligados a uma secretaria
      if (ehMaster(u)) return true;
      return ehSenior(u) && alvo.nivel !== 'master' && mesmaSec(u, alvo.secretaria_id);
    case 'gerir_usuario': // alvo = usuário existente (mudar nível, desativar, nova senha)
      if (!alvo || Number(alvo.id) === Number(u.id)) return false; // ninguém mexe em si mesmo por aqui
      if (alvo.proprietario) return false; // proprietário é Master permanente
      if (ehMaster(u)) return true;
      return ehSenior(u) && alvo.nivel !== 'master' && mesmaSec(u, alvo.secretaria_id);
    case 'gerir_secretarias':
    case 'painel_central':
    case 'backup':
    case 'auditoria':
      return ehMaster(u);
    default:
      return false;
  }
}

module.exports = { NIVEIS, NOME_NIVEL, nivel, ehMaster, ehSenior, pode };
