import { useCallback, type ReactNode } from "react";
import type { Session } from "../features/auth/types";
import { getTournament, getTournaments, TournamentApiError } from "../features/tournaments/api";
import { TournamentDetails, TournamentList } from "../features/tournaments/TournamentListing";
import { TournamentForm } from "../features/tournaments/TournamentForm";
import { useQuery } from "../hooks/use-query";
import "../styles/teams.css";
import "../styles/tournaments.css";

type PageProps = {
  id?: string;
  mode: "list" | "detail" | "create" | "edit";
  ready: boolean;
  session: Session | null;
  onSaved: (id: string) => void;
};

function QueryResult<T>({ load, children, detail = false }: {
  load: (signal?: AbortSignal) => Promise<T>;
  children: (value: T) => ReactNode;
  detail?: boolean;
}) {
  const { isLoading, error, data, retry } = useQuery(load, true, "Unable to load tournaments.");
  if (isLoading) return <p role="status" className="team-panel">Loading tournaments…</p>;
  if (detail && error instanceof TournamentApiError && (error.status === 404 || error.status === 400)) {
    return <h2 className="team-panel">Tournament not found</h2>;
  }
  if (error) return <div role="alert" className="team-panel">
    <p>{error.message}</p><button type="button" className="team-button" onClick={retry}>Try again</button>
  </div>;
  return data !== null && children(data);
}

export function TournamentsPage({ id, mode, ready, session, onSaved }: PageProps) {
  const loadDetail = useCallback((signal?: AbortSignal) => getTournament(id!, signal), [id]);
  const isManager = session?.user.role === "manager";
  let content: ReactNode;
  if (!ready) {
    content = <p role="status">Checking your session…</p>;
  } else if (!session) {
    content = <section className="team-panel"><h1>Sign in required</h1><a href="/login">Log in to view tournaments</a></section>;
  } else if (mode === "list") {
    content = <>
      <div className="teams-heading"><h1>Tournaments</h1>
        {isManager && <a className="team-detail-link" href="/tournaments/create">Create tournament</a>}
      </div>
      <QueryResult load={getTournaments}>{(rows) => <TournamentList events={rows} />}</QueryResult>
    </>;
  } else if ((mode === "create" || mode === "edit") && !isManager) {
    content = <p className="team-panel" role="alert">Only organizing managers can manage tournaments.</p>;
  } else if (mode === "create") {
    content = <TournamentForm onSaved={onSaved} />;
  } else {
    content = <QueryResult load={loadDetail} detail>{(event) => {
      const canEdit = isManager && session.user.id === event.organizerId;
      if (mode === "detail") return <TournamentDetails event={event} canEdit={canEdit} />;
      if (canEdit) return <TournamentForm event={event} onSaved={onSaved} />;
      return <p role="alert" className="team-panel">Only the organizer can edit this tournament. <a href={`/tournaments/${event.id}`}>View tournament</a></p>;
    }}</QueryResult>;
  }
  return <main className="teams-page">
    {mode !== "list" && <a className="team-back-link" href="/tournaments">← Back to tournaments</a>}
    {content}
  </main>;
}
