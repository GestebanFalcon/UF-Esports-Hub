import type { ReactNode } from "react";
import type { Session } from "../../auth/types";

type TeamAccessProps = { session: Session | null; ready: boolean; children: ReactNode };

export function TeamAccess({ session, ready, children }: TeamAccessProps) {
  if (!ready) {
    return <section className="team-panel" role="status">Checking your session…</section>;
  }
  if (!session) {
    return (
      <section className="team-panel" role="alert">
        <h2>Sign in required</h2>
        <p className="team-description">Sign in to view teams.</p>
        <a href="/login" className="team-detail-link">Go to login</a>
      </section>
    );
  }
  return children;
}
