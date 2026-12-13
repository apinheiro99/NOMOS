# NOMOS Dogfood Runbook — transitório

Este arquivo existe apenas para continuidade entre chats enquanto o próprio NOMOS ainda não materializa todo o contexto operacional. **Taiga continua sendo a verdade do trabalho e `architecture.md` a verdade arquitetural.** Se houver conflito, este runbook perde.

## Papéis atuais

- GPT: administrador operacional do NOMOS; planeja, cria/ordena cards, administra permissões, publica Blueprints, move trabalho, valida, corrige, integra Git/CI/CD e fecha Done. **Antes de liberar uma Task para Claude, GPT faz a descoberta cara:** lê código, arquitetura, estado vivo, dependências e histórico; consulta RAG e internet quando agregarem evidência; reproduz o baseline quando possível; fecha o problem model, owners, arquivos/funções exatos, mudança proposta, riscos/traps, testes fail-first/focados e prova externa. O Blueprint deve deixar para Claude principalmente implementação, não investigação aberta.
- Claude: executor; trabalha somente nas Tasks atribuídas/In Progress e devolve Execution Handoff em Validation. Não administra workflow/permissões e não faz merge/tag/deploy em main.
- Product Owner (Andre): Human Decision e decisões de produto/arquitetura que realmente exigem humano.

## Loop canônico

1. GPT lê estado vivo e seleciona até `maxActiveTasks` independentes.
2. GPT prepara branch/worktree e publica Implementation/Correction Blueprint completo, no padrão REACH: baseline verificado, causa/modelo do problema, owners atuais/corretos/proibidos, arquivos/funções/interfaces exatos, passos de implementação, dependências, riscos/traps, matriz de testes, prova externa e stop condition. Blueprint genérico é insuficiente.
3. GPT move To Do -> In Progress; workflow entrega ao executor.
4. Executor recebe apenas o wake-up/ponteiro e executa as Tasks atribuídas.
5. Executor commita na branch e move para Validation com Execution Handoff.
6. GPT revisa código, testes, arquitetura e CI; devolve correção ou aprova.
7. GPT integra, faz push de main e acompanha pipeline/tag/deploy.
8. GPT fecha Done e remove worktree/branch quando seguro.

## Regras de continuidade

- Não usar prompts externos como segunda fonte de execução.
- Não criar plano Markdown de backlog; necessidade confirmada vira card no Taiga.
- Feature branch valida; main gera release/deploy.
- Cada wave usa no máximo 3 Tasks independentes. Cada Task trabalha em branch/worktree próprio; GPT integra as três na branch da wave, resolve conflitos e valida o conjunto. `main` recebe apenas a integração consolidada da wave, não commits incrementais de Task/admin durante a execução.
- Bridge/notificação carrega somente ponteiro.
- Worktree/branch são isolamentos transitórios; limpar após integração.
- `.mjs` é tooling transitório; capability permanente migra para TypeScript tipado.
- Um owner por responsabilidade; nada operacional hardcoded quando configurável.
- Economia de executor é regra: GPT gasta contexto/pesquisa para reduzir descoberta do Claude. Claude não deve ser usado como pesquisador arquitetural por padrão; quando houver lacuna real, ele usa Request e GPT responde no card.
- Modelo/effort de execução devem estar escritos no artefato/handoff da Task; nunca depender de memória, chat externo ou configuração implícita.

## Comando mínimo do executor

`Execute as tasks atribuídas a você.`

## Pendência para o próximo ciclo

- UI em produção deve detectar nova versão/deploy e atualizar automaticamente sem exigir refresh manual do navegador. Transformar em Task antes de implementar.

## Ponto de retomada transitório

Sempre revalidar no Taiga antes de agir; este bloco é apenas continuidade entre chats.

- Wave #26/#28/#45/#46/#47/#50/#55/#59 consolidada em `gpt/validation-wave-20261212-v2`, já incorporando `origin/main`.
- Migrations consolidadas e ordenadas: `0015_execution_item_type.sql`, `0016_template_applications.sql`, `0017_notifications.sql`.
- Gates locais consolidados: build, typecheck e lint verdes; core 53/53; server 125/125 com PostgreSQL e 0 skipped; repository 48/48; release 7/7; package OK; UI/Playwright 39/39 via imagem oficial.
- #28 round 2 integrado: promoção de Story devida é recuperada antes de movimentos e após settlement; Task reaberta impede promoção; não há timer nem tabela/fila nova.
- Receiver `/taiga-webhook` está no conjunto integrado e o teste HTTP passa, mas a prova de payload real Taiga -> NOMOS continua pendente: o último TXT observado era apenas o smoke `{"smoke":"nomos-dev-dns"}`.
- Antes de fechar a wave em Done: publicar em `main`, acompanhar pipeline/tag/deploy, criar/ativar versão do workflow com Story States + routing novo, executar as provas reais necessárias no Taiga (#28/#46 e webhook) e só então fechar cards/limpar branches e worktrees.
- Depois da wave, criar a Task da atualização automática da UI após novo deploy/build.
