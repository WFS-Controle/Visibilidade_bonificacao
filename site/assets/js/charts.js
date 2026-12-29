/* Gráficos em SVG puro (sem biblioteca). Cores vêm das classes do CSS, então
 * acompanham o tema claro/escuro automaticamente. */
import { s, h, fmtInt, fmtPct } from './dom.js';

/** Barras verticais: quantas pessoas tiveram N dias com hora extra. */
export function graficoDistribuicao(distribuicao, limite) {
  const W = 520, H = 230, pe = 28, pd = 8, pt = 22, pb = 34;
  const max = Math.max(1, ...distribuicao.map((d) => d.qtd));
  const n = distribuicao.length;
  const slot = (W - pe - pd) / n, larg = Math.min(46, slot * 0.64);
  const svg = s('svg', {
    class: 'grafico', viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': 'Quantidade de colaboradores por número de dias com hora extra na semana'
  });
  svg.append(s('line', { class: 'eixo', x1: pe, x2: W - pd, y1: H - pb, y2: H - pb }));
  distribuicao.forEach((d, i) => {
    const x = pe + slot * i + (slot - larg) / 2;
    const alt = Math.round((H - pt - pb) * d.qtd / max);
    const dest = d.dias >= limite;
    svg.append(
      s('rect', { class: 'barra-g' + (dest ? ' barra-g--dest' : ''), x: x.toFixed(1), y: H - pb - alt, width: larg.toFixed(1), height: Math.max(alt, d.qtd ? 2 : 0), rx: 6 },
        s('title', {}, `${d.dias} dia(s): ${fmtInt(d.qtd)} colaborador(es)`)),
      s('text', { class: 'valor', x: (x + larg / 2).toFixed(1), y: H - pb - alt - 6, 'text-anchor': 'middle' }, d.qtd ? fmtInt(d.qtd) : ''),
      s('text', { x: (x + larg / 2).toFixed(1), y: H - 12, 'text-anchor': 'middle' }, String(d.dias))
    );
  });
  svg.append(s('text', { x: pe, y: 12 }, 'colaboradores'));
  const legenda = h('div', { class: 'legenda' },
    h('span', {}, h('i', { class: 'lg-dim' }), 'Menos de ' + limite + ' dias'),
    h('span', {}, h('i', { class: 'lg-dest' }), limite + ' dias ou mais (Sim)'),
    h('span', {}, 'Eixo: dias com hora extra na semana'));
  return h('div', {}, svg, legenda);
}

/** Barras horizontais: % da equipe com 5+ dias, por gestor. */
export function graficoEquipes(gestores, limite) {
  const linhas = gestores.slice(0, 12);
  const LH = Math.max(34, Math.min(46, Math.round(250 / Math.max(1, linhas.length)))), W = 520, pe = 150, pd = 74, pt = 4;
  const H = pt + linhas.length * LH + 4;
  const svg = s('svg', { class: 'grafico', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Percentual de cada equipe com ' + limite + ' dias ou mais de hora extra' });
  const maxPct = Math.max(10, ...linhas.map((g) => g.pct));
  linhas.forEach((g, i) => {
    const y = pt + i * LH;
    const larg = (W - pe - pd) * (g.pct / maxPct);
    const nome = g.gestor.length > 20 ? g.gestor.slice(0, 19) + '…' : g.gestor;
    svg.append(
      s('text', { x: pe - 10, y: y + LH / 2 + 4, 'text-anchor': 'end', class: 'valor' }, nome, s('title', {}, g.gestor)),
      s('rect', { class: 'barra-g barra-g--fundo', x: pe, y: y + LH / 2 - 7, width: W - pe - pd, height: 14, rx: 7 }),
      s('rect', { class: 'barra-g barra-g--dest', x: pe, y: y + LH / 2 - 7, width: Math.max(larg, g.pct ? 4 : 0).toFixed(1), height: 14, rx: 7 },
        s('title', {}, `${g.gestor}: ${g.cincoMais} de ${g.colaboradores}`)),
      s('text', { x: W - pd + 8, y: y + LH / 2 + 4, class: 'valor' }, `${fmtPct(g.pct, 1)}`)
    );
  });
  return svg;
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
