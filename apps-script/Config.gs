/**
 * PAINEL DE BONIFICAÇÃO — API (Google Apps Script)
 * ------------------------------------------------------------------
 * Projeto INDEPENDENTE do projeto "Bonificação - Painéis de Resumo".
 * Este script só LÊ a planilha de bonificação (nunca grava nela) e serve
 * os dados em JSON para o site hospedado no GitHub Pages, depois de o
 * usuário se identificar por um código enviado ao e-mail dele.
 *
 * Arquivos:
 *   Config.gs  configuração e instalação (este arquivo)
 *   Util.gs    funções auxiliares (tempo, texto, hash, cache)
 *   Auth.gs    lista de acessos, código por e-mail, sessão, log
 *   Dados.gs   leitura da planilha e cálculo dos painéis
 *   Api.gs     doGet / doPost (única porta de entrada)
 */

/**
 * Preencha UMA vez e execute instalar().
 * Só o ID da planilha de bonificação é obrigatório. A planilha de ACESSOS (lista de quem pode
 * entrar) é criada automaticamente pelo instalar(), já com os nomes dos gestores; depois é só
 * digitar os e-mails. Se você já tiver uma planilha de acessos, cole o ID dela no segundo campo.
 */
var INSTALACAO = {
  // ID da planilha "BONIFICAÇÃO ..." (o trecho entre /d/ e /edit na URL)
  PLANILHA_BONIFICACAO_ID: 'COLE_AQUI_O_ID_DA_PLANILHA_DE_BONIFICACAO',
  // Opcional: deixe como está para o instalar() criar a planilha de acessos.
  PLANILHA_ACESSOS_ID: ''
};

var CONFIG = {
  VERSAO: '1.3.2',
  NOME_SISTEMA: 'Painel de Bonificação',

  // ---- E-mail do código de acesso ----
  // Nome que aparece em "De". VAZIO = usa o nome da própria conta Gmail que roda a API (é o que os
  // e-mails que já chegam bem na empresa fazem; nome de "sistema" vindo de Gmail pesa contra a entrega).
  // Se preencher, vira o nome exibido, por exemplo 'Fulano (Painel de Bonificação)'.
  NOME_REMETENTE: '',
  // Opcional: e-mail de uma pessoa ou caixa DA EMPRESA para dúvidas. Se preenchido, as respostas vão
  // para ele e o rodapé da mensagem convida a responder o e-mail. Vazio = sem resposta.
  EMAIL_SUPORTE: '',
  FUSO: 'America/Sao_Paulo',

  // ---- Painéis disponíveis ----
  // Longo prazo (Diretoria): DESLIGADO por enquanto. Para ligar, troque para true e faça uma
  // nova versão da implantação. Com false, nem a Diretoria recebe esse painel.
  LONGO_PRAZO_ATIVO: false,

  // ---- Abas da planilha de bonificação ----
  // Semanais: "BONIFICAÇÃO SEMANAL 21/12 A 27/12" (a comparação ignora acentos e maiúsculas)
  PREFIXO_ABA_SEMANAL: 'BONIFICACAO SEMANAL',
  // Longo prazo (painel da Diretoria): usa a aba que começa com este texto.
  // Para fixar uma aba específica, defina a propriedade do script ABA_LONGO_PRAZO.
  PREFIXO_ABA_LONGO_PRAZO: 'NOVA BONIFICACAO',
  // Qual coluna "SETOR" usar no painel da Diretoria: 1 = primeira (coluna D), 2 = segunda (coluna K)
  OCORRENCIA_COLUNA_SETOR: 1,
  // Dias com hora extra na semana para contar como "Sim"
  LIMITE_DIAS_FREQUENCIA: 5,
  // Aba bruta (uma linha por lançamento) de onde saem as horas extras NÃO AUTORIZADAS (coluna Motivo).
  // O painel só LÊ esta aba.
  ABA_TOTAL_HE: 'TOTAL HE',

  // ---- Planilha de acessos ----
  ABA_ACESSOS: 'ACESSOS',
  ABA_LOG: 'LOG_ACESSOS',

  // ---- Login por código ----
  CODIGO_DIGITOS: 8,
  CODIGO_VALIDADE_S: 600,          // 10 minutos
  CODIGO_MAX_TENTATIVAS: 5,        // erros por código antes de invalidá-lo
  PEDIDOS_MAX_POR_HORA: 5,         // pedidos de código por e-mail por hora (a janela recomeça a cada pedido aceito)
  PEDIDOS_MAX_GLOBAL_POR_HORA: 60, // proteção da cota diária de e-mails
  FALHAS_MAX_ANTES_BLOQUEIO: 3,    // códigos esgotados na hora => bloqueia o e-mail
  BLOQUEIO_S: 3600,                // 1 hora
  SESSAO_HORAS: 12,

  // ---- Cache ----
  CACHE_DADOS_S: 120,              // segundos que uma leitura da planilha é reaproveitada
  AQUECER_INTERVALO_S: 45,         // pré-carga na tela de login: no máximo 1 a cada 45 s para todo mundo
  AQUECER_RENOVAR_S: 60,           // a pré-carga relê a planilha se o cache já tem mais que isso
  CACHE_ACESSOS_S: 60              // segundos que a lista de acessos é reaproveitada
};

var PROP = {
  BONIFICACAO_ID: 'PLANILHA_BONIFICACAO_ID',
  ACESSOS_ID: 'PLANILHA_ACESSOS_ID',
  SEGREDO: 'SEGREDO_SESSAO',
  ABA_LONGO_PRAZO: 'ABA_LONGO_PRAZO'
};

function obterProp_(chave, opcional) {
  var v = PropertiesService.getScriptProperties().getProperty(chave);
  if (!v && !opcional) throw new Error('Configuração ausente: ' + chave + '. Execute instalar().');
  return v || '';
}

function idPreenchido_(v) {
  return !!v && String(v).indexOf('COLE_AQUI') !== 0;
}

/**
 * Execute UMA vez no editor (menu Executar > instalar). Pode repetir sem risco.
 * - grava o ID da planilha de bonificação nas Propriedades do script
 * - cria o segredo que assina as sessões (se ainda não existir)
 * - cria a planilha de ACESSOS (se ainda não existir) e coloca nela os gestores encontrados
 *   nas últimas semanas, sem e-mail: depois é só preencher a coluna E-mail
 * - mostra no log o endereço da planilha de acessos e um resumo
 * Nunca grava nada na planilha de bonificação.
 */
function instalar() {
  var props = PropertiesService.getScriptProperties();
  var b = INSTALACAO.PLANILHA_BONIFICACAO_ID;
  if (!idPreenchido_(b)) throw new Error('Preencha INSTALACAO.PLANILHA_BONIFICACAO_ID em Config.gs');
  var ssB = SpreadsheetApp.openById(b); // abre antes de criar qualquer coisa: se o ID estiver errado, para aqui
  props.setProperty(PROP.BONIFICACAO_ID, b);

  if (!props.getProperty(PROP.SEGREDO)) {
    props.setProperty(PROP.SEGREDO, Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''));
  }

  var ssA, criada = false;
  if (idPreenchido_(INSTALACAO.PLANILHA_ACESSOS_ID)) {
    ssA = SpreadsheetApp.openById(INSTALACAO.PLANILHA_ACESSOS_ID);
  } else if (props.getProperty(PROP.ACESSOS_ID)) {
    ssA = SpreadsheetApp.openById(props.getProperty(PROP.ACESSOS_ID));
  } else {
    ssA = SpreadsheetApp.create(CONFIG.NOME_SISTEMA + ' - ACESSOS');
    criada = true;
  }
  props.setProperty(PROP.ACESSOS_ID, ssA.getId());
  var prep = prepararAcessos_(ssA, ssB, criada);

  var resumo = {
    bonificacao: ssB.getName(),
    semanas: listarSemanas_(ssB).semanas.length,
    planilhaAcessos: ssA.getName(),
    enderecoAcessos: ssA.getUrl(),
    planilhaAcessosCriada: criada,
    gestoresAdicionados: prep.adicionados,
    emailsRestantesHoje: MailApp.getRemainingDailyQuota()
  };
  console.log(JSON.stringify(resumo));
  return resumo;
}

/** Derruba TODAS as sessões abertas (troca o segredo). Use se suspeitar de vazamento. */
function revogarSessoes() {
  PropertiesService.getScriptProperties().setProperty(
    PROP.SEGREDO, Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''));
  console.log('Todas as sessões foram revogadas.');
}
