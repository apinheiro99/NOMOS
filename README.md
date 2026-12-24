> **Installing with an AI agent** (Claude Code, Codex, Copilot CLI...)? There is a ready-made prompt: [copy and paste it](#install-with-an-ai-agent).

<div align="center">

<img src="docs/assets/logo.svg" alt="NOMOS logo" width="120" height="120">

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

## A governed transition, step by step

```mermaid
sequenceDiagram
    autonumber
    actor Agent as Human or AI agent
    participant API as MCP / API
    participant Engine as Workflow Engine
    participant Journal as Journal (PostgreSQL)
    participant Conn as Connector (Taiga)

    Agent->>API: move item to "Validation"
    API->>Engine: request transition
    Engine->>Engine: edge exists? guards pass?
    alt no edge or a guard fails
        Engine-->>Agent: denied (deny by default)
    else allowed
        Engine->>Journal: record PENDING
        Engine->>Conn: apply the effects
        Conn-->>Engine: result read back from the backend
        Engine->>Journal: SUCCEEDED / FAILED / UNCERTAIN
        Engine-->>Agent: outcome
    end
```

An ambiguous outcome is never guessed: a write that timed out is recorded as `UNCERTAIN` and reconciled against the backend's real state.

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> SUCCEEDED
    PENDING --> FAILED
    PENDING --> UNCERTAIN
    UNCERTAIN --> SUCCEEDED: backend confirms
    UNCERTAIN --> FAILED: backend denies
    SUCCEEDED --> [*]
    FAILED --> [*]
```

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

### Composable building blocks, not arbitrary policy code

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

The guard Artifact Required asks whoever moves a work item for a typed artifact (a model of the workflow, with named sections). NOMOS checks it and writes it as a comment of the work item in the same write that moves it.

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

### PostgreSQL as the single durable store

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

States are drawn on a canvas, Transitions connect them, and each Transition carries its Guards and Effects. Everything done by dragging can also be done with buttons and the keyboard.

![Workflow editor with a selected Transition](packages/ui/e2e/editor.spec.ts-snapshots/editor-1440-linux.png)

Simulation answers `ALLOW` or `DENY`, step by step, without writing anything.

![Simulation denying a move because the work item has no owner](packages/ui/e2e/editor.spec.ts-snapshots/simulation-1440-linux.png)

These images are the visual-regression snapshots of the test suite, so they always match the code. They show example data.

---

## Status

NOMOS is under active development. The architecture is approved and documented; the implementation proceeds in small vertical slices, each backed by tests.

| Area | State |
|---|---|
| Architecture and invariants | Approved ([`docs/architecture.md`](docs/architecture.md)) |
| MCP server with a pluggable Connector contract | Working |
| Taiga Connector (~244 tools, persistent UUIDv7 identity) | Working, behavior-tested |
| Web UI | Every screen working on demo data; real data arrives slice by slice |
| Workflow Engine, SelectionPolicy, journal on PostgreSQL | Designed, not yet built |
| Git capability | Contract designed, not yet built |

Live work, order and execution evidence live in the NOMOS project in Taiga; architecture and durable invariants live in [`docs/architecture.md`](docs/architecture.md).

---

## Running it

### Server install (one command)

On a Debian or Ubuntu host with `git`:

```bash
sudo ./install.sh
```

It installs Docker and Node when missing, builds the image from this checkout, starts NOMOS with its PostgreSQL and waits until the server reports ready. Running it again updates the installation, with a database backup first. The UI answers only on the machine itself (`http://127.0.0.1:8800`); to open it to a network, set `NOMOS_BIND` and `NOMOS_ADMIN_ALLOW_FROM` on the first install.

Everything private lives in `/projects/nomos-private`: reused when it exists, created with new random secrets when it does not. Back up that folder and you can rebuild the host.

### Install with an AI agent

```text
Install NOMOS from this repository on this machine.
1. Read README.md and install.sh before running anything.
2. Run: sudo ./install.sh
3. If /projects/nomos-private exists, reuse it: do not delete, overwrite or print its contents.
4. Check that http://127.0.0.1:8800/readyz answers and give me the address.
Never print passwords, keys or tokens. Ask me before changing anything outside this project.
```

Needs Node 26 or newer.

```bash
npm ci && npm run build
npm start                 # UI, API and MCP on http://127.0.0.1:8800
npm run start:stdio       # MCP over stdio
npm test                  # unit, contract, server and repository tests
npm run test:ui           # Playwright against the production build
```

With `DATABASE_URL` set, the server applies its PostgreSQL migrations before it opens the port; the UI then works on real projects. Without it, the UI opens with demo data. The database tests also need `DATABASE_URL` and are skipped without it. That includes `packages/ui/e2e/database.spec.ts`, which drives Workflow and Templates in the browser against a throwaway database (Taiga in memory); the other browser tests use demo data.

A new NOMOS opens in a short guide, with the same forms as Connectors, Config and Projects: connect Taiga, create the token of the first agent (the command to add NOMOS to Claude Code is shown with it), then create or import the first project. Nothing is stored about the guide: it reads what exists, so after leaving it continues at the first missing step, and it never appears once the three exist.

Connect your Taiga in the **Connectors** screen: NOMOS tests the address and the account, then stores them in its database. The password is never shown again. MCP over stdio uses the same login when it runs with the same `DATABASE_URL`.

**New project** can create the project in Taiga for you, from the project template: modules, statuses, colors, workflow, agents as members and the UUID attribute. The template ships with NOMOS, is stored in the database on the first start and is edited in **Projects**; changing it never changes a project that exists.

 [`.env.example`](.env.example) lists the settings needed to accept other machines.

---

## Delivery pipeline

A work branch only validates. `main` takes merge requests, reuses the validation of an identical tree, builds the image **once**, and takes that same digest through staging, E2E, release tag, GitHub and production. Every job runs on a runner with the tag `nomos`; no runner is installed on a host.

Tests run in a child pipeline ([`tools/ci/test-split.mjs`](tools/ci/test-split.mjs), tests listed in [`test-config.mjs`](tools/ci/test-config.mjs)): each file is timed, and the next pipeline uses as many shards as that work justifies. Without history, one shard.

```mermaid
flowchart LR
    V[Validate] --> B[Build image] --> S[Staging] --> E[Gate and E2E] --> T[Release tag] --> G[GitHub] --> P[Production]
    P -.-> RB[Manual rollback]
```

Each deploy ([`deploy/prod/deploy.ts`](deploy/prod/deploy.ts)) checks the host, takes a validated database backup, starts the candidate, and waits until `/readyz` reports its exact version and commit. If that does not happen, the previous image comes back by itself. Migrations only expand the schema, so the previous image always runs on it; restoring a backup is a human decision.

```bash
npm run test:rehearsal    # the whole deploy, failure and rollback cycle on local Docker
```

<details>
<summary>Setting up a host and GitLab</summary>

A new Debian host needs only a `deploy` user with the pipeline's public key and passwordless `sudo`. Every deploy first runs `deploy/prod/install-host.sh`, which installs Docker and Node when missing, installs this controller and, on an empty host, writes `server.conf` and `.env`.

Everything to keep is in one folder, `/projects/nomos-private` (`.env`, `server.conf`, `postgres/`, `webhooks/`, `state/`, `backups/`). To rebuild a host: restore that folder, then run the pipeline. Without it the host starts empty.

Whoever controls the pipeline controls the host, so protect `main` and the variables.

GitLab variables, all protected (`main` is a protected branch):

| Variable | Scope | Meaning |
|---|---|---|
| `NOMOS_ADMIN_ALLOW_FROM` | `staging`, `production` | Networks allowed to use the UI; used only to write the settings of an empty host. |
| `NOMOS_ALLOWED_HOSTS` | `production` | Host names browsers use; same use. |
| `STAGING_HOST`, `STAGING_KNOWN_HOSTS` (File) | instance | where staging is, pinned host key |
| `PROD_HOST`, `PROD_KNOWN_HOSTS` (File) | instance | the same for production; `PROD_HOST` turns the production jobs on |
| `DEPLOY_SSH_KEY_B64` (masked) | instance | key of the deploy user, base64 |
| `GITHUB_SSH_KEY_B64` (masked) | instance | publication key |
| `DEPLOY_USER`, `GITHUB_REPOSITORY` | project | deploy user and publication target |
| `PUBLISH_GITHUB` | all | `true` turns publication on |

The staging E2E installs a disposable Taiga beside the server, connects it in Connectors, imports one project, creates another from the template, activates both, and removes it. An administrator agent then changes a workflow and the actors and moves a Task through MCP, and an agent without the permission is refused.

</details>

---

## Repository layout

```text
packages/shared/      Contracts shared by server and UI (zod schemas, pure validation)
packages/server/      HTTP, MCP, Connectors and PostgreSQL helpers
packages/ui/          Web application (React), served by the server
docs/                 Canonical architecture and durable invariants
deploy/prod/          Image, Compose stack and deploy transaction
scripts/              CI gates, release and public-surface scan
tests/                CI, release, deploy and architecture tests
```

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
- [`docs/testing.md`](docs/testing.md) — test standard.
- [`docs/test-matrix.md`](docs/test-matrix.md) — what is proved, and where.

---

## Project name

**NOMOS — Normative Orchestration & Methodology Organization System**

The name reflects the product goal: govern execution of a methodology without binding that methodology to one tracker, one AI model or one integration.

---

## License

A final project license has not yet been selected. Until a license is added, all rights are reserved.

## Claude Code: `/nomos`

Wakes a chat when NOMOS has work for the agent. In NOMOS, open Notifications, press **Install in Claude Code** and paste the command in a terminal: it downloads the plugin from your own NOMOS, installs it for your user (valid in every folder) and configures address and token. Running it again updates. From this repository instead:

```bash
claude plugin marketplace add <git URL of this repository>
claude plugin install nomos@nomos --config url=<NOMOS URL> --config token=<notification token>
```

In a chat: `/nomos` lists the projects, `/nomos <project>` connects this chat to one, `/nomos off` disconnects.
The chat polls without calling the model; only a wake starts a turn. Use one chat per project: two chats on the same project are both woken.
