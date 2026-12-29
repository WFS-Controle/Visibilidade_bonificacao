'use strict';
/**
 * Teste de ponta a ponta do site no Chrome (modo demonstração, dados fictícios).
 * Requisitos: npm i (puppeteer-core) e um Chrome/Chromium instalado.
 *   CHROME_PATH=/caminho/do/chrome npm run e2e
 * Sobe um servidor local temporário com uma cópia do site com a demonstração ligada.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('node:assert/strict');

let puppeteer;
try { puppeteer = require('puppeteer-core'); } catch (e) { console.log('puppeteer-core não instalado: pulando o teste e2e (npm i).'); process.exit(0); }

const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));
if (!CHROME) { console.log('Chrome não encontrado (defina CHROME_PATH): pulando o teste e2e.'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-e2e-'));
fs.cpSync(path.join(__dirname, '..', 'site'), tmp, { recursive: true });
fs.writeFileSync(path.join(tmp, 'config.js'), fs.readFileSync(path.join(tmp, 'config.js'), 'utf8').replace('DEMO_PERMITIDO: false', 'DEMO_PERMITIDO: true'));
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const servidor = http.createServer((req, res) => {
  const arq = path.join(tmp, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+$/, '/index.html'));
  if (!arq.startsWith(tmp) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arq)] || 'application/octet-stream' });
  fs.createReadStream(arq).pipe(res);
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const abas = (p) => p.evaluate(() => [...document.querySelectorAll('[role=tablist]')[0].querySelectorAll('.aba')].map((b) => b.textContent));

async function entrar(p, url, email, codigo) {
  await p.goto(url, { waitUntil: 'networkidle0' });
  await p.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
  await p.goto(url, { waitUntil: 'networkidle0' });
  await p.type('#email', email); await p.click('button[type=submit]');
  await p.waitForSelector('#codigo'); await p.type('#codigo', codigo);
}

(async () => {
  await new Promise((r) => servidor.listen(0, r));
  const url = `http://localhost:${servidor.address().port}/?demo`;
  const urlLongo = url + '&longo'; // liga o painel de longo prazo na demonstração
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const p = await b.newPage();
  const erros = [];
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) erros.push(m.text()); });
  p.on('pageerror', (e) => erros.push(e.message));
  await p.setViewport({ width: 1360, height: 900 });
  try {
    // 1) código errado é recusado e continua na tela de código
    await entrar(p, url, 'diretoria@demo.exemplo', '00000000');
    await p.waitForSelector('.msg--erro');
    assert.match(await p.$eval('.msg--erro', (e) => e.textContent), /inválido ou expirado/);

    // 2) Padrão (longo prazo DESLIGADO): a Diretoria vê só o painel semanal, mesmo abrindo #diretoria
    await p.evaluate(() => { document.querySelector('#codigo').value = ''; });
    await p.type('#codigo', '12345678');
    await p.waitForSelector('.grade-kpi .kpi__valor');
    assert.equal(await p.evaluate(() => document.querySelectorAll('.abas--pagina').length), 0, 'com um só painel não há abas de página');
    await p.evaluate(() => { location.hash = '#diretoria'; });
    await p.reload({ waitUntil: 'networkidle0' });
    await p.waitForSelector('.grade-kpi .kpi__valor');
    assert.equal(await p.evaluate(() => document.querySelectorAll('.matriz').length), 0, 'a matriz do longo prazo não aparece');

    // 3) Longo prazo LIGADO: Diretoria vê 2 abas, matriz e gaveta
    await entrar(p, urlLongo, 'diretoria@demo.exemplo', '12345678');
    await p.waitForSelector('.grade-kpi .kpi__valor');
    assert.deepEqual(await abas(p), ['Bonificação semanal', 'Longo prazo (Diretoria)']);
    await p.evaluate(() => [...document.querySelectorAll('.aba')].find((a) => a.textContent.startsWith('Longo')).click());
    await p.waitForSelector('.matriz button.celula');
    await p.click('.matriz button.celula--parcial');
    await p.waitForSelector('dialog.gaveta[open] table.dados');
    await p.keyboard.press('Escape');

    // 3b) Gestor: nunca vê a aba da Diretoria (nem com o longo prazo ligado) e só a própria equipe
    await entrar(p, urlLongo, 'gestor@demo.exemplo', '12345678');
    await p.waitForSelector('.grade-kpi .kpi__valor');
    const so = await p.evaluate(() => [...document.querySelectorAll('.aba')].map((a) => a.textContent));
    assert.ok(!so.some((t) => t.includes('Diretoria')), 'gestor não deve ver a aba da Diretoria');
    assert.match(await p.$eval('.cabeca p', (e) => e.textContent), /Sua equipe: Helena Prado/);
    const gestoresNaTabela = await p.evaluate(() => [...document.querySelectorAll('table.dados tbody tr')].length);
    assert.ok(gestoresNaTabela > 0);

    // 4) Sair volta ao login e limpa a sessão
    await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Sair')).click());
    await p.waitForSelector('#email');
    assert.equal(await p.evaluate(() => sessionStorage.getItem('painel.sessao') || localStorage.getItem('painel.sessao')), null);

    // 5) sem erros de console (inclui violações de CSP)
    assert.deepEqual(erros, []);
    console.log('✔ e2e ok: login, perfis, matriz, gaveta, sair, sem erros de console/CSP');
  } finally {
    await b.close(); servidor.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error('✖ e2e falhou:', e.message); process.exit(1); });
