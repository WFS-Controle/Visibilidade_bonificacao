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

const CAB_TOTAL_HE = ['ID', 'Matrícula', 'Colaborador', 'Cargo', 'Posto', 'Data de referência', 'Total', 'Data e hora de justificativa',
  'Responsável pelo justificativa', 'Motivo', 'Observação', 'Justificativa', 'Detalhamento', 'Voo', 'Status do Ajuste', 'Motivo do Ajuste',
  'Gestor', 'Setor', 'Período', 'Status do Prazo', 'Modo de Pagamento', 'Base'];

/**
 * Aba bruta TOTAL HE (uma linha por lançamento), com 22 colunas como a real. Lançamentos comuns de ruído e
 * lançamentos "HORA EXTRA NÃO AUTORIZADA" com resultado conhecido (ver testes):
 *   semana 14/12-20/12 : 90001 (ANA) 0:10 em 14/12
 *   semana 21/12-27/12 : 90001 (ANA) 1:30 + 0:45 ; 90002 (BRUNO) 3:00 ; 90003 (sem gestor) 0:30 ; 90004 (ANA) 0:20
 *   semana 28/12-03/01 : 90005 (ANA) 1:00 em 29/12/2026 + 2:00 em 02/01/2027 + 0:15 em "1/1/2027" ; 01/01/2026 NÃO vale
 */
function abaTotalHE() {
  const linhas = [CAB_TOTAL_HE.slice()];
  let id = 1;
  const add = (mat, nome, data, total, motivo, gestor) => {
    const l = new Array(CAB_TOTAL_HE.length).fill('');
    l[0] = String(id++); l[1] = mat; l[2] = nome; l[5] = data; l[6] = total; l[9] = motivo; l[16] = gestor; l[18] = '11/12/2026 à 10/01/2027'; l[21] = 'GRU';
    linhas.push(l);
  };
  const NA = 'HORA EXTRA NÃO AUTORIZADA';
  // ruído: lançamentos autorizados (não podem aparecer)
  for (let i = 0; i < 60; i++) add(String(50000 + (i % 30)), `COLABORADOR TESTE ${i % 30}`, `${String(14 + (i % 14)).padStart(2, '0')}/12/2026`, '2:00:00', 'HORA EXTRA', 'ANA GESTORA');
  add('90001', 'FULANO NA UM', '14/12/2026', '0:10:00', NA, 'ANA GESTORA');
  add('90001', 'FULANO NA UM', '21/12/2026', '1:30:00', NA, 'ANA GESTORA');
  add('90001', 'FULANO NA UM', '23/12/2026', '0:45:00', 'Hora Extra Não Autorizada', 'ANA GESTORA');   // caixa diferente também vale
  add('90002', 'BELTRANO NA DOIS', '22/12/2026', '3:00:00', NA, 'BRUNO GESTOR');
  add('90003', 'CICLANO NA TRES', '27/12/2026', '0:30:00', NA, 'Gestor NãO Localizado');
  add('90004', 'DEUTRANO NA QUATRO', '27/12/2026', '0:20:00', NA, 'ANA GESTORA');
  add('90004', 'DEUTRANO NA QUATRO', '28/12/2026', '0:00:00', NA, 'ANA GESTORA');                    // zero hora: não aparece
  add('90005', 'FULANA NA CINCO', '29/12/2026', '1:00:00', NA, 'ANA GESTORA');
  add('90005', 'FULANA NA CINCO', '02/01/2027', '2:00:00', NA, 'ANA GESTORA');
  add('90005', 'FULANA NA CINCO', '1/1/2027', '0:15:00', NA, 'ANA GESTORA');                          // sem zero à esquerda
  add('90005', 'FULANA NA CINCO', '01/01/2026', '9:00:00', NA, 'ANA GESTORA');                       // mesmo dia/mês, ANO ANTERIOR: não vale
  add('90006', 'LANCAMENTO SEM DATA', '', '5:00:00', NA, 'ANA GESTORA');                              // sem data: ignorado
  for (let i = 0; i < 5; i++) linhas.push(new Array(CAB_TOTAL_HE.length).fill(''));
  return linhas;
}

module.exports = { GESTORES, abaSemanal, abaLongoPrazo, abaTotalHE, DIAS, hms };
