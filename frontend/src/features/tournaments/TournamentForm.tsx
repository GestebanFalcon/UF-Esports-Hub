import { useRef, useState, type FormEvent } from "react";
import { tournamentCreateSchema, tournamentFieldLimits, type Tournament, type TournamentCreate } from "@uf-esports-hub/shared";
import { createTournament, TournamentApiError, updateTournament } from "./api";

type Field = keyof TournamentCreate;
const labels: Record<Field, string> = {
  name: "Tournament name",
  game: "Game",
  startsAt: "Starts (local time)",
  endsAt: "Ends (local time)",
  location: "Location (optional)",
  description: "Description (optional)",
};

function localDate(utc: string) {
  const date = new Date(utc);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, -1).replace(/:00\.000$|\.000$/, "");
}

function utcDate(local: string, original?: string) {
  // Preserve the exact saved instant, including the second occurrence of a clock time on DST fallback.
  if (original && local === localDate(original)) return original;
  const date = new Date(local);
  if (!Number.isFinite(date.getTime())) return "";
  const utc = date.toISOString();
  // A spring-forward gap would otherwise silently move the event to a different hour.
  return localDate(utc).slice(0, 16) === local.slice(0, 16) ? utc : "";
}

export function TournamentForm({ event, onSaved }: { event?: Tournament; onSaved: (id: string) => void }) {
  const [initial] = useState<TournamentCreate>(() => ({
    name: event?.name ?? "",
    game: event?.game ?? "",
    location: event?.location ?? "",
    description: event?.description ?? "",
    startsAt: event ? localDate(event.startsAt) : "",
    endsAt: event ? localDate(event.endsAt) : "",
  }));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const pending = useRef(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current || forbidden) return;
    const form = e.currentTarget;
    const parsed = tournamentCreateSchema.safeParse({
      ...values,
      startsAt: utcDate(values.startsAt, event?.startsAt),
      endsAt: utcDate(values.endsAt, event?.endsAt),
    });
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0]);
        fields[field] ??= [issue.code === "invalid_format" ? "Enter a valid local date and time." : issue.message];
      }
      setErrors(fields);
      setMessage("Check the highlighted fields.");
      const input = form.elements.namedItem(Object.keys(fields)[0]!);
      if (input instanceof HTMLElement) input.focus();
      return;
    }
    const changes: Partial<TournamentCreate> = {};
    for (const field of Object.keys(initial) as Field[]) {
      if (values[field] !== initial[field]) changes[field] = parsed.data[field];
    }
    if (event && !Object.keys(changes).length) {
      setMessage("Change at least one field before saving.");
      return;
    }
    pending.current = true;
    setSaving(true);
    setMessage("");
    setErrors({});
    try {
      const saved = event ? await updateTournament(event.id, changes) : await createTournament(parsed.data);
      if (form.isConnected) onSaved(saved.id);
    } catch (error) {
      if (error instanceof TournamentApiError) {
        setErrors(error.fieldErrors);
        setForbidden(error.status === 403 || (error.status === 404 && !!event));
      }
      setMessage(error instanceof Error ? error.message : "Unable to save. Please try again.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  function field(name: Field) {
    const error = errors[name]?.[0];
    const isDate = name === "startsAt" || name === "endsAt";
    const props = {
      id: `tournament-${name}`, name, value: values[name],
      required: name !== "location" && name !== "description",
      maxLength: isDate ? undefined : tournamentFieldLimits[name],
      "aria-invalid": !!error,
      "aria-describedby": error ? `error-${name}` : undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = e.target.value;
        setValues((old) => ({ ...old, [name]: value }));
        setErrors((old) => ({ ...old, [name]: [] }));
      },
    };
    return <div className="team-field" key={name}>
      <label htmlFor={props.id}>{labels[name]}</label>
      {name === "description" ? <textarea {...props} rows={5} />
        : <input {...props} type={isDate ? "datetime-local" : "text"} step={isDate ? "0.001" : undefined} />}
      {error && <p className="team-field-error" id={`error-${name}`}>{error}</p>}
    </div>;
  }

  return <section className="team-panel team-create-panel">
    <h1>{event ? "Edit tournament" : "Create tournament"}</h1>
    <form className="team-form" noValidate onSubmit={submit}>
      {(Object.keys(labels) as Field[]).map(field)}
      {message && <p className="team-error" role="alert">{message}</p>}
      <button type="submit" className="team-button" disabled={saving || forbidden}>
        {saving ? "Saving…" : event ? "Save changes" : "Publish tournament"}
      </button>
    </form>
  </section>;
}
