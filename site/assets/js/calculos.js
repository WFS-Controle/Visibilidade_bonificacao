/* Cálculos do painel semanal feitos no navegador sobre a lista de pessoas que a API já
 * entregou (a API só envia as pessoas que o usuário pode ver). Assim o filtro por gestor
 * recalcula indicadores e gráficos sem nova chamada ao servidor.
 * Sem acesso ao DOM: pode ser testado no Node. */

const semAcento = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const chaveGestor = (t) => semAcento(t).toUpperCase().replace(/\s+/g, ' ').trim();

/** Indicadores, distribuição por nº de dias, totais por data e consolidado por gestor. */
export function resumir(pessoas, limite, qtdDias) {
  const dist = Array.from({ length: qtdDias + 1 }, (_, dias) => ({ dias, qtd: 0 }));
  const porDia = Array.from({ length: qtdDias }, () => ({ pessoas: 0, segundos: 0 }));
  const porGestor = new Map();
  let horas = 0, sim = 0;

  for (const p of pessoas) {
    dist[Math.min(p.nd, qtdDias)].qtd++;
    horas += p.t;
    if (p.ok) sim++;
    p.d.forEach((seg, i) => { if (seg > 0 && porDia[i]) { porDia[i].pessoas++; porDia[i].segundos += seg; } });
    const k = chaveGestor(p.g);
    let g = porGestor.get(k);
    if (!g) { g = { gestor: p.g, colaboradores: 0, cincoMais: 0, horas: 0 }; porGestor.set(k, g); }
    g.colaboradores++; g.horas += p.t; if (p.ok) g.cincoMais++;
  }

  const n = pessoas.length;
  const gestores = [...porGestor.values()].map((g) => ({
    ...g, pct: g.colaboradores ? Math.round(g.cincoMais * 1000 / g.colaboradores) / 10 : 0
  })).sort((a, b) => b.cincoMais - a.cincoMais || b.colaboradores - a.colaboradores);

  return {
    kpis: {
      colaboradores: n,
      cincoMais: sim,
      menosCinco: n - sim,
      pctCincoMais: n ? Math.round(sim * 1000 / n) / 10 : 0,
      horasTotal: horas,
      horasMedia: n ? Math.round(horas / n) : 0
    },
    distribuicao: dist,
    porDia,
    gestores,
    limite
  };
}

/** Filtra pelo gestor escolhido ('todos' = sem filtro). */
export function filtrarPorGestor(pessoas, chave) {
  if (!chave || chave === 'todos') return pessoas;
  return pessoas.filter((p) => chaveGestor(p.g) === chave);
}

/** Lista de gestores presentes (para o seletor), com a contagem de pessoas. */
export function listarGestores(pessoas) {
  const m = new Map();
  for (const p of pessoas) {
    const k = chaveGestor(p.g);
    const g = m.get(k) || { chave: k, nome: p.g, qtd: 0 };
    g.qtd++; m.set(k, g);
  }
  return [...m.values()].sort((a, b) => (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0));
}

const SEMANA = { seg: 'seg', ter: 'ter', qua: 'qua', qui: 'qui', sex: 'sex', sab: 'sáb', dom: 'dom' };

/**
 * Datas reais de cada coluna de dia. Os cabeçalhos da planilha vêm como "21/seg.":
 * o dia vem do cabeçalho e o mês, do início da semana (id "ddmm-ddmm"), com a virada dez→jan.
 * Se um cabeçalho não seguir o padrão, ele é mostrado como veio.
 */
export function datasDaSemana(semana) {
  const m = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(semana.id || '');
  const diaIni = m ? +m[1] : null, mesIni = m ? +m[2] : null;
  let mes = mesIni, anterior = null;
  return semana.dias.map((bruto) => {
    const t = String(bruto).trim();
    const x = /^(\d{1,2})\s*[/\-.]?\s*([A-Za-zÀ-ÿ]{3})?/.exec(t);
    if (!x || !m) return { bruto: t, data: t, dia: '', rotulo: t, fimDeSemana: false };
    const dia = +x[1];
    if (anterior != null && dia < anterior) mes = mes === 12 ? 1 : mes + 1; // virou o mês
    anterior = dia;
    const sem = x[2] ? SEMANA[semAcento(x[2]).toLowerCase()] || '' : '';
    const data = String(dia).padStart(2, '0') + '/' + String(mes).padStart(2, '0');
    return { bruto: t, data, dia: sem, rotulo: sem ? data + ' · ' + sem : data, fimDeSemana: sem === 'sáb' || sem === 'dom' };
  });
}
