/**
 * Autenticação por código enviado ao e-mail.
 *
 * Fluxo: pedirCodigo_(email) -> e-mail com código de 8 dígitos (10 min, uso único)
 *        validarCodigo_(email, codigo) -> token de sessão assinado (12 h)
 *        verificarToken_(token) -> a cada chamada de dados; confere a lista de acessos de novo,
 *                                  então remover alguém da lista derruba o acesso na hora.
 *
 * Princípios:
 *  - Resposta idêntica para e-mail autorizado e não autorizado (não revela quem tem acesso).
 *  - O código nunca é guardado: só um HMAC dele, no cache, com validade curta.
 *  - Limites de pedidos e de tentativas, com bloqueio temporário.
 *  - Token sem estado (assinado com segredo nas Propriedades do script).
 */

var MSG_CODIGO_ENVIADO =
  'Se este e-mail estiver autorizado, enviamos um código de acesso. Ele vale por 10 minutos.';

// Mostrada quando o limite de pedidos por hora é atingido. O contador vale para QUALQUER e-mail (autorizado
// ou não) e é conferido antes da lista de acessos, então esta mensagem não revela quem está autorizado.
var MSG_MUITOS_PEDIDOS =
  'Foram pedidos códigos demais nesta hora. Use o código mais recente que chegou ao seu e-mail (vale 10 minutos) ou tente de novo mais tarde.';

// ---------- lista de acessos ----------
/**
 * Planilha de acessos, aba ACESSOS. Colunas (pelo nome do cabeçalho):
 *   Nome | E-mail | Perfil | Gestor | Ativo
 * Regras para quem preenche (só o E-mail é obrigatório digitar nas linhas já criadas pelo instalar()):
 *   - Perfil em branco = GESTOR. Use DIRETORIA para quem vê todas as equipes.
 *   - Gestor = nome(s) da equipe como aparecem na planilha de bonificação (acento e caixa não importam);
 *     vários nomes separados por ; ou |. Para DIRETORIA pode ficar em branco.
 *   - Ativo em branco = SIM. Para tirar o acesso: NÃO (ou apague o e-mail).
 */
function linhasAcessos_() {
  var ss = SpreadsheetApp.openById(obterProp_(PROP.ACESSOS_ID));
  var sh = ss.getSheetByName(CONFIG.ABA_ACESSOS);
  if (!sh) throw new Error('Aba "' + CONFIG.ABA_ACESSOS + '" não encontrada na planilha de acessos.');
  var vals = sh.getDataRange().getDisplayValues();
  var saida = [];
  if (vals.length < 2) return saida;
  var cab = vals[0].map(chaveTexto_);
  var iNome = cab.indexOf('NOME'), iMail = indiceCab_(cab, ['E-MAIL', 'EMAIL']),
      iPerfil = cab.indexOf('PERFIL'), iGestor = cab.indexOf('GESTOR'), iAtivo = cab.indexOf('ATIVO');
  if (iMail < 0) throw new Error('A aba de acessos precisa da coluna E-mail.');
  var celula = function (r, i) { return i < 0 ? '' : String(vals[r][i]).trim(); };
  for (var r = 1; r < vals.length; r++) {
    var emailBruto = celula(r, iMail), nome = celula(r, iNome), gestorTxt = celula(r, iGestor);
    if (!emailBruto && !nome && !gestorTxt) continue; // linha em branco
    var ativoTxt = chaveTexto_(celula(r, iAtivo));
    saida.push({
      linha: r + 1,
      nome: nome,
      emailBruto: emailBruto,
      email: normalizarEmail_(emailBruto),
      perfil: chaveTexto_(celula(r, iPerfil)) || 'GESTOR',
      rotulos: gestorTxt.split(/[;|,]/).map(function (x) { return x.trim(); }).filter(Boolean),
      ativo: !(ativoTxt === 'NAO' || ativoTxt === 'N' || ativoTxt === 'FALSE' || ativoTxt === '0')
    });
  }
  return saida;
}

function listarAcessos_() {
  var cache = CacheService.getScriptCache();
  var emCache = cache.get('acessos:v1');
  if (emCache) return JSON.parse(emCache);

  var porEmail = {}, ordem = [];
  linhasAcessos_().forEach(function (l) {
    if (!emailValido_(l.email)) return;
    if (l.perfil !== 'DIRETORIA' && l.perfil !== 'GESTOR') return;
    if (!l.ativo) return;
    if (l.perfil === 'GESTOR' && !l.rotulos.length) return; // gestor sem equipe definida não entra
    var a = porEmail[l.email];
    if (!a) {
      a = porEmail[l.email] = { nome: l.nome || l.email, email: l.email, perfil: l.perfil, equipes: [] };
      ordem.push(l.email);
    }
    if (l.perfil === 'DIRETORIA') a.perfil = 'DIRETORIA'; // se o e-mail aparece em mais de uma linha, o maior acesso vale
    l.rotulos.forEach(function (x) { if (a.equipes.indexOf(x) < 0) a.equipes.push(x); });
  });
  var lista = ordem.map(function (e) {
    var a = porEmail[e];
    a.gestores = a.equipes.map(chaveTexto_);
    return a;
  });
  cache.put('acessos:v1', JSON.stringify(lista), CONFIG.CACHE_ACESSOS_S);
  return lista;
}

/** Nomes de gestores presentes nas semanas mais recentes (sem o rótulo "sem gestor"). */
function gestoresDasUltimasSemanas_(ssB, quantas) {
  var vistos = {}, nomes = [];
  listarSemanas_(ssB).semanas.slice(0, quantas || 2).forEach(function (sem) {
    lerSemana_(ssB, sem, false).pessoas.forEach(function (p) {
      var g = p[2], k = chaveTexto_(g);
      if (g === ROTULO_SEM_GESTOR || vistos[k]) return;
      vistos[k] = true; nomes.push(g);
    });
  });
  return nomes.sort(function (a, b) { return chaveTexto_(a) < chaveTexto_(b) ? -1 : 1; });
}

/**
 * Garante a aba ACESSOS na planilha de acessos e acrescenta uma linha (sem e-mail) para cada
 * gestor das últimas semanas que ainda não está na lista. Nunca apaga nem altera linhas existentes.
 */
function prepararAcessos_(ssA, ssB, planilhaNova) {
  var sh = ssA.getSheetByName(CONFIG.ABA_ACESSOS);
  if (!sh) {
    var primeira = ssA.getSheets()[0];
    if (planilhaNova && primeira && primeira.getLastRow() === 0) { primeira.setName(CONFIG.ABA_ACESSOS); sh = primeira; }
    else sh = ssA.insertSheet(CONFIG.ABA_ACESSOS);
  }
  var novoCabecalho = sh.getLastRow() === 0;
  if (novoCabecalho) sh.appendRow(['Nome', 'E-mail', 'Perfil', 'Gestor', 'Ativo']);

  var jaListados = {};
  var atuais = sh.getDataRange().getDisplayValues();
  var cab = atuais.length ? atuais[0].map(chaveTexto_) : [];
  var iGestor = cab.indexOf('GESTOR');
  for (var r = 1; r < atuais.length; r++) {
    if (iGestor < 0) break;
    String(atuais[r][iGestor]).split(/[;|,]/).forEach(function (x) { if (x.trim()) jaListados[chaveTexto_(x)] = true; });
  }

  var adicionados = [];
  if (cab.length === 0 || (cab.indexOf('NOME') === 0 && cab.indexOf('E-MAIL') === 1 && cab.indexOf('PERFIL') === 2 && iGestor === 3 && cab.indexOf('ATIVO') === 4)) {
    gestoresDasUltimasSemanas_(ssB, 2).forEach(function (nome) {
      if (jaListados[chaveTexto_(nome)]) return;
      sh.appendRow([nome, '', 'GESTOR', nome, 'SIM']);
      adicionados.push(nome);
    });
  } else {
    console.log('A aba ACESSOS tem colunas fora da ordem padrão; nenhum gestor foi acrescentado automaticamente.');
  }

  if (novoCabecalho || planilhaNova) formatarAcessos_(ssA, sh, planilhaNova);
  return { adicionados: adicionados };
}

/** Só aparência (cabeçalho, listas suspensas, instruções). Falhar aqui não atrapalha a instalação. */
function formatarAcessos_(ssA, sh, escreverInstrucoes) {
  try {
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, 5).setFontWeight('bold').setBackground('#0f172a').setFontColor('#ffffff');
    var larguras = [220, 280, 120, 300, 80];
    for (var i = 0; i < larguras.length; i++) sh.setColumnWidth(i + 1, larguras[i]);
    var perfis = SpreadsheetApp.newDataValidation().requireValueInList(['GESTOR', 'DIRETORIA'], true).setAllowInvalid(false).build();
    var ativos = SpreadsheetApp.newDataValidation().requireValueInList(['SIM', 'NÃO'], true).setAllowInvalid(false).build();
    sh.getRange(2, 3, 500, 1).setDataValidation(perfis);
    sh.getRange(2, 5, 500, 1).setDataValidation(ativos);
    if (escreverInstrucoes && !ssA.getSheetByName('COMO PREENCHER')) {
      var ajuda = ssA.insertSheet('COMO PREENCHER');
      [
        ['COMO PREENCHER A ABA "ACESSOS"'],
        [''],
        ['1. Digite o e-mail de cada gestor na coluna E-mail (pode ser o e-mail pessoal). Linhas sem e-mail ainda não dão acesso a ninguém.'],
        ['2. Perfil GESTOR: a pessoa vê só a equipe que está na coluna Gestor. O nome deve ser igual ao da planilha de bonificação (acento e maiúsculas não importam).'],
        ['3. Perfil DIRETORIA: vê todas as equipes. Crie uma linha nova, escolha DIRETORIA e deixe a coluna Gestor em branco.'],
        ['4. Quem cuida de mais de uma equipe: escreva os nomes separados por ponto e vírgula na coluna Gestor.'],
        ['5. Para tirar o acesso de alguém: troque Ativo para NÃO ou apague a linha. Vale em até 1 minuto, inclusive para quem já está logado.'],
        ['6. Depois de preencher, execute verificarAcessos() no Apps Script: ele avisa se algum e-mail ou nome de equipe não confere.'],
        ['7. Esta planilha é restrita: não compartilhe com os gestores. Ela guarda e-mails e o registro de acessos (aba LOG_ACESSOS).']
      ].forEach(function (l) { ajuda.appendRow(l); });
    }
  } catch (e) {
    console.error('Formatação da planilha de acessos não aplicada: ' + e);
  }
}

/**
 * Execute no editor depois de preencher os e-mails. Mostra no log quantas pessoas já conseguem
 * entrar e o que está impedindo as demais (e-mail inválido, equipe com nome diferente da planilha...).
 */
function verificarAcessos() {
  var avisos = [], pendentes = [];
  var conhecidos = {};
  var semanasOk = true;
  try {
    gestoresDasUltimasSemanas_(abrirBonificacao_(), 2).forEach(function (g) { conhecidos[chaveTexto_(g)] = true; });
  } catch (e) { semanasOk = false; avisos.push('Não consegui ler as semanas da planilha de bonificação: ' + e.message); }

  var contagem = {};
  var linhas = linhasAcessos_();
  linhas.forEach(function (l) {
    var quem = 'Linha ' + l.linha + (l.nome ? ' (' + l.nome + ')' : '');
    if (!l.emailBruto) { pendentes.push(quem); return; }
    if (!emailValido_(l.email)) { avisos.push(quem + ': e-mail inválido "' + l.emailBruto + '".'); return; }
    contagem[l.email] = (contagem[l.email] || 0) + 1;
    if (l.perfil !== 'DIRETORIA' && l.perfil !== 'GESTOR') { avisos.push(quem + ': perfil "' + l.perfil + '" não existe (use GESTOR ou DIRETORIA).'); return; }
    if (!l.ativo) return;
    if (l.perfil === 'GESTOR' && !l.rotulos.length) { avisos.push(quem + ': gestor sem equipe na coluna Gestor — não consegue entrar.'); return; }
    if (semanasOk) l.rotulos.forEach(function (x) {
      if (!conhecidos[chaveTexto_(x)]) avisos.push(quem + ': a equipe "' + x + '" não aparece nas últimas semanas da planilha (confira a grafia). O gestor entraria, mas veria 0 pessoas.');
    });
  });
  Object.keys(contagem).forEach(function (e) {
    if (contagem[e] > 1) avisos.push('O e-mail ' + e + ' aparece em ' + contagem[e] + ' linhas: as equipes são somadas e, se houver DIRETORIA, ela prevalece.');
  });

  CacheService.getScriptCache().remove('acessos:v1');
  var lista = listarAcessos_();
  var resumo = {
    podemEntrar: lista.length,
    diretoria: lista.filter(function (a) { return a.perfil === 'DIRETORIA'; }).length,
    gestores: lista.filter(function (a) { return a.perfil === 'GESTOR'; }).length,
    aguardandoEmail: pendentes,
    avisos: avisos
  };
  console.log(JSON.stringify(resumo, null, 2));
  return resumo;
}

function indiceCab_(cab, nomes) {
  for (var i = 0; i < nomes.length; i++) { var k = cab.indexOf(nomes[i]); if (k >= 0) return k; }
  return -1;
}

function buscarAcesso_(email) {
  var lista = listarAcessos_();
  for (var i = 0; i < lista.length; i++) if (lista[i].email === email) return lista[i];
  return null;
}

// ---------- pedir código ----------
function pedirCodigo_(emailBruto) {
  var email = normalizarEmail_(emailBruto);
  if (!emailValido_(email)) return { ok: false, erro: 'email_invalido', mensagem: 'Informe um e-mail válido.' };
  var resposta = { ok: true, mensagem: MSG_CODIGO_ENVIADO, digitos: CONFIG.CODIGO_DIGITOS };
  var id = hmac_('id:' + email, obterProp_(PROP.SEGREDO)).substr(0, 24);
  var cache = CacheService.getScriptCache();

  if (cache.get('bloq:' + id)) { registrarLog_(email, 'PEDIR_CODIGO', 'BLOQUEADO'); return resposta; }
  if (!contarEIncrementar_('ped:' + id, CONFIG.PEDIDOS_MAX_POR_HORA, 3600)) {
    registrarLog_(email, 'PEDIR_CODIGO', 'LIMITE_EMAIL');
    return { ok: false, erro: 'muitos_pedidos', mensagem: MSG_MUITOS_PEDIDOS };
  }
  if (!contarEIncrementar_('ped:global', CONFIG.PEDIDOS_MAX_GLOBAL_POR_HORA, 3600)) {
    registrarLog_(email, 'PEDIR_CODIGO', 'LIMITE_GLOBAL');
    return { ok: false, erro: 'muitos_pedidos', mensagem: MSG_MUITOS_PEDIDOS };
  }

  var acesso = buscarAcesso_(email);
  if (!acesso) {
    registrarLog_(email, 'PEDIR_CODIGO', 'NAO_AUTORIZADO');
    Utilities.sleep(800); // aproxima o tempo de resposta do caminho autorizado
    return resposta;
  }
  var cota = MailApp.getRemainingDailyQuota();
  if (cota < 3) {
    registrarLog_(email, 'PEDIR_CODIGO', 'SEM_COTA_EMAIL');
    return resposta;
  }

  var codigo = codigoAleatorio_(CONFIG.CODIGO_DIGITOS);
  var registro = { h: hmac_('otp:' + email + ':' + codigo, obterProp_(PROP.SEGREDO)), t: 0 };
  cache.put('otp:' + id, JSON.stringify(registro), CONFIG.CODIGO_VALIDADE_S);
  try {
    enviarEmailCodigo_(acesso, codigo);
  } catch (e) {
    // O visitante recebe a mesma resposta de sempre; o motivo fica no log para diagnóstico.
    registrarLog_(email, 'PEDIR_CODIGO', 'ERRO_ENVIO', String(e && e.message ? e.message : e).substr(0, 200));
    return resposta;
  }
  registrarLog_(email, 'PEDIR_CODIGO', 'ENVIADO', 'cota restante ' + (cota - 1));
  return resposta;
}

/**
 * Monta assunto, texto e HTML do e-mail do código.
 * Pensado para não parecer golpe aos filtros de e-mail corporativos: nome da pessoa em minúsculas
 * (nome todo em maiúsculas é sinal de spam), o motivo do e-mail dito com clareza (data e hora do
 * pedido), "por que recebi isto" no rodapé, nenhum link, nenhuma imagem, nenhum pedido de urgência
 * e o código só no corpo da mensagem (nunca no assunto).
 */
function montarEmailCodigo_(nome, codigo) {
  var meio = Math.floor(codigo.length / 2);
  var formatado = codigo.substr(0, meio) + '-' + codigo.substr(meio);
  var min = Math.round(CONFIG.CODIGO_VALIDADE_S / 60);
  var primeiro = String(nome == null ? '' : nome).trim().split(/\s+/)[0] || '';
  primeiro = primeiro ? primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase() : '';
  var agora = Utilities.formatDate(new Date(), CONFIG.FUSO, 'dd/MM/yyyy HH:mm:ss');
  var data = agora.substr(0, 10), hora = agora.substr(11, 5);
  var sistema = CONFIG.NOME_SISTEMA;
  var saudacao = primeiro ? 'Olá, ' + primeiro + '.' : 'Olá.';
  var duvidas = CONFIG.EMAIL_SUPORTE ? ' Dúvidas? Responda este e-mail.' : '';

  var assunto = sistema + ': confirmação de acesso de ' + data.substr(0, 5) + ' às ' + hora;
  var texto = saudacao + '\n\n' +
    'Você pediu para entrar no ' + sistema + ' em ' + data + ', às ' + hora + ' (horário de Brasília).\n\n' +
    'Seu código de entrada: ' + formatado + '\n\n' +
    'Digite esse código na página do painel, no campo que apareceu depois que você informou o seu e-mail. ' +
    'Ele vale por ' + min + ' minutos e só funciona uma vez.\n\n' +
    'Se você não fez esse pedido, pode ignorar esta mensagem.\n\n' +
    '--\n' +
    'Você recebeu este e-mail porque o seu endereço está na lista de pessoas com acesso ao ' + sistema +
    '. Mensagem automática.' + duvidas;

  var p = 'style="margin:0 0 14px"';
  var html = '<div style="background-color:#f4f6f8;padding:24px;font-family:Arial,Helvetica,sans-serif">' +
    '<div style="max-width:520px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">' +
    '<div style="background-color:#d4202f;padding:16px 24px;color:#ffffff;font-size:18px;font-weight:bold">' + escaparHtml_(sistema) + '</div>' +
    '<div style="padding:24px;color:#1f2937;font-size:15px;line-height:1.55">' +
    '<p ' + p + '>' + escaparHtml_(saudacao) + '</p>' +
    '<p ' + p + '>Você pediu para entrar no <b>' + escaparHtml_(sistema) + '</b> em ' + data + ', às ' + hora + ' (horário de Brasília).</p>' +
    '<p style="margin:0 0 6px">Seu código de entrada:</p>' +
    '<p style="margin:0 0 16px"><span style="display:inline-block;padding:10px 16px;background-color:#f1f5f9;border:1px solid #e2e8f0;border-radius:6px;' +
    'font-size:24px;font-weight:bold;letter-spacing:2px;font-family:Consolas,Menlo,monospace">' + formatado + '</span></p>' +
    '<p ' + p + '>Digite esse código na página do painel, no campo que apareceu depois que você informou o seu e-mail. ' +
    'Ele vale por ' + min + ' minutos e só funciona uma vez.</p>' +
    '<p style="margin:0;color:#475569">Se você não fez esse pedido, pode ignorar esta mensagem.</p>' +
    '</div>' +
    '<div style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 24px;color:#64748b;font-size:12px;line-height:1.5">' +
    'Você recebeu este e-mail porque o seu endereço está na lista de pessoas com acesso ao ' + escaparHtml_(sistema) +
    '. Mensagem automática.' + duvidas + '</div></div></div>';
  return { subject: assunto, body: texto, htmlBody: html };
}

function enviarEmailCodigo_(acesso, codigo) {
  var m = montarEmailCodigo_(acesso.nome, codigo);
  var opcoes = { to: acesso.email, subject: m.subject, body: m.body, htmlBody: m.htmlBody };
  if (CONFIG.NOME_REMETENTE) opcoes.name = CONFIG.NOME_REMETENTE;   // vazio: o Gmail usa o nome da conta
  if (CONFIG.EMAIL_SUPORTE) opcoes.replyTo = CONFIG.EMAIL_SUPORTE;
  MailApp.sendEmail(opcoes);
}

/**
 * TESTE DE ENTREGA — execute manualmente no editor (não faz parte da API; ninguém chama isso pelo site).
 * Escreva abaixo o e-mail de QUEM VAI CONFERIR e rode. Chegam 3 mensagens, com o código de exemplo
 * 0000-0000 (não vale para entrar):
 *   [TESTE A] modelo atual, remetente conforme CONFIG.NOME_REMETENTE
 *   [TESTE B] modelo atual, remetente com o nome do sistema
 *   [TESTE C] texto simples, sem formatação
 * Peça para a pessoa dizer quais chegaram na caixa de entrada, quais foram para spam/quarentena e quais não chegaram.
 */
function testarEntregaEmail() {
  var DESTINO = ''; // <- e-mail de quem vai conferir
  return enviarVariantesTeste_(DESTINO);
}

function enviarVariantesTeste_(destinoBruto) {
  var destino = normalizarEmail_(destinoBruto);
  if (!emailValido_(destino)) throw new Error('Escreva o e-mail de quem vai conferir na linha DESTINO de testarEntregaEmail().');
  var cota = MailApp.getRemainingDailyQuota();
  if (cota < 5) throw new Error('Cota diária de e-mails quase no fim (' + cota + ' restantes).');
  var base = montarEmailCodigo_('Teste de entrega', '00000000');
  var a = { to: destino, subject: '[TESTE A] ' + base.subject, body: base.body, htmlBody: base.htmlBody };
  if (CONFIG.NOME_REMETENTE) a.name = CONFIG.NOME_REMETENTE;
  var b = { to: destino, subject: '[TESTE B] ' + base.subject, body: base.body, htmlBody: base.htmlBody, name: CONFIG.NOME_SISTEMA };
  var c = {
    to: destino,
    subject: '[TESTE C] ' + CONFIG.NOME_SISTEMA + ': mensagem de teste',
    body: 'Olá.\n\nEsta é uma mensagem de teste do ' + CONFIG.NOME_SISTEMA + '. Não é preciso responder.'
  };
  MailApp.sendEmail(a);
  MailApp.sendEmail(b);
  MailApp.sendEmail(c);
  registrarLog_(destino, 'TESTE_ENTREGA', 'ENVIADO', 'variantes A, B e C');
  return { enviados: 3, destino: destino, cotaRestante: cota - 3 };
}

function escaparHtml_(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// ---------- validar código ----------
function validarCodigo_(emailBruto, codigoBruto) {
  var ERRO = { ok: false, erro: 'codigo_invalido', mensagem: 'Código inválido ou expirado. Peça um novo código.' };
  var email = normalizarEmail_(emailBruto);
  var codigo = String(codigoBruto == null ? '' : codigoBruto).replace(/\D/g, '');
  if (!emailValido_(email) || codigo.length !== CONFIG.CODIGO_DIGITOS) return ERRO;

  var segredo = obterProp_(PROP.SEGREDO);
  var id = hmac_('id:' + email, segredo).substr(0, 24);
  var cache = CacheService.getScriptCache();
  if (cache.get('bloq:' + id)) { registrarLog_(email, 'ENTRAR', 'BLOQUEADO'); return ERRO; }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var bruto = cache.get('otp:' + id);
    if (!bruto) { registrarLog_(email, 'ENTRAR', 'SEM_CODIGO_ATIVO'); return ERRO; }
    var reg = JSON.parse(bruto);
    reg.t = (reg.t || 0) + 1;
    var confere = iguaisSeguro_(reg.h, hmac_('otp:' + email + ':' + codigo, segredo));
    if (!confere) {
      if (reg.t >= CONFIG.CODIGO_MAX_TENTATIVAS) {
        cache.remove('otp:' + id);
        if (incrementar_('falhas:' + id, 3600) >= CONFIG.FALHAS_MAX_ANTES_BLOQUEIO) {
          cache.put('bloq:' + id, '1', CONFIG.BLOQUEIO_S);
          registrarLog_(email, 'ENTRAR', 'BLOQUEADO_POR_FALHAS');
        } else {
          registrarLog_(email, 'ENTRAR', 'CODIGO_ESGOTADO');
        }
      } else {
        cache.put('otp:' + id, JSON.stringify(reg), CONFIG.CODIGO_VALIDADE_S);
        registrarLog_(email, 'ENTRAR', 'CODIGO_ERRADO');
      }
      return ERRO;
    }
    cache.remove('otp:' + id); // uso único
  } finally {
    lock.releaseLock();
  }

  var acesso = buscarAcesso_(email);
  if (!acesso) { registrarLog_(email, 'ENTRAR', 'NAO_AUTORIZADO'); return ERRO; }
  var sessao = emitirToken_(email);
  registrarLog_(email, 'ENTRAR', 'OK');
  var resposta = {
    ok: true,
    token: sessao.token,
    expiraEm: sessao.expiraEm,
    usuario: resumoUsuario_(acesso)
  };
  // Já leva o painel da semana padrão (com o cache aquecido na tela de login, sai quase na hora) para o site
  // não precisar de uma segunda chamada. Mesmo recorte por perfil de qualquer pedido de dados. Se falhar,
  // o site busca sozinho logo em seguida.
  try {
    var painel = obterSemanal_(null, false, acesso);
    if (painel && painel.ok) { resposta.semanal = painel; registrarVisita_(acesso, 'semanal'); }
  } catch (e) {
    console.error('Painel junto do login indisponível: ' + (e && e.message ? e.message : e));
  }
  return resposta;
}

/** Painéis que este usuário pode abrir. O servidor confere de novo a cada pedido de dados. */
function paineisDoAcesso_(acesso) {
  var p = ['semanal'];
  if (CONFIG.LONGO_PRAZO_ATIVO && acesso.perfil === 'DIRETORIA') p.push('diretoria');
  return p;
}

function resumoUsuario_(acesso) {
  return { nome: acesso.nome, email: acesso.email, perfil: acesso.perfil, equipes: acesso.equipes, paineis: paineisDoAcesso_(acesso) };
}

// ---------- sessão (token assinado, sem estado) ----------
function emitirToken_(email) {
  var exp = Date.now() + CONFIG.SESSAO_HORAS * 3600 * 1000;
  var corpo = b64urlTexto_(JSON.stringify({ e: email, x: exp, j: Utilities.getUuid() }));
  var assinatura = hmac_('tk:' + corpo, obterProp_(PROP.SEGREDO));
  return { token: corpo + '.' + assinatura, expiraEm: exp };
}

/** Devolve o acesso atual do dono do token, ou null se inválido/expirado/removido da lista. */
function verificarToken_(token) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 600) return null;
  var partes = token.split('.');
  if (partes.length !== 2) return null;
  var esperado = hmac_('tk:' + partes[0], obterProp_(PROP.SEGREDO));
  if (!iguaisSeguro_(partes[1], esperado)) return null;
  var dados;
  try { dados = JSON.parse(b64urlLer_(partes[0])); } catch (e) { return null; }
  if (!dados || typeof dados.e !== 'string' || typeof dados.x !== 'number') return null;
  if (Date.now() > dados.x) return null;
  return buscarAcesso_(normalizarEmail_(dados.e));
}

// ---------- log de acessos ----------
/** Registra na aba LOG_ACESSOS da planilha de acessos. Nunca interrompe o fluxo se falhar. */
function registrarLog_(email, acao, resultado, detalhe) {
  try {
    var ss = SpreadsheetApp.openById(obterProp_(PROP.ACESSOS_ID));
    var sh = ss.getSheetByName(CONFIG.ABA_LOG);
    if (!sh) {
      sh = ss.insertSheet(CONFIG.ABA_LOG);
      sh.appendRow(['Data/hora', 'E-mail', 'Ação', 'Resultado', 'Detalhe']);
      sh.setFrozenRows(1);
    }
    sh.appendRow([
      Utilities.formatDate(new Date(), CONFIG.FUSO, 'dd/MM/yyyy HH:mm:ss'),
      email, acao, resultado, detalhe || ''
    ]);
  } catch (e) {
    console.error('Falha ao gravar log: ' + e);
  }
}

/** Registra o acesso a um painel no máximo 1 vez a cada 30 min por pessoa/painel. */
function registrarVisita_(acesso, painel) {
  var chave = 'visita:' + hmac_(acesso.email + ':' + painel, obterProp_(PROP.SEGREDO)).substr(0, 20);
  var cache = CacheService.getScriptCache();
  if (cache.get(chave)) return;
  cache.put(chave, '1', 1800);
  registrarLog_(acesso.email, 'PAINEL', 'OK', painel);
}
