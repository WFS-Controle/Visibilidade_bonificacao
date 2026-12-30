/* Ponto de entrada: decide entre login e painéis, e cuida de tema, abas e sessão. */
import { h, icone, limpar, iniciais } from './dom.js';
import { API, lerSessao, limparSessao, modoDemo } from './api.js';
import { telaLogin } from './login.js';
import { marcaBarra, logoCheia } from './marca.js';
import { painelSemanal } from './semanal.js';
import { painelDiretoria } from './diretoria.js';

const raiz = document.getElementById('raiz');
let telaAtual = null;

function temaAtual() {
  return document.documentElement.dataset.tema === 'escuro' ? 'escuro' : 'claro';
}
function alternarTema() {
  const novo = temaAtual() === 'escuro' ? 'claro' : 'escuro';
  document.documentElement.dataset.tema = novo;
  try { localStorage.setItem('painel.tema', novo); } catch (e) { /* sem armazenamento */ }
  desenharBotaoTema();
}
let botaoTema = null;
function desenharBotaoTema() {
  if (!botaoTema) return;
  limpar(botaoTema).append(icone(temaAtual() === 'escuro' ? 'sun' : 'moon'));
  botaoTema.setAttribute('aria-label', temaAtual() === 'escuro' ? 'Usar tema claro' : 'Usar tema escuro');
}

function mostrarLogin(aviso) {
  if (telaAtual && telaAtual.parar) telaAtual.parar();
  limpar(raiz);
  telaAtual = telaLogin({ aoEntrar: (usuario, semanal) => mostrarApp(usuario, semanal), aviso });
  raiz.append(telaAtual);
}

/* semanalPronto: painel da semana padrão que a API já entregou junto com o login (usado uma única vez). */
function mostrarApp(usuario, semanalPronto) {
  if (telaAtual && telaAtual.parar) telaAtual.parar();
  limpar(raiz);
  let pronto = semanalPronto || null;
  const pegarPronto = () => { const x = pronto; pronto = null; return x; };
  const diretoria = usuario.perfil === 'DIRETORIA';
  // Quais painéis existem vem do servidor (usuario.paineis); o servidor confere de novo a cada pedido.
  const paineis = Array.isArray(usuario.paineis) ? usuario.paineis : ['semanal'];
  const abas = [['semanal', 'Bonificação semanal']];
  if (paineis.includes('diretoria')) abas.push(['diretoria', 'Longo prazo (Diretoria)']);
  const inicial = () => (abas.some(([id]) => id === location.hash.slice(1)) ? location.hash.slice(1) : 'semanal');
  let atual = inicial();
  const conteudo = h('main', { class: 'pagina', id: 'conteudo' });
  const nav = h('div', { class: 'abas abas--pagina', role: 'tablist', 'aria-label': 'Painéis' });

  const sair = () => { limparSessao(); mostrarLogin(); };
  botaoTema = h('button', { class: 'btn btn--icon btn--ghost', type: 'button', onclick: alternarTema });
  desenharBotaoTema();

  const barra = h('header', { class: 'barra' }, h('div', { class: 'barra__in' },
    marcaBarra(), h('div', { class: 'barra__esp' }),
    h('div', { class: 'usuario' }, h('div', { class: 'avatar' }, iniciais(usuario.nome)),
      h('div', { class: 'usuario__txt' }, h('div', { class: 'usuario__nome' }, usuario.nome),
        h('div', { class: 'usuario__papel', title: usuario.equipes.join(', ') }, diretoria ? 'Diretoria · visão geral' : 'Gestor · ' + usuario.equipes.join(', ')))),
    botaoTema,
    h('button', { class: 'btn btn--ghost', type: 'button', onclick: sair }, icone('logout'), h('span', { class: 'rot' }, 'Sair'))));

  function mostrarPainel() {
    limpar(nav).append(...abas.map(([id, rot]) => h('button', { class: 'aba', role: 'tab', 'aria-selected': String(id === atual),
      onclick: () => { atual = id; history.replaceState(null, '', '#' + id); mostrarPainel(); } }, rot)));
    limpar(conteudo);
    if (abas.length > 1) conteudo.append(nav);
    conteudo.append(atual === 'diretoria'
      ? painelDiretoria({ buscar: (forcar) => API.diretoria(forcar) })
      : painelSemanal({ buscar: (semana, forcar) => API.semanal(semana, forcar), buscarNa: (semana, forcar) => API.naoAutorizadas(semana, forcar), usuario, inicial: pegarPronto() }),
    h('footer', { class: 'rodape' }, logoCheia(),
      h('div', { class: 'rodape__txt' },
        h('span', {}, 'Horas extras conforme dados recebidos do Nexti, lidos da planilha de bonificação.'),
        h('span', {}, 'Uso restrito · contém dados pessoais (LGPD)'))));
  }

  raiz.append(barra, conteudo);
  mostrarPainel();
}

window.addEventListener('painel:sessao-expirada', () => mostrarLogin('Sua sessão expirou. Entre novamente.'));

/* Início */
const sessao = lerSessao();
if (sessao) {
  mostrarApp(sessao.usuario);
} else {
  mostrarLogin(modoDemo() ? 'Modo demonstração: dados fictícios. Use qualquer e-mail com "diretoria" ou "gestor" e o código 12345678.' : null);
}
