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
const { resumir, filtrarPorGestor, listarGestores, datasDaSemana, chaveGestor } =
  new Function(fonte + '\nreturn { resumir, filtrarPorGestor, listarGestores, datasDaSemana, chaveGestor };')();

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
