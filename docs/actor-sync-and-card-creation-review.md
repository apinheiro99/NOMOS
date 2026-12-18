# NOMOS / Taiga — atores e criacao de cards

Status: levantamento e decisoes pendentes; nao e especificacao implementada.

## Objetivo
Garantir identidade consistente entre atores NOMOS e usuarios/membros Taiga e atribuicao inicial correta de Story, Task e Issue.

## Checklist funcional
- [ ] Comparar atores NOMOS, contas Taiga e memberships do projeto; identificar ausentes, duplicados e divergencias.
- [ ] Definir fonte de verdade: contas/identidade no Taiga; papeis, permissoes e defaults no NOMOS (proposta, sujeita a decisao).
- [ ] Definir sincronizacao nos dois sentidos: cadastro de ator NOMOS versus conta Taiga; novo usuario Taiga versus reconhecimento no NOMOS.
- [ ] Investigar provisionamento de contas Taiga e verificacao de email; nao contornar seguranca sem decisao explicita.
- [ ] Garantir que o ator tenha conta Taiga valida e membership no projeto antes de atribuir cards.
- [ ] Validar permissao de criacao de Story, Task e Issue: agente autenticado, papel NOMOS, permissao Taiga e auditoria de quem criou.
- [ ] Aplicar default actor by item type na criacao de Story, Task e Issue, resolvendo o account do ator para o ID Taiga; permitir override somente conforme politica definida.
- [ ] Preservar workflow e propriedades governadas, especialmente task.owner; evitar atribuicao dupla ou alteracao de status indevida.
- [ ] Validar contratos de descricao vigentes por tipo, inclusive Issue (hoje sem contrato obrigatorio no MCP).
- [ ] TDD: casos positivos, ator inexistente, sem membership, sem default, sem permissao, duplicidade, falha do Taiga e compatibilidade com transicoes.

## Estado verificado no codigo (2026-12-17)
- `packages/ui/src/pages/actors.tsx`: menu Actors lista/edita atores e oferece Default actor by type of item para Story, Task e Issue.
- `packages/server/src/actors/actors.ts`: salva diretorio no NOMOS; nao provisiona conta no Taiga.
- `packages/server/src/connectors/taiga/projects.ts`: na criacao de projeto pode criar membership para contas ja existentes; nao cria usuario Taiga.
- `packages/server/src/connectors/taiga/tools/userstories.ts`: `taiga_userstories_create` exige description e chama `badDescription("story", ...)`; `assigned_to` opcional e nao preenchido automaticamente.
- `packages/shared/src/description.ts`: contrato Story `story-description` v1.0.0, obtido de `TEMPLATE_CATALOG`; valida estrutura, nao qualidade semantica.
- `packages/server/src/connectors/taiga/tools/tasks.ts`: description obrigatoria e `assigned_to` opcional; criacao tem verificacao adicional de sprint.
- `packages/server/src/connectors/taiga/tools/issues.ts`: description opcional, sem contrato de descricao; `assigned_to` opcional.
- `packages/server/src/connectors/taiga/mutations.ts`: criacao de Story/Issue nao governada; criacao de Task declara `task.status`; atualizacao de task.owner e governada.
- `packages/server/src/executions/executions.ts`: default actor e aplicado pelo efeito `assign-actor` nas transicoes, nao automaticamente na criacao de cards.
- `packages/server/src/connectors/taiga/session.ts`: agente pode usar credenciais Taiga proprias ou as do conector; conferir politica de autoria e permissoes.

## Foco imediato: Story
1. Quem pode criar? Hoje a ferramenta MCP `taiga_userstories_create` nao exige permissao NOMOS explicita; Taiga valida a credencial utilizada. Definir e testar regra pretendida de autorizacao.
2. Template: `story-description` v1.0.0 e exigido, com secoes obrigatorias em ordem; nao ha validacao semantica.
3. Default: configurado em Actors > Default actor by type of item > Story, mas so consumido por `Assign Actor` em transicoes; criacao nao o usa.
4. Identidade: mapear ator NOMOS -> account Taiga -> user ID e membership antes do POST; nao supor que quem cria e quem recebe sejam a mesma pessoa.
5. Falhas e overrides: definir comportamento sem default, sem conta/membership e com `assigned_to` explicito; registrar autoria e atribuicao para auditoria.
6. Verificar coerencia entre owner NOMOS, assigned_to Taiga, credencial do criador e webhook; nao equiparar estes conceitos automaticamente.

## Ordem de execucao
Story primeiro; depois Task; depois Issue. Implementar logica compartilhada sem quebrar governanca; testes RED/GREEN e verificacao E2E. Nova Task deve ser posicionada antes da #111 na Story #110 quando autorizada a criacao.
