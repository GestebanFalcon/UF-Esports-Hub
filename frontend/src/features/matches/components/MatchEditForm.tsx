import { useState, type FormEvent } from "react";
import {
  matchFieldLimits,
  matchUpdateSchema,
  type Match,
  type MatchUpdate,
} from "@uf-esports-hub/shared";

type MatchEditFormProps = {
  match: Match;
  onSave: (values: MatchUpdate) => Promise<unknown>;
  onCancel: () => void;
};

type EditableField = "opponent" | "scheduledAt" | "location" | "notes";
type MatchErrors = Partial<Record<EditableField, string>>;

function toLocalDateTime(value: string) {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export function MatchEditForm({
  match,
  onSave,
  onCancel,
}: MatchEditFormProps) {
  const [values, setValues] = useState({
    opponent: match.opponent,
    scheduledAt: toLocalDateTime(match.scheduledAt),
    location: match.location,
    notes: match.notes,
  });
  const [errors, setErrors] = useState<MatchErrors>({});
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  function changeField(field: EditableField, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }));
    setErrors((previous) => ({ ...previous, [field]: undefined }));
    setFormError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const selectedDate = new Date(values.scheduledAt);
    const scheduledAt =
      values.scheduledAt && Number.isFinite(selectedDate.getTime())
        ? selectedDate.toISOString()
        : "";
    const result = matchUpdateSchema.safeParse({
      ...values,
      scheduledAt,
    });

    if (!result.success) {
      const nextErrors: MatchErrors = {};

      for (const issue of result.error.issues) {
        const field = String(issue.path[0]);
        if (
          field === "opponent" ||
          field === "scheduledAt" ||
          field === "location" ||
          field === "notes"
        ) {
          nextErrors[field] ??= issue.message;
        }
      }

      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setIsSaving(true);

    try {
      await onSave(result.data);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Unable to update this match.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form className="team-form match-edit-form" onSubmit={submit} noValidate>
      <div className="team-field">
        <label htmlFor={`match-opponent-${match.id}`}>Opposing Team *</label>
        <input
          id={`match-opponent-${match.id}`}
          value={values.opponent}
          maxLength={matchFieldLimits.opponent}
          required
          onChange={(event) => changeField("opponent", event.target.value)}
        />
        {errors.opponent && <p className="team-field-error">{errors.opponent}</p>}
      </div>

      <div className="team-field">
        <label htmlFor={`match-time-${match.id}`}>Date and Time *</label>
        <input
          id={`match-time-${match.id}`}
          type="datetime-local"
          value={values.scheduledAt}
          required
          onChange={(event) => changeField("scheduledAt", event.target.value)}
        />
        {errors.scheduledAt && (
          <p className="team-field-error">{errors.scheduledAt}</p>
        )}
      </div>

      <div className="team-field">
        <label htmlFor={`match-location-${match.id}`}>Location</label>
        <input
          id={`match-location-${match.id}`}
          value={values.location}
          maxLength={matchFieldLimits.location}
          onChange={(event) => changeField("location", event.target.value)}
        />
        {errors.location && <p className="team-field-error">{errors.location}</p>}
      </div>

      <div className="team-field">
        <label htmlFor={`match-notes-${match.id}`}>Additional Notes</label>
        <textarea
          id={`match-notes-${match.id}`}
          rows={3}
          value={values.notes}
          maxLength={matchFieldLimits.notes}
          onChange={(event) => changeField("notes", event.target.value)}
        />
        {errors.notes && <p className="team-field-error">{errors.notes}</p>}
      </div>

      {formError && <p className="team-error" role="alert">{formError}</p>}

      <div className="match-actions">
        <button className="team-button" type="submit" disabled={isSaving}>
          {isSaving ? "Saving..." : "Save changes"}
        </button>
        <button type="button" className="match-text-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
