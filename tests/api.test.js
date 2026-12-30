'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente } = require('./harness');
const { abaSemanal, abaLongoPrazo, abaTotalHE, DIAS } = require('./fixtures');

const ID_BONIF = 'ID_BONIFICACAO_TESTE';
const ID_ACESSOS = 'ID_ACESSOS_TESTE';

const ACESSOS = [
  ['Nome', 'E-mail', 'Perfil', 'Gestor', 'Ativo'],
  ['Dira Diretora', 'dira@exemplo.com', 'DIRETORIA', '', 'SIM'],
  ['Ana Gestora', 'Ana@Exemplo.com ', 'GESTOR', 'ana gestora', 'SIM'],
  ['José Ângelo', 'jose@exemplo.com', 'GESTOR', 'Jose Angelo', ''],
  ['Duas Equipes', 'duas@exemplo.com', 'GESTOR', 'BRUNO GESTOR; ANA GESTORA', 'SIM'],
  ['Saiu da Empresa', 'saiu@exemplo.com', 'GESTOR', 'BRUNO GESTOR', 'NÃO'],
  ['Sem Equipe', 'semequipe@exemplo.com', 'GESTOR', '', 'SIM'],
  ['Perfil Estranho', 'estranho@exemplo.com', 'ADMIN', '', 'SIM']
];

function novo(opcoes) {
  const amb = criarAmbiente(opcoes);
  // O painel de longo prazo vem DESLIGADO por padrão (CONFIG.LONGO_PRAZO_ATIVO=false);
  // os testes dele pedem { longoPrazo: true }.
  if (opcoes && opcoes.longoPrazo) amb.ctx.CONFIG.LONGO_PRAZO_ATIVO = true;
  const abasB = [
    amb.criarAba('20/06 - 20/07', [['x']], true),
    amb.criarAba('NOVA BONIFICAÇÃO 04/12 - 31/01', abaLongoPrazo()),
    amb.criarAba('BONIFICAÇÃO SEMANAL 14/12 A 20/12', abaSemanal(DIAS(14), 1, 120)),
    amb.criarAba('BONIFICAÇÃO SEMANAL 21/12 A 27/12', abaSemanal(DIAS(21), 2, 200)),
    amb.criarAba('BONIFICAÇÃO SEMANAL 28/12 A 03/01', abaSemanal(DIAS(28), 3, 50)),
    amb.criarAba('TOTAL HE', abaTotalHE()),
    amb.criarAba('ATIVOS', [])
  ];
  amb.criarPlanilha(ID_BONIF, 'BONIFICAÇÃO TESTE', abasB);
  amb.criarPlanilha(ID_ACESSOS, 'ACESSOS TESTE', [amb.criarAba('ACESSOS', ACESSOS.map((l) => l.slice()))]);
  amb.propriedades.PLANILHA_BONIFICACAO_ID = ID_BONIF;
  amb.propriedades.PLANILHA_ACESSOS_ID = ID_ACESSOS;
  amb.propriedades.SEGREDO_SESSAO = 'segredo-de-teste-' + 'x'.repeat(48);
  return amb;
}

const codigoDoUltimoEmail = (amb) => {
  const m = /código de entrada: (\d+)-(\d+)/.exec(amb.saidaEmails[amb.saidaEmails.length - 1].body);
  return m[1] + m[2];
};

function login(amb, email) {
  amb.post({ acao: 'pedirCodigo', email });
  const r = amb.post({ acao: 'entrar', email, codigo: codigoDoUltimoEmail(amb) });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}

// ---------------------------------------------------------------- utilitários
test('parseDuracao_ e formatarHM_', () => {
  const a = novo();
  const p = (v) => a.fn('parseDuracao_', v);
  assert.equal(p('0:39:00'), 39 * 60);
  assert.equal(p('78:07:00'), 78 * 3600 + 7 * 60);
  assert.equal(p('01:06:00'), 3960);
  assert.equal(p('12:30'), 12 * 3600 + 30 * 60);
  assert.equal(p('-'), 0);
  assert.equal(p(''), 0);
  assert.equal(p(null), 0);
  assert.equal(p('texto'), 0);
  assert.equal(a.fn('formatarHM_', 22059 * 3600 + 54 * 60), '22059:54');
  assert.equal(a.fn('formatarHM_', 0), '0:00');
});

test('chaveTexto_ ignora acento, caixa e espaços', () => {
  const a = novo();
  assert.equal(a.fn('chaveTexto_', '  José   Ângelo '), 'JOSE ANGELO');
  assert.equal(a.fn('chaveTexto_', 'Gestor NãO Localizado'), 'GESTOR NAO LOCALIZADO');
});

test('cache de objeto grande: ida e volta com mais de 200 KB', () => {
  const a = novo();
  const grande = { itens: Array.from({ length: 6000 }, (_, i) => ({ i, t: 'x'.repeat(20) + Math.random() })) };
  a.ctx.__g = grande;
  a.fn('cachePutLargo_', 'teste', grande, 60);
  const volta = JSON.parse(JSON.stringify(a.fn('cacheGetLargo_', 'teste')));
  assert.deepEqual(volta, grande);
  a.avancar(61000);
  assert.equal(a.fn('cacheGetLargo_', 'teste'), null, 'deve expirar');
});

// ---------------------------------------------------------------- semanas e cálculo
test('listarSemanas_: ordem cronológica com virada de ano, ignora abas ocultas e outras', () => {
  const a = novo();
  const r = JSON.parse(JSON.stringify(a.fn('listarSemanas_', a.fn('abrirBonificacao_'))));
  assert.deepEqual(r.semanas.map((s) => s.rotulo), ['28/12 a 03/01', '21/12 a 27/12', '14/12 a 20/12']);
  assert.equal(r.padrao, '2812-0301');
});

test('semanal (Diretoria): KPIs conferem com cálculo independente', () => {
  const a = novo();
  const sessao = login(a, 'dira@exemplo.com');
  const r = a.post({ acao: 'semanal', token: sessao.token, semana: '2112-2712' });
  assert.equal(r.ok, true);

  const linhas = abaSemanal(DIAS(21), 2, 200).slice(1, 201);
  const dias = (l) => l.slice(4, 11).filter((v) => v !== '-').length;
  const esperado5 = linhas.filter((l) => dias(l) >= 5).length;
  assert.equal(r.kpis.colaboradores, 200);
  assert.equal(r.kpis.cincoMais, esperado5);
  assert.equal(r.kpis.menosCinco, 200 - esperado5);
  assert.equal(r.pessoas.length, 200);
  assert.equal(r.distribuicao.reduce((s, x) => s + x.qtd, 0), 200);
  // total em segundos = soma da coluna Total da planilha
  const seg = (v) => { const m = /^(\d+):(\d\d):(\d\d)$/.exec(v); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; };
  assert.equal(r.kpis.horasTotal, linhas.reduce((s, l) => s + seg(l[11]), 0));
  // consolidado por gestor soma o total
  assert.equal(r.gestores.reduce((s, g) => s + g.colaboradores, 0), 200);
  assert.ok(r.gestores.some((g) => g.gestor === 'SEM GESTOR LOCALIZADO'), 'rótulo padronizado para "NãO Localizado"');
  assert.equal(r.semanas.length, 3);
  assert.equal(r.semana.dias.length, 7);
});

test('semanal: semana padrão = a mais recente', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  const r = a.post({ acao: 'semanal', token: s.token });
  assert.equal(r.semana.rotulo, '28/12 a 03/01');
});

test('semanal: semana inexistente é recusada e id malformado cai no padrão (nunca lê aba arbitrária)', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  assert.equal(a.post({ acao: 'semanal', token: s.token, semana: '0101-0701' }).erro, 'semana_invalida');
  const r = a.post({ acao: 'semanal', token: s.token, semana: 'TOTAL HE' });
  assert.equal(r.ok, true);
  assert.equal(r.semana.rotulo, '28/12 a 03/01');
});

test('gestor vê SOMENTE a própria equipe (acento e caixa não importam)', () => {
  const a = novo();
  const s = login(a, 'ana@exemplo.com');
  assert.equal(s.usuario.perfil, 'GESTOR');
  const r = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712' });
  assert.equal(r.ok, true);
  assert.ok(r.pessoas.length > 0);
  assert.ok(r.pessoas.every((p) => p.g === 'ANA GESTORA'));
  assert.equal(r.gestores.length, 1);
  assert.equal(r.gestores[0].gestor, 'ANA GESTORA');
  assert.equal(r.kpis.colaboradores, r.pessoas.length);
  // nenhum nome de outra equipe vaza no JSON
  assert.ok(!JSON.stringify(r).includes('BRUNO GESTOR'));
});

test('gestor com duas equipes vê as duas; sem-gestor só a Diretoria vê', () => {
  const a = novo();
  const s = login(a, 'duas@exemplo.com');
  const r = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712' });
  const equipes = new Set(r.pessoas.map((p) => p.g));
  assert.deepEqual([...equipes].sort(), ['ANA GESTORA', 'BRUNO GESTOR']);
  assert.ok(!equipes.has('SEM GESTOR LOCALIZADO'));
});

test('painel da Diretoria: matriz, totais e permissão', () => {
  const a = novo({ longoPrazo: true });
  const d = login(a, 'dira@exemplo.com');
  const r = a.post({ acao: 'diretoria', token: d.token });
  assert.equal(r.ok, true);
  assert.equal(r.periodo, '04/12 - 31/01');
  assert.equal(r.kpis.total, 8);
  assert.equal(r.kpis.assinados, 5);          // 5 ASSINADO; "" e PENDENTE não contam
  assert.equal(r.kpis.pendentes, 3);
  assert.equal(r.kpis.pct, 63);
  assert.deepEqual(r.turnos, ['T1', 'T2', 'T3', 'T4']);
  const limpeza = r.setores.find((s) => s.setor === 'LIMPEZA'); // usa a 1ª coluna SETOR (D)
  assert.equal(limpeza.n, 3); assert.equal(limpeza.a, 2);
  assert.equal(limpeza.celulas.T3.status, 'parcial');
  assert.equal(limpeza.celulas.T2.status, 'ok');
  const seguranca = r.setores.find((s) => s.setor === 'SEGURANÇA');
  assert.equal(seguranca.celulas.T4.n, 2); assert.equal(seguranca.celulas.T4.a, 1);
  assert.equal(r.kpis.horasNaoAutorizadas, 3960);
  // gestor não acessa
  const g = login(a, 'ana@exemplo.com');
  const neg = a.post({ acao: 'diretoria', token: g.token });
  assert.equal(neg.ok, false); assert.equal(neg.erro, 'sem_permissao');
  assert.ok(!JSON.stringify(neg).includes('PESSOA TESTE'));
});

test('painel da Diretoria usa a 2ª coluna SETOR quando configurado', () => {
  const a = novo({ longoPrazo: true });
  a.ctx.CONFIG.OCORRENCIA_COLUNA_SETOR = 2;
  const d = login(a, 'dira@exemplo.com');
  const r = a.post({ acao: 'diretoria', token: d.token, forcar: true });
  assert.ok(r.setores.some((s) => s.setor === 'RAMPA NARROW'));
});

test('leitura usa cache e "forcar" respeita o intervalo mínimo de 15 s', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  const aba = a.fn('abrirBonificacao_').getSheetByName('BONIFICAÇÃO SEMANAL 21/12 A 27/12');
  const r1 = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712' });
  aba._valores[1][3] = 'NOVO GESTOR';             // muda a planilha depois da leitura
  const r2 = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712' });
  assert.equal(r2.lidoEm, r1.lidoEm, 'segunda leitura veio do cache');
  const r3 = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712', forcar: true });
  assert.equal(r3.lidoEm, r1.lidoEm, 'forçar em menos de 15 s ainda usa o cache');
  a.avancar(16000);
  const r4 = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712', forcar: true });
  assert.ok(r4.lidoEm > r1.lidoEm);
  assert.ok(r4.gestores.some((g) => g.gestor === 'NOVO GESTOR'), 'dado novo aparece após atualizar');
});

test('qualidade: célula de hora com formato estranho é contada (não some em silêncio)', () => {
  const a = novo({ longoPrazo: true });
  const s = login(a, 'dira@exemplo.com');
  const ss = a.fn('abrirBonificacao_');
  const sem = ss.getSheetByName('BONIFICAÇÃO SEMANAL 21/12 A 27/12')._valores;
  const antes = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712' });
  assert.equal(antes.qualidade.celulasIlegiveis, 0);
  sem[1][4] = '30/12/1899 02:40:00'; sem[2][5] = '#REF!';
  ss.getSheetByName('NOVA BONIFICAÇÃO 04/12 - 31/01')._valores[1][5] = 'abc';
  a.avancar(20000);
  const r = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712', forcar: true });
  assert.equal(r.qualidade.celulasIlegiveis, 2);
  const d = a.post({ acao: 'diretoria', token: s.token, forcar: true });
  assert.equal(d.qualidade.celulasIlegiveis, 1);
});

test('qualidade: gestor só conta células da própria equipe', () => {
  const a = novo();
  const ss = a.fn('abrirBonificacao_');
  const sem = ss.getSheetByName('BONIFICAÇÃO SEMANAL 21/12 A 27/12')._valores;
  const outro = sem.findIndex((l, i) => i > 0 && l[3] === 'BRUNO GESTOR');
  sem[outro][4] = 'lixo';
  const g = login(a, 'ana@exemplo.com');
  assert.equal(a.post({ acao: 'semanal', token: g.token, semana: '2112-2712' }).qualidade.celulasIlegiveis, 0);
});

test('layout inesperado gera erro genérico (sem vazar detalhes)', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  a.fn('abrirBonificacao_').getSheetByName('BONIFICAÇÃO SEMANAL 21/12 A 27/12')._valores[0][1] = 'Coluna Trocada';
  const r = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712' });
  assert.equal(r.ok, false); assert.equal(r.erro, 'erro_interno');
  assert.ok(!JSON.stringify(r).includes('Layout'));
});

// ---------------------------------------------------------------- login
test('e-mail não autorizado: mesma resposta, nenhum e-mail enviado', () => {
  const a = novo();
  const r1 = a.post({ acao: 'pedirCodigo', email: 'intruso@exemplo.com' });
  const r2 = a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  assert.equal(r1.ok, true);
  assert.equal(r1.mensagem, r2.mensagem);
  assert.equal(a.contadores.mailsEnviados, 1, 'só o autorizado recebeu e-mail');
  assert.equal(a.saidaEmails[0].to, 'dira@exemplo.com');
  assert.ok(a.contadores.sleep >= 1, 'caminho não autorizado equaliza o tempo');
});

test('quem não pode entrar: Ativo=NÃO, perfil inválido, gestor sem equipe', () => {
  const a = novo();
  for (const e of ['saiu@exemplo.com', 'estranho@exemplo.com', 'semequipe@exemplo.com', 'jose@exemplo.com']) {
    a.post({ acao: 'pedirCodigo', email: e });
  }
  // jose@: coluna Ativo vazia = ativo (padrão SIM)
  assert.equal(a.contadores.mailsEnviados, 1);
  assert.equal(a.saidaEmails[0].to, 'jose@exemplo.com');
});

test('e-mail com caixa/espacos diferentes é reconhecido', () => {
  const a = novo();
  a.post({ acao: 'pedirCodigo', email: '  ANA@exemplo.COM ' });
  assert.equal(a.contadores.mailsEnviados, 1);
});

test('e-mail do código: 8 dígitos no corpo (não no assunto), sem link, nome da conta como remetente', () => {
  const a = novo();
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  const m = a.saidaEmails[0];
  const codigo = codigoDoUltimoEmail(a);
  assert.equal(codigo.length, 8);
  assert.match(m.subject, /^Painel de Bonificação: confirmação de acesso de \d{2}\/\d{2} às \d{2}:\d{2}$/);
  assert.ok(!m.subject.includes(codigo.slice(0, 4)) && !/\d{4}-?\d{4}/.test(m.subject), 'o assunto não leva o código');
  assert.ok(m.body.includes(codigo.slice(0, 4) + '-' + codigo.slice(4)), 'código formatado no texto');
  assert.ok(m.htmlBody.includes(codigo.slice(0, 4) + '-' + codigo.slice(4)), 'código formatado no HTML');
  assert.ok(!/https?:\/\//.test(m.body + m.htmlBody), 'sem links no e-mail');
  assert.ok(!/<img|<a |<script/i.test(m.htmlBody), 'sem imagens, links nem scripts');
  assert.match(m.body, /^Olá, Dira\.\n/);
  assert.match(m.body, /Você pediu para entrar no Painel de Bonificação em \d{2}\/\d{2}\/\d{4}, às \d{2}:\d{2}/);
  assert.match(m.body, /Você recebeu este e-mail porque o seu endereço está na lista de pessoas com acesso/);
  assert.equal(m.name, undefined, 'sem NOME_REMETENTE, o Gmail usa o nome da conta');
  assert.equal(m.replyTo, undefined);
});

test('e-mail do código: nome em maiúsculas vira "Erick", HTML é escapado e o código não aparece em maiúsculas de spam', () => {
  const a = novo();
  const m = a.fn('montarEmailCodigo_', 'ERICK SILVA', '12345678');
  assert.match(m.body, /^Olá, Erick\.\n/);
  assert.ok(!/ERICK/.test(m.body + m.htmlBody));
  const x = a.fn('montarEmailCodigo_', '<b>Zé</b> Teste', '12345678');
  assert.ok(!x.htmlBody.includes('<b>Zé</b>') && x.htmlBody.includes('&lt;b&gt;'), 'nome com HTML é escapado');
  assert.match(a.fn('montarEmailCodigo_', '', '12345678').body, /^Olá\.\n/, 'sem nome: saudação simples');
});

test('e-mail do código: NOME_REMETENTE e EMAIL_SUPORTE são usados quando preenchidos', () => {
  const a = novo();
  a.ctx.CONFIG.NOME_REMETENTE = 'Fulano (Painel de Bonificação)';
  a.ctx.CONFIG.EMAIL_SUPORTE = 'suporte@empresa.exemplo';
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  const m = a.saidaEmails[0];
  assert.equal(m.name, 'Fulano (Painel de Bonificação)');
  assert.equal(m.replyTo, 'suporte@empresa.exemplo');
  assert.match(m.body, /Dúvidas\? Responda este e-mail\./);
  assert.match(m.htmlBody, /Dúvidas\? Responda este e-mail\./);
});

test('falha no envio: mesma resposta ao visitante, motivo no log (sem o código)', () => {
  const a = novo({ falhaEmail: 'Service invoked too many times for one day: email.' });
  const r = a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  assert.equal(r.ok, true);
  assert.equal(a.contadores.mailsEnviados, 0);
  const ss = a.fn('SpreadsheetApp.openById', 'ID_ACESSOS_TESTE');
  const log = JSON.parse(JSON.stringify(ss.getSheetByName('LOG_ACESSOS')._valores));
  const linha = log.find((l) => l[3] === 'ERRO_ENVIO');
  assert.ok(linha, 'ERRO_ENVIO registrado');
  assert.match(linha[4], /too many times/);
  assert.ok(!log.some((l) => l[3] === 'ENVIADO'));
});

test('log do pedido enviado traz a cota de e-mails que sobrou', () => {
  const a = novo({ cotaEmail: 50 });
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  const ss = a.fn('SpreadsheetApp.openById', 'ID_ACESSOS_TESTE');
  const log = JSON.parse(JSON.stringify(ss.getSheetByName('LOG_ACESSOS')._valores));
  const linha = log.find((l) => l[3] === 'ENVIADO');
  assert.equal(linha[4], 'cota restante 49');
});

test('teste de entrega: 3 variações (A, B, C) com código de exemplo, sem mexer em códigos reais', () => {
  const a = novo();
  const r = a.fn('enviarVariantesTeste_', '  Alguem@Exemplo.com ');
  assert.equal(r.enviados, 3);
  assert.equal(a.saidaEmails.length, 3);
  assert.ok(a.saidaEmails.every((m) => m.to === 'alguem@exemplo.com'));
  const [A, B, C] = a.saidaEmails;
  assert.match(A.subject, /^\[TESTE A\] /); assert.match(B.subject, /^\[TESTE B\] /); assert.match(C.subject, /^\[TESTE C\] /);
  assert.equal(A.name, undefined);
  assert.equal(B.name, 'Painel de Bonificação');
  assert.ok(A.htmlBody && B.htmlBody && !C.htmlBody && !C.name);
  assert.ok(A.body.includes('0000-0000'), 'código de exemplo, que nunca vale para entrar');
  const antes = a.saidaEmails.length;
  assert.equal(a.post({ acao: 'entrar', email: 'alguem@exemplo.com', codigo: '00000000' }).ok, false);
  assert.equal(a.saidaEmails.length, antes);
});

test('teste de entrega: exige destinatário válido, respeita a cota e não é acessível pelo site', () => {
  const a = novo();
  assert.throws(() => a.fn('enviarVariantesTeste_', ''), /Escreva o e-mail/);
  assert.throws(() => a.fn('testarEntregaEmail'), /Escreva o e-mail/);
  assert.equal(a.contadores.mailsEnviados, 0);
  assert.throws(() => novo({ cotaEmail: 4 }).fn('enviarVariantesTeste_', 'alguem@exemplo.com'), /Cota diária/);
  const r = a.post({ acao: 'testarEntregaEmail', email: 'alguem@exemplo.com' });
  assert.equal(r.ok, false);
  assert.equal(a.contadores.mailsEnviados, 0);
});

test('login completo e uso único do código', () => {
  const a = novo();
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  const cod = codigoDoUltimoEmail(a);
  const ok = a.post({ acao: 'entrar', email: 'dira@exemplo.com', codigo: cod.slice(0, 4) + '-' + cod.slice(4) });
  assert.equal(ok.ok, true);
  assert.equal(ok.usuario.perfil, 'DIRETORIA');
  assert.ok(ok.token.length > 60);
  const reuso = a.post({ acao: 'entrar', email: 'dira@exemplo.com', codigo: cod });
  assert.equal(reuso.ok, false);
  assert.equal(reuso.erro, 'codigo_invalido');
});

test('código expira em 10 minutos', () => {
  const a = novo();
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  const cod = codigoDoUltimoEmail(a);
  a.avancar(601 * 1000);
  assert.equal(a.post({ acao: 'entrar', email: 'dira@exemplo.com', codigo: cod }).ok, false);
});

test('5 erros invalidam o código; mesmo o código certo depois não funciona', () => {
  const a = novo();
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  const cod = codigoDoUltimoEmail(a);
  const errado = cod === '00000000' ? '11111111' : '00000000';
  for (let i = 0; i < 5; i++) {
    assert.equal(a.post({ acao: 'entrar', email: 'dira@exemplo.com', codigo: errado }).erro, 'codigo_invalido');
  }
  assert.equal(a.post({ acao: 'entrar', email: 'dira@exemplo.com', codigo: cod }).ok, false);
});

test('3 códigos esgotados na mesma hora bloqueiam o e-mail por 1 hora', () => {
  const a = novo();
  const errado = '12345678';
  for (let rodada = 0; rodada < 3; rodada++) {
    a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
    for (let i = 0; i < 5; i++) a.post({ acao: 'entrar', email: 'dira@exemplo.com', codigo: errado });
  }
  const antes = a.contadores.mailsEnviados;
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  assert.equal(a.contadores.mailsEnviados, antes, 'bloqueado: não envia mais e-mail');
  a.avancar(3601 * 1000);
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  assert.equal(a.contadores.mailsEnviados, antes + 1, 'após 1 h volta ao normal');
});

test('limite de 5 pedidos por hora por e-mail, com mensagem clara e igual para qualquer e-mail', () => {
  const a = novo();
  const resp = [];
  for (let i = 0; i < 7; i++) resp.push(a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' }));
  assert.equal(a.contadores.mailsEnviados, 5, 'só 5 e-mails por hora');
  assert.ok(resp.slice(0, 5).every((r) => r.ok), 'os 5 primeiros pedidos são aceitos');
  assert.ok(resp.slice(5).every((r) => r.ok === false && r.erro === 'muitos_pedidos'), 'a partir do 6º o site recebe um aviso');
  assert.match(resp[5].mensagem, /códigos demais/);
  // e-mail que não está na lista recebe exatamente a mesma resposta no limite: não revela quem é autorizado
  const b = novo();
  const ruim = [];
  for (let i = 0; i < 6; i++) ruim.push(b.post({ acao: 'pedirCodigo', email: 'intruso@exemplo.com' }));
  assert.deepEqual(ruim[5], resp[5]);
  assert.equal(b.contadores.mailsEnviados, 0);
  // depois de 1 h sem novos pedidos aceitos o limite zera
  a.avancar(3601 * 1000);
  assert.equal(a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' }).ok, true);
  assert.equal(a.contadores.mailsEnviados, 6);
});

test('15 pessoas pedindo código na mesma hora (2 pedidos cada) não esbarram em nenhum limite', () => {
  const a = novo();
  const emails = Array.from({ length: 15 }, (_, i) => 'gestor' + i + '@exemplo.com');
  assert.ok(a.ctx.CONFIG.PEDIDOS_MAX_GLOBAL_POR_HORA >= emails.length * 2);
  for (const e of emails) { a.post({ acao: 'pedirCodigo', email: e }); a.post({ acao: 'pedirCodigo', email: e }); }
  assert.equal(a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' }).ok, true, 'o 31º pedido da hora ainda é aceito');
});

test('limite global de pedidos protege a cota de e-mail', () => {
  const a = novo();
  a.ctx.CONFIG.PEDIDOS_MAX_GLOBAL_POR_HORA = 2;
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  a.post({ acao: 'pedirCodigo', email: 'ana@exemplo.com' });
  const r = a.post({ acao: 'pedirCodigo', email: 'duas@exemplo.com' });
  assert.equal(a.contadores.mailsEnviados, 2);
  assert.equal(r.erro, 'muitos_pedidos');
});

test('sem cota de e-mail: não envia e responde igual', () => {
  const a = novo({ cotaEmail: 1 });
  const r = a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  assert.equal(r.ok, true);
  assert.equal(a.contadores.mailsEnviados, 0);
});

test('e-mail malformado é rejeitado sem consultar nada', () => {
  const a = novo();
  assert.equal(a.post({ acao: 'pedirCodigo', email: 'isto nao e email' }).erro, 'email_invalido');
  assert.equal(a.post({ acao: 'pedirCodigo', email: 123 }).erro, 'email_invalido');
});

// ---------------------------------------------------------------- sessão
test('token adulterado, truncado ou de outro segredo é recusado', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  const [corpo, ass] = s.token.split('.');
  const forjado = Buffer.from(JSON.stringify({ e: 'dira@exemplo.com', x: Date.now() + 1e9, j: 'x' })).toString('base64url') + '.' + ass;
  for (const t of [s.token.slice(0, -2), corpo + '.' + 'a'.repeat(64), forjado, '', 'abc', null, 42, {}]) {
    assert.equal(a.post({ acao: 'semanal', token: t }).erro, 'sessao_invalida');
  }
  // trocar a identidade dentro do corpo invalida a assinatura
  const corpoOutro = Buffer.from(JSON.stringify({ e: 'ana@exemplo.com', x: Date.now() + 1e9, j: 'x' })).toString('base64url');
  assert.equal(a.post({ acao: 'perfil', token: corpoOutro + '.' + ass }).erro, 'sessao_invalida');
});

test('sessão expira em 12 horas', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  a.avancar(11 * 3600 * 1000);
  assert.equal(a.post({ acao: 'perfil', token: s.token }).ok, true);
  a.avancar(2 * 3600 * 1000);
  assert.equal(a.post({ acao: 'perfil', token: s.token }).erro, 'sessao_invalida');
});

test('remover o e-mail da lista derruba a sessão (mesmo com token válido)', () => {
  const a = novo();
  const s = login(a, 'ana@exemplo.com');
  assert.equal(a.post({ acao: 'semanal', token: s.token }).ok, true);
  const ss = a.fn('SpreadsheetApp.openById', 'ID_ACESSOS_TESTE');
  ss.getSheetByName('ACESSOS')._valores[2][4] = 'NÃO'; // desativa Ana
  a.avancar(61000);                                    // vence o cache de 60 s da lista
  assert.equal(a.post({ acao: 'semanal', token: s.token }).erro, 'sessao_invalida');
});

test('revogarSessoes() invalida todos os tokens', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  a.fn('revogarSessoes');
  assert.equal(a.post({ acao: 'perfil', token: s.token }).erro, 'sessao_invalida');
});

// ---------------------------------------------------------------- API
test('requisições inválidas', () => {
  const a = novo();
  assert.equal(a.post('não é json').erro, 'requisicao_invalida');
  assert.equal(a.post('[]').erro, 'requisicao_invalida');
  assert.equal(a.post({ acao: 123 }).erro, 'requisicao_invalida');
  assert.equal(a.post({ acao: 'apagarTudo' }).erro, 'acao_invalida');
  assert.equal(a.post(JSON.stringify({ acao: 'perfil', token: 'x'.repeat(5000) })).erro, 'requisicao_invalida');
  const r = JSON.parse(a.fn('doGet').getContent());
  assert.equal(r.ok, true);
  assert.ok(!('pessoas' in r));
});

test('dados nunca saem sem token (todas as rotas)', () => {
  const a = novo();
  for (const acao of ['perfil', 'semanal', 'diretoria']) {
    const r = a.post({ acao });
    assert.equal(r.erro, 'sessao_invalida');
    assert.ok(!JSON.stringify(r).includes('COLABORADOR'));
  }
});

test('o log de acessos é gravado e não contém códigos nem tokens', () => {
  const a = novo();
  a.post({ acao: 'pedirCodigo', email: 'intruso@exemplo.com' });
  const s = login(a, 'dira@exemplo.com');
  a.post({ acao: 'semanal', token: s.token });
  const ss = a.fn('SpreadsheetApp.openById', 'ID_ACESSOS_TESTE');
  const log = JSON.parse(JSON.stringify(ss.getSheetByName('LOG_ACESSOS')._valores));
  assert.deepEqual(log[0], ['Data/hora', 'E-mail', 'Ação', 'Resultado', 'Detalhe']);
  const texto = JSON.stringify(log);
  assert.ok(texto.includes('NAO_AUTORIZADO') && texto.includes('ENVIADO') && texto.includes('"OK"'));
  assert.ok(!texto.includes(s.token));
  assert.ok(!texto.includes(codigoDoUltimoEmail(a)));
  assert.match(log[1][0], /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);
});

// ---------------------------------------------------------------- longo prazo desligado
test('longo prazo DESLIGADO (padrão): nem a Diretoria recebe o painel, e o perfil não o anuncia', () => {
  const a = novo();
  assert.equal(a.ctx.CONFIG.LONGO_PRAZO_ATIVO, false);
  const d = login(a, 'dira@exemplo.com');
  assert.deepEqual(JSON.parse(JSON.stringify(d.usuario.paineis)), ['semanal']);
  const r = a.post({ acao: 'diretoria', token: d.token });
  assert.equal(r.ok, false); assert.equal(r.erro, 'painel_indisponivel');
  assert.ok(!JSON.stringify(r).includes('PESSOA TESTE') && !('setores' in r) && !('kpis' in r));
  // a leitura da aba de longo prazo nem chega a acontecer
  assert.ok(!a.armazenamentoCache.has('dir:v1') && ![...a.armazenamentoCache.keys()].some((k) => k.startsWith('dir')));
  // a semanal continua funcionando normalmente
  assert.equal(a.post({ acao: 'semanal', token: d.token }).ok, true);
});

test('longo prazo LIGADO: só a Diretoria o recebe; gestor continua sem acesso', () => {
  const a = novo({ longoPrazo: true });
  const d = login(a, 'dira@exemplo.com');
  assert.deepEqual(JSON.parse(JSON.stringify(d.usuario.paineis)), ['semanal', 'diretoria']);
  const g = login(a, 'ana@exemplo.com');
  assert.deepEqual(JSON.parse(JSON.stringify(g.usuario.paineis)), ['semanal']);
  assert.equal(a.post({ acao: 'diretoria', token: g.token }).erro, 'sem_permissao');
  assert.equal(a.post({ acao: 'diretoria', token: d.token }).ok, true);
  assert.ok([...a.armazenamentoCache.keys()].some((k) => k.startsWith('dir')), 'com o painel ligado a aba é lida (e o teste do desligado não é vazio)');
});

// ---------------------------------------------------------------- lista de acessos
test('lista de acessos: Perfil em branco vale GESTOR e e-mail repetido soma as equipes', () => {
  const a = novo();
  const sh = a.fn('SpreadsheetApp.openById', ID_ACESSOS).getSheetByName('ACESSOS');
  sh._valores.push(['Fulana', 'fulana@exemplo.com', '', 'ANA GESTORA', '']);            // perfil e ativo em branco
  sh._valores.push(['Fulana de novo', 'FULANA@exemplo.com', 'GESTOR', 'Bruno Gestor', 'SIM']); // mesmo e-mail, outra equipe
  const f = login(a, 'fulana@exemplo.com');
  assert.equal(f.usuario.perfil, 'GESTOR');
  assert.deepEqual(JSON.parse(JSON.stringify(f.usuario.equipes)), ['ANA GESTORA', 'Bruno Gestor']);
  const r = a.post({ acao: 'semanal', token: f.token });
  const gestores = new Set(r.pessoas.map((p) => p.g));
  assert.deepEqual([...gestores].sort(), ['ANA GESTORA', 'BRUNO GESTOR']);
});

test('lista de acessos: e-mail em duas linhas, uma DIRETORIA, vale DIRETORIA', () => {
  const a = novo();
  const sh = a.fn('SpreadsheetApp.openById', ID_ACESSOS).getSheetByName('ACESSOS');
  sh._valores.push(['Ana mais alta', 'ana@exemplo.com', 'DIRETORIA', '', 'SIM']);
  const x = login(a, 'ana@exemplo.com');
  assert.equal(x.usuario.perfil, 'DIRETORIA');
});

// ---------------------------------------------------------------- instalar() e verificarAcessos()
function ambienteDeInstalacao() {
  const amb = criarAmbiente();
  const abasB = [
    amb.criarAba('NOVA BONIFICAÇÃO 04/12 - 31/01', abaLongoPrazo()),
    amb.criarAba('BONIFICAÇÃO SEMANAL 14/12 A 20/12', abaSemanal(DIAS(14), 1, 120)),
    amb.criarAba('BONIFICAÇÃO SEMANAL 21/12 A 27/12', abaSemanal(DIAS(21), 2, 200))
  ];
  amb.criarPlanilha(ID_BONIF, 'BONIFICAÇÃO TESTE', abasB);
  amb.ctx.INSTALACAO.PLANILHA_BONIFICACAO_ID = ID_BONIF;
  return amb;
}
const copiaDe = (x) => JSON.parse(JSON.stringify(x));

test('instalar(): cria a planilha de acessos já com os gestores, sem e-mail, e não escreve na bonificação', () => {
  const a = ambienteDeInstalacao();
  const antes = copiaDe(a.fn('SpreadsheetApp.openById', ID_BONIF).getSheets().map((s) => s._valores));
  const r = copiaDe(a.fn('instalar'));
  assert.equal(r.planilhaAcessosCriada, true);
  assert.match(r.enderecoAcessos, /^https:\/\/docs\.google\.com\/spreadsheets\/d\/CRIADA_\d+\/edit$/);
  assert.deepEqual(r.gestoresAdicionados, ['ANA GESTORA', 'BRUNO GESTOR', 'JOSÉ ÂNGELO']); // sem "SEM GESTOR LOCALIZADO"
  assert.ok(a.propriedades.SEGREDO_SESSAO && a.propriedades.SEGREDO_SESSAO.length >= 64);
  assert.equal(a.propriedades.PLANILHA_BONIFICACAO_ID, ID_BONIF);

  const idNovo = a.propriedades.PLANILHA_ACESSOS_ID;
  const ss = a.fn('SpreadsheetApp.openById', idNovo);
  assert.deepEqual(ss.getSheets().map((s) => s.getName()), ['ACESSOS', 'COMO PREENCHER']);
  const linhas = copiaDe(ss.getSheetByName('ACESSOS')._valores);
  assert.deepEqual(linhas[0], ['Nome', 'E-mail', 'Perfil', 'Gestor', 'Ativo']);
  assert.deepEqual(linhas[1], ['ANA GESTORA', '', 'GESTOR', 'ANA GESTORA', 'SIM']);
  assert.equal(linhas.length, 4);
  assert.ok(a.contadores.formatacao > 0, 'aplicou formatação/validação');

  // a planilha de bonificação ficou intacta (nenhuma gravação)
  const depois = copiaDe(a.fn('SpreadsheetApp.openById', ID_BONIF).getSheets().map((s) => s._valores));
  assert.deepEqual(depois, antes);
});

test('instalar(): pode repetir; não duplica gestores nem apaga e-mails já digitados', () => {
  const a = ambienteDeInstalacao();
  a.fn('instalar');
  const sh = a.fn('SpreadsheetApp.openById', a.propriedades.PLANILHA_ACESSOS_ID).getSheetByName('ACESSOS');
  sh._valores[1][1] = 'ana.pessoal@exemplo.com';
  sh._valores.push(['Dira', 'dira@exemplo.com', 'DIRETORIA', '', 'SIM']);
  const segredo = a.propriedades.SEGREDO_SESSAO, id = a.propriedades.PLANILHA_ACESSOS_ID;
  const r = copiaDe(a.fn('instalar'));
  assert.deepEqual(r.gestoresAdicionados, []);
  assert.equal(r.planilhaAcessosCriada, false);
  assert.equal(a.propriedades.PLANILHA_ACESSOS_ID, id, 'não cria outra planilha');
  assert.equal(a.propriedades.SEGREDO_SESSAO, segredo, 'não troca o segredo (não derruba sessões)');
  assert.equal(sh._valores[1][1], 'ana.pessoal@exemplo.com');
  assert.equal(sh._valores.length, 5);
});

test('instalar(): um gestor novo na planilha aparece na lista; quem já está (em qualquer linha) não é repetido', () => {
  const a = ambienteDeInstalacao();
  a.fn('instalar');
  const sh = a.fn('SpreadsheetApp.openById', a.propriedades.PLANILHA_ACESSOS_ID).getSheetByName('ACESSOS');
  sh._valores.splice(2, 1); // alguém apagou a linha do Bruno...
  sh._valores.push(['Coord.', 'coord@exemplo.com', 'GESTOR', 'jose angelo; bruno gestor', 'SIM']); // ...mas ele está numa equipe múltipla
  const sem = a.fn('abrirBonificacao_').getSheetByName('BONIFICAÇÃO SEMANAL 21/12 A 27/12')._valores;
  sem.push(['999', '99999', 'NOVA PESSOA', 'Carla Nova', '1:00:00', '-', '-', '-', '-', '-', '-', '1:00:00', '']);
  a.avancar(200000);
  const r = copiaDe(a.fn('instalar'));
  assert.deepEqual(r.gestoresAdicionados, ['Carla Nova']);
});

test('instalar(): ID da bonificação em branco ou errado para antes de criar qualquer coisa', () => {
  const a = ambienteDeInstalacao();
  a.ctx.INSTALACAO.PLANILHA_BONIFICACAO_ID = 'COLE_AQUI_O_ID_DA_PLANILHA_DE_BONIFICACAO';
  assert.throws(() => a.fn('instalar'), /Preencha INSTALACAO/);
  a.ctx.INSTALACAO.PLANILHA_BONIFICACAO_ID = 'ID_QUE_NAO_EXISTE';
  assert.throws(() => a.fn('instalar'), /Sem acesso/);
  assert.equal(a.propriedades.PLANILHA_ACESSOS_ID, undefined, 'nenhuma planilha criada');
  assert.equal(a.propriedades.PLANILHA_BONIFICACAO_ID, undefined);
});

test('instalar() com planilha de acessos já existente: usa a informada e só acrescenta gestores', () => {
  const a = ambienteDeInstalacao();
  a.criarPlanilha('MINHA_LISTA', 'Lista antiga', [a.criarAba('ACESSOS', [
    ['Nome', 'E-mail', 'Perfil', 'Gestor', 'Ativo'],
    ['Dira', 'dira@exemplo.com', 'DIRETORIA', '', 'SIM'],
    ['Ana', 'ana@exemplo.com', 'GESTOR', 'ana gestora', 'SIM']
  ])]);
  a.ctx.INSTALACAO.PLANILHA_ACESSOS_ID = 'MINHA_LISTA';
  const r = copiaDe(a.fn('instalar'));
  assert.equal(r.planilhaAcessosCriada, false);
  assert.equal(a.propriedades.PLANILHA_ACESSOS_ID, 'MINHA_LISTA');
  assert.deepEqual(r.gestoresAdicionados, ['BRUNO GESTOR', 'JOSÉ ÂNGELO']); // Ana já estava
  const linhas = copiaDe(a.fn('SpreadsheetApp.openById', 'MINHA_LISTA').getSheetByName('ACESSOS')._valores);
  assert.equal(linhas.length, 5);
  assert.deepEqual(linhas[1], ['Dira', 'dira@exemplo.com', 'DIRETORIA', '', 'SIM']); // intacta
});

test('depois do instalar(), basta digitar o e-mail: o gestor entra e vê só a equipe dele', () => {
  const a = ambienteDeInstalacao();
  a.fn('instalar');
  const sh = a.fn('SpreadsheetApp.openById', a.propriedades.PLANILHA_ACESSOS_ID).getSheetByName('ACESSOS');
  // linhas sem e-mail ainda não dão acesso a ninguém
  assert.equal(a.post({ acao: 'pedirCodigo', email: 'bruno@exemplo.com' }).ok, true);
  assert.equal(a.contadores.mailsEnviados, 0);
  sh._valores[2][1] = 'Bruno@Exemplo.com'; // só o e-mail
  a.avancar(61000); // a lista fica em cache por 60 s
  const b = login(a, 'bruno@exemplo.com');
  assert.equal(b.usuario.perfil, 'GESTOR');
  const r = a.post({ acao: 'semanal', token: b.token });
  assert.ok(r.pessoas.length > 0 && r.pessoas.every((p) => p.g === 'BRUNO GESTOR'));
  assert.equal(a.post({ acao: 'diretoria', token: b.token }).ok, false);
});

test('verificarAcessos(): aponta e-mail inválido, perfil inexistente, equipe com nome errado e linhas sem e-mail', () => {
  const a = ambienteDeInstalacao();
  a.fn('instalar');
  const sh = a.fn('SpreadsheetApp.openById', a.propriedades.PLANILHA_ACESSOS_ID).getSheetByName('ACESSOS');
  sh._valores[1][1] = 'ana@exemplo.com';                              // ok
  sh._valores[2][1] = 'bruno-sem-arroba.exemplo.com';                  // inválido
  sh._valores.push(['Dira', 'dira@exemplo.com', 'DIRETORIA', '', 'SIM']);
  sh._valores.push(['Digitou errado', 'erro@exemplo.com', 'GESTOR', 'Anna Gestora', 'SIM']); // equipe inexistente
  sh._valores.push(['Perfil ruim', 'ruim@exemplo.com', 'CHEFE', 'ANA GESTORA', 'SIM']);
  sh._valores.push(['Sem equipe', 'seq@exemplo.com', 'GESTOR', '', 'SIM']);
  sh._valores.push(['Repetida', 'ana@exemplo.com', 'GESTOR', 'BRUNO GESTOR', 'SIM']);
  const r = copiaDe(a.fn('verificarAcessos'));
  assert.equal(r.podemEntrar, 3);        // ana (2 linhas somadas), dira, erro (entra, mas vê 0)
  assert.equal(r.diretoria, 1);
  assert.equal(r.gestores, 2);
  assert.equal(r.aguardandoEmail.length, 1); // JOSÉ ÂNGELO ainda sem e-mail
  const txt = r.avisos.join('\n');
  assert.match(txt, /e-mail inválido "bruno-sem-arroba\.exemplo\.com"/);
  assert.match(txt, /perfil "CHEFE" não existe/);
  assert.match(txt, /equipe "Anna Gestora" não aparece/);
  assert.match(txt, /sem equipe/);
  assert.match(txt, /ana@exemplo\.com aparece em 2 linhas/);
});

test('o log grava data/hora com fuso válido (sem fuso o Apps Script real falha em silêncio)', () => {
  const a = novo();
  assert.equal(a.ctx.CONFIG.FUSO, 'America/Sao_Paulo');
  a.post({ acao: 'pedirCodigo', email: 'ninguem@exemplo.com' });
  const log = a.fn('SpreadsheetApp.openById', ID_ACESSOS).getSheetByName('LOG_ACESSOS');
  assert.ok(log && log._valores.length === 2, 'o log foi gravado');
  a.ctx.CONFIG.FUSO = undefined; // simula o defeito: o mock lança erro como o Google
  a.post({ acao: 'pedirCodigo', email: 'outro@exemplo.com' });
  assert.equal(log._valores.length, 2, 'sem fuso a gravação falha, e o teste acima é o que protege contra isso');
});

// ---------------------------------------------------------------- horas extras NÃO AUTORIZADAS (aba TOTAL HE)
const seg = (h, m = 0) => h * 3600 + m * 60;
const resumoNA = (r) => r.naoAutorizadas.pessoas.map((p) => [p.m, p.t, p.l]);

test('não autorizadas (Diretoria): soma por colaborador na semana, maior primeiro, sem misturar outras semanas', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  const r = a.post({ acao: 'naoAutorizadas', token: s.token, semana: '2112-2712' });
  assert.equal(r.ok, true);
  assert.equal(r.naoAutorizadas.disponivel, true);
  assert.deepEqual(resumoNA(r), [
    ['90002', seg(3), 1],          // BELTRANO
    ['90001', seg(2, 15), 2],      // FULANO: 1:30 + 0:45 (a de 14/12 e a de caixa diferente: só a de caixa diferente vale aqui)
    ['90003', seg(0, 30), 1],      // sem gestor localizado
    ['90004', seg(0, 20), 1]       // a de 0:00 em 28/12 não entra
  ]);
  assert.equal(r.naoAutorizadas.horas, seg(6, 5));
  assert.equal(r.naoAutorizadas.lancamentos, 5);
  const nomes = r.naoAutorizadas.pessoas.map((p) => p.n);
  assert.deepEqual(nomes, ['BELTRANO NA DOIS', 'FULANO NA UM', 'CICLANO NA TRES', 'DEUTRANO NA QUATRO']);
  assert.equal(r.naoAutorizadas.pessoas.find((p) => p.m === '90003').g, 'SEM GESTOR LOCALIZADO');
  // lançamentos autorizados (ruído) nunca entram
  assert.ok(r.naoAutorizadas.pessoas.every((p) => /^9000/.test(p.m)));
});

test('não autorizadas: cada semana mostra só os seus lançamentos', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  const ant = a.post({ acao: 'naoAutorizadas', token: s.token, semana: '1412-2012' });
  assert.deepEqual(resumoNA(ant), [['90001', seg(0, 10), 1]]);
});

test('não autorizadas (gestor): vê só a própria equipe', () => {
  const a = novo();
  const s = login(a, 'ana@exemplo.com');
  const r = a.post({ acao: 'naoAutorizadas', token: s.token, semana: '2112-2712' });
  assert.deepEqual(resumoNA(r), [['90001', seg(2, 15), 2], ['90004', seg(0, 20), 1]]);
  assert.ok(r.naoAutorizadas.pessoas.every((p) => p.g === 'ANA GESTORA'));
  assert.equal(r.naoAutorizadas.horas, seg(2, 35));
  const texto = JSON.stringify(r);
  assert.ok(!texto.includes('BELTRANO') && !texto.includes('CICLANO'), 'nada de outras equipes na resposta');
  const dois = login(a, 'duas@exemplo.com');   // ANA + BRUNO
  assert.equal(a.post({ acao: 'naoAutorizadas', token: dois.token, semana: '2112-2712' }).naoAutorizadas.pessoas.length, 3);
});

test('não autorizadas: semana na virada do ano usa o ano certo (e ignora o mesmo dia do ano anterior)', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  const r = a.post({ acao: 'naoAutorizadas', token: s.token });   // semana padrão = 28/12 a 03/01
  assert.equal(r.semana.id, '2812-0301');
  // 29/12/2026 (1:00) + 02/01/2027 (2:00) + "1/1/2027" (0:15). O de 01/01/2026 (9:00) fica de fora.
  assert.deepEqual(resumoNA(r), [['90005', seg(3, 15), 3]]);
});

test('não autorizadas: semana sem nenhum lançamento volta lista vazia (não é erro)', () => {
  const a = novo();
  const s = login(a, 'ana@exemplo.com');
  const bruno = login(a, 'duas@exemplo.com');
  const r = a.post({ acao: 'naoAutorizadas', token: s.token, semana: '1412-2012' });
  assert.equal(r.naoAutorizadas.disponivel, true);
  // Bruno só tem lançamento na semana 21-27; na de 14-20 a lista dele (ANA+BRUNO) tem só o da ANA
  assert.deepEqual(resumoNA(a.post({ acao: 'naoAutorizadas', token: bruno.token, semana: '1412-2012' })), [['90001', seg(0, 10), 1]]);
  const semNada = login(a, 'dira@exemplo.com');
  a.armazenamentoCache.clear();
  const planilha = a.fn('abrirBonificacao_');
  planilha.getSheetByName('TOTAL HE')._valores.splice(1);   // só o cabeçalho
  const vazio = a.post({ acao: 'naoAutorizadas', token: semNada.token, semana: '2112-2712' });
  assert.equal(vazio.naoAutorizadas.disponivel, true);
  assert.deepEqual(vazio.naoAutorizadas.pessoas, []);
  assert.equal(vazio.naoAutorizadas.horas, 0);
});

test('não autorizadas: se a aba TOTAL HE falhar, o painel semanal continua e o card avisa', () => {
  for (const estragar of [
    (planilha) => planilha.getSheets().splice(planilha.getSheets().findIndex((x) => x.getName() === 'TOTAL HE'), 1),   // aba sumiu
    (planilha) => { planilha.getSheetByName('TOTAL HE')._valores[0][9] = 'Outra coisa'; }                              // coluna Motivo sumiu
  ]) {
    const a = novo();
    const s = login(a, 'dira@exemplo.com');
    estragar(a.fn('abrirBonificacao_'));
    a.armazenamentoCache.clear();
    const r = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712' });
    assert.equal(r.ok, true, 'o painel semanal não pode cair por causa deste campo');
    assert.ok(r.kpis.colaboradores > 0);
    assert.deepEqual(r.naoAutorizadas, { pendente: true });
    const na = a.post({ acao: 'naoAutorizadas', token: s.token, semana: '2112-2712' });
    assert.equal(na.ok, true);
    assert.equal(na.naoAutorizadas.disponivel, false);
    assert.match(na.naoAutorizadas.mensagem, /horas não autorizadas/);
    assert.ok(!('pessoas' in na.naoAutorizadas));
    assert.ok(!/Aba não encontrada|Layout inesperado|TOTAL HE/.test(JSON.stringify(na)), 'sem detalhe técnico na resposta');
  }
});

test('não autorizadas: o painel semanal nunca espera pela TOTAL HE; ela é lida em UMA leitura só e fica em cache', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  a.armazenamentoCache.clear();
  const l0 = a.contadores.leituras;
  const sem = a.post({ acao: 'semanal', token: s.token, semana: '2112-2712' });
  const lSemanal = a.contadores.leituras - l0;
  assert.deepEqual(sem.naoAutorizadas, { pendente: true }, 'cache frio: o painel vai sem esperar');
  const abaHE = a.fn('abrirBonificacao_').getSheetByName('TOTAL HE');
  assert.ok(lSemanal <= 3, 'o painel só lê acessos + aba da semana: ' + lSemanal);
  const l1 = a.contadores.leituras;
  const na = a.post({ acao: 'naoAutorizadas', token: s.token, semana: '2112-2712' });
  assert.equal(na.naoAutorizadas.disponivel, true);
  assert.equal(a.contadores.leituras - l1, 2, 'cabeçalho + 1 leitura em bloco (não 1 por coluna)');
  // o que foi lido de uma vez é um retângulo contínuo (B..Q), nunca a aba inteira
  assert.ok(abaHE.getLastColumn() >= 17);
  const l2 = a.contadores.leituras;
  a.post({ acao: 'naoAutorizadas', token: s.token, semana: '1412-2012' });   // outra semana: tudo em cache
  assert.equal(a.contadores.leituras - l2, 0, 'outra semana não lê a TOTAL HE de novo');
  // agora o painel já leva o card junto, sem ler nada
  const l3 = a.contadores.leituras;
  const sem2 = a.post({ acao: 'semanal', token: s.token, semana: '1412-2012' });
  assert.equal(sem2.naoAutorizadas.disponivel, true);
  assert.deepEqual(resumoNA(sem2), [['90001', seg(0, 10), 1]]);
  assert.ok(a.contadores.leituras - l3 <= 1, 'só a aba da semana');
});

test('não autorizadas: "Atualizar" (forcar) devolve pendente no painel e a ação relê a TOTAL HE', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  a.post({ acao: 'naoAutorizadas', token: s.token, semana: '2112-2712' });
  const abaHE = a.fn('abrirBonificacao_').getSheetByName('TOTAL HE');
  const linha = new Array(22).fill(''); linha[1] = '90099'; linha[2] = 'NOVO NA'; linha[5] = '23/12/2026'; linha[6] = '1:00:00'; linha[9] = 'HORA EXTRA NÃO AUTORIZADA'; linha[16] = 'ANA GESTORA';
  abaHE._valores.push(linha);
  assert.equal(a.post({ acao: 'naoAutorizadas', token: s.token, semana: '2112-2712' }).naoAutorizadas.pessoas.some((p) => p.m === '90099'), false, 'cache vale por 2 min');
  a.avancar(16000);
  assert.deepEqual(a.post({ acao: 'semanal', token: s.token, semana: '2112-2712', forcar: true }).naoAutorizadas, { pendente: true });
  const novo2 = a.post({ acao: 'naoAutorizadas', token: s.token, semana: '2112-2712', forcar: true });
  assert.equal(novo2.naoAutorizadas.pessoas.some((p) => p.m === '90099'), true, 'o lançamento novo aparece');
});

test('naoAutorizadas: exige sessão, recorta por perfil e recusa semana desconhecida', () => {
  const a = novo();
  assert.equal(a.post({ acao: 'naoAutorizadas' }).erro, 'sessao_invalida');
  assert.equal(a.post({ acao: 'naoAutorizadas', token: 'qualquer.coisa' }).erro, 'sessao_invalida');
  const s = login(a, 'ana@exemplo.com');
  const r = a.post({ acao: 'naoAutorizadas', token: s.token, semana: '2112-2712' });
  assert.deepEqual(Object.keys(r).sort(), ['naoAutorizadas', 'ok', 'semana', 'v']);
  assert.ok(r.naoAutorizadas.pessoas.every((p) => p.g === 'ANA GESTORA'));
  assert.equal(a.post({ acao: 'naoAutorizadas', token: s.token, semana: '0101-0701' }).erro, 'semana_invalida');
  assert.equal(a.post({ acao: 'naoAutorizadas', token: s.token, semana: "'; DROP" }).ok, true, 'formato inválido cai na semana padrão');
});

// ---------------------------------------------------------------- pré-carga (tela de login) e painel junto do login
test('aquecer: aberto (sem login), não devolve dado nenhum e deixa o cache pronto', () => {
  const a = novo();
  const r = a.post({ acao: 'aquecer' });
  assert.deepEqual(Object.keys(r).sort(), ['ok', 'v']);
  assert.equal(r.ok, true);
  assert.ok(!JSON.stringify(r).match(/COLABORADOR|NA UM|GESTOR/), 'nada de dado na resposta');
  // depois da pré-carga, um pedido de dados não precisa abrir a planilha de bonificação nem reler nada
  const s = login(a, 'dira@exemplo.com');
  const aberturasAntes = a.contadores.aberturas[ID_BONIF] || 0, leiturasAntes = a.contadores.leituras;
  const painel = a.post({ acao: 'semanal', token: s.token });
  assert.equal(painel.ok, true);
  assert.equal((a.contadores.aberturas[ID_BONIF] || 0) - aberturasAntes, 0, 'planilha de bonificação nem foi aberta');
  assert.equal(a.contadores.leituras - leiturasAntes, 0, 'nenhuma leitura de planilha');
});

test('aquecer: no máximo 1 trabalho a cada 45 s (para todos juntos) e renova o cache velho', () => {
  const a = novo();
  a.post({ acao: 'aquecer' });
  const l1 = a.contadores.leituras;
  for (let i = 0; i < 20; i++) a.post({ acao: 'aquecer' });
  assert.equal(a.contadores.leituras, l1, 'chamadas seguidas não leem nada');
  a.avancar(46000);
  a.post({ acao: 'aquecer' });
  assert.equal(a.contadores.leituras, l1, 'com o cache ainda novo (46 s) não relê');
  a.avancar(46000);   // 92 s: cache (120 s) ainda vale, mas já passou de 60 s => renova antes de vencer
  a.post({ acao: 'aquecer' });
  assert.ok(a.contadores.leituras > l1, 'renovou');
  a.avancar(100000);  // 192 s do primeiro: sem a renovação o cache teria vencido aos 120 s
  assert.ok(a.fn('cacheGetLargo_', 'sem:2812-0301'), 'continua em cache graças à renovação');
});

test('aquecer: erro na planilha não vaza e não derruba', () => {
  const a = novo();
  a.propriedades.PLANILHA_BONIFICACAO_ID = 'ID_QUE_NAO_EXISTE';
  const r = a.post({ acao: 'aquecer' });
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r).sort(), ['ok', 'v']);
});

test('entrar já devolve o painel da semana padrão, igual ao pedido de dados e com o mesmo recorte', () => {
  const a = novo();
  a.post({ acao: 'pedirCodigo', email: 'ana@exemplo.com' });
  const e = a.post({ acao: 'entrar', email: 'ana@exemplo.com', codigo: codigoDoUltimoEmail(a) });
  assert.equal(e.ok, true);
  assert.equal(e.semanal.ok, true);
  assert.equal(e.semanal.semana.id, '2812-0301');
  const depois = a.post({ acao: 'semanal', token: e.token });
  delete depois.v;   // a versão só vai no nível de cima da resposta
  assert.deepEqual(e.semanal, depois);
  assert.ok(e.semanal.pessoas.every((p) => p.g === 'ANA GESTORA'), 'gestor só recebe a própria equipe também no login');
  assert.ok(!JSON.stringify(e.semanal).includes('BRUNO GESTOR'));
});

test('entrar depois da pré-carga já leva as horas não autorizadas; com o cache frio leva "pendente" (o site busca à parte)', () => {
  const quente = novo();
  quente.post({ acao: 'aquecer' });
  quente.post({ acao: 'pedirCodigo', email: 'ana@exemplo.com' });
  const e1 = quente.post({ acao: 'entrar', email: 'ana@exemplo.com', codigo: codigoDoUltimoEmail(quente) });
  assert.equal(e1.semanal.naoAutorizadas.disponivel, true);
  assert.ok(e1.semanal.naoAutorizadas.pessoas.every((p) => p.g === 'ANA GESTORA'), 'mesmo recorte do gestor');
  const frio = novo();
  frio.post({ acao: 'pedirCodigo', email: 'ana@exemplo.com' });
  const e2 = frio.post({ acao: 'entrar', email: 'ana@exemplo.com', codigo: codigoDoUltimoEmail(frio) });
  assert.deepEqual(e2.semanal.naoAutorizadas, { pendente: true });
  assert.equal(e2.semanal.ok, true);
});

test('entrar: se o painel não puder ser montado, o login funciona do mesmo jeito (o site busca depois)', () => {
  const a = novo();
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  a.propriedades.PLANILHA_BONIFICACAO_ID = 'ID_QUE_NAO_EXISTE';
  a.armazenamentoCache.clear();
  a.post({ acao: 'pedirCodigo', email: 'dira@exemplo.com' });
  const e = a.post({ acao: 'entrar', email: 'dira@exemplo.com', codigo: codigoDoUltimoEmail(a) });
  assert.equal(e.ok, true);
  assert.ok(e.token && e.usuario);
  assert.ok(!('semanal' in e));
});

test('lista de semanas em cache: aba nova aparece em até 2 min, ou na hora com "Atualizar"', () => {
  const a = novo();
  const s = login(a, 'dira@exemplo.com');
  assert.equal(a.post({ acao: 'semanal', token: s.token }).semanas.length, 3);
  a.fn('abrirBonificacao_').getSheets().push(a.criarAba('BONIFICAÇÃO SEMANAL 04/01 A 10/01', abaSemanal(DIAS(4), 9, 10)));
  assert.equal(a.post({ acao: 'semanal', token: s.token }).semanas.length, 3, 'ainda em cache');
  a.avancar(16000);
  assert.equal(a.post({ acao: 'semanal', token: s.token, forcar: true }).semanas.length, 4, '"Atualizar" enxerga a aba nova');
});
