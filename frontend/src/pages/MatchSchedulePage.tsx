import { MatchScheduleForm } from "../features/matches/components/MatchScheduleForm";
import { createMatch } from "../features/matches/api";
import { useTeams } from "../features/teams/use-team-query";
import { TeamAccess } from "../features/teams/components/TeamAccess";
import type { Session } from "../features/auth/types";

import "../styles/teams.css";

type MatchSchedulePageProps = {
  session: Session | null;
  ready: boolean;
};

export function MatchSchedulePage({
  session,
  ready,
}: MatchSchedulePageProps) {
  const query = useTeams(ready && !!session);

  // Managers should only schedule matches for teams they own.
  const managedTeams = (query.data ?? []).filter(
    (team) => team.managerId === session?.user.id,
  );

  return (
    <main className="teams-page match-schedule-page">
      <a href="/teams" className="team-back-link">
        <span aria-hidden="true">←</span> Back to Teams
      </a>

      <div className="teams-heading">
        <p className="section-number">
          UF ESPORTS HUB / MATCH SCHEDULING
        </p>

        <h1>Schedule a Match</h1>

        <p className="team-description">
          Create a match for your team and enter the information
          about the upcoming game.
        </p>
        <a href="/matches" className="team-detail-link">
          View matches
        </a>
      </div>

      <TeamAccess session={session} ready={ready}>
        {query.isLoading ? (
          <section className="team-panel" role="status">
            Loading your teams...
          </section>
        ) : query.error ? (
          <section className="team-panel" role="alert">
            <h2>Unable to Load Teams</h2>

            <p className="team-description">
              {query.error.message}
            </p>

            <button
              type="button"
              className="team-button"
              onClick={query.retry}
            >
              Try Again
            </button>
          </section>
        ) : (
          <MatchScheduleForm
            teams={managedTeams}
            canManage={session?.user.role === "manager"}
            onCreate={createMatch}
          />
        )}
      </TeamAccess>
    </main>
  );
}