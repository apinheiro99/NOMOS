import { LATEST_ARTIFACT_TEMPLATES, ArtifactModels, type ArtifactModel, type WorkflowDocument } from "@nomos/shared";
import { useState } from "react";
import { newId } from "../new-id.ts";
import { Button, Field } from "../components/ui.tsx";
import { artifactReferences, type Edit } from "./editor.ts";

type Props = { document: WorkflowDocument; onEdit: (edit: Edit) => void };

/** The templates of the workflow: part of the draft document, saved and activated with it. */
export function ArtifactsEditor({ document, onEdit }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = document.artifacts.find((a) => a.id === openId);
  const add = () => {
    const id = newId();
    onEdit({ type: "add-artifact", id });
    setOpenId(id);
  };
  return (
    <div className="stack" role="group" aria-label="Artifacts">
      <h3 className="small muted">Artifacts</h3>
      <p className="muted small">The templates a Transition can require. They belong to this workflow version.</p>
      <ul>{document.artifacts.map((a) => <li key={a.id}><Button weight="tertiary" onClick={() => setOpenId(a.id)}>{a.name} {a.version}</Button></li>)}</ul>
      <Button onClick={add}>Add artifact</Button>
      {open && <ArtifactForm key={open.id} document={document} model={open} onEdit={onEdit} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function ArtifactForm({ document, model, onEdit, onClose }: Props & { model: ArtifactModel; onClose: () => void }) {
  const [name, setName] = useState(model.name);
  const [version, setVersion] = useState(model.version);
  const [startsRound, setStartsRound] = useState(model.startsRound);
  const [answers, setAnswers] = useState(model.answers);
  const [sections, setSections] = useState(model.sections.join("\n"));
  const [fieldRules, setFieldRules] = useState(model.fieldRules);
  const candidate: ArtifactModel = { ...model, fieldRules, name, version, startsRound, answers, sections: sections.split("\n").map((s) => s.trim()).filter(Boolean) };
  const others = document.artifacts.map((a) => (a.id === model.id ? candidate : a));
  const parsed = ArtifactModels.safeParse(others);
  const issues = parsed.success ? [] : [...new Set(parsed.error.issues.map((i) => i.message))];
  const references = artifactReferences(document, model.id);
  const apply = () => onEdit({ type: "update-artifact", id: model.id, patch: { name: candidate.name.trim(), version: candidate.version.trim(), startsRound, answers, sections: candidate.sections, ...(fieldRules && { fieldRules }) } });
  return (
    <form className="stack pill-card" aria-label={`Artifact ${model.name}`} onSubmit={(e) => { e.preventDefault(); if (parsed.success) apply(); }}>
      <Field label="Copy from a template">{(control) => (
        <select {...control} value="" onChange={(e) => {
          const chosen = LATEST_ARTIFACT_TEMPLATES[Number(e.target.value)];
          setName(chosen.name); setVersion(chosen.version); setSections(chosen.sections.join("\n")); setFieldRules(chosen.fieldRules);
        }}>
          <option value="" disabled>Choose a template</option>
          {LATEST_ARTIFACT_TEMPLATES.map((t, i) => <option key={`${t.id}@${t.version}`} value={i}>{t.name} {t.version}</option>)}
        </select>
      )}</Field>
      <Field label="Artifact name">{(control) => <input {...control} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label="Artifact version">{(control) => <input {...control} value={version} maxLength={20} onChange={(e) => setVersion(e.target.value)} />}</Field>
      <label className="check"><input type="checkbox" checked={startsRound} onChange={(e) => setStartsRound(e.target.checked)} />Starts a round of work</label>
      {document.artifacts.some((a) => a.id !== model.id) && (
        <fieldset className="fieldset">
          <legend>Answers</legend>
          {document.artifacts.filter((a) => a.id !== model.id).map((a) => (
            <label key={a.id} className="check"><input type="checkbox" checked={answers.includes(a.id)} onChange={(e) => setAnswers(e.target.checked ? [...answers, a.id] : answers.filter((x) => x !== a.id))} />{a.name} {a.version}</label>
          ))}
        </fieldset>
      )}
      <Field label="Artifact sections, one per line">{(control) => <textarea {...control} rows={5} value={sections} onChange={(e) => setSections(e.target.value)} />}</Field>
      {issues.map((m) => <p key={m} className="error" role="alert">{m}</p>)}
      <div className="row">
        <Button type="submit" disabled={!parsed.success}>Apply artifact</Button>
        <Button type="button" weight="tertiary" onClick={onClose}>Close</Button>
      </div>
      {references.length > 0 && (
        <div role="note">
          <p className="muted small">It cannot be deleted while it is used:</p>
          <ul className="list">{references.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
      <Button type="button" weight="destructive" disabled={references.length > 0} onClick={() => { onEdit({ type: "remove-artifact", id: model.id }); onClose(); }}>Delete artifact</Button>
    </form>
  );
}
