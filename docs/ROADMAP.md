# Roadmap — Frota Municipal DRP

## Fase 1 — Versão de intranet (agora)
1. Seguir o padrão do Sistema de Estoque SEME: Node.js puro sem pacotes, SQLite (node:sqlite), INICIAR_SISTEMA.bat, sem internet.
2. Banco de dados com as entidades da ESPECIFICACAO.md.
3. Login próprio (usuário e senha com hash, troca de senha no primeiro acesso) e permissões Júnior/Sênior/Master **aplicadas no servidor**.
4. Portar todas as telas do protótipo, mantendo o visual (barra lateral asfalto, amarelo de sinalização, placas Mercosul).
5. PDF do Controle Diário idêntico ao modelo da Controladoria.
6. Importador CSV para trazer lançamentos antigos.
7. Backup automático diário do banco.

## Fase 2 — Melhorias sugeridas
| Prioridade | Melhoria | Motivo |
|---|---|---|
| Alta | Fechamento do mês | Depois de enviar à Controladoria, o Sênior trava o mês; só Master reabre |
| Alta | Histórico de alterações | Quem criou, editou ou excluiu o quê e quando (auditoria) |
| Alta | Cadastro de condutores com nº e validade da CNH | Alerta de CNH vencendo; nomes padronizados |
| Média | Documentos do veículo (licenciamento, seguro, IPVA) com vencimento | Alertas no Painel |
| Média | Tela rápida do motorista no celular | Só saída e chegada, botões grandes |
| Média | Exportar/restaurar tudo em planilha | Cópia de segurança fora do sistema |
| Baixa | Assinatura do condutor e nº do empenho no PDF | Se a Controladoria exigir |
