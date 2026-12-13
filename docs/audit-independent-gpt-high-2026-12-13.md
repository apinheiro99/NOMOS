# Auditoria independente NOMOS — GPT — 2026-12-13

**Data:** 2026-12-13 UTC. **Modelo:** GPT-6.2 (nível de esforço não verificável).
**Escopo:** código/configuração reais, HEAD, alterações concorrentes, MCP/Connector de produção e testes isolados. Nenhuma auditoria anterior foi usada como autoridade.
**HEAD público inicial:** `c83e6df55bf0b46e9857b606e7d491ff42fa129e`, branch `task/69-default-workflow`.
**HEAD privado inicial:** `a298b1f6083c87ceb00294be4955a17b0afdbe0d`, mesma branch, limpo.
**Working tree:** inicialmente 25 modificados + migration 0018 untracked; durante auditoria, 27 modificados + a migration (docs e E2E também mudaram). Nenhuma dessas alterações foi editada pela auditoria.
**Produção:** /readyz 200, DB ok, build v2026.12.000064, commit `725213e1c220e737533aa1f03733fa5557a3521e` (main). Não equivale a HEAD: Tasks 66/67 ainda não estão nessa versão.
**Testes:** HEAD 283/283, snapshot concorrente 186/186; zero falhas/skips. Detalhes abaixo.
**Regra de leitura:** H = HEAD auditado; W = snapshot concorrente Task 69; P = evidência observada em produção. Caminhos relativos ao repo público salvo indicação. Linhas referem-se a H, salvo W explicitamente.

## 1. Veredito executivo e condição real de início

A arquitetura fundamental é aproveitável: engine determinístico, Taiga como estado vivo, workflow versionado, journal local, PostgreSQL advisory lock, inbox pequena, transports separados. Não há motivo para reescrever o produto. O bloqueio imediato é a integração operacional e a configuração efetiva de autoridade, não falta de arquitetura distribuída.

**Primeiro piloto automático: NÃO PRONTO.** É possível continuar dogfood manual. Para piloto automático controlado: concluir/revisar integração 66/67/69, reduzir WIP existente, restringir atores/transitions, habilitar a entrega real e garantir recuperação da notificação. Congelar alterações de policy e não usar administração direta de Taiga durante o piloto até corrigir os gaps de serialização/admission. Não é necessário bloquear por dívida de UI/refactoring nem por Story governada em um projeto que hoje só governa Tasks.

### Produção observada (MCP autenticado com credencial GPT, somente leituras)

- NOMOS project 60 no Taiga; activeVersion=11, nome **WIP 1**, revisão 2, ativada 08:48:10 UTC. A consulta de produção é da própria aplicação sobre DB e Connector; tentativa de SQL direto read-only não conectou (exit 2), portanto não alego inspeção SQL direta de produção.
- Workflow: To Do=412, In Progress=413, Request=416, Validation=414, Human Decision=417, Done=415, Cancelled=418. Os sete IDs/nome/closed correspondem aos status retornados pelo Connector. Nenhum State de Story na versão 11; Taiga tem seis status de Story, fora da governança ativa.
- WIP: maxActiveTasks=1, FIRST; ativos = In Progress, Request, Validation, Human Decision. `nomos_next_work_item` retornou item=null: limite cheio por **#66, #67, #69**. `taiga_tasks_list` confirmou #66/#67 Validation (ChatGPT), #69 In Progress (ClaudeCode). Logo limite está ativo e a seleção não oferece quarta Task. Não é prova de bypass: ativação/redução de limite não desfaz trabalhos em curso. Finalizar as três e respeitar delta. Testes H confirmam uma nova entrada por vez e redução de excesso sem deadlock.
- Diretório rev12: owner/André, claude/ClaudeCode, gpt/ChatGPT; todos com read, execute, administrator; default task/story/issue = claude. Claude administrador conflita com papel executor. Contas Taiga associadas aos três; nomes do actor e token permanecem binding frágil, não IDs comuns.
- To Do→In Progress: assign claude + Implementation Blueprint + owner-required; In Progress→Validation: assign gpt + Execution Handoff + owner-required; Validation→In Progress: assign claude + Correction Blueprint + owner-required; In Progress→Request: assign gpt + Workflow Request; Request→In Progress: assign claude + Request Resume; Human Decision: assign owner; Validation→Done: Validation Approval + owner-required. Sete modelos e nove seções de Card Contract presentes.
- **Nenhuma das 18 transitions da versão 11 tem actor-required.** owner-required exige dono existente, não que o executor seja esse dono (shared/simulate.ts:42–57). Receivers atribuem o próximo dono, não autorizam o ator anterior. Claude pode em princípio aprovar Validation→Done; GPT pode escrever Execution Handoff; Human Decision não é reservada ao PO. Isso é uma configuração real de governança, não hipótese de ataque.
- Webhooks listados para projeto 60: zero. GPT inbox: 9 pendentes. Não foram marcados como lidos, não foram disparadas transições, nem alterados atores/credenciais. Não há comprovação de sessão/aba registrada ou entrega real. O servidor dev em 8800 é preview sem DATABASE_URL; readyz dev não prova o runtime de produção.

## 2. Achados prioritários (código, impacto, menor correção, teste)

| ID | Classe | Evidência e impacto | Menor correção / teste de aceitação | Piloto |
|---|---|---|---|---|
| G01 | P0 | P: v11/rev12; shared/simulate.ts:42–57. Claude tem administrator e todas as edges carecem de actor-required. Handoff, aprovação e decisão humana não são segregados. | Ajustar configuração: Claude read/execute; reservar início/correção/approval ao GPT, handoff/request ao Claude, saída de Human Decision ao PO conforme política; simular matriz de cada ator/edge e verificar recusas reais em ambiente isolado. | **Bloqueia** |
| G02 | P0 | H admission/admission.ts:10–22; server.ts:9–14; taiga/mutations.ts:7–38. Ausência de declaração = allow; Story create/bulk e status delete/update classificados como não governados; Task update aceita owner, blocked, parent sem declarar efeitos. Owner requerido não protege contra reassign direto. Teste de completude é regex, não contrato. | Distinguir read-only, write-known e unknown; recusar mutação desconhecida quando pode afetar governança; declarar criação Story e efeitos realmente governados. Fixar matriz de operações administrativas permitidas, não inventar ACL genérica. Teste de todas as ferramentas com operações por helpers e casos Story/status/owner. | Limitar writes/admin no piloto; corrigir rotas de Task críticas antes de liberar automação irrestrita |
| G03 | P1 | H tools.ts:69–75, 39–41. create/save draft e create project não passam por me/administrator. Rename/delete/activate/actors passam. | Aplicar permissão de draft/admin; bootstrap de projeto tem fronteira explícita. Teste com token read/execute de não admin. | Corrigir junto a G01 (senão revogação incompleta) |
| G04 | P1 | H activations.ts:33–59 usa row lock; executions.ts:335–369 usa advisory; actors.ts:34–45 sem advisory. Identidade/permissão/versão pode mudar após decisão; context de activation lido antes do lock; version CAS protege draft, não execução. | Usar mesmo advisory lock para activation e mudança de diretório relevante; ler contexto sob lock; manter transações curtas; revalidar permissão dentro da execução. Teste move pausado antes de PATCH × activation/actors. | Freeze de policy permite piloto; corrigir pelo dogfood |
| G05 | P1 | H executions.ts:172–179: settle SUCCEEDED e INSERT notifications separados, erro é engolido. reconcile:100–113 não emite pointer. Crash/DB error/timeout reconciliado pode deixar card correto e agente nunca acordar. | Persistir pointer na mesma transação local da confirmação (incl. recovery quando comprovada), unique por execução/destino; operação de reparação pequena para cards pendentes. Teste falha entre journal e inbox, reboot, retry sem duplicação. | **Bloqueia** |
| G06 | P1 | H executions.ts:100–107 compara somente status; item_version, comment, owner, blocked não verificados. Pode creditar PATCH que não ocorreu, marcar artifact como SUCCEEDED e omitir pointer. | Usar prova mínima do conjunto de efeitos (version + comentário/ID do artifact + owner/status/blocked pertinentes); se não provado, UNCERTAIN. Teste alteração externa para mesmo destino sem artifact e resposta perdida. | Bloqueia automação autônoma em caso UNCERTAIN; piloto pode parar para humano |
| G07 | P1 | H executions.ts:335–342 carrega live, reconcile e sweep antes de lookup da key. Retry de move já concluído depende de Taiga e pode promover outra Story. Chave por projeto sem fingerprint; DENY de policy não registrado em executions. | Distinguir replay terminal de recuperação UNCERTAIN, lookup primeiro, associar key à intenção/ator/item/tipo/destino; não promover work alheio num replay terminal. Testar replay com Connector offline, key reutilizada e sweep devido. | Dogfood com keys únicas e sem retry cego |
| G08 | P1 | H executions.ts:154–171 Promise.race limita espera, não cancela source; client.ts:116,130–138 deadline por request, retry em 401, multipart sem timeout. Preparação/login pode consumir prazo e PATCH sair depois de unlock. | Deadline total no Connector, AbortSignal até o fetch e não iniciar PATCH após deadline; conservar UNCERTAIN para operação já enviada. Teste atraso antes/depois de PATCH e lock. | Pode dogfood com parada em UNCERTAIN |
| G09 | P1 | H webhook.ts:41–48,50–73 e http.ts:154–155. Só raw/event/unknown, não chama inbox, engine ou notifier. P nenhum webhook. Nenhuma validação de origem antes de capture; nunca expor como comando autoritativo. | Para primeiro loop, usar inbox de transitions NOMOS diretamente; se exigir Taiga webhook como origem, consumir evento verificado, mapear projeto/item/estado vivo, dedup por causa com journal, emitir pointer somente quando houver handoff real. Configurar/provar webhook do projeto e autenticação/restrição de origem antes de uso acionável. | **Bloqueia loop solicitado**; não é pré-requisito do loop menor via engine |
| G10 | P1 | H notifier/src/claude.ts e dispatch.ts: library injeta alive/sendMessage, sem bootstrap/CLI/serviço nativo encontrado em public/private; Chrome tem manifest/background/content mas rotas e renotify em memória. UI não tem criação de notifier token. Não há prova real de ambos wakes. | Um launcher Claude que conecta a sessão e chama SendMessage; instalar/configurar extensão e credencial read-only, registrar aba; recuperar rota após suspensão ou pedir reconnect explicitamente. Teste com dois destinos/projetos reais, ack, restart, busy e retry. | **Bloqueia** |
| G11 | P1 | H notifications.ts:4–24, migration 0017, executions.ts:176–178. item_kind fixo task mesmo quando Story tem assignee; ids UUIDv7 ordenados por id, não causalidade garantida; ack é read, não execução. Nenhuma key de execução no pointer. | Não emitir Story como Task; tipar ou suprimir até uso. Releitura de estado/owner e rodada antes de agir; dedup por executionId quando aplicável. Teste Story ref, repetido/atrasado, reconexão e crash pós-read. | Story fora do piloto; releitura obrigatória |
| G12 | P1 | H shared/template.ts:21–48,127–155; projects.ts:169–171; taiga/template.ts. ProjectTemplate contém states/transitions/receivers/artifacts/card e applyTemplate pode remodelar status de projeto governado. W remove esses campos, materializa States do default, migration 0018 aponta versão, preserva status existentes no apply. | Concluir Task 69, testar upgrade de DB existente, defaults de atores/mapeamentos e não alterar projetos ativos. Garantir activate/drift compara metadata terminal necessária. | Integrar/validar W; não refazer |
| G13 | P1 | H projects.ts:164–199; taiga/projects.ts:58–69. source.create compensa falha interna via delete best-effort, mas falha depois do retorno, antes do register DB, pode deixar órfão. Retry da mesma key pode criar outro. | Registrar intenção/provisioning de forma recuperável ou compensação específica com ID conhecido; teste falha após criação remota e antes do commit local. | Não bloqueia projeto existente |
| G14 | P1 | H taiga/tools/move.ts: leitura de coluna/stories/relações com client.get; taiga/projects.ts:80–83 history get de uma página; private tools/call.mjs espera array e 30, enquanto pagination.ts pode retornar envelope. O core WIP/tasks usa getAll (correto). | getAll ou percorrer páginas nas operações exaustivas; consumidor privado tratar envelope; verificar paginação real do history antes de corrigir. Teste >30 e artifact anterior. | Selezão/ordenação manual temporária; não bloqueia pequeno piloto |
| G15 | P1 | H .gitlab-ci.yml:147–177,202–221,294–331. tag verde e Publish GitHub ocorrem após validate/build, antes de staging/E2E. Produção exige E2E (bom). docs §17 exige publicação depois de pipeline verde. | Definir tag como validação de commit ou mover tag final/publicação após staging; artefato de release pode ser criado antes (necessário). Testar E2E vermelho sem publicar versão final. | Dogfood com gate manual de produção; não bloqueia integração local |
| G16 | P2 | H actors.ts:17–21,34–45; tools.ts:29–34; agents.ts:42–44; problem.ts pick aceita ID antes de nome. Token global resolve actor por nome e login por ID global; renomear ou colisão de ID/nome pode causar associação errada; diretório valida IDs únicos, não nomes/contas. | Binding explícito token-id→actor-id no projeto; impedir nomes/contas ambíguos e validar alterações contra workflow ativo. Teste rename, colisão e remoção de actor referenciado. | Não mudar diretório durante piloto, exceto ajuste inicial |
| G17 | P2 | H executions.ts:383 linhas, responsabiliza load/judge/journal/reconcile/notify/sweep/next/context; duplicação de history/assign-author (129–134 e 346–358). | Extrair somente função de resolução de histórico/receiver e operação de confirmação se G05/G06 exigirem; não criar framework. Testes atuais devem permanecer verdes. | Depois |
| G18 | P2 | H .githooks/pre-commit aceita feature/fix/... mas não task/; core.hooksPath não definido na inspeção. Referência a docs/ci-publish-feedback.md ausente; private tools/land.sh:5–10 usa checkout -b, add -A, merge main/push e diverge de runbook. | Escolher runbook atual (branch acumuladora/serial), harmonizar CLAUDE.md, remover ou corrigir hooks inativos, limitar script a fluxo real. Teste task branch + staged changes alheios + merge gate. | Não executar land.sh no piloto |
| G19 | P2 | H chrome/composer.ts:12–19 insere antes de confirmar botão Send; se envio falha deixa caixa ocupada e reaviso nunca consegue mandar; background.ts:alarms 0,5m chama tick sem single-flight; rotas voláteis. | Confirmar affordance de envio antes de inserir, tratar texto próprio sem apagar texto humano, tick single-flight/reconnect. Teste busy, no-send, suspend/restart, multiaba. | Incluído em G10 |
| G20 | P2 | H webhook.ts:26–38 fsync do arquivo, não do diretório; crash entre raw e events exige reentrega, não scanner; não há retention e 1 MiB por request não limita volume. Content hash dedup de corpo, não identidade causal/event order. | Não adicionar broker; monitorar uso de disco, política simples de retenção quando operacional, recuperação raw sem event e dedup por evento/journal se usado. Teste crash e duplicado reordenado. | Monitorar; G09 antes de tornar acionável |

### Pontos que não são bug ou são documentação

- **NÃO É PROBLEMA:** advisory lock por projeto para move × move; version no PATCH; WIP inclui UNCERTAIN, permite delta zero/redução (executions.ts:74–87). Testes reais de concorrência existentes. Não exige lock distribuído.
- **NÃO É PROBLEMA:** versão ativa imutável quanto ao documento: workflows.ts:136–147 WHERE status=draft/revision; migration 0003 unique active. Rename altera apenas nome. Activation revisa versão/revision novamente. Corrigir lock, não reinventar versionamento.
- **NÃO É PROBLEMA:** status de Story no templateWorkflow/planActivation usa storyStatuses separados (shared/template.ts:146–150, shared/plan.ts:13–16); drift usa tipo correto (activations.ts:70–75). Import inicial só Task por contrato atual, não confundir com um erro de mapping.
- **FALSO POSITIVO parcial:** custom-attributes CRUD genérico tem declaração no UNGOVERNED; taiga_uuid_initialize_project/backfill são helpers mutáveis não cobertos pela regex, mas escrevem UUID, não status. Declarar explicitamente; UUID reservado, write-once, version/readback em identity.ts. Não classificar UUID em si como bypass P0.
- **FALSO POSITIVO:** skip silencioso em CI. support/pg.ts: needsDatabase usa CI=true para não pular e falhar se DATABASE_URL faltar; CI dá PostgreSQL 18 real. Skip local sem DB é explícito e deve ser contado.
- **P3:** doc §11 diz login do Connector ainda em texto, mas compose.ts chama sealConnectorLogins e migration 0014 adiciona secret; atualizar redação após revisão de migração. Não reproduzi segredo nem fiz varredura forense de todo histórico privado.
- **DOC ADIANTADO:** §9 operation_id/recovery modes/activation_id conceituais não são todos campos/contratos reais (migration 0007 registra workflow_version, key, status, actor e version do item); não criar só para satisfazer texto. §13.1 wake real, execução packet/Execution context, favicon/roteamento completo e §18A packages/git/runner são metas/implementação parcial. Tornar explícito o estado shipped.
- **YAGNI:** Kafka/RabbitMQ, event bus, saga genérica, second workflow, lease distribuído, workers independentes de seleção, cópia autoritativa de Task, exactly-once externo, ACL granular universal e reescrita de CRUD só por repetição visual.

## 3. Matriz dos 25 pontos solicitados

| # | Resultado | Evidência / disposição |
|---|---|---|
| 1 | Confirmado | G02: optional declaration e allow. |
| 2 | Confirmado condicional | G02: Story create/bulk não governada; P não tem Story States. |
| 3 | Parcial | UUID helpers ausentes; custom attributes CRUD declarado. UUID não altera status. |
| 4 | Confirmado | G02/G12: Story status delete, criação, status metadata; owner/blocked não considerados. |
| 5 | Confirmado | G03: drafts sem me/administrator. |
| 6 | Confirmado | G04: row/advisory locks distintos; CAS de draft não é race de move. |
| 7 | Confirmado | G15: publish/tag antes de staging; deploy produção depende de E2E. |
| 8 | Confirmado | G07: reconcile/sweep antes de replay. |
| 9 | Confirmado | G06: status sozinho não comprova efeito. |
| 10 | Confirmado | G08: Promise.race não cancela; fetch timeout não prova rollback remoto. |
| 11 | Confirmado parcial | G14: move e cliente privado; WIP getAll está certo. History precisa prova de paginação real. |
| 12 | Confirmado | G13: janela pós-create e pré-register; compensação interna é parcial. |
| 13 | Refutado | Mapping template/activation/drift separa Task/Story. Import Task-only declarado. |
| 14 | Confirmado H; em correção W | G12: modelo paralelo removido no snapshot #69; ainda não integrado. |
| 15 | Confirmado | G16: token→name→actor e fallback por nome. |
| 16 | P2 | G17: responsabilidades concentradas, sem motivo para reescrita. |
| 17 | P2/YAGNI | CRUD explícito por recurso, schemas/semântica diferem; extrair somente conhecimento duplicado. |
| 18 | Confirmado | G18: runbook serial vs CLAUDE.md waves/worktrees; arquitetura §17.1 ainda worktree por Task. |
| 19 | Confirmado parcial | G18: hook versionado não configurado, prefixos incoerentes, script perigoso com checkout compartilhado. Sem prova de execução automática desse hook. |
| 20 | Confirmado | DOC ADIANTADO: runner/wake e parte do journal/transport descritos como alvo. |
| 21 | Confirmado | UI sem administração de notifier token/entrega; CLI/API já existem. |
| 22 | Refutado em CI | PostgreSQL real obrigatório; testes sem DB só pulam localmente fora de CI. |
| 23 | Confirmado parcial | rehearsal fora do YAML, testes private tunnel fora da pipeline pública, sem E2E wake real. Core/server/UI/release estão no CI. |
| 24 | Parcial | Build/commit manifest e artefato únicos; geração de VERSION repetida no tag/build, docs e semântica de publicação divergem (G15). Não há prova de release SHA incorreto. |
| 25 | Confirmado | G05/G09/G10; produção sem webhook, H só captura; notifier parcial. |

## 4. Automação, entrega e operação mínima

| Trecho | Existe | Falta / prova |
|---|---|---|
| Taiga→webhook | H POST, raw exato, normalization de fixtures, dedup SHA256, unknown files; volume/config no deploy | P zero webhook. Configurar e provar no ambiente autorizado. Sem consumo automático ou auth do emissor em H. |
| Evento→inbox | Engine emite pointer depois de move próprio; DB notifications + notifier_tokens | Nenhuma conexão entre webhook files e inbox. Perda pós-settle/reconcile; corrigir G05. Evitar duas fontes produtoras para o mesmo handoff. |
| Inbox→GPT | Extensão MV3, token separado, GET pending, alarm 30s, route project→tab, composer vazio/idle | Instalar, token, host permission, registro, confirmar Send e wake real. Não foi possível observar browser do usuário nem entrega. |
| Inbox→Claude | createClaudeDelivery, route project/actor→session, alive/sendMessage injetados, dispatcher | Launcher/registro real do processo/sessão e implementação de SendMessage não encontrados; sem prova de entrega nativa. Tunnel private é transporte MCP, não notifier. |
| Wake→execução | MCP read context/contract/transitions + markRead; artifact no comentário Taiga; scripts privados | Consumidor deve reler estado/owner/round antes de executar; não usar texto do webhook como instrução. Evitar executar duas vezes, ack prematuro e replay de side effects. |
| Execução→Taiga→próximo | PATCH versionado de status, owner, blocked, comment; próxima transição regida pelo workflow | E2E real não comprovado. Done pelo GPT não requer wake para si; escolher próxima Task explicitamente após encerrar. Human Decision é stop humano, não wake de agente. |

**Menor caminho:** engine→journal+pointer em uma transação→notifiers→agent reread→engine. Webhook é evidência/observação paralela; para o loop que começa em Taiga externo, um consumidor pequeno pode acordar para releitura, nunca mover card por si. Dedup por causa/execução, não por texto; ponteiro atrasado de Task que mudou de owner não é nova ordem. Não acoplar receiver a arquivos raw. Tratar indisponibilidade como retry do wake; UNCERTAIN da mutação exige prova/humano, não retry de write.

## 5. Testes e CI

Ambiente isolado: Node 26.13.1, cópia por git archive de H e node_modules próprios; PostgreSQL 18 em container dedicado, DATABASE_URL apontando só para ele, CI=true. Test fixture cria/drop de DBs descartáveis nomos_test_*. Sem testes mutáveis em produção. W foi copiado via patch binário do working tree, sem editar checkout; SHA256 patch 4b4f731a1d0a58ea413bbb8b3f276f1000974bd1e3544fc70807d185bb295782; migration 0018 SHA256 975d7db994467ef920a39276e507f238d2b80ccf16a9a19a2efdb39bc2515e2c.

| Suite | H pass/total | W pass/total | Fail/skip |
|---|---:|---:|---|
| shared | 19/19 | 20/20 | 0/0 |
| notifier | 8/8 | 8/8 | 0/0 |
| UI unit | 30/30 | 31/31 | 0/0 |
| server | 127/127 | 127/127 | 0/0 |
| repository | 48/48 | não rodada | 0/0 H |
| release check | 7/7 | não rodada | 0/0 H |
| UI Playwright (real server demo, visual/acessibilidade, 2 workers) | 44/44 | não rodada | 0/0 H |
| **Total** | **283/283** | **186/186** | **0/0** |

Build H/W PASS; lint H PASS; public-surface H PASS (267 tracked files, após recriar índice somente na cópia). Primeiro public-surface falhou por ausência de .git em git archive, não por código; rerun isolado PASS. Avisos de bundle não são falha.
Logs locais isolados: /tmp/nomos-audit-9vf7gN/{build,core,server,repository,release-check,ui,lint,public}.log; /tmp/nomos-audit-working-EESaH8/{build,core,server}.log. Container de auditoria independente criado para testes; não é deploy do NOMOS.

Cobertura existente: move×move, WIP externo excedido, optimistic version, replay e timeout UNCERTAIN, promoção/recovery Story, permissão de execução, admission de status Task/Story update, inbox/credencial/notifier routing, fixtures webhook, UI draft conflict/activation/audit. Admission completeness (admission.test.ts:13–19) detecta regex client.post/patch etc ou bulk, não handlers que escrevem por helpers; teste de paridade não prova todas as semânticas.
Gaps: activation×move/actors, criação Story fora do inicial, perda de notification no commit/reconcile, webhook→pointer e wake real, causalidade em readback, idempotency fingerprint e replay offline. Uma tentativa de adicionar probes adversariais à cópia isolada foi recusada pela camada de execução; não contei testes não executados nem alego repro dinâmica desses gaps. A evidência correspondente é estática.
CI: .gitlab-ci.yml validate inclui lint, typecheck, core, server (Postgres), repository, UI 4 shards, package/public/release. Staging gate + E2E condicionam produção. `test:rehearsal` é script manual e não job YAML. Não executei staging/rehearsal (criam/removem stacks e Connector de teste) nem private suite; não observei histórico/resultado remoto de todos os jobs, apenas YAML e release efetivamente rodando. Não alterei ou limpei dados de produção.

## 6. Arquitetura × realidade

| Conceito | Architecture | Código/realidade | Decisão |
|---|---|---|---|
| Workflow ownership | §14 único | H template duplica, W remove | Concluir #69, versão ativa immutable |
| Connector binding | §12 1:1 por tipo | IDs em State; Task/Story separados; Taiga live | Preservar; drift metadata |
| Actors | §11 principals reais | Token distinto; binding name, P permissões abertas | G01/G03, depois G16 |
| Recovery | §9 prova mínima, sem replay incerto | journal PENDING/UNCERTAIN bom, status-only e timeout destacado | G05–G08, sem saga |
| Notifications | §13.1 pointer persistido, at-least-once | pointer DB; pós-settle best effort; delivery partial | Atomicidade local + wake test |
| Webhook | captura/interpretar e loop desejado | H arquivos; P não registrado | G09, não segunda máquina |
| Git integration | §17.1 waves/worktrees, §18A capability futura | runbook serial, CLAUDE.md waves, scripts privados | Canonicalizar o fluxo serial vigente |
| Runner/client | §13.1 SendMessage/aba por projeto | library Claude e extensão; falta prova/inicialização real | Menor launcher + configuração |
| CI/release | §17 pipeline verde antes de publicar | tag/build/publicação antes do staging; deploy gated | G15 |
| Audit | journal evidência, não autoridade | journal/audit, UI settlement, recovery incompleto | Manter; provar efeitos |
| Pills | determinísticas e parametrizadas | shared/simulate e validate, deny unknown; efeito não é guard | Manter; ajustar policy |
| Provisioning | §14 preset sem workflow | H duplicação; W default version + states | Validar #69 e G13 |

## 7. UI × backend / KISS review

- UI já cobre Workflow/Actors/Versions/Audit/Config/Projects, erros, drift, settlement e login/token MCP. Playwright 44/44. Gap real: notifier token (API POST/DELETE existe, UI não usa), status de rota/entrega/reconnect (pode começar CLI/popup, sem dashboard novo). Não criar tela de fila paralela.
- W remove editor de Task/Story/status/transitions de Config e introduz escolha de default em Versions; direção correta. Testes W core/server verdes; UI visual W ainda não verificada nesta auditoria.
- Remover após integração: schema/modelo duplicado do template e aliases UUID legados somente quando consumidores migrarem; hooks/script incompatíveis se realmente abandonados. Não apagar artefatos históricos apenas por estética.
- Refatorar somente duplicação de conhecimento: resolução de author/artifact, confirmação+pointer, policy metadata de mutações. CRUD explícito e scripts pequenos continuam úteis. Não generalizar connector nem reorganizar módulos apenas pelo tamanho de executions.ts.
- Preservar: PostgreSQL advisory lock; single PATCH; Taiga live; read-only selection; version CAS; PENDING/UNCERTAIN; envelope pointer, no broker; simulação pura/pills; audit UI. WIP=1 é uma ótima restrição operacional para primeiro piloto, não substitui enforcement.
- RAG sem filtro de coleção, duas buscas (traces 3931/3932): Brendan Burns, Designing Distributed Systems, Delivery Semantics (at-least-once exige tratar repetição); Martin Fowler, Patterns of Enterprise Application Architecture, Optimistic and Pessimistic Concurrency Control/Optimistic Offline Lock (validar versões de todo change set); Martin Kleppmann, DDIA, Pessimistic versus optimistic concurrency control (serializar invariantes sem ampliar transações). Aplicação: corrigir janela local de notification no DB existente e lock de policy; nenhum resultado justifica broker ou lock distribuído. Alguns trechos RAG eram sumário/título, não foram tratados como prova técnica.

## 8. Priorização final

**Antes do piloto:** G01/G03 (segregação real e administração), G05 (não perder handoff), G10 (wakes reais), G09 (se webhook for requisito da primeira rodada), integração/validação #66/#67/#69 com build correto. Esvaziar WIP 3→0 ou 1 sem cancelar trabalho alheio. Corrigir G02 no subconjunto crítico que o agente usa ou restringir operacionalmente as ferramentas/credenciais até correção; não chamar isso de fail-closed universal. Para primeira rodada usar projeto já existente e policy congelada, não automação irrestrita.

**Dogfood assistido pode corrigir:** G04, G06–G08, G11, G14–G16; parar explicitamente se UNCERTAIN, rejeição, owner inesperado ou wake ausente; não repetir alteração por timeout. G06 precisa estar corrigido antes de recovery autônomo. G12 já em andamento. G13 só ao automatizar provisioning.
**Pode esperar:** G17–G20, UI adicional, novos tipos de notificação, maior escala e abstrações.

### Veredito

| Área | Resultado |
|---|---|
| Arquitetura | PASS WITH ISSUES |
| Governança | FAIL para automação irrestrita; segregação P insuficiente |
| Segurança | PASS WITH ISSUES no threat model local; não afirmar enforcement universal |
| Testes | PASS WITH ISSUES (283 H e 186 W verdes; gaps de cenários adversariais/E2E real) |
| CI/CD | PASS WITH ISSUES (deploy gated, publicação anterior ao gate) |
| Automação | FAIL (end-to-end não instalado/provado; inbox pode perder handoff) |
| KISS/YAGNI | PASS WITH ISSUES (Task 69 é simplificação correta) |
| Readiness dogfood automático | **FAIL AGORA; manual/assistido é viável.** |

### Top 10 (ordem que muda decisão)

1. G01 — Claude admin e edges sem actor-required (P).
2. G10 — wake real Claude/GPT não comprovado, bootstrap incompleto.
3. G05 — perda de pointer após settle ou reconcile.
4. G09 — webhook não conectado e inexistente em projeto P.
5. G02/G03 — admission e administração com lacunas reais.
6. G06 — sucesso reconciliado sem comprovação de efeitos.
7. G04 — policy/actors × move sem serialização comum.
8. G07/G08 — replay com efeitos/timeout não cancela.
9. G12 — template duplicado H, correção W em curso.
10. G15 — publicação verde anterior ao gate staging.

### Próximas 5 Tasks (sem criar cards nem modificar código nesta auditoria)

1. **Policy real e fronteira mínima:** revisar v11/atores, separar papéis em actor-required, autorização de draft/admin e writes Task críticos; validar matriz, baixar WIP existente por conclusão normal.
2. **Entrega durável:** confirmation+notification atômicos, dedup/recovery, readback confiável ou UNCERTAIN; regressões de crash.
3. **Wake real:** launcher Claude, extensão GPT, tokens read-only, rotas, busy/restart/ack; provar entrega nos dois destinos com ponteiro e releitura.
4. **Integração e piloto WIP=1:** validar #66/#67/#69 e migração; registrar webhook e ligar apenas ao fluxo necessário, sem segunda autoridade; uma Task completa com evidência de cada handoff e zero duplicatas.
5. **Concorrência/replay e release:** lock comum policy/actors×move, deadline do Connector, replay terminal e gate de publicação; usar o dogfood assistido para concluir.

**Limites da auditoria:** inspeção estática ampla e direcionada por responsabilidade, não prova exaustiva linha a linha de todos os arquivos/segredos/histórico. Não executei E2E real contra produção nem observei DB por SQL direto, browser do usuário ou sessão Claude; conclusões sobre esses itens refletem API real, código e ausência de evidência operacional. Nenhum finding estático foi apresentado como reprodução dinâmica. Não alterei código, configuração, branch, cards, hooks, merge/push/deploy. Único arquivo destinado a commit: este relatório.
