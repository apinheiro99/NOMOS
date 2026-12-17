# NOMOS Dogfood Runbook — transitório

Este arquivo é **memória operacional estável**, não estado de execução. **Taiga é a única verdade do trabalho vivo** e `architecture.md` é a verdade arquitetural. Se houver conflito, este runbook perde.

## Regra de autoridade

- Estado atual de Task/Story, owner, Request, Validation, handoff, bloqueio, prioridade e próxima ação vivem **somente no Taiga/NOMOS**.
- O runbook registra apenas regras de operação reutilizáveis: papéis, gates, sequência de execução, convenções e limites.
- Nunca registrar aqui estado corrente, commits pendentes, backlog ou ponto de retomada.
- Markdown auxiliar é staging descartável: conclusão durável vai para `architecture.md`; trabalho vira card.
- Antes de agir, GPT/Claude relêem o estado vivo; memória/chat nunca substituem isso.

## Papéis atuais

- GPT: administrador operacional; planeja, cria/ordena cards, publica Blueprints, move trabalho, valida, corrige, integra Git/CI/CD e fecha Done. Antes de liberar Task, faz a descoberta cara e entrega Blueprint fechado o suficiente para Claude implementar, não investigar do zero.
- Claude Code: executor; trabalha somente nas Tasks atribuídas/In Progress e devolve Execution Handoff em Validation. Não administra workflow/permissões e não faz merge/tag/deploy em main.
- Product Owner (Andre): Human Decision e decisões de produto/arquitetura que realmente exigem humano.

## Loop canônico

1. GPT lê o estado vivo e seleciona até `maxActiveTasks` Tasks independentes.
2. GPT parte da branch de trabalho acumuladora, cria branch curta da Task e publica Implementation/Correction Blueprint. Worktree não é fluxo normal.
3. GPT move To Do → In Progress; o workflow entrega ao executor.
4. Executor recebe wake-up/ponteiro ou faz polling fallback, relê o contexto autoritativo e executa.
5. Executor commita na branch curta e move para Validation com Execution Handoff.
6. GPT revisa código, testes, arquitetura e evidência; devolve correção ou aprova.
7. Se aprovada, GPT mergeia a branch curta na branch de trabalho, remove a branch curta e mantém a Task em `Validation` até o gate integrado.
8. Ao consolidar o lote, GPT roda gates integrados, mergeia/pusha para `main`, acompanha pipeline/tag/deploy exigidos e **só então** fecha `Done` para as Tasks incluídas.

## Regras de continuidade

- Não usar prompts externos como segunda fonte de execução.
- Necessidade confirmada vira card; não criar backlog paralelo em Markdown.
- Feature branch valida; `main` gera release/deploy.
- O tamanho do lote de push é operacional: por padrão pode consolidar até 3 aprovadas, mas PO/GPT podem fechar antes por risco, urgência ou fim de sessão. `maxActiveTasks` limita WIP ativo e **não** define tamanho do lote de integração.
- Notificação/wake-up carrega somente ponteiro. Enquanto o wake E2E não estiver comprovado, polling explícito é fallback; texto de notificação nunca é ordem autoritativa.
- Worktrees são exceção para concorrência real de checkout.
- `.mjs` é tooling transitório; capability permanente migra para TypeScript tipado.
- Um owner por responsabilidade; nada operacional hardcoded quando configurável.
- GPT gasta contexto/pesquisa para reduzir descoberta do Claude. Claude usa Request quando houver lacuna real.
- Modelo/effort de execução ficam no artefato/handoff da Task, nunca só em memória/chat.

## Comando mínimo do executor

`Execute as tasks atribuídas a você.`

## Webhook do Taiga

O webhook é **entrada observacional para mudanças externas no Taiga**, não segunda autoridade do workflow. O loop interno NOMOS pode nascer diretamente de uma transition confirmada; evento externo exige releitura do estado vivo antes de qualquer decisão.

O receptor é `POST /taiga-webhook` (JSON, até 1 MiB) e grava em `NOMOS_WEBHOOK_DIR`, caminho absoluto fora da aplicação. Sem a variável responde 503.

- `raw/<hora>-<uuid>.json`: corpo exato de cada entrega; 204 somente depois da persistência.
- `events/<sha256>.json`: significado normalizado de corpo conhecido, deduplicado.
- `unknown/<sha256>.json`: formato desconhecido para revisão.

Na stack, o volume fica em `/var/lib/nomos/webhooks`. Logs registram metadata, nunca conteúdo.

Prova com Taiga real: registrar o webhook do projeto, mover uma Task e confirmar novo `raw/` + `events/`. Captura sozinha não prova o loop de wake-up.

## Templates

Editar somente em `templates/`; `npm run build -w @nomos/shared` valida e regenera. Mudar um template não altera workflow nem preset já gravados.

## Descrição de cards

Create de Task/Story exige descrição no contrato de `templates/`; update valida só quando envia `description`. Recusado: seção faltando, extra, repetida, fora de ordem, vazia ou título sem negrito (nada é reparado). Bulk create de Task/Story não existe: use o create unitário. Erros listam o que corrigir.
