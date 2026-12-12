import { useQueryClient } from "@tanstack/react-query";
import type { Project, WorkflowVersion } from "@nomos/shared";
import { useState } from "react";
import { keys, useActors, useVersions } from "../api/context.ts";
import { ActivateButton } from "../components/activation.tsx";
import { Loaded } from "../components/ui.tsx";
import { useRoute } from "../router.ts";
import { currentDraft } from "../workflow/current-draft.ts";
import { EditorView } from "../workflow/editor-view.tsx";

/** The version to edit: the one in the address, unless it was archived or deleted; then the current draft, or else the active one (its first change starts a new draft). */
const editable = (versions: readonly WorkflowVersion[], chosen: number | null) =>
  versions.find((v) => v.number === chosen && v.status !== "archived") ?? currentDraft(versions) ?? versions.find((v) => v.status === "active") ?? versions[0];

export function Workflow({ project }: { project: Project }) {
  const queries = useQueryClient();
  const versions = useVersions(project.id);
  const actors = useActors(project.id);
  const { version: chosen } = useRoute();
  const [opening, setOpening] = useState(0);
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
          activate={(version, ready) => <ActivateButton project={project} version={version.number} disabled={!ready} onActivated={() => setOpening((n) => n + 1)} />}
        />
      )}</Loaded>
    )}</Loaded>
  );
}
