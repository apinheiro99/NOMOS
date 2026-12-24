---
title: NOMOS Staging Branch
version: 1.0.0
updated: 2026-12-23
status: active
doc_type: procedure
domain: nomos-operations
authority: canonical
source_of_truth: true
rag:
  index: true
---

# NOMOS Staging Branch

## Objective

Test a branch on the staging server without reaching production. Used while NOMOS is under development.

## Procedure

`staging` is protected and accepts force push. A push to it runs the pipeline up to the staging E2E: no release tag, no GitHub publication, no production. Every other branch only validates.

1. The branch under test contains the current `main`.
2. `git push --force origin <branch>:staging`. Tests are skipped when that commit already passed.
3. A fix committed on `staging` returns to its branch by merge request, without "delete source branch", before `staging` is overwritten again.

## Rules

- `staging` uses the same keys as `main`: review any change to `.gitlab-ci.yml`, `scripts/git-ci` or `deploy/prod` before pushing.
- The staging database is persistent. To discard a migration that will not reach `main`: run the manual job `Reset Staging`, then retry `Deploy Staging`.
