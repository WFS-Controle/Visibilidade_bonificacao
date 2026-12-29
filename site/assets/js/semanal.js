/* Painel semanal: KPIs, gráficos e tabelas (Frequência 5/7, Gestor 5+, Consolidado). */
import { h, icone, limpar, faixaQualidade, fmtHM, fmtInt, fmtPct, fmtDataHora, paraCsv, baixarCsv, paraTsv, copiarTexto, avisar } from './dom.js';
import { graficoDistribuicao, graficoEquipes, anel } from './charts.js';

const POR_PAGINA = 50;

const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function classeCalor(seg) {
  if (!seg) return 'h0';
  if (seg < 3600) return 'h1';
  if (seg < 7200) return 'h2';
  if (seg < 14400) return 'h3';
  return 'h4';
}

export function painelSemanal({ buscar, usuario }) {
  const raiz = h('div', { class: 'painel-semanal' });
  const est = { dados: null, aba: 'frequencia', filtro: 'todos', busca: '', ordem: { col: 'nd', dir: -1 }, pagina: 1, imprimindo: false };
  let semanaAtual = null;

  const topo = h('div'), corpo = h('div');
  raiz.append(topo, corpo);

  /* ---------- carga ---------- */
  async function carregar(forcar) {
    desenharCarregando();
    const r = await buscar(semanaAtual, forcar);
    if (!r.ok) { if (r.erro !== 'sessao_invalida') desenharErro(r.mensagem); return; }
    est.dados = r; semanaAtual = r.semana.id; est.pagina = 1;
    desenharTudo();
  }

  function desenharCarregando() {
    limpar(corpo);
    corpo.append(
      h('div', { class: 'grade-kpi' }, ...[0, 1, 2, 3].map(() => h('div', { class: 'esqueleto esq-kpi' }))),
      h('div', { class: 'esqueleto esq-bloco' }));
  }

  function desenharErro(mensagem) {
    limpar(corpo);
    corpo.append(h('div', { class: 'faixa faixa--erro', role: 'alert' }, icone('alerta'), h('span', {}, mensagem || 'Não foi possível carregar os dados.'),
      h('button', { class: 'btn', onclick: () => carregar(false) }, icone('refresh'), 'Tentar de novo')));
  }

  /* ---------- cabeçalho ---------- */
  function desenharTopo() {
    const d = est.dados;
    const select = h('select', { class: 'select', 'aria-label': 'Semana', onchange: (e) => { semanaAtual = e.target.value; carregar(false); } },
      ...d.semanas.map((s) => h('option', { value: s.id, selected: s.id === d.semana.id }, 'Semana ' + s.rotulo)));
    const minutos = (Date.now() - d.lidoEm) / 60000;
    const btnAtualizar = h('button', { class: 'btn', onclick: async (e) => {
      const b = e.currentTarget; b.classList.add('is-loading'); b.disabled = true;
      await carregar(true);
    } }, icone('refresh'), h('span', { class: 'rot' }, 'Atualizar'));
    limpar(topo).append(h('div', { class: 'cabeca' },
      h('div', {},
        h('h1', {}, 'Bonificação semanal'),
        h('p', {}, usuario.perfil === 'DIRETORIA'
          ? 'Frequência de horas extras: quem fez hora extra em ' + d.limite + ' dos ' + d.semana.dias.length + ' dias da semana.'
          : 'Sua equipe: ' + usuario.equipes.join(', ') + '.')),
      h('div', { class: 'acoes' },
        h('span', { class: 'atualizado' }, h('span', { class: 'ponto' + (minutos > 30 ? ' ponto--velho' : '') }), 'Dados lidos às ' + fmtDataHora(d.lidoEm).split(' ')[1]),
        select, btnAtualizar,
        h('button', { class: 'btn', onclick: copiar }, icone('copy'), h('span', { class: 'rot' }, 'Copiar')),
        h('button', { class: 'btn', onclick: exportar }, icone('download'), h('span', { class: 'rot' }, 'Exportar CSV')),
        h('button', { class: 'btn btn--primary', onclick: imprimir }, icone('printer'), h('span', { class: 'rot' }, 'PDF / Imprimir')))));
  }

  /* ---------- KPIs e gráficos ---------- */
  function kpi(rotulo, valor, nota, nomeIcone, tom, extra) {
    return h('div', { class: 'card kpi' },
      h('div', { class: 'kpi__icone' + (tom ? ' kpi__icone--' + tom : '') }, icone(nomeIcone, 'ico--lg')),
      h('div', {}, h('div', { class: 'kpi__rotulo' }, rotulo), h('div', { class: 'kpi__valor num' }, valor), h('div', { class: 'kpi__nota' }, nota)),
      extra);
  }

  function desenharResumo() {
    const d = est.dados, k = d.kpis;
    const geral = usuario.perfil === 'DIRETORIA';
    const nodes = [
      h('section', { class: 'grade-kpi', 'aria-label': 'Indicadores' },
        kpi('Colaboradores com hora extra', fmtInt(k.colaboradores), geral ? 'em toda a operação' : 'na sua equipe', 'users'),
        kpi(d.limite + '+ dias com HE (Sim)', fmtInt(k.cincoMais), fmtPct(k.pctCincoMais, 1) + ' do total', 'check', 'ok',
          h('div', { class: 'kpi__anel' }, anel(k.pctCincoMais), h('span', { class: 'num' }, fmtPct(k.pctCincoMais)))),
        kpi('Abaixo de ' + d.limite + ' dias (Não)', fmtInt(k.menosCinco), fmtPct(100 - k.pctCincoMais, 1) + ' do total', 'alerta', 'warn'),
        kpi('Horas extras na semana', fmtHM(k.horasTotal) + 'h', 'média de ' + fmtHM(k.horasMedia) + 'h por pessoa', 'clock'))
    ];
    const cardDist = h('div', { class: 'card' },
      h('div', { class: 'card__topo' }, h('div', {}, h('div', { class: 'card__titulo' }, 'Distribuição por dias com hora extra'), h('div', { class: 'card__sub' }, 'Quantos colaboradores tiveram hora extra em 0, 1, 2… dias'))),
      h('div', { class: 'card__corpo' }, graficoDistribuicao(d.distribuicao, d.limite)));
    if (d.gestores.length > 1) {
      nodes.push(h('section', { class: 'grade-2' }, cardDist,
        h('div', { class: 'card' },
          h('div', { class: 'card__topo' }, h('div', {}, h('div', { class: 'card__titulo' }, 'Equipes: % com ' + d.limite + '+ dias'), h('div', { class: 'card__sub' }, 'Percentual de cada equipe que atingiu a frequência'))),
          h('div', { class: 'card__corpo' }, graficoEquipes(d.gestores, d.limite)))));
    } else {
      nodes.push(h('section', {}, cardDist));
    }
    return nodes;
  }

  /* ---------- dados filtrados ---------- */
  function pessoasFiltradas() {
    const d = est.dados, q = norm(est.busca).trim();
    let lista = d.pessoas;
    if (est.aba === 'gestor') lista = lista.filter((p) => p.ok);
    else if (est.filtro === 'sim') lista = lista.filter((p) => p.ok);
    else if (est.filtro === 'nao') lista = lista.filter((p) => !p.ok);
    if (q) lista = lista.filter((p) => norm(p.n).includes(q) || p.m.includes(q) || norm(p.g).includes(q));
    const { col, dir } = est.ordem;
    const dia = /^dia(\d+)$/.exec(col);
    const chave = (p) => (col === 'n' || col === 'g' ? norm(p[col]) : col === 'm' ? Number(p.m) || 0 : dia ? p.d[Number(dia[1])] : p[col]);
    return lista.slice().sort((a, b) => {
      const x = chave(a), y = chave(b);
      if (x < y) return -dir;
      if (x > y) return dir;
      if (b.t !== a.t) return b.t - a.t;
      return a.n < b.n ? -1 : 1;
    });
  }

  function ordenarPor(col) {
    est.ordem = est.ordem.col === col ? { col, dir: -est.ordem.dir } : { col, dir: col === 'n' || col === 'g' || col === 'm' ? 1 : -1 };
    est.pagina = 1; desenharTabela();
  }

  /* ---------- abas e tabela ---------- */
  const secaoTabela = h('section', { class: 'card', 'aria-label': 'Detalhamento' });

  function desenharSecaoTabela() {
    const d = est.dados;
    const abas = h('div', { class: 'abas', role: 'tablist' },
      ...[['frequencia', 'Frequência (' + d.limite + '/' + d.semana.dias.length + ' dias)'], ['gestor', 'Gestor (' + d.limite + '+ dias)'], ['consolidado', 'Consolidado por gestor']]
        .filter(([id]) => id !== 'consolidado' || d.gestores.length > 0)
        .map(([id, rot]) => h('button', { class: 'aba', role: 'tab', 'aria-selected': String(est.aba === id), onclick: () => { est.aba = id; est.pagina = 1; desenharSecaoTabela(); } }, rot)));
    limpar(secaoTabela).append(h('div', { class: 'ferramentas' }, abas), h('div', { id: 'area-tabela' }));
    desenharTabela();
  }

  function ferramentasFiltro() {
    const busca = h('div', { class: 'busca' }, icone('search'),
      h('input', { class: 'input input--busca', type: 'search', placeholder: 'Buscar nome, matrícula ou gestor', 'aria-label': 'Buscar', value: est.busca,
        oninput: (e) => { est.busca = e.target.value; est.pagina = 1; atualizarLista(); } }));
    const pil = (id, rot) => h('button', { class: 'pilula', 'aria-pressed': String(est.filtro === id), onclick: () => { est.filtro = id; est.pagina = 1; desenharTabela(); } }, rot);
    return h('div', { class: 'ferramentas' }, busca,
      est.aba === 'frequencia' ? h('div', { class: 'pilulas', role: 'group', 'aria-label': 'Filtro de frequência' }, pil('todos', 'Todos'), pil('sim', 'Somente Sim'), pil('nao', 'Somente Não')) : null);
  }

  let areaLista = null;
  function desenharTabela() {
    const area = secaoTabela.querySelector('#area-tabela');
    limpar(area);
    if (est.aba === 'consolidado') { areaLista = null; area.append(tabelaConsolidado()); aplicarLarguras(); return; }
    areaLista = h('div');
    area.append(ferramentasFiltro(), areaLista);
    atualizarLista();
  }

  function atualizarLista() {
    if (!areaLista) return;
    limpar(areaLista);
    const lista = pessoasFiltradas();
    if (!lista.length) {
      areaLista.append(h('div', { class: 'vazio' }, h('b', {}, 'Nenhum colaborador encontrado'), 'Ajuste a busca ou o filtro.'));
      return;
    }
    if (est.aba === 'gestor') { areaLista.append(listaPorGestor(lista)); return; }
    const total = lista.length;
    const porPag = est.imprimindo ? total : POR_PAGINA;
    const paginas = Math.max(1, Math.ceil(total / porPag));
    est.pagina = Math.min(est.pagina, paginas);
    const ini = (est.pagina - 1) * porPag;
    areaLista.append(tabelaFrequencia(lista.slice(ini, ini + porPag), ini), paginacao(total, ini, porPag, paginas));
  }

  function th(rot, col, classe) {
    const ativo = est.ordem.col === col;
    return h('th', { class: 'ord ' + (classe || ''), onclick: () => ordenarPor(col), 'aria-sort': ativo ? (est.ordem.dir > 0 ? 'ascending' : 'descending') : 'none' },
      rot, h('span', { class: 'seta' }, ativo ? (est.ordem.dir > 0 ? '▲' : '▼') : ''));
  }

  function tabelaFrequencia(linhas, offset) {
    const d = est.dados;
    const unico = d.gestores.length === 1;
    const cab = h('tr', {}, h('th', {}, '#'), th('Matrícula', 'm'), th('Nome', 'n'), unico ? null : th('Gestor', 'g'),
      ...d.semana.dias.map((dia, i) => th(dia, 'dia' + i, 'cen')), th('Dias', 'nd', 'cen'), th('Total', 't', 'dir'), h('th', { class: 'cen' }, 'Status'));
    const corpoTab = linhas.map((p, i) => h('tr', {},
      h('td', { class: 'mut num' }, String(offset + i + 1)),
      h('td', { class: 'num' }, p.m),
      h('td', { class: 'nome', title: p.n }, p.n),
      unico ? null : h('td', { class: 'mut' }, p.g),
      ...p.d.map((seg) => h('td', { class: 'calor ' + classeCalor(seg) }, seg ? fmtHM(seg) : '–')),
      h('td', { class: 'cen num' }, p.nd + '/' + p.d.length),
      h('td', { class: 'dir num', 'data-ordem': p.t }, h('b', {}, fmtHM(p.t))),
      h('td', { class: 'cen' }, h('span', { class: 'badge ' + (p.ok ? 'badge--ok' : 'badge--neutro') }, p.ok ? 'Sim' : 'Não'))));
    return h('div', { class: 'tabela-cx' }, h('table', { class: 'dados' }, h('thead', {}, cab), h('tbody', {}, ...corpoTab)));
  }

  function listaPorGestor(lista) {
    const grupos = new Map();
    lista.forEach((p) => { if (!grupos.has(p.g)) grupos.set(p.g, []); grupos.get(p.g).push(p); });
    const ordenados = [...grupos.entries()].sort((a, b) => b[1].length - a[1].length);
    return h('div', {}, ...ordenados.map(([g, ps], i) => h('details', { class: 'grupo', open: i < 3 || ordenados.length === 1 },
      h('summary', {}, icone('chevron'), h('span', {}, g), h('span', { class: 'grupo__qtd num' }, fmtInt(ps.length) + ' colaborador(es) · ' + fmtHM(ps.reduce((s, p) => s + p.t, 0)) + 'h')),
      h('div', { class: 'tabela-cx' }, h('table', { class: 'dados' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Matrícula'), h('th', {}, 'Nome'), h('th', { class: 'cen' }, 'Dias'), h('th', { class: 'dir' }, 'Total'))),
        h('tbody', {}, ...ps.map((p) => h('tr', {}, h('td', { class: 'num' }, p.m), h('td', { class: 'nome' }, p.n),
          h('td', { class: 'cen num' }, p.nd + '/' + p.d.length), h('td', { class: 'dir num' }, h('b', {}, fmtHM(p.t)))))))))));
  }

  function tabelaConsolidado() {
    const d = est.dados;
    const tot = d.gestores.reduce((a, g) => ({ c: a.c + g.colaboradores, s: a.s + g.cincoMais, h: a.h + g.horas }), { c: 0, s: 0, h: 0 });
    return h('div', { class: 'tabela-cx' }, h('table', { class: 'dados' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Gestor'), h('th', { class: 'dir' }, 'Colaboradores'), h('th', { class: 'dir' }, d.limite + '+ dias (Sim)'), h('th', { class: 'dir' }, 'Abaixo (Não)'), h('th', {}, '% Sim'), h('th', { class: 'dir' }, 'Horas totais'))),
      h('tbody', {}, ...d.gestores.map((g) => h('tr', {},
        h('td', { class: 'nome' }, g.gestor), h('td', { class: 'dir num' }, fmtInt(g.colaboradores)), h('td', { class: 'dir num' }, h('b', {}, fmtInt(g.cincoMais))),
        h('td', { class: 'dir num' }, fmtInt(g.colaboradores - g.cincoMais)),
        h('td', {}, h('div', { class: 'barra-pct' }, h('div', { class: 'barra-pct__trilho' }, h('div', { class: 'barra-pct__valor', 'data-w': g.pct })), h('span', { class: 'num' }, fmtPct(g.pct, 1)))),
        h('td', { class: 'dir num' }, fmtHM(g.horas) + 'h')))),
      h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', { class: 'dir num' }, fmtInt(tot.c)), h('td', { class: 'dir num' }, fmtInt(tot.s)), h('td', { class: 'dir num' }, fmtInt(tot.c - tot.s)),
        h('td', { class: 'num' }, fmtPct(tot.c ? tot.s * 100 / tot.c : 0, 1)), h('td', { class: 'dir num' }, fmtHM(tot.h) + 'h')))));
  }

  function paginacao(total, ini, porPag, paginas) {
    const fim = Math.min(total, ini + porPag);
    return h('div', { class: 'paginacao' },
      h('span', { class: 'num' }, `Mostrando ${fmtInt(ini + 1)}–${fmtInt(fim)} de ${fmtInt(total)}`),
      h('div', { class: 'acoes' },
        h('button', { class: 'btn', disabled: est.pagina <= 1, onclick: () => { est.pagina--; atualizarLista(); } }, icone('esquerda'), 'Anterior'),
        h('span', { class: 'num' }, `Página ${est.pagina} de ${paginas}`),
        h('button', { class: 'btn', disabled: est.pagina >= paginas, onclick: () => { est.pagina++; atualizarLista(); } }, 'Próxima', icone('direita'))));
  }

  /* ---------- exportar / copiar / imprimir ---------- */
  function matrizAtual() {
    const d = est.dados;
    if (est.aba === 'consolidado') {
      return { nome: 'consolidado-por-gestor', cab: ['Gestor', 'Colaboradores', d.limite + '+ dias (Sim)', 'Abaixo (Não)', '% Sim', 'Horas totais'],
        linhas: d.gestores.map((g) => [g.gestor, g.colaboradores, g.cincoMais, g.colaboradores - g.cincoMais, String(g.pct).replace('.', ',') + '%', fmtHM(g.horas)]) };
    }
    const lista = pessoasFiltradas();
    return { nome: est.aba === 'gestor' ? 'gestor-5mais-dias' : 'frequencia',
      cab: ['Matrícula', 'Nome', 'Gestor', ...d.semana.dias, 'Dias com HE', 'Total', 'Status'],
      linhas: lista.map((p) => [p.m, p.n, p.g, ...p.d.map((s) => (s ? fmtHM(s) : '-')), p.nd, fmtHM(p.t), p.ok ? 'Sim' : 'Não']) };
  }
  async function copiar() {
    const m = matrizAtual();
    avisar(await copiarTexto(paraTsv(m.cab, m.linhas)) ? 'Tabela copiada: cole no Excel ou no Sheets' : 'Não foi possível copiar', 'ok');
  }
  function exportar() {
    const m = matrizAtual();
    baixarCsv(`bonificacao-semanal_${est.dados.semana.rotulo.replace(/[^\d]+/g, '-')}_${m.nome}.csv`, paraCsv(m.cab, m.linhas));
  }
  function imprimir() { window.print(); }
  window.addEventListener('beforeprint', () => { if (!raiz.isConnected) return; est.imprimindo = true; if (areaLista) atualizarLista(); });
  window.addEventListener('afterprint', () => { if (!raiz.isConnected) return; est.imprimindo = false; if (areaLista) atualizarLista(); });

  function desenharTudo() {
    desenharTopo();
    limpar(corpo).append(faixaQualidade(est.dados), ...desenharResumo(), secaoTabela);
    desenharSecaoTabela();
    aplicarLarguras();
  }

  /* Largura das barrinhas de % (definida por CSSOM, compatível com a política CSP sem estilos inline). */
  function aplicarLarguras() {
    corpo.querySelectorAll('.barra-pct__valor[data-w]').forEach((el) => { el.style.width = Math.min(100, Number(el.dataset.w)) + '%'; });
  }

  carregar(false);
  return raiz;
}
