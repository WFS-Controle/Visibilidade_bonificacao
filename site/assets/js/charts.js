/* Gráficos em SVG puro (sem biblioteca). Cores vêm das classes do CSS, então
 * acompanham o tema claro/escuro automaticamente. */
import { s, h, fmtInt, fmtPct, fmtHM } from './dom.js';

/** Faixas de horas extras (barras em HTML, como uma tabela-gráfico): quantas pessoas (ou registros por dia)
 *  em cada faixa, o % do total e quanto das horas cada faixa concentra. As larguras (data-w) são aplicadas
 *  depois por CSSOM, porque a política de segurança não permite estilos escritos no HTML. */
export function graficoFaixas(dados, opcoes = {}) {
  const dia = dados.modo === 'dia';
  const max = Math.max(1, ...dados.faixas.map((f) => f.qtd));
  const unidade = dia ? 'registro(s)' : 'colaborador(es)';
  const linhas = dados.faixas.map((f, i) => h('div', {
    class: 'faixas__linha',
    title: `${f.rotulo}: ${fmtInt(f.qtd)} ${unidade} (${fmtPct(f.pct, 1)}) · somam ${fmtHM(f.segundos)}h, ${fmtPct(f.pctHoras, 1)} das horas`
  },
  h('span', { class: 'faixas__rotulo' }, f.rotulo),
  h('div', { class: 'barra-pct__trilho' }, h('div', { class: 'barra-pct__valor faixa-cor-' + i, 'data-w': (f.qtd * 100 / max).toFixed(1) })),
  h('b', { class: 'num dir' }, fmtInt(f.qtd)),
  h('span', { class: 'num dir mut' }, fmtPct(f.pct, 1)),
  h('span', { class: 'num dir mut faixas__col-horas' }, fmtPct(f.pctHoras, 1))));
  const cab = h('div', { class: 'faixas__cab', 'aria-hidden': 'true' },
    h('span', {}, dia ? 'Duração no dia' : (opcoes.rotuloTotal || 'Total na semana')), h('span'),
    h('span', { class: 'dir' }, dia ? 'Registros' : 'Pessoas'),
    h('span', { class: 'dir' }, dia ? '% registros' : '% pessoas'),
    h('span', { class: 'dir faixas__col-horas', title: 'Parte do total de horas extras feita por quem está na faixa' }, '% das horas'));
  const fatos = h('div', { class: 'faixas__fatos' }, ...dados.fatos.map((f) => h('div', { class: 'fato' },
    h('div', { class: 'fato__valor num' }, fmtHM(f.seg) + 'h'),
    h('div', { class: 'fato__rotulo' }, f.rotulo),
    h('div', { class: 'fato__nota' }, f.nota))));
  return h('div', { class: 'faixas', role: 'group', 'aria-label': dia ? 'Registros por faixa de duração da hora extra no dia' : 'Colaboradores por faixa de horas extras na semana' },
    cab, ...linhas, fatos);
}

/** Barras verticais por DATA: quantos colaboradores tiveram hora extra em cada dia do período. */
export function graficoPorData(datas, porDia, selecionados) {
  const filtrando = !!(selecionados && selecionados.size);
  const n = datas.length;
  const W = 520, H = 300, pe = 6, pd = 6, pt = 32, pb = 62;
  const max = Math.max(1, ...porDia.map((d) => d.pessoas));
  const slot = (W - pe - pd) / Math.max(1, n), larg = Math.min(46, slot * 0.62);
  const svg = s('svg', {
    class: 'grafico', viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': 'Quantidade de colaboradores com hora extra em cada data do período'
  });
  svg.append(s('line', { class: 'eixo', x1: pe, x2: W - pd, y1: H - pb, y2: H - pb }));
  datas.forEach((dt, i) => {
    const v = porDia[i] || { pessoas: 0, segundos: 0 };
    const cx = pe + slot * i + slot / 2, x = cx - larg / 2;
    const alt = Math.round((H - pt - pb) * v.pessoas / max);
    const nomeDia = dt.dia ? dt.dia + ' ' + dt.data : dt.data;
    svg.append(
      s('rect', { class: 'barra-g' + (!filtrando || selecionados.has(i) ? ' barra-g--dest' : ''), x: x.toFixed(1), y: H - pb - alt, width: larg.toFixed(1), height: Math.max(alt, v.pessoas ? 2 : 0), rx: 6 },
        s('title', {}, `${nomeDia}: ${fmtInt(v.pessoas)} colaborador(es) com hora extra · ${fmtHM(v.segundos)}h no dia`)),
      s('text', { class: 'valor', x: cx.toFixed(1), y: H - pb - alt - 6, 'text-anchor': 'middle' }, fmtInt(v.pessoas)),
      s('text', { class: 'data', x: cx.toFixed(1), y: H - pb + 18, 'text-anchor': 'middle' }, dt.data),
      dt.dia ? s('text', { class: 'dia-semana' + (dt.fimDeSemana ? ' dia-semana--fds' : ''), x: cx.toFixed(1), y: H - pb + 33, 'text-anchor': 'middle' }, dt.dia) : null,
      s('text', { class: 'horas', x: cx.toFixed(1), y: H - pb + 49, 'text-anchor': 'middle' }, fmtHM(v.segundos) + 'h')
    );
  });
  const legenda = h('div', { class: 'legenda' },
    h('span', {}, h('i', { class: 'lg-dest' }), 'Colaboradores com pelo menos 1 hora extra no dia'),
    filtrando ? h('span', {}, h('i', { class: 'lg-dim' }), 'Dias fora do filtro') : null,
    h('span', {}, 'Abaixo de cada data: total de horas extras do dia'));
  return h('div', {}, svg, legenda);
}

/** Ranking de equipes (barras em HTML), do maior para o menor % da equipe com N+ dias, em duas colunas.
 *  As larguras são aplicadas depois (data-w) por CSSOM, porque a política de segurança não permite estilos escritos no HTML. */
export function rankingEquipes(gestores) {
  const linhas = gestores.slice().sort((a, b) => b.pct - a.pct || b.colaboradores - a.colaboradores || (a.gestor < b.gestor ? -1 : 1)).slice(0, 16);
  const maxPct = Math.max(10, ...linhas.map((g) => g.pct));
  const linha = (g) => h('div', { class: 'ranking__linha' },
    h('div', { class: 'ranking__nome', title: g.gestor }, g.gestor,
      h('small', {}, `${fmtInt(g.cincoMais)} de ${fmtInt(g.colaboradores)} colaboradores`)),
    h('div', { class: 'barra-pct__trilho' }, h('div', { class: 'barra-pct__valor', 'data-w': (g.pct * 100 / maxPct).toFixed(1) })),
    h('div', { class: 'ranking__valor num' }, fmtPct(g.pct, 1)));
  const meio = Math.ceil(linhas.length / 2);
  return h('div', { class: 'ranking' },
    h('div', { class: 'ranking__col' }, ...linhas.slice(0, meio).map(linha)),
    meio < linhas.length ? h('div', { class: 'ranking__col' }, ...linhas.slice(meio).map(linha)) : null);
}

/** Anel de percentual (0–100). */
export function anel(pct, azul) {
  const r = 22, c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct));
  return s('svg', { viewBox: '0 0 56 56', width: 56, height: 56, 'aria-hidden': 'true' },
    s('circle', { class: 'anel-fundo', cx: 28, cy: 28, r, fill: 'none', 'stroke-width': 6 }),
    s('circle', { class: 'anel-valor' + (azul ? ' anel-valor--azul' : ''), cx: 28, cy: 28, r, fill: 'none', 'stroke-width': 6, 'stroke-linecap': 'round',
      'stroke-dasharray': `${(c * v / 100).toFixed(1)} ${c.toFixed(1)}`, transform: 'rotate(-90 28 28)' }));
}
