# Especificação — Frota Municipal DRP

## 1. Visão geral
Controle de veículos da Prefeitura de Dores do Rio Preto por secretaria: viagens (mapa de rota), requisições de combustível (talões), manutenções, conferência com o relatório do posto e relatório mensal para a Controladoria. Um painel central (nível Master) reúne todas as secretarias.

## 2. Níveis de acesso

| Ação | Júnior | Sênior | Master |
|---|:-:|:-:|:-:|
| Ver Painel, Viagens, Abastecimentos, Manutenções, Relatórios | ✓ (só sua secretaria) | ✓ (só sua secretaria) | ✓ (todas) |
| Lançar viagem, abastecimento, manutenção | ✓ | ✓ | ✓ |
| Editar lançamento | só os próprios | qualquer da secretaria | qualquer |
| Excluir lançamento | — | ✓ | ✓ |
| Cadastrar / editar / excluir veículos | — | ✓ (sua secretaria) | ✓ |
| Importar relatório do posto e fazer conferência | — | ✓ | ✓ |
| Aprovar pedidos de acesso, cadastrar usuários | — | Júnior e Sênior da sua secretaria | todos, inclusive Master |
| Desativar / reativar usuários | — | da sua secretaria (exceto a si mesmo) | todos (exceto a si mesmo) |
| Criar / excluir secretarias, ver painel central | — | — | ✓ |

- O proprietário do sistema é Master permanente.
- Júnior e Sênior obrigatoriamente ligados a uma secretaria; Master pode não ter secretaria.
- Primeiro acesso: a pessoa entra e envia **Solicitar acesso** (nome, secretaria, função). Sênior/Master aprova escolhendo nível e secretaria, ou recusa.
- Usuário desativado não acessa nada.

## 3. Entidades

**Secretaria**: nome, responsável pela frota.

**Usuário**: id da conta, nome no cadastro, função, nível (junior | senior | master), secretaria, ativo, criadoPor, criadoEm.

**Solicitação de acesso**: id da conta, nome, secretaria, função, criadoEm.

**Veículo**: placa (formato antigo ABC1234 ou Mercosul ABC1D23, única), modelo, ano, chassi, Renavam, secretaria, combustível (Flex/Gasolina/Etanol/Diesel), km inicial, consumo de referência (km/l), intervalo de troca de óleo (km, padrão 10.000), foto (miniatura 420×280 JPEG).

**Viagem**: veículo, secretaria, data, destino (ex.: DRP/PP/ASR/DRP), km saída, hora saída, km chegada (pode ficar em aberto), hora chegada, condutor, observação. Km de saída vazio = última chegada do veículo. Calculados: km rodados, tempo gasto.

**Abastecimento (requisição/talão)**: veículo, secretaria, viagem vinculada (opcional), data, nº do talão (único), combustível A/G/D (Álcool, Gasolina, Diesel), litros (3 casas), hodômetro, valor R$, posto, operador (quem lançou), observação.
- Pode ser lançado dentro da viagem ou avulso. Avulso é ligado automaticamente à viagem do mesmo dia cujo intervalo de km contém o hodômetro (±2 km).

**Manutenção**: veículo, data, km, tipo (Troca de óleo, Borracharia, Troca de pneu, Peça, Acessório, Revisão, Lavagem, Outro), descrição/peça, fornecedor, nota fiscal, valor.

**Importação do posto**: nome, período (início/fim), linhas {data, placa, combustível, litros, valor, km}.

Todos os registros: criadoPor, criadoEm, atualizadoPor, atualizadoEm.

## 4. Leitura do relatório do posto
- Aceita PDF com texto (não escaneado) ou CSV.
- Por linha: data dd/mm/aa(aa), placa, números decimais pt-BR. Total = maior valor decimal; litros = o número que multiplicado por um preço unitário entre 3 e 15 dá o total (±3%); km = maior inteiro entre 100 e 2.000.000; combustível por palavra-chave (DIESEL/S10/S500 → D; ETANOL/ÁLCOOL → A; GASOL → G).
- Antes de salvar, o usuário revisa e corrige as linhas numa tabela editável. Placas não cadastradas ficam marcadas.

## 5. Conferência (por veículo, no período)
Compara: km dos mapas × litros e valores dos talões × litros e valores do posto.
- **Divergente**: abasteceu sem viagem registrada; consumo mais de 25% pior que a referência; talão sem registro no posto (quando há relatório do posto cobrindo o período); abastecimento no posto sem talão lançado.
- **Atenção**: consumo 12–25% abaixo da referência; rendimento mais de 35% acima (km lançado a mais?); diferença acima de R$ 1 entre talões e posto; abastecimento em dia sem viagem.
- Casamento talão × posto: mesma placa, data com até 1 dia de diferença, litros com até 0,5 L de diferença.
- Exportar a conferência em CSV.

## 6. Alertas do Painel
- Troca de óleo vencida (vermelho) ou faltando ≤ 1.000 km (amarelo), a partir da última manutenção "Troca de óleo".
- Viagem sem km de chegada em dia passado.
- Lacuna de km entre a chegada de uma viagem e a saída da seguinte (> 2 km) ou km voltando para trás.
- Hodômetro de abastecimento menor que o anterior; hodômetro fora do km da viagem vinculada.
- Talão repetido.

## 7. Relatórios
- **Controle Diário de Frota** por veículo e mês (PDF A4 paisagem, layout do modelo em `referencia/`), também em CSV.
- **Controle Diário de todos os veículos** num PDF (uma folha por veículo).
- **Resumo mensal** por secretaria ou geral: viagens, km, tempo, requisições, litros, R$ combustível, km/l, km/l de referência, R$/km, R$ manutenção.

## 8. Painel
KPIs do mês (veículos, km, combustível, manutenção), gráfico de km por dia, alertas, "Garagem" com um cartão por veículo (foto, placa Mercosul, km atual, barra até a troca de óleo, última viagem) e, no Master, tabela por secretaria.
