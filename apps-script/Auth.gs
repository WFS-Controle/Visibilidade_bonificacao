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

// ---------- lista de acessos ----------
/**
 * Planilha de acessos, aba ACESSOS. Colunas (pelo nome do cabeçalho):
 *   Nome | E-mail | Perfil (DIRETORIA ou GESTOR) | Gestor (nome(s) como na planilha de bonificação) | Ativo (SIM/NÃO)
 */
function listarAcessos_() {
  var cache = CacheService.getScriptCache();
  var emCache = cache.get('acessos:v1');
  if (emCache) return JSON.parse(emCache);

  var ss = SpreadsheetApp.openById(obterProp_(PROP.ACESSOS_ID));
  var sh = ss.getSheetByName(CONFIG.ABA_ACESSOS);
  if (!sh) throw new Error('Aba "' + CONFIG.ABA_ACESSOS + '" não encontrada na planilha de acessos.');
  var vals = sh.getDataRange().getDisplayValues();
  var lista = [];
  if (vals.length > 1) {
    var cab = vals[0].map(chaveTexto_);
    var iNome = cab.indexOf('NOME'), iMail = indiceCab_(cab, ['E-MAIL', 'EMAIL']),
        iPerfil = cab.indexOf('PERFIL'), iGestor = cab.indexOf('GESTOR'), iAtivo = cab.indexOf('ATIVO');
    if (iMail < 0 || iPerfil < 0) throw new Error('A aba de acessos precisa das colunas E-mail e Perfil.');
    for (var r = 1; r < vals.length; r++) {
      var email = normalizarEmail_(vals[r][iMail]);
      if (!emailValido_(email)) continue;
      var perfil = chaveTexto_(vals[r][iPerfil]);
      if (perfil !== 'DIRETORIA' && perfil !== 'GESTOR') continue;
      var ativo = iAtivo < 0 ? 'SIM' : chaveTexto_(vals[r][iAtivo]);
      if (ativo === 'NAO' || ativo === 'N' || ativo === 'FALSE' || ativo === '0') continue;
      var rotulos = iGestor < 0 ? [] : String(vals[r][iGestor]).split(/[;|,]/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (perfil === 'GESTOR' && !rotulos.length) continue; // gestor sem equipe definida não entra
      lista.push({
        nome: iNome < 0 ? email : String(vals[r][iNome]).trim() || email,
        email: email,
        perfil: perfil,
        gestores: rotulos.map(chaveTexto_),
        equipes: rotulos
      });
    }
  }
  cache.put('acessos:v1', JSON.stringify(lista), CONFIG.CACHE_ACESSOS_S);
  return lista;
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
    registrarLog_(email, 'PEDIR_CODIGO', 'LIMITE_EMAIL'); return resposta;
  }
  if (!contarEIncrementar_('ped:global', CONFIG.PEDIDOS_MAX_GLOBAL_POR_HORA, 3600)) {
    registrarLog_(email, 'PEDIR_CODIGO', 'LIMITE_GLOBAL'); return resposta;
  }

  var acesso = buscarAcesso_(email);
  if (!acesso) {
    registrarLog_(email, 'PEDIR_CODIGO', 'NAO_AUTORIZADO');
    Utilities.sleep(800); // aproxima o tempo de resposta do caminho autorizado
    return resposta;
  }
  if (MailApp.getRemainingDailyQuota() < 3) {
    registrarLog_(email, 'PEDIR_CODIGO', 'SEM_COTA_EMAIL');
    return resposta;
  }

  var codigo = codigoAleatorio_(CONFIG.CODIGO_DIGITOS);
  var registro = { h: hmac_('otp:' + email + ':' + codigo, obterProp_(PROP.SEGREDO)), t: 0 };
  cache.put('otp:' + id, JSON.stringify(registro), CONFIG.CODIGO_VALIDADE_S);
  enviarEmailCodigo_(acesso, codigo);
  registrarLog_(email, 'PEDIR_CODIGO', 'ENVIADO');
  return resposta;
}

function enviarEmailCodigo_(acesso, codigo) {
  var meio = Math.floor(codigo.length / 2);
  var formatado = codigo.substr(0, meio) + '-' + codigo.substr(meio);
  var min = Math.round(CONFIG.CODIGO_VALIDADE_S / 60);
  var primeiroNome = String(acesso.nome).split(' ')[0];
  var texto = 'Olá, ' + primeiroNome + '!\n\n' +
    'Seu código de acesso ao ' + CONFIG.NOME_SISTEMA + ' é:\n\n    ' + formatado + '\n\n' +
    'Ele vale por ' + min + ' minutos e só pode ser usado uma vez.\n' +
    'Se você não pediu este código, ignore esta mensagem e não o repasse a ninguém.';
  var html = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;color:#0f172a">' +
    '<p>Olá, ' + escaparHtml_(primeiroNome) + '!</p>' +
    '<p>Seu código de acesso ao <b>' + CONFIG.NOME_SISTEMA + '</b> é:</p>' +
    '<p style="font-size:30px;letter-spacing:4px;font-weight:700;background:#f1f5f9;border-radius:10px;padding:14px 18px;display:inline-block;margin:6px 0">' +
    formatado + '</p>' +
    '<p>Ele vale por ' + min + ' minutos e só pode ser usado uma vez.</p>' +
    '<p style="color:#64748b;font-size:13px">Se você não pediu este código, ignore esta mensagem e não o repasse a ninguém.</p></div>';
  MailApp.sendEmail({
    to: acesso.email,
    subject: 'Seu código de acesso: ' + formatado,
    body: texto,
    htmlBody: html,
    name: CONFIG.NOME_SISTEMA
  });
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
  return {
    ok: true,
    token: sessao.token,
    expiraEm: sessao.expiraEm,
    usuario: resumoUsuario_(acesso)
  };
}

function resumoUsuario_(acesso) {
  return { nome: acesso.nome, email: acesso.email, perfil: acesso.perfil, equipes: acesso.equipes };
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
