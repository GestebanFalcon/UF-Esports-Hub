import { useRef, useState, type FormEvent } from "react";

import {
  matchCreateSchema,
  matchFieldLimits,
  type MatchCreate,
  type Team,
} from "@uf-esports-hub/shared";

type MatchScheduleFormProps = {
  teams: Pick<Team, "id" | "name">[];
  canManage?: boolean;
  onCreate?: (values: MatchCreate) => Promise<unknown>;
  onCreated?: () => void;
};

type MatchField = keyof MatchCreate;
type MatchErrors = Partial<Record<MatchField, string>>;

export function MatchScheduleForm({
  teams,
  canManage = false,
  onCreate,
  onCreated,
}: MatchScheduleFormProps) {
  const [values, setValues] = useState<MatchCreate>({
    teamId: "",
    opponent: "",
    scheduledAt: "",
    location: "",
    notes: "",
  });

  const [errors, setErrors] = useState<MatchErrors>({});
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submitting = useRef(false);

  function changeField(field: MatchField, value: string) {
    setValues((previous) => ({
      ...previous,
      [field]: value,
    }));

    setErrors((previous) => ({
      ...previous,
      [field]: undefined,
    }));

    setFormError("");
    setSuccessMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current || !canManage || !onCreate) {
      return;
    }

    setFormError("");
    setSuccessMessage("");

    // Convert the selected local date and time into UTC.
    const selectedDate = new Date(values.scheduledAt);

    const scheduledAt =
      values.scheduledAt && Number.isFinite(selectedDate.getTime())
        ? selectedDate.toISOString()
        : "";

    const result = matchCreateSchema.safeParse({
      ...values,
      scheduledAt,
    });

    // Check the information before submitting.
    if (!result.success) {
      const nextErrors: MatchErrors = {};

      for (const issue of result.error.issues) {
        const field = String(issue.path[0]);

        if (
          field === "teamId" ||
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
    submitting.current = true;
    setIsSubmitting(true);

    try {
      await onCreate(result.data);

      setSuccessMessage("Match scheduled successfully!");

      if (onCreated) {
        onCreated();
      }
    } catch (error) {
      const status =
        error && typeof error === "object" && "status" in error
          ? error.status
          : undefined;

      if (status === 401) {
        setFormError("Please log in to schedule a match.");
      } else if (status === 403) {
        setFormError("You do not have permission to schedule this match.");
      } else if (status === 409) {
        setFormError("This match could not be scheduled because of a conflict.");
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  const canSubmit =
    canManage && !!onCreate && teams.length > 0 && !isSubmitting;

  return (
    <section className="team-panel team-create-panel">
      <h2>Schedule a Match</h2>

      <p className="team-description">
        Enter the match information below to schedule a game for your team.
      </p>

      {!canManage && (
        <p className="team-status" role="status">
          Only authorized team managers can schedule matches.
        </p>
      )}

      {canManage && !onCreate && (
        <p className="team-status" role="status">
          Match scheduling is not available yet.
        </p>
      )}

      {teams.length === 0 && (
        <p className="team-status" role="status">
          No teams are available to schedule a match.
        </p>
      )}

      <form onSubmit={submit} noValidate className="team-form">
        <div className="team-field">
          <label htmlFor="match-team">Your Team *</label>

          <select
            id="match-team"
            name="teamId"
            value={values.teamId}
            onChange={(event) =>
              changeField("teamId", event.target.value)
            }
            required
          >
            <option value="">Select a team</option>

            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>

          {errors.teamId && (
            <p className="team-field-error" role="alert">
              {errors.teamId}
            </p>
          )}
        </div>

        <div className="team-field">
          <label htmlFor="match-opponent">Opposing Team *</label>

          <input
            id="match-opponent"
            name="opponent"
            type="text"
            value={values.opponent}
            maxLength={matchFieldLimits.opponent}
            placeholder="Enter the opposing team's name"
            onChange={(event) =>
              changeField("opponent", event.target.value)
            }
            required
          />

          {errors.opponent && (
            <p className="team-field-error" role="alert">
              {errors.opponent}
            </p>
          )}
        </div>

        <div className="team-field">
          <label htmlFor="match-date">Match Date and Time *</label>

          <input
            id="match-date"
            name="scheduledAt"
            type="datetime-local"
            value={values.scheduledAt}
            onChange={(event) =>
              changeField("scheduledAt", event.target.value)
            }
            required
          />

          {errors.scheduledAt && (
            <p className="team-field-error" role="alert">
              {errors.scheduledAt}
            </p>
          )}
        </div>

        <div className="team-field">
          <label htmlFor="match-location">Location</label>

          <input
            id="match-location"
            name="location"
            type="text"
            value={values.location}
            maxLength={matchFieldLimits.location}
            placeholder="Online or a physical location"
            onChange={(event) =>
              changeField("location", event.target.value)
            }
          />

          {errors.location && (
            <p className="team-field-error" role="alert">
              {errors.location}
            </p>
          )}
        </div>

        <div className="team-field">
          <label htmlFor="match-notes">Additional Notes</label>

          <textarea
            id="match-notes"
            name="notes"
            rows={4}
            value={values.notes}
            maxLength={matchFieldLimits.notes}
            placeholder="Enter any additional match details"
            onChange={(event) =>
              changeField("notes", event.target.value)
            }
          />

          {errors.notes && (
            <p className="team-field-error" role="alert">
              {errors.notes}
            </p>
          )}
        </div>

        {formError && (
          <p className="team-error" role="alert">
            {formError}
          </p>
        )}

        {successMessage && (
          <p className="team-status" role="status">
            {successMessage}
          </p>
        )}

        <button
          type="submit"
          className="team-button"
          disabled={!canSubmit}
        >
          {isSubmitting ? "Scheduling Match..." : "Schedule Match"}
        </button>
      </form>
    </section>
  );
}