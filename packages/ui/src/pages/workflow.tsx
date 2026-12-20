import { useQueryClient } from "@tanstack/react-query";
import type { Project, WorkflowVersion } from "@nomos/shared";
import { useState } from "react";
import { keys, useActors, useVersions } from "../api/context.ts";
import { Loaded } from "../components/ui.tsx";
import { useRoute } from "../router.ts";
import { currentDraft } from "../workflow/current-draft.ts";
import { EditorView, type Flow } from "../workflow/editor-view.tsx";
import { navigate } from "../router.ts";

/** The version to edit: the one in the address, unless it was deleted; then the newest work, or else the one in force (its first change starts a new draft). */
const editable = (versions: readonly WorkflowVersion[], chosen: number | null) =>
  versions.find((v) => v.number === chosen) ?? currentDraft(versions) ?? versions.find((v) => v.status === "active") ?? versions[0];

export function Workflow({ project }: { project: Project }) {
  const queries = useQueryClient();
  const versions = useVersions(project.id);
  const actors = useActors(project.id);
  const { version: chosen } = useRoute();
  const [opening, setOpening] = useState(0);
  const [flow, setFlow] = useState<Flow>("task");
  const key = keys.versions(project.id);
  const store = async (saved: WorkflowVersion) => {
    await queries.cancelQueries({ queryKey: key });
    queries.setQueryData<WorkflowVersion[]>(key, (list = []) => [saved, ...list.filter((v) => v.number !== saved.number)].sort((a, b) => b.number - a.number));
  };

  return (
    <Loaded query={versions}>{(list) => (
      <Loaded query={actors}>{(directory) => (
        <EditorView
          key={`${chosen}-${opening}`} project={project} version={editable(list, chosen)} directory={directory} onSaved={store}
          onReload={() => void queries.refetchQueries({ queryKey: key, exact: true }).then(() => setOpening((n) => n + 1))}
          flow={flow} onFlow={setFlow}
          onOpen={(number) => { setOpening((n) => n + 1); navigate("workflow", project.id, number); }}
        />
      )}</Loaded>
    )}</Loaded>
  );
}
