'use strict';
/**
 * Gera site/demo/dados.json: respostas REAIS da API (o mesmo código do Apps Script),
 * alimentadas com dados FICTÍCIOS. Serve para revisar o visual do site (?demo) sem
 * tocar em dados verdadeiros. Uso: node tests/gerar-demo.js
 */
const fs = require('fs');
const path = require('path');
const { criarAmbiente } = require('./harness');

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mulberry32(20261229);
const pick = (v) => v[Math.floor(rnd() * v.length)];
const PRIMEIROS = ['MARIA', 'JOSE', 'ANA', 'LUCAS', 'JULIANA', 'CARLOS', 'FERNANDA', 'RAFAEL', 'PATRICIA', 'BRUNO', 'CAMILA', 'DIEGO', 'LETICIA', 'THIAGO', 'AMANDA', 'GABRIEL', 'VANESSA', 'FELIPE', 'LARISSA', 'RODRIGO', 'BEATRIZ', 'MARCELO', 'DANIELA', 'ANDRE'];
const SOBRENOMES = ['SILVA', 'SOUZA', 'OLIVEIRA', 'SANTOS', 'LIMA', 'PEREIRA', 'COSTA', 'RIBEIRO', 'ALVES', 'MARTINS', 'ROCHA', 'NUNES', 'MOURA', 'CARDOSO', 'TEIXEIRA', 'BARROS', 'FREITAS', 'MENDES'];
const nome = () => `${pick(PRIMEIROS)} ${pick(SOBRENOMES)} ${pick(SOBRENOMES)}`;
const hms = (s) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:00`;

const GESTORES = [['Helena Prado', 0.30], ['Otávio Ramos', 0.26], ['Lúcia Matos', 0.20], ['Caio Brandão', 0.14], ['Sofia Duarte', 0.07], ['Renan Azevedo', 0.03]];
const gestorSorteado = () => { let x = rnd(), a = 0; for (const [g, p] of GESTORES) { a += p; if (x < a) return g.toUpperCase(); } return GESTORES[0][0].toUpperCase(); };

function semana(inicioDia, mes, qtd, intensidade) {
  const rot = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((d, i) => `${String(inicioDia + i).padStart(2, '0')}/${d}.`);
  const linhas = [['Qtde', 'Matricula', 'Nome', 'Gestor', ...rot, 'Total', 'DADOS DE PAGAMENTO']];
  for (let i = 1; i <= qtd; i++) {
    const g = gestorSorteado();
    const prop = Math.min(0.9, intensidade * (0.55 + rnd() * 0.9) * (g.startsWith('HELENA') ? 1.4 : 1));
    const dias = rot.map(() => (rnd() < prop ? 1200 + Math.floor(rnd() * 15) * 900 : 0));
    const tot = dias.reduce((a, b) => a + b, 0);
    if (!tot) { i--; continue; }
    linhas.push([String(i), String(90000 + i * 7), nome(), g, ...dias.map((d) => (d ? hms(d) : '-')), hms(tot), '']);
  }
  return linhas;
}

function longoPrazo(qtd) {
  const SETORES = [['ESTEIRA', 0.28, 0.9], ['RAMPA NARROW', 0.26, 0.96], ['SEGURANÇA', 0.19, 0.99], ['LIMPEZA', 0.15, 0.85], ['PASSAGEIROS', 0.08, 1], ['RAMPA WIDE', 0.04, 1]];
  const linhas = [['Qtde', 'Matricula', 'Nome', 'Setor', 'Turno', 'Total', 'TERMO', 'AÇÃO', '', 'HORAS NAO AUTORIZADAS', 'SETOR']];
  for (let i = 1; i <= qtd; i++) {
    let x = rnd(), a = 0, setor = SETORES[0];
    for (const s of SETORES) { a += s[1]; if (x < a) { setor = s; break; } }
    const turno = pick(['T1', 'T2', 'T2', 'T3', 'T3', 'T4', 'T4']);
    const seg = (20 + Math.floor(rnd() * 70)) * 3600 + Math.floor(rnd() * 4) * 900;
    const assinado = setor[0] === 'ESTEIRA' && turno === 'T4' ? false : rnd() < setor[2];
    linhas.push([String(i), String(70000 + i * 3), nome(), setor[0], turno, hms(seg), assinado ? 'ASSINADO' : 'PENDENTE', '', '', '-', setor[0]]);
  }
  return linhas;
}

const amb = criarAmbiente();
amb.ctx.CONFIG.LONGO_PRAZO_ATIVO = true; // só para GERAR os dados do painel de longo prazo; o site os serve apenas com ?demo&longo
const aba = amb.criarAba.bind(amb);
amb.criarPlanilha('B', 'DEMO', [
  aba('NOVA BONIFICAÇÃO 04/12 - 31/01', longoPrazo(180)),
  aba('BONIFICAÇÃO SEMANAL 14/12 A 20/12', semana(14, 12, 520, 0.42)),
  aba('BONIFICAÇÃO SEMANAL 21/12 A 27/12', semana(21, 12, 560, 0.40))
]);
amb.criarPlanilha('A', 'ACESSOS', [aba('ACESSOS', [
  ['Nome', 'E-mail', 'Perfil', 'Gestor', 'Ativo'],
  ['Marina Diretora', 'diretoria@demo.exemplo', 'DIRETORIA', '', 'SIM'],
  ['Helena Prado', 'gestor@demo.exemplo', 'GESTOR', 'Helena Prado', 'SIM']
])]);
Object.assign(amb.propriedades, { PLANILHA_BONIFICACAO_ID: 'B', PLANILHA_ACESSOS_ID: 'A', SEGREDO_SESSAO: 'x'.repeat(64) });

function entrar(email) {
  amb.post({ acao: 'pedirCodigo', email });
  const m = /Código de confirmação: (\d+)-(\d+)/.exec(amb.saidaEmails[amb.saidaEmails.length - 1].body);
  return amb.post({ acao: 'entrar', email, codigo: m[1] + m[2] });
}
const dir = entrar('diretoria@demo.exemplo'), ges = entrar('gestor@demo.exemplo');
const saida = { usuarios: { DIRETORIA: dir.usuario, GESTOR: ges.usuario }, semanal: { DIRETORIA: {}, GESTOR: {} }, diretoria: null };
for (const id of ['1412-2012', '2112-2712']) {
  saida.semanal.DIRETORIA[id] = amb.post({ acao: 'semanal', token: dir.token, semana: id });
  saida.semanal.GESTOR[id] = amb.post({ acao: 'semanal', token: ges.token, semana: id });
}
saida.diretoria = amb.post({ acao: 'diretoria', token: dir.token });
const destino = path.join(__dirname, '..', 'site', 'demo', 'dados.json');
fs.writeFileSync(destino, JSON.stringify(saida));
console.log('Gerado', destino, (fs.statSync(destino).size / 1024).toFixed(0) + ' KB');
