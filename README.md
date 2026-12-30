# Painel de Bonificação

Painel de acompanhamento das bonificações de horas extras, para a Diretoria e para os gestores.
Substitui os painéis de resumo que ficavam dentro do Apps Script da planilha, com visual novo,
acesso individual por e-mail e cada gestor vendo só a própria equipe.

| Quem | O que vê |
|---|---|
| **Diretoria** | Bonificação semanal de toda a operação. O painel de longo prazo (status de entregas por setor e turno) está pronto, porém **desligado** (`LONGO_PRAZO_ATIVO` em `Config.gs`) |
| **Gestor** | Bonificação semanal **somente da(s) equipe(s) dele** |

## Como funciona

```
 Colab (rotina de HE)  ──grava──►  Planilha de bonificação (Google Sheets)
                                            │  lê (somente leitura)
                                            ▼
   Gestor/Diretoria ──► Site (GitHub Pages ou Cloudflare Workers) ──► API (Google Apps Script)
        │                  só HTML/CSS/JS          • valida o código enviado por e-mail
        │                  nenhum dado guardado    • confere a lista de acessos
        └── e-mail com código de 8 dígitos ◄────── • devolve só o que o perfil pode ver
```

**O fluxo de atualização não mudou:** rodou o Colab, a planilha é atualizada, e o painel mostra o novo
valor na próxima abertura (ou ao clicar em *Atualizar*; a leitura fica em cache por até 2 minutos).
Não há token do GitHub no Colab nem credencial extra: a API lê a planilha com a conta de quem a publicou.

**Carregamento mais rápido:** enquanto a pessoa está na tela de login, o site pede à API para deixar os dados já em
cache (`aquecer`, que **não devolve dado nenhum**), e o próprio login já traz o painel da semana. Quando existe alguém na
tela de login, ao entrar tudo aparece de uma vez; se ninguém abriu o site nos últimos minutos, a primeira carga ainda lê a planilha.

**Horas extras não autorizadas:** a leitura da aba `TOTAL HE` (~47 mil linhas) é a parte mais lenta (~7 s com o cache frio), por isso o painel
nunca espera por ela: se já está em cache vai junto; se não, o painel abre e o card é preenchido logo depois (ação `naoAutorizadas`).
O painel semanal tem um card (matrícula, nome, gestor e horas) com os lançamentos da aba
`TOTAL HE` cujo motivo é *HORA EXTRA NÃO AUTORIZADA*, na semana escolhida. Essas horas **não entram** nos totais do painel
(a planilha semanal já as exclui). O gestor vê só a própria equipe; a Diretoria vê tudo.

- O **site** (`site/`) é estático e **não guarda nenhum dado**. Tudo que aparece vem da API depois do login.
- A **API** (`apps-script/`) roda no Google, só **lê** a planilha e nunca grava nela.
  Grava apenas um registro de acessos (quem entrou e quando) na planilha de acessos.
- A **lista de acessos** é uma planilha à parte, com e-mail, perfil e equipe de cada pessoa.

## Segurança em resumo

- Quem tem o link **não vê nada** sem um código enviado ao e-mail cadastrado (8 dígitos, 10 min, uso único).
- Limites de pedidos (5 por hora por e-mail, 60 por hora no total) e de tentativas, com bloqueio temporário; resposta igual para e-mail autorizado ou não, inclusive o aviso de limite de pedidos.
- Sessão de 12 h assinada no servidor. **Tirar o e-mail da lista derruba o acesso na hora.**
- Gestor recebe **apenas os dados da própria equipe** (o filtro é feito no servidor, não no navegador).
- Registro de acessos (log) na planilha de acessos; nenhum código ou token é gravado.
- Site sem bibliotecas externas, com política de segurança (CSP) e sem injeção de HTML.

Detalhes, limites e recomendações (LGPD): [`docs/SEGURANCA.md`](docs/SEGURANCA.md).

## Estrutura

```
site/          Site estático (publicado no GitHub Pages e, opcionalmente, no Cloudflare Workers)
apps-script/   API: Config, Util, Auth, Dados, Api (.gs) + appsscript.json
tests/         Testes automatizados (88), gerador de dados de demonstração e trava de publicação
docs/          Guia de configuração, guia do Cloudflare, segurança e modelo da lista de acessos
.github/       Publicação automática no GitHub Pages
wrangler.jsonc Configuração do Cloudflare Workers (só arquivos estáticos da pasta site/)
```

### Hospedagem no Cloudflare Workers (opcional)

O repositório já está pronto para o Cloudflare: `wrangler.jsonc` (aponta para `site/`), `site/_headers` (cabeçalhos de
segurança) e `site/.assetsignore` (a demonstração não sobe). Nada muda no site, no login nem na API; o GitHub Pages
continua funcionando em paralelo. Passo a passo: [`docs/CLOUDFLARE.md`](docs/CLOUDFLARE.md).

### Identidade visual

- O tema **claro** é o padrão (mesmo com o sistema em modo escuro); o escuro é opcional pelo botão do topo e fica guardado no navegador.
- A cor da marca é o vermelho da logo WFS (`#EE2537`); as cores ficam nas variáveis do início de `site/assets/css/style.css`.
- Logo e símbolo: `site/assets/img/logo-wfs.png` e `marca-wfs.png` (favicon: `site/favicon.png`). Para trocar a logo, substitua esses arquivos mantendo os nomes; o bloco da marca está em `site/assets/js/marca.js`.
- Os dados de horas extras vêm do Nexti (lidos da planilha); o aviso aparece sob o título e no rodapé.

## Primeiros passos

Siga o [`docs/GUIA-CONFIGURACAO.md`](docs/GUIA-CONFIGURACAO.md) (cerca de 20 minutos, sem programar).

## Desenvolvimento

```bash
npm test            # 88 testes (login, e-mail do código, bloqueios, filtro por equipe, cálculos, horas não autorizadas, pré-carga)
npm run demo        # regenera site/demo/dados.json com dados FICTÍCIOS
npm run verificar   # trava de publicação (a mesma do GitHub Actions)
```

Para ver o visual sem API: em `site/config.js` use `DEMO_PERMITIDO: true`, sirva a pasta `site/`
(`python3 -m http.server -d site`) e abra `http://localhost:8000/?demo`
(e-mail com "diretoria" ou "gestor" e código `12345678`). **Volte para `false` antes de publicar** —
a trava de publicação recusa o deploy se estiver `true`.

> Os testes e a demonstração usam apenas dados fictícios. **Nunca** coloque dados reais da planilha neste repositório.
