# NOMOS — Plano de implementação

Documento único e autocontido de execução. Quem for executar lê este arquivo e segue; não precisa do histórico de conversa.
Regras de domínio (Engine, journal, locks, limites): [`architecture.md`](architecture.md). Se os dois divergirem sobre **domínio**, vale a arquitetura; sobre **ordem, ferramentas, CI/CD e deploy**, vale este plano.
Hosts, usuários e caminhos reais ficam em `nomos-private/deploy/infrastructure.md` (nunca aqui: este repositório é público).

**NEXT: validar a auditoria do GPT e definir a ordem (o #39 espera o #43), #43, #39 (editar o projeto e escolher o workflow), #40 (Actors e Agents viram uma coisa só), #38 (cifrar o login do Connector), #26, #28, #34, #21, #29, Git (#13), S8, S7, S9.** O #27, o #32, o #33, o #35 e o #37 estão em produção; o projeto NOMOS usa o workflow v7, com quem recebe o card em cada passagem; o #32 espera o André digitar o login de cada agente em Config. O #23 está com a release 1 em produção; a release 2 remove o token compartilhado, depois que o André trocar os tokens. A ordem do dia vive na Sprint do Taiga. Meta do André: no fim, o trabalho de construir o NOMOS é gerido só pelo NOMOS. UI aprovada pelo André em 2026-12-12.

### Pedidos em aberto (2026-12-12)

O dia a dia anda no Taiga, projeto NOMOS, Sprint 1. Esta lista só garante que nenhum pedido se perca; `#n` é o card. Só recebe `[x]` o que foi conferido funcionando.

**Pedidos de 2026-12-12, à tarde**

- [x] a permissão `administer` passa a se chamar `administrator` em todo lugar (#30)
- [x] no staging ninguém mexe à mão: o agente que testa já nasce administrador e o E2E prova tudo (#31)
- [ ] cada agente entra no Taiga com o próprio login, e o Taiga mostra quem fez; a senha é digitada na UI, junto da conta do ator (#32; antes, um token MCP por agente, #23)
- [x] as telas com dados que mudam se atualizam sozinhas, sem refresh, como no REACH; tela estática não precisa (#33)
- [x] o token do agente já sai copiado, com botão de copiar e o comando pronto para o Claude Code (#35)
- [ ] segredos e configuração tratados só pela UI, sem copiar para arquivo; o `.env` encolhe até o mínimo (decidido em 2026-12-12: token só como hash, senha do Taiga cifrada no #32; OAuth no futuro, `architecture.md` §15.5)
- [x] cada projeto com o próprio workflow e o próprio limite de cards ativos (NOMOS 3, REACH 1): dar nome, renomear, editar os antigos e apagar (#37)
- [ ] editar um projeto na página Projects: nome e workflow em vigor, escolhido ali; um rascunho pode partir do workflow de outro projeto ou do template (#39)
- [ ] Actors e Agents viram uma coisa só: o ator entra com o login do Taiga e, se aceito, recebe o token; o projeto só diz quem participa e o que pode (#40)
- [ ] auditoria independente do GPT (2026-12-12): conferir cada achado no código e nas regras do projeto; só o que se confirmar vira card
- [ ] tudo na última versão estável: PostgreSQL 19 com migração ensaiada (#41) e as demais dependências, com o audit limpo (#42); aprovado em 2026-12-12
- [ ] estado atual do Taiga sempre lido ao vivo, proposto pelo GPT (F-02); conferir antes do #39 (#43)
- [ ] o login do Connector cifrado no banco, como o dos agentes (#38)
- [x] gastar menos tokens sem perder ritmo
- [ ] pensar o túnel do GPT, com o Taiga MCP anterior como guia (token próprio do GPT; as peças já existem no deploy, desligadas)
- [ ] um NOMOS novo percebe que nada está configurado e abre num guia de configuração, como o Resume Matcher; para depois (#36)
- [ ] este arquivo deixa de guardar trabalho: o que está aberto passa para o Taiga, pelo NOMOS, e o Taiga vira a fonte de verdade e de execução (#34)
- [ ] com o Blueprint completo no card, agentes mais baratos escrevem o código, em paralelo quando os cards são independentes, e outro agente revisa; o Claude planeja, valida e sobe
- [ ] usar o Taiga MCP anterior como guia, sem reinventar: o que funcionou lá é lido antes de desenhar cada card; dúvida se pergunta
- [ ] Git dentro do fluxo (S11, #13), logo depois dos cards abertos da Sprint 1. O fluxo antigo falhava por excesso de travas, às vezes na hora do push: achar esses casos antes de planejar
- [x] o Taiga é a fonte de verdade do trabalho: o Claude cria, altera e reordena cards livremente
- [x] Human Decision só recebe card que precisa do André; o resto espera em Validation

**Projeto NOMOS no Taiga, igual aos outros**

- [x] Sprint 1 com os cards dentro
- [x] fluxo padrão nos status de Task e Story, com as cores ("Validation" no lugar de "GPT Validation")
- [x] módulos ligados: Backlog, Kanban, Epics, Issues, Wiki
- [x] Epic com todas as stories
- [x] usuários do Claude e do GPT como membros, cada um com seu papel; cards no usuário do Claude
- [x] sem story de revisão final por padrão
- [x] fluxo padrão ativo no NOMOS (v2)
- [x] status dos Epics e "Done" arquivado nas Stories (conferido em produção pela prévia do padrão: zero diferenças)

**Config (#14)**

- [x] sem card Server, conexão visível, login só no banco (em dev)
- [x] em produção (v000023)
- [ ] depois disso, apagar as variáveis `TAIGA_*` dos hosts e do repositório privado (#29)

**Padrão de projeto (#15): todo projeto nasce assim e pode ser alterado depois**

- [x] padrão no código, gravado no banco na primeira subida; depois vale o do banco
- [x] servidor cria o projeto no Taiga: módulos, status, cores, prioridades, severidades e UUIDv7; se falhar no meio, não deixa resto (testado com Taiga em memória)
- [x] usuários dos agentes entram como membros, cada um com seu papel (em dev)
- [x] New project: opção "a partir do padrão" (em dev)
- [x] Config: área para editar o padrão (em dev)
- [x] provado em dev num Taiga 6 descartável: módulos, listas, membros e UUIDv7; repetir não muda nada
- [x] provado no staging (E2E cria um projeto pelo padrão e ativa o fluxo)
- [x] em produção, com as contas dos agentes preenchidas no padrão (v000023)
- [x] aplicar o padrão a um projeto que já existe, com prévia (`nomos_apply_template`): feito no projeto NOMOS em produção (v000025)
- [ ] projeto REACH MCP como modelo (pedido de 2026-12-12; vale a última Sprint dele): status, cores, tipos, prioridades, UUID e os três papéis (PO, GPT, Claude) já são iguais; o artefato em cada mudança de status está em produção (#25); o responsável que troca junto com o status também (#27); faltam o modelo de card com 9 seções (#26) e a Story que acompanha suas Tasks (#28)

**Depois, nesta ordem**

- [x] S3: simulação em produção (#2) e prova de que UI e MCP respondem igual (#3)
- [x] criar draft (#6) e salvar atores (#7) pelo MCP: provados em produção (v000027)
- [x] criar projeto pelo MCP (#5): provado em teste e no staging; em produção ainda não houve projeto real para criar
- [x] S6: mover card pelo NOMOS (#20): em produção (v000025), e os cards do NOMOS já andam só por ele
- [x] S6: permissões valem (#22): provado em produção, um agente sem `execute` é recusado
- [ ] S6: resultado incerto resolvido por uma pessoa (#21)
- [x] barreira: tool direta do Taiga não muda status governado (#16), junto com a S6 (#8)
- [ ] S11 (#13), S8 (#9), S7 (#10), túnel (#11, depende do André: id e chave), S9 (#12)

**S1, S2, S4 e S5 funcionam de ponta a ponta** com PostgreSQL real e Taiga simulado. Com `DATABASE_URL`, a UI inteira usa o backend real; sem banco, ou com `?scenario=`, tudo é dado demo. O adapter HTTP passa na mesma suíte de contrato do mock.

Importar, ativar e auditar foi provado contra um Taiga 6 descartável (`deploy/prod/compose.test-taiga.yaml`), pelo mesmo E2E que roda em staging.

Pendências dessas fatias: pelo MCP um agente não age em nome de uma pessoa, mas ainda pode dizer que é outro agente, porque o token é um só (token por agente antes de o GPT entrar, #11); ativar um workflow que exige criar ou renomear status é recusado até a S8; `author` é "UI", o nome do agente, ou "MCP" em draft e criação de projeto; a troca do login do Connector não entra no Audit, que é por projeto. Não há tabela `states` (os States vivem no documento) nem `actor_bindings` (a conta fica no Actor).

Deploy provado em 2026-12-12 (pipeline 1104): staging, gate, E2E com Taiga descartável e produção. Todo push verde na `main` chega a produção.

---

## 0. Resumo

| Fase | Entrega | Você vê | Modelo / esforço |
|---|---|---|---|
| F0 | Pré-voo + workspace `packages/` | pipeline verde | Sonnet 5.5 low |
| F1 | Casca da UI (tema, menu, logo, fundo) servida pelo server | UI no navegador | Sonnet 5.5 low |
| F2 | Staging → gate → E2E → produção | **UI em produção, com dados demo** | Sonnet 5.5 medium |
| F3 | Editor de workflow mockado | desenhar e simular | Sonnet 5.5 medium |
| F4 | Demais telas mockadas + aprovação | **MVP da UI completo** | Sonnet 5.5 low |
| S1–S11 | Backend real, fatia por fatia (API + MCP juntos) | cada tela deixa de ser demo | ver §8 |

O deploy vem **antes** do editor: o caminho até produção é provado com a UI mais simples possível e depois toda entrega passa por ele.

Trocar para Opus 5.5 só em: S6 (execução governada, journal, concorrência) e se uma decisão de arquitetura precisar mudar.

---

## 1. Regras de execução

1. **KISS/YAGNI.** Menor coisa que atende a necessidade real.
2. **Sem duplicação.** Um objeto canônico por responsabilidade. Procurar antes de criar.
3. **Uma fatia por vez**, terminada: código, testes, UI, API, MCP, deploy, docs.
4. Todo bug corrigido ganha teste de regressão que falhava antes da correção.
5. Trabalho em branch; commit → `merge --no-ff` → apaga a branch. Push, tag e apagar remoto só com ordem explícita. Push na `main` dispara deploy.
6. Segredo nunca entra no Git, na imagem, em log ou em artifact. Fica em `.env`/arquivo no diretório privado do host. `npm run check:public-surface` bloqueia.
7. Nada de host, IP ou usuário real neste repositório.
8. UI, código e commits em inglês.
9. Ao fim da sessão: marcar checkboxes concluídos, atualizar a linha **NEXT** e os bloqueios.

**Pronto (Definition of Done) de qualquer fase ou fatia:**

- [ ] critério de aceite da fase demonstrado na UI rodando, não só em teste;
- [ ] lint, typecheck, unitários, contrato, integração e UI verdes;
- [ ] estados loading, vazio e erro cobertos;
- [ ] utilizável só com teclado; axe sem violação;
- [ ] pipeline verde até produção;
- [ ] README/arquitetura corrigidos se deixaram de ser verdade.

---

## 2. Estado atual

Existe e funciona:

- Connector Taiga com 243 tools + `nomos_info`, por stdio e Streamable HTTP (`packages/server/src/`);
- UI completa em `packages/ui`, com dados demo;
- `packages/server/src/db/project-lock.ts`: advisory lock extraído do legado, ainda sem uso e sem teste;
- CI: validate → tag → release (com GitHub e prova da imagem); → staging → gate → E2E → produção;
- logo em `docs/assets/logo.svg`.

Não existe: Engine. Com banco, todas as telas usam a API real.

Decisões encerradas (não reabrir): sem GitGate nem merge authorization (Git é capability); sem continuations; sem engineering review legado; legado Taiga MCP removido, sem cutover a fazer; sem SQLite.

---

## 3. Arquitetura da entrega

```mermaid
flowchart LR
  B[Browser] -->|"/ e /api/v1"| S
  A[Agentes MCP] --> T[nomos-tunnel] -->|"somente /mcp"| S
  subgraph Stack["stack nomos"]
    S["nomos-server :8800<br/>UI + API + MCP + Engine"] --> P[(nomos-postgres)]
    T
  end
  S --> X[Connector Taiga]
```

### 3.1 Layout

```text
packages/
  shared/   contratos: schemas zod da API e do documento de workflow + validação pura do grafo
  server/   HTTP, MCP, casos de uso, Engine, PostgreSQL, Connectors
  ui/       aplicação web
  git/      nasce na S11
  client/   nasce na S11
tests/      CI, release, deploy, staging-e2e
deploy/prod/
```

`git` e `client` são aprovados, mas só viram pasta quando houver código.

Dependências permitidas, verificadas por teste (varre os imports e falha em violação ou ciclo):

```text
ui → shared        server → shared        shared → (só zod)
dentro do server:  http, mcp → casos de uso → engine;  connectors e db atrás de interfaces
```

`ui` nunca importa `server`. `engine` nunca importa `pg`, HTTP, MCP ou Taiga.

### 3.2 Escolhas técnicas

| Assunto | Escolha | Motivo |
|---|---|---|
| UI | React 19 + TypeScript + Vite | editor com muito estado; ecossistema do canvas |
| Canvas | `@xyflow/react` (React Flow, MIT) | nós, arestas, zoom, seleção e teclado prontos |
| Estado do servidor | `@tanstack/react-query` | cache, loading e erro sem código próprio |
| Estado do editor | `useReducer` + histórico | função pura, testável, desfazer/refazer |
| Estilo | CSS puro com variáveis | mesmo modelo do Reach; sem framework |
| Rotas | hash (`#/workflow`) | igual ao Reach; sem dependência |
| Unitário/integração | `node:test` (já usado) | nenhuma ferramenta nova |
| UI, visual, acessibilidade, E2E | `@playwright/test` + `@axe-core/playwright` | uma ferramenta só; sem Vitest/jsdom |
| HTTP | `node:http` atual + tabela de rotas | sem framework até doer |
| Migrations | `node-pg-migrate` com arquivos SQL | não escrever runner próprio |
| Auto-layout | adiar | posição é salva; só adicionar se arrumar à mão incomodar |

Fixar versões exatas no lockfile na hora de instalar. Conferir a compatibilidade atual entre Vite, o plugin React e React Flow antes.

A biblioteca visual não vaza: `packages/ui/src/workflow/canvas/` é o único lugar que importa `@xyflow/react`. O banco guarda o documento NOMOS, não o formato da biblioteca.

### 3.3 Porta única da UI (o que permite mockar e depois trocar)

```text
componentes → hooks → NomosApi (interface) ┬─ MockApi   (memória, fixtures)
                                           └─ HttpApi   (/api/v1)
```

- `NomosApi` agrupa métodos por recurso: `projects`, `workflows`, `actors`, `activations`, `audit`, `system`.
- Tipos vêm dos schemas zod de `packages/shared`. O server valida com os **mesmos** schemas.
- `createApi()` escolhe mock ou HTTP **por recurso**. Cada fatia troca o seu. Nenhum componente sabe qual está em uso.
- Recurso ainda mockado mostra o selo **Demo data** na tela. Produção nunca finge que dado demo é real.
- A mesma suíte de contrato roda contra `MockApi` e contra `HttpApi` + server + PostgreSQL. É isso que impede o mock de mentir.
- O `MockApi` aceita cenário (`normal`, `empty`, `slow`, `error`, `conflict`) para testar cada estado.
- Quando o último recurso virar real, o mock sai do bundle de produção e fica só nos testes.

### 3.4 Rotas do server (porta 8800)

| Rota | Quem acessa | Proteção |
|---|---|---|
| `/livez` | healthcheck | nenhuma; só "processo vivo" |
| `/readyz` | gate, deploy | nenhuma; inclui banco; devolve build e commit, sem segredo |
| `/`, `/assets/*`, `/api/v1/*` | navegador | allowlist de origem de rede `NOMOS_ADMIN_ALLOW_FROM` |
| `/mcp` | agentes | bearer obrigatório |

- Sem login no MVP, como o Reach: a proteção é a allowlist. Vazia = ninguém entra. O túnel não está na allowlist, então só alcança `/mcp`.
- Usar o endereço do socket; ignorar `X-Forwarded-For`.
- Escrita em `/api` exige `Content-Type: application/json` e `Origin` igual ao host; `Host` é validado. Sem isso, um site qualquer aberto no navegador autorizado poderia disparar ações.
- CSP `default-src 'self'`, sem script inline; `frame-ancestors 'none'`; `nosniff`.
- **Corrigir em F1:** hoje, sem `NOMOS_MCP_TOKEN`, o `/mcp` aceita qualquer um (`packages/server/src/http.ts`, `authorized`). Em bind não-loopback sem token, o `/mcp` não deve subir. Teste de regressão obrigatório.

### 3.5 Contrato da API

- Erro: `application/problem+json` com `type`, `title`, `status`, `code` estável, `detail` (o que houve e como resolver) e `request_id`.
- Edição concorrente: leitura devolve `revision` (ETag); escrita manda `If-Match`; divergiu → `412` com a revisão atual. Faltou → `428`.
- Ação com efeito externo leva `Idempotency-Key`; repetir devolve o mesmo resultado.
- Listas que crescem (auditoria, execuções): cursor opaco + `limit`. Nunca offset.
- Evolução só aditiva dentro de `/api/v1`.
- API e MCP são duas entradas para o **mesmo caso de uso**. Regra nenhuma mora no handler.

---

## 4. Produto: a UI

### 4.1 Identidade

Parente do RAG e do Reach: fundo escuro com relevo luminoso, painéis de vidro, menu lateral fixo, cabeçalho com ícone, título e subtítulo, versão no rodapé do menu.

| Token | Valor inicial | Uso |
|---|---|---|
| `--c-bg` | `#070A14` | fundo |
| `--c-surface` | `rgba(15,18,32,.72)` | painel (vidro, blur 8px) |
| `--c-elevated` | `#161B2E` | popover, nó do grafo |
| `--c-border` | `rgba(139,148,199,.18)` | bordas |
| `--c-text` / `--c-muted` | `#F3F5FB` / `#A3ABC7` | texto |
| `--c-accent` | `#8B7DFF` | interativo, seleção |
| `--c-accent-strong` | `#6C5CE7` | botão primário, texto branco |
| `--c-accent-2` | `#00B8D9` | foco, conexão, gradiente da marca |
| `--c-ok` / `--c-warn` / `--c-bad` | `#2DDF8A` / `#F2B829` / `#FF667A` | estados |
| `--c-guard` / `--c-effect` | `#F2B829` / `#00B8D9` | pills |

- Arquivos únicos: `theme.ts`/`theme.css` (cores) e `design.css` (espaço, raio, tipografia). Nenhuma cor literal fora do tema; um teste varre o CSS.
- Contraste mínimo 4,5:1 para texto e 3:1 para contorno de controles; conferir os valores acima antes de congelar.
- Cor nunca é a única pista: Guard e Effect também diferem por ícone e rótulo.
- Fundo: SVG próprio, duas ondas pontilhadas no gradiente da logo, embaixo da tela. **Não** copiar o PNG do RAG (pesado e de outro produto). Parado com `prefers-reduced-motion`.
- Só tema escuro no MVP. Os tokens já permitem um claro depois.
- Três pesos de botão: primário (um por tela), secundário, terciário. Ação destrutiva é discreta até a confirmação.
- Sem CDN: fontes do sistema, tudo servido localmente.

### 4.2 Menu

Uma lista única (`nav.ts`) gera o menu e as rotas. O projeto atual é escolhido no cabeçalho.

| Item | Para quê |
|---|---|
| Overview | saúde, projeto, versão ativa, últimas decisões, pendências |
| Projects | criar, conectar, importar estados |
| Workflow | editor: paleta, canvas, inspetor, simulação |
| Actors | pessoas, agentes e permissões do projeto |
| Versions | draft, ativa, históricas; comparar e restaurar |
| Audit | decisões, evidência e efeitos incertos |
| Config | endereço e conta do Connector (testar e salvar), capabilities, saúde, banco e build |

Sem item próprio por enquanto: catálogo de pills (é a paleta, com detalhe ao selecionar) e Connectors (só existe o Taiga; fica em Config, e o próximo entra ali).

### 4.3 Editor de workflow

```text
┌──────────┬───────────────────────────────────────────┬──────────────┐
│  menu    │ Draft v4 · saved      Undo Redo Simulate [Activate]      │
│          ├─────────┬─────────────────────────────────┬──────────────┤
│          │ paleta  │             canvas              │  inspetor    │
│          │ States  │                                 │  da seleção  │
│          │ Guards  │                                 │              │
│          │ Effects │                                 │              │
│          ├─────────┴─────────────────────────────────┴──────────────┤
│          │ Problems (2) | Simulation                                │
└──────────┴──────────────────────────────────────────────────────────┘
```

Comportamentos fechados:

- State tem identidade interna estável. Renomear não quebra nada. A UI normal não mostra ID nem binding técnico.
- Todos os States do projeto aparecem no canvas. Arrastar só reposiciona.
- Transition é direcional; ida e volta são duas. Duplicada é impedida.
- Clicar numa Transition abre seus Guards e Effects. Dá para arrastar a pill até a aresta **ou** usar "Add guard/effect" no inspetor.
- Tudo que se faz arrastando também se faz por botão e teclado (criar State, conectar A→B, mover com setas).
- Pills iniciais: só `Owner Required` (Guard) e `Assign Actor` (Effect). Sair do protótipo: `CI Pass`, `Artifact`, `Notify`, `Add Comment`. Nova pill só com caso real.
- Pill incompatível com o Connector aparece desabilitada com o motivo.
- Excluir State lista antes o que cai junto. Depois dá para desfazer.
- Desfazer/refazer em vários níveis, um passo por ação do usuário (um arrasto = um passo).
- Autosave do draft com estado visível: `Saving`, `Saved`, `Offline`, `Conflict`. No conflito, o trabalho local nunca é descartado: oferecer recarregar ou salvar como novo draft.
- Problems mostra validação ao vivo e leva ao item. Erro impede ativar; aviso não.
- Simulate não escreve nada: estado atual, transição e ator → passos e `ALLOW`/`DENY` com motivo.
- Activate mostra o plano de mudanças (diff e o que será escrito no Connector) antes de confirmar.

Validação do documento (função pura em `shared`, usada pela UI para avisar e pelo server para decidir):

| Erro (bloqueia) | Aviso |
|---|---|
| nenhum ou mais de um State inicial | State inalcançável a partir do inicial |
| Transition duplicada ou apontando para State inexistente | State não terminal sem saída |
| pill desconhecida, versão inválida ou parâmetro inválido | nenhum State terminal |
| capability exigida ausente no Connector | |
| State usado em regra sem mapping 1:1 | |

Ciclos são permitidos (retrabalho é normal).

### 4.4 Fixtures

`gpt-only`, `gpt-claude` e `empty`. GPT e Claude são **dados de exemplo**, nunca condição no código.

---

## 5. Testes

| Camada | Ferramenta | Cobre | Quando |
|---|---|---|---|
| Unitário | `node:test` | reducer, histórico, validação do grafo, engine, schemas | toda branch |
| Arquitetura | `node:test` | direção de imports, ciclos, cor literal fora do tema | toda branch |
| Contrato | `node:test` | mesma suíte em MockApi e HttpApi | toda branch |
| Integração | `node:test` + PostgreSQL real | migrations, repositórios, locks | desde a S1 |
| UI | Playwright, build de produção + mock | fluxos de cada tela, teclado, cenários de erro | toda branch |
| Acessibilidade | axe via Playwright | cada tela e cada diálogo | toda branch |
| Visual | `toHaveScreenshot` | conjunto pequeno de telas | toda branch |
| E2E staging | Playwright contra a release final | poucas jornadas essenciais | `main` |

- Muitos unitários, menos UI, pouquíssimos E2E. E2E cobre **jornada**, não história.
- E2E de staging começa com **um** teste: a UI abre, o menu navega, a versão exibida é a do pipeline. Cresce só com regressão real ou jornada nova essencial.
- Seletores por papel/rótulo (`getByRole`), nunca por classe CSS. Sem `waitForTimeout`. Cada teste monta o próprio dado.
- Teste instável é bug: corrigir ou apagar no mesmo dia. `retries: 0` em branch; no staging `1`, e o relatório acusa o que só passou na segunda.
- Visual: Chromium, 1440×900 e 1024×768, animação desligada, relógio fixo, a mesma imagem Docker do Playwright no DEV e na CI. Snapshot só muda em commit que explique a mudança visual.
- axe não prova acessibilidade sozinho: há teste de teclado e revisão manual por tela.
- Banco: cada arquivo de teste cria seu schema/banco e o descarta. Migrations testadas do zero **e** a partir da versão anterior com dados.

---

## 6. CI/CD e deploy

Padrão do Reach: stages na ordem de entrega; a release é construída uma vez e a **mesma** release passa por staging e produção.

```mermaid
flowchart LR
  V[validate<br/>paralelo] --> T[tag] --> R[release<br/>artefato único<br/>Publish GitHub] --> DS[deploy_staging] --> G[verify_staging<br/>gate] --> E[e2e_staging] --> DP[deploy_production]
  DP -.-> RB[rollback manual]
```

Branch comum roda só `validate`. `main` roda tudo. Falhou em staging, produção não muda. Produção é automática depois do E2E (igual ao Reach); só o rollback é manual.

### 6.1 Validate em paralelo

Jobs: `Public Release Check`, `Lint`, `Type Check`, `Package Check`, `Release Check`, `Tests: Core` (shared + lógica da UI), `Tests: Server` (com service PostgreSQL desde a S1; inclui contrato), `Tests: Repository`, `Tests: UI` com `parallel: 4` (`--shard=$CI_NODE_INDEX/$CI_NODE_TOTAL`).

Aumentar shards só se a UI for o gargalo medido. Relatório e trace do Playwright como artifact em falha.

### 6.2 Uma release, dois ambientes

`Build Release` compila uma vez e gera release + manifest (build, commit, checksums). Cada host confere a release e monta a imagem só **embrulhando** esse artefato: nada é compilado nem instalado no host. É o mecanismo do Reach (`build-image.ts`), reaproveitado. Imagem base fixada por digest, para staging e produção saírem iguais. Sem registry.

### 6.3 Stack

Projeto Compose `nomos`; `container_name` fixo em **todos** os serviços, sem sufixo automático.

| Container | Papel | Porta no host |
|---|---|---|
| `nomos-server` | UI, API, MCP, Engine | `8800` |
| `nomos-postgres` | banco | nenhuma |
| `nomos-tunnel` | MCP para agentes externos; só produção | nenhuma |

- `nomos-server`: usuário não-root, filesystem read-only, `cap_drop: ALL`, `no-new-privileges`; escrita só em `/tmp`. Não monta o diretório privado: todo estado está no PostgreSQL e os segredos chegam por variável de ambiente.
- `nomos-postgres`: imagem oficial com major fixada por digest; senha vinda do `.env`; dados em bind mount. Conferir o caminho de dados da major escolhida (mudou na 18).
- Healthcheck do container usa `/livez`. Banco fora do ar deixa `/readyz` vermelho sem reiniciar o server em loop.
- Rotação de log (`max-size`, `max-file`).
- Remover o `docker-compose.yml` e `deploy/dev/taiga-mcp.service` antigos: um só jeito de subir.

### 6.4 Persistência no host

```text
<raiz>/nomos-<env>/
  nomos-private/      tudo que precisa sobreviver; nunca no Git público, nunca montado no server
    .env              segredos do ambiente, modo 600
    postgres/         dados do banco (dono: usuário do postgres)
    backups/
    credentials/, config/   só produção: Publish GitHub
  state/              current, previous, lock do deploy
    status/           montado read-only no server
  bin/tunnel-client   só produção
  tunnel/             yaml + chave, modo 600; só produção
```

Apagar e recriar containers não perde nada. Senhas de staging e produção são diferentes.

### 6.5 Transação de deploy

`deploy/prod/deploy.ts`, adaptado do Reach (lock, estado atual/anterior, ordem do pipeline, evidência):

1. lock; recusar pipeline mais antigo que o atual;
2. conferir private, `.env` e espaço em disco; faltou algo → parar antes de mexer;
3. conferir a release e montar a imagem;
4. `pg_dump` em `backups/`, validado com `pg_restore --list`; manter os últimos 7;
5. subir o candidato; o server aplica migrations sob advisory lock **antes** de abrir a porta;
6. esperar `/readyz` com build e commit exatos; em produção, túnel pronto;
7. ok → candidato vira `current`, o antigo vira `previous`;
8. falhou → volta a imagem anterior automaticamente; pipeline vermelho.

**Migrations são sempre de expansão** (nova tabela, coluna nula, índice): a versão anterior precisa rodar no schema novo, senão o rollback não existe. Remover coluna só em release posterior, quando ninguém mais usa. Rollback troca a **imagem**, nunca desfaz schema nem restaura dump sozinho. Restaurar dump é decisão humana, porque perde dado.

Testar restore de um dump de verdade na S1. Backup nunca restaurado não conta.

### 6.6 Variáveis do GitLab

Escopo por ambiente (`staging`, `production`); protegidas; mascaradas quando segredo.

| Variável | Tipo |
|---|---|
| `NOMOS_DEPLOY_HOST`, `NOMOS_DEPLOY_USER`, `NOMOS_DEPLOY_ROOT` | texto |
| `NOMOS_DEPLOY_SSH_KEY_B64` | mascarada |
| `NOMOS_DEPLOY_KNOWN_HOSTS` | arquivo |
| `NOMOS_PRIVATE_PATH`, `NOMOS_BIND` | texto |
| `NOMOS_ADMIN_ALLOW_FROM` | texto; em staging inclui os runners |
| `NOMOS_ALLOWED_HOSTS` | texto; nome usado no navegador, atrás do proxy |
| `NOMOS_TUNNEL` | `on`/`off`; desligado por padrão |

Chave SSH própria do NOMOS, uma por ambiente. `resource_group`: `nomos-staging` e `nomos-production`.

O login do Connector é digitado em Config, testado e só então gravado no PostgreSQL (`connector_settings`, uma linha por Connector); a senha nunca volta em resposta. Não existe login de Connector em `.env`; o MCP por stdio lê o mesmo banco. O container usa os certificados do host, então um Taiga atrás de proxy com CA interna funciona se o host confiar nela.

Cada container recebe só as variáveis que usa. No `.env` do host: `POSTGRES_PASSWORD`, `DATABASE_URL`, `NOMOS_MCP_TOKEN`. Staging nunca usa um Taiga real: o job `Staging E2E` instala um Taiga descartável ao lado do server, testa o fluxo e o remove, mesmo em falha.

---

## 7. Fases do MVP

### F0 — Pré-voo e workspace

Pré-voo (cada item falho vira bloqueio registrado aqui, não gambiarra):

- [x] `Publish GitHub` verde (provado no retry do pipeline 1079). O `Deploy Image Contract` falhava porque o `.dockerignore` excluía `src/`; corrigido na F0;
- [ ] confirmar quantos runners executam de fato em paralelo e com que tags (só foi visto um registro com `concurrent=1`);
- [ ] runner alcança staging por SSH e pela porta 8800; 8800 livre nos dois hosts;
- [ ] acesso à API do GitLab para criar as variáveis de §6.6, com token restrito aos projetos NOMOS.

Workspace:

- [x] npm workspaces com `packages/shared` e `packages/server`; mover `src/nomos/` e testes com `git mv`, sem mudar comportamento;
- [x] teste de direção de imports;
- [x] dividir o job `Tests`;
- [x] atualizar Dockerfile, `check:package`, `scripts/release.ts`; `NOMOS_HTTP_PORT` padrão 8800.

**Aceite:** mesmos testes verdes, mesmas 244 tools listadas por stdio e HTTP, antes e depois.

### F1 — Casca da UI

- [x] `packages/ui` com Vite, React, `nav.ts`, tema, fundo, logo, favicon;
- [x] componentes base: `Button`, `Panel`, `Field`, `Badge`, `Dialog`, `Toast`, `EmptyState`, `ErrorState`, `Skeleton`;
- [x] `NomosApi`, `MockApi`, `createApi`, schemas iniciais em `shared`;
- [x] Overview e System mockados; demais itens com `EmptyState` honesto;
- [x] server entrega a UI, `/livez`, `/readyz`, allowlist e cabeçalhos (§3.4);
- [x] correção do `/mcp` sem token, com regressão;
- [x] Playwright: navegação, teclado, axe, visual; `Tests: UI` na CI.

**Aceite:** um comando sobe o server em :8800 e a UI abre com o menu completo; peer fora da allowlist recebe 403; `/mcp` sem token não responde em bind externo.

### F2 — Staging e produção

- [x] `deploy/prod/`: `compose.yaml`, `compose.tunnel.yaml`, `deploy.ts`, `build-image.ts` (`entrypoint.ts` e `healthcheck.ts` não foram necessários);
- [x] adaptar `remote-deploy.ts`, `staging-gate.ts`, `staging-e2e` e seus testes;
- [x] PostgreSQL na stack; primeira migration mínima; `/readyz` confere o banco;
- [x] diretórios e `.env` nos hosts; variáveis no GitLab;
- [x] pipeline completo de §6;
- [ ] primeiro deploy de produção com túnel desligado; ligar quando a chave for fornecida;
- [ ] ensaiar em staging: deploy com server quebrado volta sozinho; rollback manual funciona; recriar containers preserva o banco (os três passaram em Docker local com `npm run test:rehearsal`; falta staging).

**Aceite:** push na `main` chega a produção sem intervenção; a UI mostra a versão da tag; `docker ps` mostra só os nomes de §6.3; três ensaios registrados.

**Pedir ao André neste ponto:** chave do túnel.

### F3 — Editor mockado

- [x] documento de workflow e validação em `shared`;
- [x] reducer + desfazer/refazer, com testes de propriedade simples (desfazer tudo volta ao início; refazer tudo volta ao fim);
- [x] canvas, paleta, inspetor, Problems;
- [x] Simulate, excluir com prévia;
- [x] autosave e conflito via cenário do mock;
- [x] jornada completa só com teclado.

**Aceite:** partindo do projeto vazio, desenhar To Do → In Progress → Done com volta, colocar `Owner Required`, simular um `ALLOW` e um `DENY` e desfazer tudo — com mouse e, em outro teste, só com teclado.

### F4 — Demais telas e aprovação

- [x] Projects: criar projeto, escolher um Connector, importar States ou começar do zero;
- [x] Actors: pessoas e agentes, permissões, ator padrão por tipo de item;
- [x] configurações do fluxo: `active_states`, `max_active_tasks`, seleção FIRST/LAST;
- [x] Versions: draft/ativa/históricas, comparar, restaurar como novo draft;
- [x] Activate com plano de mudanças;
- [x] Audit: filtros, detalhe, resolução de efeito incerto;
- [x] aviso de Drift (mutação governada bloqueada; leitura liberada);
- [x] apagar `prototype/`, `scripts/prototype-server.mjs` e `test/prototype-contract.test.ts`;
- [x] README: trocar o ASCII do "Visual workflow editor" por telas reais geradas pelo Playwright (editor e simulação), com dados demo.

**Aceite (gate do produto):** André configura um projeto inteiro em produção, com dados demo, e aprova. Ajuste de comportamento sai barato aqui e caro depois: **não começar S1 sem essa aprovação.**

---

## 8. Fatias reais (API + MCP)

Cada fatia: migration → caso de uso → API → tools MCP → trocar o mock do recurso → contrato nos dois adapters → deploy.

| # | Fatia | Tabelas novas | MCP | Aceite | Modelo |
|---|---|---|---|---|---|
| S1 | Projeto, Connector e import de States (só lê o Taiga) | `projects`, `connector_bindings`, `states` | `nomos_list_projects`, `nomos_get_project` | projeto real importado aparece na UI; restore de backup provado | Sonnet medium |
| S2 | Draft e versões | `workflow_versions` (documento + hash + revision) | `nomos_get_workflow`, `nomos_save_draft` | dois navegadores editando: o segundo recebe conflito, ninguém perde trabalho | Sonnet medium |
| S3 | Simulação real | — | `nomos_simulate_transition` | mesmo resultado na UI e no MCP | Sonnet medium |
| S4 | Ativação, sem escrever no Connector | `workflow_activations`, `audit_events` | `nomos_activate_workflow` | versão ativa é imutável; tool direta do Taiga que muda propriedade governada é negada | Sonnet medium |
| S5 | Actors e permissões | `actors`, `actor_bindings` | `nomos_list_actors` | agente sem permissão é negado com motivo | Sonnet low |
| S6 | **Execução governada** | `transition_executions`, `execution_journal` | `nomos_get_transitions`, `nomos_execute_transition`, `nomos_resolve_uncertain` | matar o processo no meio não duplica efeito; timeout vira `UNCERTAIN` | **Opus medium** |
| S7 | SelectionPolicy e limites | configuração na versão | `nomos_next_work_item` | dois agentes simultâneos, limite 1: só um entra | Sonnet medium |
| S8 | Aplicar workflow ao Connector + Drift | — | incluído na ativação | cria/renomeia status no Taiga com prévia e journal | Sonnet medium |
| S9 | Templates e padrões de criação | `templates` | `nomos_apply_template` | prévia do que cria/remove; escolha global de rótulos; mudar template não muda projeto existente | Sonnet low |
| S10 | Tirar o mock de produção + dogfood | — | — | NOMOS governa o próprio projeto; nenhum selo Demo | Sonnet low |
| S11 | Git capability e runner local | conforme contrato | operações tipadas | branch/commit/merge por transição, sem shell livre | Opus low p/ contrato; Sonnet medium |

Depois, opcional e desligado por padrão: Guard "Sprint só fecha se a história de revisão final estiver Done".

### Regras que valem em todas

- Documento do workflow em `jsonb` validado por zod, com `revision` e hash. Versão ativada nunca é alterada; editar cria draft. Execução grava a ativação usada. Tabelas normalizadas só quando uma consulta real pedir.
- Execução em andamento termina na versão em que começou; a próxima usa a ativa. NOMOS não migra nada no meio.
- Conferir limite e escrever fora do lock é corrida garantida. Sequência única, com `withProjectLock`: lock por projeto → releitura do Connector → revalidar seleção e Guards → journal `PENDING` → escrita externa → evidência → resultado → unlock.
- Timeout não é falha: é **não sei**. Vira `UNCERTAIN` e nunca repete sozinho.
- O lock serializa execuções do NOMOS; não protege contra quem edita direto no Taiga (risco aceito na arquitetura).
- Sem espelho autoritativo de work items no PostgreSQL.
- `audit_events` só recebe insert: quem, quando, o quê, versão, decisão, `request_id`.
- Log JSON em uma linha com `request_id`; nunca corpo com segredo.

### Tools MCP

- Poucas e por intenção, não uma por endpoint. Nome e descrição dizem quando usar.
- Entrada com schema fechado; aceita nome quando não houver ambiguidade.
- `DENY` é resposta normal com motivo e próximo passo. `BUSY` é repetível. `UNCERTAIN` diz que não se deve repetir.
- O agente recebe os inputs exigidos **antes** de executar e faz uma chamada só.
- Tools de leitura, execução e administração têm permissões separadas; token de agente não ativa workflow por padrão.

### Testes extras da S6/S7

Queda antes e depois do `PENDING`; timeout com e sem efeito aplicado; duas execuções simultâneas; perda da conexão que segura o lock; repetição com a mesma `Idempotency-Key`; contagem já acima do limite por mudança externa (não piora, não trava). `project-lock.ts` ganha teste próprio aqui.

### Decisões tomadas na execução do MVP (André confirma na aprovação da UI)

- State novo nasce como "criar na ativação": ausência de status no Connector não é erro; apontar para status inexistente ou repetido é.
- "Salvar como novo draft" cria outra versão; o draft da outra pessoa continua na lista. O draft atual é sempre a versão mais nova.
- `Owner Required` exige que o item **tenha** dono, não que o dono seja quem pede.
- Remover ator usado em Transition vira erro no editor e impede ativar.
- `simulate` e o diff de versões moram em `shared`, para UI e server darem a mesma resposta.
- Dados demo vivem na memória do navegador: recarregar a página volta ao exemplo original.
- O teste "a conflict keeps the work" falhou uma vez localmente e passou nas 72 repetições seguintes; causa não encontrada. Se voltar na CI, guardar o trace.
- `NOMOS_ALLOWED_HOSTS` foi criado: atrás de proxy com nome, o nome precisa estar na lista. Com o proxy na allowlist de rede, quem acessa o proxy acessa a UI.

---

## 9. Riscos

| Risco | Resposta |
|---|---|
| Mock diverge do real | mesma suíte de contrato nos dois |
| UI demo confundida com real em produção | selo Demo data por recurso |
| Runners reais em número menor | shards configuráveis; medir em F0 |
| Screenshot instável | imagem Docker única, poucas telas |
| React Flow limitar o domínio | isolado em `canvas/` |
| Migration quebrar rollback | só expansão; teste da imagem anterior no schema novo |
| Segredo no GitHub | scan na CI, `.env` só no host, hosts só no repo privado |
| UI sem login | allowlist de rede; login vira fatia quando houver acesso de fora da rede |

## 10. Fora do v1

Segundo Connector, LangGraph, linguagem de políticas, pills executáveis pelo usuário, mapping 1:N, Redis/Kafka, microserviços, lock distribuído, saga/compensação genérica, scheduler, multiusuário em tempo real, tema claro, login, Kubernetes.

**Adiado até doer** (não construir "já que estamos aqui"): Focus Path, auto-layout, registry de imagens, relatório de evidência de entrega, papéis separados no banco, tela de Connectors, reforço do lock além do que a S6 testa.

## 11. O que depende do André

| Quando | O quê |
|---|---|
| F0 | acesso ao GitLab (token restrito) e ok para push |
| F2 | chave do túnel |
| F4 | aprovar a UI |
| S1 | Taiga descartável em staging: resolvido, o próprio job `Staging E2E` instala e remove |

---

## 12. Base consultada

69 consultas à biblioteca de livros (dez/2026). O que sustentou cada decisão:

| Decisão | Fonte |
|---|---|
| Entregas pequenas e frequentes, deploy cedo | *Automating DevOps with GitLab CI/CD Pipelines*; *Software Architecture* (Deployability) |
| Canvas + paleta + painel de propriedades | *Designing Interfaces* (Canvas Plus Palette) |
| Tokens, três pesos de botão, contraste em tema escuro, mensagem de erro com solução | *Practical UI*; *Design Systems* |
| Feedback acima de 400 ms | *Laws of UX* (Doherty) |
| Desfazer por comandos | *Padrões de Projeto* (editor de documentos); *Head First Design Patterns* |
| `revision` + conflito | *Patterns of Enterprise Application Architecture* (Optimistic Offline Lock) |
| Dependências para dentro; teste que barra ciclos | *Clean Architecture*; *Software Architecture* (fitness functions) |
| Contrato executável entre consumidor e provedor | *Building Microservices* (Consumer-Driven Contracts) |
| Poucos E2E, por jornada | *Building Microservices* (Test Journeys, Not Stories) |
| Um artefato, configuração separada; smoke após deploy | *Building Microservices* |
| Versões convivendo com execuções em andamento | *Practical Process Automation* (Versioning) |
| Timeout = resultado desconhecido; corrida entre checar e escrever | *Designing Data-Intensive Applications* (Unreliable Networks, Write Skew) |
| `Idempotency-Key` | *Multi-Agent AI Engineering*; *Practical Process Automation* |
| Migration de expansão, limpeza depois, testar com dado real | *Release It!* (Phases of Deployment) |
| Vivo ≠ pronto; id de correlação | *Designing Distributed Systems* |
| Proteção contra requisição forjada e XSS | *Release It!* (OWASP) |
| Erro estruturado, cursor, evolução compatível | *Patterns for API Design* |
| Advisory lock | *Learning PostgreSQL* |

Sem apoio útil na biblioteca, portanto decisão de engenharia a validar na prática: React/React Flow/Vite, teste visual por screenshot, sharding do Playwright, desenho de tools MCP e os valores de cor.
