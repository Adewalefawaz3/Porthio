import { NavLink, Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { Icon, Logo, Spinner } from "./ui";
import { useAuth } from "../lib/auth";

const NAV = [
  { to: "/chats", label: "Chats", icon: "chat" },
  { to: "/events", label: "Events", icon: "calendar" },
  { to: "/tickets", label: "Tickets", icon: "ticket" },
  { to: "/me", label: "Me", icon: "user" },
];

export function Shell({ children, hideNav }: { children: ReactNode; hideNav?: boolean }) {
  const { session } = useAuth();
  return (
    <div className={"shell" + (hideNav ? " no-nav" : "")}>
      {session && (
        <nav className="sidebar" aria-label="Main">
          <div className="brand"><Logo size={30} /><span>Porthio</span></div>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} className="side-link"><Icon name={n.icon} /> {n.label}</NavLink>
          ))}
        </nav>
      )}
      <main className="main">{children}</main>
      {session && !hideNav && (
        <nav className="bottom-nav" aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to}><Icon name={n.icon} size={22} /><span>{n.label}</span></NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!session) return <Navigate to={`/auth?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

export function PageHead({ title, back, action }: { title: ReactNode; back?: string | (() => void); action?: ReactNode }) {
  return (
    <header className="page-head">
      {back && (typeof back === "string"
        ? <NavLink to={back} className="icon-btn" aria-label="Back"><Icon name="back" /></NavLink>
        : <button className="icon-btn" onClick={back} aria-label="Back"><Icon name="back" /></button>)}
      <h1>{title}</h1>
      <div className="head-action">{action}</div>
    </header>
  );
}
