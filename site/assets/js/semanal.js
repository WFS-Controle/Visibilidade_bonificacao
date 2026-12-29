/* Painel semanal: KPIs, gráficos e tabelas (Frequência 5/7, Gestor 5+, Consolidado). */
import { h, icone, limpar, preencher, faixaQualidade, fmtHM, fmtInt, fmtPct, fmtDataHora, paraCsv, baixarCsv, paraTsv, copiarTexto, avisar } from './dom.js';
import { graficoFaixas, graficoPorData, rankingEquipes, anel } from './charts.js';
import { resumir, filtrarPorGestor, listarGestores, datasDaSemana, faixasDeHoras, aplicarDias } from './calculos.js';
import { logoCheia } from './marca.js';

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
  const est = {
    dados: null, aba: 'frequencia', filtro: 'todos', busca: '', ordem: { col: 'nd', dir: -1 }, pagina: 1, imprimindo: false,
    gestor: 'todos',          // filtro por gestor ('todos' ou a chave do gestor)
    datas: [],                // datas reais de cada coluna de dia
    listaGestores: [],        // gestores presentes nos dados (para o seletor)
    geral: null,              // indicadores sem filtro de gestor
    resumo: null,             // indicadores do que está filtrado na tela
    abertos: new Set(),       // gestores com a lista aberta (por padrão todas ficam fechadas)
    modoFaixas: 'semana',     // gráfico de faixas de horas: 'semana' (total do colaborador) ou 'dia'
    dias: new Set(),          // filtro por dias: índices das colunas de dia marcadas (vazio = todos os dias)
    pessoasVisao: [],         // pessoas depois dos filtros de gestor e de dias (base de KPIs, faixas e tabela)
    porDia: []                // colaboradores/horas por data (só filtro de gestor: mostra também os dias fora do filtro de dias)
  };
  let semanaAtual = null;

  const topo = h('div'), corpo = h('div');
  const impressao = h('div', { class: 'cabeca-impressao' });   // cabeçalho que só aparece ao imprimir / salvar em PDF
  const areaResumo = h('div');
  raiz.append(topo, corpo);

  const nomeGestor = () => { const g = est.listaGestores.find((x) => x.chave === est.gestor); return g ? g.nome : ''; };
  const filtrado = () => est.gestor !== 'todos';

  /* Filtro por dias: marcar todos os dias equivale a não filtrar. */
  const diasAtivos = () => est.dias.size > 0 && est.dias.size < est.datas.length;
  const diasEfetivos = () => (diasAtivos() ? est.dias : null);
  const indicesDias = () => [...est.dias].sort((a, b) => a - b);
  const colunasVisiveis = () => (diasAtivos() ? indicesDias() : est.datas.map((_, i) => i));
  const nomeDia = (i) => (est.datas[i].dia ? est.datas[i].data + ' ' + est.datas[i].dia : est.datas[i].data);
  const rotuloDias = () => {
    if (!diasAtivos()) return 'Todos os dias';
    const idx = indicesDias();
    return idx.length <= 3 ? idx.map((i) => est.datas[i].data).join(', ') : idx.length + ' dias';
  };
  const textoDias = () => indicesDias().map(nomeDia).join(', ');

  function recalcular() {
    const d = est.dados, nd = d.semana.dias.length;
    est.geral = resumir(d.pessoas, d.limite, nd);
    const doGestor = filtrado() ? filtrarPorGestor(d.pessoas, est.gestor) : d.pessoas;
    est.porDia = (filtrado() ? resumir(doGestor, d.limite, nd) : est.geral).porDia;
    est.pessoasVisao = aplicarDias(doGestor, diasEfetivos());
    est.resumo = est.pessoasVisao === doGestor && !filtrado() ? est.geral : resumir(est.pessoasVisao, d.limite, nd);
  }

  function escolherGestor(chave) {
    est.gestor = chave; est.pagina = 1;
    recalcular(); atualizarResumo(); desenharTabela();
  }

  /* Marcar/desmarcar dias: só refaz indicadores, gráficos e lista (a barra de filtros, com o menu aberto, fica como está). */
  function escolherDias(indices) {
    est.dias = new Set(indices); est.pagina = 1;
    recalcular(); atualizarResumo(); atualizarLista();
  }

  function limparFiltros() {
    est.gestor = 'todos'; est.dias = new Set(); est.pagina = 1;
    recalcular(); atualizarResumo(); desenharTabela();
  }

  /* ---------- carga ---------- */
  async function carregar(forcar) {
    desenharCarregando();
    const r = await buscar(semanaAtual, forcar);
    if (!r.ok) { if (r.erro !== 'sessao_invalida') desenharErro(r.mensagem); return; }
    if (est.dados && est.dados.semana.id !== r.semana.id) est.dias = new Set();   // as datas mudam de uma semana para outra
    est.dados = r; semanaAtual = r.semana.id; est.pagina = 1;
    est.datas = datasDaSemana(r.semana);
    est.listaGestores = listarGestores(r.pessoas);
    if (filtrado() && !est.listaGestores.some((g) => g.chave === est.gestor)) est.gestor = 'todos';
    recalcular();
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
    preencher(topo, impressao, h('div', { class: 'cabeca' },
      h('div', {},
        h('div', { class: 'cabeca__eyebrow' }, 'Acompanhamento de horas extras'),
        h('h1', {}, 'Bonificação semanal'),
        h('p', {}, usuario.perfil === 'DIRETORIA'
          ? 'Frequência de horas extras: quem fez hora extra em ' + d.limite + ' dos ' + d.semana.dias.length + ' dias da semana.'
          : 'Sua equipe: ' + usuario.equipes.join(', ') + '.'),
        h('p', { class: 'fonte', title: 'As horas extras exibidas neste painel são os dados recebidos do Nexti.' }, icone('info'), 'Horas extras conforme dados recebidos do Nexti')),
      h('div', { class: 'acoes' },
        h('span', { class: 'atualizado' }, h('span', { class: 'ponto' + (minutos > 30 ? ' ponto--velho' : '') }), 'Dados lidos às ' + fmtDataHora(d.lidoEm).split(' ')[1]),
        select, btnAtualizar,
        h('button', { class: 'btn', onclick: copiar }, icone('copy'), h('span', { class: 'rot' }, 'Copiar')),
        h('button', { class: 'btn', onclick: exportar }, icone('download'), h('span', { class: 'rot' }, 'Exportar CSV')),
        h('button', { class: 'btn btn--primary', onclick: imprimir }, icone('printer'), h('span', { class: 'rot' }, 'PDF / Imprimir')))));
  }

  function atualizarImpressao() {
    const d = est.dados;
    preencher(impressao, logoCheia(), h('div', { class: 'cabeca-impressao__txt' },
      h('b', {}, 'Painel de Bonificação · Bonificação semanal'),
      h('span', {}, 'Semana ' + d.semana.rotulo + (filtrado() ? ' · Equipe de ' + nomeGestor() : '') + (diasAtivos() ? ' · Dias: ' + textoDias() : '')),
      h('span', {}, 'Horas extras conforme dados recebidos do Nexti · gerado em ' + fmtDataHora(Date.now()))));
  }

  /* ---------- KPIs e gráficos ---------- */
  function kpi(rotulo, valor, nota, nomeIcone, tom, extra) {
    return h('div', { class: 'card kpi' },
      h('div', { class: 'kpi__icone' + (tom ? ' kpi__icone--' + tom : '') }, icone(nomeIcone, 'ico--lg')),
      h('div', {}, h('div', { class: 'kpi__rotulo' }, rotulo), h('div', { class: 'kpi__valor num' }, valor), h('div', { class: 'kpi__nota' }, nota)),
      extra);
  }

  function desenharResumo() {
    const d = est.dados, k = est.resumo.kpis, dias = diasAtivos();
    const escopo = dias ? 'com hora extra nos dias selecionados'
      : filtrado() ? 'na equipe de ' + nomeGestor() : usuario.perfil === 'DIRETORIA' ? 'em toda a operação' : 'na sua equipe';
    const nodes = [];
    if (filtrado() || dias) {
      const partes = [];
      if (filtrado()) partes.push(['Equipe de ', h('b', {}, nomeGestor())]);
      if (dias) partes.push(['Dias: ', h('b', {}, textoDias())]);
      nodes.push(h('div', { class: 'filtro-ativo', role: 'status' }, icone(dias && !filtrado() ? 'calendario' : 'users'),
        h('span', {}, 'Exibindo somente: ', ...partes.flatMap((p, i) => (i ? [' · ', ...p] : p)), ' · ' + fmtInt(k.colaboradores) + ' colaboradores com hora extra'
          + (dias ? '. A regra de ' + d.limite + '+ dias continua sendo a da semana inteira.' : '')),
        h('button', { class: 'btn btn--sm', type: 'button', onclick: limparFiltros }, icone('x', 'ico--sm'), filtrado() && dias ? 'Limpar filtros' : 'Limpar filtro')));
    }
    nodes.push(
      h('section', { class: 'grade-kpi', 'aria-label': 'Indicadores' },
        kpi('Colaboradores com hora extra', fmtInt(k.colaboradores), escopo, 'users'),
        kpi(d.limite + '+ dias com HE (Sim)', fmtInt(k.cincoMais), fmtPct(k.pctCincoMais, 1) + ' do total' + (dias ? ' · semana inteira' : ''), 'check', 'ok',
          h('div', { class: 'kpi__anel' }, anel(k.pctCincoMais), h('span', { class: 'num' }, fmtPct(k.pctCincoMais)))),
        kpi('Abaixo de ' + d.limite + ' dias (Não)', fmtInt(k.menosCinco), fmtPct(k.colaboradores ? 100 - k.pctCincoMais : 0, 1) + ' do total' + (dias ? ' · semana inteira' : ''), 'alerta', 'warn'),
        kpi(dias ? 'Horas extras nos dias selecionados' : 'Horas extras na semana', fmtHM(k.horasTotal) + 'h', 'média de ' + fmtHM(k.horasMedia) + 'h por pessoa', 'clock', 'neutro')),
      h('section', { class: 'grade-2' },
        h('div', { class: 'card' },
          h('div', { class: 'card__topo' }, h('div', {}, h('div', { class: 'card__titulo' }, 'Colaboradores com hora extra por dia'),
            h('div', { class: 'card__sub' }, dias ? 'Barras vermelhas: dias selecionados · período ' + d.semana.rotulo : 'Cada barra é uma data do período ' + d.semana.rotulo))),
          h('div', { class: 'card__corpo' }, graficoPorData(est.datas, est.porDia, diasEfetivos()))),
        cardFaixas()));
    if (!filtrado() && est.geral.gestores.length > 1) {
      nodes.push(h('section', { class: 'bloco' }, h('div', { class: 'card' },
        h('div', { class: 'card__topo' }, h('div', {}, h('div', { class: 'card__titulo' }, 'Equipes: % com ' + d.limite + '+ dias'),
          h('div', { class: 'card__sub' }, 'Percentual de cada equipe que atingiu a frequência' + (dias ? ' · semana inteira, não muda com o filtro de dias' : '')))),
        h('div', { class: 'card__corpo' }, rankingEquipes(est.geral.gestores)))));
    }
    return nodes;
  }

  /* Faixas de horas extras: responde "quantas pessoas fazem pouca, média ou muita hora extra" e
   * "onde as horas se concentram". Chave para ver o total da semana de cada pessoa ou a duração por dia. */
  function cardFaixas() {
    const dia = est.modoFaixas === 'dia';
    const dados = faixasDeHoras(est.pessoasVisao, est.modoFaixas);
    const dias = diasAtivos();
    const escolher = (modo) => { est.modoFaixas = modo; atualizarResumo(); };
    const pil = (modo, rot) => h('button', { class: 'pilula', type: 'button', 'aria-pressed': String(est.modoFaixas === modo), onclick: () => escolher(modo) }, rot);
    return h('div', { class: 'card' },
      h('div', { class: 'card__topo' },
        h('div', {},
          h('div', { class: 'card__titulo' }, dia ? 'Duração da hora extra em cada dia' : 'Horas extras por colaborador'),
          h('div', { class: 'card__sub' }, dia
            ? 'Cada registro é um colaborador em um dia · ' + fmtInt(dados.total) + (dias ? ' registros nos dias selecionados' : ' registros na semana')
            : dias ? 'Total de horas de cada colaborador nos dias selecionados' : 'Quantos colaboradores fizeram cada faixa de horas na semana')),
        h('div', { class: 'pilulas', role: 'group', 'aria-label': 'Forma de agrupar' }, pil('semana', 'Na semana'), pil('dia', 'Por dia'))),
      h('div', { class: 'card__corpo' }, graficoFaixas(dados, { rotuloTotal: dias ? 'Total nos dias' : 'Total na semana' })));
  }

  function atualizarResumo() {
    preencher(areaResumo, ...desenharResumo());
    atualizarImpressao();
    aplicarLarguras();
  }

  /* ---------- dados filtrados ---------- */
  function pessoasFiltradas() {
    const d = est.dados, q = norm(est.busca).trim();
    let lista = est.pessoasVisao;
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
        .filter(([id]) => id !== 'consolidado' || est.geral.gestores.length > 0)
        .map(([id, rot]) => h('button', { class: 'aba', role: 'tab', 'aria-selected': String(est.aba === id), onclick: () => { est.aba = id; est.pagina = 1; desenharSecaoTabela(); } }, rot)));
    limpar(secaoTabela).append(h('div', { class: 'ferramentas' }, abas), h('div', { id: 'area-tabela' }));
    desenharTabela();
  }

  function seletorGestor() {
    if (est.listaGestores.length < 2) return null;
    return h('select', { class: 'select select--filtro', 'aria-label': 'Filtrar por gestor', onchange: (e) => escolherGestor(e.target.value) },
      h('option', { value: 'todos', selected: !filtrado() }, 'Todos os gestores (' + fmtInt(est.dados.pessoas.length) + ')'),
      ...est.listaGestores.map((g) => h('option', { value: g.chave, selected: g.chave === est.gestor }, g.nome + ' (' + fmtInt(g.qtd) + ')')));
  }

  /* Lista suspensa com caixas de seleção: marque um ou mais dias; sem nenhum marcado, vale a semana inteira. */
  function seletorDias() {
    const d = est.dados;
    const doGestor = filtrado() ? filtrarPorGestor(d.pessoas, est.gestor) : d.pessoas;
    const rotulo = h('span', { class: 'dias-filtro__rotulo' }, rotuloDias());
    const botao = h('button', { class: 'btn btn--filtro', type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false' },
      icone('calendario'), rotulo, icone('baixo', 'ico--sm'));
    const caixas = est.datas.map((x, i) => {
      const qtd = doGestor.filter((p) => p.d[i] > 0).length;
      const cx = h('input', { type: 'checkbox', checked: est.dias.has(i), onchange: () => {
        if (cx.checked) est.dias.add(i); else est.dias.delete(i);
        escolherDias(est.dias); rotulo.textContent = rotuloDias(); botao.classList.toggle('btn--ativo', diasAtivos());
      } });
      return h('label', { class: 'dias-opcao' }, cx,
        h('span', { class: 'dias-opcao__data num' }, x.data), h('span', { class: 'dias-opcao__dia' }, x.dia),
        h('span', { class: 'dias-opcao__qtd num' }, fmtInt(qtd) + ' colab.'));
    });
    const menu = h('div', { class: 'dias-menu', role: 'group', 'aria-label': 'Dias do período', hidden: true },
      h('div', { class: 'dias-menu__topo' }, h('span', {}, 'Marque um ou mais dias'),
        h('button', { class: 'link', type: 'button', onclick: () => { escolherDias([]); caixas.forEach((l) => { l.querySelector('input').checked = false; }); rotulo.textContent = rotuloDias(); botao.classList.remove('btn--ativo'); } }, 'Limpar')),
      ...caixas,
      h('div', { class: 'dias-menu__rodape' }, 'Sem nenhum dia marcado, vale a semana inteira.'));
    const caixa = h('div', { class: 'dias-filtro' }, botao, menu);
    botao.classList.toggle('btn--ativo', diasAtivos());

    const fechar = () => {
      menu.hidden = true; botao.setAttribute('aria-expanded', 'false');
      document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', tecla);
    };
    const fora = (e) => { if (!caixa.isConnected) { fechar(); return; } if (!caixa.contains(e.target)) fechar(); };
    const tecla = (e) => { if (e.key === 'Escape') { fechar(); botao.focus(); } };
    botao.addEventListener('click', () => {
      if (!menu.hidden) { fechar(); return; }
      menu.hidden = false; botao.setAttribute('aria-expanded', 'true');
      document.addEventListener('mousedown', fora); document.addEventListener('keydown', tecla);
    });
    return caixa;
  }

  function ferramentasFiltro() {
    const busca = h('div', { class: 'busca' }, icone('search'),
      h('input', { class: 'input input--busca', type: 'search', placeholder: 'Buscar nome, matrícula ou gestor', 'aria-label': 'Buscar', value: est.busca,
        oninput: (e) => { est.busca = e.target.value; est.pagina = 1; atualizarLista(); } }));
    const pil = (id, rot) => h('button', { class: 'pilula', 'aria-pressed': String(est.filtro === id), onclick: () => { est.filtro = id; est.pagina = 1; desenharTabela(); } }, rot);
    return h('div', { class: 'ferramentas' }, busca, seletorGestor(), seletorDias(),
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
    const unico = est.listaGestores.length === 1 || filtrado();   // coluna Gestor sobra se só há uma equipe na tela
    const cols = colunasVisiveis();
    const cab = h('tr', {}, h('th', {}, '#'), th('Matrícula', 'm'), th('Nome', 'n'), unico ? null : th('Gestor', 'g'),
      ...cols.map((i) => { const x = est.datas[i]; return th(h('span', { class: 'th-dia', title: x.dia ? x.dia + ' ' + x.data : x.data }, x.data, x.dia ? h('small', {}, x.dia) : null), 'dia' + i, 'cen'); }),
      th('Dias', 'nd', 'cen'), th(diasAtivos() ? 'Total (dias)' : 'Total', 't', 'dir'), h('th', { class: 'cen' }, 'Status'));
    const corpoTab = linhas.map((p, i) => h('tr', {},
      h('td', { class: 'mut num' }, String(offset + i + 1)),
      h('td', { class: 'num' }, p.m),
      h('td', { class: 'nome', title: p.n }, p.n),
      unico ? null : h('td', { class: 'mut' }, p.g),
      ...cols.map((i) => h('td', { class: 'calor ' + classeCalor(p.d[i]) }, p.d[i] ? fmtHM(p.d[i]) : '–')),
      h('td', { class: 'cen num' }, p.nd + '/' + p.d.length),
      h('td', { class: 'dir num', 'data-ordem': p.t }, h('b', {}, fmtHM(p.t))),
      h('td', { class: 'cen' }, h('span', { class: 'badge ' + (p.ok ? 'badge--ok' : 'badge--neutro') }, p.ok ? 'Sim' : 'Não'))));
    return h('div', { class: 'tabela-cx' }, h('table', { class: 'dados' }, h('thead', {}, cab), h('tbody', {}, ...corpoTab)));
  }

  /* Cada gestor é uma lista suspensa, FECHADA por padrão (abre só quem a pessoa abrir; ao imprimir, tudo aberto).
   * Se só houver um gestor na tela, a lista já vem aberta, pois não há o que comparar nem rolar. */
  function listaPorGestor(lista) {
    const grupos = new Map();
    lista.forEach((p) => { if (!grupos.has(p.g)) grupos.set(p.g, []); grupos.get(p.g).push(p); });
    const ordenados = [...grupos.entries()].sort((a, b) => b[1].length - a[1].length);
    const unico = ordenados.length === 1;
    const itens = ordenados.map(([g, ps]) => h('details', { class: 'grupo', open: unico || est.imprimindo || est.abertos.has(g) },
      h('summary', { onclick: (e) => {
        const det = e.currentTarget.parentElement;
        setTimeout(() => { if (est.imprimindo) return; if (det.open) est.abertos.add(g); else est.abertos.delete(g); }, 0);
      } }, icone('chevron'), h('span', {}, g), h('span', { class: 'grupo__qtd num' }, fmtInt(ps.length) + ' colaborador(es) · ' + fmtHM(ps.reduce((s, p) => s + p.t, 0)) + 'h')),
      h('div', { class: 'tabela-cx' }, h('table', { class: 'dados' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Matrícula'), h('th', {}, 'Nome'), h('th', { class: 'cen' }, 'Dias'), h('th', { class: 'dir' }, diasAtivos() ? 'Total (dias)' : 'Total'))),
        h('tbody', {}, ...ps.map((p) => h('tr', {}, h('td', { class: 'num' }, p.m), h('td', { class: 'nome' }, p.n),
          h('td', { class: 'cen num' }, p.nd + '/' + p.d.length), h('td', { class: 'dir num' }, h('b', {}, fmtHM(p.t))))))))));
    const barra = unico ? null : h('div', { class: 'grupos-ferr' },
      h('span', {}, fmtInt(ordenados.length) + ' gestores · clique no nome para abrir a lista da equipe'),
      h('span', { class: 'acoes' },
        h('button', { class: 'btn btn--sm', type: 'button', onclick: () => { est.abertos = new Set(ordenados.map(([g]) => g)); atualizarLista(); } }, 'Expandir todos'),
        h('button', { class: 'btn btn--sm', type: 'button', onclick: () => { est.abertos.clear(); atualizarLista(); } }, 'Recolher todos')));
    return h('div', {}, barra, ...itens);
  }

  function tabelaConsolidado() {
    const d = est.dados, gestores = est.geral.gestores;
    const tot = gestores.reduce((a, g) => ({ c: a.c + g.colaboradores, s: a.s + g.cincoMais, h: a.h + g.horas }), { c: 0, s: 0, h: 0 });
    return h('div', {}, diasAtivos() ? h('p', { class: 'nota-aba' }, icone('info', 'ico--sm'), 'Esta visão consolidada considera a semana inteira, sem o filtro de dias.') : null,
      h('div', { class: 'tabela-cx' }, h('table', { class: 'dados' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Gestor'), h('th', { class: 'dir' }, 'Colaboradores'), h('th', { class: 'dir' }, d.limite + '+ dias (Sim)'), h('th', { class: 'dir' }, 'Abaixo (Não)'), h('th', {}, '% Sim'), h('th', { class: 'dir' }, 'Horas totais'))),
      h('tbody', {}, ...gestores.map((g) => h('tr', {},
        h('td', { class: 'nome' }, g.gestor), h('td', { class: 'dir num' }, fmtInt(g.colaboradores)), h('td', { class: 'dir num' }, h('b', {}, fmtInt(g.cincoMais))),
        h('td', { class: 'dir num' }, fmtInt(g.colaboradores - g.cincoMais)),
        h('td', {}, h('div', { class: 'barra-pct' }, h('div', { class: 'barra-pct__trilho' }, h('div', { class: 'barra-pct__valor', 'data-w': g.pct })), h('span', { class: 'num' }, fmtPct(g.pct, 1)))),
        h('td', { class: 'dir num' }, fmtHM(g.horas) + 'h')))),
      h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', { class: 'dir num' }, fmtInt(tot.c)), h('td', { class: 'dir num' }, fmtInt(tot.s)), h('td', { class: 'dir num' }, fmtInt(tot.c - tot.s)),
        h('td', { class: 'num' }, fmtPct(tot.c ? tot.s * 100 / tot.c : 0, 1)), h('td', { class: 'dir num' }, fmtHM(tot.h) + 'h'))))));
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
        linhas: est.geral.gestores.map((g) => [g.gestor, g.colaboradores, g.cincoMais, g.colaboradores - g.cincoMais, String(g.pct).replace('.', ',') + '%', fmtHM(g.horas)]) };
    }
    const lista = pessoasFiltradas(), cols = colunasVisiveis();
    return { nome: est.aba === 'gestor' ? 'gestor-5mais-dias' : 'frequencia',
      cab: ['Matrícula', 'Nome', 'Gestor', ...cols.map((i) => nomeDia(i)), 'Dias com HE (semana)', diasAtivos() ? 'Total (dias selecionados)' : 'Total', 'Status (semana)'],
      linhas: lista.map((p) => [p.m, p.n, p.g, ...cols.map((i) => (p.d[i] ? fmtHM(p.d[i]) : '-')), p.nd, fmtHM(p.t), p.ok ? 'Sim' : 'Não']) };
  }
  async function copiar() {
    const m = matrizAtual();
    avisar(await copiarTexto(paraTsv(m.cab, m.linhas)) ? 'Tabela copiada: cole no Excel ou no Sheets' : 'Não foi possível copiar', 'ok');
  }
  function exportar() {
    const m = matrizAtual();
    const slug = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const sufixo = est.aba === 'consolidado' ? '' : (filtrado() ? '_' + slug(est.gestor) : '') + (diasAtivos() ? '_dias-' + indicesDias().map((i) => est.datas[i].data.replace('/', '-')).join('_') : '');
    baixarCsv(`bonificacao-semanal_${est.dados.semana.rotulo.replace(/[^\d]+/g, '-')}_${m.nome}${sufixo}.csv`, paraCsv(m.cab, m.linhas));
  }
  function imprimir() { window.print(); }
  window.addEventListener('beforeprint', () => { if (!raiz.isConnected) return; est.imprimindo = true; if (areaLista) atualizarLista(); });
  window.addEventListener('afterprint', () => { if (!raiz.isConnected) return; est.imprimindo = false; if (areaLista) atualizarLista(); });

  function desenharTudo() {
    desenharTopo();
    preencher(corpo, faixaQualidade(est.dados), areaResumo, secaoTabela);   // faixaQualidade vem nula quando não há aviso
    atualizarResumo();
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
