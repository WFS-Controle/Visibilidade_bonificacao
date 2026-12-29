/* MODO DEMONSTRAÇÃO (só com DEMO_PERMITIDO=true e ?demo na URL).
 * Responde como a API, com dados FICTÍCIOS de demo/dados.json (gerado por tests/gerar-demo.js). */
let cache = null;
const carregar = async () => cache || (cache = await (await fetch('demo/dados.json', { cache: 'no-store' })).json());
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
// O painel de longo prazo vem desligado (como em produção). Para ver o visual dele na demonstração: ?demo&longo
const longoLigado = () => new URLSearchParams(location.search).has('longo');
const usuarioDemo = (d, perfil) => {
  const u = Object.assign({}, d.usuarios[perfil]);
  u.paineis = perfil === 'DIRETORIA' && longoLigado() ? ['semanal', 'diretoria'] : ['semanal'];
  return u;
};
const perfilDoToken = (t) => (String(t).startsWith('demo-DIRETORIA') ? 'DIRETORIA' : String(t).startsWith('demo-GESTOR') ? 'GESTOR' : null);

export async function chamarDemo(c) {
  const d = await carregar();
  await espera(350);
  if (c.acao === 'pedirCodigo') return { ok: true, mensagem: 'Se este e-mail estiver autorizado, enviamos um código de acesso. Ele vale por 10 minutos.' };
  if (c.acao === 'entrar') {
    if (String(c.codigo).replace(/\D/g, '') !== '12345678') return { ok: false, erro: 'codigo_invalido', mensagem: 'Código inválido ou expirado. Peça um novo código.' };
    const perfil = /gestor/i.test(c.email) ? 'GESTOR' : 'DIRETORIA';
    return { ok: true, token: 'demo-' + perfil, expiraEm: Date.now() + 12 * 3600e3, usuario: usuarioDemo(d, perfil) };
  }
  const perfil = perfilDoToken(c.token);
  if (!perfil) return { ok: false, erro: 'sessao_invalida', mensagem: 'Sua sessão expirou. Entre novamente.' };
  if (c.acao === 'perfil') return { ok: true, usuario: usuarioDemo(d, perfil) };
  const fresco = (o) => Object.assign({}, o, { lidoEm: Date.now() - 2 * 60000 });
  if (c.acao === 'semanal') {
    const ids = Object.keys(d.semanal[perfil]);
    return fresco(d.semanal[perfil][c.semana] || d.semanal[perfil][ids[ids.length - 1]]);
  }
  if (c.acao === 'diretoria' && !longoLigado()) return { ok: false, erro: 'painel_indisponivel', mensagem: 'Este painel não está habilitado no momento.' };
  if (c.acao === 'diretoria') return perfil === 'DIRETORIA' ? fresco(d.diretoria) : { ok: false, erro: 'sem_permissao', mensagem: 'Este painel é restrito à Diretoria.' };
  return { ok: false, erro: 'acao_invalida' };
}
