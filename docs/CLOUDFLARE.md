# Hospedar o painel no Cloudflare Workers

O repositório já está preparado. Você só precisa importar o repositório do GitHub no painel da Cloudflare
(cerca de 5 minutos). **Nada muda para quem usa**: o login por código de e-mail, a API em Apps Script, as
planilhas e as regras de acesso continuam exatamente iguais. O GitHub Pages continua no ar em paralelo.

## O que já está pronto no repositório

| Arquivo | Para que serve |
|---|---|
| `wrangler.jsonc` | Diz à Cloudflare para publicar a pasta `site/` (só arquivos estáticos, sem código de servidor). Nome do projeto: **`painel-bonificacao`**. |
| `site/_headers` | Cabeçalhos de segurança de verdade: a mesma política (CSP) do `index.html`, mais `frame-ancestors 'none'`, `nosniff`, HSTS etc. O GitHub Pages ignora este arquivo. |
| `site/.assetsignore` | A demonstração (dados fictícios) **não** sobe para a Cloudflare, igual ao que já acontece no GitHub Pages. |
| `.node-version` | Versão do Node usada no build (22). |
| `tests/cloudflare.test.js` | Falha se alguém desalinhar essa configuração (nome, pasta, CSP, demonstração). |

O endereço da API continua em `site/config.js` e não depende do endereço do site (o Apps Script não restringe a origem).

## Passo a passo

1. Entre em <https://dash.cloudflare.com> e vá em **Workers & Pages**.
2. Clique em **Create application** e escolha **GitHub** (autorize a Cloudflare a ler o repositório
   `WFS-Controle/Visibilidade_bonifica-o`; se a organização exigir, um administrador do GitHub precisa aprovar o app).
3. Escolha o repositório e preencha:

   | Campo | Valor |
   |---|---|
   | **Project name** (nome do Worker) | `painel-bonificacao` (tem que ser exatamente igual ao `name` do `wrangler.jsonc`, senão o build falha) |
   | **Production branch** | `main` |
   | **Build command** | `npm test && npm run verificar` (roda os testes e a trava de produção antes de publicar; se der erro de ambiente, deixe em branco) |
   | **Deploy command** | `npx wrangler deploy` (já vem preenchido) |
   | **Root directory** | deixe em branco |

4. Clique em **Save and Deploy** e aguarde o build terminar.
5. Abra o endereço `https://painel-bonificacao.<subdomínio-da-sua-conta>.workers.dev` (aparece na tela do Worker).

## Como conferir

- A tela de login abre com a logo da WFS no tema claro.
- Entre com o e-mail da Diretoria: chega o código de 8 dígitos por e-mail, o painel abre e os números são os mesmos do endereço do GitHub Pages.
- Quem já usava o painel precisa **entrar de novo uma vez**: o navegador guarda a sessão por endereço, e o endereço é novo.
- Os gestores só precisam receber o link novo.

## Atualizações e logs

- Cada envio (push) para `main` publica sozinho na Cloudflare e no GitHub Pages.
- Para ver o build: Worker → **Deployments** → **View build history** (os logs ficam 90 dias).
- Outros ramos (branches) geram só uma prévia; a versão oficial é sempre a de `main`.

## Domínio da empresa (opcional)

Precisa do DNS do domínio na Cloudflare. Com ele: Worker → **Settings** → **Domains & Routes** → **Add** → **Custom domain**
(por exemplo `bonificacao.seudominio.com.br`). Depois de validar, envie o endereço novo aos gestores.

## Se algo não funcionar

| Sintoma | O que fazer |
|---|---|
| Build falha dizendo que o nome não confere | Renomeie o projeto na Cloudflare para `painel-bonificacao` (ou ajuste o `name` do `wrangler.jsonc` para o nome escolhido e atualize `tests/cloudflare.test.js`). |
| Build falha em `npm test` ou `npm run verificar` | Abra o log do build: o teste que falhou diz o motivo. Para publicar mesmo assim, deixe o **Build command** em branco. |
| Página abre mas o login não responde | A API fica no Google, não na Cloudflare: confira `API_URL` em `site/config.js` e se o Web App do Apps Script continua publicado para "Qualquer pessoa". |
| Quer voltar ao GitHub Pages | Nada a desfazer: ele nunca saiu do ar. Basta continuar usando o link antigo e desconectar o Worker na Cloudflare. |

## Segurança no Cloudflare

Os cabeçalhos de `site/_headers` valem para todas as páginas. A política de segurança (CSP) continua sem
`unsafe-inline`/`unsafe-eval` e só permite falar com o próprio site e com `script.google.com` (a API).
A Cloudflare também permite uma camada extra na frente do painel (Cloudflare Access), **não ativada** aqui para manter o acesso por e-mail como está.
