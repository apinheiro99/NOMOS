-- Up Migration
-- What the author of a card or an artifact is told about the whole template. 0022 kept only the section rules of the shipped Markdown files, so the
-- author instructions are recovered here from those files (sourceSha, source, sourceSha256) for the exact rows 0022 wrote. A row whose text or
-- rules differ, a custom template and a deleted one are left without (null: not known).
ALTER TABLE template_versions ADD COLUMN agent_instructions text;

UPDATE template_versions v SET agent_instructions = r."agentInstructions"
FROM jsonb_to_recordset($recovery$
[
  {
    "type": "artifact",
    "id": "human-decision-request",
    "name": "Human Decision Request",
    "version": "1.0.0",
    "source": "templates/human-decision-request-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "ad2c84e6ff646cbd9d43aa38e827d0c90f5767c3196a39fd9d31e03dbd8df772",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Decision needed**\nState exact PO decision required.\n\n**Context / evidence**\nProvide observed evidence, exact paths, attempted checks and why request is necessary.\n\n**Options**\nPresent viable options, tradeoffs and recommendation.",
    "fieldRules": {
      "Decision needed": {
        "requirement": "required",
        "instructions": "State exact PO decision required."
      },
      "Context / evidence": {
        "requirement": "required",
        "instructions": "Provide observed evidence, exact paths, attempted checks and why request is necessary."
      },
      "Options": {
        "requirement": "required",
        "instructions": "Present viable options, tradeoffs and recommendation."
      }
    }
  },
  {
    "type": "artifact",
    "id": "human-decision-resolution",
    "name": "Human Decision Resolution",
    "version": "1.0.0",
    "source": "templates/human-decision-resolution-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "391d6db0bd6d78de221ac5d550dd91ea0c8b90e579334d182342b6728056d3fe",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Decision**\nRecord actual PO decision.\n\n**Rationale**\nRecord rationale and constraints.",
    "fieldRules": {
      "Decision": {
        "requirement": "required",
        "instructions": "Record actual PO decision."
      },
      "Rationale": {
        "requirement": "required",
        "instructions": "Record rationale and constraints."
      }
    }
  },
  {
    "type": "artifact",
    "id": "workflow-request",
    "name": "Workflow Request",
    "version": "1.0.0",
    "source": "templates/in_progress-request-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "258a1110136d4c9366f6dc54b389be4f3af9c3f9323c212d90a5265d2534d4b3",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- Request only precise missing inputs or decisions; identify deliverables GPT can complete.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Question**\nState precise request and deliverables needed from GPT; distinguish blockers from suggestions.\n\n**Context / evidence**\nProvide observed evidence, exact paths, attempted checks and why request is necessary.",
    "fieldRules": {
      "Question": {
        "requirement": "required",
        "instructions": "State precise request and deliverables needed from GPT; distinguish blockers from suggestions."
      },
      "Context / evidence": {
        "requirement": "required",
        "instructions": "Provide observed evidence, exact paths, attempted checks and why request is necessary."
      }
    }
  },
  {
    "type": "artifact",
    "id": "workflow-request",
    "name": "Workflow Request",
    "version": "1.1.0",
    "source": "templates/in_progress-request-v1.1.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "f4b2939dc0638aaf3725279f01cb71962031ca330b39ab255e4f15f46f8e1d92",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- Request only precise missing inputs or decisions; identify deliverables GPT can complete.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Recipient actor**\nIdentify intended recipient using the applicable workflow contract.\n\n**Question**\nState precise request and deliverables needed from GPT; distinguish blockers from suggestions.\n\n**Context / evidence**\nProvide observed evidence, exact paths, attempted checks and why request is necessary.",
    "fieldRules": {
      "Recipient actor": {
        "requirement": "required",
        "instructions": "Identify intended recipient using the applicable workflow contract."
      },
      "Question": {
        "requirement": "required",
        "instructions": "State precise request and deliverables needed from GPT; distinguish blockers from suggestions."
      },
      "Context / evidence": {
        "requirement": "required",
        "instructions": "Provide observed evidence, exact paths, attempted checks and why request is necessary."
      }
    }
  },
  {
    "type": "artifact",
    "id": "execution-handoff",
    "name": "Execution Handoff",
    "version": "1.1.0",
    "source": "templates/in_progress-validation-v1.1.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "722ace12542224249bd2e8a4675df75f6cae36f1b0c0ae4872079282b89ea95c",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Branch**\nReport exact branch and base commit.\n\n**Commits**\nReport exact commit SHAs and scope, or explain why none.\n\n**Implementation**\nSummarize implemented behavior and decisions.\n\n**Files changed**\nList changed paths and purpose.\n\n**Focused tests**\nReport RED, GREEN, REFACTOR and regression evidence with commands and counts; justify non-applicability.\n\n**Typecheck**\nReport typecheck command and result.\n\n**Knowledge sources consulted**\nIdentify material sources used, including GPT-provided research.\n\n**Runtime / migration evidence**\nReport runtime and migration evidence or explain non-applicability.\n\n**External proof results**\nReport independent proof outcomes or non-applicability.\n\n**Migrations / service actions**\nList actual migrations and service actions or None.\n\n**Deviations**\nIdentify departures from Blueprint and rationale.\n\n**Known limits**\nDisclose remaining limitations and unverified behavior.\n\n**Bug hunt**\nReport targeted regression and failure-mode investigation.\n\n**Unrelated findings**\nReport unrelated findings without implementing them.\n\n**Prohibited actions not performed**\nConfirm prohibited actions were avoided; disclose exceptions.\n\n**Working tree notes**\nReport branch status, dirty files and preserved unrelated changes.",
    "fieldRules": {
      "Branch": {
        "requirement": "required",
        "instructions": "Report exact branch and base commit."
      },
      "Commits": {
        "requirement": "required_allow_none",
        "instructions": "Report exact commit SHAs and scope, or explain why none."
      },
      "Implementation": {
        "requirement": "required",
        "instructions": "Summarize implemented behavior and decisions."
      },
      "Files changed": {
        "requirement": "required",
        "instructions": "List changed paths and purpose."
      },
      "Focused tests": {
        "requirement": "required",
        "instructions": "Report RED, GREEN, REFACTOR and regression evidence with commands and counts; justify non-applicability."
      },
      "Typecheck": {
        "requirement": "required",
        "instructions": "Report typecheck command and result."
      },
      "Knowledge sources consulted": {
        "requirement": "required_allow_none",
        "instructions": "Identify material sources used, including GPT-provided research."
      },
      "Runtime / migration evidence": {
        "requirement": "required_allow_none",
        "instructions": "Report runtime and migration evidence or explain non-applicability."
      },
      "External proof results": {
        "requirement": "required_allow_none",
        "instructions": "Report independent proof outcomes or non-applicability."
      },
      "Migrations / service actions": {
        "requirement": "required_allow_none",
        "instructions": "List actual migrations and service actions or None."
      },
      "Deviations": {
        "requirement": "required_allow_none",
        "instructions": "Identify departures from Blueprint and rationale."
      },
      "Known limits": {
        "requirement": "required_allow_none",
        "instructions": "Disclose remaining limitations and unverified behavior."
      },
      "Bug hunt": {
        "requirement": "required",
        "instructions": "Report targeted regression and failure-mode investigation."
      },
      "Unrelated findings": {
        "requirement": "required_allow_none",
        "instructions": "Report unrelated findings without implementing them."
      },
      "Prohibited actions not performed": {
        "requirement": "required",
        "instructions": "Confirm prohibited actions were avoided; disclose exceptions."
      },
      "Working tree notes": {
        "requirement": "required_allow_none",
        "instructions": "Report branch status, dirty files and preserved unrelated changes."
      }
    }
  },
  {
    "type": "artifact",
    "id": "execution-handoff",
    "name": "Execution Handoff",
    "version": "1.2.0",
    "source": "templates/in_progress-validation-v1.2.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "cbcfb3bcd7dfd0c7e2b04edd2c5a894a98df964e7e0c92fad4ad585647f6a688",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Branch**\nReport exact branch and base commit.\n\n**Commits**\nReport exact commit SHAs and scope, or explain why none.\n\n**Implementation**\nSummarize implemented behavior and decisions.\n\n**Files changed**\nList changed paths and purpose.\n\n**TDD RED**\nReport TDD RED evidence, commands and outcomes; justify non-applicability.\n\n**TDD GREEN**\nReport TDD GREEN evidence, commands and outcomes; justify non-applicability.\n\n**TDD REFACTOR**\nReport TDD REFACTOR evidence, commands and outcomes; justify non-applicability.\n\n**Final verification**\nReport Final verification evidence, commands and outcomes; justify non-applicability.\n\n**Typecheck**\nReport typecheck command and result.\n\n**Knowledge sources consulted**\nIdentify material sources used, including GPT-provided research.\n\n**Runtime / migration evidence**\nReport runtime and migration evidence or explain non-applicability.\n\n**External proof results**\nReport independent proof outcomes or non-applicability.\n\n**Migrations / service actions**\nList actual migrations and service actions or None.\n\n**Deviations**\nIdentify departures from Blueprint and rationale.\n\n**Known limits**\nDisclose remaining limitations and unverified behavior.\n\n**Bug hunt**\nReport targeted regression and failure-mode investigation.\n\n**Unrelated findings**\nReport unrelated findings without implementing them.\n\n**Prohibited actions not performed**\nConfirm prohibited actions were avoided; disclose exceptions.\n\n**Working tree notes**\nReport branch status, dirty files and preserved unrelated changes.",
    "fieldRules": {
      "Branch": {
        "requirement": "required",
        "instructions": "Report exact branch and base commit."
      },
      "Commits": {
        "requirement": "required_allow_none",
        "instructions": "Report exact commit SHAs and scope, or explain why none."
      },
      "Implementation": {
        "requirement": "required",
        "instructions": "Summarize implemented behavior and decisions."
      },
      "Files changed": {
        "requirement": "required",
        "instructions": "List changed paths and purpose."
      },
      "TDD RED": {
        "requirement": "required",
        "instructions": "Report TDD RED evidence, commands and outcomes; justify non-applicability."
      },
      "TDD GREEN": {
        "requirement": "required",
        "instructions": "Report TDD GREEN evidence, commands and outcomes; justify non-applicability."
      },
      "TDD REFACTOR": {
        "requirement": "required",
        "instructions": "Report TDD REFACTOR evidence, commands and outcomes; justify non-applicability."
      },
      "Final verification": {
        "requirement": "required",
        "instructions": "Report Final verification evidence, commands and outcomes; justify non-applicability."
      },
      "Typecheck": {
        "requirement": "required",
        "instructions": "Report typecheck command and result."
      },
      "Knowledge sources consulted": {
        "requirement": "required_allow_none",
        "instructions": "Identify material sources used, including GPT-provided research."
      },
      "Runtime / migration evidence": {
        "requirement": "required_allow_none",
        "instructions": "Report runtime and migration evidence or explain non-applicability."
      },
      "External proof results": {
        "requirement": "required_allow_none",
        "instructions": "Report independent proof outcomes or non-applicability."
      },
      "Migrations / service actions": {
        "requirement": "required_allow_none",
        "instructions": "List actual migrations and service actions or None."
      },
      "Deviations": {
        "requirement": "required_allow_none",
        "instructions": "Identify departures from Blueprint and rationale."
      },
      "Known limits": {
        "requirement": "required_allow_none",
        "instructions": "Disclose remaining limitations and unverified behavior."
      },
      "Bug hunt": {
        "requirement": "required",
        "instructions": "Report targeted regression and failure-mode investigation."
      },
      "Unrelated findings": {
        "requirement": "required_allow_none",
        "instructions": "Report unrelated findings without implementing them."
      },
      "Prohibited actions not performed": {
        "requirement": "required",
        "instructions": "Confirm prohibited actions were avoided; disclose exceptions."
      },
      "Working tree notes": {
        "requirement": "required_allow_none",
        "instructions": "Report branch status, dirty files and preserved unrelated changes."
      }
    }
  },
  {
    "type": "artifact",
    "id": "request-resume",
    "name": "Request Resume",
    "version": "1.0.0",
    "source": "templates/request-in_progress-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "7f422ebdccfaa57e9b7accfc552ab3b6574deeb216e0a399023c0d15c77a8259",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- GPT supplies the completed inputs and verifies their availability before resuming.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Applied answer**\nSupply complete answer and exact locations of ready-to-use inputs; state how to verify them.\n\n**Blueprint deviation**\nIdentify changes to original plan and constraints, or None.",
    "fieldRules": {
      "Applied answer": {
        "requirement": "required",
        "instructions": "Supply complete answer and exact locations of ready-to-use inputs; state how to verify them."
      },
      "Blueprint deviation": {
        "requirement": "required_allow_none",
        "instructions": "Identify changes to original plan and constraints, or None."
      }
    }
  },
  {
    "type": "artifact",
    "id": "blocker-report",
    "name": "Blocker Report",
    "version": "1.0.0",
    "source": "templates/return-to_do-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "13995dc762bfff4e04a200a3954bc2ac7da61bd7267175a9d01f8ad7efb2cd11",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Finding**\nState concrete blocker and affected work.\n\n**Evidence**\nProvide reproducible evidence and exact locations.\n\n**Blocked note**\nExplain why execution cannot safely continue.\n\n**Issue reference**\nProvide existing issue reference or None.\n\n**Required predecessor work**\nIdentify prerequisite work needed to resume.",
    "fieldRules": {
      "Finding": {
        "requirement": "required",
        "instructions": "State concrete blocker and affected work."
      },
      "Evidence": {
        "requirement": "required",
        "instructions": "Provide reproducible evidence and exact locations."
      },
      "Blocked note": {
        "requirement": "required",
        "instructions": "Explain why execution cannot safely continue."
      },
      "Issue reference": {
        "requirement": "required_allow_none",
        "instructions": "Provide existing issue reference or None."
      },
      "Required predecessor work": {
        "requirement": "required",
        "instructions": "Identify prerequisite work needed to resume."
      }
    }
  },
  {
    "type": "description",
    "id": "story-description",
    "name": "Story description",
    "version": "1.0.0",
    "source": "templates/story-description-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "3463fa318dfae10f05ce04ab2aa1b78031a1a3a6c972481a1641808cc9ebc55b",
    "agentInstructions": "## Author instructions\n\n- Establish the stakeholder, desired outcome and value before defining scope. Inspect relevant existing behavior and cards; consult RAG and authoritative external sources when relevant.\n- Keep the Story coherent and small enough to deliver as a meaningful increment. Resolve blocking scope decisions with the Product Owner.\n- Define observable acceptance outcomes, not implementation steps or Task-level test plans. Include relevant failure paths and quality constraints.\n- Identify real dependencies and avoid speculative requirements or duplication.\n- Follow each section requirement. Submit only the contract headings and their content, in the declared order, using compact bold Markdown. Do not submit instructions, metadata or boundary markers.\n\n## Description contract\n\nRequirement metadata: `required` = present, nonblank, not the literal None; `required_allow_none` = present, nonblank, literal None permitted; `optional` = may be absent, but must be nonblank if supplied. NOMOS validates structure only, not semantic quality. All sections in this version must be present.",
    "text": "**Goal**\nDescribe the desired outcome, who benefits and why it matters. Use As a / I want / So that when useful, including for internal engineering stakeholders.\n\n**Context**\nSummarize the relevant current situation and motivation. Include only information needed to understand the Story.\n\n**Scope**\nDefine the smallest coherent outcome to deliver, including relevant boundaries and exclusions. Leave implementation steps to Tasks.\n\n**Acceptance Criteria**\nList observable, testable outcomes that demonstrate the Story meets its goal. Include relevant failure paths and quality constraints. Use simple bullets; use Given / When / Then when it improves clarity.\n\n**Dependencies**\nIdentify prerequisite Stories or external blockers, or write None.",
    "fieldRules": {
      "Goal": {
        "requirement": "required",
        "instructions": "Describe the desired outcome, who benefits and why it matters. Use As a / I want / So that when useful, including for internal engineering stakeholders."
      },
      "Context": {
        "requirement": "required",
        "instructions": "Summarize the relevant current situation and motivation. Include only information needed to understand the Story."
      },
      "Scope": {
        "requirement": "required",
        "instructions": "Define the smallest coherent outcome to deliver, including relevant boundaries and exclusions. Leave implementation steps to Tasks."
      },
      "Acceptance Criteria": {
        "requirement": "required",
        "instructions": "List observable, testable outcomes that demonstrate the Story meets its goal. Include relevant failure paths and quality constraints. Use simple bullets; use Given / When / Then when it improves clarity."
      },
      "Dependencies": {
        "requirement": "required_allow_none",
        "instructions": "Identify prerequisite Stories or external blockers, or write None."
      }
    }
  },
  {
    "type": "artifact",
    "id": "story-readiness",
    "name": "Story Readiness",
    "version": "1.0.0",
    "source": "templates/story-readiness-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "dcfc322e54197a88973e90777c85725c00b74f0fffd2f2ae2b702c85d202b83f",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Story**\nIdentify story and observed state.\n\n**Tasks**\nList task closure evidence.",
    "fieldRules": {
      "Story": {
        "requirement": "required",
        "instructions": "Identify story and observed state."
      },
      "Tasks": {
        "requirement": "required",
        "instructions": "List task closure evidence."
      }
    }
  },
  {
    "type": "description",
    "id": "task-description",
    "name": "Task description",
    "version": "1.0.0",
    "source": "templates/task-description-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "8b19bc0ea433c0754f416277ef0cfbc7bf494bc9340e0af65626cebe25e232fb",
    "agentInstructions": "## Author instructions\n\n- Inspect the relevant code, configuration, tests and existing cards before defining the Task. Consult RAG and authoritative external sources when relevant; record material findings in Context.\n- Keep the Task within its parent Story and define a coherent, independently verifiable scope. Resolve blocking decisions with the Product Owner.\n- Specify outcomes and constraints, not implementation code. Keep Acceptance / Evidence observable and measurable.\n- State the TDD Strategy at behavior, risk and test-level granularity; reserve detailed scenarios, fixtures and commands for the Implementation Blueprint. Justify non-applicability.\n- Avoid duplicating content across sections.\n- Follow each section requirement. Submit only the contract headings and their content, in the declared order, using compact bold Markdown. Do not submit instructions, metadata or boundary markers.\n\n## Description contract\n\nRequirement metadata: `required` = present, nonblank, not the literal None; `required_allow_none` = present, nonblank, literal None permitted; `optional` = may be absent, but must be nonblank if supplied. NOMOS validates structure only, not semantic quality. All sections in this version must be present.",
    "text": "**Purpose**\nState the objective and why the task matters.\n\n**Context**\nDescribe the verified baseline, problem, evidence and relevant references.\n\n**What to do**\nDefine the scope and expected behavior without unnecessarily prescribing implementation.\n\n**Deliverables**\nList the concrete outputs required.\n\n**Acceptance / Evidence**\nDefine measurable acceptance criteria and required verification evidence. Use simple bullet lists for individual criteria.\n\n**TDD Strategy**\nIdentify behaviors, test levels, regressions and priority risks. Require test-first development where applicable; justify exceptions. Leave detailed cases and commands to the Implementation Blueprint.\n\n**Do not**\nSpecify prohibited actions, scope boundaries and invariants to preserve.\n\n**Dependencies**\nIdentify prerequisites and blockers, or write None.\n\n**Documentation**\nIdentify canonical documentation changes, or write None.\n\n**Execution Notes**\nRecord relevant engineering constraints and guidance without repeating other sections, or write None.",
    "fieldRules": {
      "Purpose": {
        "requirement": "required",
        "instructions": "State the objective and why the task matters."
      },
      "Context": {
        "requirement": "required",
        "instructions": "Describe the verified baseline, problem, evidence and relevant references."
      },
      "What to do": {
        "requirement": "required",
        "instructions": "Define the scope and expected behavior without unnecessarily prescribing implementation."
      },
      "Deliverables": {
        "requirement": "required",
        "instructions": "List the concrete outputs required."
      },
      "Acceptance / Evidence": {
        "requirement": "required",
        "instructions": "Define measurable acceptance criteria and required verification evidence. Use simple bullet lists for individual criteria."
      },
      "TDD Strategy": {
        "requirement": "required",
        "instructions": "Identify behaviors, test levels, regressions and priority risks. Require test-first development where applicable; justify exceptions. Leave detailed cases and commands to the Implementation Blueprint."
      },
      "Do not": {
        "requirement": "required",
        "instructions": "Specify prohibited actions, scope boundaries and invariants to preserve."
      },
      "Dependencies": {
        "requirement": "required_allow_none",
        "instructions": "Identify prerequisites and blockers, or write None."
      },
      "Documentation": {
        "requirement": "required_allow_none",
        "instructions": "Identify canonical documentation changes, or write None."
      },
      "Execution Notes": {
        "requirement": "required_allow_none",
        "instructions": "Record relevant engineering constraints and guidance without repeating other sections, or write None."
      }
    }
  },
  {
    "type": "description",
    "id": "task-description",
    "name": "Task description",
    "version": "1.1.0",
    "source": "templates/task-description-v1.1.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "77fdaee23d40b83da8de4438c887b0a80d6544184d7b38f62c3c403c2484c42d",
    "agentInstructions": "## Author instructions\n\n- Inspect the relevant code, configuration, tests and existing cards before defining the Task. Consult RAG and authoritative external sources when relevant; record material findings in Context.\n- Classify the Task with exactly one Execution Type: Implementation, Investigation, Documentation, or Operation. Validation is a workflow state, not an Execution Type.\n- Keep the Task within its parent Story and define a coherent, independently verifiable scope. Resolve blocking decisions with the Product Owner.\n- Specify outcomes and constraints, not implementation code. Keep Acceptance / Evidence observable and measurable.\n- State the TDD Strategy at behavior, risk and test-level granularity; reserve detailed scenarios, fixtures and commands for the Implementation Blueprint. Justify non-applicability.\n- Avoid duplicating content across sections.\n- Follow each section requirement. Submit only the contract headings and their content, in the declared order, using compact bold Markdown. Do not submit instructions, metadata or boundary markers.\n\n## Description contract\n\nRequirement metadata: `required` = present, nonblank, not the literal None; `required_allow_none` = present, nonblank, literal None permitted; `optional` = may be absent, but must be nonblank if supplied. NOMOS validates structure plus the four-value Execution Type semantic contract. All sections in this version must be present.",
    "text": "**Execution Type**\nWrite exactly one value: Implementation, Investigation, Documentation, or Operation.\n\n**Purpose**\nState the objective and why the task matters.\n\n**Context**\nDescribe the verified baseline, problem, evidence and relevant references.\n\n**What to do**\nDefine the scope and expected behavior without unnecessarily prescribing implementation.\n\n**Deliverables**\nList the concrete outputs required.\n\n**Acceptance / Evidence**\nDefine measurable acceptance criteria and required verification evidence. Use simple bullet lists for individual criteria.\n\n**TDD Strategy**\nIdentify behaviors, test levels, regressions and priority risks. Require test-first development where applicable; justify exceptions. Leave detailed cases and commands to the Implementation Blueprint.\n\n**Do not**\nSpecify prohibited actions, scope boundaries and invariants to preserve.\n\n**Dependencies**\nIdentify prerequisites and blockers, or write None.\n\n**Documentation**\nIdentify canonical documentation changes, or write None.\n\n**Execution Notes**\nRecord relevant engineering constraints and guidance without repeating other sections, or write None.",
    "fieldRules": {
      "Execution Type": {
        "requirement": "required",
        "instructions": "Write exactly one value: Implementation, Investigation, Documentation, or Operation."
      },
      "Purpose": {
        "requirement": "required",
        "instructions": "State the objective and why the task matters."
      },
      "Context": {
        "requirement": "required",
        "instructions": "Describe the verified baseline, problem, evidence and relevant references."
      },
      "What to do": {
        "requirement": "required",
        "instructions": "Define the scope and expected behavior without unnecessarily prescribing implementation."
      },
      "Deliverables": {
        "requirement": "required",
        "instructions": "List the concrete outputs required."
      },
      "Acceptance / Evidence": {
        "requirement": "required",
        "instructions": "Define measurable acceptance criteria and required verification evidence. Use simple bullet lists for individual criteria."
      },
      "TDD Strategy": {
        "requirement": "required",
        "instructions": "Identify behaviors, test levels, regressions and priority risks. Require test-first development where applicable; justify exceptions. Leave detailed cases and commands to the Implementation Blueprint."
      },
      "Do not": {
        "requirement": "required",
        "instructions": "Specify prohibited actions, scope boundaries and invariants to preserve."
      },
      "Dependencies": {
        "requirement": "required_allow_none",
        "instructions": "Identify prerequisites and blockers, or write None."
      },
      "Documentation": {
        "requirement": "required_allow_none",
        "instructions": "Identify canonical documentation changes, or write None."
      },
      "Execution Notes": {
        "requirement": "required_allow_none",
        "instructions": "Record relevant engineering constraints and guidance without repeating other sections, or write None."
      }
    }
  },
  {
    "type": "artifact",
    "id": "implementation-blueprint",
    "name": "Implementation Blueprint",
    "version": "1.1.0",
    "source": "templates/to_do-in_progress-v1.1.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "74a8d7435b37f098d4fcd4c15179e046f8e4ede466099e43c5d8c4cb8e2e1e68",
    "agentInstructions": "## Author instructions\n\n- Inspect the actual source, configuration and tests before preparing the handoff. Record exact paths, symbols, line ranges and verified behavior.\n- Consult the RAG and relevant authoritative external sources; record findings and references that materially inform the plan.\n- Resolve blocking architectural decisions with the Product Owner before handoff. Do not invent requirements or expand scope.\n- Provide precise implementation directions, not implementation code.\n- Prepare the detailed test-first plan before implementation, including RED, GREEN and REFACTOR evidence where applicable.\n- Follow the requirement declared beneath each section heading. For required_allow_none, use None when not applicable; explain exceptions where relevant. Do not submit requirement metadata.\n- Submit only the contract sections as artifact content, using their exact names. Do not submit these author instructions or the boundary markers.\n\n## Artifact contract\n\nRequirement metadata: `required` = present, nonblank, not the literal None; `required_allow_none` = present, nonblank, literal None permitted; `optional` = may be absent, but must be nonblank if supplied. NOMOS checks structure only, not semantic quality. V13 requires all 15 sections, so none are optional in this version.",
    "text": "**Objective**\nState the exact task outcome and scope.\n\n**Verified baseline**\nRecord inspected source paths, line ranges, current behavior, relevant tests and observed evidence. Distinguish verified facts from assumptions.\n\n**Problem model**\nExplain the cause, affected behavior and boundary conditions.\n\n**Binding contracts**\nIdentify applicable workflow, API, schema and acceptance contracts.\n\n**Architecture / owners**\nIdentify existing component responsibilities and approved architectural constraints.\n\n**Files / interfaces**\nList exact paths, symbols and relevant line ranges. Specify what must change and where, without supplying implementation code.\n\n**Invariants**\nList behavior and contracts that must remain unchanged.\n\n**Risks / traps**\nIdentify failure modes, regressions and implementation pitfalls. Cite relevant RAG and authoritative external sources.\n\n**Focused test matrix**\nProvide the detailed TDD test plan: test locations, scenarios, inputs, expected outcomes, fixtures, doubles, commands and regression coverage. Specify RED before implementation, GREEN and REFACTOR verification. Justify non-applicable TDD for documentation-only work.\n\n**External proof plan**\nSpecify independent integration, runtime or external verification and relevant sources; use None when not applicable.\n\n**Evidence expected at handoff**\nSpecify required test outputs, changed files, verification results and deviations.\n\n**Operational steps and gates**\nGive the ordered execution plan, prerequisites, approval gates and verification commands.\n\n**Prohibited actions**\nState explicit scope exclusions and forbidden changes.\n\n**Stop condition**\nDefine completion and conditions requiring escalation.\n\n**Open questions**\nList unresolved decisions or write None. Resolve blocking questions before implementation.",
    "fieldRules": {
      "Objective": {
        "requirement": "required",
        "instructions": "State the exact task outcome and scope."
      },
      "Verified baseline": {
        "requirement": "required",
        "instructions": "Record inspected source paths, line ranges, current behavior, relevant tests and observed evidence. Distinguish verified facts from assumptions."
      },
      "Problem model": {
        "requirement": "required",
        "instructions": "Explain the cause, affected behavior and boundary conditions."
      },
      "Binding contracts": {
        "requirement": "required",
        "instructions": "Identify applicable workflow, API, schema and acceptance contracts."
      },
      "Architecture / owners": {
        "requirement": "required",
        "instructions": "Identify existing component responsibilities and approved architectural constraints."
      },
      "Files / interfaces": {
        "requirement": "required",
        "instructions": "List exact paths, symbols and relevant line ranges. Specify what must change and where, without supplying implementation code."
      },
      "Invariants": {
        "requirement": "required",
        "instructions": "List behavior and contracts that must remain unchanged."
      },
      "Risks / traps": {
        "requirement": "required_allow_none",
        "instructions": "Identify failure modes, regressions and implementation pitfalls. Cite relevant RAG and authoritative external sources."
      },
      "Focused test matrix": {
        "requirement": "required",
        "instructions": "Provide the detailed TDD test plan: test locations, scenarios, inputs, expected outcomes, fixtures, doubles, commands and regression coverage. Specify RED before implementation, GREEN and REFACTOR verification. Justify non-applicable TDD for documentation-only work."
      },
      "External proof plan": {
        "requirement": "required_allow_none",
        "instructions": "Specify independent integration, runtime or external verification and relevant sources; use None when not applicable."
      },
      "Evidence expected at handoff": {
        "requirement": "required",
        "instructions": "Specify required test outputs, changed files, verification results and deviations."
      },
      "Operational steps and gates": {
        "requirement": "required",
        "instructions": "Give the ordered execution plan, prerequisites, approval gates and verification commands."
      },
      "Prohibited actions": {
        "requirement": "required_allow_none",
        "instructions": "State explicit scope exclusions and forbidden changes."
      },
      "Stop condition": {
        "requirement": "required",
        "instructions": "Define completion and conditions requiring escalation."
      },
      "Open questions": {
        "requirement": "required_allow_none",
        "instructions": "List unresolved decisions or write None. Resolve blocking questions before implementation."
      }
    }
  },
  {
    "type": "artifact",
    "id": "implementation-blueprint",
    "name": "Implementation Blueprint",
    "version": "1.1.1",
    "source": "templates/to_do-in_progress-v1.1.1.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "ec541aac8067d4452f8264e87148e11e79fe30739dea4224078bb5a3bd391cfe",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- GPT must complete and deliver every non-code input before handoff: authored templates, fixtures that are business inputs, exact schemas, identifiers, configuration data, decisions and acceptance examples. Supply actual files or complete text, not placeholders or instructions for Claude to author them.\n- Inspect source and tests, consult global RAG and authoritative external sources, and resolve blocking decisions. Expand the Task TDD Strategy into a detailed test-first plan.\n- Record exact branch/base, commit policy, input paths and verification. Inspect source and derive all baseline data from the exact intended base commit, never the current checkout unless it matches. Verify ancestry and baseline equivalence before handoff; do not depend on unrelated unmerged branches. Do not hand off until the input inventory is complete. Claude owns implementation code.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Objective**\nState the exact outcome and scope.\n\n**Verified baseline**\nRecord inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions.\n\n**Problem model**\nExplain cause, affected behavior and boundaries.\n\n**Binding contracts**\nIdentify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs.\n\n**Architecture / owners**\nIdentify component responsibilities and approved constraints.\n\n**Files / interfaces**\nList exact paths, symbols, interfaces and changes; identify all completed non-code inputs.\n\n**Invariants**\nList behavior and contracts to preserve.\n\n**Risks / traps**\nIdentify concrete failure modes and regressions.\n\n**Focused test matrix**\nExpand Task TDD Strategy into exact tests, fixtures, doubles, expected results and commands; RED, GREEN, REFACTOR.\n\n**External proof plan**\nSpecify independent runtime, integration and external verification.\n\n**Evidence expected at handoff**\nSpecify required test outputs, changed files, verification and deviations.\n\n**Operational steps and gates**\nGive ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist.\n\n**Prohibited actions**\nState explicit exclusions and forbidden changes.\n\n**Stop condition**\nDefine completion and escalation conditions.\n\n**Open questions**\nList unresolved nonblocking questions; resolve blockers before handoff.",
    "fieldRules": {
      "Objective": {
        "requirement": "required",
        "instructions": "State the exact outcome and scope."
      },
      "Verified baseline": {
        "requirement": "required",
        "instructions": "Record inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions."
      },
      "Problem model": {
        "requirement": "required",
        "instructions": "Explain cause, affected behavior and boundaries."
      },
      "Binding contracts": {
        "requirement": "required",
        "instructions": "Identify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs."
      },
      "Architecture / owners": {
        "requirement": "required",
        "instructions": "Identify component responsibilities and approved constraints."
      },
      "Files / interfaces": {
        "requirement": "required",
        "instructions": "List exact paths, symbols, interfaces and changes; identify all completed non-code inputs."
      },
      "Invariants": {
        "requirement": "required",
        "instructions": "List behavior and contracts to preserve."
      },
      "Risks / traps": {
        "requirement": "required_allow_none",
        "instructions": "Identify concrete failure modes and regressions."
      },
      "Focused test matrix": {
        "requirement": "required",
        "instructions": "Expand Task TDD Strategy into exact tests, fixtures, doubles, expected results and commands; RED, GREEN, REFACTOR."
      },
      "External proof plan": {
        "requirement": "required_allow_none",
        "instructions": "Specify independent runtime, integration and external verification."
      },
      "Evidence expected at handoff": {
        "requirement": "required",
        "instructions": "Specify required test outputs, changed files, verification and deviations."
      },
      "Operational steps and gates": {
        "requirement": "required",
        "instructions": "Give ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist."
      },
      "Prohibited actions": {
        "requirement": "required",
        "instructions": "State explicit exclusions and forbidden changes."
      },
      "Stop condition": {
        "requirement": "required",
        "instructions": "Define completion and escalation conditions."
      },
      "Open questions": {
        "requirement": "required_allow_none",
        "instructions": "List unresolved nonblocking questions; resolve blockers before handoff."
      }
    }
  },
  {
    "type": "artifact",
    "id": "implementation-blueprint",
    "name": "Implementation Blueprint",
    "version": "1.3.0",
    "source": "templates/to_do-in_progress-v1.3.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "91455dc3daa8ccb563bfb1e50ea2144f37396a42bffcddb7f0be5917fd9adac0",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- GPT must complete and deliver every non-code input before handoff: authored templates, fixtures that are business inputs, exact schemas, identifiers, configuration data, decisions and acceptance examples. Supply actual files or complete text, not placeholders or instructions for Claude to author them.\n- Inspect source and tests, consult global RAG and authoritative external sources, and resolve blocking decisions. Expand the Task TDD Strategy into a detailed test-first plan.\n- Record exact branch/base, commit policy, input paths and verification. Do not hand off until the input inventory is complete. Claude owns implementation code.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Objective**\nState the exact outcome and scope.\n\n**Verified baseline**\nRecord inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions.\n\n**Execution context**\nIdentify branch, environment, prerequisites and execution constraints.\n\n**Problem model**\nExplain cause, affected behavior and boundaries.\n\n**Binding contracts**\nIdentify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs.\n\n**Architecture / owners**\nIdentify component responsibilities and approved constraints.\n\n**Files / interfaces**\nList exact paths, symbols, interfaces and changes; identify all completed non-code inputs.\n\n**Invariants**\nList behavior and contracts to preserve.\n\n**Risks / traps**\nIdentify concrete failure modes and regressions.\n\n**TDD knowledge check**\nRecord applicable testing principles and concrete implications.\n\n**TDD test plan**\nExpand Task TDD Strategy into exact test locations, cases, fixtures, doubles, expected results and commands; RED, GREEN, REFACTOR.\n\n**External proof plan**\nSpecify independent runtime, integration and external verification.\n\n**Evidence expected at handoff**\nSpecify required test outputs, changed files, verification and deviations.\n\n**Operational steps and gates**\nGive ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist.\n\n**Prohibited actions**\nState explicit exclusions and forbidden changes.\n\n**Stop condition**\nDefine completion and escalation conditions.\n\n**Open questions**\nList unresolved nonblocking questions; resolve blockers before handoff.",
    "fieldRules": {
      "Objective": {
        "requirement": "required",
        "instructions": "State the exact outcome and scope."
      },
      "Verified baseline": {
        "requirement": "required",
        "instructions": "Record inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions."
      },
      "Execution context": {
        "requirement": "required",
        "instructions": "Identify branch, environment, prerequisites and execution constraints."
      },
      "Problem model": {
        "requirement": "required",
        "instructions": "Explain cause, affected behavior and boundaries."
      },
      "Binding contracts": {
        "requirement": "required",
        "instructions": "Identify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs."
      },
      "Architecture / owners": {
        "requirement": "required",
        "instructions": "Identify component responsibilities and approved constraints."
      },
      "Files / interfaces": {
        "requirement": "required",
        "instructions": "List exact paths, symbols, interfaces and changes; identify all completed non-code inputs."
      },
      "Invariants": {
        "requirement": "required",
        "instructions": "List behavior and contracts to preserve."
      },
      "Risks / traps": {
        "requirement": "required_allow_none",
        "instructions": "Identify concrete failure modes and regressions."
      },
      "TDD knowledge check": {
        "requirement": "required",
        "instructions": "Record applicable testing principles and concrete implications."
      },
      "TDD test plan": {
        "requirement": "required",
        "instructions": "Expand Task TDD Strategy into exact test locations, cases, fixtures, doubles, expected results and commands; RED, GREEN, REFACTOR."
      },
      "External proof plan": {
        "requirement": "required_allow_none",
        "instructions": "Specify independent runtime, integration and external verification."
      },
      "Evidence expected at handoff": {
        "requirement": "required",
        "instructions": "Specify required test outputs, changed files, verification and deviations."
      },
      "Operational steps and gates": {
        "requirement": "required",
        "instructions": "Give ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist."
      },
      "Prohibited actions": {
        "requirement": "required",
        "instructions": "State explicit exclusions and forbidden changes."
      },
      "Stop condition": {
        "requirement": "required",
        "instructions": "Define completion and escalation conditions."
      },
      "Open questions": {
        "requirement": "required_allow_none",
        "instructions": "List unresolved nonblocking questions; resolve blockers before handoff."
      }
    }
  },
  {
    "type": "artifact",
    "id": "implementation-blueprint",
    "name": "Implementation Blueprint",
    "version": "1.4.0",
    "source": "templates/to_do-in_progress-v1.4.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "0a6188c4933fdad3c46cd6949e63e4226b5f57f514c154cbe7160f301868c68e",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- GPT must complete and deliver every non-code input before handoff: authored templates, fixtures that are business inputs, exact schemas, identifiers, configuration data, decisions and acceptance examples. Supply actual files or complete text, not placeholders or instructions for Claude to author them.\n- Inspect source and tests, consult global RAG and authoritative external sources, and resolve blocking decisions. Expand the Task TDD Strategy into a detailed test-first plan.\n- Before transition, GPT must provide an exhaustive, verified, task-specific inventory: exact source/test/config paths and symbols, current behavior, consumers, dependencies, fixtures, data, versioned contracts, compatibility risks, test commands and evidence. State explicitly what is unchanged.\n- Every requested implementation must have concrete executor-ready scope and acceptance examples; no audit, discovery, research, architectural decision or input authoring may be delegated to Claude. If there is no proven change to implement, do not transition to In Progress.\n- Record exact branch/base, commit policy, input paths and verification. Do not hand off until the input inventory is complete. Claude owns implementation code.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Objective**\nState the exact outcome and scope.\n\n**Verified baseline**\nRecord inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions.\n\n**Execution context**\nIdentify branch, environment, prerequisites and execution constraints.\n\n**Problem model**\nState the reproduced defect or exact approved change, observed versus expected behavior, cause and boundaries. For an audit with no demonstrated change, explicitly prohibit executor handoff.\n\n**Binding contracts**\nIdentify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs.\n\n**Architecture / owners**\nIdentify component responsibilities and approved constraints.\n\n**Files / interfaces**\nProvide the complete, verified source/test/config inventory: exact paths, symbols, current behavior, call sites, consumers, dependencies, fixtures and version selectors. Identify each concrete executor change and each unchanged boundary; identify all completed non-code inputs. No generic investigation tasks.\n\n**Invariants**\nList behavior and contracts to preserve.\n\n**Risks / traps**\nIdentify concrete failure modes and regressions.\n\n**TDD knowledge check**\nRecord applicable testing principles and concrete implications.\n\n**TDD test plan**\nExpand Task TDD Strategy into exact test locations, named RED cases, inputs, fixtures, doubles, expected results, commands, GREEN/REFACTOR gates and regression coverage. No discovery or test design delegated to executor.\n\n**External proof plan**\nSpecify independent runtime, integration and external verification.\n\n**Evidence expected at handoff**\nSpecify required test outputs, changed files, verification and deviations.\n\n**Operational steps and gates**\nGive ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist.\n\n**Prohibited actions**\nState explicit exclusions and forbidden changes.\n\n**Stop condition**\nDefine objective completion and escalation conditions. Before handoff GPT must answer: can Claude complete without a Request for missing inventory, requirements, test data or architecture? If yes is not evidence-backed, block transition and finish GPT work first.\n\n**Open questions**\nList unresolved nonblocking questions; resolve blockers before handoff.",
    "fieldRules": {
      "Objective": {
        "requirement": "required",
        "instructions": "State the exact outcome and scope."
      },
      "Verified baseline": {
        "requirement": "required",
        "instructions": "Record inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions."
      },
      "Execution context": {
        "requirement": "required",
        "instructions": "Identify branch, environment, prerequisites and execution constraints."
      },
      "Problem model": {
        "requirement": "required",
        "instructions": "State the reproduced defect or exact approved change, observed versus expected behavior, cause and boundaries. For an audit with no demonstrated change, explicitly prohibit executor handoff."
      },
      "Binding contracts": {
        "requirement": "required",
        "instructions": "Identify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs."
      },
      "Architecture / owners": {
        "requirement": "required",
        "instructions": "Identify component responsibilities and approved constraints."
      },
      "Files / interfaces": {
        "requirement": "required",
        "instructions": "Provide the complete, verified source/test/config inventory: exact paths, symbols, current behavior, call sites, consumers, dependencies, fixtures and version selectors. Identify each concrete executor change and each unchanged boundary; identify all completed non-code inputs. No generic investigation tasks."
      },
      "Invariants": {
        "requirement": "required",
        "instructions": "List behavior and contracts to preserve."
      },
      "Risks / traps": {
        "requirement": "required_allow_none",
        "instructions": "Identify concrete failure modes and regressions."
      },
      "TDD knowledge check": {
        "requirement": "required",
        "instructions": "Record applicable testing principles and concrete implications."
      },
      "TDD test plan": {
        "requirement": "required",
        "instructions": "Expand Task TDD Strategy into exact test locations, named RED cases, inputs, fixtures, doubles, expected results, commands, GREEN/REFACTOR gates and regression coverage. No discovery or test design delegated to executor."
      },
      "External proof plan": {
        "requirement": "required_allow_none",
        "instructions": "Specify independent runtime, integration and external verification."
      },
      "Evidence expected at handoff": {
        "requirement": "required",
        "instructions": "Specify required test outputs, changed files, verification and deviations."
      },
      "Operational steps and gates": {
        "requirement": "required",
        "instructions": "Give ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist."
      },
      "Prohibited actions": {
        "requirement": "required",
        "instructions": "State explicit exclusions and forbidden changes."
      },
      "Stop condition": {
        "requirement": "required",
        "instructions": "Define objective completion and escalation conditions. Before handoff GPT must answer: can Claude complete without a Request for missing inventory, requirements, test data or architecture? If yes is not evidence-backed, block transition and finish GPT work first."
      },
      "Open questions": {
        "requirement": "required_allow_none",
        "instructions": "List unresolved nonblocking questions; resolve blockers before handoff."
      }
    }
  },
  {
    "type": "artifact",
    "id": "implementation-blueprint",
    "name": "Implementation Blueprint",
    "version": "1.4.1",
    "source": "templates/to_do-in_progress-v1.4.1.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "bdfe52ccfd382757ab7183bfc9b210120cd229c1a6b34e5e3aa829d5aed45184",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- GPT must complete and deliver every non-code input before handoff: authored templates, fixtures that are business inputs, exact schemas, identifiers, configuration data, decisions and acceptance examples. Supply actual files or complete text, not placeholders or instructions for Claude to author them.\n- Inspect source and tests, consult global RAG and authoritative external sources, and resolve blocking decisions. Expand the Task TDD Strategy into a detailed test-first plan.\n- Before transition, GPT must provide an exhaustive, verified, task-specific inventory: exact source/test/config paths and symbols, current behavior, consumers, dependencies, fixtures, data, versioned contracts, compatibility risks, test commands and evidence. State explicitly what is unchanged.\n- Every requested implementation must have concrete executor-ready scope and acceptance examples; no audit, discovery, research, architectural decision or input authoring may be delegated to Claude. If there is no proven change to implement, do not transition to In Progress.\n- Record exact branch/base, commit policy, input paths and verification. Do not hand off until the input inventory is complete. Claude owns implementation code.\n\n## Mandatory GPT preflight checklist (before To Do -> In Progress)\n\nEvery item below is a **hard gate**, not an instruction to the executor. Record the supporting file:line, test output, artifact path, or decision in the corresponding contract section. A claim of \"checked\" without evidence is a failure.\n\n- [ ] **Read the actual Task and dependencies:** verify the current Taiga/NOMOS card, approved scope, acceptance criteria, predecessors, current branch, dirty files and versioned workflow.\n- [ ] **Trace the complete relevant code path:** inspect source, call sites, writers, persistence, API, connector, UI and tests as applicable; provide the task-specific ownership/consumer matrix with exact file:line evidence. Do not substitute filenames or presumed architecture for tracing.\n- [ ] **Finish GPT-owned discovery:** reproduce the defect or establish the exact approved change; identify root cause, affected inputs, exact implementation locations and unchanged boundaries. If the Task is an audit, deliver its findings and inventory **before** handoff, not as Claude's first assignment.\n- [ ] **Resolve decisions and provide inputs:** settle architecture, schemas, fixtures, examples, configuration and data needed for implementation. Obtain PO approval for decisions outside delegated authority. No placeholders or \"investigate/decide/design\" steps for Claude.\n- [ ] **Specify executable TDD:** named RED tests, exact test files, fixtures/doubles, commands, expected failures, minimal GREEN change, regression/negative tests and acceptance evidence. RED must target a demonstrated defect or an approved new behavior; never manufacture a failure for a no-op audit.\n- [ ] **Verify feasibility independently:** check that all prerequisites and tools exist, the implementation is bounded, and no unanswered question can reasonably force a Request. Review the proposed handoff adversarially from the executor's perspective.\n- [ ] **Go/no-go:** if any item is incomplete or unproven, **DO NOT** execute the NOMOS transition. Finish GPT work or request a real PO decision. If no implementation remains, report the audit/no-op without sending Claude to In Progress.\n\nThis checklist is a manual GPT release gate until NOMOS enforces it mechanically; its presence in the template does not by itself implement server-side enforcement.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Objective**\nState the exact outcome and scope.\n\n**Verified baseline**\nRecord inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions.\n\n**Execution context**\nIdentify branch, environment, prerequisites and execution constraints.\n\n**Problem model**\nState the reproduced defect or exact approved change, observed versus expected behavior, cause and boundaries. For an audit with no demonstrated change, explicitly prohibit executor handoff.\n\n**Binding contracts**\nIdentify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs.\n\n**Architecture / owners**\nIdentify component responsibilities and approved constraints.\n\n**Files / interfaces**\nProvide the complete, verified source/test/config inventory: exact paths, symbols, current behavior, call sites, consumers, dependencies, fixtures and version selectors. Identify each concrete executor change and each unchanged boundary; identify all completed non-code inputs. No generic investigation tasks.\n\n**Invariants**\nList behavior and contracts to preserve.\n\n**Risks / traps**\nIdentify concrete failure modes and regressions.\n\n**TDD knowledge check**\nRecord applicable testing principles and concrete implications.\n\n**TDD test plan**\nExpand Task TDD Strategy into exact test locations, named RED cases, inputs, fixtures, doubles, expected results, commands, GREEN/REFACTOR gates and regression coverage. No discovery or test design delegated to executor.\n\n**External proof plan**\nSpecify independent runtime, integration and external verification.\n\n**Evidence expected at handoff**\nSpecify required test outputs, changed files, verification and deviations.\n\n**Operational steps and gates**\nGive ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist.\n\n**Prohibited actions**\nState explicit exclusions and forbidden changes.\n\n**Stop condition**\nDefine objective completion and escalation conditions. Before handoff GPT must answer: can Claude complete without a Request for missing inventory, requirements, test data or architecture? If yes is not evidence-backed, block transition and finish GPT work first.\n\n**Open questions**\nList unresolved nonblocking questions; resolve blockers before handoff.",
    "fieldRules": {
      "Objective": {
        "requirement": "required",
        "instructions": "State the exact outcome and scope."
      },
      "Verified baseline": {
        "requirement": "required",
        "instructions": "Record inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions."
      },
      "Execution context": {
        "requirement": "required",
        "instructions": "Identify branch, environment, prerequisites and execution constraints."
      },
      "Problem model": {
        "requirement": "required",
        "instructions": "State the reproduced defect or exact approved change, observed versus expected behavior, cause and boundaries. For an audit with no demonstrated change, explicitly prohibit executor handoff."
      },
      "Binding contracts": {
        "requirement": "required",
        "instructions": "Identify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs."
      },
      "Architecture / owners": {
        "requirement": "required",
        "instructions": "Identify component responsibilities and approved constraints."
      },
      "Files / interfaces": {
        "requirement": "required",
        "instructions": "Provide the complete, verified source/test/config inventory: exact paths, symbols, current behavior, call sites, consumers, dependencies, fixtures and version selectors. Identify each concrete executor change and each unchanged boundary; identify all completed non-code inputs. No generic investigation tasks."
      },
      "Invariants": {
        "requirement": "required",
        "instructions": "List behavior and contracts to preserve."
      },
      "Risks / traps": {
        "requirement": "required_allow_none",
        "instructions": "Identify concrete failure modes and regressions."
      },
      "TDD knowledge check": {
        "requirement": "required",
        "instructions": "Record applicable testing principles and concrete implications."
      },
      "TDD test plan": {
        "requirement": "required",
        "instructions": "Expand Task TDD Strategy into exact test locations, named RED cases, inputs, fixtures, doubles, expected results, commands, GREEN/REFACTOR gates and regression coverage. No discovery or test design delegated to executor."
      },
      "External proof plan": {
        "requirement": "required_allow_none",
        "instructions": "Specify independent runtime, integration and external verification."
      },
      "Evidence expected at handoff": {
        "requirement": "required",
        "instructions": "Specify required test outputs, changed files, verification and deviations."
      },
      "Operational steps and gates": {
        "requirement": "required",
        "instructions": "Give ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist."
      },
      "Prohibited actions": {
        "requirement": "required",
        "instructions": "State explicit exclusions and forbidden changes."
      },
      "Stop condition": {
        "requirement": "required",
        "instructions": "Define objective completion and escalation conditions. Before handoff GPT must answer: can Claude complete without a Request for missing inventory, requirements, test data or architecture? If yes is not evidence-backed, block transition and finish GPT work first."
      },
      "Open questions": {
        "requirement": "required_allow_none",
        "instructions": "List unresolved nonblocking questions; resolve blockers before handoff."
      }
    }
  },
  {
    "type": "artifact",
    "id": "implementation-blueprint",
    "name": "Implementation Blueprint",
    "version": "1.4.2",
    "source": "templates/to_do-in_progress-v1.4.2.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "ded8d3a66018af0abe4df829801bd41637bd4444b95f0cbf1773b5cde03138d7",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- GPT must complete and deliver every non-code input before handoff: authored templates, fixtures that are business inputs, exact schemas, identifiers, configuration data, decisions and acceptance examples. Supply actual files or complete text, not placeholders or instructions for Claude to author them.\n- Inspect source and tests, consult global RAG and authoritative external sources, and resolve blocking decisions. Expand the Task TDD Strategy into a detailed test-first plan.\n- Before transition, GPT must provide an exhaustive, verified, task-specific inventory: exact source/test/config paths and symbols, current behavior, consumers, dependencies, fixtures, data, versioned contracts, compatibility risks, test commands and evidence. State explicitly what is unchanged.\n- Every requested implementation must have concrete executor-ready scope and acceptance examples; no audit, discovery, research, architectural decision or input authoring may be delegated to Claude. If there is no proven change to implement, do not transition to In Progress.\n- Record exact branch/base, commit policy, input paths and verification. Do not hand off until the input inventory is complete. Claude owns implementation code.\n\n## Mandatory execution classification\n\nBefore any To Do -> In Progress transition, classify the Task by its required **Execution Type**. Exactly one value is allowed:\n\n- **Implementation** — concrete product code, tests, or code-owned configuration must be written or changed. This is executor work and may be handed to the configured implementation actor.\n- **Investigation** — research, audit, diagnosis, analysis, or evidence gathering. GPT executes it; do not hand it to a code executor.\n- **Documentation** — creation, correction, or consolidation of documentation without product-code implementation. GPT executes it; do not hand it to a code executor.\n- **Operation** — Git/GitLab, CI/CD, deployment, infrastructure, or operational configuration work. GPT executes it unless the configured actor policy explicitly changes.\n\n`Validation` is not an Execution Type; it is a workflow state. Actor names are not part of this artifact contract: actor selection is derived from the project configuration for the selected Execution Type. If the Task is not **Implementation**, do not create an implementation handoff for a code executor.\n\n## Mandatory GPT preflight checklist (before To Do -> In Progress)\n\nEvery item below is a **hard gate**, not an instruction to the executor. Record the supporting file:line, test output, artifact path, or decision in the corresponding contract section. A claim of \"checked\" without evidence is a failure.\n\n- [ ] **Classify execution:** record exactly one Execution Type — Implementation, Investigation, Documentation, or Operation — and verify that the selected actor follows the project mapping for that type. Only Implementation may proceed as a code-executor handoff.\n- [ ] **Read the actual Task and dependencies:** verify the current Taiga/NOMOS card, approved scope, acceptance criteria, predecessors, current branch, dirty files and versioned workflow.\n- [ ] **Trace the complete relevant code path:** inspect source, call sites, writers, persistence, API, connector, UI and tests as applicable; provide the task-specific ownership/consumer matrix with exact file:line evidence. Do not substitute filenames or presumed architecture for tracing.\n- [ ] **Finish GPT-owned discovery:** reproduce the defect or establish the exact approved change; identify root cause, affected inputs, exact implementation locations and unchanged boundaries. If the Task is an audit, deliver its findings and inventory **before** handoff, not as Claude's first assignment.\n- [ ] **Resolve decisions and provide inputs:** settle architecture, schemas, fixtures, examples, configuration and data needed for implementation. Obtain PO approval for decisions outside delegated authority. No placeholders or \"investigate/decide/design\" steps for Claude.\n- [ ] **Specify executable TDD:** named RED tests, exact test files, fixtures/doubles, commands, expected failures, minimal GREEN change, regression/negative tests and acceptance evidence. RED must target a demonstrated defect or an approved new behavior; never manufacture a failure for a no-op audit.\n- [ ] **Verify feasibility independently:** check that all prerequisites and tools exist, the implementation is bounded, and no unanswered question can reasonably force a Request. Review the proposed handoff adversarially from the executor's perspective.\n- [ ] **Go/no-go:** if any item is incomplete or unproven, **DO NOT** execute the NOMOS transition. Finish GPT work or request a real PO decision. If no implementation remains, report the audit/no-op without sending Claude to In Progress.\n\nThis checklist is a manual GPT release gate until NOMOS enforces it mechanically; its presence in the template does not by itself implement server-side enforcement.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Execution Type**\nWrite exactly one value: Implementation, Investigation, Documentation, or Operation.\n\n**Objective**\nState the exact outcome and scope.\n\n**Verified baseline**\nRecord inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions.\n\n**Execution context**\nIdentify branch, environment, prerequisites and execution constraints.\n\n**Problem model**\nState the reproduced defect or exact approved change, observed versus expected behavior, cause and boundaries. For an audit with no demonstrated change, explicitly prohibit executor handoff.\n\n**Binding contracts**\nIdentify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs.\n\n**Architecture / owners**\nIdentify component responsibilities and approved constraints.\n\n**Files / interfaces**\nProvide the complete, verified source/test/config inventory: exact paths, symbols, current behavior, call sites, consumers, dependencies, fixtures and version selectors. Identify each concrete executor change and each unchanged boundary; identify all completed non-code inputs. No generic investigation tasks.\n\n**Invariants**\nList behavior and contracts to preserve.\n\n**Risks / traps**\nIdentify concrete failure modes and regressions.\n\n**TDD knowledge check**\nRecord applicable testing principles and concrete implications.\n\n**TDD test plan**\nExpand Task TDD Strategy into exact test locations, named RED cases, inputs, fixtures, doubles, expected results, commands, GREEN/REFACTOR gates and regression coverage. No discovery or test design delegated to executor.\n\n**External proof plan**\nSpecify independent runtime, integration and external verification.\n\n**Evidence expected at handoff**\nSpecify required test outputs, changed files, verification and deviations.\n\n**Operational steps and gates**\nGive ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist.\n\n**Prohibited actions**\nState explicit exclusions and forbidden changes.\n\n**Stop condition**\nDefine objective completion and escalation conditions. Before handoff GPT must answer: can Claude complete without a Request for missing inventory, requirements, test data or architecture? If yes is not evidence-backed, block transition and finish GPT work first.\n\n**Open questions**\nList unresolved nonblocking questions; resolve blockers before handoff.",
    "fieldRules": {
      "Execution Type": {
        "requirement": "required",
        "instructions": "Write exactly one value: Implementation, Investigation, Documentation, or Operation."
      },
      "Objective": {
        "requirement": "required",
        "instructions": "State the exact outcome and scope."
      },
      "Verified baseline": {
        "requirement": "required",
        "instructions": "Record inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions."
      },
      "Execution context": {
        "requirement": "required",
        "instructions": "Identify branch, environment, prerequisites and execution constraints."
      },
      "Problem model": {
        "requirement": "required",
        "instructions": "State the reproduced defect or exact approved change, observed versus expected behavior, cause and boundaries. For an audit with no demonstrated change, explicitly prohibit executor handoff."
      },
      "Binding contracts": {
        "requirement": "required",
        "instructions": "Identify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs."
      },
      "Architecture / owners": {
        "requirement": "required",
        "instructions": "Identify component responsibilities and approved constraints."
      },
      "Files / interfaces": {
        "requirement": "required",
        "instructions": "Provide the complete, verified source/test/config inventory: exact paths, symbols, current behavior, call sites, consumers, dependencies, fixtures and version selectors. Identify each concrete executor change and each unchanged boundary; identify all completed non-code inputs. No generic investigation tasks."
      },
      "Invariants": {
        "requirement": "required",
        "instructions": "List behavior and contracts to preserve."
      },
      "Risks / traps": {
        "requirement": "required_allow_none",
        "instructions": "Identify concrete failure modes and regressions."
      },
      "TDD knowledge check": {
        "requirement": "required",
        "instructions": "Record applicable testing principles and concrete implications."
      },
      "TDD test plan": {
        "requirement": "required",
        "instructions": "Expand Task TDD Strategy into exact test locations, named RED cases, inputs, fixtures, doubles, expected results, commands, GREEN/REFACTOR gates and regression coverage. No discovery or test design delegated to executor."
      },
      "External proof plan": {
        "requirement": "required_allow_none",
        "instructions": "Specify independent runtime, integration and external verification."
      },
      "Evidence expected at handoff": {
        "requirement": "required",
        "instructions": "Specify required test outputs, changed files, verification and deviations."
      },
      "Operational steps and gates": {
        "requirement": "required",
        "instructions": "Give ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist."
      },
      "Prohibited actions": {
        "requirement": "required",
        "instructions": "State explicit exclusions and forbidden changes."
      },
      "Stop condition": {
        "requirement": "required",
        "instructions": "Define objective completion and escalation conditions. Before handoff GPT must answer: can Claude complete without a Request for missing inventory, requirements, test data or architecture? If yes is not evidence-backed, block transition and finish GPT work first."
      },
      "Open questions": {
        "requirement": "required_allow_none",
        "instructions": "List unresolved nonblocking questions; resolve blockers before handoff."
      }
    }
  },
  {
    "type": "artifact",
    "id": "validation-approval",
    "name": "Validation Approval",
    "version": "1.0.0",
    "source": "templates/validation-done-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "dfb1a6af33a065dce43c202fa5c463e126aefb8ca3e2e2b070ee41d9860d2383",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Commits validated**\nIdentify exact commits independently reviewed.\n\n**Cumulative diff review**\nReview cumulative diff against approved scope.\n\n**Contracts rechecked**\nVerify binding contracts against actual behavior.\n\n**Owners rechecked**\nVerify ownership and transition authority.\n\n**Tests verified**\nReport independently verified tests and results.\n\n**Runtime evidence verified**\nReport independently verified runtime evidence or non-applicability.\n\n**Regression hunt**\nDescribe targeted independent regression checks and findings.\n\n**Issues created**\nList actual issue references or None.\n\n**Known limits**\nDisclose remaining limitations and unverified behavior.\n\n**PO gates not run**\nIdentify outstanding PO gates or None.\n\n**Verdict**\nState approval or rejection with rationale and remaining conditions.",
    "fieldRules": {
      "Commits validated": {
        "requirement": "required",
        "instructions": "Identify exact commits independently reviewed."
      },
      "Cumulative diff review": {
        "requirement": "required",
        "instructions": "Review cumulative diff against approved scope."
      },
      "Contracts rechecked": {
        "requirement": "required",
        "instructions": "Verify binding contracts against actual behavior."
      },
      "Owners rechecked": {
        "requirement": "required",
        "instructions": "Verify ownership and transition authority."
      },
      "Tests verified": {
        "requirement": "required",
        "instructions": "Report independently verified tests and results."
      },
      "Runtime evidence verified": {
        "requirement": "required_allow_none",
        "instructions": "Report independently verified runtime evidence or non-applicability."
      },
      "Regression hunt": {
        "requirement": "required",
        "instructions": "Describe targeted independent regression checks and findings."
      },
      "Issues created": {
        "requirement": "required_allow_none",
        "instructions": "List actual issue references or None."
      },
      "Known limits": {
        "requirement": "required_allow_none",
        "instructions": "Disclose remaining limitations and unverified behavior."
      },
      "PO gates not run": {
        "requirement": "required_allow_none",
        "instructions": "Identify outstanding PO gates or None."
      },
      "Verdict": {
        "requirement": "required",
        "instructions": "State approval or rejection with rationale and remaining conditions."
      }
    }
  },
  {
    "type": "artifact",
    "id": "correction-blueprint",
    "name": "Correction Blueprint",
    "version": "1.0.0",
    "source": "templates/validation-in_progress-v1.0.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "b1a9ac24b3756daa693eb50b55d4f9fb68f3897d5a699c40812374d77775e7d5",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- GPT must complete and deliver every non-code input before handoff: authored templates, fixtures that are business inputs, exact schemas, identifiers, configuration data, decisions and acceptance examples. Supply actual files or complete text, not placeholders or instructions for Claude to author them.\n- Inspect source and tests, consult global RAG and authoritative external sources, and resolve blocking decisions. Expand the Task TDD Strategy into a detailed test-first plan.\n- Record exact branch/base, commit policy, input paths and verification. Do not hand off until the input inventory is complete. Claude owns implementation code.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Objective**\nState the exact outcome and scope.\n\n**Verified baseline**\nRecord inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions.\n\n**Problem model**\nExplain cause, affected behavior and boundaries.\n\n**Cumulative audit scope**\nDefine full prior and current changes subject to revalidation.\n\n**Binding contracts**\nIdentify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs.\n\n**Architecture / owners**\nIdentify component responsibilities and approved constraints.\n\n**Implementation scope**\nSpecify correction boundaries and exact changes required.\n\n**Files / interfaces**\nList exact paths, symbols, interfaces and changes; identify all completed non-code inputs.\n\n**Invariants**\nList behavior and contracts to preserve.\n\n**Unchanged verified invariants**\nIdentify previously verified behavior that must remain unchanged.\n\n**Risks / traps**\nIdentify concrete failure modes and regressions.\n\n**Focused test matrix**\nExpand Task TDD Strategy into exact tests, fixtures, doubles, expected results and commands; RED, GREEN, REFACTOR.\n\n**Cumulative revalidation matrix**\nSpecify tests for corrected and previously validated behavior.\n\n**Evidence expected at handoff**\nSpecify required test outputs, changed files, verification and deviations.\n\n**Operational steps and gates**\nGive ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist.\n\n**Prohibited actions**\nState explicit exclusions and forbidden changes.\n\n**Stop condition**\nDefine completion and escalation conditions.\n\n**Open questions**\nList unresolved nonblocking questions; resolve blockers before handoff.",
    "fieldRules": {
      "Objective": {
        "requirement": "required",
        "instructions": "State the exact outcome and scope."
      },
      "Verified baseline": {
        "requirement": "required",
        "instructions": "Record inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions."
      },
      "Problem model": {
        "requirement": "required",
        "instructions": "Explain cause, affected behavior and boundaries."
      },
      "Cumulative audit scope": {
        "requirement": "required",
        "instructions": "Define full prior and current changes subject to revalidation."
      },
      "Binding contracts": {
        "requirement": "required",
        "instructions": "Identify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs."
      },
      "Architecture / owners": {
        "requirement": "required",
        "instructions": "Identify component responsibilities and approved constraints."
      },
      "Implementation scope": {
        "requirement": "required",
        "instructions": "Specify correction boundaries and exact changes required."
      },
      "Files / interfaces": {
        "requirement": "required",
        "instructions": "List exact paths, symbols, interfaces and changes; identify all completed non-code inputs."
      },
      "Invariants": {
        "requirement": "required",
        "instructions": "List behavior and contracts to preserve."
      },
      "Unchanged verified invariants": {
        "requirement": "required",
        "instructions": "Identify previously verified behavior that must remain unchanged."
      },
      "Risks / traps": {
        "requirement": "required_allow_none",
        "instructions": "Identify concrete failure modes and regressions."
      },
      "Focused test matrix": {
        "requirement": "required",
        "instructions": "Expand Task TDD Strategy into exact tests, fixtures, doubles, expected results and commands; RED, GREEN, REFACTOR."
      },
      "Cumulative revalidation matrix": {
        "requirement": "required",
        "instructions": "Specify tests for corrected and previously validated behavior."
      },
      "Evidence expected at handoff": {
        "requirement": "required",
        "instructions": "Specify required test outputs, changed files, verification and deviations."
      },
      "Operational steps and gates": {
        "requirement": "required",
        "instructions": "Give ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist."
      },
      "Prohibited actions": {
        "requirement": "required",
        "instructions": "State explicit exclusions and forbidden changes."
      },
      "Stop condition": {
        "requirement": "required",
        "instructions": "Define completion and escalation conditions."
      },
      "Open questions": {
        "requirement": "required_allow_none",
        "instructions": "List unresolved nonblocking questions; resolve blockers before handoff."
      }
    }
  },
  {
    "type": "artifact",
    "id": "correction-blueprint",
    "name": "Correction Blueprint",
    "version": "1.2.0",
    "source": "templates/validation-in_progress-v1.2.0.md",
    "sourceSha": "c033ab3a4e3ca4460737dfb7878974c60e250fc6",
    "sourceSha256": "1bd5fd13a83d5760b59a82fa1918f080eaf754fe7cad9ec6ae25e2e3ee5fa06b",
    "agentInstructions": "## Author instructions\n\n- Submit only the exact contract sections, in order; omit metadata and instructions.\n- Use observed evidence, distinguish facts from assumptions, and disclose limitations.\n- Use None only where the requirement permits it.\n- GPT must complete and deliver every non-code input before handoff: authored templates, fixtures that are business inputs, exact schemas, identifiers, configuration data, decisions and acceptance examples. Supply actual files or complete text, not placeholders or instructions for Claude to author them.\n- Inspect source and tests, consult global RAG and authoritative external sources, and resolve blocking decisions. Expand the Task TDD Strategy into a detailed test-first plan.\n- Record exact branch/base, commit policy, input paths and verification. Do not hand off until the input inventory is complete. Claude owns implementation code.\n\n## Artifact contract\n\nRequirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.",
    "text": "**Objective**\nState the exact outcome and scope.\n\n**Verified baseline**\nRecord inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions.\n\n**Execution context**\nIdentify branch, environment, prerequisites and execution constraints.\n\n**Problem model**\nExplain cause, affected behavior and boundaries.\n\n**Cumulative audit scope**\nDefine full prior and current changes subject to revalidation.\n\n**Binding contracts**\nIdentify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs.\n\n**Architecture / owners**\nIdentify component responsibilities and approved constraints.\n\n**Implementation scope**\nSpecify correction boundaries and exact changes required.\n\n**Files / interfaces**\nList exact paths, symbols, interfaces and changes; identify all completed non-code inputs.\n\n**Invariants**\nList behavior and contracts to preserve.\n\n**Unchanged verified invariants**\nIdentify previously verified behavior that must remain unchanged.\n\n**Risks / traps**\nIdentify concrete failure modes and regressions.\n\n**TDD knowledge check**\nRecord applicable testing principles and concrete implications.\n\n**TDD test plan**\nExpand Task TDD Strategy into exact test locations, cases, fixtures, doubles, expected results and commands; RED, GREEN, REFACTOR.\n\n**Cumulative revalidation matrix**\nSpecify tests for corrected and previously validated behavior.\n\n**Evidence expected at handoff**\nSpecify required test outputs, changed files, verification and deviations.\n\n**Operational steps and gates**\nGive ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist.\n\n**Prohibited actions**\nState explicit exclusions and forbidden changes.\n\n**Stop condition**\nDefine completion and escalation conditions.\n\n**Open questions**\nList unresolved nonblocking questions; resolve blockers before handoff.",
    "fieldRules": {
      "Objective": {
        "requirement": "required",
        "instructions": "State the exact outcome and scope."
      },
      "Verified baseline": {
        "requirement": "required",
        "instructions": "Record inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions."
      },
      "Execution context": {
        "requirement": "required",
        "instructions": "Identify branch, environment, prerequisites and execution constraints."
      },
      "Problem model": {
        "requirement": "required",
        "instructions": "Explain cause, affected behavior and boundaries."
      },
      "Cumulative audit scope": {
        "requirement": "required",
        "instructions": "Define full prior and current changes subject to revalidation."
      },
      "Binding contracts": {
        "requirement": "required",
        "instructions": "Identify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs."
      },
      "Architecture / owners": {
        "requirement": "required",
        "instructions": "Identify component responsibilities and approved constraints."
      },
      "Implementation scope": {
        "requirement": "required",
        "instructions": "Specify correction boundaries and exact changes required."
      },
      "Files / interfaces": {
        "requirement": "required",
        "instructions": "List exact paths, symbols, interfaces and changes; identify all completed non-code inputs."
      },
      "Invariants": {
        "requirement": "required",
        "instructions": "List behavior and contracts to preserve."
      },
      "Unchanged verified invariants": {
        "requirement": "required",
        "instructions": "Identify previously verified behavior that must remain unchanged."
      },
      "Risks / traps": {
        "requirement": "required_allow_none",
        "instructions": "Identify concrete failure modes and regressions."
      },
      "TDD knowledge check": {
        "requirement": "required",
        "instructions": "Record applicable testing principles and concrete implications."
      },
      "TDD test plan": {
        "requirement": "required",
        "instructions": "Expand Task TDD Strategy into exact test locations, cases, fixtures, doubles, expected results and commands; RED, GREEN, REFACTOR."
      },
      "Cumulative revalidation matrix": {
        "requirement": "required",
        "instructions": "Specify tests for corrected and previously validated behavior."
      },
      "Evidence expected at handoff": {
        "requirement": "required",
        "instructions": "Specify required test outputs, changed files, verification and deviations."
      },
      "Operational steps and gates": {
        "requirement": "required",
        "instructions": "Give ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist."
      },
      "Prohibited actions": {
        "requirement": "required",
        "instructions": "State explicit exclusions and forbidden changes."
      },
      "Stop condition": {
        "requirement": "required",
        "instructions": "Define completion and escalation conditions."
      },
      "Open questions": {
        "requirement": "required_allow_none",
        "instructions": "List unresolved nonblocking questions; resolve blockers before handoff."
      }
    }
  }
]
$recovery$::jsonb) AS r(id text, type text, version text, "agentInstructions" text, text text, "fieldRules" jsonb)
WHERE v.id = r.id AND v.type = r.type AND v.version = r.version AND v.body = r.text AND v.field_rules = r."fieldRules" AND v.agent_instructions IS NULL;
