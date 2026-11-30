import { useState } from "react";
import type {
  Match,
  MatchResultUpdate,
  MatchUpdate,
  Team,
} from "@uf-esports-hub/shared";
import { MatchEditForm } from "./MatchEditForm";
import { MatchResultForm } from "./MatchResultForm";

type MatchListProps = {
  matches: Match[];
  teams: Team[];
  managerId?: string;
  isManager: boolean;
  onUpdate: (id: string, values: MatchUpdate) => Promise<unknown>;
  onSaveResult: (id: string, values: MatchResultUpdate) => Promise<unknown>;
  onClearResult: (id: string) => Promise<unknown>;
};

function formatMatchTime(value: string) {
  return new Date(value).toLocaleString();
}

function MatchCard({
  match,
  team,
  canManage,
  onUpdate,
  onSaveResult,
  onClearResult,
}: {
  match: Match;
  team: Team | undefined;
  canManage: boolean;
  onUpdate: MatchListProps["onUpdate"];
  onSaveResult: MatchListProps["onSaveResult"];
  onClearResult: MatchListProps["onClearResult"];
}) {
  const [editing, setEditing] = useState(false);
  const [editingResult, setEditingResult] = useState(false);
  const [error, setError] = useState("");
  const [isClearing, setIsClearing] = useState(false);
  const teamName = team?.name ?? "UF team";

  async function clearResult(openEditor: boolean) {
    if (
      !window.confirm(
        openEditor
          ? "Clear the saved result before editing this match?"
          : "Clear the saved result and return this match to scheduled status?",
      )
    ) {
      return;
    }

    setError("");
    setIsClearing(true);

    try {
      await onClearResult(match.id);
      if (openEditor) setEditing(true);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Unable to clear this result.",
      );
    } finally {
      setIsClearing(false);
    }
  }

  return (
    <article className="match-card team-panel">
      <div className="match-card-heading">
        <div>
          <p className="team-game">{teamName}</p>
          <h3>{teamName} vs. {match.opponent}</h3>
        </div>
        <span className={`match-status match-status-${match.status}`}>
          {match.status}
        </span>
      </div>

      <dl className="match-information">
        <div>
          <dt>Date and time</dt>
          <dd>{formatMatchTime(match.scheduledAt)}</dd>
        </div>
        <div>
          <dt>Location</dt>
          <dd>{match.location || "Not specified"}</dd>
        </div>
        {match.notes && (
          <div>
            <dt>Notes</dt>
            <dd>{match.notes}</dd>
          </div>
        )}
        {match.result && (
          <div>
            <dt>Result</dt>
            <dd>{match.result.teamScore} - {match.result.opponentScore}</dd>
          </div>
        )}
      </dl>

      {error && <p className="team-error" role="alert">{error}</p>}

      {canManage && !editing && !editingResult && (
        <div className="match-actions">
          {match.status === "completed" ? (
            <button
              type="button"
              className="match-text-button"
              disabled={isClearing}
              onClick={() => void clearResult(true)}
            >
              Clear result to edit match
            </button>
          ) : (
            <button
              type="button"
              className="match-text-button"
              onClick={() => setEditing(true)}
            >
              Edit match
            </button>
          )}

          {match.status !== "cancelled" && (
            <button
              type="button"
              className="match-text-button"
              onClick={() => setEditingResult(true)}
            >
              {match.result ? "Update result" : "Enter result"}
            </button>
          )}

          {match.result && (
            <button
              type="button"
              className="match-text-button"
              disabled={isClearing}
              onClick={() => void clearResult(false)}
            >
              Clear result
            </button>
          )}
        </div>
      )}

      {editing && (
        <MatchEditForm
          match={match}
          onSave={async (values) => {
            await onUpdate(match.id, values);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      )}

      {editingResult && (
        <MatchResultForm
          matchId={match.id}
          teamName={teamName}
          opponent={match.opponent}
          result={match.result}
          onSave={async (values) => {
            await onSaveResult(match.id, values);
            setEditingResult(false);
          }}
          onCancel={() => setEditingResult(false)}
        />
      )}
    </article>
  );
}

export function MatchList({
  matches,
  teams,
  managerId,
  isManager,
  onUpdate,
  onSaveResult,
  onClearResult,
}: MatchListProps) {
  const now = Date.now();
  const upcoming = matches.filter(
    (match) => Date.parse(match.scheduledAt) >= now,
  );
  const past = matches.filter((match) => Date.parse(match.scheduledAt) < now);

  function renderMatches(items: Match[]) {
    if (items.length === 0) {
      return <p className="team-description">No matches in this time range.</p>;
    }

    return (
      <div className="match-grid">
        {items.map((match) => {
          const team = teams.find((candidate) => candidate.id === match.teamId);

          return (
            <MatchCard
              key={match.id}
              match={match}
              team={team}
              canManage={
                isManager &&
                !!managerId &&
                team?.managerId === managerId
              }
              onUpdate={onUpdate}
              onSaveResult={onSaveResult}
              onClearResult={onClearResult}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div className="matches-sections">
      <section aria-labelledby="upcoming-matches-heading">
        <h2 id="upcoming-matches-heading">Upcoming matches</h2>
        {renderMatches(upcoming)}
      </section>
      <section aria-labelledby="past-matches-heading">
        <h2 id="past-matches-heading">Past matches</h2>
        {renderMatches(past)}
      </section>
    </div>
  );
}
