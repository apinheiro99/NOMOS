# NOMOS Dogfood Runbook — transitório

Este arquivo é **memória operacional estável**, não estado de execução. **Taiga é a única verdade do trabalho vivo** e `architecture.md` é a verdade arquitetural. Se houver conflito, este runbook perde.

## Regra de autoridade

- Estado atual de Task/Story, owner, Request, Validation, handoff, bloqueio, prioridade e próxima ação vivem **somente no Taiga/NOMOS**.
- O runbook registra apenas regras de operação reutilizáveis: papéis, gates, sequência de execução, convenções e limites.
- Nunca registrar aqui estado corrente, commits pendentes, backlog ou ponto de retomada.
- Markdown auxiliar é staging descartável: conclusão durável vai para `architecture.md`; trabalho vira card.
- Antes de agir, GPT/Claude relêem o estado vivo; memória/chat nunca substituem isso.

## Papéis atuais

- GPT: administrador operacional; planeja, cria/ordena cards, prepara o conteúdo dos artefatos, solicita transitions ao NOMOS, valida, corrige, integra Git/CI/CD e solicita o fechamento em Done. Para propriedades governadas, GPT nunca contorna o admission boundary nem escreve/move diretamente no Taiga; o NOMOS valida o WorkflowVersion ativo e executa pelo Connector. Antes de liberar Task, faz a descoberta cara e entrega Blueprint fechado o suficiente para Claude implementar, não investigar do zero.
- Claude Code: executor; trabalha somente nas Tasks atribuídas/In Progress e fornece o conteúdo do Execution Handoff ao solicitar a transition para Validation pelo NOMOS. Não administra workflow/permissões, não faz mutação governada direta no Taiga e não faz merge/tag/deploy em main.
- Product Owner (Andre): Human Decision e decisões de produto/arquitetura que realmente exigem humano.

## Loop canônico

1. GPT lê o estado vivo e seleciona até `maxActiveTasks` Tasks independentes.
2. GPT parte da branch guarda-chuva da Story, cria branch curta da Task quando conveniente e prepara o Implementation/Correction Blueprint. Worktree não é fluxo normal.
3. GPT solicita a transition To Do → In Progress ao NOMOS com o conteúdo do artefato exigido; o WorkflowVersion ativo valida guards/artifact/effects e o Connector aplica a mutação autorizada.
4. Executor recebe wake-up/ponteiro ou faz polling fallback, relê o contexto autoritativo e executa.
5. Executor commita na branch curta e solicita a transition para Validation ao NOMOS com o Execution Handoff exigido.
6. GPT revisa código, testes, arquitetura e evidência; solicita correção ou aprovação pela transition governada correspondente.
7. Se aprovada, GPT integra a branch curta na branch da Story, remove a branch curta e fecha a Task após validação.
8. Ao concluir a Story, GPT roda gates integrados e integra a branch da Story na main; push/deploy somente conforme autorização.

## Regras de continuidade

- Não usar prompts externos como segunda fonte de execução.
- Necessidade confirmada vira card; não criar backlog paralelo em Markdown.
- Operação direta do Connector só é legítima para propriedades não governadas pelo Workflow ativo. Se `mutates_properties` intersectar `governed_properties`, o admission boundary deve negar o bypass.
- Fila de Stories é circular: a primeira Story é a próxima unidade de trabalho; quando concluída e integrada, move para abaixo da última Story da Sprint, expondo a próxima sem criar backlog paralelo.
- Feature branch valida; `main` gera release/deploy.
- A Story é a unidade de integração; branches por Task são opcionais. `maxActiveTasks` limita WIP ativo e **não** define tamanho do lote de integração.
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

### GitLab — teste de entrega de webhook (2026-12-16)

No GitLab self-managed, projeto `nomos/nomos` → Settings → Webhooks: webhook temporário `NOMOS - GitLab Test`, destino `http://<host-interno>:8800/taiga-webhook`, trigger **Pipeline events**. O teste na UI retornou **HTTP 204**. Isto comprova aceite/persistência pelo receptor atual (que responde 204 após gravar `raw/`), mas **não** integração semântica com eventos GitLab: payload não reconhecido pelo parser Taiga segue para `unknown/`. Inspeção direta concluída via SSH REACH `docker-prod-01` (conexão habilitada): no container `nomos-server`, arquivo `raw/2026-12-17T04-21-27-633Z-8ce3f89e-aa35-468b-90ce-225c179d23c2.json` e correspondente `unknown/8e14565e6cba0c44f8db359078f8a1991b12d17a78806983af9d079519da1748.json`. Payload verificado: `object_kind=pipeline`, projeto `nomos/nomos`, `object_attributes.status=success`, SHA `e8f34403ae3bdc1b17bbea092ac3568de17f0d94` (Task #109).

Para habilitar a saída do GitLab à rede local, foi marcada **Admin → Settings → Network → Outbound requests → Allow requests to the local network from webhooks and integrations**. A entrada `<host-interno>:8800` na allowlist **já existia** antes dessa alteração e, isoladamente, não permitia a execução; antes, o teste retornava `URL is blocked: Requests to the local network are not allowed`. Essa liberação é global para webhooks/integrations e deve ser revisada por segurança após o experimento. O teste temporário sem autenticação específica do GitLab não deve ser tratado como integração de produção.

## Consulta RAG

- Regra operacional padrão para pesquisa técnica: formular a consulta **em inglês**, como pergunta conceitual completa, descrevendo **problema + comportamento esperado + restrição técnica**.
- Evitar consultas formadas só por IDs internos, nomes de Tasks ou palavras-chave soltas; quando houver `#<ref>`, traduzir o problema para conceitos técnicos pesquisáveis.
- Usar `top_k=10` como padrão. O adaptive top-k pode devolver menos resultados; aumentar o limite só quando houver necessidade explícita de ampliar cobertura.
- Priorizar qualidade da formulação da query antes de alterar configuração, ranking ou corpus do RAG.
- Exemplo: `How should TDD verify asynchronous retry, bounded backoff and idempotency using deterministic time without flaky sleeps?`

## Gate de handoff

- Antes de To Do ou Request para In Progress, GPT confere board vivo, main local e SHA exato da base da Story/Task. A base deve incorporar main atual; verificar ancestralidade. Derivar e validar todos os insumos contra esse mesmo SHA. Entregar arquivos completos, nomes, formatos, contratos, testes e decisões antes de liberar.

## Templates

Editar somente em `templates/` (Markdown) e `defaults/` (sementes JSON de bootstrap); `npm run build -w @nomos/shared` valida e regenera. Mudar um template não altera workflow nem preset já gravados.

## Descrição de cards

Create de Task/Story exige descrição no contrato de `templates/`; update valida só quando envia `description`. Recusado: seção faltando, extra, repetida, fora de ordem, vazia ou título sem negrito (nada é reparado). Bulk create de Task/Story não existe: use o create unitário. Erros listam o que corrigir.

Verificação ponta a ponta (staging): `npm run test:staging` roda `tests/staging/mcp.ts`, que cria o próprio projeto de teste, e o subteste "descriptions follow their contracts" cria e apaga só os cards que ele mesmo criou (Story e Task válidas, releitura igual ao enviado, recusas sem alterar o Taiga, update sem `description` intacto, bulk recusado, workflow igual antes e depois). Local, sem Taiga: `npm test -w @nomos/server` (precisa de `DATABASE_URL`; sem ela os testes de banco são ignorados em silêncio, confira `skipped`). Sem as variáveis de staging o E2E não roda; nunca apontar para o Taiga de produção.
