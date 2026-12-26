# NOMOS — Architecture

**NOMOS — Normative Orchestration & Methodology Organization System**  
**Status:** APPROVED  
**Princípio:** arquitetura convergida após adversarial design review; mudanças materiais exigem evidência concreta e novo ADR/review.


### Como ler este documento

Este arquivo é a **fonte canônica das decisões arquiteturais duráveis**, não um inventário de features já entregues.

- **Código + testes + runtime** são a verdade do que está implementado hoje.
- **Taiga/NOMOS** é a verdade do trabalho vivo e do estado operacional.
- Contrato alvo ainda incompleto é direção normativa, não alegação de feature entregue.
- Divergência entre implementação e arquitetura deve virar decisão/card; sprint, branch, commit, pipeline e Task não pertencem aqui.

---

## 0. Resumo executivo

NOMOS é um sistema de **governança determinística de workflows**, projetado para permitir que humanos e agentes de IA trabalhem sobre metodologias e ferramentas de gestão de trabalho sem que as regras do processo fiquem hardcoded no código de cada integração.

A ideia central é simples:

> **Estados são nós. Transições permitidas são arestas. Tudo que não possui aresta é negado por padrão. Cada aresta recebe peças LEGO oficiais: Guards e Effects. Connectors traduzem capacidades do NOMOS para ferramentas externas.**

O primeiro Connector é **Taiga**, já integrado ao composition root do produto. Taiga é backend operacional suportado; NOMOS é o produto e a camada de governança.

O NOMOS possui três superfícies arquiteturais principais:

1. **Workflow Engine** — autoridade das regras determinísticas.
2. **Connectors** — integração com sistemas externos como Taiga, futuramente Trello, GitHub etc.
3. **UI** — configuração visual do grafo, catálogo de pills, connectors e observabilidade.

O MCP continua relevante: agentes devem poder usar diretamente as capacidades dos Connectors, além de operar workflows governados pelo Engine.

Não existe pill customizada com código arbitrário. Nova capacidade exige implementação oficial, contrato tipado e testes. Configuração compõe capacidades; configuração não inventa comportamento.

---

## 1. Identidade do produto

### 1.1 Nome

**NOMOS — Normative Orchestration & Methodology Organization System**

"NOMOS" é o nome do produto e do domínio arquitetural. Nomes antigos como "Taiga MCP" e "Policy Engine" permanecem apenas no histórico Git.

### 1.2 Proposta de símbolo

O símbolo deve representar simultaneamente:

- a letra **N**;
- um **grafo dirigido**;
- fluxo governado entre estados;
- simplicidade visual suficiente para favicon e terminal.

Conceito:

```text
●       ●
│     ↗ │
▼   ↗   ▼
●       ●
```

Os quatro círculos são **states**; as três conexões formam um **N** e representam transitions dirigidas.

Versão vetorial conceitual:

```svg
<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">
  <g fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round">
    <path d="M25 25V95"/>
    <path d="M25 95L95 25"/>
    <path d="M95 25V95"/>
  </g>
  <g fill="currentColor">
    <circle cx="25" cy="25" r="10"/>
    <circle cx="25" cy="95" r="10"/>
    <circle cx="95" cy="25" r="10"/>
    <circle cx="95" cy="95" r="10"/>
  </g>
</svg>
```

A identidade visual final deve nascer no protótipo e não bloquear a arquitetura.

---

## 2. Problema que o NOMOS resolve

Ferramentas como Taiga, Trello e GitHub armazenam trabalho e oferecem operações. Elas não resolvem por si só o problema de **governar como humanos e agentes devem executar uma metodologia específica**.

Sem uma camada própria, regras acabam espalhadas em código:

- quem pode mover um item;
- quais estados podem se conectar;
- quais condições precisam ser verdadeiras;
- quem assume o trabalho após a mudança;
- quem deve ser avisado;
- quando criar continuação, obrigação de merge ou evidência;
- como recuperar uma operação interrompida;
- diferenças entre projetos GPT-only, GPT+Claude ou futuros agentes.

O NOMOS transforma essas regras em **workflow declarativo**, mantendo invariantes de segurança no código.

---

## 3. Princípios arquiteturais

### P1 — Deny by default

Uma transição só existe se houver uma aresta explicitamente configurada.

Não armazenar uma matriz NxN de permissões negadas.

```text
To Do ─────▶ In Progress ─────▶ Validation ─────▶ Done

To Do ─X──▶ Done
```

A ausência da aresta **é a negação**.

### P2 — Workflow é grafo, não matriz

O modelo conceitual é um grafo dirigido:

- **State** = node;
- **Transition** = edge;
- **Guard** = condição da edge;
- **Effect** = comportamento disparado pela edge.

A UI pode apresentar o grafo visualmente. O armazenamento inicial permanece PostgreSQL relacional.

### P3 — LEGO, não código configurável

Toda pill é uma capacidade oficial.

Exemplos:

- `RequireOwner`
- `RequireArtifact`
- `RequireMergeContext`
- `AssignRole`
- `NotifyActor`
- `CreateContinuation`
- `CreateMergeObligation`
- `NotifyConnector`
- `AddComment`

Uma pill:

- possui ID estável;
- categoria;
- schema de parâmetros;
- contrato de entrada/saída;
- capabilities necessárias;
- implementação versionada;
- testes.

**Proibido:** `RunCustomCode`, JavaScript configurável, SQL configurável, shell configurável ou endpoint HTTP arbitrário como mecanismo de extensão da policy.

Se surgir a necessidade "VapaputaQuePariu", implementa-se a nova pill oficial, testa-se e adiciona-se ao catálogo. Depois ela pode ser usada em qualquer workflow compatível.

### P4 — Guards e Effects são conceitos separados

Cada transition possui duas áreas explícitas:

```text
IN PROGRESS → VALIDATION

GUARDS
  [Owner Assigned]
  [Artifact Present]
  [CI Passing]

EFFECTS
  [Assign Validator]
  [Notify Validator]
  [Create Continuation]
```

**Guards** decidem se a transition pode ocorrer.  
**Effects** executam comportamentos depois que a transition é autorizada.

Effects não podem transformar uma transition proibida em permitida.

### P5 — Connector traduz; Engine governa

O Engine nunca deve saber que Taiga usa `/tasks`, `/userstories` ou determinados IDs de status.

O Connector conhece a API externa.

```text
UI / MCP
   │
   ▼
NOMOS Engine
   │
   ▼
Connector Contract
   │
   ├── Taiga Connector
   ├── Trello Connector      (futuro)
   └── GitHub Connector      (futuro)
```

### P6 — Connector não existe somente para o Engine

O Connector também expõe capacidades diretamente aos agentes via MCP/API.

Exemplo:

> "GPT, crie o projeto NOMOS e escreva os Epics."

Isso não é uma transition do workflow. É uma operação direta do Taiga Connector.

Portanto há dois caminhos legítimos:

```text
Agente ──▶ MCP/API admission ──▶ NOMOS Engine ──▶ Connector
Agente ──▶ MCP/API admission ──────────────────▶ Connector
```

O primeiro é governado pelo workflow.  
O segundo é uma operação explícita do usuário/agente, mas **não pula o boundary de admissão do NOMOS**.

O boundary fica fora do Connector:

- o Connector **declara** capabilities e `mutates_properties`;
- o boundary MCP/API resolve a activation aplicável e compara `mutates_properties` com `governed_properties` antes de uma chamada direta;
- se houver interseção, a chamada direta é `DENY`;
- se não houver, o Connector recebe uma operação já admitida;
- no caminho governado, o Engine avalia workflow/Guards/revalidação e entrega ao Connector um contexto de execução autorizado.

O Connector não consulta a activation nem o banco do Core para decidir governança. Ele traduz e executa; o Core/admission boundary governa.

### P7 — Capability-driven UI

Cada Connector declara capabilities.

Exemplo conceitual:

```json
{
  "work_item.create": true,
  "work_item.assign": true,
  "workflow.status": true,
  "comment.create": true,
  "epic.native": true,
  "sprint.native": true
}
```

A UI mostra o catálogo inteiro de pills:

- suportada pelo Connector atual → ativa;
- não suportada → visível, porém desabilitada;
- nunca esconder silenciosamente uma capacidade global.

Isso deixa claro que a capacidade existe no NOMOS, mas o backend escolhido não consegue executá-la.

### P8 — Configuração por projeto

Workflow, states, transitions, owners e pills pertencem ao projeto ou a um template explicitamente aplicado.

Não haverá status globais hardcoded como `To Do`, `GPT Validation` ou `Done`.

Podem existir **templates padrão versionados**, mas cada projeto recebe uma cópia/configuração própria.

### P9 — Nada hardcoded operacional

Preservar ADR-0007 como princípio:

- nomes de agentes não determinam lógica;
- IDs externos nunca são constantes de código;
- statuses não determinam regras por string escondida;
- defaults são dados versionados/configuráveis;
- invariantes técnicas continuam no código e não viram flags desligáveis.

### P10 — KISS/YAGNI

Preparar a arquitetura para múltiplos Connectors sem implementar Connectors inexistentes.

Inicialmente:

- um Engine;
- uma UI;
- um PostgreSQL;
- um Taiga Connector;
- um catálogo pequeno de pills realmente necessárias.

Sem Redis, Kafka, segundo banco, microserviços ou motor externo até existir necessidade concreta.

A mesma regra vale para segurança e confiabilidade: implementar o **mínimo suficiente para o risco real**, não a solução máxima concebível.

Exemplos:

- autenticar e autorizar operações críticas: sim;
- secrets fora do repositório: sim;
- validar inputs e falhar fechado em configuração inválida: sim;
- criptografia ou infraestrutura adicional sem ameaça concreta: não;
- verificar um efeito externo por readback quando isso é barato e necessário para saber se ocorreu: sim;
- criar consenso distribuído, broker ou saga genérica para toda operação: não.

---


### P11 — Uma autoridade por conhecimento

Cada conceito canônico possui **um único owner de regra/verdade**. Duplicação de conhecimento, policy, mapping ou decisão é proibida; duplicação mecânica pequena pode ser aceitável quando evita abstração prematura.

Antes de criar nova função/abstração, procurar o que já existe. Refatorar somente quando a repetição carrega o mesmo conhecimento ou já causa manutenção divergente. KISS/YAGNI prevalecem sobre DRY cosmético.

## 3A. Visões arquiteturais — Mermaid

Os diagramas abaixo são visões normativas da arquitetura aprovada. O texto continua sendo a fonte de verdade quando uma ferramenta de renderização não suportar algum detalhe Mermaid.

### C1 — Contexto do sistema

```mermaid
flowchart LR
    H["👤 Humans / Product Owner"]
    A["🤖 AI Agents\nChatGPT / Claude / others"]
    UI["🟡 NOMOS Visual UI"]
    NOMOS["⚖️ NOMOS\nDeterministic Workflow Governance"]
    TAIGA["🟢 Taiga\nOperational state + ordering"]
    FUTURE["🔌 Future Connectors"]
    SCM["🌐 GitLab / GitHub\nCI/CD + distribution"]

    H -->|configure / approve / operate| UI
    A -->|MCP / API operations| NOMOS
    UI -->|workflow configuration| NOMOS
    NOMOS -->|Connector contract| TAIGA
    NOMOS -.->|future connector contract| FUTURE
    SCM -.->|build / release / deploy| NOMOS
```

### C2 — Container / responsibility view

```mermaid
flowchart TB
    subgraph NOMOS["NOMOS runtime"]
        MCP["MCP / API Surface"]
        ADM["Admission Boundary"]
        ENG["Workflow Engine"]
        SEL["SelectionPolicy"]
        J["Execution Journal / Audit"]
        UI["Visual Control Plane"]
        DB[("PostgreSQL")]
        CC["Connector Contract"]
    end

    subgraph TAIGA["Taiga Connector"]
        TC["Taiga Client + Tools"]
        UUID["UUIDv7 Identity + Canonical Refs"]
        MAP["State / Capability Mapping"]
    end

    EXT["Taiga API\nstate + order authority"]

    MCP --> ADM
    UI --> ADM
    ADM -->|governed transition| ENG
    ADM -->|admitted direct operation| CC
    ENG --> SEL
    ENG --> J
    ENG --> CC
    SEL --> CC
    ENG --> DB
    SEL --> DB
    J --> DB
    CC --> TC
    TC --> UUID
    TC --> MAP
    TC --> EXT
    UUID --> EXT
    MAP --> EXT
```

### C3 — Component / code direction

```mermaid
flowchart LR
    subgraph SURFACE["packages/server surface"]
        ENTRY["bootstrap / transport"]
        SERVER["composition root"]
        ADMISSION["admission"]
    end

    subgraph CORE["packages/server/src/engine"]
        ENGINE["engine"]
        SELECTION["selection"]
        WORKFLOW["workflow model"]
        JOURNAL["journal / audit"]
    end

    subgraph CONNECTORS["packages/server/src/connectors"]
        CONTRACT["connector contract"]
        TAIGA["taiga/*"]
    end

    ENTRY --> SERVER --> ADMISSION
    ADMISSION --> ENGINE
    ADMISSION --> CONTRACT
    ENGINE --> SELECTION
    ENGINE --> WORKFLOW
    ENGINE --> JOURNAL
    ENGINE --> CONTRACT
    CONTRACT --> TAIGA
```

### Casos de uso principais

```mermaid
flowchart LR
    HUMAN["👤 Human"]
    AGENT["🤖 Agent"]
    CONFIG["Configure / version workflow"]
    DIRECT["Direct connector operation"]
    TRANSITION["Request governed transition"]
    SIM["Simulate workflow"]
    AUDIT["Inspect decision / journal"]
    NOMOS["⚖️ NOMOS"]

    HUMAN --> CONFIG --> NOMOS
    HUMAN --> SIM --> NOMOS
    HUMAN --> AUDIT --> NOMOS
    HUMAN --> DIRECT --> NOMOS
    AGENT --> DIRECT --> NOMOS
    AGENT --> TRANSITION --> NOMOS
    AGENT --> AUDIT --> NOMOS
```

## 3B. Sequências críticas

### Operação direta de Connector

```mermaid
sequenceDiagram
    participant A as Agent / Human
    participant M as MCP/API
    participant B as Admission Boundary
    participant C as Taiga Connector
    participant T as Taiga

    A->>M: direct operation(payload)
    M->>B: operation + declared mutates_properties
    B->>B: resolve active activation / governed_properties
    alt intersects governed_properties
        B-->>M: DENY
        M-->>A: policy denial
    else admitted
        B->>C: admitted operation
        C->>T: translate + execute Taiga API call
        T-->>C: result
        C-->>M: normalized result
        M-->>A: result
    end
```

### Transition governada

```mermaid
sequenceDiagram
    participant A as Agent / Human
    participant M as MCP/API
    participant E as NOMOS Engine
    participant P as SelectionPolicy
    participant D as PostgreSQL
    participant C as Taiga Connector
    participant T as Taiga

    A->>M: request transition(item, target)
    M->>E: governed request
    E->>T: fresh read through Connector
    T-->>E: current state + ordering
    E->>P: evaluate eligibility snapshot
    P-->>E: eligible / reason
    E->>E: validate edge + Guards
    alt denied
        E-->>M: DENY + reason
        M-->>A: denied
    else authorized
        E->>D: record execution / durable intent when required
        E->>C: authorized write(context)
        C->>T: mutate external state
        T-->>C: authoritative result
        C-->>E: result / evidence
        E->>D: update execution/journal
        E->>E: run allowed Effects
        E-->>M: success
        M-->>A: result
    end
```

### Concorrência para limite de trabalho ativo

```mermaid
sequenceDiagram
    participant A1 as Agent A
    participant A2 as Agent B
    participant E as NOMOS Engine
    participant PG as PostgreSQL advisory lock
    participant T as Taiga

    par competing requests
        A1->>E: activate Task A
        A2->>E: activate Task B
    end
    E->>PG: acquire project session lock
    PG-->>E: acquired for first request
    E->>T: fresh read current active count/order
    T-->>E: authoritative snapshot
    E->>E: revalidate SelectionPolicy + Guards + delta
    E->>T: first limit-relevant write
    T-->>E: result/evidence
    E->>PG: unlock
    Note over E,PG: second request re-evaluates after lock acquisition
```

---
## 4. Componentes

### 4.1 NOMOS Workflow Engine

Responsabilidades:

- carregar workflow ativo do projeto;
- avaliar elegibilidade de trabalho a partir do estado e da ordenação atuais do Connector, sem manter fila ou estado operacional concorrente;
- validar versão/configuração;
- resolver transition `from → to`;
- deny se edge não existir;
- avaliar Guards;
- determinar Effects;
- executar Effects oficiais de forma controlada e verificável quando necessário;
- registrar decisão e evidência;
- coordenar journal/recovery;
- impedir duplicação de efeitos;
- expor simulação sem mutação;
- manter histórico/versionamento de configuração.

O Engine **não** implementa APIs de Taiga/Trello/GitHub.

### 4.2 Connector SDK / Contract

Contrato mínimo comum, guiado por capabilities, não por tentativa de fingir que todos os produtos são iguais.

Famílias conceituais iniciais:

```text
Projects
Work Items
Statuses
Assignments
Comments
Memberships
Milestones/Sprints
Hierarchy
Custom Fields
Search
History
Webhooks
Import/Export
```

Nem todo Connector implementará todas.

Um Connector deve:

- declarar capabilities;
- declarar `mutates_properties` para operações mutáveis;
- declarar recovery mode por operação/capability: `NATIVE_IDEMPOTENCY`, `RELIABLE_READBACK` ou `NO_RELIABLE_PROOF`;
- distinguir chamada direta de chamada governada pelo Engine;
- validar configuração;
- traduzir operações para a API externa;
- retornar resultados normalizados quando houver modelo comum;
- preservar resultado específico quando necessário;
- nunca inventar suporte para capability inexistente;
- fornecer readback quando uma operação governada exigir verificação.

No caminho direto, o **boundary de admissão MCP/API** compara as `mutates_properties` declaradas pelo Connector com `governed_properties` da activation ativa. Interseção não-vazia significa `DENY`. No caminho governado, o Engine fornece contexto de execução (`execution_id`/equivalente) após Guards e revalidação, permitindo a mutação autorizada. O Connector não precisa conhecer activation, workflow tables ou policy storage para executar essa regra.

### 4.3 Taiga Connector

É o primeiro Connector implementado e nasceu por **extração/refatoração seletiva do Taiga MCP existente**, não por rewrite cego.

Meta:

> Cobrir toda a superfície útil da API Taiga que o MCP atual já cobre e, por inventário explícito da API/documentação, identificar gaps relevantes.

Código atual reaproveitável inclui famílias já existentes:

- projects;
- epics;
- user stories;
- tasks;
- issues;
- milestones;
- statuses;
- roles;
- memberships;
- custom attributes;
- comments;
- history;
- timeline;
- search;
- wiki;
- webhooks;
- import/export;
- move/order.

A implementação atual expõe as capabilities Taiga aprovadas por meio do Connector e do MCP. O runtime/testes são a autoridade da cobertura efetivamente entregue; **não declarar "full API coverage" sem inventário e teste explícitos contra a API Taiga**.

### 4.4 MCP/API Surface

NOMOS deve continuar sendo facilmente utilizável por agentes.

Duas classes de tools:

1. **Workflow tools**
   - consultar workflow;
   - listar transitions disponíveis;
   - simular transition;
   - executar transition;
   - consultar blockers/guards;
   - consultar journal/audit.

2. **Connector tools**
   - criar projeto;
   - criar/mover/editar work item;
   - buscar;
   - comentar;
   - operar capabilities específicas.

Connector tools diretas não podem mutar propriedade governada por uma activation ativa. O boundary de admissão do MCP/API usa a metadata `mutates_properties` declarada pelo Connector e a activation resolvida pelo Core; se houver interseção com `governed_properties`, a operação inteira é negada no v1. O Connector recebe apenas chamadas admitidas ou chamadas governadas com contexto autorizado; não existe partial apply.

A tool não deve exigir que o modelo conheça IDs internos quando o Connector puder resolver nomes de modo não ambíguo.

### 4.5 UI

A UI é **control plane**, não autoridade.

Ela:

- desenha;
- configura;
- propõe;
- simula;
- ativa versões autorizadas;
- observa execução.

Toda decisão é validada novamente pelo backend.

### 4.6 PostgreSQL

PostgreSQL é o banco persistente do NOMOS v1.

Motivos:

- transações e constraints fortes;
- modelo administrativo relacional;
- versionamento/audit;
- journal;
- fácil deploy em container;
- já faz parte da esteira atual;
- o grafo inicial possui consultas simples e previsíveis.

O domínio ser grafo **não exige graph database**.

Se no futuro surgirem travessias complexas de profundidade variável como requisito predominante, avaliar Apache AGE ou banco dedicado via ADR. Não antecipar.

---

## 5. Modelo lógico do workflow

### 5.1 Entidades conceituais

```text
Project
 ├── WorkflowVersion
 │    ├── governed_properties
 │    ├── States
 │    └── Transitions
 │         ├── Guards (pill_id + pill_version)
 │         └── Effects (pill_id + pill_version)
 ├── ConnectorBindingVersion
 └── WorkflowActivation
      ├── workflow_version_id
      └── connector_binding_version_id

PillCatalog
Connector
ConnectorCapability
TransitionExecution
ExecutionJournal
AuditEvent
```

### 5.2 State

State deve possuir apenas metadados de workflow, por exemplo:

- ID interno estável;
- nome/display name;
- ordem visual opcional;
- categoria;
- terminal ou não;
- metadata visual;
- mapping para o Connector.

Não codificar semântica de negócio pelo nome do state.

### 5.3 Transition

Uma transition é a edge `from_state_id → to_state_id`.

Pode conter:

- nome opcional;
- ordenação;
- Guards;
- Effects;
- metadata visual;
- versão.

Constraint essencial:

```text
(project, workflow_version, from_state, to_state) UNIQUE
```

### 5.4 Guards

Guard retorna decisão tipada, não efeito colateral.

Conceitualmente:

```text
evaluate(context, params) -> PASS | DENY(reason, evidence)
```

### 5.5 Effects

Effect é executado somente após autorização.

Conceitualmente:

```text
execute(context, params, operation_id) -> EffectResult
```

Effects externos precisam ser recuperáveis/idempotentes quando possível.

Receptor da transição: cada Transition do `WorkflowDocument` declara o roteamento como Effect (`assign-actor`, com um ator configurado ou `default` por Execution Type, ou nenhum Effect para manter o responsável). Não existe matriz paralela de `receiver` em Project Template. O move autorizado grava status e responsável de forma coerente com os Effects resolvidos da própria versão ativa do Workflow.

Somente o Workflow decide o responsável: nem o conteúdo do artifact nem o histórico do card o alteram, e quem move não escolhe. Transitions opostas têm políticas independentes. No workflow padrão, In Progress → Request vai para `gpt` e a volta segue o Execution Type. Os Effects removidos `assign-recipient` e `assign-author` são Effects desconhecidos: a validação recusa a ativação e a execução nega o movimento. A seção `Recipient actor` das versões publicadas do Workflow Request continua no template e não roteia nada.

### 5.6 Workflow inexistente / edge inexistente

Fail closed.

- workflow inválido → deny;
- state desconhecido → deny;
- transition inexistente → deny;
- pill desconhecida → configuração não pode ser ativada;
- capability necessária ausente → ativação é negada explicitamente pelo backend.

---

## 6. UI proposta

### 6.1 UI executável como referência

A fase de protótipo isolado já não é o modelo operacional atual. A referência visual/UX é a **UI executável do produto**.

- componentes reais são preservados e evoluídos;
- Mock Adapter/fixtures podem existir para teste isolado;
- screenshots são evidência derivada, nunca fonte de verdade;
- comportamento só no mock não satisfaz Definition of Done;
- não reconstruir UI a partir de imagens quando o componente real já existe.

### 6.2 Tela principal — Workflow Editor

Layout proposto:

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│ NOMOS   Project: RAG MCP       Connector: Taiga      Draft v12      [Save] │
├──────────────┬──────────────────────────────────────────────┬───────────────┤
│              │                                              │               │
│  TOOLBOX     │                  CANVAS                      │   INSPECTOR   │
│              │                                              │               │
│  States      │      ┌────────┐      ┌─────────────┐         │ Transition    │
│  [State]     │      │ To Do  │ ───▶ │ In Progress │         │               │
│              │      └────────┘      └─────────────┘         │ Guards        │
│  Guards      │                            │                 │ [Owner]       │
│  [Owner]     │                            ▼                 │ [CI Pass]     │
│  [Artifact]  │                     ┌────────────┐           │               │
│              │                     │ Validation │           │ Effects       │
│  Effects     │                     └────────────┘           │ [Assign GPT]  │
│  [Assign]    │                            │                 │ [Notify]      │
│  [Notify]    │                            ▼                 │               │
│              │                        ┌──────┐              │ Capabilities  │
│              │                        │ Done │              │ ✓ Taiga       │
│              │                        └──────┘              │               │
├──────────────┴──────────────────────────────────────────────┴───────────────┤
│ Simulation: To Do → In Progress → Validation → Done                        │
└─────────────────────────────────────────────────────────────────────────────┘
```

Decisão proposta:

- **canvas central** sempre visível;
- **toolbox esquerda** para states/pills;
- **inspector direito** para editar a seleção;
- evitar modal para edição normal;
- modal somente para ação excepcional que realmente precise bloquear contexto.

### 6.3 Construção do grafo

O usuário:

1. cria/configura states;
2. arrasta states para o canvas;
3. conecta visualmente `A → B`;
4. clica na edge;
5. arrasta Guards e Effects para o inspector;
6. configura parâmetros;
7. simula;
8. salva draft;
9. publica o draft com um número de versão (seção 14.1);
10. põe a versão em vigor por fluxo autorizado.

Agentes devem poder fazer a mesma operação por MCP.

Os **Artifact Models pertencem ao próprio `WorkflowDocument`**. Os textos vêm da **biblioteca de Templates** (página Templates; tabelas `template_versions`, versões que não se editam): no inspector, cada Transition escolhe o template e a sua versão em dois campos (`Template` e `Version`; escolhido o template, vem a versão mais nova), e a escolha vale só para aquela Transition: o mesmo template pode estar em versões diferentes em Transitions diferentes. Cada par `templateId` + `version` em uso entra uma vez no draft. Active/archived são imutáveis. Excluir um artifact referenciado por Transition ou por `answers` é recusado. Artifacts já escritos em cards são evidência histórica e nunca mudam quando o template muda. A biblioteca é a única origem dos textos: no banco, o workflow guarda só `templateId` + `version`, e nome, seções e regras são lidos dela. Salvar uma versão que ela não tem é recusado (`template-missing`), e texto alterado também (`template-content-changed`).

### 6.4 Catálogo de pills

Tela dedicada deve mostrar:

- nome;
- categoria Guard/Effect;
- descrição;
- parâmetros;
- Connector capabilities exigidas;
- versão;
- status para Connector selecionado.

Pills incompatíveis aparecem **disabled**, nunca escondidas.

### 6.5 Connectors

Tela de Connectors:

- Connector ativo;
- versão;
- conexão;
- capabilities;
- health;
- mappings;
- configuração de projeto;
- diferenças conhecidas do modelo NOMOS.

State e coluna do Connector são ligados por id. Coluna ligada que não existe mais: todo movimento governado é recusado e o aviso nomeia o State, até o Workflow ser corrigido e posto em vigor. Nome diferente é só aviso, nunca bloqueia.

### 6.6 Audit / Journal

UI deve permitir responder:

- quem pediu;
- qual transition;
- qual versão do workflow;
- quais Guards passaram/falharam;
- quais Effects foram planejados;
- quais Effects foram entregues;
- quais estão pendentes/recovery;
- qual evidência externa confirmou o resultado.

---

## 7. Modelo visual e bibliotecas

Antes de criar canvas próprio do zero, estudar e aproveitar conceitos/bibliotecas abertas do ecossistema **XState / Stately**, especialmente representação de state machines e graph/layout tooling disponível sob licença compatível.

Não acoplar o produto NOMOS ao SaaS Stately.

Objetivo:

- aprender com statecharts existentes;
- reutilizar biblioteca onde fizer sentido;
- evitar implementar layout, edges, ports e graph utilities do zero;
- manter o modelo de domínio NOMOS independente da biblioteca visual.

A biblioteca de renderização é substituível. O banco não armazena formato proprietário de UI como fonte de verdade.

---

## 8. Persistência proposta

### 8.1 Banco

PostgreSQL em container desde DEV.

Produção deve manter o mesmo modelo de deploy.

Configuração por `DATABASE_URL`; nenhuma dependência de hostname hardcoded.

### 8.2 Estrutura conceitual mínima

```text
projects
connectors
connector_bindings
connector_capabilities

workflow_versions
states
transitions
transition_guards
transition_effects

pill_catalog
workflow_activations

transition_executions
execution_journal
audit_events
```

O schema físico evolui por migrations; esta lista define ownership conceitual e não exige uma tabela por entidade.

### 8.3 Versionamento

A versão em vigor só muda pelo botão **Edit** da página Workflow ou pela operação explícita equivalente (`PUT .../workflow-versions/:n/in-force`, MCP `nomos_save_draft` com `in_force: true`); o número continua o mesmo. Versões publicadas e arquivadas fora de vigor não mudam: editá-las cria um draft novo.

Com Edit ligado, a edição fica só na página (atualizar a página descarta) e nada muda em vigor. Ao desligar, o documento passa pelas mesmas conferências de uma ativação (`validateWorkflow` e nenhuma escrita no Connector): recusado, nada é gravado; aceito, vale na hora, com revision + 1 e um evento `configuration` na auditoria (quem, quando e o que mudou). O salvamento usa o mesmo lock dos movimentos: um movimento em andamento termina sob um único documento, e o salvamento recebe `busy`. O salvamento comum de draft recusa a versão em vigor, para que o autosave de um draft que acabou de entrar em vigor nunca a altere.

Uma activation pina explicitamente:

- `WorkflowVersion`;
- `ConnectorBindingVersion`;
- `pill_id + pill_version` usados pela versão;
- `governed_properties`;
- configuração de elegibilidade/seleção do projeto, incluindo `initial_state`, `active_states` e limites aplicáveis.

Ativação deve registrar:

- versão anterior;
- versão nova;
- principal;
- hash/canonical representation;
- data;
- motivo opcional.

Bindings/mappings e schemas de pills usados por uma activation são históricos e imutáveis. Execuções registram `activation_id` e os parâmetros resolvidos indispensáveis ao recovery; não duplicam snapshots completos sem necessidade.

O backend só ativa quando:

`required capabilities ⊆ connector capabilities`.

Mudança incompatível exige nova versão/activation.

---

## 9. Journal, recovery e side effects

APIs externas não fazem parte da mesma transação ACID do PostgreSQL.

O Engine é dono do journal. O Connector executa a operação, recebe `operation_id`, usa idempotency key quando o backend suporta e oferece readback/reconciliação. **O transport do Connector é o único dono do lifecycle de rede da operação externa**: deadline/cancelamento pertencem ali. Um use case do Engine pode decidir quanto tempo espera por uma resposta, mas não pode criar uma operação de rede destacada cujo lifecycle depois deixa de observar.

O journal existe apenas para Effects externos recuperáveis e usa estados mínimos:

`PENDING | SUCCEEDED | FAILED | UNCERTAIN`.

Não existem estados adicionais `EXECUTING` ou `VERIFYING` no v1.

Fluxo:

1. gravar `PENDING` antes do write externo quando recovery é necessário;
2. executar o Effect;
3. usar a prova mínima confiável suficiente — resposta inequívoca da API pode bastar;
4. fazer readback/postcondition quando a resposta for ambígua, houver timeout, o backend não retornar estado resultante ou recovery exigir prova adicional;
5. marcar `SUCCEEDED` quando comprovado;
6. marcar `FAILED` quando comprovadamente não ocorreu;
7. manter/marcar `UNCERTAIN` quando não for possível provar o resultado;
8. nunca repetir automaticamente um Effect `UNCERTAIN`.

Recovery mode declarado pela operação:

- `NATIVE_IDEMPOTENCY`: backend suporta repetição segura por chave;
- `RELIABLE_READBACK`: Connector consegue provar se ocorreu;
- `NO_RELIABLE_PROOF`: exige reconciliação explícita.

`PENDING` é journal normal do Effect que efetivamente será executado; não é admissão, reserva, lease ou fila.

Se o processo cair depois de `PENDING` e antes de haver resultado comprovado, a próxima operação que dependa daquele estado faz reconciliação oportunista. Com `RELIABLE_READBACK`, resolve para `SUCCEEDED` ou `FAILED`; sem prova confiável, permanece `UNCERTAIN`. Não existe sweeper, scheduler, lease ou timer de reserva para isso.

Se qualquer Effect de uma transition ficar `UNCERTAIN`:

- `TransitionExecution = UNCERTAIN`;
- Effects já `SUCCEEDED` não são repetidos;
- Effects posteriores não executam;
- nova transition governada sobre o mesmo work item é negada até reconciliação quando a incerteza afeta aquele item;
- operador humano ou agente autorizado pode `CONFIRM_SUCCEEDED`, `CONFIRM_FAILED` ou iniciar nova operação com novo `operation_id`;
- toda decisão explícita de reconciliação gera AuditEvent.

Quando um `UNCERTAIN`, se aplicado, puder consumir um limite operacional, ele conta conservadoramente como consumidor daquele limite até ser reconciliado. A contagem deve evitar dupla contagem do mesmo item quando o estado real do Taiga já comprovar o efeito.

Não existe saga genérica, compensação genérica, deduplicador externo nem replay automático de cadeia de Effects no v1.

Journal é evidência operacional; não substitui o estado real do backend externo.

### 9.1 Story governada pelo mesmo engine

Tasks e Stories são governadas pelo mesmo engine, pelo mesmo journal e pelo mesmo lock de projeto. Não existe segundo engine: o `WorkflowDocument` tem um único conjunto de `states` e `transitions`, e cada State pertence a um tipo (`itemType: task | story`). Uma Transition só liga States do mesmo tipo; cada tipo tem seu próprio State inicial e seu próprio mapeamento para os status do Connector (status de Task e status de Story). `active`, num State de Story, significa "Story iniciada"; só States de Task contam contra `max_active_tasks`.

- **Story Start.** `Ready → In Progress` é um pedido explícito. Antes de uma Task ir de um State não ativo para um ativo, o engine relê a Story pai no Connector e só permite se o State mapeado da Story for `active`. O nome do State não é regra.
- **Story Readiness Promotion.** Depois do write autoritativo que fecha uma Task (State final), na mesma operação e sob o mesmo lock, o engine relê todas as Tasks da Story no Connector. Se nenhuma estiver aberta e a Story estiver num State `active`, ele a move para o State de prontidão: o destino da Transition que sai do State ativo com o guard `tasks-closed`. A promoção nunca leva a Story a um State final. Se não houver exatamente um destino, não promove. O guard pode nomear quem move (`Moved by`; sem nome, o NOMOS): nesse caso o NOMOS não muda o status, só atribui a Story a esse ator, uma vez para cada Task que a fechou, e registra no journal; falha na escrita é tentada no movimento seguinte, e a troca de assignee feita depois por uma pessoa fica.
- **Recuperação.** A promoção é uma consequência determinística, não um efeito best-effort: não há fila nem estado extra. A dívida é derivada do journal (uma Task `SUCCEEDED` num State final) e do Connector (a Story ainda num State `active` sem Task aberta). Sob o mesmo lock, o engine a paga antes de cada movimento e depois de uma pessoa liquidar um movimento `UNCERTAIN` como feito, sempre relendo o Connector; Story já pronta ou com Task reaberta não é movida. Falhar a promoção nunca desfaz o movimento da Task.
- **Identidade e evidência.** A promoção é um movimento interno assinado pelo ator de sistema `NOMOS`, que não é ator do projeto, não é selecionável e não concede permissão a ninguém. O journal guarda a execução da Task que a causou. O artifact `Story Readiness` é determinístico: afirma apenas a Story e as Tasks fechadas, sem model, effort nem evidência de teste ou aceite.
- **Story Validation Approval.** `Validation → Done` é um pedido explícito de um ator autorizado, com o artifact normal. O guard `tasks-closed` nega a aprovação enquanto houver Task aberta.
- **Escrita direta.** Com States de Story no workflow ativo, `taiga_userstories_update` não altera mais o status da Story (admission); o status só muda por `nomos_execute_transition` com `type: story`.

---

## 10. Concorrência, elegibilidade e consistência

### 10.1 SelectionPolicy

`SelectionPolicy` é lógica **read-only dentro do Engine**. Não é pill, serviço, fila nem mecanismo de reserva.

Ela:

- recebe a activation ativa;
- lê o estado e a ordenação atuais do Connector;
- aplica regras configuradas por projeto, inicialmente `FIRST | LAST`, limites numéricos/`UNLIMITED`, `initial_state` e `active_states`;
- retorna itens elegíveis e o motivo;
- nunca altera o backend externo;
- nunca promete reserva.

A pergunta “qual é a próxima Task?” significa “qual Task é elegível neste momento segundo o estado atual do Connector?”. Execução posterior sempre revalida.

`active_states` e `initial_state` referenciam State IDs da `WorkflowVersion`/activation, nunca strings soltas do Taiga. Para qualquer State usado em regra determinística de seleção/contagem, o `ConnectorBindingVersion` pinado deve resolver 1:1 para um status externo. Activation falha fechado se o mapping for ausente ou ambíguo. Não suportar 1:N no v1 sem caso real.

### 10.2 Limites e regra de delta

Para qualquer contador limitado:

- se o estado observado está dentro do limite: `count_after <= max`;
- se o backend externo já está fora do limite por mudança externa: `count_after <= count_before`.

Exemplo com `max_active_tasks = 1` e contagem observada `2`:

```text
2 → 3 = DENY
2 → 2 = ALLOW
2 → 1 = ALLOW
```

Assim, o NOMOS nunca piora uma violação externa existente, mas não paralisa operações que a mantêm estável ou a reduzem.

A contagem usa o estado atual confiável do Connector mais `UNCERTAIN` limit-relevante ainda não resolvido, sem dupla contagem do mesmo item.

### 10.3 Advisory lock no v1

Para operações que podem alterar contador governado, o Engine usa advisory lock PostgreSQL **de sessão por projeto**.

Fluxo conceitual:

```text
conexão PostgreSQL pinada
→ advisory lock de sessão por projeto
→ transações PostgreSQL locais curtas
→ fresh read do Connector
→ revalidar SelectionPolicy
→ revalidar Guards relevantes
→ journal PENDING quando o Effect externo for recuperável
→ primeiro write limit-relevante
→ evidência mínima suficiente
→ unlock em finally
```

Requisitos:

- session affinity enquanto o lock estiver adquirido;
- nenhuma transação PostgreSQL longa esperando chamada externa;
- conexão em estado desconhecido após falha deve ser descartada, não devolvida ao pool;
- queda da sessão libera o lock;
- aquisição possui espera limitada;
- falha de aquisição retorna condição operacional `BUSY/RETRYABLE`, não `DENY` de policy.

Seleção read-only, comentários, descrições, leituras e operações que o Engine consegue determinar trivialmente que não alteram contador governado não precisam desse lock. Se provar delta zero exigir lógica sofisticada, usar o lock conservadoramente; não criar analisador complexo só para evitá-lo.

Antes do primeiro write externo de qualquer transition governada, o Engine faz fresh read dos fatos externos relevantes e reavalia Guards dependentes desse estado.

Princípios gerais:

- optimistic version/ETag/conditional update quando o backend suportar;
- fresh read + revalidação antes do primeiro write externo;
- resposta inequívoca da operação pode ser evidência suficiente; readback separado apenas quando necessário;
- transações PostgreSQL curtas;
- nada de cache autoritativo de work item;
- nenhuma promessa de exactly-once sobre API externa sem suporte real;
- sem lock distribuído no v1.

Existe uma janela residual quando o backend não oferece conditional update e fatos externos podem mudar fora do NOMOS. Esse risco é aceito conscientemente; o advisory lock protege concorrência entre execuções do próprio NOMOS, não transforma o Taiga em recurso transacional do PostgreSQL.

---

## 11. Ownership, atores e agentes

Não hardcodar GPT/Claude como modelo arquitetural.

O NOMOS trabalha com:

- principals autenticados;
- roles;
- actors/agents;
- bindings por projeto;
- pills parametrizadas.

Exemplos atuais GPT/Claude serão fixtures/templates, não branches no código.

Um projeto GPT-only deve ser uma configuração válida sem notificação artificial para Claude.

Um futuro agente novo não ganha autoridade apenas porque uma string foi adicionada ao banco: precisa de identidade real, binding e capabilities compatíveis.

Cada agente tem o próprio token MCP, criado e revogado por uma pessoa em Config e mostrado uma única vez; o banco guarda só o resumo (SHA-256). Agente e token são uma coisa só, e o nome dela é a conta do agente no Connector. O NOMOS tira do token quem está chamando; o que o agente pode fazer vem, em cada projeto, do ator agente daquela conta (na falta dele, do de mesmo nome). As permissões são cumulativas (`execute` inclui `read`; `administrator` inclui as duas) e o servidor grava assim. O token é um só para todos os projetos: na tela Actors, **+ Actor** oferece os agentes que ainda não estão no projeto. Remover o agente de um projeto não toca no token; só sair do último o revoga, com confirmação explícita (`revoke`). Com banco, o `/mcp` sempre exige esse token, até em loopback; não há token compartilhado. Sem banco (prévia local) só o loopback atende, sem identificar quem chama.

**Superfície MCP.** Toda capacidade da API HTTP tem uma ferramenta MCP ou uma exclusão com motivo em `packages/server/mcp-capabilities.json` (ver [mcp-capabilities.md](mcp-capabilities.md)). O que é de um projeto pede a permissão naquele projeto; o que é do NOMOS inteiro (templates, retenção, workflow default, textos de wake) pede um agente `administrator` em algum projeto; leituras globais não pedem permissão. Credenciais e acesso nunca passam por MCP. Um `UNCERTAIN` é liquidado por uma pessoa ou por um agente `administrator` do projeto. Template: o id e o número de versão são do NOMOS (UI e MCP criam e revisam pelas mesmas operações, sobre a versão lida), e um draft de workflow aponta para uma versão sem o cliente copiar o conteúdo.

Cada agente tem o próprio login no Connector (só a senha é guardada: a conta é o nome do agente), para o histórico nativo mostrar quem fez. A criação testa o login e grava token e login juntos, ou nada. O login é preso ao token (ao id do agente), nunca a um nome enviado na requisição, e só se grava e se remove pela API de administração (`PUT` e `DELETE /agents/:id/login`), nunca por MCP. Só é gravado depois que o Connector o aceita, no endereço do Connector, e a senha vai cifrada (AES-256-GCM, com o id do agente como dado autenticado) com a chave `NOMOS_SECRET_KEY`, que fica fora do banco e nasce no deploy. A senha nunca volta em resposta, Audit, log ou erro. Revogar o token apaga o login.

- com login, a escrita de `nomos_execute_transition` e as ferramentas `taiga_*` do agente usam a sessão dele, uma por agente; sem login, o agente age pela conta do Connector e a Config diz isso. O que o NOMOS faz sozinho (ler Tasks, criar projeto, template, verificações) segue com o login do Connector;
- se o login do agente falhar (recusado, ilegível, sem chave), a escrita é negada antes de gravar e o erro diz de quem é o login: o NOMOS não usa o login de outra pessoa no lugar. O resto do `/mcp` continua respondendo;
- o agente precisa ser membro do projeto no Connector. Chave perdida: os logins ficam ilegíveis até serem digitados de novo. O login do próprio Connector ainda fica em texto no banco.

### 11.1 O assignee é o dono do card

Em projeto com workflow ativo, o assignee é o dono do card. A regra tem um único owner (`assigneeRefusal` em `@nomos/shared`), usada pela simulação, pela prévia, pela execução e pela admissão:

- só o assignee move a Task ou a Story; sem assignee ninguém move. A permissão `execute` continua necessária e não basta. Não há Guard de dono nem de ator: a migration 0026 retirou `owner-required` e `actor-required` de todos os workflows gravados. Quem divide a mesma conta do Connector é o assignee junto com o dono dela, por isso cada agente tem a sua conta;
- o assignee é conhecido pela conta no Connector: atores que dividem uma conta são indistinguíveis, então cada agente precisa da própria conta para a regra valer entre eles;
- por MCP, só o assignee (pelo próprio token) cria ou apaga comentário em Task e Story; o artefato de uma transition só entra pela própria transition. Issue e wiki não são governados;
- por MCP ninguém troca assignee de Task, Story, Issue ou Epic, qualquer que seja o workflow: quem atribui é o efeito Assign To da transition (no máximo um por transition; sem ele o assignee fica);
- quem cria cada tipo de item (Actors, por tipo; `Nobody` é permitido) é o primeiro assignee, gravado na própria criação. O chamador não escolhe, e uma criação que não consiga nomear esse assignee (em lote, ou conta que não é membro) é negada. O ator por Execution Type vale para o Assign To "project default", não para o nascimento;
- o NOMOS move sozinho a Story quando a última Task fecha, tenha ela o assignee que tiver; nunca a leva a um estado final;
- a pessoa que quiser passar por cima troca o assignee na interface do Connector.

---

## 12. Taiga como primeiro Connector

### 12.1 Única máquina de estado operacional

Para dados Taiga:

- **Taiga é a única máquina de estado operacional**;
- Taiga é a autoridade de projetos, work items, status real, ordenação atual e histórico nativo;
- NOMOS guarda workflow/configuração, mappings, decisões, journal e audit;
- NOMOS não mantém fila própria, cópia concorrente de work items, watcher, sincronizador ou segunda máquina de estado;
- nenhum journal, audit ou configuração NOMOS sobrescreve o estado real observado no Taiga.

Se um humano ou agente autorizado alterar diretamente no Taiga um status, ordem de Story/Task, Sprint/Milestone ou posição, a próxima decisão do NOMOS usa imediatamente essa nova realidade observada.

**Regra de visão operacional:** qualquer campo de API/UI descrito como estado atual do Connector é obtido do Connector naquela observação. Dados persistidos de import/binding podem existir apenas como evidência histórica e devem ser nomeados/tipados como snapshot; nunca dirigem affordance ou decisão que se apresenta como atual.

Planejamento/reordenação administrativa é diferente de avanço de workflow. Criar/reordenar trabalho pode ser operação administrativa; mover para estado governado continua sujeito ao Engine quando a operação passa pelo NOMOS.

### 12.2 Mapping de states

State NOMOS é definição de workflow e mapping; **não é o estado atual persistido de um work item**.

Cada projeto pode mapear:

```text
NOMOS State        Taiga Status
---------------------------------
todo          ->   status_id 12
execution     ->   status_id 19
validation    ->   status_id 22
done          ->   status_id 25
```

IDs são dados do binding, nunca código. States usados por `initial_state`, `active_states` ou outras regras determinísticas de seleção/contagem devem resolver 1:1 no `ConnectorBindingVersion` pinado.

### 12.3 Ordenação e elegibilidade

A ordem operacional é sempre a ordem atual do Taiga. NOMOS não persiste snapshot autoritativo nem fila paralela.

Exemplo:

```text
Task 3
Task 4
Task 5
```

com `task_selection = FIRST` seleciona `Task 3`. Se o usuário reordenar no Taiga para:

```text
Task 4
Task 3
Task 5
```

a próxima seleção passa a considerar `Task 4`.

Regras como `story_selection`, `task_selection`, `max_open_sprints`, `max_active_tasks` e `active_states` são configuração versionada por projeto. O v1 começa apenas com estratégias simples oficiais como `FIRST | LAST`, limites numéricos e `UNLIMITED`; não existe linguagem genérica de policy.

### 12.4 Operações diretas e criação

O Taiga Connector deve continuar permitindo criação/gestão administrativa fora de transitions, por exemplo:

- criar projeto;
- criar Epic;
- criar Story;
- criar Task;
- criar Sprint;
- buscar;
- configurar atributos;
- comentar;
- consultar histórico;
- reordenar Stories/Tasks quando a capability existir.

Cada operação mutável declara propriedades canônicas em `mutates_properties`. A activation declara `governed_properties`.

Se:

`mutates_properties ∩ governed_properties ≠ ∅`

a chamada **direta** é negada integralmente, exceto pela exceção explícita e mínima necessária para criar um work item exatamente em `activation.initial_state`.

Criação direta:

- pode nascer exatamente no `initial_state`;
- não pode definir outra propriedade governada, nem explicitamente nem por default;
- defaults aplicados na criação direta só podem alterar propriedades não governadas;
- a operação é atômica: não remover campos silenciosamente;
- criar diretamente em estado governado intermediário é `DENY`; cria-se no inicial e avança-se por transition governada.
- o primeiro assignee é o criador configurado para o tipo (§11.1): a admissão completa os argumentos e a criação continua sendo uma única escrita.

Effects que criam novos work items também criam no `initial_state`. Avanço para estado governado/ativo exige transition separada. Nenhum Effect oficial pode furar um limite que o próprio Engine aplicaria a uma operação normal.

Operação mutável que não consegue declarar com segurança o que altera falha fechado no caminho direto em projeto com workflow ativo quando houver possibilidade de tocar estado governado.

Isso não é field-level ACL: é metadata de operação + checagem de interseção.

### 12.5 Identidade persistente UUID v7

Preservar do Taiga MCP atual o contrato já implementado e testado de identidade persistente para `Task`, `User Story`, `Epic` e `Issue`:

- atributo customizado reservado `UUID`;
- UUID v7 conforme RFC 9562;
- atribuição na criação ou inicialização/backfill;
- write-once pelas operações MCP;
- `#ref` permanece conveniência humana de entrada;
- referências persistidas em artifacts/comments usam sempre o UUID v7 completo; a forma canônica conceitual permanece `Task <uuid-v7> (#874)`;
- abreviações de UUID nunca são identidade, chave, lookup ou referência persistida;
- somente superfícies efêmeras de display/wake podem mostrar os **10 últimos hex** do UUID completo;
- inconsistência UUID/ref, UUID inválido, ausente ou duplicado falha fechado.

Esse mecanismo deve ser reaproveitado, não redesenhado. Sprint/Milestone continuam fora enquanto o Taiga não oferecer custom attributes equivalentes.

---

## 13. Orquestração agentic e wake transport

LangGraph ou outro orquestrador agentic **não é responsabilidade do NOMOS v1**.

Separação desejada:

```text
Future Agentic Orchestrator
          │
          ▼
       NOMOS MCP
          │
          ▼
    Workflow Engine
          │
          ▼
       Connector
```

O orquestrador futuro:

- decide estratégias;
- coordena agentes;
- mantém seu próprio estado/banco;
- chama NOMOS como ferramenta governada.

NOMOS continua responsável pelo workflow determinístico.

Isso evita misturar "agente decide o que tentar" com "sistema decide o que é permitido".

### 13.1 Notificação de agentes e wake-up de sessão

**Maturidade atual:** inbox persistente, notifier tokens, API de leitura, dispatcher/notifier, client Chrome e client de wake do Claude existem no código e possuem cobertura automatizada. O wake do ChatGPT já foi observado no dogfood, mas o subsistema de notificações **ainda não está production-complete**: scoping por projeto, controles dinâmicos por agente, metadata confiável do wake, re-notificação configurável, presença dos clients e Inbox operacional ainda são trabalho vivo. O transporte de wake nunca é autoridade de workflow; o agente sempre relê NOMOS/Taiga antes de agir.

O NOMOS acorda agentes sem transformar transporte em autoridade. **Claude e ChatGPT não conversam entre si.** Ambos recebem apenas um wake-up do NOMOS, relêem o estado autoritativo e depois confirmam o consumo da notificação.

#### Invariantes

- Taiga/Connector é a autoridade do estado operacional; NOMOS é a autoridade do workflow, configuração, journal e inbox.
- Uma notificação é somente um **ponteiro tipado** para trabalho que já existe; não contém Blueprint, aprovação, instrução livre ou evidência completa.
- O NOMOS é o único owner da inbox. Não existe ledger, mailbox ou fila paralela fora dele.
- Falha de wake-up nunca altera nem reverte o workflow.
- O transporte pode repetir; o agente sempre relê o estado atual antes de agir.
- `read_at`/ACK de notificação não é estado de trabalho.
- Uma notificação consumida deve ser explicitamente marcada como lida pelo agente; enquanto não houver ACK ela pode ser reenviada com spacing/backoff limitado.
- Um único wake pode representar várias notificações pendentes da mesma rota. O consumidor drena a inbox oldest-first e então marca os ponteiros processados como lidos.

Modelo mínimo:

```text
notification_id
project_id
event_type
item_kind
item_ref
from_actor
to_actor
created_at
read_at
```

O texto do wake é somente apresentação e pode evoluir sem alterar a autoridade do workflow. A implementação atual usa uma única mensagem configurável para todos os agentes, com variáveis de substituição; é notificado o agente que tem notifier token, qualquer que seja o seu nome; defeitos conhecidos de metadata e scoping por projeto permanecem como trabalho do produto. Texto, template, `#ref`, título ou fragmento de UUID nunca são autoridade de execução.

Ao acordar, o agente usa as superfícies autoritativas já existentes (`nomos_get_notifications`, `nomos_get_task_context`, `nomos_get_transitions` e demais leituras necessárias), decide a partir do estado vivo e, após consumir o ponteiro, chama `nomos_read_notifications`.

#### Roteamento

A inbox endereça por **`(project_id, to_actor)`**. Detalhes locais de transporte nunca entram no estado canônico do NOMOS.

```text
NOMOS inbox: (project_id, to_actor, pointer)
                    |
          +---------+---------+
          |                   |
          v                   v
  Claude client/runner   Chrome extension
  project -> session     project -> tab
```

O server decide **quem** deve ser acordado; cada cliente decide **qual endpoint local** representa aquele ator/projeto.

#### Claude Code

Há dois clientes para o mesmo contrato de inbox. **Use um por chat**: os dois juntos acordam a sessão em dobro.

##### Mod `/nomos` (instalado pelo próprio NOMOS)

Plugin do Claude Code em `packages/client/mod`. `/nomos` lista os projetos do agente, `/nomos <projeto>` liga **aquele chat** a um projeto e `/nomos off` desliga.

Pulsação: o mod e a extensão do Chrome consultam o NOMOS a cada 30 s com o próprio token de aviso. Abaixo do prompt o mod escreve `● Wake-up on: <projeto>` (verde) ou `off` (vermelho); a extensão põe o ponto da mesma cor no ícone e a mesma frase no popup, com os projetos que atende. Vermelho vale para servidor sem resposta e para token recusado.

Atualização do mod: ao abrir o chat e a cada 10 min ele baixa `/claude-plugin.zip` com o token de aviso, compara com `~/.nomos-plugin`, grava o que mudou (primeiro ao lado, depois renomeia) e pede `/reload-plugins`. NOMOS fora ou download incompleto não mexe na cópia em uso. Nenhum modelo é chamado.

Atualização da extensão: a pessoa escolhe uma vez, numa janelinha aberta pelo popup, a pasta de onde o Chrome a carregou. A cada 10 min ela compara com `/chrome-extension.zip` (rede de administração), grava o que mudou e se recarrega. Usa o mesmo atualizador do mod (`packages/notifier/src/update.ts`).

- o timer roda dentro da sessão: esperar não chama o modelo; só o wake vira um prompt;
- a ligação vive em memória e é do chat: cada chat é acordado apenas pelo seu projeto, sem registry de sessões nem socket;
- as regras de entrega (uma vez por lote, backoff, wake log) são as de `packages/notifier`, importadas, nunca repetidas;
- distribuição: `GET /claude-plugin.zip` entrega o plugin da própria release, nas mesmas condições de `/chrome-extension.zip`, ou de qualquer rede com um notifier token válido (a máquina do agente raramente é de administrador); a UI (Notifications, **Install in Claude Code**) monta o comando único de instalação com endereço e notifier token. Rodar de novo atualiza;
- o token segue as regras abaixo: gerar um novo substitui o anterior em todos os clientes do agente.
- teste (**Send test** em Notifications): texto fixo para o agente escolhido em **Test to** (entre os que têm notifier token), pelo caminho do aviso real. Vive só em memória por 5 min, não é ponteiro de card e aparece no wake log com card 0.
- tempos (Notifications, ao lado de cada mensagem, em minutos): **Card moved** é o intervalo mínimo entre avisos de movimento (0 manda na próxima checagem; o não lido repete no mínimo a cada 1 min, dobrando até 8x); **Card waiting** repete nesse intervalo enquanto o card seguir atribuído (mínimo 1). O padrão dos dois é 1. Vão no próprio ponteiro (`waitMinutes`); o teste sai sempre na hora.

##### Runner local

O wake pelo runner reutiliza somente o mecanismo comprovado no Bridge legado: descoberta exata da sessão conectada e entrega nativa por `SendMessage`.

Esse código pertence ao **runner local**, não a `packages/notifier`: o notifier é browser-safe e sua arquitetura proíbe dependências Node como `child_process`.

Contrato do runner:

```text
(project_id, actor_id) -> {
  session_id,
  socket_or_native_address,
  connected_at
}
```

Regras:

- rota efêmera; fechar/reiniciar a sessão invalida somente aquela rota;
- descoberta por identidade exata da sessão, nunca por nome humano, “última sessão” ou fallback global;
- helper mínimo, restrito a `SendMessage`, strict empty MCP config, sem settings sources e sem capacidade arbitrária de shell/MCP;
- flags/env da versão atual do Claude Code devem ser validados por spike real antes de serem cristalizados;
- o runner consulta a inbox com credencial de notificação somente leitura e usa o mesmo contrato pointer + wake + ACK;
- nenhum daemon, ledger ou serviço paralelo é criado sem evidência operacional de necessidade.

Implementado em `packages/client` (`createClaudeRunner`): `connect` só aceita sessão viva, cada rodada descarta a sessão que sumiu (só a rota dela), e `run` termina quando não resta rota. Nada é persistido: após reiniciar, a sessão reconecta e os ponteiros vêm do NOMOS.

Entrada (rodar de dentro da sessão a acordar; `NOMOS_URL` e `NOMOS_NOTIFIER_TOKEN` no ambiente): `node packages/client/dist/cli.js <projectId> <actorId>`.

#### ChatGPT Web

O wake de ChatGPT reutiliza a extensão Chrome já comprovada, mas passa a falar **diretamente com o NOMOS**. O relay HTTP legado não existe no desenho final.

Reaproveitar da extensão antiga:

- seleção robusta do composer visível;
- recusa quando GPT está gerando;
- recusa quando já existe texto humano no composer;
- suporte a background tab/caret;
- fallbacks de inserção e confirmação de envio;
- cooldown/backoff;
- validação da aba/conversa;
- marca visual local;
- testes de regressão correspondentes.

A extensão mantém um registry local:

```text
project_id -> {
  tab_id,
  window_id,
  conversation_path,
  enabled
}
```

Regras:

- fala diretamente com `GET /notifications` usando notifier token read-only;
- token fica apenas no contexto da extensão/background, nunca na página;
- default OFF;
- uma rota nunca envia wake de projeto A para a conversa de projeto B;
- mudar/fechar a conversa invalida somente aquela rota;
- a rota acompanha a aba: se o Chrome trocar o id (aba descartada), ela muda para o id novo só se for a mesma conversa; depois de reiniciar o Chrome, ela se religa só quando há exatamente uma aba aberta no mesmo caminho de conversa (nunca por título, proximidade ou chat novo); sem isso nada é enviado e a pessoa registra de novo;
- a aba atendida fica fora do descarte automático (`autoDiscardable: false`); se mesmo assim estiver descartada, é recarregada e o aviso vai na rodada seguinte, sem contar como falha;
- HTTP ou HTTPS seguem o endpoint NOMOS realmente implantado; TLS não é dependência inventada desta arquitetura;
- o release deve produzir um artefato instalável da extensão contendo `manifest`, popup, scripts e assets necessários.

#### Credenciais e provisioning

- `notifier_tokens`: uma credencial por agente, read-only e revogável;
- `POST /api/v1/agents/:id/notifier-token` cria; `DELETE` revoga;
- notifier token não chama `/mcp`; MCP token não chama `/notifications`;
- UI/NomosApi devem oferecer criação/revogação para evitar provisioning manual por banco/script;
- o token é mostrado uma vez e nunca retornado novamente.

#### Durabilidade e recovery

A notificação deve existir de forma recuperável para **todo caminho que estabelece sucesso real de uma transição**, incluindo:

- sucesso normal;
- `reconcile()` que prova um `UNCERTAIN` como sucedido;
- resolução humana `succeeded` quando aplicável;
- promoção automática de Story quando isso transfere a ação para outro ator.

Não é exigido distributed transaction nem exactly-once. O requisito é mais simples: **um sucesso comprovado não pode deixar um handoff permanentemente sem ponteiro, e o repair não pode criar duplicatas semânticas.**

#### Reuso e descarte do legado

Reaproveitar somente:

- pointer-only;
- at-least-once + releitura autoritativa;
- exact-session discovery + `SendMessage` no Claude;
- lógica de injeção/testes maduros do Chrome;
- cooldown/backoff e diagnósticos sanitizados mínimos.

Descartar após o cutover provado:

- ledger JSONL;
- relay HTTP separado;
- texto livre Claude↔GPT;
- mailbox/history paralelo;
- single target global;
- compatibilidade com mecanismos que não fazem parte do produto atual;
- código morto ou duplicado dos repositórios legados.

#### Sequência de implementação

A arquitetura durável não mantém backlog de implementação nesta seção. Os gaps atuais de wake/notificações e sua ordem vivem no Taiga; a Knowledge Base registra apenas o que pode ser usado agora e o fallback operacional.

---

## 14. Defaults e templates

Os Templates (contratos de seções de artifacts e descrições, identificados por `id` + `version`) vivem somente no banco; o repositório não tem arquivos de template. A semente que os acompanha é a lista da migração `0022`, lida também por `scripts/generate-templates.ts` junto de `defaults/` (bootstrap JSON) para os dados de demonstração e o workflow padrão; não há leitura de filesystem em runtime.

Cada versão publicada em `template_versions` guarda `body`, `field_rules` e `agent_instructions` (texto opcional; `NULL` significa histórico desconhecido e string vazia significa instruções explicitamente vazias). A migração aditiva `0027_templates_agent_instructions.sql` recupera as instruções históricas somente quando `id`, tipo, versão, corpo e regras coincidem exatamente com os 21 registros de origem verificados; não altera versões personalizadas nem ressuscita versões apagadas. O gerador de templates e o mock usam a mesma recuperação condicionada. O texto de instruções ao agente nunca é gravado no artefato ou na descrição escrita.

Na página Templates, **Template Settings** (fechado inicialmente) separa identidade imutável (`id`, tipo, versão), regra de cada seção (`required`, `required_allow_none`, `optional`) e instruções gerais ao agente; **Template Text** edita o corpo. Os blocos da página começam todos fechados. A versão antiga é somente leitura. A publicação cria versão nova; mudar apenas regras ou instruções também constitui mudança. Regras são derivadas do texto por nome exato da seção, com instruções por seção derivadas do corpo; seções removidas perdem a regra e novas recebem `required_allow_none` por padrão. `Execution Type`, quando presente em template de descrição, permanece `required`. Nomes `constructor`/`toString` são tratados como chaves próprias, não propriedades herdadas; novos templates recusam `__proto__`.

No Workflow, a referência persistida continua sendo somente `templateId` + `version`; a hidratação usa essa versão exata, inclusive suas regras e instruções ao agente. Uma `WorkflowVersion` ativada guarda o modelo resolvido daquela versão; mudar a biblioteca não altera workflows ativos. A validação de artifacts segue `required` (não aceita `None`), `required_allow_none` (aceita `None`) e `optional` (pode omitir); a escrita inclui somente as seções efetivamente fornecidas. Modelos legados sem regras preservam a compatibilidade anterior. `nomos_get_transitions`, `nomos_get_task_context` e o inspector expõem instruções ao autor separadamente do texto escrito.

### 14.0 Um único modelo de Workflow e o Workflow padrão

**Workflow é o único dono do desenho do processo.** Não existe um segundo workflow dentro de Project Template, nem matriz paralela de transitions/receivers em Config. States, Transitions, Guards, Effects, receivers, Artifact Models e limites pertencem ao `WorkflowDocument` e são editados no Workflow Editor. O Card Contract (descrição por tipo de item) é escolhido na página Templates e vale para a instalação; `cardSections` em documentos antigos é ignorado.

Um `WorkflowVersion` elegível pode ser explicitamente designado como **Default para novos projetos**. Essa designação é configuração separada da versão imutável: marcar/desmarcar default não altera o documento da versão. Ao criar um projeto pelo default, NOMOS copia o `WorkflowDocument` selecionado para o novo projeto e materializa no Connector as estruturas necessárias.

Alterar o padrão exige criar/editar uma nova versão de Workflow e escolhê-la explicitamente como Default. Projetos existentes **nunca** mudam silenciosamente quando o default muda. Configuração de provisionamento que não é semântica de workflow (por exemplo contas/login de atores quando aplicável) permanece fora do `WorkflowDocument`.

Para **Tasks e Stories governadas**, a coluna/status do Connector também tem um único dono: o `State` do Workflow. Nome, ordem, terminal/active, posição no grafo e metadata visual necessária à materialização (incluindo cor) pertencem ao State. `connectorStatus` é apenas o binding específico do projeto depois que a coluna existe no Connector; nunca é uma segunda definição. Ao criar projeto a partir do Workflow default, NOMOS materializa/mapeia as colunas de Task/Story a partir desses States. Não existe lista paralela editável de Task/Story statuses em Project Template.

Defaults de provisionamento que ainda não são governados por Workflow — por exemplo módulos, Epic/Issue statuses, tipos, prioridades e severidades — podem permanecer fora dele até existir caso real para trazê-los ao grafo.


Pode existir um **Preset de Provisionamento** oficial, por exemplo "Software Engineering — Agentic", mas ele não contém um segundo Workflow. O preset é versionado e referencia explicitamente um `WorkflowVersion` elegível/default para materializar Tasks/Stories.

O Preset de Provisionamento pode trazer apenas configuração que não pertence ao Workflow, por exemplo:

- módulos habilitados do Connector;
- status de Epic/Issue enquanto esses tipos não forem governados pelo Workflow;
- tipos de Issue, prioridades e severidades;
- defaults de membership/atores que sejam realmente de provisionamento.

Na criação de projeto, NOMOS combina **um Preset de Provisionamento + um WorkflowVersion referenciado**. O Workflow materializa/mapeia Task/Story States; o preset materializa os demais atributos. Não há cópia concorrente de State/Transition/receiver/artifact/card contract no preset.

Regras:

- preset e Workflow são versionados separadamente por responsabilidade;
- o preset referencia a versão do Workflow, não a duplica;
- mudança futura de preset ou Workflow default não altera silenciosamente projeto existente;
- usuário pode adaptar o Workflow por projeto criando nova versão local;
- bindings do Connector registram IDs reais e drift, nunca viram definição concorrente;
- invariantes técnicas continuam obrigatórias.

---

### Descrições de Task e Story

**Dono do template de descrição por tipo de item:** a biblioteca de Templates (`template_versions`, e `card_templates` para a escolha de cada tipo, feita na página Templates). Vale só para **Story e Task**; o `WorkflowDocument`, o Project Template e o Connector não guardam outra lista. A escolha para Epic e Issue existe no formato e na tela, mas nenhuma escrita a exige.

Toda escrita de descrição por Task ou Story (`create` e `update` que enviam `description`) é validada por `@nomos/shared` (`descriptionProblem`) contra a versão mais nova do template escolhido, **antes** da chamada ao Taiga. As seções são linhas de título em negrito fora de blocos cercados, únicas e na ordem do contrato; `required` exige corpo não vazio diferente de `None`, `required_allow_none` exige corpo não vazio mas aceita `None`, `optional` pode ser omitida e, se presente, não pode estar vazia. Descrição vazia (ou só com espaços) é aceita somente quando todas as seções são `optional`. Se houver `Execution Type` na descrição de Task, seu valor deve ser um enum válido. Texto prévio, seção desconhecida, duplicada, fora de ordem ou vazia é recusado sem reescrita. Sem template escolhido, não se aplica esse contrato; update sem `description` não altera o card. A ferramenta MCP anuncia requisitos e instruções ao autor; `nomos_get_card_contract` e o contexto expõem os dados sem inseri-los no texto do card. Bulk create de Task/Story permanece recusado.

### 14.1 Versões de Workflow e de Template

Workflows e Templates usam o mesmo número `MAJOR.MINOR.PATCH`, com um só dono em `@nomos/shared` (`version.ts`: formato, comparação e próximo número). Um número novo é sempre maior que o último publicado.

- **Workflow.** Uma versão nasce `draft` (editável; só o formato do documento é conferido ao salvar). **Publicar** valida o documento (`validateWorkflow`, sobre o Connector e os atores do projeto), recusa a lista de erros e, se passar, dá o número: o documento não muda mais, a não ser a versão em vigor pelo Edit (seção 8.3). **Pôr em vigor** é outro passo, confere de novo e arquiva a anterior; um draft ativado direto recebe o próximo minor. Só uma versão que deixou de ser draft pode ser o Default de novos projetos.
- **Template.** Cada publicação é uma versão que não se edita na biblioteca (mesmo id, número maior, nome único sem diferenciar maiúsculas). Não há draft nem "em vigor": o contrato de card usa a versão mais nova, e o Workflow copia o Artifact Model para o draft (seção 6.3).

### 14.2 Apagar Templates e versões de Workflow

Apagar é apagar: as linhas saem do banco, sem marca de exclusão. A tela sempre pede confirmação. O número de uma versão de Workflow apagada nunca volta; a auditoria não é tocada e continua legível.

- **Template.** Apaga-se uma versão ou o template inteiro (`DELETE /templates/:id` e `/templates/:id/versions/:version`). O que está em uso (`GET /template-usage`) exige substituto no corpo (`replacement`), aplicado também à versão em vigor; assim o último de um tipo em uso não se apaga. Sem uso, a biblioteca pode ficar vazia, e o que foi apagado não volta sozinho.
- **Referência.** O workflow gravado guarda `templateId` e `version`; nome, seções, regras e "inicia rodada" são lidos da biblioteca. Só um conteúdo que não existe na biblioteca fica escrito no documento.
- **Nome.** O nome identifica o template, não a versão: renomear (`PATCH /templates/:id/name`) grava o nome em todas as versões, sem publicar versão nova; nome em uso por outro template ou nome já mudado por outra pessoa é recusado.
- **Gravando.** Tudo que o NOMOS grava aparece num único aviso no topo (`Saving…`); não há aviso de sucesso em outro lugar, só o de falha.
- **Retenção.** O apagado fica em `deleted_items` pelos dias de `retention` (5 de início; 0 apaga na hora), com Restore (`/retention`, `/deleted-items/:key/restore`). Uma rotina de hora em hora elimina o vencido. Restore não refaz a substituição.
- **Versão de Workflow.** Rascunho, publicada ou arquivada (`DELETE .../workflow-versions/:n`, MCP `nomos_delete_version`), com o registro de ativação dela. Recusado para a versão em vigor, para o Default de novos projetos e para a única versão do projeto.

## 15. Segurança e boundaries

### 15.1 Enforcement boundary

NOMOS governa operações que passam pelo NOMOS.

Se alguém possui credencial direta para editar Taiga fora dele, pode contornar o Engine.

Não fingir enforcement universal.

### 15.2 UI

Browser não decide autorização.

UI envia intenção; backend valida tudo.

### 15.3 Connector

Connector não oferece "raw HTTP arbitrary request" como escape hatch comum.

Caso seja necessário acesso administrativo extraordinário, ele deve ter capability/tool explícita e auditável.

### 15.4 Segurança proporcional

O threat model inicial é pragmático: impedir uso não autorizado do NOMOS, vazamento acidental de secrets, bypass involuntário das regras e mutações críticas sem validação suficiente.

O v1 **não** deve introduzir mecanismos de segurança para ameaças exóticas sem evidência concreta.

Pergunta obrigatória para qualquer mecanismo novo:

> Qual ameaça plausível deste sistema ele mitiga agora, e qual é a correção mínima suficiente?

Se não houver resposta concreta, fica fora do v1.

### 15.5 Secrets

Secrets ficam fora do repositório público e do workflow document.

Projeto público e private root continuam separados conceitualmente:

```text
nomos/          # código, migrations, docs, prototype
nomos-private/  # credenciais, configuração privada, dados persistentes/ops
```

A localização física final é decisão de deploy posterior.

Credenciais de produto são administradas pela UI sempre que o NOMOS pode possuí-las com segurança; configuração operacional de arquivo tem **um único dono físico**: `nomos-private/.env`.

- túnel MCP: como no REACH, produção sempre sobe `nomos`, `nomos-postgres` e `nomos-tunnel`. O host guarda `<dados>/bin/tunnel-client` e `<dados>/tunnel/` (`tunnel-client.yaml` e as credenciais), colocados uma vez; o deploy só passa com o túnel pronto. Só o staging declara `--tunnel off`, na esteira;
- token MCP de um agente: criado em Config e mostrado uma vez; o banco guarda só o hash. Quando um cliente externo precisa reusar o valor em runtime (GPT/Claude/tunnel), a única cópia file-backed permitida fica em `nomos-private/.env`;
- a identidade é presa ao caminho, nunca escolhida por quem chama: cada entrada local usa um só token, e o túnel de um agente impõe o `Authorization` dele, ignorando o que o chamador enviar. Isso cobre o engano e a troca pelo caminho normal; quem administra o host (root ou equivalente) lê as credenciais e é infraestrutura confiável, não há isolamento contra ele;
- senha que o NOMOS usa para entrar em outro sistema (Taiga): fica cifrada no banco com `NOMOS_SECRET_KEY`; não volta para `.env`;
- senha do PostgreSQL, `DATABASE_URL`, `NOMOS_SECRET_KEY`, credenciais do tunnel-client e configuração privada de publicação que realmente precisem de arquivo vivem no mesmo `nomos-private/.env`, com nomes explícitos por ambiente quando necessário;
- não existem `runtime/*.env`, `config/*.env`, `.env.staging`, `.env.prod` ou arquivos por agente. Launchers/deploy recebem somente as variáveis que consomem, derivadas desse arquivo canônico;
- mover um valor para o banco elimina sua cópia file-backed assim que todos os consumidores migram.

O `.env` é `0600`, nunca entra em Git, nunca é impresso e não é uma segunda configuração de produto: ele contém somente bootstrap/secrets que não podem ser derivados do banco.

**Futuro (pedido do André em 2026-12-12): autorização OAuth do MCP.** O agente pede acesso, o NOMOS abre a tela e a pessoa clica em Aprovar, sem token para copiar. Exige login de pessoa na UI. Fica fora até ser pedido.

---

## 15.5A Configuração operacional e hardcodes

Valores que podem mudar por ambiente, host, projeto, ator, credencial, endpoint ou deployment **não pertencem ao código**. Cada responsabilidade de configuração tem um único owner.

Para o runtime privado do NOMOS:

- `nomos-private/.env` é o único arquivo canônico de bootstrap/configuração privada que precisa existir em arquivo;
- código e helpers consomem configuração por um loader/owner pequeno e tipado, com validação fail-fast;
- endpoints reais, IPs/hosts, project UUIDs, actor identities, model defaults e credentials não ficam hardcoded em tooling operacional;
- valores de produto que o NOMOS já possui no banco continuam no banco; não são copiados para `.env`;
- secrets nunca entram em Git, logs, cards ou artefatos de validação;
- constantes de protocolo/domínio e fixtures explícitas de teste podem permanecer literais quando não representam configuração operacional.

KISS/YAGNI: isso não autoriza um framework de configuração, hierarquia YAML ou DI container. O objetivo é **um owner, um caminho de leitura e zero segunda verdade**.

## 15.6 Verificação de efeitos externos

Uma chamada externa retornar sucesso não prova necessariamente que o estado desejado foi aplicado.

Effects críticos devem produzir **evidência mínima confiável suficiente** para concluir o resultado. Uma resposta inequívoca da própria operação pode bastar; GET/readback separado não é obrigatório por cerimônia.

Readback/postcondition adicional é exigido quando:

- a resposta externa é ambígua ou houve timeout;
- o backend não devolve o estado resultante;
- existe risco concreto de a API aceitar sem aplicar;
- retry incorreto pode duplicar efeito;
- recovery precisa determinar se o efeito ocorreu.

Quando houver leitura barata e confiável, ela pode servir como postcondition verificável. Para operações triviais e naturalmente idempotentes, evitar ceremony desnecessária.

---

## 16. Observabilidade e auditabilidade

Toda execução governada deve permitir reconstruir:

- request/correlation ID;
- principal;
- projeto;
- Connector;
- work item;
- state origem/destino;
- versão do workflow;
- Guards;
- Effects;
- resultado;
- erro;
- evidência externa;
- recovery posterior.

Logs não substituem audit tables.

Dados sensíveis não devem ser despejados por DEBUG.

---

## 17. Invariantes de CI/CD

A implementação detalhada de CI/CD segue a documentação canônica do GitLab MCP e o `.gitlab-ci.yml` executável. A arquitetura do NOMOS preserva somente estes invariantes:

1. lint bloqueante;
2. typecheck bloqueante;
3. testes unitários/integrados em grupos paralelos;
4. PostgreSQL real em container para testes DB;
5. public-surface/release/package checks;
6. build de release somente após gates verdes;
7. release identificado pelo SHA efetivamente testado;
8. tag de sucesso/falha ligada ao commit testado;
9. publicação para espelho/GitHub somente após pipeline verde;
10. secrets fora do repo;
11. deploy nunca publica commit diferente do validado.

Os nomes e scripts podem mudar; os invariantes não.

### 17.1 Fluxo Git/CI dogfood durante a transição

Enquanto `packages/git` e o Client/Runner ainda não executam Git de forma tipada, quem faz cada etapa é definido pelo Workflow e pela atribuição do card, nunca pelo nome do agente:

1. quem implementa não faz commit, branch, merge ou push: entrega as mudanças, os testes focados e a lista de arquivos no Handoff;
2. exceções: ordem do Product Owner, ou necessidade real de rodar a suíte completa no GitLab ou de provar algo no staging E2E (branch `staging`);
3. quem valida integra: branch de trabalho, merge request para `main` com `--no-ff`, uma entrega por vez; a suíte completa roda no GitLab, nunca localmente;
4. só `main` cria versão, tag e deploy; nenhum agente cria tag manual como atalho;
5. `Done` só depois da pipeline verde e da mudança vista em produção;
6. worktree é exceção para concorrência real de checkout.

### 17.2 Tooling transitório

`nomos-private` não tem mais `tools/`, `runtime/` nem `audits/` rastreados: só `.env`, `README.md` e a chave de publicação em `credentials/github`. Um script operacional em `.mjs` só é permitido como tooling de transição/dogfood e não define a arquitetura alvo.

Quando um helper passa a ser parte permanente do produto ou do fluxo governado, deve migrar para capability/runner tipado em TypeScript, com owner, contrato e testes claros. Helpers temporários devem ser removidos quando sua função for absorvida. Não criar uma camada permanente de automação paralela em `.mjs`.

---

### Branch `staging`: testar no servidor sem produção

- `staging` é protegida, com *force push* liberado. Push nela roda a esteira até o E2E do staging; nunca gera release tag, publicação no GitHub, deploy de produção nem rollback. Nas demais branches o push só valida.
- Usar: `git push --force origin <branch>:staging` (a branch precisa partir da `main` atualizada). Se aquele commit já passou nos testes, eles não repetem.
- Correção feita direto na `staging` volta por MR para a branch de origem, sem "delete source branch", antes de sobrescrever a `staging` de novo.
- A `staging` usa as mesmas chaves da `main`: quem integra revisa antes qualquer mudança em `.gitlab-ci.yml`, `scripts/git-ci` ou `deploy/prod`.
- O banco do staging é persistente. Migration testada que não vá para a `main`: rodar o job manual `Reset Staging` e depois repetir `Deploy Staging`.

## 18. Estado da migração e composition root atual

A migração estrutural para NOMOS já ocorreu. O produto atual usa um composition root pequeno em `packages/server/src/compose.ts`, que liga PostgreSQL, migrations, settings/login do Connector, Taiga Connector, use cases e a mesma superfície MCP sobre HTTP/stdio. Código e testes permanecem a autoridade da implementação concreta.

A regra durável da migração continua sendo **reuso seletivo, sem rewrite cego e sem preservar arquitetura legada por inércia**. Capabilities Taiga, identidade, readback, admission, journal/recovery e testes só pertencem ao NOMOS quando expressos nos contratos atuais. Conceitos legados sem driver real permanecem fora do Core.

### Matar como conceito normativo

- matriz exaustiva 49/64 combinações;
- status canônicos globais;
- `other(actor)`;
- regras GPT/Claude fixas;
- policy baseada em strings de status;
- ideia de que cada projeto precisa representar todos os pares possíveis;
- "Taiga MCP" como identidade do produto.

### Preservar no Git histórico, não nos docs ativos

Tudo que for deletado continua recuperável no histórico até eventual decisão explícita de recriar o repositório.

---

## 18A. Workspace modular, Client/Runner e Git Capability

O NOMOS adota um **modular monolith no server + runner local**:

```text
packages/
├── server/
├── client/
├── ui/
├── git/
└── shared/
```

### Responsabilidades

- `server`: Engine, admission, MCP/API, workflow, Pill orchestration, persistence e resolução da configuração canônica;
- `client`: runner local; executa comandos já autorizados/resolvidos e não mantém regra de projeto;
- `ui`: aplicação web real do produto;
- `git`: capability coesa de Git — contratos tipados, validação mecânica/planner e executor seguro reutilizado pelo client; **não** armazena regras/configuração de projeto;
- `shared`: somente contratos realmente transversais da plataforma; não é depósito genérico de lógica de domínio.

Git **não** é um serviço separado no desenho alvo e não pertence ao Engine. O Git é uma capability modular:

```text
Transition / Effect
    ↓
Git operation tipada
    ↓
NOMOS Client/Runner
    ↓
workspace Git local
```

O server nunca envia shell arbitrário. Operações iniciais candidatas: `Git.CreateBranch`, `Git.EnsureBranch`, `Git.Commit`, `Git.Push`, `Git.Merge`, `Git.DeleteBranch`. Cada operação possui schema fechado, validação e evidence tipada.

`packages/git` é uma biblioteca/capability interna, não uma autoridade de configuração. O `server` decide **quando** e **com quais parâmetros resolvidos** uma operação Git será executada; o `client` delega a execução mecânica ao package Git.

### Fonte canônica única por tipo de dado

NOMOS proíbe duas fontes autoritativas para o mesmo dado. O ownership canônico é explícito:

| Dado | Fonte canônica | Não pode virar autoridade |
|---|---|---|
| estado/ordem atual de Task/Story/Sprint e configuração viva materializada no projeto do Connector | Connector/backend operacional (Taiga no v1) | PostgreSQL NOMOS, client, cache |
| definição de Workflow: States de Task/Story, Transitions, Guards/Effects, Artifact Models, limits e metadata visual | `WorkflowVersion` no NOMOS server/PostgreSQL | Project Provisioning Preset, MCP, client, Taiga custom fields |
| binding Workflow State → status/atributo real do Connector para um projeto | `ConnectorBindingVersion` no NOMOS server/PostgreSQL | Workflow State como `status_id`, preset, client cache |
| atores/permissões/default actor do projeto (por tipo de item e, para Task, por Execution Type: Implementation, Investigation, Documentation, Operation) | diretório de atores do projeto no NOMOS server/PostgreSQL (`defaults`, `executionDefaults`) | WorkflowDocument, client, Connector como policy; a Task declara o tipo na seção `Execution Type` do card (`task-description` 1.1.0) |
| defaults de nascimento não governados por Workflow (módulos, Epic/Issue attrs etc.) | Project Provisioning Preset versionado no NOMOS | WorkflowDocument, Connector live state |
| identidade Git, branches, commits, refs | repositório Git | PostgreSQL NOMOS, client cache |
| catálogo/versionamento de código das Pills/capabilities | código/release NOMOS | config de projeto |
| execução local temporária | client/runner, apenas durante a chamada | qualquer persistência autoritativa local |

MCP é **transporte**, não storage de regra. O client é **executor**, não replica configuração. Caches locais, se algum dia existirem, são descartáveis e nunca autoritativos.

### Inputs completos antes da execução

Uma Transition deve declarar os inputs exigidos por seus Effects. O contexto entregue ao agente inclui esses requisitos **antes** da execução. NOMOS deriva automaticamente tudo que for determinístico (project/story/task/actor, branch conventions, merge strategy, templates). O agente fornece somente valores não deriváveis.

Para execução de código, o **Execution Packet** da rodada inclui ou referencia, quando aplicável: repository, branch, worktree/workspace, base revision, actor, model/effort policy, dependencies, files/interfaces, invariants, focused gates, prohibited actions, evidence expected e stop condition. Valores deriváveis (por exemplo convenção de branch/worktree) são materializados pelo NOMOS; não são inventados em prompt livre.

Esses requisitos **não vivem no schema estático do MCP** e não são duplicados no client. São derivados em runtime pelo server a partir da configuração/revision canônica do projeto. A resposta normal de contexto/next-action do item inclui um `TransitionContract` efêmero com, no mínimo:

```text
transition_id
configuration_revision
required_inputs[]
resolved_inputs{}
effects_summary[]
```

O agente recebe esse contrato no fluxo normal de leitura/seleção e faz uma única chamada de execução. O comando de execução é genérico; a variação por projeto fica no server, não no MCP.

Depois da autorização, o server materializa um `ExecutionPlan` imutável com todas as operações/inputs resolvidos. O client recebe esse plano, valida schema/compatibilidade e executa; não consulta regras de projeto e não pede parâmetros ao agente.

A chamada de execução valida o payload completo antes do primeiro side effect. Não existe fluxo "execute → faltou parâmetro → pergunte de novo" como comportamento normal.

Templates Git (commit/branch/merge quando necessários) são oficiais, versionados e pertencem ao produto/configuração, nunca ao prompt livre do agente.

### KISS/YAGNI

Não criar uma cópia de um serviço Git separado. Criar `packages/git` como capability interna coesa é permitido e aprovado; ele não possui DB/configuração própria. Não criar serviço remoto adicional, protocolo de receipts próprio ou segunda camada de autenticação sem driver real. Se no futuro houver necessidade operacional concreta de separar o executor Git, a fronteira tipada permite extração posterior.

---

## 18B. UI real primeiro, Mock Adapter e vertical slices

A UI executável criada nesta fase é **a UI do produto**, inicialmente ligada a um Mock Adapter. Ela não será reimplementada a partir de screenshots.

Após aprovação do comportamento:

1. manter componentes canônicos;
2. trocar mock por adapters/APIs reais slice a slice;
3. implementar apenas persistência/Core exigidos pela slice atual;
4. manter testes de contrato/visual dos componentes.

**Mock não é autoridade de capability.** `MockApi` só pode oferecer operações representadas pelo contrato real da aplicação para a slice corrente. Sucesso exclusivo no mock nunca satisfaz Definition of Done; qualquer ação exposta pela UI real precisa ter caminho real de use case + adapter/server correspondente.

Componentes com responsabilidade única incluem, no mínimo: `StateNode`, `TransitionEdge`, `GraphLayout`, `Inspector`, `Pill`, `WorkflowGraph`. Layout/routing de edges não deve contaminar lógica de State/Transition.

---

## 19. Repositório e histórico Git

O cutover para o repositório NOMOS já ocorreu. A arquitetura atual assume repositório público `nomos`, repositório privado separado para secrets/configuração operacional e histórico Git preservado como evidência. Não há novo reset/recriação sem driver concreto e ADR explícito.

Resíduos legados só são removidos depois de prova de não uso; histórico não é reescrito por estética.

---

## 20. Evolução da UI

A UI executável é a superfície real do produto. Evolução segue vertical slices: manter componentes canônicos, adicionar use case/backend real, manter mocks apenas como adapter de teste e provar comportamento por testes adequados. Screenshots/mockups são documentação derivada.

Não existe fase futura obrigatória de 'protótipo antes do backend'; essa decisão histórica foi superada pela UI real já existente.

## 21. Primeira experiência dogfood

O dogfood começa quando o próprio trabalho do NOMOS deixa de depender de listas paralelas em Markdown. A partir da consolidação operacional:

> **Taiga é a verdade operacional do trabalho; `architecture.md` é a verdade arquitetural durável; código/testes são a verdade da implementação.**

```mermaid
flowchart LR
  PO[Product Owner] -->|decisão real| T[Taiga: Epic / Story / Task]
  P[Agente atribuído ao planejamento] -->|Blueprint| T
  T -->|Blueprint + assignment| C[Agente atribuído à implementação]
  C -->|implementa + Handoff| T
  T -->|Validation| V[Agente atribuído à validação]
  V -->|Approval / Correction| T
  T -->|current work state| N[NOMOS Engine]
  A[architecture.md] -->|invariantes e boundaries| P
  A --> C
  R[repo + tests + CI] -->|evidência de implementação| T
```

### Loop automático mínimo

```mermaid
flowchart LR
    E["NOMOS Engine"] -->|transition confirmed| J[("Journal + durable pointer")]
    J --> I["Actor inbox"]
    I --> W["Wake transport"]
    W --> A["Assigned agent"]
    A -->|re-read authoritative context| N["NOMOS + Taiga"]
    N --> X["Execute / validate"]
    X -->|governed transition| E
    U["UNCERTAIN / Human Decision"] -. stop, no blind retry .-> A
```

O pointer é durável; o transporte pode repetir. O agente nunca executa a partir do texto do wake-up: sempre relê estado, owner, round/artifact e transições permitidas.


Regras operacionais:

1. backlog, ordem, dependências, status, responsáveis e evidência de execução vivem em Taiga;
2. `architecture.md` guarda somente decisões duráveis, invariantes, boundaries e diagramas — nunca `NEXT`, checklist de trabalho ou status corrente;
3. auditorias, inventories, migration plans e parity baselines temporários são consumidos: cada decisão durável vai para `architecture.md`, cada ação sobrevivente vira card e o arquivo temporário é removido;
4. Connector direto é permitido para CRUD administrativo; mudança de propriedade governada passa pelo Engine;
5. Human Decision recebe somente uma pergunta que realmente exige o Product Owner. Bloqueio técnico, falta de implementação e validação pertencem aos estados normais; o Product Owner executa a saída por uma superfície humana governada do NOMOS, usando o mesmo Engine/guards/artifacts/effects dos agentes. Uma alteração direta no Taiga pode existir como intervenção administrativa externa, mas não satisfaz a transição governada porque não produz os artifacts/effects do NOMOS;
   - Superfície humana (transitória, sem login): `GET|POST /api/v1/projects/:id/items/:item/transitions` chama `executions.transitions`/`execute`, o único Engine. O ator é resolvido no servidor: exatamente uma pessoa do diretório com `execute` e `administrator`; zero ou várias recusam com `ambiguous-human-identity`. Um ator enviado pelo navegador nunca tem efeito. A fronteira de confiança é o canal admin existente (`NOMOS_ADMIN_ALLOW_FROM` e mesma origem). Válida só enquanto um humano administra o projeto; vários humanos exigem login real antes de manter ativa a execução governada de pessoa. O MCP continua recusando atores pessoa. A UI mostra o formulário (seções do artifact) no Overview, em "Move a Task".
6. várias Tasks independentes podem estar em execução até `maxActiveTasks`; o limite pertence à versão ativa do workflow e paralelismo nunca substitui dependências explícitas;
7. nenhum papel pertence a um agente pelo nome: o Workflow e a atribuição do card definem quem pesquisa, escreve o Blueprint, implementa, valida e fecha, e os papéis podem ser trocados sem mudar esta arquitetura;
8. implementação de comportamento testável segue TDD. Antes de `To Do -> In Progress` — e também antes de uma correção voltar de `Validation -> In Progress` — quem escreve o Blueprint consulta o RAG global, sem filtro de coleção, sobre TDD/test design aplicável à Task concreta e grava no Blueprint as conclusões úteis e o plano de testes: nível(s) de teste, comportamento provado, primeiro RED e falha esperada, boundaries/edge cases, doubles necessários e comandos focados. O executor então escreve/ajusta primeiro o teste que expressa o contrato, observa RED pelo motivo esperado, implementa o mínimo para GREEN e só então refatora mantendo GREEN; o Execution Handoff registra RED/GREEN/REFACTOR e a verificação final. Testes preferem comportamento público/contratos, determinismo e o menor nível que dê confiança; mocks são mínimos e integração/E2E entra quando a boundary real exige. quem implementa não repete a pesquisa RAG por padrão: o Blueprint já deve ser suficiente; consulta adicional só ocorre se o próprio Blueprint pedir ou se surgir uma lacuna real de implementação. Não é obrigatório commitar o estado RED. Mudança sem comportamento executável pode declarar `N/A` com justificativa em vez de criar teste artificial;
9. só criar nova Pill/capability quando um caso real exigir.
10. administração do projeto é permissão configurada em Actors; Human Decision pertence ao Product Owner.
11. o fluxo é dinâmico: quando se confirma uma necessidade operacional real (Git, CI/CD, wake transport, config, auth, tooling ou outra capability), cria/ajusta imediatamente o card dono em Taiga em vez de carregar dívida implícita em conversa.
12. a instrução mínima ao executor é suficiente: **“Execute as tasks atribuídas a você.”** Tudo necessário para agir deve ser reidratável do card, estado vivo e artifact tipado atual.
13. `Request` é dúvida operacional entre atores do projeto, nunca substitui `Human Decision`. Quem abre escolhe o destinatário; a resposta retorna à identidade autenticada que abriu o Request. Pergunta, destinatário, autor e resposta ficam vinculados ao histórico tipado do próprio card; não existe tabela paralela de roteamento nem nome de agente hardcoded no workflow.
14. enquanto o wake-up E2E não estiver operacionalmente comprovado, polling explícito da inbox/cards é fallback aceitável. Depois do cutover, o transporte apenas acorda; o agente drena a inbox, relê o contexto autoritativo e marca os ponteiros consumidos como lidos.

O padrão é: Story representa um objetivo coerente; Task é a unidade executável; cada transição relevante carrega artefato tipado; assignee mostra quem age agora. O NOMOS **não** herda a Story final de engineering review nem qualquer cerimônia que não tenha driver atual.

---

## 22. Decisões convergidas e limites do v1

Ficam explicitamente fora do v1 por KISS/YAGNI:

- graph database / Apache AGE;
- Redis, Kafka, broker, filas e microserviços;
- saga genérica, compensação genérica, deduplicador externo e outbox genérico;
- field-level ACL e policy language;
- partial apply de mutações diretas;
- snapshots completos de binding em cada execução;
- estados persistidos `EXECUTING` / `VERIFYING`;
- `provisioning_intents`;
- `fresh_read` configurável por Guard;
- bypass de workflow para agentes;
- catálogo especulativo de pills;
- categoria arquitetural `best-effort`;
- mecanismos de segurança/confiabilidade sem ameaça concreta atual.

Riscos aceitos conscientemente:

- quem possui acesso direto ao backend externo pode contornar o NOMOS;
- pode existir pequena janela entre fresh read e write quando o backend não oferece conditional update;
- Effects `NO_RELIABLE_PROOF` podem exigir reconciliação humana/agente autorizado;
- propriedades governadas podem ser deliberadamente mais coarse no v1; overblocking seguro é preferível a ACL genérica.

Pontos de evolução guiados por necessidade real do dogfood:

- nomes físicos de schemas/tabelas;
- formato exato da metadata `mutates_properties`;
- representação física dos recovery modes;
- endpoints/tools de reconciliação;
- biblioteca de canvas/layout e framework frontend;
- primeiro catálogo concreto de pills;
- estratégia final de reset/preservação do Git;
- topologia final de PROD;
- eventual LangGraph/orquestrador agentic futuro.

---

## 23. Arquitetura em uma frase


> **NOMOS é um motor determinístico de governança de workflow: configura regras como grafo de states e transitions, mas não mantém uma máquina de estado operacional concorrente. O backend externo — no primeiro Connector, o Taiga — continua sendo a autoridade do estado e da ordenação reais; NOMOS governa elegibilidade e operações que passam pelo Engine/Connector.**
