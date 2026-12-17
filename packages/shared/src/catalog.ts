import { readTemplates } from "./template-files.ts";
import { TEMPLATE_FILES } from "./templates.gen.ts";

/** Everything templates/ defines, read once. */
export const { catalog: TEMPLATE_CATALOG, project: PROJECT_SEED, workflow: WORKFLOW_SEED } = readTemplates(TEMPLATE_FILES);

/** The section contracts an artifact of a workflow can copy. */
export const ARTIFACT_TEMPLATES = TEMPLATE_CATALOG.filter((t) => t.type === "artifact");
