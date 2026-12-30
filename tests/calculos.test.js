'use strict';
/* Testes dos cálculos feitos no navegador (site/assets/js/calculos.js):
 * o resumo recalculado a partir da lista de pessoas tem de bater com o que a API entrega,
 * e as datas reais do período precisam sair certas (inclusive na virada de mês/ano). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// O arquivo é um módulo ES do navegador; aqui ele é carregado sem depender da versão do Node.
const fonte = fs.readFileSync(path.join(__dirname, '..', 'site', 'assets', 'js', 'calculos.js'), 'utf8').replace(/^export /gm, '');
const { resumir, filtrarPorGestor, listarGestores, datasDaSemana, chaveGestor, faixasDeHoras, CORTES_FAIXAS, aplicarDias, resumirNaoAutorizadas } =
  new Function(fonte + '\nreturn { resumir, filtrarPorGestor, listarGestores, datasDaSemana, chaveGestor, faixasDeHoras, CORTES_FAIXAS, aplicarDias, resumirNaoAutorizadas };')();

const demo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'site', 'demo', 'dados.json'), 'utf8'));

test('resumir() reproduz kpis, distribuição e consolidado calculados pela API (todas as semanas e perfis da demonstração)', () => {
  let conferidos = 0;
  for (const [perfil, semanas] of Object.entries(demo.semanal)) {
    for (const [id, api] of Object.entries(semanas)) {
      const r = resumir(api.pessoas, api.limite, api.semana.dias.length);
      assert.deepEqual(r.kpis, api.kpis, `kpis ${perfil} ${id}`);
      assert.deepEqual(r.distribuicao, api.distribuicao, `distribuição ${perfil} ${id}`);
      const ordenar = (l) => l.slice().sort((a, b) => (a.gestor < b.gestor ? -1 : 1));
      assert.deepEqual(ordenar(r.gestores), ordenar(api.gestores), `gestores ${perfil} ${id}`);
      conferidos++;
    }
  }
  assert.ok(conferidos >= 2, 'a demonstração deve ter ao menos duas combinações para conferir');
});

test('totais por data somam as pessoas e as horas de cada dia', () => {
  const api = Object.values(demo.semanal.DIRETORIA)[0];
  const r = resumir(api.pessoas, api.limite, api.semana.dias.length);
  assert.equal(r.porDia.length, api.semana.dias.length);
  r.porDia.forEach((dia, i) => {
    const com = api.pessoas.filter((p) => p.d[i] > 0);
    assert.equal(dia.pessoas, com.length);
    assert.equal(dia.segundos, com.reduce((s, p) => s + p.d[i], 0));
  });
  // soma por dia = soma por pessoa
  assert.equal(r.porDia.reduce((s, d) => s + d.segundos, 0), r.kpis.horasTotal);
});

test('filtrar por gestor recalcula tudo só com a equipe escolhida', () => {
  const api = Object.values(demo.semanal.DIRETORIA)[0];
  const lista = listarGestores(api.pessoas);
  assert.ok(lista.length > 1);
  assert.equal(lista.reduce((s, g) => s + g.qtd, 0), api.pessoas.length);
  const g = lista[0];
  const so = filtrarPorGestor(api.pessoas, g.chave);
  assert.equal(so.length, g.qtd);
  assert.ok(so.every((p) => chaveGestor(p.g) === g.chave));
  const r = resumir(so, api.limite, api.semana.dias.length);
  assert.equal(r.kpis.colaboradores, g.qtd);
  assert.equal(r.gestores.length, 1);
  assert.equal(filtrarPorGestor(api.pessoas, 'todos'), api.pessoas);
});

test('gestor com acento ou espaços diferentes cai na mesma equipe', () => {
  assert.equal(chaveGestor('  Mário   da Silva '), 'MARIO DA SILVA');
  const pessoas = [
    { m: '1', n: 'A', g: 'MÁRIO SILVA', d: [3600, 0, 0, 0, 0, 0, 0], nd: 1, t: 3600, ok: false },
    { m: '2', n: 'B', g: 'MARIO SILVA', d: [0, 3600, 0, 0, 0, 0, 0], nd: 1, t: 3600, ok: false }
  ];
  assert.equal(listarGestores(pessoas).length, 1);
  assert.equal(resumir(pessoas, 5, 7).gestores.length, 1);
});

test('datas reais: semana comum e cabeçalhos da planilha ("14/seg.")', () => {
  const dias = ['14/seg.', '15/ter.', '16/qua.', '17/qui.', '18/sex.', '19/sáb.', '20/dom.'];
  const r = datasDaSemana({ id: '1412-2012', dias });
  assert.deepEqual(r.map((x) => x.data), ['14/12', '15/12', '16/12', '17/12', '18/12', '19/12', '20/12']);
  assert.deepEqual(r.map((x) => x.dia), ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']);
  assert.deepEqual(r.map((x) => x.fimDeSemana), [false, false, false, false, false, true, true]);
});

test('datas reais: virada de mês e de ano', () => {
  const mes = datasDaSemana({ id: '2801-0302', dias: ['28/seg.', '29/ter.', '30/qua.', '31/qui.', '01/sex.', '02/sáb.', '03/dom.'] });
  assert.deepEqual(mes.map((x) => x.data), ['28/01', '29/01', '30/01', '31/01', '01/02', '02/02', '03/02']);
  const ano = datasDaSemana({ id: '2812-0301', dias: ['28/seg.', '29/ter.', '30/qua.', '31/qui.', '01/sex.', '02/sáb.', '03/dom.'] });
  assert.deepEqual(ano.map((x) => x.data), ['28/12', '29/12', '30/12', '31/12', '01/01', '02/01', '03/01']);
});

test('datas reais: cabeçalho fora do padrão é mostrado como veio, sem quebrar', () => {
  const r = datasDaSemana({ id: '1412-2012', dias: ['Segunda', 'x', ''] });
  assert.equal(r.length, 3);
  assert.ok(r.every((x) => typeof x.data === 'string'));
  const semId = datasDaSemana({ id: 'abc', dias: ['14/seg.'] });
  assert.equal(semId[0].data, '14/seg.');
});

const H = 3600;
const pessoa = (d, g = 'G') => ({ m: '1', n: 'P', g, d, nd: d.filter((s) => s > 0).length, t: d.reduce((a, b) => a + b, 0), ok: false });

test('faixas na semana: limites exatos, rótulos e somas', () => {
  const lista = [
    pessoa([1 * H + 1800, 0, 0, 0, 0, 0, 0]),   // 1:30  -> Menos de 2h
    pessoa([2 * H, 0, 0, 0, 0, 0, 0]),          // 2:00  -> 2 a 6h (o corte pertence à faixa de cima)
    pessoa([5 * H + 3599, 0, 0, 0, 0, 0, 0]),   // 5:59:59 -> 2 a 6h
    pessoa([6 * H, 0, 0, 0, 0, 0, 0]),          // 6:00  -> 6 a 10h
    pessoa([4 * H, 4 * H, 4 * H, 4 * H, 4 * H, 4 * H, 0]), // 24h -> 20 a 30h
    pessoa([8 * H, 8 * H, 8 * H, 8 * H, 0, 0, 0]),         // 32h -> 30h ou mais
    pessoa([0, 0, 0, 0, 0, 0, 0])               // sem hora extra: não entra
  ];
  const r = faixasDeHoras(lista, 'semana');
  assert.deepEqual(r.faixas.map((f) => f.rotulo), ['Menos de 2h', '2 a 6h', '6 a 10h', '10 a 15h', '15 a 20h', '20 a 30h', '30h ou mais']);
  assert.deepEqual(r.faixas.map((f) => f.qtd), [1, 2, 1, 0, 0, 1, 1]);
  assert.equal(r.total, 6);
  assert.equal(r.faixas.reduce((s, f) => s + f.qtd, 0), 6);
  assert.equal(r.faixas.reduce((s, f) => s + f.segundos, 0), r.totalSeg);
  assert.ok(Math.abs(r.faixas.reduce((s, f) => s + f.pct, 0) - 100) < 0.5);
  assert.ok(Math.abs(r.faixas.reduce((s, f) => s + f.pctHoras, 0) - 100) < 0.5);
  assert.equal(r.fatos[2].seg, 32 * H, 'maior total');
});

test('faixas de um único dia: duração da hora extra de cada colaborador naquele dia', () => {
  const um = (seg) => pessoa([seg, 0, 0, 0, 0, 0, 0]);
  const lista = [um(30 * 60), um(1 * H), um(2 * H), um(7 * H), um(3 * H + 59 * 60), um(4 * H), pessoa([0, 5 * H, 0, 0, 0, 0, 0])];
  const r = faixasDeHoras(aplicarDias(lista, [0]), 'dia');
  assert.deepEqual(r.faixas.map((f) => f.rotulo), ['Menos de 1h', '1 a 2h', '2 a 3h', '3 a 4h', '4 a 6h', '6h ou mais']);
  assert.deepEqual(r.faixas.map((f) => f.qtd), [1, 1, 1, 1, 1, 1]);
  assert.equal(r.total, 6, 'quem não teve hora extra no dia marcado não entra');
  assert.equal(r.fatos[2].seg, 7 * H, 'maior valor');
  assert.equal(faixasDeHoras(aplicarDias(lista, [1]), 'dia').total, 1, 'outro dia marcado: só quem teve hora extra nele');
});

test('faixas: mediana, 90% e vazio', () => {
  const par = faixasDeHoras([1, 2, 3, 4].map((h) => pessoa([h * H, 0, 0, 0, 0, 0, 0])), 'semana');
  assert.equal(par.fatos[0].seg, Math.round(2.5 * H), 'mediana de quantidade par');
  const impar = faixasDeHoras([1, 2, 10].map((h) => pessoa([h * H, 0, 0, 0, 0, 0, 0])), 'semana');
  assert.equal(impar.fatos[0].seg, 2 * H, 'mediana de quantidade ímpar');
  const vazio = faixasDeHoras([], 'semana');
  assert.equal(vazio.total, 0);
  assert.ok(vazio.faixas.every((f) => f.qtd === 0 && f.pct === 0 && f.pctHoras === 0));
  assert.ok(vazio.fatos.every((f) => f.seg === 0));
});

test('faixas com os dados da demonstração: cada pessoa em uma só faixa e horas fecham com o indicador', () => {
  for (const semanas of Object.values(demo.semanal)) {
    for (const api of Object.values(semanas)) {
      const s = faixasDeHoras(api.pessoas, 'semana');
      assert.equal(s.total, api.pessoas.filter((p) => p.t > 0).length);
      assert.equal(s.totalSeg, api.kpis.horasTotal);
      const nd = api.semana.dias.length, porDia = resumir(api.pessoas, api.limite, nd).porDia;
      for (let i = 0; i < nd; i++) {
        const d = faixasDeHoras(aplicarDias(api.pessoas, [i]), 'dia');
        assert.equal(d.total, porDia[i].pessoas, 'pessoas do dia ' + i);
        assert.equal(d.totalSeg, porDia[i].segundos, 'horas do dia ' + i);
        assert.equal(d.faixas.reduce((n, f) => n + f.qtd, 0), d.total);
      }
    }
  }
  assert.equal(CORTES_FAIXAS.semana.length + 1, 7);
});

test('filtro por dias: fica quem tem hora extra nos dias marcados, com o total só desses dias', () => {
  const a = { ...pessoa([2 * H, 1 * H, 0, 0, 0, 0, 0]), ok: false };            // dias 0 e 1
  const b = { ...pessoa([0, 0, 0, 3 * H, 0, 0, 0]), ok: false };                // só o dia 3
  const c = { ...pessoa([1 * H, 0, 0, 1 * H, 1 * H, 1 * H, 1 * H]), ok: true }; // 5 dias na semana
  const lista = [a, b, c];
  assert.equal(aplicarDias(lista, []), lista, 'sem dias marcados devolve a própria lista');
  assert.equal(aplicarDias(lista, null), lista);
  const r = aplicarDias(lista, [0, 1]);
  assert.equal(r.length, 2, 'b (só dia 3) sai');
  assert.deepEqual(r[0].d, [2 * H, 1 * H, 0, 0, 0, 0, 0]);
  assert.equal(r[0].t, 3 * H);
  assert.deepEqual(r[1].d, [1 * H, 0, 0, 0, 0, 0, 0], 'horas dos outros dias são zeradas');
  assert.equal(r[1].t, 1 * H);
  assert.equal(r[1].tSemana, 5 * H);
  assert.equal(r[1].nd, 5, 'dias na semana continuam os da semana inteira');
  assert.equal(r[1].ok, true, 'a regra de 5+ dias continua sendo a da semana inteira');
  assert.equal(a.t, 3 * H, 'não altera a lista original');
  const so3 = aplicarDias(lista, new Set([3]));
  assert.deepEqual(so3.map((p) => p.t), [3 * H, 1 * H]);
});

test('filtro por dias com a demonstração: horas e pessoas batem com as somas por data', () => {
  const api = Object.values(demo.semanal.DIRETORIA)[0];
  const nd = api.semana.dias.length;
  const base = resumir(api.pessoas, api.limite, nd);
  for (const escolha of [[0], [0, 1], [2, 4, 6], [5, 6]]) {
    const vis = aplicarDias(api.pessoas, escolha);
    const r = resumir(vis, api.limite, nd);
    assert.equal(r.kpis.horasTotal, escolha.reduce((s, i) => s + base.porDia[i].segundos, 0), 'horas = soma dos dias marcados ' + escolha);
    assert.equal(r.kpis.colaboradores, api.pessoas.filter((p) => escolha.some((i) => p.d[i] > 0)).length, 'pessoas com hora extra em algum dia marcado');
    // faixas dos dias marcados: cada colaborador entra uma vez, com a soma das horas desses dias
    const f = faixasDeHoras(vis, 'semana');
    assert.equal(f.total, r.kpis.colaboradores);
    assert.equal(f.totalSeg, r.kpis.horasTotal);
    // quem fica mantém o status da semana
    assert.ok(vis.every((p) => p.ok === api.pessoas.find((q) => q.m === p.m).ok));
  }
});

test('resumirNaoAutorizadas(): sem filtro devolve tudo; com gestor recorta e recalcula os totais; indisponível ou ausente = null', () => {
  const na = { disponivel: true, horas: 7200 + 1800 + 600, lancamentos: 5, pessoas: [
    { m: '1', n: 'ANA', g: 'Josy Mendes', t: 7200, l: 2 },
    { m: '2', n: 'BRUNO', g: 'JOSY  MENDES', t: 1800, l: 2 },
    { m: '3', n: 'CARLA', g: 'Roberta Nadaí', t: 600, l: 1 }
  ] };
  const tudo = resumirNaoAutorizadas(na, 'todos');
  assert.equal(tudo.pessoas.length, 3);
  assert.equal(tudo.horas, 9600);
  assert.equal(tudo.lancamentos, 5);
  assert.equal(resumirNaoAutorizadas(na).pessoas.length, 3, 'sem chave = sem filtro');
  const josy = resumirNaoAutorizadas(na, chaveGestor('Josy Mendes'));
  assert.deepEqual(josy.pessoas.map((x) => x.n), ['ANA', 'BRUNO'], 'acento, caixa e espaços duplos não separam o mesmo gestor');
  assert.equal(josy.horas, 9000);
  assert.equal(josy.lancamentos, 4);
  assert.deepEqual(resumirNaoAutorizadas(na, chaveGestor('Outro Gestor')), { pessoas: [], horas: 0, lancamentos: 0 });
  assert.equal(resumirNaoAutorizadas({ disponivel: false, mensagem: 'x' }, 'todos'), null);
  assert.equal(resumirNaoAutorizadas(undefined, 'todos'), null, 'API antiga, sem o campo');
  assert.equal(resumirNaoAutorizadas({ disponivel: true }, 'todos'), null);
});

test('demonstração: a lista de horas não autorizadas de cada perfil é coerente (ordem, soma, gestor só vê a própria equipe)', () => {
  for (const [perfil, semanas] of Object.entries(demo.semanal)) {
    for (const [id, api] of Object.entries(semanas)) {
      const na = api.naoAutorizadas;
      assert.equal(na.disponivel, true, `${perfil} ${id}`);
      assert.equal(na.horas, na.pessoas.reduce((s, x) => s + x.t, 0), `soma ${perfil} ${id}`);
      const ts = na.pessoas.map((x) => x.t);
      assert.deepEqual(ts, ts.slice().sort((a, b) => b - a), `ordem ${perfil} ${id}`);
      assert.deepEqual(resumirNaoAutorizadas(na, 'todos').horas, na.horas);
    }
  }
  const dir = demo.semanal.DIRETORIA['2112-2712'].naoAutorizadas, ges = demo.semanal.GESTOR['2112-2712'].naoAutorizadas;
  const chaveDoGestor = chaveGestor(demo.usuarios.GESTOR.gestor || demo.usuarios.GESTOR.nome);
  assert.deepEqual(ges.pessoas, resumirNaoAutorizadas(dir, chaveDoGestor).pessoas.map((x) => x), 'o gestor recebe exatamente o recorte dele');
});
