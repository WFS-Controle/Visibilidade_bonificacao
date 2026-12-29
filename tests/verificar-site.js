'use strict';
/**
 * Trava de publicação: impede subir para o GitHub Pages um site mal configurado.
 * Roda no GitHub Actions antes do deploy (npm run verificar).
 */
const fs = require('fs');
const path = require('path');
const site = path.join(__dirname, '..', 'site');
const falhas = [];

const cfg = fs.readFileSync(path.join(site, 'config.js'), 'utf8');
const api = /API_URL:\s*'([^']*)'/.exec(cfg);
if (!api || !api[1]) falhas.push('config.js: API_URL está vazio. Cole o endereço do Web App (termina em /exec). Veja docs/GUIA-CONFIGURACAO.md.');
else if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(api[1])) falhas.push('config.js: API_URL não parece um endereço /exec do Apps Script.');
if (/DEMO_PERMITIDO:\s*true/.test(cfg)) falhas.push('config.js: DEMO_PERMITIDO deve ser false em produção.');

const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
if (!/Content-Security-Policy/.test(html)) falhas.push('index.html: falta a política de segurança (CSP).');
if (/<script[^>]+src=["']https?:/i.test(html) || /<link[^>]+href=["']https?:/i.test(html)) falhas.push('index.html: recurso externo carregado (use só arquivos do próprio site).');

const varrer = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? varrer(path.join(dir, e.name)) : [path.join(dir, e.name)]));
for (const f of varrer(site)) {
  if (/\/demo\//.test(f) || f.endsWith('demo.js')) continue; // removidos do pacote publicado
  if (!/\.(js|html|css|json)$/.test(f)) continue;
  const t = fs.readFileSync(f, 'utf8');
  if (/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|document\.write\(|\beval\(/.test(t)) falhas.push(`${path.relative(site, f)}: uso de API que injeta HTML/código (risco de XSS).`);
}

if (falhas.length) { console.error('✖ Verificação do site falhou:\n - ' + falhas.join('\n - ')); process.exit(1); }
console.log('✔ Site verificado: API_URL ok, demo desligada, CSP presente, sem recursos externos nem injeção de HTML.');
