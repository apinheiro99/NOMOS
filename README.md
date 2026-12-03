<div align="center">

# NOMOS

### Normative Orchestration & Methodology Organization System

**Deterministic workflow governance for humans and AI agents**

![Node.js](https://img.shields.io/badge/Node.js-24+-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-core-4169E1?logo=postgresql&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-agent_interface-6C5CE7)
![GitLab](https://img.shields.io/badge/GitLab-CI%2FCD-FC6D26?logo=gitlab&logoColor=white)

**NOMOS turns workflow rules into an explicit, versioned graph that humans and AI agents can inspect, simulate and execute — while external systems such as Taiga remain the operational source of truth.**

</div>

---

## Why NOMOS exists

Giving an AI agent CRUD access to a project-management API is easy.

Letting humans, GPT, Claude and future agents work inside the **same delivery methodology without hardcoding that methodology into every integration** is not.

Real workflows need answers to questions such as:

- Which transitions actually exist?
- What must be true before a transition is allowed?
- Which work item is eligible **right now**, after a human reorders the board?
- Which properties are governed and which native backend operations remain direct?
- What happens if an external write times out after it may already have succeeded?
- How can two agents compete for the same limited execution slot without creating a second queue?
- How can one project use GPT only while another uses GPT + Claude without branching application code?
- How can a new backend be added without rebuilding the governance model?

NOMOS makes those rules **explicit, deterministic, versioned and testable**.

---

## The core model

A workflow is a directed graph.

```mermaid
flowchart LR
    TODO[To Do] --> PROGRESS[In Progress]
    PROGRESS --> VALIDATION[Validation]
    VALIDATION --> DONE[Done]
    PROGRESS --> BLOCKED[Blocked]
```

- **State** = node.
- **Transition** = edge.
- **Guard** = condition that must pass before an edge may execute.
- **Effect** = official behavior that runs after authorization.
- **No edge** = **deny by default**.

No giant NxN permission matrix. No hidden fallback transition.

---

## What makes NOMOS different

### Taiga remains the operational truth

The first Connector is Taiga.

NOMOS does **not** clone Taiga's work-item state machine or maintain a competing queue.

> **Taiga is authoritative for operational state and ordering. NOMOS is authoritative for eligibility and governance of operations that pass through NOMOS.**

If a human reorders Tasks in Taiga, the next NOMOS eligibility decision sees the new order. If a human moves an item directly in Taiga, that external state wins.

### Governance without backend contamination

The Engine never needs to know that Taiga has `/tasks`, `/userstories`, status IDs or a particular REST shape.

The Connector translates. The Engine governs.

```mermaid
flowchart LR
    AGENT[Human / AI Agent]
    SURFACE[MCP / API]
    ADMISSION[Admission Boundary]
    ENGINE[NOMOS Engine]
    CONTRACT[Connector Contract]
    TAIGA[Taiga Connector]
    API[Taiga API]

    AGENT --> SURFACE --> ADMISSION
    ADMISSION -->|governed transition| ENGINE --> CONTRACT
    ADMISSION -->|admitted native operation| CONTRACT
    CONTRACT --> TAIGA --> API
```

The Connector declares capabilities and which properties an operation mutates. The admission boundary decides whether a direct operation is allowed against the active project's governed properties.

### LEGO, not arbitrary policy code

NOMOS does not turn workflow configuration into a scripting platform.

There is no generic `RunJavaScript`, `ExecuteShell`, `RunSQL` or arbitrary policy callback.

Instead, NOMOS uses official typed **pills**:

```text
GUARDS
  RequireOwner
  RequireArtifact
  RequireCIPass

EFFECTS
  AssignRole
  AddComment
  NotifyActor
```

Each pill has a stable ID, typed parameters, capability requirements, versioned implementation and tests.

**Configuration composes behavior. Configuration does not invent behavior.**

---

## Architecture

```mermaid
flowchart TB
    H[Humans]
    A[AI Agents]
    UI[NOMOS Visual UI]
    MCP[MCP / API]
    ADM[Admission Boundary]
    E[Workflow Engine]
    S[SelectionPolicy]
    J[Journal / Audit]
    C[Connector Contract]
    T[Taiga Connector]
    DB[(PostgreSQL)]
    TAIGA[(Taiga)]

    H --> UI
    A --> MCP
    UI --> ADM
    MCP --> ADM
    ADM --> E
    ADM --> C
    E --> S
    E --> J
    E --> C
    E --> DB
    S --> DB
    J --> DB
    C --> T --> TAIGA
```

### Deterministic Engine

The approved Core owns:

- workflow versions;
- states and transitions;
- activation;
- deny-by-default transition evaluation;
- Guards and Effects;
- project-scoped governed properties;
- SelectionPolicy;
- execution evidence, journal and audit;
- connector capability validation.

### SelectionPolicy

Eligibility is deliberately small and explainable:

```text
story_selection  = FIRST | LAST
task_selection   = FIRST | LAST
max_open_sprints = N | UNLIMITED
max_active_tasks = N | UNLIMITED
```

Selection is an observation of the **current Taiga state/order**, never a reservation.

### PostgreSQL, not distributed infrastructure theater

The approved v1 uses PostgreSQL for configuration, workflow versions, activation, audit, journal and concurrency coordination.

The architecture explicitly rejects speculative Redis, Kafka, event sourcing, distributed locks, generic saga engines and parallel work queues.

---

## Direct operations vs governed transitions

Not every useful action is a workflow transition.

An agent may need to create a project, write a wiki page or search Taiga directly.

```mermaid
sequenceDiagram
    participant A as Agent
    participant N as NOMOS Admission
    participant E as Engine
    participant C as Connector
    participant T as Taiga

    A->>N: operation
    alt direct and not governed
        N->>C: admitted native operation
        C->>T: Taiga API call
        T-->>A: result via NOMOS
    else governed transition
        N->>E: transition request
        E->>T: fresh state/order read
        E->>E: SelectionPolicy + Guards
        E->>C: authorized write
        C->>T: state mutation
        T-->>E: result/evidence
        E-->>A: decision/result
    end
```

This keeps native backend capabilities useful without allowing direct calls to bypass project governance.

---

## Reliability without a second orchestration platform

External APIs are not part of the same ACID transaction as NOMOS.

The design therefore uses a small execution journal:

```text
PENDING → SUCCEEDED
        → FAILED
        → UNCERTAIN
```

`UNCERTAIN` is never blindly retried.

For limit-sensitive transitions, NOMOS uses a **PostgreSQL session advisory lock per project** around fresh read → revalidation → first limit-relevant write. This coordinates NOMOS-originated concurrency without Redis or a persistent admission queue.

---

## Persistent identity on Taiga

The Taiga Connector preserves an already-proven UUIDv7 identity contract for:

- Task;
- User Story;
- Epic;
- Issue.

The reserved `UUID` custom attribute is MCP/NOMOS-owned and write-once through the managed path. Canonical references such as:

```text
Task 0190aaaa-0000-7000-8000-000000000874 (#874)
```

bind a stable UUID to the human-friendly Taiga reference and fail closed on mismatch, duplication or invalid identity.

---

## Visual workflow editor

NOMOS is designed to make methodology visible rather than burying it in code.

The approved UI model is:

```text
┌──────────────┬──────────────────────────────────┬─────────────────────┐
│   TOOLBOX    │              CANVAS              │      INSPECTOR      │
│              │                                  │                     │
│ States       │  [To Do] ───▶ [In Progress]     │ Transition          │
│ Guards       │                    │             │                     │
│ Effects      │                    ▼             │ Guards              │
│ Connectors   │              [Validation]        │  [Owner]            │
│              │                    │             │  [CI Pass]          │
│              │                    ▼             │                     │
│              │                 [Done]           │ Effects             │
│              │                                  │  [Notify]           │
└──────────────┴──────────────────────────────────┴─────────────────────┘
```

The UI will first be built as a **real executable HTML/CSS/JavaScript prototype**, not as a generated screenshot. Navigation, graph editing, inspector behavior, pills and simulation will be interactive/mock-backed. Screenshots will be captured only after the HTML contract is approved.

That prototype is intended to become implementation material, not disposable artwork.

---

## Current implementation status

NOMOS is now in active migration/implementation.

Already established:

- approved architecture after adversarial review;
- independent technical audit incorporated;
- new NOMOS MCP composition root, independent from the legacy policy/workflow bootstrap;
- pluggable Connector contract;
- Taiga client extracted into the NOMOS namespace;
- Taiga UUIDv7 identity subsystem extracted;
- canonical UUID/reference resolver extracted without the legacy workflow renderer;
- direct Taiga tool families already migrating with behavioral tests;
- feature branches run validation only;
- default-branch release flow is five stages: `validate → tag → release → publish → deploy`;
- release version + commit identity are injected into the deploy image contract.

Still being migrated before DOGFOOD-0:

- primary Taiga CRUD families;
- project/history/milestone separation from legacy policy hooks;
- minimal parity required for real NOMOS → Taiga use.

After DOGFOOD-0, the next major deliverable is the executable visual prototype, followed by the generic Core.

The canonical live checklist is [`docs/implementation-plan.md`](docs/implementation-plan.md).

---

## CI/CD contract

```mermaid
flowchart TD
    B[Feature branch push] --> V[Validate]
    V -->|green| CONT[Continue development / merge]

    M[Main push / merge] --> MV[Validate]
    MV --> T[Tag tested SHA]
    T --> R[Build release manifest]
    R --> P[Publish]
    P --> D[Deploy exact release identity]
```

Feature branches **validate only**. They do not create tags, releases, publications or deployments.

Only validated `main` progresses through release/deploy stages.

---

## Migration philosophy

The existing Taiga MCP codebase is treated as **source material, not architecture that must survive**.

Strong candidates for extraction:

- Taiga API client;
- native Taiga tools;
- UUIDv7 identity;
- canonical references;
- proven readback/error patterns;
- selected concurrency/recovery primitives when the new Core reaches that phase.

Strong candidates for replacement/removal:

- legacy `server.ts` / `http.ts` / `index.ts` composition;
- GPT/Claude-specific workflow logic;
- global canonical status assumptions;
- legacy policy runtime;
- continuation/notification/merge obligations unless real NOMOS dogfood proves they are needed.

KISS/YAGNI is binding.

---

## Repository layout during migration

```text
workspace/
├── taiga-mcp/          # temporary legacy source/reference
├── taiga-private/      # temporary legacy private runtime
├── nomos/              # active NOMOS implementation worktree
└── nomos-private/      # NOMOS private/persistent state
```

The final runtime will contain only NOMOS public code + NOMOS private/persistent state. Legacy directories disappear after parity, dogfood and cutover gates pass.

---

## Design principles

**Deterministic underneath, agentic above.**

**Taiga owns operational state/order; NOMOS owns eligibility/governance.**

**Explicit transitions, not implied permission.**

**Connectors translate. The Engine governs.**

**Configuration composes behavior; it does not invent behavior.**

**The UI configures. The backend decides.**

**Fresh external truth beats stale internal assumptions.**

**Fail closed where governance or identity is ambiguous.**

**KISS / YAGNI.**

---

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — canonical architecture and invariants.
- [`docs/implementation-plan.md`](docs/implementation-plan.md) — live execution guide/checklist for agents and humans.
- [`docs/connector-parity-baseline.md`](docs/connector-parity-baseline.md) — real 257-tool Taiga baseline used to prevent silent migration loss.

---

## Project name

**NOMOS — Normative Orchestration & Methodology Organization System**

The name reflects the product goal: govern execution of a methodology without binding that methodology to one tracker, one AI model or one integration.

---

## License

A final project license has not yet been selected. Until a license is added, all rights are reserved.
