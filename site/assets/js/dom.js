/* Utilitários de DOM e formatação. Todo texto que vem da planilha entra por textContent
 * (nunca como HTML), então nome/gestor com caracteres especiais não executa nada. */

const SVG_NS = 'http://www.w3.org/2000/svg';

function aplicar(el, attrs) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
}

function anexar(el, filhos) {
  for (const f of filhos.flat(Infinity)) {
    if (f == null || f === false) continue;
    el.append(f.nodeType ? f : document.createTextNode(String(f)));
  }
  return el;
}

export function h(tag, attrs, ...filhos) {
  const el = document.createElement(tag);
  aplicar(el, attrs);
  return anexar(el, filhos);
}

export function s(tag, attrs, ...filhos) {
  const el = document.createElementNS(SVG_NS, tag);
  aplicar(el, attrs);
  return anexar(el, filhos);
}

export function limpar(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

/* Esvazia o elemento e coloca os filhos, ignorando null/undefined/false.
 * (O append() nativo escreveria o texto "null" na tela.) */
export function preencher(el, ...filhos) { return anexar(limpar(el), filhos); }

/* ---------- ícones (traços no estilo "feather") ---------- */
const ICONES = {
  refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  mail: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  alerta: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  chevron: '<polyline points="9 18 15 12 9 6"/>',
  esquerda: '<polyline points="15 18 9 12 15 6"/>',
  direita: '<polyline points="9 18 15 12 9 6"/>',
  calendario: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  baixo: '<polyline points="6 9 12 15 18 9"/>',
  barras: '<rect x="4" y="13" width="4.5" height="8" rx="1"/><rect x="9.75" y="8" width="4.5" height="13" rx="1"/><rect x="15.5" y="3" width="4.5" height="18" rx="1"/>'
};

export function icone(nome, classe) {
  const svg = s('svg', { class: 'ico' + (classe ? ' ' + classe : ''), viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
  const doc = new DOMParser().parseFromString(
    '<svg xmlns="' + SVG_NS + '">' + (ICONES[nome] || '') + '</svg>', 'image/svg+xml');
  for (const n of Array.from(doc.documentElement.childNodes)) svg.append(document.importNode(n, true));
  return svg;
}

/* ---------- formatação ---------- */
export function fmtHM(seg) {
  seg = Math.max(0, Math.round(seg || 0));
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60);
  return h + ':' + String(m).padStart(2, '0');
}
export const fmtInt = (n) => Number(n || 0).toLocaleString('pt-BR');
export const fmtPct = (n, casas = 0) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%';
export function fmtDataHora(ms) {
  const d = new Date(ms);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' +
         d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
export const iniciais = (nome) => String(nome || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

/* ---------- exportação ---------- */
function celulaCsv(v) {
  const t = String(v == null ? '' : v);
  // Evita "injeção de fórmula" ao abrir no Excel: texto que começa com = + - @ vira texto.
  const seguro = /^[=+\-@\t\r]/.test(t) && !/^-?\d+([.,]\d+)?$/.test(t) ? "'" + t : t;
  return /[;"\n\r]/.test(seguro) ? '"' + seguro.replace(/"/g, '""') + '"' : seguro;
}

export function paraCsv(cabecalho, linhas) {
  return [cabecalho, ...linhas].map((l) => l.map(celulaCsv).join(';')).join('\r\n');
}

export function baixarCsv(nomeArquivo, texto) {
  const blob = new Blob(['\ufeff' + texto], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nomeArquivo });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function copiarTexto(texto) {
  try { await navigator.clipboard.writeText(texto); return true; } catch (e) { /* tenta o método antigo */ }
  const ta = h('textarea', { 'aria-hidden': 'true' });
  ta.value = texto; document.body.append(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  ta.remove();
  return ok;
}

export function paraTsv(cabecalho, linhas) {
  return [cabecalho, ...linhas].map((l) => l.map((v) => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
}

/* Aviso rápido (toast) */
export function avisar(texto, tipo = 'ok') {
  let area = document.getElementById('avisos');
  if (!area) { area = h('div', { id: 'avisos', class: 'avisos', role: 'status', 'aria-live': 'polite' }); document.body.append(area); }
  const el = h('div', { class: 'aviso aviso--' + tipo }, texto);
  area.append(el);
  setTimeout(() => el.remove(), 3200);
}

/* Aviso quando a API encontrou horas em formato não reconhecido (foram contadas como zero). */
export function faixaQualidade(dados) {
  const n = dados && dados.qualidade && dados.qualidade.celulasIlegiveis;
  if (!n) return null;
  return h('div', { class: 'faixa faixa--aviso', role: 'status' }, icone('alerta'),
    h('span', {}, `Atenção: ${n} célula(s) de horas na planilha estão em formato não reconhecido e foram contadas como zero. Confira o formato de hora na planilha.`));
}
