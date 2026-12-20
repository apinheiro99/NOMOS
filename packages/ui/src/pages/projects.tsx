import { TemplatePanel } from "./template.tsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NewProject } from "@nomos/shared";
import { useState, type FormEvent } from "react";
import { keys, useApi, useProjects } from "../api/context.ts";
import { Dialog } from "../components/dialog.tsx";
import { useToast } from "../components/toast.tsx";
import { Badge, Button, EmptyState, Field, LinkButton, Loaded, Panel, issueOf, messageOf } from "../components/ui.tsx";
import { newId } from "../new-id.ts";
import { hrefTo, navigate, useRoute } from "../router.ts";

function ProjectList() {
  const projects = useProjects();
  // The same choice as the selector of the menu: the one in the address, or the first.
  const route = useRoute();
  const [creating, setCreating] = useState(false);
  const create = <Button weight="primary" onClick={() => setCreating(true)}>+ Project</Button>;
  return (
    <>
      <Loaded query={projects}>{(list) => list.length === 0 ? <EmptyState title="No projects yet" action={create}>A project connects one Connector project to the workflow that governs it.</EmptyState> : (
        <Panel title="Projects" actions={create}>
          <ul className="list">
            {list.map((p) => (
              <li key={p.id}>
                <div><a className="pick" href={hrefTo("projects", p.id)} aria-current={p.id === (list.find((x) => x.id === route.projectId) ?? list[0]).id ? "true" : undefined}>{p.name}</a><div className="muted small">Taiga · {p.connectorProject}</div></div>
                <Badge tone={p.activeVersion ? "ok" : "neutral"}>{p.activeVersion ? `v${p.activeVersion} active` : "Not active"}</Badge>
                <LinkButton weight="tertiary" href={hrefTo("workflow", p.id)}>Open workflow<span className="sr-only"> of {p.name}</span></LinkButton>
              </li>
            ))}
          </ul>
        </Panel>
      )}</Loaded>
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
    </>
  );
}

function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const [key] = useState(newId);
  const [form, setForm] = useState<NewProject>({ name: "", connectorProject: "", start: "template" });
  const [submitted, setSubmitted] = useState(false);
  const available = useQuery({ queryKey: keys.available, queryFn: () => api.projects.available() });
  const create = useMutation({
    mutationFn: (input: NewProject) => api.projects.create(input, key),
    onSuccess: async (project) => {
      await queries.invalidateQueries({ queryKey: keys.projects });
      toast(`${project.name} created`);
      navigate("workflow", project.id);
    },
  });

  const parsed = NewProject.safeParse(form);
  const errorOf = (field: keyof NewProject) => (submitted ? issueOf(parsed, field) : undefined);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (parsed.success) create.mutate(parsed.data);
  };
  const start = (value: NewProject["start"], label: string) => (
    <label className="check"><input type="radio" name="start" checked={form.start === value} onChange={() => setForm({ ...form, start: value })} />{label}</label>
  );

  return (
    <Dialog title="New project" onClose={onClose}>
      <Loaded query={available}>{(sources) => (
        <form onSubmit={submit} noValidate>
          <Field label="Name" error={errorOf("name")}>{(c) => <input {...c} autoFocus maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
          <Field label="Connector">{(c) => <select {...c} defaultValue="taiga"><option value="taiga">Taiga</option></select>}</Field>
          <fieldset className="fieldset">
            <legend>Start with</legend>
            {start("template", "A new Taiga project, from the project template")}
            {start("import", "An existing Taiga project, with its statuses")}
            {start("blank", "An existing Taiga project and an empty canvas")}
          </fieldset>
          {form.start !== "template" && <Field label="Connector project" error={errorOf("connectorProject")}>{(c) => (
            <select {...c} value={form.connectorProject} onChange={(e) => setForm({ ...form, connectorProject: e.target.value })}>
              <option value="">{sources.length ? "Choose…" : "Every project is already connected"}</option>
              {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}</Field>}
          {create.isError && <p role="alert">{messageOf(create.error)}</p>}
          <footer>
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" weight="primary" disabled={create.isPending}>{create.isPending ? "Creating…" : "Create project"}</Button>
          </footer>
        </form>
      )}</Loaded>
    </Dialog>
  );
}

export function Projects() {
  return (
    <>
      <ProjectList />
      <TemplatePanel />
    </>
  );
}
