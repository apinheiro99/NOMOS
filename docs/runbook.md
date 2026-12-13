# NOMOS Dogfood Runbook — transitório

Este arquivo existe apenas para continuidade entre chats enquanto o próprio NOMOS ainda não materializa todo o contexto operacional. **Taiga continua sendo a verdade do trabalho e `architecture.md` a verdade arquitetural.** Se houver conflito, este runbook perde.

## Papéis atuais

- GPT: administrador operacional do NOMOS; planeja, cria/ordena cards, administra permissões, publica Blueprints, move trabalho, valida, corrige, integra Git/CI/CD e fecha Done.
- Claude: executor; trabalha somente nas Tasks atribuídas/In Progress e devolve Execution Handoff em Validation. Não administra workflow/permissões e não faz merge/tag/deploy em main.
- Product Owner (Andre): Human Decision e decisões de produto/arquitetura que realmente exigem humano.

## Loop canônico

1. GPT lê estado vivo e seleciona até `maxActiveTasks` independentes.
2. GPT prepara branch/worktree e publica Implementation/Correction Blueprint completo.
3. GPT move To Do -> In Progress; workflow entrega ao executor.
4. Executor recebe apenas o wake-up/ponteiro e executa as Tasks atribuídas.
5. Executor commita na branch e move para Validation com Execution Handoff.
6. GPT revisa código, testes, arquitetura e CI; devolve correção ou aprova.
7. GPT integra, faz push de main e acompanha pipeline/tag/deploy.
8. GPT fecha Done e remove worktree/branch quando seguro.

## Regras de continuidade

- Não usar prompts externos como segunda fonte de execução.
- Não criar plano Markdown de backlog; necessidade confirmada vira card no Taiga.
- Feature branch valida; main gera release/deploy.
- Bridge/notificação carrega somente ponteiro.
- Worktree/branch são isolamentos transitórios; limpar após integração.
- `.mjs` é tooling transitório; capability permanente migra para TypeScript tipado.
- Um owner por responsabilidade; nada operacional hardcoded quando configurável.

## Comando mínimo do executor

`Execute as tasks atribuídas a você.`

## Pendência para o próximo ciclo

- UI em produção deve detectar nova versão/deploy e atualizar automaticamente sem exigir refresh manual do navegador. Não iniciar antes de fechar #48, #57 e #61; transformar em Task no próximo ciclo antes de implementar.
## Ponto de retomada transitório

Sempre revalidar no Taiga antes de agir; este bloco é apenas continuidade entre chats.

- #48 Dedicated NOMOS tunnel: In Progress, Blueprint + Request Resume completos; binário tunnel-client 0.0.16 já instalado no host NOMOS em `/home/dev/.local/bin/tunnel-client` e checksum/version validados. Claude ainda precisa implementar profile/service e devolver Validation.
- #57 Human Decision artifacts/pills: código integrado em `main`; card permanece Validation até prova real pós-deploy/ativação junto com #61. Feature CI 1173 ficou verde; main pipeline 1175 é a cadeia de deploy dessa integração.
- #61 Human governed execution: In Progress; Request resolvido com modo transitório single-human: UI/admin allowlist + same-origin representam o canal humano, e o servidor resolve exatamente um actor `person` com `execute` + `administrator`; zero ou múltiplos recusam. Claude ainda precisa implementar e devolver Validation.
- Não abrir novas frentes antes de fechar #48/#57/#61.
- Pendência seguinte, ainda sem Task: UI deve detectar novo deploy/build e se atualizar automaticamente sem refresh manual.
