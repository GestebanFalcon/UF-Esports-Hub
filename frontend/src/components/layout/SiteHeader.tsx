import type { Session } from "../../features/auth/types";
import { Arrow } from "../ui/Arrow";
import { Brand } from "./Brand";

type SiteHeaderProps = { pathname: string; session: Session | null; onLogout: () => void };

export function SiteHeader({ pathname, session, onLogout }: SiteHeaderProps) {
  const isProfilePage = pathname === "/profile" || pathname === "/profile/edit";
  const isTournamentsPage = pathname === "/tournaments" || pathname.startsWith("/tournaments/");
  const isTeamsPage = pathname === "/teams" || pathname.startsWith("/teams/");
  const isMatchesPage = pathname === "/matches" || pathname === "/matches/create";

  return (
    <header className="site-header">
      <Brand />
      <nav aria-label="Main navigation">
        <a className={pathname === "/" ? "nav-link active" : "nav-link"} href="/" aria-current={pathname === "/" ? "page" : undefined}>
          Home
        </a>
        <a className={isTeamsPage ? "nav-link active" : "nav-link"} href="/teams" aria-current={isTeamsPage ? "page" : undefined}>
          Teams
        </a>
        {session && (
          <a className={isTournamentsPage ? "nav-link active" : "nav-link"} href="/tournaments" aria-current={isTournamentsPage ? "page" : undefined}>
            Tournaments
          </a>
        )}
        {session?.user.role === "manager" && (
          <a className={isMatchesPage ? "nav-link active" : "nav-link"} href="/matches" aria-current={isMatchesPage ? "page" : undefined}>
            Matches
          </a>
        )}
        <a className={isProfilePage ? "nav-link active" : "nav-link"} href="/profile" aria-current={isProfilePage ? "page" : undefined}>
          Player profile
        </a>
        {session ? (
          <>
            <span className="nav-user">Signed in as {session.user.username}</span>
            <button className="nav-register logout-button" type="button" onClick={onLogout}>Log out</button>
          </>
        ) : (
          <>
            <a className={pathname === "/login" ? "nav-link active" : "nav-link"} href="/login" aria-current={pathname === "/login" ? "page" : undefined}>
              Log in
            </a>
            <a className="nav-register" href="/register" aria-current={pathname === "/register" ? "page" : undefined}>
              Join the hub <Arrow back />
            </a>
          </>
        )}
      </nav>
    </header>
  );
}
