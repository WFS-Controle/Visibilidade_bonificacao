# Segurança, limites e LGPD

## O que o painel protege

| Risco | Como é tratado |
|---|---|
| Alguém abre o link do site sem ter acesso | O site é só a tela de login; **os dados só saem da API com sessão válida** |
| Adivinhar o e-mail de quem tem acesso | Resposta idêntica para e-mail autorizado ou não; nada é enviado a quem não está na lista |
| Adivinhar o código | 8 dígitos, 5 tentativas por código, 3 códigos esgotados na hora = e-mail bloqueado por 1 h; comparação em tempo constante |
| Reutilizar ou guardar um código | Uso único; 10 min de validade; só um hash (HMAC) fica no cache |
| Roubar/forjar sessão | Token assinado com segredo do servidor (HMAC-SHA256); 12 h; adulterar invalida |
| Pessoa que saiu continuar com acesso | A lista é consultada **a cada chamada**: remover/desativar derruba a sessão em até 1 min |
| Gestor ver outra equipe | Filtro no **servidor**; os dados de outras equipes nem chegam ao navegador |
| Gestor abrir o painel da Diretoria | Recusado no servidor (`sem_permissao`) |
| Qualquer pessoa pedir o painel de longo prazo enquanto está desligado | Recusado no servidor para todos (`painel_indisponivel`); a aba nem é lida |
| Ler abas arbitrárias da planilha | O site só pede uma "semana" (padrão `dd/mm-dd/mm`); o servidor só lê abas que seguem o padrão de bonificação |
| Esgotar a cota de e-mails | Limite por e-mail (5/h) e global (60/h) |
| Usar a pré-carga (`aquecer`, aberta antes do login) para ler dados ou sobrecarregar | Não devolve nenhum dado (só `ok`), no máximo uma execução a cada 45 s no servidor e sem efeito sobre a planilha; erros nunca são repassados |
| Gestor ver horas não autorizadas de outra equipe | O recorte é feito no **servidor**, pelo gestor da própria aba `TOTAL HE`; a lista de outras equipes não chega ao navegador |
| XSS / injeção no site | Todo texto da planilha entra por `textContent`; CSP sem scripts/estilos inline nem recursos externos; CSV protegido contra injeção de fórmula |
| Vazar dados no repositório | O repositório não tem dados nem IDs de planilha (ficam nas Propriedades do script); `.gitignore` bloqueia CSV/XLSX; a trava de publicação recusa configuração insegura |

Todos esses pontos têm teste automatizado (`npm test`) — inclusive verificando que o teste **falha** quando a proteção é removida.

## Limites (o que o desenho não resolve)

1. **O e-mail é o elo mais fraco.** Quem controla a caixa de e-mail recebe o código. E-mail pessoal sem
   verificação em duas etapas é mais frágil que o corporativo. Recomendação: exigir 2FA nas contas usadas e,
   quando existir e-mail corporativo, migrar a lista para ele.
2. **Quem tem acesso pode copiar.** O painel permite copiar/exportar para facilitar o trabalho dos gestores;
   prints e arquivos baixados saem do controle do sistema. Se a política não permitir, remova os botões
   *Copiar* e *Exportar CSV* (`site/assets/js/semanal.js` e `diretoria.js`).
3. **Sem 2º fator além do e-mail**, e sem bloqueio por IP (o Apps Script não expõe o IP). Os limites são por e-mail e globais.
4. **O cache de contadores é "melhor esforço"** (serviço de cache do Google): em casos raros um contador pode ser zerado antes da hora.
5. **Dependência da conta dona do script.** A API roda como essa conta (lê as planilhas e envia os e-mails).
   Se ela perder o acesso, o painel para. Use uma conta estável da área e ative a verificação em duas etapas nela.
6. **O site (GitHub Pages ou Cloudflare Workers) é público.** Qualquer pessoa abre a tela de login, mas ela não contém dados.
   O repositório pode ser privado se o plano da organização permitir Pages privado; não há segredo no código.
   No Cloudflare (`docs/CLOUDFLARE.md`) o site sai com cabeçalhos de segurança reais (`site/_headers`), inclusive
   `frame-ancestors 'none'`, que impede abrir o painel dentro de outro site.

## LGPD (pontos para alinhar com jurídico/TI)

- São dados pessoais de ~1.850 colaboradores (nome, matrícula, horas). Definir a **base legal** e a finalidade (gestão da bonificação).
- **Minimização:** gestor vê só a própria equipe; Diretoria vê tudo.
- **Rastreabilidade:** a aba `LOG_ACESSOS` registra quem entrou e quando (não registra código nem token). Definir por quanto tempo guardar e quem revisa.
- **Revisão periódica** da lista de acessos (sugestão: mensal, e sempre que alguém mudar de função ou sair).
- Confirmar com TI/jurídico se **e-mail pessoal** é aceito como identidade de acesso.

## Pontos em aberto na migração (confirmar com o painel antigo)

- **Horas do longo prazo:** o painel antigo mostrou `22155:54h`; somando a coluna *Total* da planilha o novo painel
  calcula `22059:54h` — diferença de **exatamente 96:00h**. Há 12 pessoas com `Total = "-"` (7 com termo assinado e 5 pendentes);
  12 × 8:00h = 96:00h, o que sugere que o painel antigo atribui 8h a essas linhas (hipótese, ainda não confirmada). Se essa for a regra,
  informe e ela é incluída; enquanto isso o novo painel usa a soma literal da coluna *Total*.
- **Coluna de setor** do painel da Diretoria (D ou K): veja `OCORRENCIA_COLUNA_SETOR` em `Config.gs`.
