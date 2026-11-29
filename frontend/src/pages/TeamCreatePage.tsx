import { TeamCreateForm } from "../features/teams/components/TeamCreateForm";
import { createTeam } from "../features/teams/api";
import { TeamAccess } from "../features/teams/components/TeamAccess";
import type { Session } from "../features/auth/types";
import "../styles/teams.css";

type TeamCreatePageProps = { session: Session | null; ready: boolean };

export function TeamCreatePage({ session, ready }: TeamCreatePageProps) {
  return (
    <main className="teams-page">
      <a href="/teams" className="team-back-link"><span aria-hidden="true">←</span> Back to Teams</a>
      <div className="teams-heading">
        <p className="section-number">UF ESPORTS HUB / CREATE TEAM</p>
        <h1>Create your team</h1>
        <p className="team-description">
          Build your esports team and connect with players who enjoy the same games.
        </p>
      </div>
      <TeamAccess session={session} ready={ready}>
        <TeamCreateForm canCreate={session?.user.role === "manager"} onCreate={createTeam} />
      </TeamAccess>
    </main>
  );
}
