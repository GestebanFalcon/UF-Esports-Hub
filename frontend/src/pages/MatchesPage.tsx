import {
  clearMatchResult,
  updateMatch,
  updateMatchResult,
} from "../features/matches/api";
import { MatchList } from "../features/matches/components/MatchList";
import { useMatches } from "../features/matches/use-matches-query";
import { TeamAccess } from "../features/teams/components/TeamAccess";
import { useTeams } from "../features/teams/use-team-query";
import type { Session } from "../features/auth/types";

import "../styles/teams.css";
import "../styles/matches.css";

type MatchesPageProps = {
  session: Session | null;
  ready: boolean;
};

export function MatchesPage({ session, ready }: MatchesPageProps) {
  const enabled = ready && !!session;
  const teamsQuery = useTeams(enabled);
  const matchesQuery = useMatches(enabled);
  const isManager = session?.user.role === "manager";

  async function saveMatch(id: string, values: Parameters<typeof updateMatch>[1]) {
    await updateMatch(id, values);
    matchesQuery.retry();
  }

  async function saveResult(
    id: string,
    values: Parameters<typeof updateMatchResult>[1],
  ) {
    await updateMatchResult(id, values);
    matchesQuery.retry();
  }

  async function removeResult(id: string) {
    await clearMatchResult(id);
    matchesQuery.retry();
  }

  const error = teamsQuery.error ?? matchesQuery.error;

  return (
    <main className="teams-page matches-page">
      <div className="teams-heading">
        <p className="section-number">UF ESPORTS HUB / MATCHES</p>
        <h1>Matches</h1>
        <p className="team-description">
          Browse matches from the past 93 days and the next 93 days.
        </p>
        {isManager && (
          <a href="/matches/create" className="team-detail-link">
            Schedule a match
          </a>
        )}
      </div>

      <TeamAccess session={session} ready={ready}>
        {(teamsQuery.isLoading && teamsQuery.data === null) ||
        (matchesQuery.isLoading && matchesQuery.data === null) ? (
          <section className="team-panel" role="status">
            Loading matches...
          </section>
        ) : error ? (
          <section className="team-panel" role="alert">
            <h2>Unable to Load Matches</h2>
            <p className="team-description">{error.message}</p>
            <button
              type="button"
              className="team-button"
              onClick={() => {
                teamsQuery.retry();
                matchesQuery.retry();
              }}
            >
              Try again
            </button>
          </section>
        ) : (
          <MatchList
            matches={matchesQuery.data ?? []}
            teams={teamsQuery.data ?? []}
            managerId={session?.user.id}
            isManager={isManager}
            onUpdate={saveMatch}
            onSaveResult={saveResult}
            onClearResult={removeResult}
          />
        )}
      </TeamAccess>
    </main>
  );
}
