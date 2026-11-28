import { TeamList } from "../features/teams/components/TeamList";
import { Arrow } from "../components/ui/Arrow";
import type { Session } from "../features/auth/types";
import { TeamAccess } from "../features/teams/components/TeamAccess";
import { useTeams } from "../features/teams/use-team-query";
import "../styles/teams.css";

type TeamsPageProps = { session: Session | null; ready: boolean };

export function TeamsPage({ session, ready }: TeamsPageProps) {
  const query = useTeams(ready && !!session);
  return (
    <main className="teams-page">
      <div className="teams-heading">
        <p className="section-number">UF ESPORTS HUB / TEAMS</p>
        <h1>Find your team</h1>
        <p className="team-description">
          Browse esports teams at UF and find one that matches the games you enjoy playing.
        </p>
        <a href="/teams/create" className="team-detail-link">Create a team <Arrow /></a>
      </div>
      <TeamAccess session={session} ready={ready}>
        <TeamList
          teams={query.data ?? []}
          isLoading={query.isLoading}
          error={query.error?.message}
          onRetry={query.retry}
        />
      </TeamAccess>
    </main>
  );
}
