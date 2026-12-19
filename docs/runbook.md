# NOMOS Dogfood Runbook — transitório

Este arquivo é o **procedimento operacional provisório que supre lacunas de orquestração do NOMOS enquanto seus gates e automações não estiverem comprovadamente funcionando ponta a ponta**. Não é estado de execução nem substitui as regras técnicas do NOMOS: **Taiga é a única verdade do trabalho vivo** e `architecture.md` é a verdade arquitetural. Se houver conflito, prevalecem essas autoridades.

## Regra de autoridade

- Estado atual de Task/Story, owner, Request, Validation, handoff, bloqueio, prioridade e próxima ação vivem **somente no Taiga/NOMOS**.
- O runbook registra apenas regras de operação reutilizáveis: papéis, gates, sequência de execução, convenções e limites.
- Nunca registrar aqui estado corrente, commits pendentes, backlog ou ponto de retomada.
- Markdown auxiliar é staging descartável: conclusão durável vai para `architecture.md`; trabalho vira card.
- Antes de agir, GPT/Claude relêem o estado vivo; memória/chat nunca substituem isso.
- Ao ouvir **“lê o runbook”**, GPT relê este arquivo inteiro, confere estado vivo no Taiga/NOMOS e estado Git/GitLab, identifica a etapa e os gates pendentes e retoma sem pedir ao usuário que repita o processo.
- Este runbook **supre manualmente a coordenação que o NOMOS ainda não automatiza**; não autoriza contornar o NOMOS, inventar estados, fabricar evidências ou tratar um gate não comprovado como verde. Registrar aqui regras reutilizáveis; pendências específicas ficam no card.

## Papéis atuais

- GPT: administrador operacional; planeja, cria/ordena cards, prepara o conteúdo dos artefatos, solicita transitions ao NOMOS, valida, corrige, integra Git/CI/CD e solicita o fechamento em Done. Para propriedades governadas, GPT nunca contorna o admission boundary nem escreve/move diretamente no Taiga; o NOMOS valida o WorkflowVersion ativo e executa pelo Connector. Antes de liberar Task, faz a descoberta cara e entrega Blueprint fechado o suficiente para Claude implementar, não investigar do zero.
- Claude Code: executor de código; só recebe Task quando existe implementação concreta de código a realizar. Auditoria, investigação, descoberta, validação e decisão sem mudança de código são responsabilidade do GPT e não geram handoff ao Claude. Trabalha somente nas Tasks atribuídas/In Progress e fornece o conteúdo do Execution Handoff ao solicitar a transition para Validation pelo NOMOS. Não administra workflow/permissões, não faz mutação governada direta no Taiga e não faz merge/tag/deploy em main.
- Product Owner (Andre): Human Decision e decisões de produto/arquitetura que realmente exigem humano.

## Loop canônico — Story, Task e GitLab

1. GPT relê o estado vivo e seleciona até `maxActiveTasks` Tasks independentes. Ao iniciar a Story, cria sua branch guarda-chuva a partir da `main` válida, publica-a e abre imediatamente um Merge Request **Story → main**; o MR permanece aberto durante todas as Tasks. Se a branch ainda não tiver diferença, preparar o MR assim que o GitLab permitir, sem criar commit artificial nem fazer merge antecipado.
2. Antes de To Do → In Progress, GPT conclui pesquisa, inventário de arquivos, contratos, insumos, decisões e plano TDD, valida a base SHA e entrega o Implementation/Correction Blueprint pelo NOMOS. Claude implementa, não faz descoberta em aberto. Branches curtas por Task são opcionais; worktrees não são fluxo normal.
3. Claude implementa na branch da Story (ou branch curta, se autorizada), sem administrar Git/commits/pushes, e solicita Validation pelo NOMOS com Execution Handoff.
4. GPT revisa código, escopo, contratos, regressões e evidências. Correção substancial volta a In Progress com Correction Blueprint; correção pequena e objetiva pode ser feita pelo GPT.
5. Após aprovação técnica, GPT integra alterações da Task à branch da Story, faz os commits necessários e **um push**, e acompanha o pipeline GitLab da branch. Testes locais não substituem o pipeline.
6. Pipeline vermelho: GPT corrige problema pequeno e revalida, ou devolve problema substancial ao Claude. Pipeline verde: SHA validado; **não criar commit/push adicional só para fechar a Task**. GPT solicita Validation → Done pelo NOMOS e inicia a próxima Task.
7. Ao concluir a última Task, o SHA final verde habilita o MR da Story para integração condicionado aos gates do GitLab. O MR não é integrado durante Tasks intermediárias. O projeto está configurado com `merge_method=merge` e `squash_option=never`: a integração cria um **merge commit** em `main`; portanto o SHA de `main` é novo e não é o mesmo SHA da ponta da Story. A Story vai para Done pelo gate aplicável.
8. `main` é protegida: sem push direto; integração somente por MR com pipeline verde e discussões resolvidas. O GitLab remove a source branch após o merge. A pipeline da Story valida a ponta da Story; a pipeline de `main` executa o fluxo de entrega sobre o **merge commit** resultante (tag → build/release → staging → staging gate/E2E → production), conforme CI configurada.

**Regra central:** a ponta da Story deve estar verde antes da integração; como o GitLab usa merge commit, a promoção produz um novo SHA em `main`. GPT responde por Git, MR, CI e integração; Claude somente pela implementação e evidência de execução.

## Regras de continuidade

- Não usar prompts externos como segunda fonte de execução.
- Necessidade confirmada vira card; não criar backlog paralelo em Markdown.
- Operação direta do Connector só é legítima para propriedades não governadas pelo Workflow ativo. Se `mutates_properties` intersectar `governed_properties`, o admission boundary deve negar o bypass.
- Fila de Stories é circular: a primeira Story é a próxima unidade de trabalho; quando concluída e integrada, move para abaixo da última Story da Sprint, expondo a próxima sem criar backlog paralelo.
- Feature branch valida; `main` gera release/deploy.
- A Story é a unidade de integração; branches por Task são opcionais. `maxActiveTasks` limita WIP ativo e **não** define tamanho do lote de integração. Commits e push ficam sob responsabilidade do GPT, não do executor.
- Notificação/wake-up carrega somente ponteiro. Enquanto o wake E2E não estiver comprovado, polling explícito é fallback; texto de notificação nunca é ordem autoritativa.
- Worktrees são exceção para concorrência real de checkout.
- `.mjs` é tooling transitório; capability permanente migra para TypeScript tipado.
- Um owner por responsabilidade; nada operacional hardcoded quando configurável.
- GPT gasta contexto/pesquisa para reduzir descoberta do Claude. Claude usa Request somente quando surgir lacuna real que não podia ser resolvida no handoff.
- **Git sem surpresa:** não fazer commit, push de alterações ou merge sem autorização explícita; manter alterações pendentes na branch da Story para o próximo commit autorizado. Criar/publicar o envelope vazio da Story não autoriza commit artificial.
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
- GPT identifica previamente caminhos e símbolos de código/testes/configuração, consumidores, dependências, interfaces, contratos versionados, fixtures, comportamento observado/esperado, riscos e casos TDD RED/GREEN com comandos verificáveis. O Claude recebe implementação delimitada, não uma investigação.
- **Pergunta obrigatória antes do handoff:** “Claude precisará abrir Request por falta de informação que GPT poderia ter levantado?” Se sim ou sem evidência para responder não, GPT conclui o levantamento antes da transição. Se não há mudança demonstrada para implementar, não criar handoff fictício.
- Template novo não altera o WorkflowVersion já persistido: confirmar o artefato e os gates do workflow vivo antes de alegar enforcement automático.

## Templates

Editar somente em `templates/` (Markdown) e `defaults/` (sementes JSON de bootstrap); `npm run build -w @nomos/shared` valida e regenera. Mudar um template não altera workflow nem preset já gravados.

## Descrição de cards

Create de Task/Story exige descrição no contrato de `templates/`; update valida só quando envia `description`. Recusado: seção faltando, extra, repetida, fora de ordem, vazia ou título sem negrito (nada é reparado). Bulk create de Task/Story não existe: use o create unitário. Erros listam o que corrigir.

Verificação ponta a ponta (staging): `npm run test:staging` roda `tests/staging/mcp.ts`, que cria o próprio projeto de teste, e o subteste "descriptions follow their contracts" cria e apaga só os cards que ele mesmo criou (Story e Task válidas, releitura igual ao enviado, recusas sem alterar o Taiga, update sem `description` intacto, bulk recusado, workflow igual antes e depois). Local, sem Taiga: `npm test -w @nomos/server` (precisa de `DATABASE_URL`; sem ela os testes de banco são ignorados em silêncio, confira `skipped`). Sem as variáveis de staging o E2E não roda; nunca apontar para o Taiga de produção.

## Dogfooding contínuo dos templates

Todos os templates usados pelo NOMOS participam de melhoria contínua, não apenas Task Description e Implementation Blueprint. O objetivo é entregar contratos generalistas, completos e verificáveis, reduzir descoberta e Requests evitáveis, sem adicionar regras específicas de uma Task.

- GPT lê o template e o WorkflowVersion ativo antes de preparar cada handoff; investiga código, testes, contratos, dados e decisões, consulta RAG e fontes externas quando relevantes, e entrega insumos e plano TDD executáveis.
- ClaudeCode implementa e prepara In Progress → Validation usando o Execution Handoff de referência `templates/in_progress-validation-v1.2.0.md`; o contrato efetivamente ativo no NOMOS sempre prevalece. Registrar RED, GREEN, REFACTOR, testes finais, evidências e limitações, sem inventar resultados.
- No próprio card, ao solicitar Validation, Claude registra propostas de melhoria de qualquer template utilizado: lacuna observada, impacto concreto, mudança generalizável sugerida e critérios de aceitação; ou registra ausência de melhoria material.
- GPT, na Validation, revisa implementação e propostas separadamente. Se houver ganho geral, cria nova versão do template (por exemplo 1.4.2 → 1.4.3), valida e governa sua ativação. Não modificar versões históricas nem adaptar o contrato excessivamente a um único caso.
- Até a Task #94 tornar o WorkflowVersion ativo a autoridade completa de instruções e requisitos, a revisão de templates é disciplina manual; Markdown privado não substitui os gates do workflow vivo.
