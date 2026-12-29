/* Painel da Diretoria: status das entregas (termos assinados) por setor e turno. */
import { h, icone, limpar, preencher, faixaQualidade, fmtHM, fmtInt, fmtPct, fmtDataHora, paraCsv, baixarCsv, paraTsv, copiarTexto, avisar } from './dom.js';
import { anel } from './charts.js';

const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ROTULO_STATUS = { ok: '100% concluído', parcial: 'Pendência parcial', nenhum: 'Nenhuma assinatura' };

export function painelDiretoria({ buscar }) {
  const raiz = h('div', { class: 'painel-diretoria' });
  const topo = h('div'), corpo = h('div');
  raiz.append(topo, corpo);
  let dados = null;

  async function carregar(forcar) {
    limpar(corpo).append(
      h('div', { class: 'grade-kpi' }, ...[0, 1, 2, 3].map(() => h('div', { class: 'esqueleto esq-kpi' }))),
      h('div', { class: 'esqueleto esq-bloco' }));
    const r = await buscar(!!forcar);
    if (!r.ok) {
      if (r.erro === 'sessao_invalida') return;
      limpar(corpo).append(h('div', { class: 'faixa faixa--erro', role: 'alert' }, icone('alerta'), h('span', {}, r.mensagem || 'Não foi possível carregar os dados.'),
        h('button', { class: 'btn', onclick: () => carregar(false) }, icone('refresh'), 'Tentar de novo')));
      return;
    }
    dados = r;
    desenhar();
  }

  function desenharTopo() {
    const minutos = (Date.now() - dados.lidoEm) / 60000;
    limpar(topo).append(h('div', { class: 'cabeca' },
      h('div', {},
        h('h1', {}, 'Status de entregas por setor e turno'),
        h('p', {}, 'Acompanhamento de conclusão (Assinados / Total) por turno e setor · bonificação de longo prazo ' + dados.periodo)),
      h('div', { class: 'acoes' },
        h('span', { class: 'atualizado' }, h('span', { class: 'ponto' + (minutos > 30 ? ' ponto--velho' : '') }), 'Dados lidos às ' + fmtDataHora(dados.lidoEm).split(' ')[1]),
        h('button', { class: 'btn', onclick: async (e) => { e.currentTarget.classList.add('is-loading'); e.currentTarget.disabled = true; await carregar(true); } }, icone('refresh'), h('span', { class: 'rot' }, 'Atualizar')),
        h('button', { class: 'btn', onclick: copiar }, icone('copy'), h('span', { class: 'rot' }, 'Copiar')),
        h('button', { class: 'btn', onclick: exportar }, icone('download'), h('span', { class: 'rot' }, 'Exportar CSV')),
        h('button', { class: 'btn btn--primary', onclick: () => window.print() }, icone('printer'), h('span', { class: 'rot' }, 'PDF / Imprimir')))));
  }

  function kpi(rotulo, valor, nota, nomeIcone, tom, extra) {
    return h('div', { class: 'card kpi' },
      h('div', { class: 'kpi__icone' + (tom ? ' kpi__icone--' + tom : '') }, icone(nomeIcone, 'ico--lg')),
      h('div', {}, h('div', { class: 'kpi__rotulo' }, rotulo), h('div', { class: 'kpi__valor num' }, valor), h('div', { class: 'kpi__nota' }, nota)), extra);
  }

  function celula(c, titulo, filtro, extraClasse) {
    if (!c || !c.n) return h('div', { class: 'celula celula--vazia' + (extraClasse || '') }, '–');
    return h('button', { class: 'celula celula--' + c.status + (extraClasse || ''), type: 'button',
      'aria-label': `${titulo}: ${c.a} de ${c.n} assinados (${c.pct}%). ${ROTULO_STATUS[c.status]}. Ver colaboradores`,
      onclick: () => abrirGaveta(titulo, dados.pessoas.filter(filtro)) },
    h('span', { class: 'num' }, `${c.a}/${c.n}`), h('small', {}, fmtPct(c.pct)));
  }

  function matriz() {
    const k = dados.kpis, turnos = dados.turnos;
    const cab = h('tr', {}, h('th', { class: 'setor' }, 'Setor'), ...turnos.map((t) => h('th', {}, t)), h('th', {}, 'Total'));
    const linhas = dados.setores.map((s) => h('tr', {},
      h('td', { class: 'setor' }, s.setor, h('small', {}, fmtInt(s.n) + ' colaboradores')),
      ...turnos.map((t) => h('td', {}, celula(s.celulas[t], `${s.setor} · ${t}`, (p) => p.s === s.setor && p.t === t))),
      h('td', {}, celula({ a: s.a, n: s.n, pct: s.pct, status: s.status }, `${s.setor} · todos os turnos`, (p) => p.s === s.setor, ' celula--total'))));
    const rodape = h('tr', {}, h('td', { class: 'setor' }, 'Total'),
      ...turnos.map((t) => h('td', {}, celula(dados.porTurno[t], `Turno ${t} · todos os setores`, (p) => p.t === t, ' celula--rodape'))),
      h('td', {}, celula({ a: k.assinados, n: k.total, pct: k.pct, status: k.assinados === k.total ? 'ok' : k.assinados === 0 ? 'nenhum' : 'parcial' }, 'Todos os setores e turnos', () => true, ' celula--rodape')));
    return h('div', { class: 'tabela-cx' }, h('table', { class: 'matriz' }, h('thead', {}, cab), h('tbody', {}, ...linhas, rodape)));
  }

  function desenhar() {
    desenharTopo();
    const k = dados.kpis;
    preencher(corpo,
      faixaQualidade(dados),
      h('section', { class: 'grade-kpi', 'aria-label': 'Indicadores' },
        kpi('Termos assinados', `${fmtInt(k.assinados)}/${fmtInt(k.total)}`, 'colaboradores com termo assinado', 'check', 'ok',
          h('div', { class: 'kpi__anel' }, anel(k.pct), h('span', { class: 'num' }, fmtPct(k.pct)))),
        kpi('Pendentes de assinatura', fmtInt(k.pendentes), fmtPct(100 - k.pct) + ' do total', 'alerta', k.pendentes ? 'warn' : 'ok'),
        kpi('Horas no período', fmtHM(k.horasTotal) + 'h', 'soma da coluna Total da planilha', 'clock'),
        kpi('Horas sem termo assinado', fmtHM(k.horasPendentes) + 'h', k.horasNaoAutorizadas ? 'horas não autorizadas: ' + fmtHM(k.horasNaoAutorizadas) + 'h' : 'sem horas não autorizadas', 'clock', 'warn')),
      h('section', { class: 'card', 'aria-label': 'Status por setor e turno' },
        h('div', { class: 'card__topo' }, h('div', {}, h('div', { class: 'card__titulo' }, 'Assinados / Total por setor e turno'), h('div', { class: 'card__sub' }, 'Clique em uma célula para ver os colaboradores'))),
        h('div', { class: 'card__corpo' }, matriz()),
        h('div', { class: 'legenda-status' },
          h('span', {}, h('i', { class: 'bolinha bolinha--ok' }), '100% concluído'),
          h('span', {}, h('i', { class: 'bolinha bolinha--parcial' }), 'Pendência parcial'),
          h('span', {}, h('i', { class: 'bolinha bolinha--nenhum' }), 'Nenhuma assinatura'))));
  }

  /* ---------- gaveta com a lista de colaboradores ---------- */
  function abrirGaveta(titulo, pessoas) {
    let aba = pessoas.some((p) => !p.a) ? 'pendentes' : 'todos', busca = '';
    const dlg = h('dialog', { class: 'gaveta', 'aria-label': titulo });
    const lista = h('div', { class: 'gaveta__corpo' });
    const resumo = h('div', { class: 'card__sub' });
    const filtrar = () => {
      const q = norm(busca).trim();
      return pessoas.filter((p) => (aba === 'todos' || (aba === 'pendentes' ? !p.a : p.a)) && (!q || norm(p.n).includes(q) || p.m.includes(q)))
        .sort((x, y) => (x.a === y.a ? (x.n < y.n ? -1 : 1) : x.a ? 1 : -1));
    };
    function desenharLista() {
      const itens = filtrar();
      const pend = pessoas.filter((p) => !p.a).length;
      limpar(resumo).append(`${fmtInt(pessoas.length)} colaboradores · ${fmtInt(pessoas.length - pend)} assinados · ${fmtInt(pend)} pendentes`);
      limpar(lista);
      if (!itens.length) { lista.append(h('div', { class: 'vazio' }, h('b', {}, 'Ninguém aqui'), 'Nenhum colaborador neste filtro.')); return; }
      lista.append(h('div', { class: 'tabela-cx' }, h('table', { class: 'dados' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Matrícula'), h('th', {}, 'Nome'), h('th', {}, 'Setor/Turno'), h('th', { class: 'dir' }, 'Horas'), h('th', { class: 'cen' }, 'Termo'))),
        h('tbody', {}, ...itens.map((p) => h('tr', {}, h('td', { class: 'num' }, p.m), h('td', { class: 'nome', title: p.n }, p.n), h('td', { class: 'mut' }, p.s + ' · ' + p.t),
          h('td', { class: 'dir num' }, p.h ? fmtHM(p.h) : '–'), h('td', { class: 'cen' }, h('span', { class: 'badge ' + (p.a ? 'badge--ok' : 'badge--warn') }, p.a ? 'Assinado' : 'Pendente'))))))));
    }
    const pil = (id, rot) => h('button', { class: 'pilula', 'aria-pressed': String(aba === id), onclick: (e) => {
      aba = id; dlg.querySelectorAll('.pilula').forEach((b) => b.setAttribute('aria-pressed', 'false')); e.currentTarget.setAttribute('aria-pressed', 'true'); desenharLista();
    } }, rot);
    dlg.append(h('div', { class: 'gaveta__in' },
      h('div', { class: 'gaveta__topo' }, h('div', {}, h('h2', {}, titulo), resumo),
        h('button', { class: 'btn btn--icon btn--ghost', 'aria-label': 'Fechar', onclick: () => dlg.close() }, icone('x'))),
      h('div', { class: 'gaveta__ferr' },
        h('div', { class: 'busca' }, icone('search'), h('input', { class: 'input input--busca', type: 'search', placeholder: 'Buscar nome ou matrícula', 'aria-label': 'Buscar', oninput: (e) => { busca = e.target.value; desenharLista(); } })),
        h('div', { class: 'pilulas' }, pil('pendentes', 'Pendentes'), pil('assinados', 'Assinados'), pil('todos', 'Todos'))),
      lista));
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    desenharLista();
    dlg.showModal();
  }

  /* ---------- exportar / copiar ---------- */
  const matrizTexto = () => {
    const cab = ['Matrícula', 'Nome', 'Setor', 'Turno', 'Horas (Total)', 'Termo'];
    const linhas = dados.pessoas.map((p) => [p.m, p.n, p.s, p.t, fmtHM(p.h), p.a ? 'ASSINADO' : 'PENDENTE']);
    return { cab, linhas };
  };
  async function copiar() { const m = matrizTexto(); avisar(await copiarTexto(paraTsv(m.cab, m.linhas)) ? 'Lista copiada: cole no Excel ou no Sheets' : 'Não foi possível copiar'); }
  function exportar() { const m = matrizTexto(); baixarCsv(`bonificacao-longo-prazo_${dados.periodo.replace(/[^\d]+/g, '-')}.csv`, paraCsv(m.cab, m.linhas)); }

  carregar(false);
  return raiz;
}
