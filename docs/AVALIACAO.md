# Frota Municipal DRP — guia para avaliação técnica

Sistema de intranet para controle de km, viagens, combustível e condutores da frota municipal de Dores do Rio Preto/ES (começando pela Secretaria de Educação). Versão 1.2.0.

## Como rodar (5 minutos)
1. Instale o **Node.js 22.13 ou superior** (usa o módulo nativo `node:sqlite`; não há `npm install`, zero dependências).
2. Dentro de `FrotaMunicipalDRP\`:
   - `node testes/criar_exemplo.js` cria um banco de **exemplo** em `testes/dados-exemplo` (dados fictícios).
   - Windows (PowerShell): `$env:FROTA_DADOS="testes/dados-exemplo"; $env:FROTA_PORTA="8091"; node --disable-warning=ExperimentalWarning app/servidor.js`
   - Linux/macOS: `FROTA_DADOS=testes/dados-exemplo FROTA_PORTA=8091 node --disable-warning=ExperimentalWarning app/servidor.js`
3. Abra `http://localhost:8091`. Usuários: `admin` (Master), `sen.edu` (Sênior), `jun.edu` (Júnior), `sen.sau` (Sênior de outra secretaria). Senha de todos: `exemplo123`.
4. Testes: `node --disable-warning=ExperimentalWarning --test "testes/*.test.js"` (67 testes; cada arquivo sobe o servidor com um banco temporário).

## Arquitetura
- **Node.js puro**, servidor HTTP próprio (`app/servidor.js`), páginas montadas no servidor (template strings), um `app.js` pequeno no navegador. Sem frameworks, sem CDN: funciona sem internet.
- **SQLite** (`node:sqlite`, modo WAL) em `dados/frota.db`. Migrações por `ALTER TABLE ... ADD COLUMN` em `app/banco.js`.
- **Nada é apagado**: exclusão = `excluido_em/por + motivo`. Toda inclusão/alteração/exclusão gera linha em `auditoria` com JSON de antes/depois (`app/banco.js`: `inserir`, `atualizar`, `excluir`).
- **Permissões no servidor**, numa função só: `app/permissoes.js` (`pode(usuario, acao, alvo)`). Níveis Júnior/Sênior/Master; escopo por secretaria (`web.js: filtroEscopo`).
- **Segurança**: senha PBKDF2-SHA256 (120 mil iterações), cookie HttpOnly + SameSite=Lax, token CSRF em todo POST, bloqueio de 5 min após 5 senhas erradas, CSP sem script inline, backup automático (ao iniciar e a cada 24 h, 60 cópias).
- Regras de negócio: `app/frota.js` (talão único, km, hodômetro em ordem, confirmação de valores estranhos), `app/alertas.js`, `app/conferencia.js`, `app/condutores.js`.
- **Leitor do PDF do posto** (`app/posto-pdf.js`): o posto gera o PDF pela "Microsoft Print to PDF", que não guarda texto (cada letra vira um desenho vetorial). O leitor separa as letras (fonte monoespaçada) e reconhece cada uma comparando o desenho com `app/posto-glifos.json`. A leitura é conferida com o "Total do cliente" impresso no relatório.
- Relatórios em PDF: páginas de impressão A4 (`public/impressao.css`, `public/termo.css`) → "Salvar como PDF" do navegador.

## Mapa das pastas
| Pasta/arquivo | Conteúdo |
|---|---|
| `app/servidor.js` | rotas, sessão, CSRF, arquivos estáticos, backup |
| `app/web.js` | layout, menu, escopo, componentes visuais |
| `app/rotas/*.js` | telas: conta, painel, cadastros, lançamentos, relatórios, conferência, importar, condutores, admin |
| `testes/` | testes automáticos (`node --test`) e gerador do banco de exemplo |
| `ferramentas/aprender_letras.js` | ensina letras novas ao leitor do PDF do posto |
| `docs/ESPECIFICACAO.md`, `docs/ROADMAP.md` | regras e próximas etapas |

## Pontos em que queremos opinião
1. **Lançamento pelos motoristas no celular, de qualquer lugar** (rotas espalhadas pelo município, longe do Wi-Fi da SEME).
   - Ideia: tela simplificada (PWA) com nível novo "Motorista": saída/chegada (km), abastecimento (talão, litros, valor) e manutenção (troca de óleo, pneu, peça), com foto do painel/cupom; guarda no celular sem sinal e envia quando houver internet; tudo entra como **pendente** para o Sênior aprovar.
   - Limite técnico: service worker (modo offline) exige **HTTPS** (ou localhost). Na intranet em `http://IP` não funciona.
   - Opções para publicar: (A) túnel (ex.: Cloudflare Tunnel) com subdomínio da prefeitura, expondo só as rotas do motorista; (B) VPN nos celulares (ex.: Tailscale); (C) servidor na nuvem.
   - Perguntas: qual opção você escolheria? Expor só `/motorista/*` pelo túnel é seguro o bastante? Login por senha ou PIN + aparelho cadastrado?
2. **Uso por outras prefeituras**: hoje há textos fixos de Dores do Rio Preto (brasão, timbre, normas no termo, formato do relatório do posto). Melhor uma instalação por prefeitura (configurável) ou multi-tenant na nuvem?
3. Qualquer risco de segurança, desempenho ou manutenção que você enxergue no código.

## O que NÃO está no pacote
Dados reais (pasta `dados/`), relatório real do posto, modelos com nomes de servidores e o `node.exe` (instale o Node).
