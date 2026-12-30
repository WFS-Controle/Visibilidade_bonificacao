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

/**
 * Horas extras não autorizadas da semana, recortadas pelo gestor escolhido ('todos' = sem filtro), com os totais
 * recalculados. Devolve null se o campo não veio ou está indisponível (a API avisa com disponivel:false).
 */
export function resumirNaoAutorizadas(na, chave) {
  if (!na || na.disponivel === false || !Array.isArray(na.pessoas)) return null;
  const pessoas = !chave || chave === 'todos' ? na.pessoas : na.pessoas.filter((p) => chaveGestor(p.g) === chave);
  return {
    pessoas,
    horas: pessoas.reduce((s, p) => s + p.t, 0),
    lancamentos: pessoas.reduce((s, p) => s + (p.l || 0), 0)
  };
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

/* ---------- faixas de horas extras ---------- */

/** Cortes (em horas) de cada visão. Cada faixa vai do corte anterior (incluso) ao próximo (excluso). */
export const CORTES_FAIXAS = {
  semana: [2, 6, 10, 15, 20, 30],   // total de horas extras de cada colaborador na semana
  dia: [1, 2, 3, 4, 6]              // duração da hora extra de um colaborador em um dia
};

function rotulosFaixas(cortes) {
  const r = ['Menos de ' + cortes[0] + 'h'];
  for (let i = 0; i < cortes.length - 1; i++) r.push(cortes[i] + ' a ' + cortes[i + 1] + 'h');
  r.push(cortes[cortes.length - 1] + 'h ou mais');
  return r;
}

const quantil = (ordenado, q) => (ordenado.length ? ordenado[Math.floor(q * (ordenado.length - 1))] : 0);
function mediana(ordenado) {
  const n = ordenado.length;
  if (!n) return 0;
  return n % 2 ? ordenado[(n - 1) / 2] : Math.round((ordenado[n / 2 - 1] + ordenado[n / 2]) / 2);
}

/**
 * Quantos colaboradores (visão "semana") ou quantos registros colaborador×dia (visão "dia")
 * caem em cada faixa de horas, e quanto das horas cada faixa concentra.
 * Só entram valores maiores que zero.
 */
export function faixasDeHoras(pessoas, modo) {
  const cortes = CORTES_FAIXAS[modo].map((h) => h * 3600);
  const rotulos = rotulosFaixas(CORTES_FAIXAS[modo]);
  const valores = pessoas.map((p) => p.t).filter((v) => v > 0);
  const faixas = rotulos.map((rotulo, i) => ({
    rotulo, de: i ? cortes[i - 1] : 0, ate: i < cortes.length ? cortes[i] : null, qtd: 0, segundos: 0, pct: 0, pctHoras: 0
  }));
  let totalSeg = 0;
  for (const v of valores) {
    let i = 0;
    while (i < cortes.length && v >= cortes[i]) i++;
    faixas[i].qtd++; faixas[i].segundos += v; totalSeg += v;
  }
  const total = valores.length;
  faixas.forEach((f) => {
    f.pct = total ? Math.round(f.qtd * 1000 / total) / 10 : 0;
    f.pctHoras = totalSeg ? Math.round(f.segundos * 1000 / totalSeg) / 10 : 0;
  });
  const ord = valores.slice().sort((a, b) => a - b);
  const maximo = ord.length ? ord[ord.length - 1] : 0;
  const fatos = modo === 'dia'
    ? [{ rotulo: 'Média', nota: 'por colaborador com hora extra no dia', seg: total ? Math.round(totalSeg / total) : 0 },
       { rotulo: 'Mediana', nota: 'metade dos colaboradores fez menos que isso', seg: mediana(ord) },
       { rotulo: 'Maior valor', nota: 'maior hora extra de um colaborador no dia', seg: maximo }]
    : [{ rotulo: 'Mediana', nota: 'metade dos colaboradores fez menos que isso', seg: mediana(ord) },
       { rotulo: '90% fizeram até', nota: '1 em cada 10 passou deste valor', seg: quantil(ord, 0.9) },
       { rotulo: 'Maior total', nota: 'maior total de um colaborador', seg: maximo }];
  return { modo, faixas, total, totalSeg, fatos };
}

/* ---------- filtro por dias ---------- */

/**
 * Considera só as horas dos dias escolhidos (índices das colunas de dia, 0 = primeiro dia).
 * Fica quem tem hora extra em pelo menos um desses dias; o total (t) passa a ser a soma desses dias
 * e as horas dos demais dias são zeradas. "nd" (dias com hora extra na semana) e "ok" (regra de 5+ dias)
 * continuam sendo os da SEMANA INTEIRA, pois a regra da bonificação é semanal. tSemana guarda o total original.
 * Sem dias escolhidos, devolve a própria lista.
 */
export function aplicarDias(pessoas, indices) {
  const sel = new Set(indices || []);
  if (!sel.size) return pessoas;
  const saida = [];
  for (const p of pessoas) {
    const d = p.d.map((s, i) => (sel.has(i) ? s : 0));
    const t = d.reduce((a, b) => a + b, 0);
    if (t > 0) saida.push({ ...p, d, t, tSemana: p.t });
  }
  return saida;
}
