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

/**
 * Lista de semanas com cache curto: com o cache quente, atender o painel nem precisa abrir a planilha.
 * `abrir` é uma função que devolve a planilha. "Atualizar" (forcar) relê a lista, no máximo a cada 15 s,
 * para uma aba nova aparecer na hora.
 */
function semanasEmCache_(abrir, forcar) {
  var cache = CacheService.getScriptCache();
  var bruto = cache.get('semanas:v1');
  if (bruto) {
    try {
      var c = JSON.parse(bruto);
      if (!forcar || (Date.now() - c.lidoEm) < 15000) return c.lista;
    } catch (e) { /* cache inválido: relê */ }
  }
  var lista = listarSemanas_(abrir());
  cache.put('semanas:v1', JSON.stringify({ lista: lista, lidoEm: Date.now() }), CONFIG.CACHE_DADOS_S);
  return lista;
}

function rotuloGestor_(g) {
  var t = String(g == null ? '' : g).replace(/\s+/g, ' ').trim();
  if (!t || chaveTexto_(t).indexOf('NAO LOCALIZADO') >= 0) return ROTULO_SEM_GESTOR;
  return t;
}

/** Lê uma aba semanal e devolve registros compactos (com cache). `ss` pode ser a planilha ou uma função que a abre (só é chamada se o cache não bastar). */
function lerSemana_(ss, semana, forcar) {
  var chave = 'sem:' + semana.id;
  var emCache = cacheGetLargo_(chave);
  if (emCache && (!forcar || (Date.now() - emCache.lidoEm) < 15000)) return emCache; // "Atualizar" no máx. a cada 15 s

  var sh = (typeof ss === 'function' ? ss() : ss).getSheetByName(semana.aba);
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
  var ss = null;
  var abrir = function () { return ss || (ss = abrirBonificacao_()); };   // só abre a planilha se o cache não bastar
  var lista = semanasEmCache_(abrir, forcar);
  var id = semanaId || lista.padrao;
  var alvo = lista.semanas.filter(function (s) { return s.id === id; })[0];
  if (!alvo) return { ok: false, erro: 'semana_invalida', mensagem: 'Semana não encontrada.' };
  var painel = montarSemanal_(lerSemana_(abrir, alvo, forcar), acesso);
  painel.semanas = lista.semanas.map(function (s) { return { id: s.id, rotulo: s.rotulo }; });
  // O painel NUNCA espera pela leitura da TOTAL HE (lenta): se as horas não autorizadas já estão em cache, vão junto;
  // se não, o site recebe { pendente: true } e busca à parte (ação "naoAutorizadas") enquanto já mostra o painel.
  painel.naoAutorizadas = naoAutorizadasProntas_(alvo.id, forcar, acesso);
  return painel;
}

/** Só olha o cache (nunca lê a planilha). "Atualizar" (forcar) também devolve pendente, para o site buscar de novo. */
function naoAutorizadasProntas_(semanaId, forcar, acesso) {
  try {
    var emCache = forcar ? null : cacheGetLargo_('na:v1');
    return emCache ? montarNaoAutorizadas_(emCache, semanaId, acesso) : { pendente: true };
  } catch (e) {
    console.error('Horas não autorizadas (cache): ' + (e && e.stack ? e.stack : e));
    return { pendente: true };
  }
}

/** Ação "naoAutorizadas": lê (ou pega do cache) e devolve só o card da semana, com o mesmo recorte por perfil. */
function obterNaoAutorizadas_(semanaId, forcar, acesso) {
  var ss = null;
  var abrir = function () { return ss || (ss = abrirBonificacao_()); };
  var lista = semanasEmCache_(abrir, false);
  var id = semanaId || lista.padrao;
  var alvo = lista.semanas.filter(function (s) { return s.id === id; })[0];
  if (!alvo) return { ok: false, erro: 'semana_invalida', mensagem: 'Semana não encontrada.' };
  return { ok: true, semana: { id: alvo.id, rotulo: alvo.rotulo }, naoAutorizadas: naoAutorizadasDaSemana_(abrir, alvo.id, forcar, acesso) };
}

// ---------- horas extras NÃO AUTORIZADAS (aba TOTAL HE) ----------
/**
 * A aba semanal só soma as horas autorizadas; os lançamentos com motivo "HORA EXTRA NÃO AUTORIZADA" ficam
 * só na aba bruta TOTAL HE (uma linha por lançamento). Esta leitura (SOMENTE LEITURA) guarda, em cache,
 * apenas esses lançamentos: [matrícula, nome, gestor, "dd/mm/aaaa", segundos, ilegível(0/1)].
 */
function ehNaoAutorizada_(motivo) {
  var m = String(motivo == null ? '' : motivo);
  return m.length > 8 && /AUTORIZAD/i.test(m) && chaveTexto_(m).indexOf('NAO AUTORIZAD') >= 0;
}

function lerNaoAutorizadas_(abrir, forcar) {
  var chave = 'na:v1';
  var emCache = cacheGetLargo_(chave);
  if (emCache && (!forcar || (Date.now() - emCache.lidoEm) < 15000)) return emCache;

  var sh = abrir().getSheetByName(CONFIG.ABA_TOTAL_HE);
  if (!sh) throw new Error('Aba não encontrada: ' + CONFIG.ABA_TOTAL_HE);
  var ultima = sh.getLastRow(), colunas = sh.getLastColumn();
  if (ultima < 1 || colunas < 1) throw new Error('Aba vazia: ' + CONFIG.ABA_TOTAL_HE);
  var cab = sh.getRange(1, 1, 1, colunas).getDisplayValues()[0].map(chaveTexto_);
  var iMat = cab.indexOf('MATRICULA'), iNome = cab.indexOf('COLABORADOR'), iData = cab.indexOf('DATA DE REFERENCIA'),
      iTot = cab.indexOf('TOTAL'), iMot = cab.indexOf('MOTIVO'), iGest = cab.indexOf('GESTOR');
  if (iMat < 0 || iNome < 0 || iData < 0 || iTot < 0 || iMot < 0 || iGest < 0) {
    throw new Error('Layout inesperado na aba ' + CONFIG.ABA_TOTAL_HE + ' (esperado: Matrícula, Colaborador, Data de referência, Total, Motivo, Gestor).');
  }

  var registros = [];
  if (ultima > 1) {
    // UMA leitura só, de B a Q (as 6 colunas que interessam e as do meio). No Google cada leitura custa de 4 a 7 s
    // com ~47 mil linhas, quase igual para 1 ou 16 colunas: ler coluna por coluna levava ~28 s; em bloco, ~7 s.
    var cols = [iMat, iNome, iData, iTot, iMot, iGest];
    var c0 = Math.min.apply(null, cols), c1 = Math.max.apply(null, cols);
    var bloco = sh.getRange(2, c0 + 1, ultima - 1, c1 - c0 + 1).getDisplayValues();
    for (var r = 0; r < bloco.length; r++) {
      var l = bloco[r];
      if (!ehNaoAutorizada_(l[iMot - c0])) continue;
      registros.push([
        String(l[iMat - c0]).trim(), String(l[iNome - c0]).trim(), rotuloGestor_(l[iGest - c0]),
        String(l[iData - c0]).trim(), parseDuracao_(l[iTot - c0]), duracaoLegivel_(l[iTot - c0]) ? 0 : 1
      ]);
    }
  }
  var dados = { registros: registros, lidoEm: Date.now() };
  cachePutLargo_(chave, dados, CONFIG.CACHE_DADOS_S);
  return dados;
}

/** "dd/mm/aaaa" (com ou sem zero à esquerda) => "dd/mm/aaaa" padronizado, ou null. */
function chaveData_(texto) {
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(texto == null ? '' : texto).trim());
  return m ? pad2_(+m[1]) + '/' + pad2_(+m[2]) + '/' + m[3] : null;
}

/**
 * Datas (dd/mm/aaaa) de uma semana a partir do id "ddmm-ddmm". O nome da aba não tem ano: usa-se o ano em que a
 * semana já começou (uma semana que "começaria" daqui a mais de 8 dias é do ano anterior). Vale na virada dez -> jan.
 */
function datasDaSemanaId_(semanaId, hoje) {
  var m = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(String(semanaId));
  var chaves = {};
  if (!m) return chaves;
  var di = +m[1], mi = +m[2], df = +m[3], mf = +m[4];
  var ano = hoje.getFullYear();
  if (new Date(ano, mi - 1, di).getTime() > hoje.getTime() + 8 * 86400000) ano--;
  var fim = new Date(mf < mi ? ano + 1 : ano, mf - 1, df).getTime();
  var dia = new Date(ano, mi - 1, di);
  for (var i = 0; i < 14 && dia.getTime() <= fim; i++) {
    chaves[pad2_(dia.getDate()) + '/' + pad2_(dia.getMonth() + 1) + '/' + dia.getFullYear()] = true;
    dia = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate() + 1);
  }
  return chaves;
}

/** Soma por colaborador na semana, já recortada pelo perfil (gestor vê só a própria equipe). */
function montarNaoAutorizadas_(dados, semanaId, acesso) {
  var datas = datasDaSemanaId_(semanaId, new Date());
  var todos = acesso.perfil === 'DIRETORIA';
  var porPessoa = {}, ordem = [], horas = 0, lancamentos = 0;
  dados.registros.forEach(function (r) {
    var dia = chaveData_(r[3]);
    if (!dia || !datas[dia]) return;
    if (!todos && acesso.gestores.indexOf(chaveTexto_(r[2])) < 0) return;
    var k = r[0] || ('SEM-MATRICULA:' + chaveTexto_(r[1]));
    var p = porPessoa[k];
    if (!p) { p = porPessoa[k] = { m: r[0], n: r[1], g: r[2], t: 0, l: 0 }; ordem.push(k); }
    p.t += r[4]; p.l++;
    horas += r[4]; lancamentos++;
  });
  var pessoas = ordem.map(function (k) { return porPessoa[k]; }).filter(function (p) { return p.t > 0; })
    .sort(function (a, b) { return b.t - a.t || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); });
  return { disponivel: true, pessoas: pessoas, horas: horas, lancamentos: lancamentos };
}

/** Nunca derruba o painel semanal: se a leitura falhar, o painel vem sem esse campo, com um aviso. */
function naoAutorizadasDaSemana_(abrir, semanaId, forcar, acesso) {
  try {
    return montarNaoAutorizadas_(lerNaoAutorizadas_(abrir, forcar), semanaId, acesso);
  } catch (e) {
    console.error('Horas não autorizadas indisponíveis: ' + (e && e.stack ? e.stack : e));
    return { disponivel: false, mensagem: 'Não foi possível carregar as horas não autorizadas agora. Tente atualizar em instantes.' };
  }
}

/**
 * Pré-carga (tela de login): deixa em cache a lista de semanas, a semana padrão, as horas não autorizadas e a
 * lista de acessos, para o painel abrir rápido logo depois do login. NÃO devolve dado nenhum.
 * Relê a planilha se o que está em cache já tem mais de AQUECER_RENOVAR_S segundos (o cache vale CACHE_DADOS_S).
 */
function aquecerDados_() {
  var ss = null;
  var abrir = function () { return ss || (ss = abrirBonificacao_()); };
  var velho = function (c) { return !c || (Date.now() - c.lidoEm) > CONFIG.AQUECER_RENOVAR_S * 1000; };
  var tentar = function (nome, f) { try { f(); } catch (e) { console.error('Pré-carga (' + nome + '): ' + (e && e.message ? e.message : e)); } };

  tentar('acessos', function () { listarAcessos_(); });
  var lista = null;
  tentar('semanas', function () {
    var bruto = CacheService.getScriptCache().get('semanas:v1');
    var c = null; try { c = bruto ? JSON.parse(bruto) : null; } catch (e) { c = null; }
    lista = semanasEmCache_(abrir, velho(c));
  });
  var alvo = lista && lista.semanas.filter(function (s) { return s.id === lista.padrao; })[0];
  if (alvo) tentar('semana', function () { lerSemana_(abrir, alvo, velho(cacheGetLargo_('sem:' + alvo.id))); });
  tentar('nao autorizadas', function () { lerNaoAutorizadas_(abrir, velho(cacheGetLargo_('na:v1'))); });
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
