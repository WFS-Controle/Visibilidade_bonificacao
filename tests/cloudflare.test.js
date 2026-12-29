'use strict';
/**
 * Garante que a configuração do Cloudflare Workers (wrangler.jsonc, site/_headers, site/.assetsignore)
 * continua coerente com o site e com a publicação no GitHub Pages. Roda em `npm test`.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const ler = (...p) => fs.readFileSync(path.join(raiz, ...p), 'utf8');

/** JSONC simples: tira comentários de linha (// no começo da linha ou depois de espaço) e vírgulas finais. */
const lerJsonc = (txt) => JSON.parse(txt.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n').replace(/,(\s*[}\]])/g, '$1'));

const cfg = lerJsonc(ler('wrangler.jsonc'));

const diretivas = (csp) => Object.fromEntries(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k, v.join(' ')]; }));

/** Lê o _headers: { padrao: '/*', cab: { 'nome-em-minusculas': valor } , blocos } */
function lerHeaders(txt) {
  const blocos = []; let atual = null;
  for (const linha of txt.split('\n')) {
    if (!linha.trim() || linha.trim().startsWith('#')) continue;
    if (/^\S/.test(linha)) { atual = { rota: linha.trim(), cab: {} }; blocos.push(atual); continue; }
    const m = /^\s+([^:]+):\s*(.*)$/.exec(linha);
    assert.ok(m && atual, 'linha de cabeçalho inválida: ' + linha);
    atual.cab[m[1].trim().toLowerCase()] = m[2].trim();
  }
  return blocos;
}

test('wrangler.jsonc: só arquivos estáticos da pasta site/, sem código de servidor', () => {
  assert.match(cfg.name, /^[a-z0-9][a-z0-9-]*$/, 'nome do Worker: minúsculas, números e hífen');
  assert.equal(cfg.name, 'painel-bonificacao', 'o nome tem que ser igual ao do projeto criado na Cloudflare (docs/CLOUDFLARE.md)');
  assert.match(cfg.compatibility_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(cfg.assets.directory, './site');
  assert.equal(cfg.main, undefined, 'sem script de Worker: o login e a API continuam no Apps Script');
  assert.equal(cfg.assets.run_worker_first, undefined, 'run_worker_first faria o _headers deixar de valer');
  assert.equal(cfg.assets.not_found_handling, '404-page');
  assert.ok(fs.existsSync(path.join(raiz, 'site', '404.html')));
  assert.ok(fs.existsSync(path.join(raiz, 'site', 'index.html')));
});

test('_headers: mesma política de segurança (CSP) do index.html, mais frame-ancestors', () => {
  const blocos = lerHeaders(ler('site', '_headers'));
  assert.equal(blocos.length, 1);
  assert.equal(blocos[0].rota, '/*');
  const h = blocos[0].cab;
  const meta = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(ler('site', 'index.html'));
  assert.ok(meta, 'index.html precisa ter a CSP (é ela que vale no GitHub Pages)');
  const dm = diretivas(meta[1]), dh = diretivas(h['content-security-policy']);
  for (const [k, v] of Object.entries(dm)) assert.equal(dh[k], v, `CSP: diretiva ${k} diferente entre o index.html e o _headers`);
  assert.deepEqual(Object.keys(dh).filter((k) => !(k in dm)), ['frame-ancestors'], 'o cabeçalho só acrescenta frame-ancestors');
  assert.equal(dh['frame-ancestors'], "'none'");
  assert.ok(!/unsafe-|\*/.test(h['content-security-policy'].replace(/https:\/\/script\.google/g, '')), 'CSP sem unsafe-inline/unsafe-eval nem curinga');
  assert.equal(h['x-content-type-options'], 'nosniff');
  assert.equal(h['x-frame-options'], 'DENY');
  assert.equal(h['referrer-policy'], 'no-referrer');
  assert.match(h['strict-transport-security'], /^max-age=\d{7,}$/);
  assert.ok(!('cache-control' in h), 'sem Cache-Control próprio: o padrão do Workers revalida a cada acesso e as atualizações aparecem na hora');
  assert.ok(Object.values(h).every((v) => v.length < 1900), 'limite de 2.000 caracteres por linha do _headers');
});

test('.assetsignore: a demonstração não sobe para o Cloudflare (igual ao pacote do GitHub Pages)', () => {
  const ign = ler('site', '.assetsignore').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  assert.deepEqual(ign.sort(), ['assets/js/demo.js', 'demo/']);
  const wf = ler('.github', 'workflows', 'pages.yml');
  assert.match(wf, /rm -rf _site\/demo _site\/assets\/js\/demo\.js/, 'o Pages também deixa a demonstração de fora');
  assert.match(wf, /rm -f _site\/_headers _site\/\.assetsignore/, 'arquivos só do Cloudflare não vão para o pacote do Pages');
  assert.ok(fs.existsSync(path.join(raiz, 'site', 'demo', 'dados.json')) && fs.existsSync(path.join(raiz, 'site', 'assets', 'js', 'demo.js')), 'arquivos da demonstração continuam no repositório');
});

test('config.js: a API continua sendo o Apps Script e a demonstração fica desligada', () => {
  const c = ler('site', 'config.js');
  assert.match(c, /API_URL:\s*'https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec'/);
  assert.match(c, /DEMO_PERMITIDO:\s*false/);
  const csp = diretivas(lerHeaders(ler('site', '_headers'))[0].cab['content-security-policy']);
  assert.ok(csp['connect-src'].includes('https://script.google.com') && csp['connect-src'].includes('https://script.googleusercontent.com'), 'o site precisa poder falar com a API');
});
