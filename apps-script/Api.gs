/**
 * Porta de entrada da API (Web App).
 *
 * Implantação: Executar como "Eu" | Quem tem acesso: "Qualquer pessoa".
 * "Qualquer pessoa" só significa que o endereço responde sem login Google; NENHUM dado sai
 * sem um token de sessão válido, obtido com o código enviado ao e-mail autorizado.
 *
 * Requisições: POST com corpo JSON enviado como text/plain (evita pré-verificação CORS).
 *   { acao: 'pedirCodigo', email }
 *   { acao: 'entrar', email, codigo }               -> { token, expiraEm, usuario, semanal } (semanal = painel da semana padrão, já pronto)
 *   { acao: 'aquecer' }                             -> { ok } (pré-carga do cache na tela de login; NÃO devolve dado nenhum)
 *   { acao: 'perfil',    token }
 *   { acao: 'semanal',   token, semana?, forcar? }
 *   { acao: 'naoAutorizadas', token, semana?, forcar? } -> { semana, naoAutorizadas } (card de horas não autorizadas; lê a aba TOTAL HE)
 *   { acao: 'diretoria', token, forcar? }           -> só perfil DIRETORIA e só se CONFIG.LONGO_PRAZO_ATIVO
 */

var TAMANHO_MAX_REQUISICAO = 4096;

function doGet() {
  // Verificação de saúde: não expõe nenhum dado.
  return json_({ ok: true, servico: 'painel-bonificacao-api', versao: CONFIG.VERSAO });
}

function doPost(e) {
  try {
    var req = lerRequisicao_(e);
    if (!req) return json_({ ok: false, erro: 'requisicao_invalida' });

    switch (req.acao) {
      case 'pedirCodigo':
        return json_(pedirCodigo_(req.email));
      case 'entrar':
        return json_(validarCodigo_(req.email, req.codigo));
      case 'aquecer':
        return json_(aquecer_());
      case 'perfil':
      case 'semanal':
      case 'naoAutorizadas':
      case 'diretoria':
        return json_(rotaAutenticada_(req));
      default:
        return json_({ ok: false, erro: 'acao_invalida' });
    }
  } catch (err) {
    console.error('Erro na API: ' + (err && err.stack ? err.stack : err));
    return json_({ ok: false, erro: 'erro_interno', mensagem: 'Não foi possível concluir agora. Tente novamente em instantes.' });
  }
}

/**
 * Pré-carga aberta (sem login): só aquece o cache da planilha e responde { ok: true }. Não devolve dados e, para
 * ninguém conseguir usar isto para forçar leituras em série, só trabalha 1 vez a cada AQUECER_INTERVALO_S segundos
 * (para todos os usuários juntos); as demais chamadas nesse intervalo respondem na hora.
 */
function aquecer_() {
  var cache = CacheService.getScriptCache();
  if (!cache.get('aquecer:recente')) {
    cache.put('aquecer:recente', '1', CONFIG.AQUECER_INTERVALO_S);
    try { aquecerDados_(); } catch (e) { console.error('Pré-carga: ' + (e && e.message ? e.message : e)); }
  }
  return { ok: true };
}

function rotaAutenticada_(req) {
  var acesso = verificarToken_(req.token);
  if (!acesso) return { ok: false, erro: 'sessao_invalida', mensagem: 'Sua sessão expirou. Entre novamente.' };

  if (req.acao === 'perfil') return { ok: true, usuario: resumoUsuario_(acesso) };

  var forcar = req.forcar === true;
  if (req.acao === 'semanal') {
    var semana = typeof req.semana === 'string' && /^\d{4}-\d{4}$/.test(req.semana) ? req.semana : null;
    registrarVisita_(acesso, 'semanal');
    return obterSemanal_(semana, forcar, acesso);
  }
  if (req.acao === 'naoAutorizadas') {
    var sem = typeof req.semana === 'string' && /^\d{4}-\d{4}$/.test(req.semana) ? req.semana : null;
    return obterNaoAutorizadas_(sem, forcar, acesso);   // sem registrar visita de novo: o pedido "semanal" já registrou
  }
  if (req.acao === 'diretoria') {
    if (!CONFIG.LONGO_PRAZO_ATIVO) {
      return { ok: false, erro: 'painel_indisponivel', mensagem: 'Este painel não está habilitado no momento.' };
    }
    if (acesso.perfil !== 'DIRETORIA') {
      registrarLog_(acesso.email, 'PAINEL', 'SEM_PERMISSAO', 'diretoria');
      return { ok: false, erro: 'sem_permissao', mensagem: 'Este painel é restrito à Diretoria.' };
    }
    registrarVisita_(acesso, 'diretoria');
    return obterDiretoria_(forcar);
  }
  return { ok: false, erro: 'acao_invalida' };
}

function lerRequisicao_(e) {
  var corpo = e && e.postData && e.postData.contents;
  if (typeof corpo !== 'string' || !corpo.length || corpo.length > TAMANHO_MAX_REQUISICAO) return null;
  var req;
  try { req = JSON.parse(corpo); } catch (err) { return null; }
  if (!req || typeof req !== 'object' || Array.isArray(req) || typeof req.acao !== 'string') return null;
  return req;
}

function json_(obj) {
  obj.v = CONFIG.VERSAO;
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
