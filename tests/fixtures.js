'use strict';
/**
 * Dados SINTÉTICOS para os testes (nomes e matrículas fictícios).
 * Nunca colocar dados reais da planilha neste repositório.
 */
const GESTORES = ['ANA GESTORA', 'BRUNO GESTOR', 'JOSÉ ÂNGELO', 'Gestor NãO Localizado'];

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hms = (seg) => {
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/** Aba semanal no mesmo layout da planilha real. */
function abaSemanal(rotuloDias, semente, quantidade) {
  const rnd = mulberry32(semente);
  const cab = ['Qtde', 'Matricula', 'Nome', 'Gestor', ...rotuloDias, 'Total', 'DADOS DE PAGAMENTO'];
  const linhas = [cab];
  for (let i = 1; i <= quantidade; i++) {
    const gestor = GESTORES[Math.floor(rnd() * GESTORES.length)];
    const dias = rotuloDias.map(() => (rnd() < 0.45 ? Math.floor(rnd() * 4 * 3600) + 600 : 0));
    const total = dias.reduce((a, b) => a + b, 0);
    linhas.push([String(i), String(50000 + i), `COLABORADOR TESTE ${String(i).padStart(3, '0')}`, gestor,
      ...dias.map((d) => (d ? hms(d) : '-')), total ? hms(total) : '-', '']);
  }
  // linhas vazias no fim (a planilha real tem centenas)
  for (let i = 0; i < 5; i++) linhas.push(new Array(cab.length).fill(''));
  return linhas;
}

const DIAS = (inicio) => ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((d, i) => `${inicio + i}/${d}.`);

/** Aba de longo prazo: tem DUAS colunas SETOR (D e K), como a real. */
function abaLongoPrazo() {
  const cab = ['Qtde', 'Matricula', 'Nome', 'Setor', 'Turno', 'Total', 'TERMO', 'AÇÃO', '', 'HORAS NAO AUTORIZADAS', 'SETOR'];
  const linhas = [cab];
  const dados = [
    // setorD, turno, total, termo, hna, setorK
    ['LIMPEZA', 'T3', '78:07:00', 'ASSINADO', '-', 'RAMPA NARROW'],
    ['LIMPEZA', 'T2', '64:45:00', 'ASSINADO', '-', 'RAMPA NARROW'],
    ['LIMPEZA', 'T3', '42:12:00', 'PENDENTE', '-', 'RAMPA WIDE'],
    ['ESTEIRA', 'T1', '55:39:00', 'ASSINADO', '-', 'ESTEIRA'],
    ['ESTEIRA', 'T1', '-', 'ASSINADO', '-', 'ESTEIRA'],           // total "-" (como no real)
    ['ESTEIRA', 'T4', '61:51:00', 'PENDENTE', '01:06:00', 'ESTEIRA'],
    ['SEGURANÇA', 'T4', '10:00:00', '', '-', 'SEGURANÇA'],        // termo em branco = não assinado
    ['SEGURANÇA', 'T4', '20:30:00', 'ASSINADO', '-', 'SEGURANÇA']
  ];
  dados.forEach((d, i) => linhas.push([String(i + 1), String(60000 + i), `PESSOA TESTE ${i + 1}`, d[0], d[1], d[2], d[3], '', '', d[4], d[5]]));
  for (let i = 0; i < 4; i++) linhas.push(new Array(11).fill(''));
  return linhas;
}

module.exports = { GESTORES, abaSemanal, abaLongoPrazo, DIAS, hms };
