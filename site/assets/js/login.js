/* Tela de login: e-mail -> código de 8 dígitos recebido por e-mail. */
import { h, icone, limpar } from './dom.js';
import { API, salvarSessao } from './api.js';
import { marcaLogin } from './marca.js';

const DIGITOS = 8;
const REENVIO_S = 60;
// Enquanto a pessoa está na tela de login, o site pede ao servidor para deixar os dados do painel prontos
// (cache). Nenhum dado vem de volta antes do login. Repete a cada ~100 s (o cache dura 2 min) por até 10 min.
const REAQUECER_MS = 100000;
const REAQUECER_MAX = 6;

const mascarar = (email) => {
  const [u, d] = email.split('@');
  return (u.length <= 2 ? u[0] : u.slice(0, 2)) + '***@' + d;
};

export function telaLogin({ aoEntrar, aviso }) {
  let etapa = 'email', email = '', timer = null, restante = 0;
  const cartao = h('div', { class: 'login-card' });
  const tela = h('main', { class: 'login-tela' }, cartao);

  const msg = h('div', { role: 'alert', 'aria-live': 'assertive' });
  const mostrarMsg = (texto, tipo = 'erro') => {
    limpar(msg);
    if (texto) msg.append(h('div', { class: 'msg msg--' + tipo }, icone(tipo === 'erro' ? 'alerta' : 'info'), h('span', {}, texto)));
  };

  function parar() { if (timer) { clearInterval(timer); timer = null; } }

  let timerAquecer = null, aquecidas = 0;
  const aquecer = () => { API.aquecer(); };
  function iniciarAquecimento() {
    aquecer();
    timerAquecer = setInterval(() => {
      if (++aquecidas >= REAQUECER_MAX) { clearInterval(timerAquecer); timerAquecer = null; }
      aquecer();
    }, REAQUECER_MS);
  }
  function pararAquecimento() { if (timerAquecer) { clearInterval(timerAquecer); timerAquecer = null; } }
  function pararAoSair() { parar(); pararAquecimento(); }

  function desenhar() {
    limpar(cartao);
    cartao.append(marcaLogin());
    if (etapa === 'email') cartao.append(formEmail()); else cartao.append(formCodigo());
    cartao.append(h('div', { class: 'login-nota' }, icone('lock'),
      h('span', {}, 'Acesso restrito. Os dados são pessoais (LGPD): não compartilhe seu código nem deixe a sessão aberta em computador de uso comum.')));
    const alvo = cartao.querySelector('input:not([type=checkbox])');
    if (alvo) alvo.focus();
  }

  function formEmail() {
    const entrada = h('input', { id: 'email', class: 'input', type: 'email', name: 'email', autocomplete: 'email', inputmode: 'email',
      placeholder: 'voce@exemplo.com', required: true, maxlength: 254, value: email });
    const botao = h('button', { class: 'btn btn--primary btn--block', type: 'submit' }, 'Enviar código');
    const form = h('form', { class: 'login-form', novalidate: true },
      h('div', {}, h('h1', {}, 'Acesse o painel'),
        h('p', { class: 'lead' }, 'Informe o e-mail autorizado. Enviaremos um código de ' + DIGITOS + ' dígitos para você entrar.')),
      h('div', { class: 'campo' }, h('label', { for: 'email' }, 'E-mail'), entrada),
      msg, botao);
    if (aviso) mostrarMsg(aviso, 'info');
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const valor = entrada.value.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(valor)) { mostrarMsg('Informe um e-mail válido.'); entrada.focus(); return; }
      botao.disabled = true; botao.textContent = 'Enviando…'; mostrarMsg('');
      const r = await API.pedirCodigo(valor);
      botao.disabled = false; botao.textContent = 'Enviar código';
      if (!r.ok) { mostrarMsg(r.mensagem || 'Não foi possível enviar o código.'); return; }
      email = valor; etapa = 'codigo'; iniciarContagem(); desenhar(); aquecer();
      mostrarMsg(r.mensagem, 'info');
    });
    return form;
  }

  function formCodigo() {
    const entrada = h('input', { id: 'codigo', class: 'input codigo-input', name: 'codigo', type: 'text', inputmode: 'numeric',
      autocomplete: 'one-time-code', placeholder: '0000-0000', maxlength: DIGITOS + 1, required: true, 'aria-label': 'Código de acesso' });
    const manter = h('input', { type: 'checkbox', id: 'manter' });
    const botao = h('button', { class: 'btn btn--primary btn--block', type: 'submit' }, 'Entrar');
    const reenviar = h('button', { class: 'link', type: 'button' });
    const atualizarReenvio = () => {
      reenviar.disabled = restante > 0;
      reenviar.textContent = restante > 0 ? `Reenviar código (${restante}s)` : 'Reenviar código';
    };
    atualizarReenvio();
    contagemUI = atualizarReenvio;

    async function enviar() {
      const dig = entrada.value.replace(/\D/g, '');
      if (dig.length !== DIGITOS) { mostrarMsg('Digite os ' + DIGITOS + ' dígitos do código.'); return; }
      botao.disabled = true; botao.textContent = 'Verificando…'; mostrarMsg('');
      aquecer();   // garante o cache pronto enquanto o servidor confere o código
      const r = await API.entrar(email, dig);
      if (r.ok) {
        salvarSessao({ token: r.token, expiraEm: r.expiraEm, usuario: r.usuario }, manter.checked);
        pararAoSair(); aoEntrar(r.usuario, r.semanal); return;   // r.semanal: painel já pronto (não é guardado no navegador)
      }
      botao.disabled = false; botao.textContent = 'Entrar';
      mostrarMsg(r.mensagem || 'Código inválido ou expirado.');
      entrada.value = ''; entrada.focus();
    }

    entrada.addEventListener('input', () => {
      const d = entrada.value.replace(/\D/g, '').slice(0, DIGITOS);
      entrada.value = d.length > 4 ? d.slice(0, 4) + '-' + d.slice(4) : d;
      if (d.length === DIGITOS) enviar();
    });
    reenviar.addEventListener('click', async () => {
      reenviar.disabled = true; mostrarMsg('');
      const r = await API.pedirCodigo(email);
      if (r.ok) { iniciarContagem(); aquecer(); mostrarMsg('Se este e-mail estiver autorizado, enviamos um novo código. Confira também o spam.', 'info'); }
      else mostrarMsg(r.mensagem || 'Não foi possível reenviar.');
      atualizarReenvio();
    });
    const trocar = h('button', { class: 'link', type: 'button', onclick: () => { parar(); etapa = 'email'; mostrarMsg(''); desenhar(); } }, 'Trocar e-mail');
    const form = h('form', { class: 'login-form', novalidate: true },
      h('div', {}, h('h1', {}, 'Digite o código'),
        h('p', { class: 'lead' }, h('span', {}, 'Enviamos um código de ' + DIGITOS + ' dígitos para '), h('b', {}, mascarar(email)),
          h('span', {}, '. Ele vale por 10 minutos. Se não chegou, olhe a caixa de spam.'))),
      h('div', { class: 'campo' }, h('label', { for: 'codigo' }, 'Código de acesso'), entrada),
      h('label', { class: 'marcar' }, manter, h('span', {}, 'Manter conectado neste dispositivo (até 12 h)')),
      msg, botao,
      h('div', { class: 'login-rodape' }, trocar, reenviar));
    form.addEventListener('submit', (ev) => { ev.preventDefault(); enviar(); });
    return form;
  }

  let contagemUI = null;
  function iniciarContagem() {
    parar(); restante = REENVIO_S;
    timer = setInterval(() => {
      restante = Math.max(0, restante - 1);
      if (contagemUI) contagemUI();
      if (!restante) parar();
    }, 1000);
  }

  desenhar();
  iniciarAquecimento();
  tela.addEventListener('painel:descartar', pararAoSair);
  tela.parar = pararAoSair;
  return tela;
}
