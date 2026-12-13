# NOMOS Dogfood Runbook — transitório

Este arquivo é **memória operacional estável**, não estado de execução. **Taiga é a única verdade do trabalho vivo** e `architecture.md` é a verdade arquitetural. Se houver conflito, este runbook perde.

## Regra de autoridade

- Estado atual de Task/Story, owner, Request, Validation, handoff, bloqueio, prioridade e próxima ação vivem **somente no Taiga/NOMOS**.
- O runbook registra apenas regras de operação reutilizáveis: papéis, gates, sequência de execução, convenções e limites.
- Nunca registrar aqui “Task X está em Validation”, “wave Y está em andamento”, commits pendentes, ponto de retomada, backlog ou lista de trabalho atual.
- Markdown auxiliar pode ser usado como **staging descartável** para raciocínio/auditoria. Assim que a conclusão virar necessidade, decisão ou trabalho, ela deve ser materializada no Taiga/NOMOS e o staging não vira segunda fonte de verdade.
- Antes de agir, GPT/Claude sempre relêem o estado vivo pelo NOMOS/Taiga; memória, chat e arquivos auxiliares nunca substituem isso.

## Papéis atuais

- GPT: administrador operacional do NOMOS; planeja, cria/ordena cards, administra permissões, publica Blueprints, move trabalho, valida, corrige, integra Git/CI/CD e fecha Done. **Antes de liberar uma Task para Claude, GPT faz a descoberta cara:** lê código, arquitetura, estado vivo, dependências e histórico; consulta RAG e internet quando agregarem evidência; reproduz o baseline quando possível; fecha problem model, owners, arquivos/funções exatos, mudança proposta, riscos/traps, testes fail-first/focados e prova externa. O Blueprint deve deixar para Claude principalmente implementação, não investigação aberta.
- Claude Code: executor; trabalha somente nas Tasks atribuídas/In Progress e devolve Execution Handoff em Validation. Não administra workflow/permissões e não faz merge/tag/deploy em main. Ao terminar uma Task, registra o handoff no card e para: não mantém diário de execução em Markdown.
- Product Owner (Andre): Human Decision e decisões de produto/arquitetura que realmente exigem humano.

## Loop canônico

1. GPT lê o estado vivo e seleciona até `maxActiveTasks` Tasks independentes.
2. GPT parte da branch de trabalho acumuladora, cria uma branch curta da Task e publica Implementation/Correction Blueprint completo. Não usa worktree para o fluxo normal.
3. GPT move To Do → In Progress; o workflow entrega ao executor.
4. Executor recebe apenas o wake-up/ponteiro e executa as Tasks atribuídas.
5. Executor commita na branch e move para Validation com Execution Handoff.
6. GPT revisa código, testes, arquitetura e evidência; devolve correção ou aprova.
7. GPT integra a wave, valida o conjunto, faz um único merge/push consolidado para `main` e acompanha pipeline/tag/deploy.
8. GPT fecha Done, mergeia a branch da Task de volta na branch de trabalho e remove a branch curta.

## Regras de continuidade

- Não usar prompts externos como segunda fonte de execução.
- Não criar plano Markdown de backlog; necessidade confirmada vira card no Taiga.
- Feature branch valida; `main` gera release/deploy.
- O fluxo normal acumula até 3 Tasks aprovadas em uma única **branch de trabalho**. Para cada Task: criar branch curta a partir da branch de trabalho, executar/validar, mergear de volta e apagar a branch curta. Depois da terceira Task, rodar um gate integrado curto e mergear a branch de trabalho na `main`; então há um único push/release/deploy.
- Bridge/notificação carrega somente ponteiro.
- Worktrees não fazem parte do fluxo normal. Usar somente se houver necessidade excepcional de concorrência real. Branches curtas de Task são apagadas após merge na branch de trabalho.
- `.mjs` é tooling transitório; capability permanente migra para TypeScript tipado.
- Um owner por responsabilidade; nada operacional hardcoded quando configurável.
- GPT gasta contexto/pesquisa para reduzir descoberta do Claude. Claude usa Request quando houver lacuna real.
- Modelo/effort de execução devem estar escritos no artefato/handoff da Task; nunca depender de memória, chat externo ou configuração implícita.

## Comando mínimo do executor

`Execute as tasks atribuídas a você.`

## Webhook do Taiga

O receptor é `POST /taiga-webhook` (JSON, até 1 MiB) e grava em `NOMOS_WEBHOOK_DIR`, um caminho absoluto fora da aplicação. Sem a variável ele responde 503; não há caminho padrão.

- `raw/<hora>-<uuid>.json`: o corpo exato de cada entrega. O 204 só sai depois dele.
- `events/<sha256>.json`: o significado de um corpo conhecido, uma vez só, mesmo com reentrega.
- `unknown/<sha256>.json`: formato que o NOMOS não conhece, para revisão.

Nada é apagado. Na stack, o diretório é o volume `webhooks`, em `/var/lib/nomos/webhooks`: `docker exec <stack>-server ls /var/lib/nomos/webhooks/raw`. O log traz só `taiga-webhook <resultado> status= bytes=`, nunca o conteúdo.

Prova com Taiga real: criar o webhook do projeto para `<endereço do NOMOS>/taiga-webhook`, mover uma Task e conferir o arquivo novo em `raw/` e em `events/`.
