import type { Tournament, TournamentStatus, TournamentSummary } from "@uf-esports-hub/shared";

const statusLabels: Record<TournamentStatus, string> = {
  upcoming: "Upcoming",
  in_progress: "In progress",
  completed: "Completed",
};

function EventDates({ startsAt, endsAt }: Pick<TournamentSummary, "startsAt" | "endsAt">) {
  const format = (date: string) => new Date(date).toLocaleString(undefined, {
    dateStyle: "medium", timeStyle: "short",
  });
  return <p className="team-description">
    <time dateTime={startsAt}>{format(startsAt)}</time>
    {" – "}
    <time dateTime={endsAt}>{format(endsAt)}</time>
  </p>;
}

export function TournamentList({ events }: { events: TournamentSummary[] }) {
  if (!events.length) return <p className="team-panel">No tournaments have been published yet.</p>;

  function group(title: string, rows: TournamentSummary[]) {
    if (!rows.length) return null;
    return <section className="tournament-group" aria-label={title}>
      <h2>{title}</h2>
      <ul className="tournament-list">
        {rows.map((row) => <li className="team-panel" key={row.id}>
          <div className="tournament-meta"><span>{row.game}</span><span>{statusLabels[row.status]}</span></div>
          <h3><a href={`/tournaments/${row.id}`}>{row.name}</a></h3>
          <EventDates {...row} />
        </li>)}
      </ul>
    </section>;
  }

  // The API orders both groups using the same instant it used to derive status.
  return <>
    {group("Upcoming and in progress", events.filter((row) => row.status !== "completed"))}
    {group("Completed tournaments", events.filter((row) => row.status === "completed"))}
  </>;
}

export function TournamentDetails({ event, canEdit }: { event: Tournament; canEdit: boolean }) {
  return <article className="team-panel tournament-detail">
    <div className="tournament-meta"><span>{event.game}</span><span>{statusLabels[event.status]}</span></div>
    <h1>{event.name}</h1>
    <EventDates {...event} />
    {event.location && <><h2>Location</h2><p>{event.location}</p></>}
    {event.description && <><h2>Event details</h2><p className="team-description">{event.description}</p></>}
    {canEdit && <a className="team-detail-link" href={`/tournaments/${event.id}/edit`}>Edit tournament</a>}
  </article>;
}
