/* Painel semanal: KPIs, gráficos e tabelas (Frequência 5/7, Gestor 5+, Consolidado). */
import { h, icone, limpar, preencher, faixaQualidade, fmtHM, fmtInt, fmtPct, fmtDataHora, paraCsv, baixarCsv, paraTsv, copiarTexto, avisar } from './dom.js';
import { graficoFaixas, graficoPorData, rankingEquipes, anel } from './charts.js';
import { resumir, filtrarPorGestor, listarGestores, datasDaSemana, faixasDeHoras, aplicarDias, resumirNaoAutorizadas, chaveGestor } from './calculos.js';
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

/* inicial: painel da semana padrão que a API já entregou junto com o login (evita uma chamada; usado só na 1ª carga). */
export function painelSemanal({ buscar, buscarNa, usuario, inicial }) {
  const raiz = h('div', { class: 'painel-semanal' });
  const est = {
    dados: null, aba: 'frequencia', filtro: 'todos', busca: '', ordem: { col: 'nd', dir: -1 }, pagina: 1, imprimindo: false,
    gestor: 'todos',          // filtro por gestor ('todos' ou a chave do gestor)
    datas: [],                // datas reais de cada coluna de dia
    listaGestores: [],        // gestores presentes nos dados (para o seletor)
    geral: null,              // indicadores sem filtro de gestor
    resumo: null,             // indicadores do que está filtrado na tela
    abertos: new Set(),       // gestores com a lista aberta (por padrão todas ficam fechadas)
    dias: new Set()           // dias marcados no gráfico de faixas de horas (índices das datas; vazio = semana inteira)
  };
  let semanaAtual = null;
  let pronto = inicial && inicial.ok && inicial.semana ? inicial : null;

  const topo = h('div'), corpo = h('div');
  const impressao = h('div', { class: 'cabeca-impressao' });   // cabeçalho que só aparece ao imprimir / salvar em PDF
  const areaResumo = h('div');
  raiz.append(topo, corpo);

  const nomeGestor = () => { const g = est.listaGestores.find((x) => x.chave === est.gestor); return g ? g.nome : ''; };
  const filtrado = () => est.gestor !== 'todos';

  /* Dias do gráfico de faixas: marcar todos os dias equivale a não marcar nenhum (semana inteira). */
  const diasAtivos = () => est.dias.size > 0 && est.dias.size < est.datas.length;
  const diasEfetivos = () => (diasAtivos() ? est.dias : null);
  const indicesDias = () => [...est.dias].sort((a, b) => a - b);
  const nomeDia = (i) => (est.datas[i].dia ? est.datas[i].data + ' ' + est.datas[i].dia : est.datas[i].data);
  const juntar = (itens) => (itens.length < 2 ? itens.join('') : itens.slice(0, -1).join(', ') + ' e ' + itens[itens.length - 1]);
  /* "14/12", "14/12 e 15/12", "14/12, 15/12 e 16/12" ou "5 dias" quando são muitos. */
  const textoDias = () => { const idx = indicesDias(); return idx.length <= 3 ? juntar(idx.map((i) => est.datas[i].data)) : idx.length + ' dias'; };

  function recalcular() {
    const d = est.dados, nd = d.semana.dias.length;
    est.geral = resumir(d.pessoas, d.limite, nd);
    est.resumo = filtrado() ? resumir(filtrarPorGestor(d.pessoas, est.gestor), d.limite, nd) : est.geral;
  }

  function escolherGestor(chave) {
    est.gestor = chave; est.pagina = 1;
    recalcular(); atualizarResumo(); desenharTabela();
  }

  /* ---------- carga ---------- */
  async function carregar(forcar) {
    let r;
    if (pronto && !forcar && !semanaAtual) { r = pronto; pronto = null; }   // já veio com o login: sem espera nem esqueleto de carregamento
    else { pronto = null; desenharCarregando(); r = await buscar(semanaAtual, forcar); }
    if (!r.ok) { if (r.erro !== 'sessao_invalida') desenharErro(r.mensagem); return; }
    if (est.dados && est.dados.semana.id !== r.semana.id) est.dias = new Set();   // as datas mudam de uma semana para outra
    est.dados = r; semanaAtual = r.semana.id; est.pagina = 1;
    est.datas = datasDaSemana(r.semana);
    est.listaGestores = listarGestores(r.pessoas);
    if (filtrado() && !est.listaGestores.some((g) => g.chave === est.gestor)) est.gestor = 'todos';
    recalcular();
    desenharTudo();
    completarNaoAutorizadas(!!forcar);
  }

  /* As horas não autorizadas vêm da aba TOTAL HE (lenta). Se a API ainda não as tinha prontas ({ pendente: true }),
   * o painel já aparece e o card é preenchido assim que a 2ª chamada responde. Se a pessoa trocar de semana ou
   * atualizar enquanto isso, a resposta velha é descartada. */
  let vezNa = 0;
  function completarNaoAutorizadas(forcar) {
    const dados = est.dados, na = dados && dados.naoAutorizadas;
    if (!na || !na.pendente || !buscarNa) return;
    const minhaVez = ++vezNa;
    buscarNa(dados.semana.id, forcar).then((res) => {
      if (minhaVez !== vezNa || est.dados !== dados) return;
      if (res && res.erro === 'sessao_invalida') return;   // o app já volta para o login
      dados.naoAutorizadas = res && res.ok && res.naoAutorizadas && !res.naoAutorizadas.pendente
        ? res.naoAutorizadas
        : { disponivel: false, mensagem: (res && res.mensagem) || 'Não foi possível carregar as horas não autorizadas agora. Tente atualizar em instantes.' };
      atualizarResumo();
    });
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
      h('span', {}, 'Semana ' + d.semana.rotulo + (filtrado() ? ' · Equipe de ' + nomeGestor() : '')),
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
    const d = est.dados, k = est.resumo.kpis;
    const escopo = filtrado() ? 'na equipe de ' + nomeGestor() : usuario.perfil === 'DIRETORIA' ? 'em toda a operação' : 'na sua equipe';
    const nodes = [];
    if (filtrado()) {
      nodes.push(h('div', { class: 'filtro-ativo', role: 'status' }, icone('users'),
        h('span', {}, 'Exibindo somente a equipe de ', h('b', {}, nomeGestor()), ' · ' + fmtInt(k.colaboradores) + ' colaboradores com hora extra'),
        h('button', { class: 'btn btn--sm', type: 'button', onclick: () => escolherGestor('todos') }, icone('x', 'ico--sm'), 'Limpar filtro')));
    }
    nodes.push(
      h('section', { class: 'grade-kpi', 'aria-label': 'Indicadores' },
        kpi('Colaboradores com hora extra', fmtInt(k.colaboradores), escopo, 'users'),
        kpi(d.limite + '+ dias com HE (Sim)', fmtInt(k.cincoMais), fmtPct(k.pctCincoMais, 1) + ' do total', 'check', 'ok',
          h('div', { class: 'kpi__anel' }, anel(k.pctCincoMais), h('span', { class: 'num' }, fmtPct(k.pctCincoMais)))),
        kpi('Abaixo de ' + d.limite + ' dias (Não)', fmtInt(k.menosCinco), fmtPct(k.colaboradores ? 100 - k.pctCincoMais : 0, 1) + ' do total', 'alerta', 'warn'),
        kpi('Horas extras na semana', fmtHM(k.horasTotal) + 'h', 'média de ' + fmtHM(k.horasMedia) + 'h por pessoa', 'clock', 'neutro')),
      h('section', { class: 'grade-2' },
        h('div', { class: 'card' },
          h('div', { class: 'card__topo' }, h('div', {}, h('div', { class: 'card__titulo' }, 'Colaboradores com hora extra por dia'),
            h('div', { class: 'card__sub' }, 'Cada barra é uma data do período ' + d.semana.rotulo))),
          h('div', { class: 'card__corpo' }, graficoPorData(est.datas, est.resumo.porDia))),
        cardFaixas()));
    const na = cardNaoAutorizadas();
    if (na) nodes.push(na);
    if (!filtrado() && est.geral.gestores.length > 1) {
      nodes.push(h('section', { class: 'bloco' }, h('div', { class: 'card' },
        h('div', { class: 'card__topo' }, h('div', {}, h('div', { class: 'card__titulo' }, 'Equipes: % com ' + d.limite + '+ dias'),
          h('div', { class: 'card__sub' }, 'Percentual de cada equipe que atingiu a frequência'))),
        h('div', { class: 'card__corpo' }, rankingEquipes(est.geral.gestores)))));
    }
    return nodes;
  }

  /* Faixas de horas extras: responde "quantas pessoas fazem pouca, média ou muita hora extra" e
   * "onde as horas se concentram". O filtro de dias (lista com caixas de seleção) fica no próprio gráfico. */
  function cardFaixas() {
    const titulo = h('div', { class: 'card__titulo' }, 'Horas extras por colaborador');
    const sub = h('div', { class: 'card__sub' });
    const corpoCard = h('div', { class: 'card__corpo' });
    /* Sem dia marcado: total da semana de cada colaborador. Com dias marcados: só as horas desses dias
     * (um dia = duração da hora extra naquele dia; vários = total do colaborador nos dias marcados). */
    function montar() {
      const doGestor = filtrado() ? filtrarPorGestor(est.dados.pessoas, est.gestor) : est.dados.pessoas;
      const n = diasAtivos() ? est.dias.size : 0;
      const dados = faixasDeHoras(aplicarDias(doGestor, diasEfetivos()), n === 1 ? 'dia' : 'semana');
      sub.textContent = !n ? 'Quantos colaboradores fizeram cada faixa de horas na semana'
        : n === 1 ? 'Duração da hora extra de cada colaborador em ' + nomeDia(indicesDias()[0])
        : 'Soma das horas de cada colaborador em ' + textoDias();
      preencher(corpoCard, graficoFaixas(dados, { rotuloTotal: n ? 'Total nos dias' : 'Total na semana' }));
    }
    montar();
    const seletor = seletorDias(() => { montar(); aplicarLarguras(); });
    return h('div', { class: 'card' },
      h('div', { class: 'card__topo' }, h('div', {}, titulo, sub), seletor),
      corpoCard);
  }

  /* Horas extras NÃO AUTORIZADAS da semana (lançamentos com esse motivo na aba bruta; não entram nos totais do painel).
   * Mostra matrícula, nome, gestor e horas. Segue o filtro de gestor da tela; o gestor logado já recebe só a própria equipe. */
  function cardNaoAutorizadas() {
    const na = est.dados.naoAutorizadas;
    if (!na) return null;   // resposta de uma API antiga, sem este campo
    if (na.pendente) {
      return h('section', { class: 'bloco', 'aria-label': 'Horas extras não autorizadas' }, h('div', { class: 'card card--na', 'aria-busy': 'true' },
        h('div', { class: 'card__topo' }, h('div', {}, h('div', { class: 'card__titulo' }, 'Horas extras não autorizadas'),
          h('div', { class: 'card__sub' }, 'Carregando os lançamentos da semana ' + est.dados.semana.rotulo + '…'))),
        h('div', { class: 'card__corpo' }, h('div', { class: 'esqueleto esq-na' }))));
    }
    const titulo = h('div', { class: 'card__titulo' }, 'Horas extras não autorizadas');
    const sub = h('div', { class: 'card__sub' }, 'Semana ' + est.dados.semana.rotulo + ' · lançamentos sem autorização, que não entram nos totais deste painel');
    if (na.disponivel === false) {
      return h('section', { class: 'bloco', 'aria-label': 'Horas extras não autorizadas' }, h('div', { class: 'card card--na' },
        h('div', { class: 'card__topo' }, h('div', {}, titulo, sub)),
        h('div', { class: 'card__corpo' }, h('div', { class: 'faixa faixa--aviso', role: 'status' }, icone('alerta'),
          h('span', {}, na.mensagem || 'Não foi possível carregar as horas não autorizadas agora.')))));
    }
    const r = resumirNaoAutorizadas(na, est.gestor);
    const n = r.pessoas.length;
    const selo = n
      ? h('span', { class: 'badge badge--warn num' }, fmtInt(n) + (n === 1 ? ' colaborador' : ' colaboradores') + ' · ' + fmtHM(r.horas) + 'h')
      : h('span', { class: 'badge badge--ok' }, 'Nenhuma na semana');
    // Coluna Gestor: some quando só há uma equipe na tela (gestor escolhido no filtro, ou gestor logado vendo só a sua)
    const unico = filtrado() || (usuario.perfil !== 'DIRETORIA' && new Set(r.pessoas.map((p) => chaveGestor(p.g))).size <= 1);
    const corpoNa = n
      ? h('div', { class: 'tabela-cx tabela-cx--rolagem' }, h('table', { class: 'dados dados--na' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Matrícula'), h('th', {}, 'Nome'), unico ? null : h('th', {}, 'Gestor'), h('th', { class: 'dir' }, 'Horas não autorizadas'))),
        h('tbody', {}, ...r.pessoas.map((p) => h('tr', {},
          h('td', { class: 'num' }, p.m || '–'), h('td', { class: 'nome', title: p.n }, p.n),
          unico ? null : h('td', { class: 'nome', title: p.g }, p.g || '–'),
          h('td', { class: 'dir num' }, h('b', {}, fmtHM(p.t)))))),
        n > 1 ? h('tfoot', {}, h('tr', {}, h('td', {}, ''), h('td', {}, 'Total'), unico ? null : h('td', {}, ''), h('td', { class: 'dir num' }, fmtHM(r.horas)))) : null))
      : h('div', { class: 'vazio vazio--ok' }, icone('check', 'ico--lg'), h('b', {}, 'Nenhuma hora extra não autorizada'),
        filtrado() ? 'Na equipe de ' + nomeGestor() + ' não há lançamentos sem autorização nesta semana.' : 'Não há lançamentos sem autorização nesta semana.');
    return h('section', { class: 'bloco', 'aria-label': 'Horas extras não autorizadas' }, h('div', { class: 'card card--na' },
      h('div', { class: 'card__topo' }, h('div', {}, titulo, sub), selo), corpoNa));
  }

  /* Lista suspensa com caixas de seleção: marque um ou mais dias; sem nenhum marcado, vale a semana inteira.
   * Só muda o gráfico de faixas, então o menu continua aberto enquanto se marca. */
  function seletorDias(aoMudar) {
    const doGestor = filtrado() ? filtrarPorGestor(est.dados.pessoas, est.gestor) : est.dados.pessoas;
    const rotuloTxt = () => (diasAtivos() ? (est.dias.size === 1 ? nomeDia(indicesDias()[0]) : textoDias()) : 'Todos os dias');
    const rotulo = h('span', { class: 'dias-filtro__rotulo' }, rotuloTxt());
    const botao = h('button', { class: 'btn btn--filtro', type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': 'Escolher os dias do gráfico' },
      icone('calendario'), rotulo, icone('baixo', 'ico--sm'));
    const refletir = () => { rotulo.textContent = rotuloTxt(); botao.classList.toggle('btn--ativo', diasAtivos()); aoMudar(); };
    const caixas = est.datas.map((x, i) => {
      const qtd = doGestor.filter((p) => p.d[i] > 0).length;
      const cx = h('input', { type: 'checkbox', checked: est.dias.has(i), onchange: () => {
        if (cx.checked) est.dias.add(i); else est.dias.delete(i);
        refletir();
      } });
      return h('label', { class: 'dias-opcao' }, cx,
        h('span', { class: 'dias-opcao__data num' }, x.data), h('span', { class: 'dias-opcao__dia' }, x.dia),
        h('span', { class: 'dias-opcao__qtd num' }, fmtInt(qtd) + ' colab.'));
    });
    const menu = h('div', { class: 'dias-menu', role: 'group', 'aria-label': 'Dias do período', hidden: true },
      h('div', { class: 'dias-menu__topo' }, h('span', {}, 'Marque um ou mais dias'),
        h('button', { class: 'link', type: 'button', onclick: () => { est.dias = new Set(); caixas.forEach((l) => { l.querySelector('input').checked = false; }); refletir(); } }, 'Limpar')),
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

  function atualizarResumo() {
    preencher(areaResumo, ...desenharResumo());
    atualizarImpressao();
    aplicarLarguras();
  }

  /* ---------- dados filtrados ---------- */
  function pessoasFiltradas() {
    const d = est.dados, q = norm(est.busca).trim();
    let lista = filtrarPorGestor(d.pessoas, est.gestor);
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

  function ferramentasFiltro() {
    const busca = h('div', { class: 'busca' }, icone('search'),
      h('input', { class: 'input input--busca', type: 'search', placeholder: 'Buscar nome, matrícula ou gestor', 'aria-label': 'Buscar', value: est.busca,
        oninput: (e) => { est.busca = e.target.value; est.pagina = 1; atualizarLista(); } }));
    const pil = (id, rot) => h('button', { class: 'pilula', 'aria-pressed': String(est.filtro === id), onclick: () => { est.filtro = id; est.pagina = 1; desenharTabela(); } }, rot);
    return h('div', { class: 'ferramentas' }, busca, seletorGestor(),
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
    const cab = h('tr', {}, h('th', {}, '#'), th('Matrícula', 'm'), th('Nome', 'n'), unico ? null : th('Gestor', 'g'),
      ...est.datas.map((x, i) => th(h('span', { class: 'th-dia', title: x.dia ? x.dia + ' ' + x.data : x.data }, x.data, x.dia ? h('small', {}, x.dia) : null), 'dia' + i, 'cen')),
      th('Dias', 'nd', 'cen'), th('Total', 't', 'dir'), h('th', { class: 'cen' }, 'Status'));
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
        h('thead', {}, h('tr', {}, h('th', {}, 'Matrícula'), h('th', {}, 'Nome'), h('th', { class: 'cen' }, 'Dias'), h('th', { class: 'dir' }, 'Total'))),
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
    return h('div', { class: 'tabela-cx' }, h('table', { class: 'dados' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Gestor'), h('th', { class: 'dir' }, 'Colaboradores'), h('th', { class: 'dir' }, d.limite + '+ dias (Sim)'), h('th', { class: 'dir' }, 'Abaixo (Não)'), h('th', {}, '% Sim'), h('th', { class: 'dir' }, 'Horas totais'))),
      h('tbody', {}, ...gestores.map((g) => h('tr', {},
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
        linhas: est.geral.gestores.map((g) => [g.gestor, g.colaboradores, g.cincoMais, g.colaboradores - g.cincoMais, String(g.pct).replace('.', ',') + '%', fmtHM(g.horas)]) };
    }
    const lista = pessoasFiltradas();
    return { nome: est.aba === 'gestor' ? 'gestor-5mais-dias' : 'frequencia',
      cab: ['Matrícula', 'Nome', 'Gestor', ...est.datas.map((x) => (x.dia ? x.data + ' ' + x.dia : x.data)), 'Dias com HE', 'Total', 'Status'],
      linhas: lista.map((p) => [p.m, p.n, p.g, ...p.d.map((s) => (s ? fmtHM(s) : '-')), p.nd, fmtHM(p.t), p.ok ? 'Sim' : 'Não']) };
  }
  async function copiar() {
    const m = matrizAtual();
    avisar(await copiarTexto(paraTsv(m.cab, m.linhas)) ? 'Tabela copiada: cole no Excel ou no Sheets' : 'Não foi possível copiar', 'ok');
  }
  function exportar() {
    const m = matrizAtual();
    const sufixo = filtrado() && est.aba !== 'consolidado' ? '_' + est.gestor.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : '';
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
