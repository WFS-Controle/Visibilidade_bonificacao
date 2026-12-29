/**
 * Leitura da planilha de bonificação (SOMENTE LEITURA) e cálculo dos painéis.
 * Os valores são lidos como aparecem na planilha (getDisplayValues), por isso
 * "H:MM:SS" chega como texto e é convertido aqui, sem depender do formato da célula.
 */

var ROTULO_SEM_GESTOR = 'SEM GESTOR LOCALIZADO';

function abrirBonificacao_() {
  return SpreadsheetApp.openById(obterProp_(PROP.BONIFICACAO_ID));
}

function pad2_(n) { return (n < 10 ? '0' : '') + n; }

/** Dá uma ordem cronológica a datas dd/mm sem ano, tratando a virada dez -> jan. */
function ordenarPorInicio_(itens) {
  var virada = itens.some(function (i) { return i.mi >= 11; }) && itens.some(function (i) { return i.mi <= 2; });
  itens.forEach(function (i) { i.ord = ((virada && i.mi <= 2) ? i.mi + 12 : i.mi) * 100 + i.di; });
  itens.sort(function (a, b) { return b.ord - a.ord; }); // mais recente primeiro
  return itens;
}

// ---------- semanas ----------
function listarSemanas_(ss) {
  var re = new RegExp('^' + CONFIG.PREFIXO_ABA_SEMANAL + ' (\\d{1,2})/(\\d{1,2}) A (\\d{1,2})/(\\d{1,2})$');
  var itens = [];
  ss.getSheets().forEach(function (sh) {
    if (sh.isSheetHidden()) return;
    var m = re.exec(chaveTexto_(sh.getName()));
    if (!m) return;
    itens.push({ aba: sh.getName(), di: +m[1], mi: +m[2], df: +m[3], mf: +m[4] });
  });
  ordenarPorInicio_(itens);
  var semanas = itens.map(function (i) {
    return {
      id: pad2_(i.di) + pad2_(i.mi) + '-' + pad2_(i.df) + pad2_(i.mf),
      rotulo: pad2_(i.di) + '/' + pad2_(i.mi) + ' a ' + pad2_(i.df) + '/' + pad2_(i.mf),
      aba: i.aba
    };
  });
  return { semanas: semanas, padrao: semanas.length ? semanas[0].id : null };
}

function rotuloGestor_(g) {
  var t = String(g == null ? '' : g).replace(/\s+/g, ' ').trim();
  if (!t || chaveTexto_(t).indexOf('NAO LOCALIZADO') >= 0) return ROTULO_SEM_GESTOR;
  return t;
}

/** Lê uma aba semanal e devolve registros compactos (com cache). */
function lerSemana_(ss, semana, forcar) {
  var chave = 'sem:' + semana.id;
  var emCache = cacheGetLargo_(chave);
  if (emCache && (!forcar || (Date.now() - emCache.lidoEm) < 15000)) return emCache; // "Atualizar" no máx. a cada 15 s

  var sh = ss.getSheetByName(semana.aba);
  if (!sh) throw new Error('Aba da semana não encontrada: ' + semana.aba);
  var vals = sh.getDataRange().getDisplayValues();
  if (!vals.length) throw new Error('Aba vazia: ' + semana.aba);
  var cab = vals[0].map(chaveTexto_);
  var iMat = cab.indexOf('MATRICULA'), iNome = cab.indexOf('NOME'), iGest = cab.indexOf('GESTOR'), iTot = cab.lastIndexOf('TOTAL');
  if (iMat < 0 || iNome < 0 || iGest < 0 || iTot < 0 || iTot <= iGest + 1) {
    throw new Error('Layout inesperado na aba ' + semana.aba + ' (esperado: Matricula, Nome, Gestor, dias..., Total).');
  }
  var diasIdx = [], diasRot = [];
  for (var c = iGest + 1; c < iTot; c++) { diasIdx.push(c); diasRot.push(String(vals[0][c]).trim()); }

  var pessoas = [];
  for (var r = 1; r < vals.length; r++) {
    var row = vals[r];
    var mat = String(row[iMat]).trim(), nome = String(row[iNome]).trim();
    if (!mat && !nome) continue;
    var d = [], ruins = 0;
    for (var k = 0; k < diasIdx.length; k++) {
      if (!duracaoLegivel_(row[diasIdx[k]])) ruins++;
      d.push(parseDuracao_(row[diasIdx[k]]));
    }
    pessoas.push([mat, nome, rotuloGestor_(row[iGest]), d, ruins]);
  }
  var dados = { id: semana.id, rotulo: semana.rotulo, dias: diasRot, pessoas: pessoas, lidoEm: Date.now() };
  cachePutLargo_(chave, dados, CONFIG.CACHE_DADOS_S);
  return dados;
}

/** Monta o painel semanal já filtrado pelo perfil do usuário. */
function montarSemanal_(dados, acesso) {
  var limite = CONFIG.LIMITE_DIAS_FREQUENCIA;
  var todos = acesso.perfil === 'DIRETORIA';
  var pessoas = [], porGestor = {}, ordemGestores = [];
  var dist = [];
  for (var i = 0; i <= dados.dias.length; i++) dist.push(0);
  var horasTotal = 0, cincoMais = 0, ilegiveis = 0;

  dados.pessoas.forEach(function (p) {
    var chaveG = chaveTexto_(p[2]);
    if (!todos && acesso.gestores.indexOf(chaveG) < 0) return;
    var d = p[3], nd = 0, t = 0;
    for (var k = 0; k < d.length; k++) { if (d[k] > 0) nd++; t += d[k]; }
    var ok = nd >= limite;
    ilegiveis += p[4] || 0;
    pessoas.push({ m: p[0], n: p[1], g: p[2], d: d, nd: nd, t: t, ok: ok });
    dist[nd]++;
    horasTotal += t;
    if (ok) cincoMais++;
    var g = porGestor[chaveG];
    if (!g) { g = porGestor[chaveG] = { gestor: p[2], colaboradores: 0, cincoMais: 0, horas: 0 }; ordemGestores.push(chaveG); }
    g.colaboradores++; g.horas += t; if (ok) g.cincoMais++;
  });

  var gestores = ordemGestores.map(function (k) {
    var g = porGestor[k];
    g.pct = g.colaboradores ? Math.round(g.cincoMais * 1000 / g.colaboradores) / 10 : 0;
    return g;
  }).sort(function (a, b) { return b.cincoMais - a.cincoMais || b.colaboradores - a.colaboradores; });

  var n = pessoas.length;
  return {
    ok: true,
    painel: 'semanal',
    semana: { id: dados.id, rotulo: dados.rotulo, dias: dados.dias },
    limite: limite,
    lidoEm: dados.lidoEm,
    qualidade: { celulasIlegiveis: ilegiveis },
    kpis: {
      colaboradores: n,
      cincoMais: cincoMais,
      menosCinco: n - cincoMais,
      pctCincoMais: n ? Math.round(cincoMais * 1000 / n) / 10 : 0,
      horasTotal: horasTotal,
      horasMedia: n ? Math.round(horasTotal / n) : 0
    },
    distribuicao: dist.map(function (q, dias) { return { dias: dias, qtd: q }; }),
    gestores: gestores,
    pessoas: pessoas
  };
}

function obterSemanal_(semanaId, forcar, acesso) {
  var ss = abrirBonificacao_();
  var lista = listarSemanas_(ss);
  var id = semanaId || lista.padrao;
  var alvo = lista.semanas.filter(function (s) { return s.id === id; })[0];
  if (!alvo) return { ok: false, erro: 'semana_invalida', mensagem: 'Semana não encontrada.' };
  var painel = montarSemanal_(lerSemana_(ss, alvo, forcar), acesso);
  painel.semanas = lista.semanas.map(function (s) { return { id: s.id, rotulo: s.rotulo }; });
  return painel;
}

// ---------- longo prazo (Diretoria) ----------
function abaLongoPrazo_(ss) {
  var fixa = obterProp_(PROP.ABA_LONGO_PRAZO, true);
  if (fixa) {
    var sh = ss.getSheetByName(fixa);
    if (!sh) throw new Error('Aba de longo prazo não encontrada: ' + fixa);
    return sh;
  }
  var re = /(\d{1,2})\/(\d{1,2})\s*-\s*(\d{1,2})\/(\d{1,2})\s*$/;
  var itens = [];
  ss.getSheets().forEach(function (sh) {
    if (sh.isSheetHidden()) return;
    var nome = chaveTexto_(sh.getName());
    if (nome.indexOf(CONFIG.PREFIXO_ABA_LONGO_PRAZO) !== 0) return;
    var m = re.exec(nome);
    itens.push({ sh: sh, di: m ? +m[1] : 1, mi: m ? +m[2] : 1 });
  });
  if (!itens.length) throw new Error('Nenhuma aba de longo prazo encontrada (prefixo "' + CONFIG.PREFIXO_ABA_LONGO_PRAZO + '").');
  return ordenarPorInicio_(itens)[0].sh;
}

function lerLongoPrazo_(ss, forcar) {
  var chave = 'dir:dados';
  var emCache = cacheGetLargo_(chave);
  if (emCache && (!forcar || (Date.now() - emCache.lidoEm) < 15000)) return emCache;

  var sh = abaLongoPrazo_(ss);
  var vals = sh.getDataRange().getDisplayValues();
  var cab = vals[0].map(chaveTexto_);
  var iMat = cab.indexOf('MATRICULA'), iNome = cab.indexOf('NOME'), iTurno = cab.indexOf('TURNO'),
      iTot = cab.indexOf('TOTAL'), iTermo = cab.indexOf('TERMO'), iHna = cab.indexOf('HORAS NAO AUTORIZADAS');
  var setores = [];
  cab.forEach(function (c, i) { if (c === 'SETOR') setores.push(i); });
  if (iMat < 0 || iNome < 0 || iTurno < 0 || iTot < 0 || iTermo < 0 || !setores.length) {
    throw new Error('Layout inesperado na aba ' + sh.getName() + ' (esperado: Matricula, Nome, Setor, Turno, Total, TERMO).');
  }
  var iSetor = setores[Math.min(CONFIG.OCORRENCIA_COLUNA_SETOR, setores.length) - 1];

  var pessoas = [], ilegiveis = 0;
  for (var r = 1; r < vals.length; r++) {
    var row = vals[r];
    var mat = String(row[iMat]).trim();
    if (!mat) continue;
    if (!duracaoLegivel_(row[iTot]) || (iHna >= 0 && !duracaoLegivel_(row[iHna]))) ilegiveis++;
    pessoas.push({
      m: mat,
      n: String(row[iNome]).trim(),
      s: String(row[iSetor]).replace(/\s+/g, ' ').trim() || 'SEM SETOR',
      t: String(row[iTurno]).trim().toUpperCase() || 'S/T',
      h: parseDuracao_(row[iTot]),
      hna: iHna < 0 ? 0 : parseDuracao_(row[iHna]),
      a: chaveTexto_(row[iTermo]) === 'ASSINADO'
    });
  }
  var nome = sh.getName();
  var per = /(\d{1,2}\/\d{1,2}\s*-\s*\d{1,2}\/\d{1,2})\s*$/.exec(nome);
  var dados = { aba: nome, periodo: per ? per[1] : nome, pessoas: pessoas, ilegiveis: ilegiveis, lidoEm: Date.now() };
  cachePutLargo_(chave, dados, CONFIG.CACHE_DADOS_S);
  return dados;
}

function montarDiretoria_(dados) {
  var turnosSet = {}, setoresMap = {}, ordemSetores = [];
  var total = 0, assinados = 0, horas = 0, hna = 0, horasPend = 0;
  var porTurno = {};

  dados.pessoas.forEach(function (p) {
    turnosSet[p.t] = true;
    var s = setoresMap[p.s];
    if (!s) { s = setoresMap[p.s] = { setor: p.s, celulas: {}, a: 0, n: 0, horas: 0 }; ordemSetores.push(p.s); }
    var c = s.celulas[p.t] || (s.celulas[p.t] = { a: 0, n: 0 });
    c.n++; s.n++; s.horas += p.h;
    var pt = porTurno[p.t] || (porTurno[p.t] = { a: 0, n: 0 });
    pt.n++;
    total++; horas += p.h; hna += p.hna;
    if (p.a) { c.a++; s.a++; pt.a++; assinados++; } else { horasPend += p.h; }
  });

  var turnos = Object.keys(turnosSet).sort();
  var setores = ordemSetores.map(function (k) {
    var s = setoresMap[k];
    s.pct = s.n ? Math.round(s.a * 100 / s.n) : 0;
    s.status = statusEntrega_(s.a, s.n);
    turnos.forEach(function (t) {
      var c = s.celulas[t];
      if (c) { c.pct = Math.round(c.a * 100 / c.n); c.status = statusEntrega_(c.a, c.n); }
    });
    return s;
  }).sort(function (a, b) { return b.n - a.n || (a.setor < b.setor ? -1 : 1); });

  turnos.forEach(function (t) {
    var pt = porTurno[t]; pt.pct = pt.n ? Math.round(pt.a * 100 / pt.n) : 0; pt.status = statusEntrega_(pt.a, pt.n);
  });

  return {
    ok: true,
    painel: 'diretoria',
    periodo: dados.periodo,
    lidoEm: dados.lidoEm,
    qualidade: { celulasIlegiveis: dados.ilegiveis || 0 },
    kpis: {
      total: total,
      assinados: assinados,
      pendentes: total - assinados,
      pct: total ? Math.round(assinados * 100 / total) : 0,
      horasTotal: horas,
      horasPendentes: horasPend,
      horasNaoAutorizadas: hna
    },
    turnos: turnos,
    porTurno: porTurno,
    setores: setores,
    pessoas: dados.pessoas
  };
}

/** 'ok' = 100% assinado; 'nenhum' = ninguém assinou; 'parcial' = o resto. */
function statusEntrega_(a, n) {
  if (!n) return 'nenhum';
  if (a === n) return 'ok';
  if (a === 0) return 'nenhum';
  return 'parcial';
}

function obterDiretoria_(forcar) {
  return montarDiretoria_(lerLongoPrazo_(abrirBonificacao_(), forcar));
}
