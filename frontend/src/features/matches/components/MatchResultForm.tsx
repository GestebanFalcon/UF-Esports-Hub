import { useState, type FormEvent } from "react";
import {
  matchFieldLimits,
  matchResultUpdateSchema,
  type MatchResultUpdate,
} from "@uf-esports-hub/shared";

type MatchResultFormProps = {
  matchId: string;
  teamName: string;
  opponent: string;
  result: MatchResultUpdate | null;
  onSave: (values: MatchResultUpdate) => Promise<unknown>;
  onCancel: () => void;
};

export function MatchResultForm({
  matchId,
  teamName,
  opponent,
  result,
  onSave,
  onCancel,
}: MatchResultFormProps) {
  const [teamScore, setTeamScore] = useState(
    result ? String(result.teamScore) : "",
  );
  const [opponentScore, setOpponentScore] = useState(
    result ? String(result.opponentScore) : "",
  );
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = matchResultUpdateSchema.safeParse({
      teamScore: teamScore === "" ? Number.NaN : Number(teamScore),
      opponentScore: opponentScore === "" ? Number.NaN : Number(opponentScore),
    });

    if (!parsed.success) {
      setFormError("Enter a non-negative whole-number score for both teams.");
      return;
    }

    setFormError("");
    setIsSaving(true);

    try {
      await onSave(parsed.data);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Unable to save this result.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form className="team-form match-result-form" onSubmit={submit} noValidate>
      <div className="match-score-fields">
        <div className="team-field">
          <label htmlFor={`team-score-${matchId}`}>{teamName} score</label>
          <input
            id={`team-score-${matchId}`}
            type="number"
            min="0"
            max={matchFieldLimits.score}
            step="1"
            value={teamScore}
            required
            onChange={(event) => setTeamScore(event.target.value)}
          />
        </div>
        <div className="team-field">
          <label htmlFor={`opponent-score-${matchId}`}>{opponent} score</label>
          <input
            id={`opponent-score-${matchId}`}
            type="number"
            min="0"
            max={matchFieldLimits.score}
            step="1"
            value={opponentScore}
            required
            onChange={(event) => setOpponentScore(event.target.value)}
          />
        </div>
      </div>

      {formError && <p className="team-error" role="alert">{formError}</p>}

      <div className="match-actions">
        <button className="team-button" type="submit" disabled={isSaving}>
          {isSaving ? "Saving..." : "Save result"}
        </button>
        <button type="button" className="match-text-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
