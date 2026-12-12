import { useQueryClient } from "@tanstack/react-query";
import type { Project, WorkflowVersion } from "@nomos/shared";
import { useState } from "react";
import { keys, useActors, useVersions } from "../api/context.ts";
import { Loaded } from "../components/ui.tsx";
import { EditorView } from "../workflow/editor-view.tsx";

/** The version to edit: the newest draft, or else the active one (its first change starts a new draft). */
const editable = (versions: readonly WorkflowVersion[]) => versions.find((v) => v.status === "draft") ?? versions.find((v) => v.status === "active") ?? versions[0];

export function Workflow({ project }: { project: Project }) {
  const queries = useQueryClient();
  const versions = useVersions(project.id);
  const actors = useActors(project.id);
  const [opening, setOpening] = useState(0);
  const key = keys.versions(project.id);
  const store = (saved: WorkflowVersion) =>
    queries.setQueryData<WorkflowVersion[]>(key, (list = []) => [saved, ...list.filter((v) => v.number !== saved.number)].sort((a, b) => b.number - a.number));

  return (
    <Loaded query={versions}>{(list) => (
      <Loaded query={actors}>{(directory) => (
        <EditorView
          key={opening} project={project} version={editable(list)} directory={directory} onSaved={store}
          onReload={() => void queries.refetchQueries({ queryKey: key, exact: true }).then(() => setOpening((n) => n + 1))}
          activate={() => null}
        />
      )}</Loaded>
    )}</Loaded>
  );
}
