import { TeamDetails } from "../features/teams/components/TeamDetails";
import { TeamAccess } from "../features/teams/components/TeamAccess";
import type { Session } from "../features/auth/types";
import { TeamApiError } from "../features/teams/api";
import { useTeam } from "../features/teams/use-team-query";
import "../styles/teams.css";

type TeamDetailsPageProps = { teamId: string; session: Session | null; ready: boolean };

export function TeamDetailsPage({ teamId, session, ready }: TeamDetailsPageProps) {
  const query = useTeam(teamId, ready && !!session);
  const missing = query.error instanceof TeamApiError && query.error.status === 404;
  return (
    <main className="teams-page">
      <a href="/teams" className="team-back-link"><span aria-hidden="true">←</span> Back to Teams</a>
      <TeamAccess session={session} ready={ready}>
        <TeamDetails
          team={query.data}
          isLoading={query.isLoading}
          error={missing ? null : query.error?.message}
          onRetry={query.retry}
        />
      </TeamAccess>
    </main>
  );
}
