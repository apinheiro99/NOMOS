import type { UseQueryResult } from "@tanstack/react-query";
import { useId, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { Icon } from "./icons.tsx";
import { ApiError } from "../api/nomos-api.ts";

type Weight = "primary" | "secondary" | "tertiary" | "destructive";

export const Button = ({ weight = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { weight?: Weight }) => (
  <button type="button" className={`button ${weight} ${className}`} {...props} />
);

/** Every delete and remove in NOMOS looks like this. */
/** A switch: the pill of a tool, pressed while it is on. */
export const ToggleButton = ({ pressed, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { pressed: boolean }) => <button type="button" className="tool" aria-pressed={pressed} {...props} />;

export const DeleteButton = ({ label, title = label, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) => (
  <Button weight="destructive" className="icon-button" aria-label={label} title={title} {...props}><Icon name="trash" /></Button>
);

export const LinkButton = ({ weight = "secondary", href, onClick, children }: { weight?: Weight; href: string; onClick?: () => void; children: ReactNode }) => (
  <a className={`button ${weight}`} href={href} onClick={onClick}>{children}</a>
);

export function Panel({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <header><h2 id={id}>{title}</h2>{actions}</header>
      {children}
    </section>
  );
}

type Control = { "aria-invalid"?: boolean; "aria-describedby"?: string };
/** Label, control and error as one unit. The control is a function so it can receive the accessibility attributes. */
export function Field({ label, error, children }: { label: string; error?: string; children: (control: Control) => ReactElement }) {
  const id = useId();
  return (
    <label className="field">
      <span>{label}</span>
      {children(error ? { "aria-invalid": true, "aria-describedby": id } : {})}
      {error && <span id={id} className="error">{error}</span>}
    </label>
  );
}

type Parsed = { error?: { issues: readonly { path: readonly PropertyKey[]; message: string }[] } };
/** What the schema says about one field of a form. */
export const issueOf = (parsed: Parsed, field: string) => parsed.error?.issues.find((i) => i.path[0] === field)?.message;

export const ActorOptions = ({ actors }: { actors: readonly { id: string; name: string }[] }) => actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>);

export type Tone = "neutral" | "ok" | "warn" | "bad" | "accent";
export const Badge = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>;

export const EmptyState = ({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) => (
  <div className="panel notice"><h2>{title}</h2><p>{children}</p>{action}</div>
);

export const messageOf = (error: unknown): string => (error instanceof ApiError ? error.message : "Something unexpected went wrong. Try again.");

export const ErrorState = ({ error, retry }: { error: unknown; retry: () => void }) => (
  <div className="panel notice" role="alert">
    <h2>{error instanceof ApiError ? error.problem.title : "Unexpected error"}</h2>
    <p>{messageOf(error)}</p>
    <Button onClick={retry}>Try again</Button>
  </div>
);

export const Skeleton = () => (
  <div className="panel skeleton" role="status" aria-label="Loading"><span /><span /><span /></div>
);

/** Loading, error and data of one query, always handled the same way. */
export function Loaded<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return children(query.data);
  return query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} /> : <Skeleton />;
}

const DATE = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
export const When = ({ at }: { at: string }) => <time dateTime={at}>{DATE.format(new Date(at))}</time>;
