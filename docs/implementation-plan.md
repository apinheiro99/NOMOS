# NOMOS — Implementation Plan & Execution Guide

> Documento canônico de execução e continuidade da migração para NOMOS.
> Qualquer novo chat/agente deve ler este arquivo inteiro, docs/architecture.md e o estado real do Git antes de alterar código.
> Ao concluir uma tarefa, atualize o marcador aqui, registre evidência curta e faça commit/push coeso.

**Status:** READY FOR EXECUTION após os gates da FASE 0.
**Baseline anterior a esta revisão:** 862f705.
**Arquitetura canônica:** docs/architecture.md.

## 1. Convenção de estado

- [ ] pendente
- [x] concluído e validado
- **NEXT** = próxima tarefa recomendada
- **BLOCKED** = não prosseguir sem remover o bloqueio
- **DECISION** = decisão de arquitetura/produto que exige validação de André antes de alterar contrato

Nunca marcar [x] por intenção. Marcar somente depois de evidência real no HEAD correspondente.

---

## 2. Estado atual

### Documentação ativa

Manter `docs/` pequeno e operacional. Após esta limpeza, os documentos ativos são:

- `architecture.md` — contrato arquitetural canônico;
- `implementation-plan.md` — execução/continuidade;
- `connector-parity-baseline.md` — evidência temporária até cutover do Connector Taiga;
- `private-migration-inventory.md` — evidência temporária até cutover/limpeza do private.

Revisões/debates já incorporados à arquitetura não permanecem como docs ativos; o Git preserva o histórico.

### Arquitetura e auditoria

- [x] NOMOS definido como produto; Taiga é primeiro Connector.
- [x] Taiga definido como única máquina de estado operacional e autoridade de ordenação.
- [x] SelectionPolicy read-only, sem fila/reserva.
- [x] journal mínimo PENDING | SUCCEEDED | FAILED | UNCERTAIN.
- [x] advisory lock PostgreSQL por projeto aprovado para concorrência relevante.
- [x] UUID v7 de Task/User Story/Epic/Issue preservado como contrato do Connector Taiga.
- [x] revisão adversarial de estado/ordenação concluída em 5 rounds.
- [x] auditoria técnica independente recebida e triada.
- [x] boundary corrigido: Connector declara mutates_properties/capabilities; admission/enforcement ocorre fora do Connector.
- [x] protótipo reposicionado para depois do DOGFOOD-0 e antes do Core/backend grande.
- [x] revisão adversarial marcada explicitamente como histórica/convergida.

### Baseline do código legado

- [x] catálogo atual comprovado por testes com 257 tools.
- [x] src/identity.ts identificado como subsistema a preservar.
- [x] workflow/refs.ts identificado como referência/identity acidentalmente alojada em workflow.
- [x] server.ts, http.ts e index.ts identificados como composição fortemente acoplada ao workflow/policy legado; não copiar como unidade.
- [x] tasks/userstories/epics/issues classificados como CRUD útil + acoplamentos legados que precisam ser separados.
- [x] milestones.ts classificado como refactor pesado.
- [x] pipeline atual classificada como baseline parcial: validate → tag → release → publish; ainda sem image build/deploy NOMOS.

### Checkpoint de implementação atual

- Branch: `feature/nomos-bootstrap`; public HEAD validado: `e696640`.
- Private repo: GitLab project 32 `taiga/nomos-private`, HEAD `21d19bd`, clean.
- Novo worktree público: `nomos/`; package/release/image usam identidade NOMOS.
- Novo composition root NOMOS independente do runtime legado.
- Taiga Connector: 244 tools; diferença para o catálogo legado de 257 é exatamente 14 tools normativas deliberadamente aposentadas + `nomos_info`.
- Smoke real: stdio e Streamable HTTP; ciclo create → readback → delete contra Taiga real com cleanup confirmado.
- Endpoints GPT/Claude paralelos usam contas Taiga separadas e bearer próprio; ligação dos tunnels de produto continua integração operacional pendente.
- Testes focados NOMOS/protótipo: 45/45 PASS; lint/typecheck/build/public-surface/package/release PASS.
- Pipeline 768 SUCCESS na feature branch, somente stage `validate` como contratado.
- Protótipo HTML/CSS/JS executável está servido no DEV na porta 4173; revisão visual humana de André ainda pendente.
- `nomos-private`: evidência antiga arquivada; GitHub key/config ativos; merge-auth/GitGate preservados provisoriamente; PostgreSQL será REBUILD.

### Gates imediatos

- [x] Public Release Check verde no HEAD desta revisão.
- [x] lint verde.
- [x] typecheck verde.
- [x] build verde.
- [x] suíte baseline verde nos mesmos grupos da CI: workflow/tools/core + DB com PostgreSQL real.
- [x] pipeline GitLab 734 verde para o checkpoint 73d59aa.

**NEXT:** FASE 3/3A — continuar a UI real com Mock Adapter conforme as decisões de produto: States/Transitions/Pills/Actors/Drift/Activation. Em paralelo, reorganizar o código para `packages/server`, `packages/client`, `packages/shared` sem reescrever comportamento. Após aprovação da UI, executar FASE 4A (cutoff Git/paths) antes da primeira vertical slice real.

---

## 3. Regras obrigatórias de execução

- KISS/YAGNI.
- Não copiar arquitetura antiga só para preservar funcionamento.
- Não reescrever comportamento Taiga já comprovado sem motivo.
- Teste/reprodução antes de correção quando viável.
- Commits pequenos, coesos e com push contínuo.
- Nada hardcoded operacional.
- Nenhum secret no repo público ou na imagem.
- Nenhuma segunda máquina de estado, fila própria ou snapshot autoritativo de work items.
- O Connector Taiga não consulta activation/policy DB para decidir governança.
- O admission boundary do NOMOS governa; Connector traduz/executa.
- Antes de remover legado, provar equivalência do comportamento necessário.
- Não manter duas implementações divergentes por longo período.
- DECISION: mudança de contrato arquitetural, ownership de merge authorization, retenção/privacidade, rollback destrutivo ou política global deve ser explicitamente decidida.

---

## 4. Objetivo final

A migração termina quando:

- produto/package/CI/CD/imagem/container/publicação chamam-se NOMOS;
- existe somente o repositório/runtime público NOMOS e o private NOMOS;
- Taiga aparece apenas como Connector/backend;
- Connector Taiga preserva cobertura aprovada e UUID v7;
- NOMOS Core implementa workflow, SelectionPolicy, Guards, Effects, versionamento, journal e concorrência;
- estado privado/persistente fica fora da imagem;
- pipeline prova SHA testado = release = imagem = deploy;
- GitHub publica NOMOS;
- PROD funciona;
- dogfood real funciona;
- runtime não depende de diretórios ativos chamados taiga-mcp ou taiga-private.

---

## 5. Layout de migração

Resolver o root real no início de cada sessão com pwd, findmnt e Git. Não hardcodar hostname/storage privado no documento público.

### Layout alvo do código NOMOS

Adotar workspace modular no padrão já comprovado no REACH:

```text
nomos/
├── packages/
│   ├── server/       # Engine, API/MCP, admission, workflow, Pills, canonical config
│   ├── client/       # runner local; sem regra/config autoritativa
│   ├── ui/           # aplicação web definitiva
│   ├── git/          # capability Git coesa; sem estado/config de projeto
│   └── shared/       # somente contratos realmente transversais
├── deploy/
│   ├── client/
│   ├── dev/
│   └── prod/
├── docs/
├── templates/        # templates oficiais NOMOS, versionados
├── tests/
├── scripts/
└── logs/             # runtime local; não é fonte de verdade
```

Não recriar o **serviço** GitGate. Git é capability do NOMOS e ganha package próprio:

- `packages/git`: contratos Git tipados + validação mecânica/planner + executor seguro;
- `packages/server`: decide quando a Pill Git executa e resolve configuração/templates/inputs canônicos;
- `packages/client`: runner recebe `ExecutionPlan` já resolvido e delega a execução local ao package Git;
- `packages/shared`: apenas envelopes/protocolos transversais, sem regras Git específicas;
- nenhum shell arbitrário exposto como Pill;
- `packages/git` não possui DB, project config ou fonte de verdade paralela.

O objetivo é modular monolith + runner local, não um serviço Git separado.

### Fonte canônica e contrato de execução sem ida-e-volta

**Regra global:** um dado possui um único owner autoritativo.

- Taiga/Connector: estado e ordenação operacional de work items.
- NOMOS server/PostgreSQL: configuração do projeto/workflow, Actors/Permissions, limits, revisions e parâmetros das Pills.
- Git: branches/commits/refs.
- MCP: transporte somente.
- client: execução efêmera somente; **zero tabela/regra de projeto canônica**.

Antes de um agente executar uma Transition, o contexto retornado pelo NOMOS deve incluir os inputs exigidos por seus Effects e os templates aplicáveis. O agente envia uma única requisição de execução já completa.

Exemplo conceitual:

```text
eligible transition: Task → Done
required inputs:
  git.commit.message: <template/version>
resolved/defaulted inputs:
  git.merge.strategy: no-ff
  git.push: true
agent-supplied only when not derivable:
  commit_message variables required by the template
```

Regras:

- derivar automaticamente tudo que for determinístico a partir de Project/Story/Task/Actor/config;
- template oficial define formato, não o agente;
- regras/required inputs são derivados no server a partir da revision canônica do projeto; não ficam hardcoded no MCP;
- a leitura/contexto normal do item retorna um `TransitionContract` efêmero com required/resolved inputs;
- o agente fornece apenas valores realmente não deriváveis e executa em uma única chamada;
- server materializa `ExecutionPlan` imutável; client apenas valida/roda;
- validar o payload inteiro antes de iniciar qualquer Effect;
- nunca começar a Transition e depois pedir parâmetro faltante;
- execução Git recebe operação tipada (`Git.CreateBranch`, `Git.Commit`, `Git.Push`, `Git.Merge`, etc.), nunca comando shell livre.

### Durante a migração

No mesmo workspace/mount atual:

    <workspace-root>/
    ├── taiga-mcp/          # origem temporária
    ├── taiga-private/      # origem temporária
    ├── nomos/              # novo produto público
    └── nomos-private/      # novo private/persistente

Reutilizar o container atual durante a construção. Não criar outro container apenas para mover arquivos.

### Cutover final

Container/runtime final:

    /nomos/
    ├── nomos/
    └── nomos-private/

A mudança física do mount/storage pai fica para o cutover.

---

## 6. Layout público alvo

Estrutura conceitual; diretório só nasce quando houver código real:

    nomos/
    ├── src/
    │   ├── core/
    │   │   ├── engine/
    │   │   ├── selection/
    │   │   ├── workflow/
    │   │   ├── journal/
    │   │   ├── policy/
    │   │   └── audit/
    │   ├── connectors/
    │   │   └── taiga/
    │   │       ├── client/
    │   │       ├── tools/
    │   │       ├── identity/
    │   │       ├── mapping/
    │   │       └── recovery/
    │   ├── mcp/
    │   ├── api/
    │   ├── admin/
    │   ├── ui/
    │   └── shared/
    ├── db/migrations/
    ├── docs/
    ├── prototype/
    ├── scripts/
    ├── test/
    ├── deploy/
    ├── Dockerfile
    ├── docker-compose.yml
    ├── package.json
    └── .gitlab-ci.yml

Não criar diretórios vazios por estética. Cada diretório nasce quando entra código real.

---

## 7. Layout private/persistente alvo

Criar o diretório no bootstrap; migrar conteúdo somente quando o consumidor correspondente for migrado.

    nomos-private/
    ├── config/
    ├── credentials/
    │   ├── github/
    │   └── integrations/
    ├── postgres/
    ├── runtime/
    ├── evidence/
    ├── provisioning/
    └── deploy/

Cada item do private antigo recebe uma classificação:

- KEEP — necessário no runtime novo;
- ARCHIVE — histórico/evidência apenas;
- DROP — obsoleto;
- REBUILD — gerado novamente.

---

## 8. Chaves e secrets

### Merge authorization private key

Material atual: TAIGA_MCP_MERGE_AUTH_PRIVATE_KEY_B64.

- [ ] preservar durante bootstrap;
- [ ] mover para o private NOMOS quando o consumidor for migrado;
- [ ] manter alias temporário se necessário;
- [ ] DECISION: antes de canonizar no Core, decidir se ownership continua no NOMOS ou pertence a integração específica;
- [ ] remover nome legado somente depois de todos os consumidores migrarem.

Não rotacionar só por rename.

### GitGate public key

Material atual: TAIGA_MCP_GITGATE_PUBLIC_KEY_B64.

- [ ] preservar enquanto receipts GitGate forem verificados;
- [ ] mover configuração para private NOMOS;
- [ ] nunca importar private key do GitGate para NOMOS.

### GitHub publication key

- [ ] criar/migrar credencial de publicação para nomos-private/credentials/github/;
- [ ] cadastrar public key no GitHub se necessário;
- [ ] provar publicação do SHA testado;
- [ ] remover dependência do path/nome legado.

---

# FASE 0 — Corrigir documentos e congelar baseline

## Objetivo

Começar a migração com arquitetura/plano coerentes e baseline reproduzível.

### T0.1 — Corrigir boundary Engine/Connector

- [x] Connector apenas declara capabilities e mutates_properties.
- [x] admission boundary MCP/API resolve activation e aplica governed_properties.
- [x] chamada governada recebe contexto autorizado do Engine.
- [x] Connector não conhece activation/policy storage para enforcement.

### T0.2 — Corrigir ordem do protótipo

- [x] architecture: protótipo depois do DOGFOOD-0 e antes do Core grande.
- [x] implementation plan usa a mesma ordem.

### T0.3 — Fechar revisão histórica

- [x] review continua disponível como registro.
- [x] cabeçalho declara que perguntas antigas não são pendências.
- [x] docs/architecture.md é canônico.

### T0.4 — Connector Parity Baseline

- [x] catálogo atual conhecido: 257 tools.
- [x] gerar inventário versionado por família/capability em docs/connector-parity-baseline.md.
- [x] mapear cada família para testes existentes/navegação disponível.
- [x] marcar cada tool como MIGRATE, LEGACY-WORKFLOW, ADMIN ou UNDECIDED.
- [x] definir subset mínimo necessário para DOGFOOD-0.
- [x] regra explícita: nenhum drop silencioso; teste de paridade prova que somente 14 tools legadas aprovadas saíram e `nomos_info` entrou.

### T0.5 — Baseline técnico

- [x] Public Release Check PASS.
- [x] lint PASS.
- [x] typecheck PASS.
- [x] build PASS.
- [x] testes PASS: workflow/tools/core e DB real; package/release checks também PASS.
- [x] registrar baseline: commit 73d59aa, pipeline 734 SUCCESS.

**Gate FASE 0:** CONCLUÍDO.

Nota de paridade: o inventário prova catálogo/classificação, não semântica de todas as 257 tools. Cada família só pode ser marcada MIGRATED depois de teste comportamental suficiente da parte efetivamente migrada; não escrever centenas de testes para itens deferred.

---

# FASE 1 — Bootstrap NOMOS e shell mínimo

## Objetivo

Criar o produto novo sem carregar a composição antiga.

### T1.1 — Diretórios

- [x] criar <workspace-root>/nomos como worktree da branch feature/nomos-bootstrap;
- [x] criar <workspace-root>/nomos-private;
- [x] não migrar conteúdo private ainda;
- [x] validar ownership/permissões dos dois diretórios.

### T1.2 — Bootstrap público

- [x] package primário renomeado para NOMOS; bins `taiga-mcp*` mantidos apenas como aliases temporários até cutover;
- [x] reutilizar toolchain TypeScript/lint/build existente sem importar runtime legado;
- [x] docs canônicos disponíveis no worktree da branch de implementação;
- [x] Dockerfile/compose NOMOS implementados para Streamable HTTP; imagem primária executa `dist/nomos/http-index.js`;
- [x] novo shell NOMOS não importa workflow/policy legado.

### T1.3 — Novo composition root

Não copiar os atuais server.ts, http.ts e index.ts.

- [x] criar novo bootstrap NOMOS em src/nomos/index.ts;
- [x] criar transporte MCP stdio mínimo;
- [x] criar Streamable HTTP MCP limpo/stateless com bind/path/bearer configuráveis e sem imports de workflow/policy legado;
- [x] criar composition root novo em src/nomos/server.ts;
- [x] criar contrato mínimo NomosConnector e provar composição por teste;
- [x] shell nasce sem workflow/policy legado; admission boundary será adicionado no Core quando houver activation;
- [x] teste in-memory prova startup/catálogo sem policy DB legado.

**Gate FASE 1:** CONCLUÍDO — NOMOS inicia por composition root/stdio próprio, sem policy/workflow legado; Connector Taiga ainda não foi extraído.

---

# FASE 2 — Extrair Connector Taiga útil

## Objetivo

Chegar ao DOGFOOD-0 com Taiga funcional sem depender do workflow/policy legado.

### T2.1 — Base técnica

- [x] EXTRACT src/client.ts para src/nomos/connectors/taiga/client.ts;
- [x] EXTRACT helpers técnicos puros de sanitize/error para o Connector Taiga;
- [x] EXTRACT/REHOME src/identity.ts para o Connector Taiga, sem workflow/policy imports;
- [x] EXTRACT/REFACTOR workflow/refs.ts para identity/reference do Connector, sem renderer de workflow;
- [x] preservar contrato UUID v7 e adicionar smoke de identidade no namespace novo; cobertura profunda legado continua como baseline até migração completa.

### T2.2 — Tools puras

Extrair primeiro famílias sem dependência normativa:

- [x] wiki — extraído e com teste comportamental;
- [x] search — extraído e com teste comportamental;
- [x] statuses — extraído e com teste comportamental;
- [x] roles — extraído e com teste comportamental;
- [x] users — extraído e com teste comportamental;
- [x] webhooks — extraído e com teste comportamental;
- [x] export/import — extraído e com teste comportamental;
- [x] resolver — extraído e com teste comportamental;
- [x] memberships — extraído e com teste comportamental;
- [x] timeline — extraído e com teste comportamental;
- [x] custom attributes — extraído; removido acoplamento legado ao project-profile; teste comportamental da capability direta.
- [ ] outras confirmadas pelo inventário T0.4.

### T2.3 — CRUD com acoplamento legado

- [x] REFACTOR tasks: removidos auto-owner e proibição workflow-only de Task sem Story; preservada validação Taiga de milestone + UUID.
- [x] REFACTOR userstories: removido auto-owner legado; CRUD/bulk + UUID preservados.
- [x] REFACTOR epics: removido auto-owner em criação relacionada; CRUD + UUID preservados.
- [x] REFACTOR issues: promoção para Story desacoplada de auto-owner; UUID preservado.
- [x] preservar CRUD + UUID; readback permanece onde o contrato legado já o exigia.
- [x] módulos CRUD migrados não importam runtime workflow/policy antigo.

### T2.4 — Projetos/history/milestones

- [x] REFACTOR projects: CRUD Taiga puro extraído; project profile/policy mirror não migram como Connector.
- [x] REFACTOR history: history/comment CRUD nativo; removida assinatura/autoria do workflow legado.
- [x] separar CRUD de milestones da lógica merge/continuation; Connector agora expõe somente CRUD/stats/watch.
- [x] prepare/confirm/close com merge-auth/continuation ficaram fora do Connector DOGFOOD-0; reavaliar somente por caso real.

### T2.5 — Parity mínimo DOGFOOD-0

- [x] auth Taiga — smoke real pelo novo runtime NOMOS usando private env existente;
- [x] project list — smoke real retornou 15 projetos visíveis;
- [x] CRUD principal — projects + Epic/Story/Task/Issue migrados e testados;
- [x] search/history — migrados e testados;
- [x] move/order necessário extraído sem dependência normativa; suíte comportamental legada portada para o módulo NOMOS.
- [x] UUID v7 — extraído e criação de Task validada com identidade completa;
- [x] canonical refs — extraídos sem renderer workflow;
- [x] MCP smoke — stdio e Streamable HTTP NOMOS expõem 244 tools + nomos_info + Connector Taiga real;
- [x] testes correspondentes PASS — 42 testes focados NOMOS/HTTP/paridade/move neste checkpoint.

## DOGFOOD-0

- [x] novo runtime NOMOS ativo em worktree/branch de implementação;
- [x] novo composition root sem server/http/index legados;
- [x] Connector Taiga funcional em smoke real por stdio e HTTP; ambos listaram 15 projetos reais.
- [x] CRUD normal sem imports obrigatórios de workflow/policy legado nos módulos migrados;
- [x] endpoint NOMOS agent-ready com runtimes GPT/Claude separados; ciclo MCP real create → readback → delete executado contra Taiga com cleanup confirmado. Ligação dos tunnels dos produtos fica como integração operacional separada.

**Gate FASE 2:** CONCLUÍDO — novo runtime/composition root, Connector Taiga real, paridade controlada, leitura e escrita reversível reais via MCP NOMOS. Conectar os tunnels dos produtos ChatGPT/Claude permanece tarefa operacional e não bloqueia o protótipo.

---

# FASE 3 — UI executável definitiva com Mock Adapter

## Objetivo

Construir a UI real do NOMOS já no local/arquitetura definitiva, inicialmente ligada a um Mock Adapter. **Não existe etapa futura de portar o protótipo.** A evolução troca mocks por vertical slices reais mantendo os mesmos componentes/contratos visuais.

- [x] primeira UI executável criada;
- [ ] mover a UI de `prototype/` para o package/local definitivo sem reescrever componentes;
- [x] definir tokens/tema/componentes reutilizáveis no próprio protótipo;
- [x] navegação funcional entre Workflow/Connectors/Versions/Audit;
- [x] graph editor interativo/mockado com seleção, zoom e drag/drop de State;
- [x] State nodes;
- [x] Transition edges em SVG derivadas dos nodes;
- [x] inspector funcional sobre seleção mockada, mapping e active_state;
- [x] Guards/Effects visuais;
- [x] Connector compatibility visível + view de Connectors;
- [x] simulator executável com fresh-read/SelectionPolicy/Guards/decision;
- [x] fixtures GPT-only e GPT+Claude;
- [ ] revisão UX humana — protótipo servido no DEV para avaliação; aprovação visual de André pendente;
- [x] implementar contrato responsivo + estados normal/loading/empty/error; QA visual humano ainda pendente na revisão UX;
- [ ] congelar HTML aprovado como referência da implementação — depende da revisão UX;
- [ ] gerar screenshots de documentação a partir do HTML aprovado;
- [ ] decidir quais componentes do protótipo podem ser promovidos diretamente para a UI final.

**Gate FASE 3:** UI executável aprovada como contrato do produto; Mock Adapter pode começar a ser substituído por vertical slices reais sem reescrever a tela.

---

# FASE 3A — Fechar comportamento da UI antes do Core

## Objetivo

Validar o produto por uso real da interface mockada antes de desenhar schema/Core definitivo.

- [ ] Project creation flow;
- [ ] escolher exatamente um Connector ativo por projeto no v1;
- [ ] importar States/colunas automaticamente de projeto Taiga existente;
- [ ] projeto novo permite criar States/colunas pela UI;
- [ ] State usa identidade interna estável; label é mutável e não quebra relações;
- [ ] esconder Stable ID e binding técnico da UI normal;
- [ ] eliminar `Taiga mapping` persistente da UX normal; correspondência só existe no wizard de import/template quando necessária;
- [ ] aplicar template a projeto existente com correspondência única e escolha global de labels (template ou backend), sem modo híbrido automático;
- [ ] mostrar criação/remoção de States extras antes de aplicar template;
- [ ] delete State possui preview determinístico de dependências; CASCADE garante integridade estrutural, mas não substitui validação de domínio;
- [ ] States existentes aparecem todos no graph; drag reposiciona, não "adiciona ao workflow";
- [ ] Transition é edge direcional explícita; ida e volta são duas Transitions distintas;
- [ ] clicar edge abre Inspector da Transition;
- [ ] arrastar Guard/Effect para a Transition funciona no Mock Adapter;
- [ ] `Owner Required` (Guard) e `Assign Actor` (Effect) possuem nomes/semântica inequívocos;
- [ ] toolbox inicial remove Pills sem caso real comprovado (ex.: CI Pass/Artifact se ainda não houver contrato);
- [ ] Focus Path mostra apenas o subgrafo relevante, escondendo os demais nodes;
- [ ] GraphLayout isolado de StateNode/TransitionEdge para futura troca de algoritmo/roteamento;
- [ ] painel de Configuration Drift bloqueia mutações governadas até resolução humana explícita; leituras/diagnóstico continuam disponíveis;
- [ ] Actors & Permissions configuráveis por projeto; nada GPT/Claude hardcoded;
- [ ] defaults de criação por tipo de entidade configuráveis (ex.: Task default Actor), separados de Guard/Effect;
- [ ] `active_states` configurável + `max_active_tasks` configurável; estados fora de `active_states` não contam;
- [ ] limite por State/Actor permanece FUTURE até caso real; modelagem não deve impedir extensão futura;
- [ ] revisão/history de workflow: default global 5, override por projeto opcional; poda FIFO de revisions antigas não protegidas;
- [ ] Draft → Simulate → Activate/Apply completamente compreensível na UI;
- [ ] Activate mostra plano de mudanças antes de escrever no backend.

**Gate FASE 3A:** André consegue configurar um projeto completo mockado e considera o comportamento intuitivo/correto.

---

# FASE 3B — Git Capability e NOMOS Client/Runner — contrato

## Objetivo

Absorver o caso de uso do GitGate dentro do NOMOS sem transformar Git em responsabilidade do Engine nem criar outro serviço distribuído.

Arquitetura aprovada:

```text
Server/Pill → operação Git tipada → NOMOS Client/Runner local → Git workspace
```

- [ ] criar `packages/git` e definir contratos `Git.CreateBranch`, `Git.EnsureBranch`, `Git.Commit`, `Git.Push`, `Git.Merge`, `Git.DeleteBranch`;
- [ ] cada operação possui schema fechado de inputs/resultados/erros;
- [ ] nenhuma operação aceita shell arbitrário;
- [ ] templates Git oficiais/versionados em `templates/` quando necessários;
- [ ] server deriva `TransitionContract` por projeto/revision e o expõe junto do contexto normal do item; MCP não armazena regra;
- [ ] execução valida todos os inputs antes do primeiro side effect;
- [ ] branch names/merge strategy/push targets derivados automaticamente quando configuráveis/determinísticos;
- [ ] commit message segue template versionado; agente fornece somente variáveis não deriváveis;
- [ ] server gera `ExecutionPlan` completo; client/runner não mantém regra de projeto, executa localmente via `packages/git` e retorna evidence tipada;
- [ ] servidor não precisa montar/acessar diretamente todos os workspaces Git;
- [ ] provar equivalência dos comportamentos GitGate necessários antes de aposentar GitGate;
- [ ] merge-auth/GitGate keys continuam provisórias até equivalência/cutover; depois remover.

**Gate FASE 3B:** contrato Git fechado e mockável; implementação real pode entrar por vertical slice sem serviço GitGate separado.

---

# FASE 4 — Migrar private/persistência necessária

## Objetivo

Fazer o runtime novo depender apenas de private NOMOS para consumidores já migrados.

- [x] classificar conteúdo antigo KEEP/ARCHIVE/DROP/REBUILD em docs/private-migration-inventory.md;
- [x] migrar config necessária para nomos-private/config; runtime GPT/Claude já consome private NOMOS;
- [x] migrar credenciais necessárias; GitHub key pair copiado sob nome NOMOS com permissões preservadas;
- [x] preservar merge-auth key em config/legacy-integration-keys.env sem canonizar ownership;
- [x] preservar GitGate public key provisoriamente junto da merge-auth key;
- [x] preparar GitHub publication key/config no nomos-private; cadastro/uso efetivo no GitHub fica na FASE 13;
- [x] preparar postgres/ como REBUILD; legacy policy DB não foi copiado;
- [x] public-surface PASS; material sensível permanece apenas no repo privado GitLab-local.

**Gate FASE 4:** CONCLUÍDO para o escopo já migrado — `nomos-private` é repo privado GitLab próprio (project 32), runtime/config/credentials sobreviventes migrados, evidência antiga arquivada e PostgreSQL marcado para rebuild.

---

# FASE 4A — Cutoff de identidade/repositório antes das vertical slices reais

## Objetivo

Criar um marco inequívoco entre "migração do Taiga MCP" e "produto NOMOS" sem destruir a rastreabilidade do legado.

Pré-condições:

- [ ] FASE 3/3A UI aprovada;
- [ ] layout `packages/server|client|ui|git|shared` aprovado e aplicado;
- [ ] Connector Taiga/paridade necessária preservados;
- [ ] `nomos-private` completo para consumidores já migrados;
- [ ] nenhum bloqueio de arquitetura aberto para a primeira vertical slice.

Cutoff:

- [ ] marcar/taguear último estado do Taiga MCP legado;
- [ ] congelar repo legado como archive/read-only; **não destruir a única história**;
- [ ] inicializar Git NOMOS limpo a partir do snapshot aprovado;
- [ ] primeiro commit do novo histórico: `Initial NOMOS baseline`;
- [ ] configurar GitLab NOMOS + GitHub NOMOS + CI/worker no novo histórico;
- [ ] provar branch `validate-only` e `main` 5-stage no novo repo;
- [ ] retirar aliases/bins legados que já não tenham consumidor.

Layout/storage físico planejado:

```text
/nomos/
├── nomos/
└── nomos-private/
```

Archive físico do legado antes da deleção definitiva:

- [ ] mover `taiga-mcp`, `taiga-private`, stores e resíduos para um **archive root fora do workspace ativo/SCOPE**;
- [ ] archive root é configurado no private/infra, nunca hardcoded no repo público;
- [ ] gerar manifest com origem, SHA/tag final, data do archive e `delete_after`;
- [ ] montar archive read-only no NOMOS apenas se consulta histórica ainda for necessária;
- [ ] apagar definitivamente somente após `delete_after` + confirmação de ausência de consumidores.

Limpeza física somente após equivalência/cutover:

- [ ] remover `taiga-mcp/`;
- [ ] remover `taiga-private/`;
- [ ] remover `pnpm-store/` legado quando nenhum consumidor existir;
- [ ] remover `.nomos-node_modules-broken*`/resíduos temporários;
- [ ] renomear/migrar root/mount `/taiga` → `/nomos`;
- [ ] atualizar mount NFS, container, worker, systemd, deploy paths, DNS/hostname e qualquer path absoluto;
- [ ] busca final por referências legadas antes de delete.

**Gate FASE 4A:** desenvolvimento funcional novo passa a acontecer somente no repositório/paths NOMOS; legado existe apenas como archive/recovery até limpeza final.

---

# MÉTODO DE DESENVOLVIMENTO APÓS A UI APROVADA

A implementação passa a ser **vertical-slice / evolutionary design**. Não construir PostgreSQL inteiro ou Core inteiro antes de uma necessidade concreta da UI.

Ordem inicial:

1. Project + Connector + States/Columns real;
2. Draft + revision history real;
3. Activate/Apply + reconciliation Taiga real;
4. Transitions real;
5. Guards/Effects/Pills real;
6. Actors & Permissions real;
7. SelectionPolicy/limits;
8. concurrency/journal/UNCERTAIN;
9. Git Capability real conforme Transitions que a utilizarem.

As FASES 5–10 abaixo passam a ser **capability checklists**, não uma ordem big-bang obrigatória. Cada item entra somente quando uma vertical slice exigir.

---

# FASE 5 — PostgreSQL NOMOS mínimo

## Objetivo

Criar schema somente para conceitos aprovados.

Entidades conceituais iniciais:

    projects
    connectors
    connector_binding_versions
    workflow_versions
    states
    transitions
    guards
    effects
    pill_catalog
    activations
    transition_executions
    execution_journal
    audit_events

- [ ] revisar migrations legadas 0001–0006 apenas como fonte de padrões;
- [ ] não importar schema antigo por compatibilidade;
- [ ] escrever migrations NOMOS novas;
- [ ] migration from-zero PASS;
- [ ] PostgreSQL real em CI;
- [ ] provar ausência de clone autoritativo de work items Taiga.

---

# FASE 6 — Core mínimo

- [ ] WorkflowVersion;
- [ ] State;
- [ ] Transition;
- [ ] Activation;
- [ ] ConnectorBindingVersion;
- [ ] capability validation;
- [ ] deny-by-default sem edge;
- [ ] Guard contract;
- [ ] Effect contract;
- [ ] execution/audit básico;
- [ ] admission boundary usando mutates_properties + governed_properties.

Criar somente pills exigidas por casos reais.

## DOGFOOD-1

- [ ] transitions básicas governadas em projeto real.

---

# FASE 7 — SelectionPolicy

- [ ] story_selection = FIRST | LAST;
- [ ] task_selection = FIRST | LAST;
- [ ] max_open_sprints = N | UNLIMITED;
- [ ] max_active_tasks = N | UNLIMITED;
- [ ] initial_state;
- [ ] active_states;
- [ ] mapping 1:1 fail-closed;
- [ ] ordem relida do Taiga;
- [ ] mudança manual de ordem refletida imediatamente;
- [ ] mudança manual de estado refletida imediatamente;
- [ ] sem fila/snapshot autoritativo.

## DOGFOOD-2

- [ ] próxima Story/Task escolhida pela ordem real do Taiga.

---

# FASE 8 — Concorrência, journal e UNCERTAIN

- [ ] advisory lock PostgreSQL de sessão por projeto;
- [ ] conexão pinada;
- [ ] session affinity documentada;
- [ ] transações DB curtas;
- [ ] fresh read;
- [ ] revalidação SelectionPolicy;
- [ ] revalidação Guards;
- [ ] PENDING para Effect recuperável;
- [ ] write limit-relevante;
- [ ] evidência mínima suficiente;
- [ ] unlock em finally;
- [ ] conexão inválida descartada;
- [ ] BUSY/RETRYABLE em contenção;
- [ ] UNCERTAIN conservador;
- [ ] reconciliação oportunista;
- [ ] delta dentro do limite: count_after <= max;
- [ ] delta fora do limite: count_after <= count_before;
- [ ] sem lease/sweeper/scheduler/fila/retry cego.

## DOGFOOD-3

- [ ] concorrência real validada.

---

# FASE 9 — Criação direta, defaults e Effects

- [ ] criação direta apenas em initial_state;
- [ ] propriedade governada explícita = DENY;
- [ ] default governado = não aplicar via criação direta;
- [ ] operação atômica;
- [ ] Effect que cria work item cria em initial_state;
- [ ] avanço para estado ativo exige transition;
- [ ] nenhum Effect fura contador/SelectionPolicy.

---

# FASE 10 — Templates/defaults por projeto

- [ ] template oficial versionado;
- [ ] states/cores;
- [ ] transitions;
- [ ] Guards/Effects;
- [ ] mappings;
- [ ] SelectionPolicy;
- [ ] limites default;
- [ ] configuração visual;
- [ ] criação copia versão para o projeto;
- [ ] mudar template não altera projeto existente.

---

# FASE 11 — Triagem final de workflow/policy legado

Para cada arquivo atual: EXTRACT | REFACTOR | REPLACE | DELETE.

### Fortes candidatos a preservar/refatorar

- [ ] refs/UUID;
- [ ] mutation boundary;
- [ ] readback/proofs;
- [ ] advisory lock/recovery comprovadamente genérico;
- [ ] merge authorization — DECISION quando chegar nesta fase.

### Fortes candidatos a substituir/remover

- [ ] GPT/Claude hardcoded;
- [ ] regras por string de status;
- [ ] matriz normativa antiga;
- [ ] start rules específicas;
- [ ] story-order substituída por SelectionPolicy;
- [ ] governance CLI antiga;
- [ ] continuation JSONL legado;
- [ ] engineering review específico se não virar template/pill.

Nenhum arquivo sobrevive apenas porque possui muitos testes.

---

# FASE 12 — CI/CD NOMOS

## Baseline real atual

Contrato adotado:

    feature branch → validate
    default branch → validate → tag → release → publish → deploy

Toda branch executa validação completa, mas não gera tag, release, publicação ou deploy. Somente a default branch percorre os cinco stages. O stage deploy consome o release/tag e injeta essa identidade na imagem; enquanto o runtime NOMOS não estiver pronto, ele funciona como contrato de imagem, sem realizar cutover de produção.

## Alvo NOMOS

- [x] feature branches limitadas ao stage validate;
- [x] tag/release/publish restritos à default branch;
- [ ] manter gates de validação paralelos;
- [x] stage deploy criado para construir/provar imagem com tag + SHA do release;
- [ ] tag verde ligada ao SHA;
- [x] release artifact renomeado para `nomos-<tag>.tgz` e manifest continua amarrado ao SHA/tag;
- [x] Dockerfile recebe `NOMOS_BUILD`/`NOMOS_BUILD_COMMIT` e grava OCI title/version/revision;
- [ ] publicação GitHub somente após verde;
- [ ] push da imagem somente após verde;
- [ ] substituir o Deploy Image Contract por deploy efetivo da mesma imagem quando o runtime NOMOS estiver pronto;
- [ ] smoke pós-deploy;
- [ ] rollback;
- [ ] secrets externos.

Não preservar “cinco stages” por estética. Preservar invariantes; stages finais devem refletir o fluxo real.

---

# FASE 13 — GitHub

Repo público alvo: apinheiro99/NOMOS.

- [x] configurar credencial/chave NOMOS em `nomos-private`; `git ls-remote` autenticado no GitHub NOMOS = PASS;
- [x] publisher refatorado para consumir private key somente de `nomos-private/credentials/github/nomos`;
- [x] public key já aceita pelo GitHub atual — autenticação SSH ao repositório NOMOS comprovada;
- [x] remover referências de publicação ao nome antigo no publisher/CI; variáveis agora são `NOMOS_PRIVATE_PATH` e `NOMOS_GITHUB_*`;
- [ ] provar mirror do SHA testado;
- [ ] provar tag/release consistentes;
- [x] default branch `main` visível no GitHub via autenticação NOMOS;

---

# FASE 14 — PROD

Seguir o padrão operacional já usado nos outros serviços: imagem descartável + private/persistência externa.

- [ ] preparar paths persistentes;
- [ ] preparar nomos-private;
- [ ] env/secrets;
- [ ] PostgreSQL/conexão;
- [ ] publicar imagem;
- [ ] subir container NOMOS;
- [ ] healthcheck;
- [ ] smoke MCP/API;
- [ ] smoke Connector Taiga;
- [ ] smoke Core;
- [ ] rollback validado.

Worker de deploy pode ser implementado pelo Claude Code; não deve conter regra de domínio.

---

# FASE 15 — Dogfood avançado

- [ ] DOGFOOD-4: GPT e Claude trabalhando pelo MCP NOMOS.
- [ ] DOGFOOD-5: NOMOS administrando o próprio projeto NOMOS.
- [ ] nenhuma operação normal exige runtime workflow/policy legado.
- [ ] issues encontradas no dogfood viram tarefas no próprio fluxo.

---

# FASE 16 — Cutover e remoção do legado

## Pré-condições

- [ ] Connector Taiga parity PASS;
- [ ] UUID identity PASS;
- [ ] MCP/API smoke PASS;
- [ ] Core PASS;
- [ ] SelectionPolicy PASS;
- [ ] concorrência PASS;
- [ ] journal/recovery PASS;
- [ ] pipeline PASS;
- [ ] GitHub publish PASS;
- [ ] PROD smoke PASS;
- [ ] dogfood PASS.

## Busca obrigatória por dependência legada

Antes de remover:

- [ ] procurar taiga-mcp;
- [ ] procurar taiga-private;
- [ ] procurar TAIGA_MCP_*;
- [ ] procurar package/bin/service names antigos;
- [ ] procurar paths privados antigos;
- [ ] procurar unit files/scripts/deploy antigos;
- [ ] classificar cada ocorrência restante.

## Cutover

- [ ] congelar writes no runtime antigo;
- [ ] snapshot/backup;
- [ ] parar runtime antigo;
- [ ] mover/renomear storage/root para layout `/nomos/nomos` + `/nomos/nomos-private`;
- [ ] subir container NOMOS;
- [ ] validar private;
- [ ] validar PostgreSQL;
- [ ] validar keys;
- [ ] validar GitHub;
- [ ] validar MCP/API;
- [ ] validar Taiga Connector;
- [ ] liberar writes.

## Limpeza

- [ ] remover diretório ativo `taiga-mcp`;
- [ ] remover diretório ativo `taiga-private`;
- [ ] remover `pnpm-store` legado se não houver consumidor;
- [ ] remover resíduos `.nomos-node_modules-broken*`;
- [ ] confirmar que somente NOMOS/NOMOS-private permanecem no root ativo;

Só depois do cutover comprovado:

- [ ] remover diretório público legado do storage ativo;
- [ ] remover private legado do storage ativo;
- [ ] remover package/bin/service antigos;
- [ ] remover scripts/templates/configs mortos;
- [ ] remover migrations não usadas pelo produto novo;
- [ ] remover docs normativos antigos;
- [ ] remover código GPT/Claude hardcoded;
- [ ] remover artefatos temporários de migração.

Git histórico continua sendo a rede de segurança.

---

## 9. Mapa de migração do código

| Área atual | Classificação | Regra |
|---|---|---|
| src/client.ts | EXTRACT | Connector Taiga |
| src/identity.ts | EXTRACT | preservar comportamento/testes |
| workflow/refs.ts | EXTRACT + REFACTOR | mover para identity/reference |
| helpers técnicos puros | REUSE/EXTRACT | shared ou Connector conforme dependência |
| tools puras | EXTRACT | Connector Taiga |
| tasks/userstories/epics/issues | REFACTOR | remover hooks legacy, preservar CRUD/UUID |
| milestones | REFACTOR pesado | separar CRUD de merge/continuation |
| projects | REFACTOR | separar CRUD de policy mirror |
| history | REFACTOR leve | retirar acoplamento desnecessário |
| http.ts | REPLACE | transporte NOMOS novo |
| server.ts | REPLACE | composition root NOMOS |
| index.ts | REPLACE | bootstrap NOMOS |
| src/policy/* | majoritariamente REPLACE | reaproveitar padrões, não modelo |
| src/workflow/* | majoritariamente REPLACE/DELETE | extrair só peças comprovadas |
| merge-auth | UNDECIDED | preservar até decisão de ownership |
| governance/CLI | DELETE após equivalência | arquitetura antiga |
| admin | REPLACE/REFACTOR | API administrativa NOMOS |
| migrations legadas | NÃO MIGRAR COMO SCHEMA | apenas fonte de padrões |
| continuation JSONL | DELETE após cutover | não vira persistência NOMOS |

---

## 10. Testes obrigatórios

### Connector Taiga

- [ ] parity do subset DOGFOOD-0;
- [ ] parity final aprovada;
- [ ] CRUD;
- [ ] move/order;
- [ ] history/search;
- [x] custom attributes — extraído; removido acoplamento legado ao project-profile; teste comportamental da capability direta.
- [x] UUID v7 — extraído e criação de Task validada com identidade completa;
- [x] canonical refs — extraídos sem renderer workflow;
- [ ] readback/failures.

### Core

- [ ] deny-by-default;
- [ ] Guard PASS/DENY;
- [ ] Effect ordering;
- [ ] activation pinning;
- [ ] mapping 1:1;
- [ ] admission boundary;
- [ ] governed_properties.

### SelectionPolicy

- [ ] FIRST;
- [ ] LAST;
- [ ] reorder imediato;
- [ ] max_open_sprints;
- [ ] max_active_tasks;
- [ ] delta;
- [ ] estado externo vence.

### Concorrência/recovery

- [ ] dois agentes simultâneos;
- [ ] crash antes de PENDING;
- [ ] crash depois de PENDING;
- [ ] timeout de write;
- [ ] UNCERTAIN;
- [ ] lock release por queda de sessão;
- [ ] BUSY retryable.

### Release/deploy

- [ ] tag == release == image version;
- [ ] SHA testado == SHA publicado;
- [ ] GitHub mirror;
- [ ] image startup;
- [ ] private mounts ausentes falham claramente;
- [ ] deploy usa a imagem testada.

---

## 11. Fora do v1

- NÃO IMPLEMENTAR segundo Connector.
- NÃO IMPLEMENTAR LangGraph no Core.
- NÃO IMPLEMENTAR policy language.
- NÃO IMPLEMENTAR mapping 1:N.
- NÃO IMPLEMENTAR Redis/Kafka.
- NÃO IMPLEMENTAR microservices.
- NÃO IMPLEMENTAR distributed lock.
- NÃO IMPLEMENTAR saga/compensação genérica.
- NÃO IMPLEMENTAR scheduler/sweeper autônomo.
- NÃO IMPLEMENTAR custom executable pills.
- NÃO OTIMIZAR granularidade do lock sem contenção real.

---

## 12. Continuidade entre agentes

Ao terminar uma sessão:

1. atualizar os checkboxes realmente concluídos;
2. atualizar Estado atual;
3. registrar o próximo item como NEXT;
4. registrar SHA/branch/pipeline relevante;
5. registrar bloqueios concretos;
6. commit/push do guia junto com o trabalho correspondente.

Novo agente deve começar por:

1. git status;
2. branch/HEAD;
3. docs/implementation-plan.md;
4. docs/architecture.md;
5. validar a primeira tarefa pendente no código real;
6. continuar sem redesenhar decisões já fechadas.

---

## 13. Próxima sequência objetiva

**NEXT — UI REAL + CUTOVER PREPARATION**

1. reorganizar workspace para `packages/server`, `packages/client`, `packages/ui`, `packages/git`, `packages/shared` usando REACH como referência de estrutura, sem copiar regras de domínio;
2. mover UI executável do diretório `prototype/` para seu local definitivo, preservando componentes;
3. implementar Mock Adapter de States/Transitions/Pills/Actors/Configuration Drift/Activation;
4. fechar contrato Git Capability + Client/Runner e required-inputs one-shot;
5. André aprovar UX/comportamento;
6. executar FASE 4A: freeze/archive legado + Git NOMOS limpo + novo baseline;
7. iniciar primeira vertical slice real: Project + Connector + States/Columns;
8. substituir mocks por realidade slice a slice.

Se a sessão cair, **não iniciar Core/DB big-bang**. Ler este arquivo e continuar do primeiro item pendente de FASE 3/3A/3B/4A.
