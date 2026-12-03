# NOMOS — Connector Taiga Parity Baseline

> Inventário gerado a partir do catálogo MCP real do baseline legado. Serve para impedir perda silenciosa durante a extração. Não define a arquitetura NOMOS.

**Total observado:** 257 tools.
**Fonte de prova:** factory/HTTP tests exigem catálogo de 257 tools.

## Classificações

- MIGRATE — candidato ao Connector Taiga.
- ADMIN — capability administrativa Taiga, fora do subset inicial de CRUD quando possível.
- LEGACY-WORKFLOW — comportamento normativo antigo; não copiar como Connector puro.
- UNDECIDED — preservar até decisão específica; não bloquear DOGFOOD-0.

## Resumo

| Classificação | Quantidade |
|---|---:|
| MIGRATE | 190 |
| ADMIN | 54 |
| LEGACY-WORKFLOW | 10 |
| UNDECIDED | 3 |
| **TOTAL** | **257** |

## Subset mínimo DOGFOOD-0

- autenticação/client Taiga;
- projects CRUD/list/get;
- epics/userstories/tasks/issues CRUD/list/get/by_ref;
- milestones CRUD básico, sem merge-close governado;
- resolver/search/history;
- move/order necessário;
- custom attributes necessários ao UUID;
- UUID initialize/backfill/resolve e canonical refs;
- transporte MCP novo NOMOS.

Governance/workflow/continuation/merge-close não são pré-requisito de DOGFOOD-0.

## Famílias e testes existentes

| Família | Mix | Testes de navegação existentes |
|---|---|---|
| assignees | LEGACY-WORKFLOW:1 | governance.test.ts, workflow.test.ts |
| continuation | LEGACY-WORKFLOW:1 | governance.test.ts, policy-continuation-db.test.ts, workflow.test.ts |
| continuations | LEGACY-WORKFLOW:1 | governance.test.ts, policy-continuation-db.test.ts, workflow.test.ts |
| epic | MIGRATE:7 | epic-link.test.ts, epic-status-order.test.ts, epic-story-order.test.ts, epic-update-stale-version.test.ts |
| epics | MIGRATE:21 | epic-link.test.ts, epic-status-order.test.ts, epic-story-order.test.ts, epic-update-stale-version.test.ts |
| governance | LEGACY-WORKFLOW:1 | governance-cli.test.ts, governance.test.ts, workflow.test.ts |
| human | LEGACY-WORKFLOW:1 | governance.test.ts, workflow.test.ts |
| issue | ADMIN:12, MIGRATE:11 | issue-move-to-backlog.test.ts, issue-promote.test.ts |
| issues | MIGRATE:17 | issue-move-to-backlog.test.ts, issue-promote.test.ts |
| memberships | ADMIN:6 | validar por catálogo/factory e testes genéricos |
| milestones | MIGRATE:9, UNDECIDED:3 | milestone-close-notification.test.ts, milestone-order.test.ts, task-create-milestone.test.ts, task-update-milestone.test.ts |
| move | MIGRATE:1 | delete-moveto.test.ts, issue-move-to-backlog.test.ts, move-by-intent.test.ts, userstory-move-to-backlog.test.ts |
| points | ADMIN:6 | validar por catálogo/factory e testes genéricos |
| priorities | ADMIN:6 | validar por catálogo/factory e testes genéricos |
| project | ADMIN:1, MIGRATE:2 | project-module-flags.test.ts, project-profile.test.ts |
| projects | MIGRATE:18 | project-module-flags.test.ts, project-profile.test.ts |
| resolver | MIGRATE:7 | validar por catálogo/factory e testes genéricos |
| roles | ADMIN:5 | validar por catálogo/factory e testes genéricos |
| search | MIGRATE:1 | validar por catálogo/factory e testes genéricos |
| severities | ADMIN:6 | validar por catálogo/factory e testes genéricos |
| task | ADMIN:6, LEGACY-WORKFLOW:1, MIGRATE:10 | task-create-milestone.test.ts, task-order.test.ts, task-update-milestone.test.ts, userstory-tasks.test.ts, workflow.test.ts |
| tasks | MIGRATE:17 | task-create-milestone.test.ts, task-order.test.ts, task-update-milestone.test.ts, userstory-tasks.test.ts, workflow.test.ts |
| timeline | MIGRATE:3 | validar por catálogo/factory e testes genéricos |
| users | MIGRATE:8 | userstory-move-to-backlog.test.ts, userstory-tasks.test.ts |
| userstories | MIGRATE:17 | epic-story-order.test.ts, story-order.test.ts, userstory-move-to-backlog.test.ts, userstory-tasks.test.ts, workflow.test.ts |
| userstory | ADMIN:6, MIGRATE:11 | epic-story-order.test.ts, story-order.test.ts, userstory-move-to-backlog.test.ts, userstory-tasks.test.ts, workflow.test.ts |
| uuid | MIGRATE:3 | identity.test.ts, refs.test.ts |
| webhooklogs | MIGRATE:3 | validar por catálogo/factory e testes genéricos |
| webhooks | MIGRATE:6 | validar por catálogo/factory e testes genéricos |
| wiki | MIGRATE:18 | validar por catálogo/factory e testes genéricos |
| workflow | LEGACY-WORKFLOW:4 | governance.test.ts, workflow.test.ts |

## Inventário completo

| Tool | Família | Classificação | Regra de migração |
|---|---|---|---|
| taiga_assignees_backfill | assignees | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |
| taiga_continuation_ack | continuation | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |
| taiga_continuations_pending | continuations | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |
| taiga_epic_custom_attributes_create | epic | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epic_custom_attributes_delete | epic | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epic_custom_attributes_get | epic | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epic_custom_attributes_list | epic | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epic_custom_attributes_update | epic | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epic_custom_attributes_values_get | epic | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epic_custom_attributes_values_update | epic | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_attachment_get | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_attachments_list | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_bulk_create | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_create | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_delete | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_downvote | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_filters_data | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_get | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_get_by_ref | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_list | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_related_userstories_add | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_related_userstories_bulk_create | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_related_userstories_list | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_related_userstories_remove | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_related_userstories_update_order | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_unwatch | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_update | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_upvote | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_voters | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_watch | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_epics_watchers | epics | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_governance_status | governance | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |
| taiga_human_decision_resolve | human | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |
| taiga_issue_comment_create | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_comment_delete | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_custom_attributes_create | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_custom_attributes_delete | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_custom_attributes_get | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_custom_attributes_list | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_custom_attributes_update | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_custom_attributes_values_get | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_custom_attributes_values_update | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_history | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_move_to_backlog | issue | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issue_statuses_bulk_update_order | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_statuses_create | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_statuses_delete | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_statuses_get | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_statuses_list | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_statuses_update | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_types_bulk_update_order | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_types_create | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_types_delete | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_types_get | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_types_list | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issue_types_update | issue | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_issues_attachment_get | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_attachments_list | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_bulk_create | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_create | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_delete | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_downvote | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_filters_data | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_get | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_get_by_ref | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_list | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_promote_to_userstory | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_unwatch | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_update | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_upvote | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_voters | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_watch | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_issues_watchers | issues | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_memberships_bulk_create | memberships | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_memberships_create | memberships | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_memberships_delete | memberships | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_memberships_get | memberships | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_memberships_list | memberships | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_memberships_update | memberships | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_milestones_close | milestones | UNDECIDED | CRUD de milestone separável; merge/close governado exige decisão na fase própria |
| taiga_milestones_confirm_merge | milestones | UNDECIDED | CRUD de milestone separável; merge/close governado exige decisão na fase própria |
| taiga_milestones_create | milestones | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_milestones_delete | milestones | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_milestones_get | milestones | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_milestones_list | milestones | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_milestones_prepare_close | milestones | UNDECIDED | CRUD de milestone separável; merge/close governado exige decisão na fase própria |
| taiga_milestones_stats | milestones | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_milestones_unwatch | milestones | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_milestones_update | milestones | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_milestones_watch | milestones | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_milestones_watchers | milestones | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_move | move | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_points_bulk_update_order | points | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_points_create | points | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_points_delete | points | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_points_get | points | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_points_list | points | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_points_update | points | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_priorities_bulk_update_order | priorities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_priorities_create | priorities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_priorities_delete | priorities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_priorities_get | priorities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_priorities_list | priorities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_priorities_update | priorities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_project_apply_profile | project | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_project_export | project | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_project_import | project | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_create | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_create_tag | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_delete | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_delete_tag | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_edit_tag | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_fans | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_get | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_get_by_slug | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_issues_stats | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_like | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_list | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_member_stats | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_stats | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_unlike | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_unwatch | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_update | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_watch | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_projects_watchers | projects | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_resolver_epic | resolver | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_resolver_issue | resolver | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_resolver_milestone | resolver | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_resolver_project | resolver | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_resolver_task | resolver | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_resolver_userstory | resolver | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_resolver_wiki | resolver | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_roles_create | roles | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_roles_delete | roles | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_roles_get | roles | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_roles_list | roles | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_roles_update | roles | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_search | search | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_severities_bulk_update_order | severities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_severities_create | severities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_severities_delete | severities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_severities_get | severities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_severities_list | severities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_severities_update | severities | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_task_comment_create | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_comment_delete | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_custom_attributes_create | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_custom_attributes_delete | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_custom_attributes_get | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_custom_attributes_list | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_custom_attributes_update | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_custom_attributes_values_get | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_custom_attributes_values_update | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_history | task | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_task_statuses_bulk_update_order | task | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_task_statuses_create | task | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_task_statuses_delete | task | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_task_statuses_get | task | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_task_statuses_list | task | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_task_statuses_update | task | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_task_workflow_state | task | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |
| taiga_tasks_attachment_get | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_attachments_list | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_bulk_create | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_bulk_update_taskboard_order | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_create | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_delete | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_downvote | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_filters_data | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_get | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_get_by_ref | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_list | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_unwatch | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_update | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_upvote | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_voters | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_watch | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_tasks_watchers | tasks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_timeline_profile | timeline | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_timeline_project | timeline | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_timeline_user | timeline | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_users_contacts | users | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_users_get | users | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_users_liked | users | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_users_list | users | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_users_me | users | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_users_stats | users | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_users_voted | users | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_users_watched | users | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_attachment_get | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_attachments_list | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_bulk_create | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_bulk_update_sprint_order | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_create | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_delete | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_downvote | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_filters_data | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_get | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_get_by_ref | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_list | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_unwatch | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_update | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_upvote | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_voters | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_watch | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstories_watchers | userstories | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_comment_create | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_comment_delete | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_custom_attributes_create | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_custom_attributes_delete | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_custom_attributes_get | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_custom_attributes_list | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_custom_attributes_update | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_custom_attributes_values_get | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_custom_attributes_values_update | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_history | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_move_to_backlog | userstory | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_userstory_statuses_bulk_update_order | userstory | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_userstory_statuses_create | userstory | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_userstory_statuses_delete | userstory | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_userstory_statuses_get | userstory | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_userstory_statuses_list | userstory | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_userstory_statuses_update | userstory | ADMIN | capability administrativa Taiga; migrar depois do CRUD mínimo, sem policy legado |
| taiga_uuid_backfill | uuid | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_uuid_initialize_project | uuid | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_uuid_resolve | uuid | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_webhooklogs_get | webhooklogs | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_webhooklogs_list | webhooklogs | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_webhooklogs_resend | webhooklogs | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_webhooks_create | webhooks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_webhooks_delete | webhooks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_webhooks_get | webhooks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_webhooks_list | webhooks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_webhooks_test | webhooks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_webhooks_update | webhooks | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_attachments_list | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_comment_create | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_comment_delete | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_create | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_delete | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_get | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_get_by_slug | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_history | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_links_create | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_links_delete | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_links_get | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_links_list | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_links_update | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_list | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_unwatch | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_update | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_watch | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_wiki_watchers | wiki | MIGRATE | candidato ao Connector Taiga; preservar comportamento e teste aplicável |
| taiga_workflow_request_answer | workflow | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |
| taiga_workflow_request_create | workflow | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |
| taiga_workflow_template | workflow | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |
| taiga_workflow_transition | workflow | LEGACY-WORKFLOW | não migrar como Connector puro; reimplementar somente se conceito sobreviver |

## Gate de paridade

- [x] catálogo legado enumerado: 257 tools;
- [x] cada tool recebeu classificação inicial;
- [x] subset DOGFOOD-0 definido;
- [x] famílias apontam para testes existentes/navegação;
- [ ] durante migração, toda tool MIGRATE/ADMIN deve terminar como MIGRATED, DEFERRED-APPROVED ou REMOVED-APPROVED;
- [ ] nenhum drop silencioso.
