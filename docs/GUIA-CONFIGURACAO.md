# Guia de configuração (passo a passo)

Tempo estimado: ~15 minutos. Não precisa programar: é copiar, colar e clicar.
Você vai usar **a conta Google que é dona das planilhas** (ela também envia os e-mails de código).

## Parte 1 — API no Apps Script

1. Acesse <https://script.google.com> → **Novo projeto**. Nome: `Painel de Bonificação - API`.
   *(É um projeto novo e separado; o projeto antigo "Bonificação - Painéis de Resumo" não é alterado.)*
2. Crie 5 arquivos de script (**+ → Script**) com estes nomes e cole o conteúdo de cada arquivo da pasta
   `apps-script/` do repositório: `Config`, `Util`, `Auth`, `Dados`, `Api`.
   O `Código.gs` que vem vazio pode ser apagado.
3. Engrenagem **Configurações do projeto** → marque **Mostrar arquivo de manifesto "appsscript.json"**.
   Volte ao editor e substitua o conteúdo de `appsscript.json` pelo do repositório.
4. Em `Config.gs`, cole **apenas o ID da planilha de bonificação** em `PLANILHA_BONIFICACAO_ID`
   (o trecho da URL entre `/d/` e `/edit`). Deixe o resto como está.
5. Escolha a função **`instalar`** na barra superior e clique em **Executar**.
   O Google pedirá permissão (ler e criar planilhas, enviar e-mail). Em *Avançado → Acessar … (não seguro)*:
   isso é normal em projeto próprio. O `instalar` faz tudo sozinho:
   - cria a planilha **Painel de Bonificação - ACESSOS** no seu Drive;
   - coloca nela uma linha para cada gestor encontrado nas últimas semanas (nome já preenchido, e-mail vazio);
   - mostra no log o endereço (`enderecoAcessos`) dessa planilha.

   Pode executar de novo quando quiser: ele não duplica nem apaga nada.

## Parte 2 — Preencher os e-mails (a única parte manual)

1. Abra a planilha de acessos (endereço no log do `instalar`, ou no seu Drive). **Não compartilhe**
   com ninguém além de quem administra os acessos.
2. Na aba `ACESSOS`, **digite o e-mail de cada gestor na coluna E-mail** (pode ser o pessoal).
   Nome, Perfil, Gestor e Ativo já vêm preenchidos. A aba `COMO PREENCHER` repete estas regras.
   - Para a **Diretoria**: crie uma linha nova, escolha `DIRETORIA` em Perfil e deixe Gestor em branco.
   - Quem cuida de mais de uma equipe: nomes separados por `;` na coluna Gestor.
   - Para tirar alguém: `Ativo = NÃO` ou apague a linha.
3. No Apps Script, execute **`verificarAcessos`**. O log diz quantas pessoas já conseguem entrar e
   avisa se algum e-mail é inválido ou se algum nome de equipe não confere com a planilha de bonificação.
4. **Implantar → Nova implantação → tipo App da Web**:
   - *Executar como:* **Eu**
   - *Quem tem acesso:* **Qualquer pessoa**
   - **Implantar** e copie a URL (termina em `/exec`).

   > "Qualquer pessoa" só significa que o endereço responde. **Nenhum dado sai sem o código do e-mail.**
5. Teste: abra a URL no navegador. Deve aparecer `{"ok":true,"servico":"painel-bonificacao-api",...}`.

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
| **Ver horas não autorizadas** | Vêm da aba `TOTAL HE` (coluna *Motivo* = `HORA EXTRA NÃO AUTORIZADA`, datas em `dd/mm/aaaa`, coluna *Gestor*). Aparecem no card **Horas extras não autorizadas** da semana escolhida (o card pode aparecer 5 a 10 s depois do painel quando ninguém abriu o site há alguns minutos); não somam nos totais do painel. Se a aba `TOTAL HE` mudar de nome ou de colunas, o card avisa que não conseguiu carregar e o resto do painel segue normal (nome em `Config.gs → ABA_TOTAL_HE`). |
| **Nova semana** | Crie a aba `BONIFICAÇÃO SEMANAL dd/mm A dd/mm`. Ela aparece sozinha no seletor (a mais recente abre primeiro). O nome precisa seguir esse padrão. |
| **Ligar o painel de longo prazo (Diretoria)** | Está **desligado**. Para ligar: `Config.gs → LONGO_PRAZO_ATIVO: true` e criar **nova versão** da implantação. Só a Diretoria o recebe. Antes, confira os itens da lista abaixo. |
| **Nova campanha de longo prazo** | A aba que começa com `NOVA BONIFICAÇÃO` e tem a data de início mais recente é usada. Para fixar uma: *Configurações do projeto → Propriedades do script →* `ABA_LONGO_PRAZO` = nome exato da aba. |
| **Liberar um gestor** | Digite o e-mail na linha dele em `ACESSOS` (ou crie uma linha). Vale em até 1 minuto. Rode `verificarAcessos` para conferir. |
| **Gestor novo na planilha semanal** | Rode `instalar` de novo: ele acrescenta a linha do gestor novo (sem e-mail) na lista de acessos. |
| **Tirar um acesso** | `Ativo = NÃO` (ou apague a linha). A sessão dele cai em até 1 minuto. |
| **Ver quem acessou** | Aba `LOG_ACESSOS` (criada sozinha na planilha de acessos). |
| **Derrubar todas as sessões** | No Apps Script, execute `revogarSessoes`. |
| **Atualizar o código da API** | Cole o código novo → **Implantar → Gerenciar implantações → ✏️ → Versão: Nova versão → Implantar**. A URL continua a mesma. |
| **Atualizar o site** | Salve no `main`; publica sozinho. |

## Confirmações recomendadas antes de liberar para os gestores

- [ ] *(só ao ligar o longo prazo)* **Setor do painel da Diretoria:** a aba de longo prazo tem duas colunas `SETOR` (D e K).
      `Config.gs → OCORRENCIA_COLUNA_SETOR`: `1` usa a coluna D, `2` usa a K. Compare a matriz com o painel antigo.
- [ ] *(só ao ligar o longo prazo)* **Horas do longo prazo:** confira o total "Horas no período" com o painel antigo
      (ver `docs/SEGURANCA.md`, seção *Pontos em aberto*).
- [ ] **Equipes:** o nome em `ACESSOS → Gestor` precisa ser igual ao da planilha; teste entrando como um gestor.
- [ ] **Segurança:** leia `docs/SEGURANCA.md` e valide com TI/jurídico o uso de e-mail pessoal.

## Problemas comuns

| Sintoma | O que verificar |
|---|---|
| *Não chegou o código* | Caixa de spam; e-mail está em `ACESSOS` e ativo; cota diária de envio (≈100/dia em Gmail comum, ≈1.500 em Workspace). Se o site avisar que foram pedidos "códigos demais nesta hora", o limite é de 5 pedidos por hora por e-mail (a hora recomeça a cada pedido aceito; ajuste em `CONFIG.PEDIDOS_MAX_POR_HORA`); use o código mais recente (vale 10 min) ou espere. Cada pedido conta, inclusive o de um e-mail que ainda não estava na lista. A aba `LOG_ACESSOS` mostra o resultado de cada pedido (`ENVIADO`, `NAO_AUTORIZADO`, `LIMITE_EMAIL`...). Com `ENVIADO` o e-mail saiu do Gmail remetente (confira a pasta *Enviados* dele: um e-mail devolvido gera aviso do Mailer-Daemon); se mesmo assim não aparece na caixa do destinatário, o filtro de segurança da empresa (spam/quarentena) o está desviando. O assunto do e-mail não leva o código (v1.2.1) justamente para evitar isso, mas a solução definitiva é a TI **liberar o remetente** (o Gmail que roda a API) e, se possível, usar um remetente corporativo. |
| *Sessão expirou* | Normal após 12 h, ou depois de `revogarSessoes`. Entre de novo. |
| *"A resposta demorou demais"* | A primeira leitura de uma planilha grande pode levar alguns segundos. Clique em **Atualizar**. |
| *Erro ao carregar os dados* | No Apps Script, abra **Execuções** e veja a mensagem. Causa comum: cabeçalho de coluna alterado na planilha. |
| *Gestor vê "nenhum colaborador"* | O nome em `ACESSOS → Gestor` não é igual ao da coluna Gestor da semana. Rode `verificarAcessos`: ele aponta a linha. |
| *Mudei o código e nada mudou* | Faltou criar **nova versão** na implantação (Parte 4). |
