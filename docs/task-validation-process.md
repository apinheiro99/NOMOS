# Task Validation Process — Temporary Operating Procedure

> Processo operacional temporário enquanto o NOMOS ainda não assume integralmente a orquestração do fluxo.

## Branch da Story

- Cada Story possui uma **branch guarda-chuva obrigatória**.
- As Tasks da Story acumulam seu trabalho nessa branch.
- `main` não recebe integração ao concluir Tasks individuais.
- O caminho normal para `main` é exclusivamente o fechamento da Story por Merge Request.

## To Do → In Progress

1. GPT prepara o handoff/Blueprint da Task.
2. A Task sai de **To Do** e entra em **In Progress** para implementação.
3. Quando a implementação termina, a Task segue para **Validation**, sob responsabilidade do GPT.

## Validation de cada Task

1. GPT faz uma validação geral da implementação: código, escopo, contratos, regressões relevantes e evidências.
2. Se houver problema substancial de implementação, GPT devolve **Validation → In Progress** com Correction Blueprint para Claude corrigir.
3. Se houver apenas correção pequena e objetiva, GPT pode corrigir diretamente.
4. Quando a revisão do GPT estiver satisfatória, GPT faz os commits necessários e **um push** para a branch da Story, produzindo o SHA que será validado pelo GitLab.
5. GPT aguarda/polling do pipeline do GitLab. O pipeline da branch executa a validação completa; testes locais não substituem esse gate.
6. Se o pipeline ficar **vermelho**:
   - problema pequeno: GPT corrige, faz commit + push e aguarda o novo pipeline;
   - problema substancial: GPT devolve a Task para **In Progress**, Claude corrige, e o ciclo de Validation recomeça.
7. Quando o pipeline ficar **verde**, aquele SHA está validado. **Não fazer novo commit nem novo push apenas para fechar a Task.**
8. GPT move o card **Validation → Done** e inicia a próxima Task da Story.

## Fechamento da Story

Na última Task da Story, o ciclo de Validation é o mesmo: revisão GPT, commit/push e validação completa da branch da Story.

Depois que o SHA final da Story estiver verde:

1. Existe um **Merge Request da branch da Story para `main`**.
2. O MR só pode integrar um SHA com pipeline de validação verde.
3. O método de merge é **Fast-forward (FF)**.
4. O GitLab executa automaticamente o merge quando o pipeline requerido estiver verde (**Merge when pipeline succeeds / auto-merge**).
5. O FF não cria merge commit: `main` passa a apontar para **o mesmo SHA já validado na Story**.
6. A Story é então concluída em **Done** conforme o gate operacional aplicável.

## Pipeline de entrega da `main`

Como o SHA que entra em `main` por FF é exatamente o SHA já aprovado pela pipeline completa da Story, a pipeline da `main` **não deve repetir a mesma bateria de validação**.

Fluxo desejado:

`Story SHA → validação completa verde → MR auto-FF → main (mesmo SHA) → tag → build/release → staging → staging gate/E2E → production`

Responsabilidades:

- **Pipeline da Story:** prova que o código está correto.
- **MR:** garante que somente o SHA aprovado cruza a fronteira para `main`.
- **Pipeline da `main`:** entrega o SHA já provado; começa no estágio de tag/release em vez de repetir lint/typecheck/testes do mesmo SHA.

## Proteção obrigatória da `main`

A otimização acima só é segura se `main` não puder receber código por um caminho que contorne a validação da Story.

Portanto:

- `main` deve ser protegida;
- o caminho normal de integração deve ser **MR + pipeline verde + Fast-forward**;
- não fazer push direto de implementação para `main`;
- a entrega só pode partir do mesmo SHA validado na branch da Story.

## Princípios

**Task:** `Review → commit/push → GitLab validate → corrigir até verde → Done → próxima Task.`

**Story:** `SHA final verde → MR auto-FF → main com o mesmo SHA → tag/release/deploy.`

**Regra central:** um SHA é validado uma vez; depois de aprovado, sua promoção não deve alterá-lo nem repetir desnecessariamente a mesma validação.

## Criação da Story: branch + Merge Request

Ao iniciar uma Story, GPT é responsável por preparar o envelope Git completo. Claude não executa operações Git.

1. GPT cria a branch guarda-chuva da Story a partir da `main` válida.
2. GPT publica a branch no GitLab.
3. GPT cria imediatamente um **Merge Request aberto da Story para `main`**; o MR nasce com a Story e permanece aberto durante todas as Tasks.
4. O MR acompanha cumulativamente commits, diferenças, pipelines e conflitos da Story.
5. Durante as Tasks, o MR **não deve ser mergeado**. Cada Task termina quando seu SHA na branch da Story passa pela validação completa e o card vai para Done.
6. Na última Task, o SHA final verde torna-se o candidato de promoção do MR.
7. GPT habilita/usa auto-merge condicionado ao pipeline verde e o projeto exige método **Fast-forward**.
8. O merge para `main` deve preservar exatamente o SHA validado; nenhuma alteração deve ser introduzida entre a aprovação e a promoção.

### Responsabilidade operacional

- **GPT:** branch, commits, pushes, MR, acompanhamento de pipeline, correções pequenas, promoção e integração.
- **Claude:** implementação/correções substanciais quando delegado; **não executa Git**.
