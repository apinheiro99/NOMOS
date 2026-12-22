# End-to-end test matrix

What is proved about each configuration of a workflow, and where. "Staging" runs against a real (disposable) Taiga through the UI and MCP (`tests/staging/`); "server" runs the use cases with a fake Taiga (`packages/server/tests/`); "UI" runs the screens on a fake server (`packages/ui/e2e/`). Only "staging" is end to end. A name in a test file is not proof that every branch of a rule runs: rows marked server were located by search, not reviewed line by line.

## Actors

| Actor | Staging |
| --- | --- |
| Claude (agent, MCP) | yes |
| GPT (agent, MCP) | yes |
| Product owner (person) | browser only; no move by the owner is exercised |
| Separate Taiga accounts for each | `claude` and `gpt` have their own login and token; the owner has none of its own |

## Setup

| Configuration | Allowed | Refused |
| --- | --- | --- |
| Connect Taiga | staging | agent login with a wrong password: staging |
| New project from an existing Taiga project | staging | server (`connector-project-taken`) |
| New project from the template | staging | server |
| Publish and put in force | staging (UI and MCP) | agent without `administrator`: staging |
| Brand new installation (first-run guide) | staging | n/a |
| Draft, rename, delete draft | staging (MCP) | staging (`permission-denied`, `version-used`) |
| Save actors | staging | staging |

## Rules and effects

The allowed and refused columns name the lowest level that covers each case. `flow` is `tests/staging/scenarios/default-flow.json`.

| Rule or effect | Allowed | Refused |
| --- | --- | --- |
| Move the workflow does not have | n/a | staging |
| Status changed around NOMOS | n/a | staging (`governed-property`) |
| Owner Required | flow | flow |
| Only the assignee moves | staging, flow | staging, flow (no assignee, not the assignee); shared and server |
| Only the assignee comments (Task and Story, direct MCP call) | staging | staging (`not-the-assignee`); server |
| No assignee change by MCP (update and creation) | n/a | staging (`governed-property`); server |
| First assignee: the configured creator of the type | staging | server (`no-first-assignee`) |
| Last Task closes: NOMOS takes the Story to readiness, not to a final State | staging | server |
| Artifact Required | staging, flow | staging, flow |
| Actor Required (owner) | server | flow |
| Tasks Closed (Story) | staging | server |
| Assign Actor: default | staging, flow | not covered (project without a default) |
| Assign Actor: owner | flow | n/a |
| Assign Recipient | flow | flow (unknown recipient) |
| Assign Author | flow | not covered (no earlier artifact) |
| Set Blocked | server | n/a |

## Transitions of the default workflow (Tasks)

| Transition | Staging |
| --- | --- |
| To Do -> In Progress | yes |
| To Do -> Human Decision, Cancelled | Cancelled only (flow) |
| In Progress -> Validation, Request, Human Decision, To Do | flow |
| In Progress -> Cancelled | no |
| Request -> In Progress | flow |
| Request -> Human Decision, Cancelled | no |
| Validation -> Done, In Progress | flow |
| Validation -> Human Decision, To Do, Cancelled | no |
| Human Decision -> Validation, Cancelled | refusal only (flow) |

Story transitions: Ready -> In Progress by its assignee and In Progress -> Validation by NOMOS (staging).

The whole graph is also walked below staging, for Tasks and Stories: every pair of States and each kind of actor, assignee or not, in `packages/shared/tests/transition-matrix.test.ts` (rules only), and every State of a Task in the engine with a fake Taiga (`packages/server/tests/executions.test.ts`).

## The fake Taiga

`packages/server/tests/taiga-contract.test.ts` states what NOMOS counts on from Taiga. It runs on the fake in every build; against a disposable Taiga only when `TAIGA_CONTRACT_URL`, `TAIGA_CONTRACT_USERNAME` and `TAIGA_CONTRACT_PASSWORD` are set, which no CI job does yet, so the real side is not proved.

## Settings

| Setting | Allowed | Refused |
| --- | --- | --- |
| `maxActiveTasks` = 1 | flow | flow |
| `maxActiveTasks` = 2, 3, unlimited | staging (saved and put in force) | not end to end |
| `taskSelection` FIRST / LAST | server | not end to end |
| Workflow validation problems (publish refused) | n/a | shared and server only |

## Not covered anywhere end to end

- A workflow other than the default one (States, Transitions or rules drawn by the test), and rules changed between versions.
- Closing a Story, the owner deciding in Human Decision, notifications, webhooks from Taiga, Audit settlement of an unknown result.

## Running it

In CI the job "Staging E2E" runs `npm run test:staging`. The same command runs against any disposable stack: a NOMOS server, the Taiga of `deploy/prod/compose.test-taiga.yaml` on its network, and the variables `NOMOS_STAGING_URL`, `NOMOS_EXPECTED_BUILD` and `NOMOS_E2E_PROJECT`. It changes the template and creates agents and projects: never point it at a real installation.
