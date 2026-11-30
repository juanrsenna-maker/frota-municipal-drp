'use strict';
// Monta um PDF DE EXEMPLO "desenhado" (letras como formas, igual ao Microsoft Print to PDF do posto),
// usando os desenhos do dicionário app/posto-glifos.json. Serve só para os testes.
const zlib = require('node:zlib');
const glifos = require('../app/posto-glifos.json');

const ADV = 96.5, ALTURA = 160;
const porLetra = new Map(glifos.map((g) => [g.c, g]));

function desenhaLinha(texto, col0 = 0) {
  let s = '';
  [...texto].forEach((ch, i) => {
    if (ch === ' ') return;
    const g = porLetra.get(ch);
    if (!g) throw new Error('letra sem desenho no dicionário: ' + ch);
    const x0 = (col0 + i) * ADV + ADV * 0.1;
    for (const sub of g.ss) {
      let k = 0;
      for (const op of sub.ops) {
        const n = op === 'c' ? 3 : 1;
        const pts = sub.pts.slice(k, k + n).map((p) => `${(x0 + p[0] * ADV).toFixed(3)} ${(p[1] * ADV).toFixed(3)}`).join(' ');
        s += `${pts} ${op}\n`; k += n;
      }
      s += 'h\n';
    }
  });
  return s;
}

function pdfDesenhado(linhas) {
  let conteudo = '0.75 0 0 -0.75 0 841.92 cm\n';
  linhas.forEach((l, i) => { conteudo += `q 0 -0.058 0.058 0 0 0 cm 1 0 0 1 -19029 ${(488.32 + i * ALTURA).toFixed(2)} cm 0 0 0 rg\n${desenhaLinha(l)}f Q\n`; });
  const stream = zlib.deflateSync(Buffer.from(conteudo, 'latin1'));
  const partes = [Buffer.from('%PDF-1.7\n'),
    Buffer.from(`4 0 obj << /Filter /FlateDecode /Length ${stream.length} >> stream\n`), stream, Buffer.from('\nendstream endobj\n'),
    Buffer.from('3 0 obj << /Contents [ 4 0 R ] /CropBox [ 0.0 0.0 595.32 841.92 ] /Parent 2 0 R >> endobj\n'),
    Buffer.from('2 0 obj << /Count 1 /Kids [ 3 0 R ] /Type /Pages >> endobj\n'),
    Buffer.from('1 0 obj << /Pages 2 0 R /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n')];
  return Buffer.concat(partes);
}

// relatório "Consumo por cliente" com dados inventados
const BORDA = '+------------------+---------+--------+----------+----------+-------------------------------+--------------+-----+------------+----------------+--------+----------------+';
const linhaRel = (dh, placa, km, cupom, desc, qtd, un, preco, valor, desconto, final) =>
  `| ${dh} | ${placa} | ${String(km).padStart(7)}| ${cupom.padEnd(8)} | ${cupom.padEnd(8)} | ${desc.padEnd(29)} | ${qtd.padStart(12)} | ${un.padEnd(3)} | ${preco.padStart(10)} | ${valor.padStart(14)} | ${desconto.padStart(6)} | ${final.padStart(14)} |`;
function relatorioExemplo(linhas, total) {
  return [
    'AUTO POSTO FRONTEIRA LTDA',
    '-'.repeat(170),
    '      CONSUMO POR CLIENTE',
    '    Período: 01/04/2026 a 30/04/2026',
    BORDA,
    '|    Data/Hora     |  Placa  |   KM   | CP / NF  | Doc pgto |           Descrição           |  Quantidade  | Un. | Preço unit.|      Valor     |  Desc. |  Valor final   |',
    BORDA,
    ...linhas.map((l) => linhaRel(...l)),
    BORDA,
    `| Total do cliente                                                                          | ${total[0].padStart(12)} |     |            | ${total[1].padStart(14)} | ${total[2].padStart(6)} | ${total[3].padStart(14)} |`,
  ];
}

module.exports = { pdfDesenhado, relatorioExemplo };
