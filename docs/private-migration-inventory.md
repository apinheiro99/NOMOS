# NOMOS — Private Migration Inventory

> Classification of the legacy `taiga-private` material during the NOMOS migration. This document records names and disposition only; it must never contain credential values.

## KEEP — active NOMOS private material

| Legacy material | NOMOS destination | Reason |
|---|---|---|
| Taiga GPT credentials | `runtime/nomos-gpt.env` | DOGFOOD-0 and agent-specific Connector account |
| Taiga Claude credentials | `runtime/nomos-claude.env` | DOGFOOD-0 and agent-specific Connector account |
| GitHub publication private/public key | `credentials/github/nomos` + `.pub` | Existing SSH publication mechanism |
| GitHub owner/repository config | `config/github.env` | NOMOS GitHub publication target |
| runtime launchers | `runtime/nomos-gpt.sh`, `runtime/nomos-claude.sh` | Parallel NOMOS DEV endpoints |

## KEEP-PROVISIONAL — preserve until ownership decision

| Legacy material | NOMOS destination | Rule |
|---|---|---|
| `TAIGA_MCP_MERGE_AUTH_PRIVATE_KEY_B64` | `config/legacy-integration-keys.env` | Preserve; do not canonize into Core before merge-authorization ownership is decided |
| `TAIGA_MCP_GITGATE_PUBLIC_KEY_B64` | `config/legacy-integration-keys.env` | Preserve while GitGate receipts remain a real requirement |
| `.gitgate.json` | `evidence/legacy-taiga/gitgate/` | Historical/recovery reference only until merge flow is decided |

## ARCHIVE — historical evidence, not active runtime

- `evidence/**` → `evidence/legacy-taiga/`.
- legacy private README/CI metadata when needed for forensic recovery.
- old workflow templates (`commit`, `init`, `merge`) → `evidence/legacy-taiga/templates/`; they are not NOMOS templates.

## REBUILD — do not copy as architecture

- PostgreSQL policy database/schema and policy-specific connection documentation.
- private CI/CD for the new NOMOS private repository.
- provisioning/deploy material under NOMOS naming.
- any workflow/policy runtime configuration that belonged to the old Taiga MCP product.

## DROP after cutover

- legacy `runtime/taiga-mcp/*` launchers.
- legacy policy/runtime-only config no longer consumed by NOMOS.
- obsolete private CI/templates after their archive/recovery value is exhausted.
- PID/log files and generated runtime state.

## Invariants

- `nomos-private` is GitLab-local and is never mirrored publicly.
- public NOMOS repo/image never contains credential values.
- live PostgreSQL data directories remain outside Git.
- PID/log/runtime-generated files remain outside Git.
- a legacy secret is deleted only after every surviving consumer has migrated or the requirement itself is retired.
