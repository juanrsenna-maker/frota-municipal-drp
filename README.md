# Frota Municipal DRP

Sistema de **controle de frota para prefeituras pequenas**: viagens, quilometragem, combustível, manutenções e condutores, com o relatório mensal **Controle Diário de Frota** no formato exigido pela Controladoria.

Feito na Secretaria Municipal de Educação de Dores do Rio Preto/ES, para substituir fichas de papel e planilhas. Roda num computador comum da rede interna, **sem internet e sem dependências** (Node.js puro + SQLite nativo, nenhum pacote npm).

> *English: a zero-dependency, offline fleet management system for small Brazilian municipalities (trips, mileage, fuel vouchers, maintenance, drivers), with the official monthly report for the municipal audit office.*

## O que faz (versão 1.2.0)
- **Login próprio** com níveis Júnior, Sênior e Master conferidos no servidor; uma secretaria por módulo.
- **Viagens, abastecimentos e manutenções**, com regras: talão (nº da requisição) único, km de chegada ≥ saída, hodômetro em ordem, confirmação de valores fora do normal.
- **Auditoria completa**: nada é apagado; toda alteração guarda quem, quando, antes → depois e o motivo.
- **Controle Diário de Frota** em A4 paisagem (brasão, totais e assinaturas), resumo mensal e exportação CSV.
- **Conferência com o posto**: lê o relatório do posto em PDF (inclusive PDF sem texto, reconhecendo as letras pelo desenho) ou CSV e confere com os talões lançados.
- **Condutores e Termo de Autorização** em duas vias, com alertas de CNH vencendo (guarda só nome, nº, categoria e validade da CNH — LGPD).
- **Painel** com gráfico do mês e alertas (troca de óleo, km voltando, lacunas, talão repetido).
- **Importação de planilha**, cópias de segurança automáticas e tela de auditoria.
- 67 testes automáticos.

## Como experimentar
1. Instale o **Node.js 22.13 ou superior**.
2. Dentro de `FrotaMunicipalDRP/`, crie um banco de exemplo (dados fictícios):
   `node testes/criar_exemplo.js`
3. Suba o servidor com esse banco:
   - Windows (PowerShell): `$env:FROTA_DADOS="testes/dados-exemplo"; $env:FROTA_PORTA="8091"; node --disable-warning=ExperimentalWarning app/servidor.js`
   - Linux/macOS: `FROTA_DADOS=testes/dados-exemplo FROTA_PORTA=8091 node --disable-warning=ExperimentalWarning app/servidor.js`
4. Abra `http://localhost:8091` — usuário `admin`, senha `exemplo123`.
5. Testes: `node --disable-warning=ExperimentalWarning --test "testes/*.test.js"`

Para instalar numa prefeitura (atalho, início com o Windows, backup), veja `FrotaMunicipalDRP/LEIA-ME.txt`. Detalhes técnicos em `docs/AVALIACAO.md`, regras em `docs/ESPECIFICACAO.md` e próximos passos em `docs/ROADMAP.md`.

## Usar em outra prefeitura
O nome do órgão e do município ficam em `FrotaMunicipalDRP/config.json`. O brasão e o timbre (`app/public/brasao.png` e `timbre-seme.png`) são de Dores do Rio Preto: troque pelos do seu município. Alguns textos do termo de autorização citam normas municipais de Dores do Rio Preto e precisam ser adaptados.

## Contribuir
Dúvidas, erros e sugestões: abra uma [issue](https://github.com/juanrsenna-maker/frota-municipal-drp/issues). Nunca envie dados reais de motoristas, CNH ou relatórios do posto.

## Licença
[MIT](LICENSE).
