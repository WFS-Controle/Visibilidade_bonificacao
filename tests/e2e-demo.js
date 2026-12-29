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
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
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
  // E2E_URL (opcional): testa um servidor já em pé (ex.: `wrangler dev` com os cabeçalhos do Cloudflare) em vez do servidor local.
  const externa = process.env.E2E_URL ? process.env.E2E_URL.replace(/\/+$/, '') : null;
  if (!externa) await new Promise((r) => servidor.listen(0, r));
  const url = (externa || `http://localhost:${servidor.address().port}`) + '/?demo';
  const urlLongo = url + '&longo'; // liga o painel de longo prazo na demonstração
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const p = await b.newPage();
  const erros = [];
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) erros.push(m.text()); });
  p.on('pageerror', (e) => erros.push(e.message));
  await p.setViewport({ width: 1360, height: 900 });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);   // mesmo com o sistema em modo escuro, o padrão do painel é o claro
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

    // 2b) Aparência e melhorias de uso (Diretoria, painel semanal)
    const logoOk = await p.evaluate(() => [...document.querySelectorAll('.barra img.logo-img--cheia')].every((i) => i.complete && i.naturalWidth > 0));
    assert.ok(logoOk, 'a logo da WFS carrega na barra do topo');
    assert.equal(await p.evaluate(() => document.documentElement.dataset.tema), 'claro', 'tema claro é o padrão');
    assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(244, 245, 247)', 'fundo claro mesmo com o sistema em modo escuro');
    const texto = await p.evaluate(() => document.body.innerText);
    assert.ok(!/^\s*null\s*$/m.test(texto), 'nenhuma linha "null" na tela');
    assert.match(texto, /dados recebidos do Nexti/i, 'aviso da fonte dos dados (Nexti)');
    // gráfico por data: 7 datas reais (dd/mm), não os números 0–7
    const datas = await p.evaluate(() => [...document.querySelectorAll('.grade-2 .card:first-child svg.grafico text.data')].map((e) => e.textContent));
    assert.equal(datas.length, 7);
    assert.ok(datas.every((d) => /^\d{2}\/\d{2}$/.test(d)), 'datas no formato dd/mm: ' + datas.join(','));
    // colunas da tabela também mostram datas reais
    const colunas = await p.evaluate(() => [...document.querySelectorAll('table.dados thead th .th-dia')].map((e) => e.firstChild.textContent));
    assert.deepEqual(colunas, datas);
    // faixas de horas extras (no lugar do antigo gráfico de 0–7 dias): 7 faixas na semana, 6 por dia
    assert.equal(await p.evaluate(() => document.querySelectorAll('.faixas__linha').length), 7);
    const somaFaixas = await p.evaluate(() => [...document.querySelectorAll('.faixas__linha b')].reduce((s, b) => s + Number(b.textContent.replace(/\./g, '')), 0));
    assert.equal(somaFaixas, await p.$eval('.grade-kpi .kpi__valor', (e) => Number(e.textContent.replace(/\./g, ''))), 'faixas somam o total de colaboradores');
    assert.equal(await p.evaluate(() => document.querySelectorAll('.faixas__fato, .fato').length), 3);
    // o botão "Por dia" não existe mais: o filtro de dias fica dentro do próprio gráfico de faixas
    assert.equal(await p.evaluate(() => [...document.querySelectorAll('.pilula')].some((b) => b.textContent === 'Por dia')), false);
    assert.equal(await p.evaluate(() => document.querySelectorAll('.grade-2 .card:nth-child(2) .dias-filtro').length), 1, 'filtro de dias dentro do gráfico');
    assert.equal(await p.evaluate(() => document.querySelectorAll('.ferramentas .dias-filtro').length), 0, 'não há filtro de dias na barra da tabela');
    const card = '.grade-2 .card:nth-child(2)';
    const kpiAntes = await p.$eval('.grade-kpi .kpi__valor', (e) => e.textContent);
    const linhasTabela = await p.evaluate(() => document.querySelectorAll('table.dados tbody tr').length);
    assert.equal(await p.evaluate(() => document.querySelector('.dias-menu').hidden), true, 'menu de dias começa fechado');
    await p.click(card + ' .dias-filtro > button');
    assert.equal(await p.evaluate(() => document.querySelector('.dias-menu').hidden), false);
    assert.equal(await p.evaluate(() => document.querySelectorAll('.dias-menu input[type=checkbox]').length), 7);
    const dias = await p.evaluate(() => [...document.querySelectorAll('.dias-opcao')].slice(0, 2).map((l) => ({ data: l.querySelector('.dias-opcao__data').textContent, qtd: Number(l.querySelector('.dias-opcao__qtd').textContent.replace(/\D/g, '')) })));
    // um dia: duração da hora extra naquele dia (6 faixas) e pessoas = as da data
    await p.evaluate(() => document.querySelectorAll('.dias-menu input[type=checkbox]')[0].click());
    await p.waitForFunction(() => document.querySelectorAll('.faixas__linha').length === 6);
    assert.equal(await p.evaluate(() => document.querySelector('.dias-menu').hidden), false, 'menu continua aberto enquanto se marca');
    assert.match(await p.$eval(card + ' .card__sub', (e) => e.textContent), new RegExp('Duração da hora extra de cada colaborador em ' + dias[0].data));
    assert.ok((await p.$eval(card + ' .dias-filtro__rotulo', (e) => e.textContent)).startsWith(dias[0].data));
    const soma1 = await p.evaluate(() => [...document.querySelectorAll('.faixas__linha b')].reduce((s, b) => s + Number(b.textContent.replace(/\./g, '')), 0));
    assert.equal(soma1, dias[0].qtd, 'faixas somam as pessoas do dia marcado');
    // dois dias: total de cada colaborador nos dois dias (7 faixas)
    await p.evaluate(() => document.querySelectorAll('.dias-menu input[type=checkbox]')[1].click());
    await p.waitForFunction(() => document.querySelectorAll('.faixas__linha').length === 7);
    assert.match(await p.$eval(card + ' .card__sub', (e) => e.textContent), new RegExp(dias[0].data + ' e ' + dias[1].data));
    assert.equal(await p.$eval(card + ' .dias-filtro__rotulo', (e) => e.textContent), dias[0].data + ' e ' + dias[1].data);
    const soma2 = await p.evaluate(() => [...document.querySelectorAll('.faixas__linha b')].reduce((s, b) => s + Number(b.textContent.replace(/\./g, '')), 0));
    assert.ok(soma2 >= Math.max(dias[0].qtd, dias[1].qtd) && soma2 <= dias[0].qtd + dias[1].qtd, 'cada colaborador entra uma vez');
    // o resto da tela continua sendo da semana inteira
    assert.equal(await p.$eval('.grade-kpi .kpi__valor', (e) => e.textContent), kpiAntes, 'indicadores não mudam com o filtro do gráfico');
    assert.equal(await p.evaluate(() => document.querySelectorAll('table.dados thead th .th-dia').length), 7, 'tabela continua com os 7 dias');
    assert.equal(await p.evaluate(() => document.querySelectorAll('table.dados tbody tr').length), linhasTabela);
    assert.equal(await p.evaluate(() => document.querySelectorAll('.filtro-ativo').length), 0, 'sem aviso de filtro ativo');
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(() => document.querySelector('.dias-menu').hidden), true, 'Esc fecha o menu');
    // junto com o filtro por gestor, a seleção de dias é mantida
    await p.select('select[aria-label="Filtrar por gestor"]', await p.evaluate(() => document.querySelectorAll('select[aria-label="Filtrar por gestor"] option')[1].value));
    await p.waitForSelector('.filtro-ativo');
    assert.equal(await p.$eval(card + ' .dias-filtro__rotulo', (e) => e.textContent), dias[0].data + ' e ' + dias[1].data, 'dias continuam marcados ao trocar o gestor');
    await p.evaluate(() => document.querySelector('.filtro-ativo button').click());   // Limpar filtro (gestor)
    await p.waitForFunction(() => !document.querySelector('.filtro-ativo'));
    // Limpar no menu volta para a semana inteira
    await p.click(card + ' .dias-filtro > button');
    await p.evaluate(() => [...document.querySelectorAll('.dias-menu .link')].find((b) => b.textContent === 'Limpar').click());
    await p.waitForFunction(() => document.querySelectorAll('.faixas__linha').length === 7 && document.querySelector('.grade-2 .card:nth-child(2) .card__sub').textContent.includes('na semana'));
    assert.equal(await p.$eval(card + ' .dias-filtro__rotulo', (e) => e.textContent), 'Todos os dias');
    await p.keyboard.press('Escape');
    // aba Gestor: todas as listas suspensas começam FECHADAS
    await p.evaluate(() => [...document.querySelectorAll('.aba')].find((a) => a.textContent.startsWith('Gestor')).click());
    await p.waitForSelector('details.grupo');
    assert.ok(await p.evaluate(() => document.querySelectorAll('details.grupo').length) > 3, 'demo tem vários gestores');
    assert.equal(await p.evaluate(() => document.querySelectorAll('details.grupo[open]').length), 0, 'nenhuma lista aberta por padrão');
    await p.evaluate(() => document.querySelector('details.grupo > summary').click());
    assert.equal(await p.evaluate(() => document.querySelectorAll('details.grupo[open]').length), 1, 'abre só a que a pessoa clicou');
    await p.evaluate(() => [...document.querySelectorAll('.grupos-ferr button')].find((b) => b.textContent.includes('Expandir')).click());
    assert.equal(await p.evaluate(() => document.querySelectorAll('details.grupo:not([open])').length), 0, 'expandir todos');
    await p.evaluate(() => [...document.querySelectorAll('.grupos-ferr button')].find((b) => b.textContent.includes('Recolher')).click());
    assert.equal(await p.evaluate(() => document.querySelectorAll('details.grupo[open]').length), 0, 'recolher todos');
    // filtro por gestor na aba Frequência
    await p.evaluate(() => [...document.querySelectorAll('.aba')].find((a) => a.textContent.startsWith('Frequência')).click());
    await p.waitForSelector('select[aria-label="Filtrar por gestor"]');
    const antes = await p.$eval('.grade-kpi .kpi__valor', (e) => e.textContent);
    const opcao = await p.evaluate(() => { const o = document.querySelectorAll('select[aria-label="Filtrar por gestor"] option')[1]; return { v: o.value, t: o.textContent }; });
    const qtdOpcao = Number(/\(([\d.]+)\)\s*$/.exec(opcao.t)[1].replace(/\./g, ''));
    await p.select('select[aria-label="Filtrar por gestor"]', opcao.v);
    await p.waitForSelector('.filtro-ativo');
    assert.equal(await p.$eval('.grade-kpi .kpi__valor', (e) => Number(e.textContent.replace(/\./g, ''))), qtdOpcao, 'KPI acompanha o gestor filtrado');
    assert.notEqual(antes, String(qtdOpcao));
    assert.equal(await p.evaluate(() => document.querySelectorAll('.ranking').length), 0, 'ranking de equipes some quando há um gestor filtrado');
    assert.equal(await p.evaluate(() => document.querySelectorAll('table.dados tbody tr').length), Math.min(50, qtdOpcao), 'a tabela mostra só a equipe filtrada');
    assert.equal(await p.evaluate(() => [...document.querySelectorAll('table.dados thead th')].some((th) => th.textContent.startsWith('Gestor'))), false, 'coluna Gestor some com o filtro');
    assert.match(await p.$eval('.filtro-ativo', (e) => e.textContent), /Exibindo somente a equipe de/);
    await p.evaluate(() => document.querySelector('.filtro-ativo button').click());
    await p.waitForSelector('.grade-kpi');
    assert.equal(await p.$eval('.grade-kpi .kpi__valor', (e) => e.textContent), antes, 'limpar filtro volta ao total');
    assert.equal(await p.evaluate(() => document.querySelectorAll('.ranking').length), 1, 'ranking de equipes volta');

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
    await b.close(); if (!externa) servidor.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error('✖ e2e falhou:', e.message); process.exit(1); });
