/* Comunicação com a API (Apps Script) e guarda da sessão.
 *
 * Envia POST com Content-Type text/plain (requisição "simples": o navegador não faz
 * pré-verificação CORS, que o Apps Script não responde). O token fica em sessionStorage
 * (some ao fechar a aba) ou, se a pessoa marcar "manter conectado", em localStorage.
 */
const CHAVE = 'painel.sessao';
const CFG = window.PAINEL_CONFIG || {};
const TEMPO_LIMITE_MS = 60000;

export const modoDemo = () => !!CFG.DEMO_PERMITIDO && new URLSearchParams(location.search).has('demo');

/* ---------- sessão ---------- */
export function lerSessao() {
  for (const arm of [sessionStorage, localStorage]) {
    try {
      const bruto = arm.getItem(CHAVE);
      if (!bruto) continue;
      const s = JSON.parse(bruto);
      if (s && s.token && s.expiraEm > Date.now()) return s;
      arm.removeItem(CHAVE);
    } catch (e) { /* armazenamento indisponível ou conteúdo inválido */ }
  }
  return null;
}

export function salvarSessao(sessao, manter) {
  limparSessao();
  try { (manter ? localStorage : sessionStorage).setItem(CHAVE, JSON.stringify(sessao)); } catch (e) { /* segue só em memória */ }
  memoria = sessao;
}

export function limparSessao() {
  memoria = null;
  for (const arm of [sessionStorage, localStorage]) { try { arm.removeItem(CHAVE); } catch (e) { /* ignora */ } }
}

let memoria = null;
const sessaoAtual = () => memoria || lerSessao();

/* ---------- chamadas ---------- */
async function chamar(corpo) {
  if (modoDemo()) {
    const { chamarDemo } = await import('./demo.js');
    return chamarDemo(corpo);
  }
  if (!CFG.API_URL) return { ok: false, erro: 'sem_api', mensagem: 'O endereço da API ainda não foi configurado (config.js).' };

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TEMPO_LIMITE_MS);
  try {
    const r = await fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(corpo),
      redirect: 'follow',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctl.signal
    });
    const dados = await r.json();
    if (dados && dados.erro === 'sessao_invalida') {
      limparSessao();
      window.dispatchEvent(new CustomEvent('painel:sessao-expirada'));
    }
    return dados;
  } catch (e) {
    return { ok: false, erro: 'rede', mensagem: e && e.name === 'AbortError'
      ? 'A resposta demorou demais. Tente atualizar.'
      : 'Não foi possível conectar. Verifique sua internet e tente de novo.' };
  } finally {
    clearTimeout(timer);
  }
}

function comToken(acao, extra) {
  const s = sessaoAtual();
  if (!s) { window.dispatchEvent(new CustomEvent('painel:sessao-expirada')); return Promise.resolve({ ok: false, erro: 'sessao_invalida' }); }
  return chamar(Object.assign({ acao, token: s.token }, extra));
}

export const API = {
  pedirCodigo: (email) => chamar({ acao: 'pedirCodigo', email }),
  entrar: (email, codigo) => chamar({ acao: 'entrar', email, codigo }),
  /* Pré-carga na tela de login: só esquenta o servidor; a resposta (sem dados) é ignorada de propósito. */
  aquecer: () => chamar({ acao: 'aquecer' }),
  perfil: () => comToken('perfil'),
  semanal: (semana, forcar) => comToken('semanal', { semana: semana || undefined, forcar: !!forcar }),
  /* Card de horas extras não autorizadas (lê a aba TOTAL HE, mais lenta): buscado à parte para o painel não esperar. */
  naoAutorizadas: (semana, forcar) => comToken('naoAutorizadas', { semana: semana || undefined, forcar: !!forcar }),
  diretoria: (forcar) => comToken('diretoria', { forcar: !!forcar })
};
