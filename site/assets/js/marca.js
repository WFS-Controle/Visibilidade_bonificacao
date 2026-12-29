/* Identidade visual: logo da WFS Brasil (arquivos em assets/img) e bloco de marca do painel. */
import { h } from './dom.js';

export const NOME_PAINEL = 'Painel de Bonificação';
const ALT_LOGO = 'WFS, a SATS company';

/** Logo completa (símbolo + "wfs" + "a SATS company"). */
export const logoCheia = (classe) =>
  h('img', { class: 'logo-img logo-img--cheia' + (classe ? ' ' + classe : ''), src: 'assets/img/logo-wfs.png', alt: ALT_LOGO, width: 420, height: 180, decoding: 'async' });

/** Só o símbolo (usado no celular, onde a barra do topo é estreita). */
export const logoSimbolo = () =>
  h('img', { class: 'logo-img logo-img--simbolo', src: 'assets/img/marca-wfs.png', alt: '', 'aria-hidden': 'true', width: 128, height: 128, decoding: 'async' });

/** Canto superior esquerdo da barra: logo + nome do painel. */
export function marcaBarra() {
  return h('div', { class: 'marca' },
    logoCheia(), logoSimbolo(),
    h('div', { class: 'marca__sep', 'aria-hidden': 'true' }),
    h('div', {},
      h('div', { class: 'marca__nome' }, NOME_PAINEL),
      h('div', { class: 'marca__sub' }, 'Horas extras · acompanhamento')));
}

/** Topo do cartão de login: logo centralizada e nome do painel. */
export function marcaLogin() {
  return h('div', { class: 'login-marca' },
    logoCheia(),
    h('div', {},
      h('div', { class: 'marca__nome' }, NOME_PAINEL),
      h('div', { class: 'marca__sub' }, 'Horas extras · acompanhamento')));
}
