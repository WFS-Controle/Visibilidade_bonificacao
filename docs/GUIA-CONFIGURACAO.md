# Guia de configuração (passo a passo)

Tempo estimado: ~20 minutos. Não precisa programar: é copiar, colar e clicar.
Você vai usar **a conta Google que é dona das planilhas** (ela também envia os e-mails de código).

## Parte 1 — Planilha de acessos (quem pode entrar)

1. No Google Drive: **Novo → Planilhas Google**. Nome sugerido: `Painel Bonificação - Acessos`.
2. Renomeie a aba para exatamente **`ACESSOS`**.
3. Na linha 1, escreva os cabeçalhos (ou importe `docs/modelo-acessos.csv`):

   | Nome | E-mail | Perfil | Gestor | Ativo |
   |---|---|---|---|---|
   | Fulano Diretor | fulano@exemplo.com | DIRETORIA | | SIM |
   | Ciclana Gestora | ciclana@exemplo.com | GESTOR | NOME COMO NA PLANILHA | SIM |

   - **Perfil:** `DIRETORIA` (vê tudo) ou `GESTOR` (vê só a equipe).
   - **Gestor:** o nome **como aparece na coluna Gestor da bonificação semanal** (acento e maiúscula não importam).
     Para mais de uma equipe, separe com ponto e vírgula: `GESTOR UM; GESTOR DOIS`.
     Um GESTOR sem equipe preenchida não consegue entrar.
   - **Ativo:** `SIM` ou `NÃO` (em branco conta como SIM).
4. **Não compartilhe** esta planilha com ninguém além de quem administra os acessos.
5. Anote dois IDs (o trecho da URL entre `/d/` e `/edit`): o desta planilha de acessos e o da
   planilha de bonificação.

## Parte 2 — API no Apps Script

1. Acesse <https://script.google.com> → **Novo projeto**. Nome: `Painel de Bonificação - API`.
   *(É um projeto novo e separado; o projeto antigo "Bonificação - Painéis de Resumo" não é alterado.)*
2. Crie 5 arquivos de script (**+ → Script**) com estes nomes e cole o conteúdo de cada arquivo da pasta
   `apps-script/` do repositório: `Config`, `Util`, `Auth`, `Dados`, `Api`.
   O `Código.gs` que vem vazio pode ser apagado.
3. Engrenagem **Configurações do projeto** → marque **Mostrar arquivo de manifesto "appsscript.json"**.
   Volte ao editor e substitua o conteúdo de `appsscript.json` pelo do repositório.
4. Em `Config.gs`, preencha `INSTALACAO` com os dois IDs anotados na Parte 1.
5. Escolha a função **`instalar`** na barra superior e clique em **Executar**.
   O Google pedirá permissão (ler planilhas e enviar e-mail). Em *Avançado → Acessar … (não seguro)*:
   isso é normal em projeto próprio. No log deve aparecer algo como
   `{"bonificacao":"BONIFICAÇÃO ...","semanas":2,"acessos":"...","abaAcessos":true,...}`.
6. **Implantar → Nova implantação → tipo App da Web**:
   - *Executar como:* **Eu**
   - *Quem tem acesso:* **Qualquer pessoa**
   - **Implantar** e copie a URL (termina em `/exec`).

   > "Qualquer pessoa" só significa que o endereço responde. **Nenhum dado sai sem o código do e-mail.**
7. Teste: abra a URL no navegador. Deve aparecer `{"ok":true,"servico":"painel-bonificacao-api",...}`.

## Parte 3 — Site no GitHub

1. No repositório, edite `site/config.js` e cole a URL em `API_URL` (mantenha `DEMO_PERMITIDO: false`).
2. No GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Ao salvar no `main`, a aba **Actions** executa *Publicar site*: roda os testes, confere a
   configuração e publica. (Também dá para rodar manualmente em **Run workflow**.)
4. O endereço fica em `https://<organização>.github.io/<repositório>/`.
5. **Teste de ponta a ponta:** abra o endereço → digite um e-mail da lista → confira o e-mail →
   digite o código → o painel abre.

## Parte 4 — Dia a dia

| Quero… | Como |
|---|---|
| **Atualizar os números** | Rode o Colab como sempre. O painel lê a planilha: abre com os dados novos (cache de até 2 min) ou use **Atualizar**. |
| **Nova semana** | Crie a aba `BONIFICAÇÃO SEMANAL dd/mm A dd/mm`. Ela aparece sozinha no seletor (a mais recente abre primeiro). O nome precisa seguir esse padrão. |
| **Nova campanha de longo prazo** | A aba que começa com `NOVA BONIFICAÇÃO` e tem a data de início mais recente é usada. Para fixar uma: *Configurações do projeto → Propriedades do script →* `ABA_LONGO_PRAZO` = nome exato da aba. |
| **Liberar um gestor** | Nova linha em `ACESSOS`. Vale em até 1 minuto. |
| **Tirar um acesso** | `Ativo = NÃO` (ou apague a linha). A sessão dele cai em até 1 minuto. |
| **Ver quem acessou** | Aba `LOG_ACESSOS` (criada sozinha na planilha de acessos). |
| **Derrubar todas as sessões** | No Apps Script, execute `revogarSessoes`. |
| **Atualizar o código da API** | Cole o código novo → **Implantar → Gerenciar implantações → ✏️ → Versão: Nova versão → Implantar**. A URL continua a mesma. |
| **Atualizar o site** | Salve no `main`; publica sozinho. |

## Confirmações recomendadas antes de liberar para os gestores

- [ ] **Setor do painel da Diretoria:** a aba de longo prazo tem duas colunas `SETOR` (D e K).
      `Config.gs → OCORRENCIA_COLUNA_SETOR`: `1` usa a coluna D, `2` usa a K. Compare a matriz com o painel antigo.
- [ ] **Horas do longo prazo:** confira o total "Horas no período" com o painel antigo
      (ver `docs/SEGURANCA.md`, seção *Pontos em aberto*).
- [ ] **Equipes:** o nome em `ACESSOS → Gestor` precisa ser igual ao da planilha; teste entrando como um gestor.
- [ ] **Segurança:** leia `docs/SEGURANCA.md` e valide com TI/jurídico o uso de e-mail pessoal.

## Problemas comuns

| Sintoma | O que verificar |
|---|---|
| *Não chegou o código* | Caixa de spam; e-mail está em `ACESSOS` e ativo; limite de 3 códigos por hora; cota diária de envio (≈100/dia em Gmail comum, ≈1.500 em Workspace). |
| *Sessão expirou* | Normal após 12 h, ou depois de `revogarSessoes`. Entre de novo. |
| *"A resposta demorou demais"* | A primeira leitura de uma planilha grande pode levar alguns segundos. Clique em **Atualizar**. |
| *Erro ao carregar os dados* | No Apps Script, abra **Execuções** e veja a mensagem. Causa comum: cabeçalho de coluna alterado na planilha. |
| *Gestor vê "nenhum colaborador"* | O nome em `ACESSOS → Gestor` não é igual ao da coluna Gestor da semana. |
| *Mudei o código e nada mudou* | Faltou criar **nova versão** na implantação (Parte 4). |
